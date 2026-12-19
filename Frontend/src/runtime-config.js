// Keep the runtime context consistent across every model and device.
export const DEFAULT_CONTEXT_SIZE = 4096;
export const MAX_CONTEXT_SIZE = 4096;

// Quantized KV cache reduces context memory compared with the default F16 cache.
export const KV_CACHE_CONFIG = Object.freeze({ cache_type_k: "q8_0", cache_type_v: "q8_0", flash_attn: true });

export function getModelRuntimeConfig(nativeContext = null, requestedBatch = 256, requestedContext = DEFAULT_CONTEXT_SIZE) {
  const context = Number(nativeContext), batch = Number(requestedBatch);
  const target = Number(requestedContext);
  const contextTarget = Number.isFinite(target) && target > 0
    ? Math.min(Math.floor(target), MAX_CONTEXT_SIZE)
    : DEFAULT_CONTEXT_SIZE;
  return {
    n_ctx: Number.isFinite(context) && context > 0
      ? Math.min(Math.floor(context), contextTarget, MAX_CONTEXT_SIZE)
      : contextTarget,
    n_batch: Number.isFinite(batch) && batch >= 32 ? Math.floor(batch) : 256
  };
}

// RAM is installed-memory capacity, not currently free memory. Browsers do not
// expose a reliable free-physical-RAM measurement to local web applications.
export function getMemorySafetyLimits(memoryGB) {
  const memory = Number(memoryGB);
  const known = Number.isFinite(memory) && memory > 0;
  let limits;
  if (!known) limits = {
    memoryClass: "unknown", maxBatch: 64, maxMicrobatch: 32, maxThreads: 2,
    maxContext: DEFAULT_CONTEXT_SIZE
  };
  else if (memory <= 2) limits = {
    memoryClass: "low", maxBatch: 64, maxMicrobatch: 32, maxThreads: 1,
    maxContext: DEFAULT_CONTEXT_SIZE
  };
  else if (memory <= 4) limits = {
    memoryClass: "moderate", maxBatch: 64, maxMicrobatch: 32, maxThreads: 2,
    maxContext: DEFAULT_CONTEXT_SIZE
  };
  else if (memory <= 8) limits = {
    memoryClass: "higher", maxBatch: 256, maxMicrobatch: 128, maxThreads: 8,
    maxContext: MAX_CONTEXT_SIZE
  };
  else if (memory <= 16) limits = {
    memoryClass: "high", maxBatch: 512, maxMicrobatch: 256, maxThreads: 16,
    maxContext: MAX_CONTEXT_SIZE
  };
  else limits = {
    memoryClass: "very-high", maxBatch: 512, maxMicrobatch: 256, maxThreads: 32,
    maxContext: MAX_CONTEXT_SIZE
  };

  return {
    ...limits,
    reportedMemory: known ? memory : null
  };
}

