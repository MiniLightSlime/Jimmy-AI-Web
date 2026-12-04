export async function loadModelWithFallback({
  createEngine, model, runtimeConfig, useGPU, adapterAvailable,
  withTimeout, timeoutMs, timeoutMessage, now = () => Date.now(),
  onEngine = () => {}, onDiagnostic = () => {}
}) {
  // GPU initialization and CPU fallback share one deadline, including preflight time passed by the caller.
  const getTimeoutMessage = () => typeof timeoutMessage === "function"
    ? timeoutMessage()
    : timeoutMessage || "Model loading timed out.";
  const deadline = now() + Math.max(0, timeoutMs);
  if (deadline <= now()) {
    const error = new Error(getTimeoutMessage());
    error.code = "MODEL_LOAD_TIMEOUT";
    throw error;
  }
  let engine = createEngine();
  onEngine(engine);
  const gpuAttempt = Boolean(useGPU && adapterAvailable);
  let config = { ...runtimeConfig };
  if (gpuAttempt) {
    delete config.n_gpu_layers;
    onDiagnostic("GPU load attempt", "WebGPU requested; Wllama may offload supported layers automatically, but actual GPU layer use is not reported");
  } else {
    config.n_gpu_layers = 0;
    onDiagnostic("GPU policy", useGPU
      ? "No compatible WebGPU adapter was available; using CPU-only inference"
      : "GPU acceleration disabled; n_gpu_layers=0 enforces CPU-only inference");
  }
  const load = async (candidate, candidateConfig) => {
    const remainingMs = deadline - now();
    if (remainingMs <= 0) {
      const error = new Error(getTimeoutMessage());
      error.code = "MODEL_LOAD_TIMEOUT";
      throw error;
    }
    const message = getTimeoutMessage();
    try {
      return await withTimeout(candidate.loadModel([model], candidateConfig), remainingMs, message);
    } catch (error) {
      if (error?.message === message) error.code = "MODEL_LOAD_TIMEOUT";
      throw error;
    }
  };
  onDiagnostic("Model load parameters", config);
  try {
    await load(engine, config);
    return { engine, config, backend: gpuAttempt ? "webgpu-requested" : "cpu" };
  } catch (gpuError) {
    if (!gpuAttempt) throw gpuError;
    onDiagnostic("GPU model loading failed; attempting CPU fallback", gpuError);
    try {
      await withTimeout(engine.exit(), 5000, "The failed GPU runtime did not shut down within 5 seconds.");
      onEngine(null);
    } catch (cleanupError) {
      onEngine(null);
      const fatalError = new Error("GPU initialization failed and the runtime could not be shut down safely. Reload Jimmy before trying again.");
      fatalError.cleanupFailed = true;
      fatalError.cause = cleanupError;
      throw fatalError;
    }
    if (deadline - now() <= 0) {
      const timeoutError = new Error(getTimeoutMessage());
      timeoutError.code = "MODEL_LOAD_TIMEOUT";
      throw timeoutError;
    }
    engine = createEngine();
    onEngine(engine);
    config = { ...runtimeConfig, n_gpu_layers: 0 };
    onDiagnostic("CPU fallback", "Retrying model loading with n_gpu_layers=0 using the time remaining in the original 10-minute load budget");
    onDiagnostic("CPU fallback parameters", config);
    try {
      await load(engine, config);
    } catch (cpuError) {
      if (cpuError?.code === "MODEL_LOAD_TIMEOUT") throw cpuError;
      const fallbackError = new Error(
        "GPU model loading failed and CPU fallback also failed. GPU error: " +
        (gpuError?.message || String(gpuError)) +
        " CPU error: " + (cpuError?.message || String(cpuError))
      );
      fallbackError.cause = cpuError;
      fallbackError.gpuError = gpuError;
      throw fallbackError;
    }
    onDiagnostic("CPU fallback", "Model loaded successfully in CPU-only mode");
    return { engine, config, backend: "cpu-fallback", gpuError };
  }
}
