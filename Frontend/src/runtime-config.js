const CONTEXT_BY_RESPONSE = {
  256: 2048,
  512: 2048,
  1024: 2048,
  2048: 4096,
  4096: 8192,
  8192: 16384
};

const BATCH_BY_RESPONSE = {
  256: 128,
  512: 128,
  1024: 256,
  2048: 512,
  4096: 512,
  8192: 512
};

export function getResponseRuntimeConfig(tokens, nativeContext = null) {
  const requestedTokens = Number(tokens);
  const reportedNativeContext = Number(nativeContext);
  const requestedContext = CONTEXT_BY_RESPONSE[requestedTokens] || CONTEXT_BY_RESPONSE[1024];

  return {
    n_ctx: Math.min(
      requestedContext,
      Number.isFinite(reportedNativeContext) && reportedNativeContext > 0
        ? reportedNativeContext
        : Infinity
    ),
    n_batch: BATCH_BY_RESPONSE[requestedTokens] || BATCH_BY_RESPONSE[1024]
  };
}

export function getMemorySafetyLimits(memoryGB, modelSizeBytes = 0) {
  const reportedMemory = Number(memoryGB);
  const hasMemoryEstimate = Number.isFinite(reportedMemory) && reportedMemory > 0;
  let limits;

  // deviceMemory is a rounded estimate of total device RAM, not free memory.
  // Unknown values therefore use the same conservative class as low-memory devices.
  if (!hasMemoryEstimate || reportedMemory <= 2) {
    limits = {
      memoryClass: hasMemoryEstimate ? "low" : "unknown",
      maxContext: 2048,
      maxBatch: 64,
      maxMicrobatch: 32,
      maxThreads: 1
    };
  } else if (reportedMemory <= 4) {
    limits = {
      memoryClass: "moderate",
      maxContext: 3072,
      maxBatch: 64,
      maxMicrobatch: 32,
      maxThreads: 2
    };
  } else {
    limits = {
      memoryClass: "higher",
      maxContext: 8192,
      maxBatch: 256,
      maxMicrobatch: 128,
      maxThreads: 4
    };
  }

  // Large quantized weights consume substantial memory before KV cache,
  // WebAssembly runtime, prompt buffers, and browser overhead are counted.
  const isLargeModel = Number(modelSizeBytes) >= 1_000_000_000;
  if (isLargeModel && limits.memoryClass !== "higher") {
    limits = {
      ...limits,
      maxContext: Math.min(limits.maxContext, 2048),
      maxBatch: Math.min(limits.maxBatch, 32),
      maxMicrobatch: Math.min(limits.maxMicrobatch, 16),
      maxThreads: 1,
      largeModelAdjusted: true
    };
  } else {
    limits = { ...limits, largeModelAdjusted: false };
  }

  return {
    ...limits,
    reportedMemory: hasMemoryEstimate ? reportedMemory : null
  };
}

export function buildPerformanceConfig({
  responseTokens,
  profile = "balanced",
  cores = 2,
  memory = null,
  multithreadingAvailable = false,
  modelContextLength = null,
  modelSizeBytes = 0
} = {}) {
  const mode = ["conservative", "balanced", "performance"].includes(profile)
    ? profile
    : "balanced";
  const cpuCores = Math.max(1, Number(cores) || 2);
  const memoryLimits = getMemorySafetyLimits(memory, modelSizeBytes);
  const requested = getResponseRuntimeConfig(responseTokens, modelContextLength);

  const profileLimits = {
    conservative: { context: 4096, batch: 128, microbatch: 64, cpuShare: 0.25 },
    balanced: { context: Infinity, batch: 256, microbatch: 128, cpuShare: 0.5 },
    performance: { context: Infinity, batch: requested.n_batch, microbatch: memoryLimits.maxMicrobatch, cpuShare: 1 }
  }[mode];

  const n_ctx = Math.min(requested.n_ctx, profileLimits.context, memoryLimits.maxContext);
  const n_batch = Math.min(requested.n_batch, profileLimits.batch, memoryLimits.maxBatch);
  const n_ubatch = Math.min(n_batch, profileLimits.microbatch, memoryLimits.maxMicrobatch);
  const requestedThreads = Math.min(
    Math.max(1, Math.floor(cpuCores * profileLimits.cpuShare)),
    memoryLimits.maxThreads
  );

  return {
    mode,
    profile: mode,
    config: {
      n_ctx,
      n_batch,
      n_threads: multithreadingAvailable ? requestedThreads : 1,
      n_ubatch,
      n_parallel: 1
    },
    hardware: {
      cores: cpuCores,
      memory: memoryLimits.reportedMemory,
      multithreadingAvailable: Boolean(multithreadingAvailable)
    },
    requestedThreads,
    memoryLimits
  };
}

export function getModelMemoryWarning(fileSizeBytes, memoryGB) {
  const size = Number(fileSizeBytes);
  if (!Number.isFinite(size) || size <= 0) return null;

  const gib = size / (1024 ** 3);
  const reportedMemory = Number(memoryGB);
  const hasMemoryEstimate = Number.isFinite(reportedMemory) && reportedMemory > 0;

  if (!hasMemoryEstimate) {
    if (gib < 1) return null;
    return "This model file is about " + gib.toFixed(2) +
      " GiB, but this browser does not provide a RAM estimate. The model, WebAssembly runtime, context, and browser all need memory. Jimmy will use conservative limits, but a smaller model is safer.";
  }

  const share = size / (reportedMemory * (1024 ** 3));
  if (share < 0.25) return null;

  return "This model file is about " + gib.toFixed(2) + " GiB, roughly " +
    Math.round(share * 100) + "% of the browser's approximate " + reportedMemory +
    " GB total-device-memory estimate. This is not free RAM: ChromeOS, other tabs, " +
    "WebAssembly, model buffers, and context also need memory. Jimmy will reduce " +
    "context, batch, and worker limits, but the browser can still run out of memory; " +
    "a smaller model is safer.";
}