export function buildPerformanceConfig({
  profile = "balanced", cores = 2, memory = null, multithreadingAvailable = false,
  modelContextLength = null, recommendedBatch = null, contextTarget = DEFAULT_CONTEXT_SIZE, batchTarget = null
} = {}) {
  const mode = ["conservative", "balanced", "performance"].includes(profile) ? profile : "balanced";
  const cpuCores = Math.max(1, Number(cores) || 2);
  const memoryLimits = getMemorySafetyLimits(memory);
  const adaptiveBatch = Number.isFinite(Number(recommendedBatch)) && Number(recommendedBatch) >= 32
    ? Number(recommendedBatch)
    : (memoryLimits.memoryClass === "high" || memoryLimits.memoryClass === "very-high" ? 512 : 256);
  const selectedBatch = Number.isFinite(Number(batchTarget)) && Number(batchTarget) >= 32 ? Number(batchTarget) : adaptiveBatch;
  const requested = getModelRuntimeConfig(modelContextLength, Math.min(adaptiveBatch, selectedBatch), contextTarget);
  const profileLimits = {
    conservative: { batch: 128, microbatch: 64, cpuShare: 0.25 },
    balanced: { batch: requested.n_batch, microbatch: 128, cpuShare: 0.5 },
    performance: { batch: requested.n_batch, microbatch: memoryLimits.maxMicrobatch, cpuShare: 1 }
  }[mode];
  const n_ctx = Math.min(requested.n_ctx, memoryLimits.maxContext);
  const n_batch = Math.min(requested.n_batch, profileLimits.batch, memoryLimits.maxBatch);
  const n_ubatch = Math.min(n_batch, profileLimits.microbatch, memoryLimits.maxMicrobatch);
  const requestedThreads = Math.min(Math.max(1, Math.floor(cpuCores * profileLimits.cpuShare)), memoryLimits.maxThreads);
  return {
    mode, profile: mode,
    config: { ...KV_CACHE_CONFIG, n_ctx, n_batch, n_threads: multithreadingAvailable ? requestedThreads : 1, n_ubatch, n_parallel: 1 },
    hardware: { cores: cpuCores, memory: memoryLimits.reportedMemory, multithreadingAvailable: Boolean(multithreadingAvailable) },
    requestedThreads, memoryLimits
  };
}

export function getModelMemoryWarning(fileSizeBytes, memoryGB) {
  const size = Number(fileSizeBytes);
  if (!Number.isFinite(size) || size <= 0) return null;
  const gib = size / (1024 ** 3), memory = Number(memoryGB);
  const known = Number.isFinite(memory) && memory > 0;
  if (!known) {
    if (gib < 1) return null;
    return "This model file is about " + gib.toFixed(2) + " GiB, but the browser does not provide a RAM estimate. Model weights, runtime, context, and the browser all need memory. Jimmy will use conservative defaults.";
  }
  const share = size / (memory * (1024 ** 3));
  if (share < 0.25) return null;
  return "This model file is about " + gib.toFixed(2) + " GiB compared with the approximate " + memory +
    " GB installed-memory estimate. This is not free RAM: the operating system, browser, runtime, and context also need memory. Loading may fail if available memory is low.";
}


export function getModelLoadBlockReason(model, performance = {}) {
  const identity = typeof model === "string"
    ? model
    : [model?.name, model?.identity, model?.architecture]
      .filter(value => typeof value === "string")
      .join(" ");
  if (!/gemma[\s._-]*4[\s._-]*12b/i.test(identity)) return null;

  const runtimeConfig = performance.config || performance;
  const configuredThreads = Number(runtimeConfig?.n_threads);
  if (Number.isFinite(configuredThreads) && configuredThreads > 1) return null;

  const hardware = performance.hardware || {};
  const memoryLimits = performance.memoryLimits || {};
  let guidance;
  if (hardware.multithreadingAvailable === false) {
    guidance = "On GitHub Pages, let the service worker install and reload Jimmy. Cross-origin isolation and SharedArrayBuffer must be available; if they remain unavailable, this browser or host cannot load Gemma.";
  } else if (Number(hardware.cores) > 1 && Number(memoryLimits.maxThreads ?? 2) > 1) {
    guidance = "Switch Settings → Performance to Performance mode, then try again.";
  } else if (Number(memoryLimits.maxThreads) === 1) {
    guidance = "Jimmy's current memory safety limit allows only one CPU thread on this device. Use a device with more memory and multi-threading support.";
  } else {
    guidance = "This browser reports only one logical CPU thread, so this device cannot provide the required multi-threading.";
  }

  const threadCount = Number.isFinite(configuredThreads) && configuredThreads > 0 ? configuredThreads : 1;
  const threadLabel = threadCount === 1 ? "thread" : "threads";
  return "Gemma 4 12B requires WebAssembly multi-threading (at least 2 CPU threads). Jimmy currently has " +
    threadCount + " CPU " + threadLabel + " configured. " + guidance + " The model was not loaded.";
}
