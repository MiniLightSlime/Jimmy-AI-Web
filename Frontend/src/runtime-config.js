// Q8_0 keeps the key/value cache at roughly half the size of the default F16 cache.
// Flash Attention is enabled because llama.cpp requires it for quantized V-cache storage.
export const KV_CACHE_CONFIG = Object.freeze({
  cache_type_k: "q8_0",
  cache_type_v: "q8_0",
  flash_attn: true
});

export function getModelRuntimeConfig(nativeContext = null, requestedBatch = 256) {
  const reportedNativeContext = Number(nativeContext);
  const batch = Number(requestedBatch);
  return {
    n_ctx: Number.isFinite(reportedNativeContext) && reportedNativeContext > 0
      ? Math.floor(reportedNativeContext)
      : 4096,
    n_batch: Number.isFinite(batch) && batch >= 32
      ? Math.floor(batch)
      : 256
  };
}

export function getMemorySafetyLimits(memoryGB, modelSizeBytes = 0, { extendedContext = false } = {}) {
  const reportedMemory = Number(memoryGB);
  const hasMemoryEstimate = Number.isFinite(reportedMemory) && reportedMemory > 0;
  let limits;
  const modelBytes = Number(modelSizeBytes);
  const isLargeModel = Number.isFinite(modelBytes) && modelBytes >= 650_000_000;
  const isVeryLargeModel = Number.isFinite(modelBytes) && modelBytes >= 1_000_000_000;

  // Firefox does not expose navigator.deviceMemory. Keep context and batch
  // conservative when RAM is unknown, but allow two CPU threads when the browser
  // has confirmed SharedArrayBuffer support. This avoids forcing Firefox desktop
  // into single-threaded inference solely because its RAM estimate is unavailable.
  if (!hasMemoryEstimate) {
    limits = {
      memoryClass: "unknown",
      maxContext: 2048,
      maxBatch: 64,
      maxMicrobatch: 32,
      maxThreads: 2
    };
  } else if (reportedMemory <= 2) {
    limits = {
      memoryClass: "low",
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

  // Extended context is opt-in. Unknown/low-memory devices keep their existing
  // conservative ceiling, and large models do not receive the higher allowance.
  if (extendedContext && !isLargeModel) {
    if (limits.memoryClass === "moderate") limits.maxContext = 4096;
    if (limits.memoryClass === "higher") limits.maxContext = 12288;
  }

  // Quantized weights are only one part of model memory use. Apply explicit
  // safeguards on every device class, including 8 GB systems where the OS,
  // browser, WebAssembly runtime, KV cache, and prompt buffers need headroom.
  if (isLargeModel) {
    const largeModelLimits = isVeryLargeModel
      ? { maxContext: 2048, maxBatch: 32, maxMicrobatch: 16, maxThreads: 1 }
      : { maxContext: 3072, maxBatch: 64, maxMicrobatch: 32, maxThreads: 2 };
    limits = {
      ...limits,
      maxContext: Math.min(limits.maxContext, largeModelLimits.maxContext),
      maxBatch: Math.min(limits.maxBatch, largeModelLimits.maxBatch),
      maxMicrobatch: Math.min(limits.maxMicrobatch, largeModelLimits.maxMicrobatch),
      maxThreads: Math.min(limits.maxThreads, largeModelLimits.maxThreads),
      largeModelAdjusted: true
    };
  } else {
    limits = { ...limits, largeModelAdjusted: false };
  }

  return {
    ...limits,
    extendedContextApplied: Boolean(extendedContext && !isLargeModel && limits.memoryClass !== "low" && limits.memoryClass !== "unknown"),
    reportedMemory: hasMemoryEstimate ? reportedMemory : null
  };
}

export function buildPerformanceConfig({
  profile = "balanced",
  cores = 2,
  memory = null,
  multithreadingAvailable = false,
  modelContextLength = null,
  modelSizeBytes = 0,
  recommendedBatch = 256,
  extendedContext = false
} = {}) {
  const mode = ["conservative", "balanced", "performance"].includes(profile)
    ? profile
    : "balanced";
  const cpuCores = Math.max(1, Number(cores) || 2);
  const memoryLimits = getMemorySafetyLimits(memory, modelSizeBytes, { extendedContext });
  const requested = getModelRuntimeConfig(modelContextLength, recommendedBatch);

  const profileLimits = {
    conservative: { context: 4096, batch: 128, microbatch: 64, cpuShare: 0.25 },
    balanced: { context: Infinity, batch: requested.n_batch, microbatch: 128, cpuShare: 0.5 },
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
      ...KV_CACHE_CONFIG,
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
  if (share < 0.10) return null;

  return "This model file is about " + gib.toFixed(2) + " GiB, roughly " +
    Math.round(share * 100) + "% of the browser's approximate " + reportedMemory +
    " GB total-device-memory estimate. This is not free RAM: ChromeOS, other tabs, " +
    "WebAssembly, model buffers, and context also need memory. Jimmy will reduce " +
    "context, batch, and worker limits, but the browser can still run out of memory; " +
    "a smaller model is safer.";
}
