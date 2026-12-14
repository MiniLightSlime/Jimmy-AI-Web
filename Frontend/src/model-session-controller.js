// Coordinates the Wllama model session lifecycle. UI elements and mutable
// application state are supplied explicitly by the application entry point.
export function createModelSessionController(dependencies) {
  const {
    Wllama, loadModelWithFallback, MODEL_LOAD_TIMEOUT_MS,
    getEngine, setEngine, getIsLoadingModel, setIsLoadingModel, getIsGenerating,
    isRuntimeCleanupFailed, setRuntimeCleanupFailed,
    getSelectedModel, getSelectedModelMetadata, getGenerationSettings,
    getPerformanceSettings, getActivePerformanceConfig, setActivePerformanceConfig,
    getActiveRuntimeBackend, setActiveRuntimeBackend, isWebGPUAdapterAvailable,
    getLoadAttemptId, nextLoadAttemptId, getLoadStartedAt, setLoadStartedAt,
    getCurrentLoadStage, setCurrentLoadStage, getElapsedInterval, setElapsedInterval,
    getPerformanceConfig, getModelLoadBlockReason, getModelMemoryWarning, getModelGenerationPreset, getLoadErrorMessage,
    modelPicker, modelNote, codingModelNote, loadProgress, loadWarning, loadElapsed, loadButton,
    changeModelButton, input, sendButton, codingInput, codingSendButton, codingLoadModel,
    clearButton, codingClearButton,
    setStatus, setLoadStage, applyModelGenerationPreset, addDiagnostic, updateProgress,
    runPreflightChecks, stopLoadTimer, getWorkspaceTranscript, welcome, codingWelcome,
    getSelectedModelContextNote, updatePerformanceUI, withTimeout, addMessage
  } = dependencies;

  async function loadModel() {
    if (getEngine() || getIsLoadingModel() || isRuntimeCleanupFailed()) return;
    if (!getSelectedModel()) {
      modelPicker.click();
      return;
    }
  
    const loadBlockReason = getModelLoadBlockReason(getSelectedModel(), getPerformanceConfig());
    if (loadBlockReason) {
      modelNote.hidden = false;
      modelNote.textContent = loadBlockReason;
      codingModelNote.textContent = loadBlockReason;
      loadProgress.hidden = true;
      loadWarning.hidden = true;
      loadButton.disabled = false;
      loadButton.textContent = "Load selected model";
      changeModelButton.hidden = false;
      changeModelButton.disabled = false;
      input.disabled = true;
      sendButton.disabled = true;
      codingInput.disabled = true;
      codingSendButton.disabled = true;
      codingLoadModel.hidden = false;
      setStatus("Multi-threading required", "offline");
      return;
    }
  
    const warning = getModelMemoryWarning(getSelectedModel().size, getPerformanceConfig().hardware.memory);
    if (warning && !window.confirm(warning + "\n\nContinue loading this model?")) return;
  
    setIsLoadingModel(true);
    const attemptId = nextLoadAttemptId();
    let attemptEngine = null;
  
    loadButton.disabled = true;
    changeModelButton.disabled = true;
    loadButton.textContent = "Loading model…";
    modelNote.textContent = "Running compatibility checks before loading the model.";
    loadProgress.hidden = false;
    loadWarning.hidden = true;
    setLoadStartedAt(Date.now());
    const loadDeadlineAt = performance.now() + MODEL_LOAD_TIMEOUT_MS;
    setCurrentLoadStage("Starting");
    loadElapsed.textContent = "Elapsed: 0:00";
    updateProgress(null, "Starting diagnostics…");
    addDiagnostic("Load attempt started", "Attempt " + attemptId);
    setElapsedInterval(setInterval(() => {
      const seconds = Math.floor((Date.now() - getLoadStartedAt()) / 1000);
      loadElapsed.textContent = "Elapsed: " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
      if (seconds >= 120) loadWarning.hidden = false;
    }, 1000));
  
    try {
      await runPreflightChecks(loadDeadlineAt);
      if (attemptId !== getLoadAttemptId()) throw new Error("This model-load attempt was superseded.");
  
      // Apply this model's preset before runtime sizing, not after load.
      applyModelGenerationPreset(getSelectedModel());
      const performance = getPerformanceConfig();
      const modelPreset = getModelGenerationPreset(getSelectedModelMetadata()?.identity) ||
        getModelGenerationPreset(getSelectedModel()?.name);
      const modelRuntimeConfig = {
        ...performance.config,
        ...(modelPreset?.reasoning ? { reasoning: getGenerationSettings().reasoningMode !== "direct" } : {})
      };
      const runtimeLogger = {
        debug: () => addDiagnostic("Wllama debug event"),
        log: () => addDiagnostic("Wllama log event"),
        warn: () => addDiagnostic("Wllama warning event"),
        error: () => addDiagnostic("Wllama worker error event")
      };
      const createAttemptEngine = () => {
        setLoadStage("Creating Wllama instance…");
        const instance = new Wllama(
          { default: window.JIMMY_WASM_DEFAULT },
          { logger: runtimeLogger }
        );
        addDiagnostic("Wllama constructor", "Completed");
        setLoadStage("Configuring compatibility runtime…");
        instance.setCompat({ wasm: window.JIMMY_WASM_COMPAT });
        addDiagnostic("Compatibility runtime", "Configured; Wllama selects the supported build");
        return instance;
      };
  
      setLoadStage("Starting model runtime…", "Starting local WebAssembly runtime…");
      addDiagnostic("Runtime handoff", "Calling Wllama loadModel() with the selected runtime policy");
      const loadResult = await loadModelWithFallback({
        createEngine: createAttemptEngine,
        model: getSelectedModel(),
        runtimeConfig: modelRuntimeConfig,
        useGPU: getPerformanceSettings().useGPU,
        adapterAvailable: isWebGPUAdapterAvailable(),
        withTimeout,
        timeoutMs: Math.max(0, loadDeadlineAt - window.performance.now()),
        timeoutMessage: () => "Model loading exceeded the 10-minute overall limit, including compatibility checks and GPU/CPU attempts. Last stage: " + getCurrentLoadStage() + ".",
        onEngine: (instance) => { attemptEngine = instance; },
        onDiagnostic: addDiagnostic
      });
      const runtimeConfig = loadResult.config;
      addDiagnostic("Model load", "Wllama loadModel() completed");
  
      if (attemptId !== getLoadAttemptId()) throw new Error("This model-load attempt was superseded.");
      setEngine(loadResult.engine);
      setActivePerformanceConfig({ ...runtimeConfig, useGPU: getPerformanceSettings().useGPU });
      setActiveRuntimeBackend(loadResult.backend);
  
      attemptEngine = null;
      updatePerformanceUI();
      addDiagnostic("Model load", "Promise resolved");
      stopLoadTimer();
      updateProgress(100, "Model loaded");
      loadProgress.hidden = true;
      changeModelButton.hidden = false;
      // Keep the model status visible so users can tell which backend loaded.
      modelNote.hidden = false;
      input.disabled = false;
      sendButton.disabled = false;
      codingInput.disabled = false;
      codingSendButton.disabled = false;
      codingLoadModel.hidden = true;
      if (getWorkspaceTranscript("chat").length) welcome.hidden = true;
      if (getWorkspaceTranscript("coding").length) codingWelcome.hidden = true;
      codingModelNote.textContent = "Using the same model. Separate coding chat.";
      input.placeholder = "Message Jimmy…";
      loadButton.hidden = true;
      modelNote.textContent = (getActiveRuntimeBackend() === "webgpu-requested"
        ? "WebGPU requested. GPU use may vary."
        : getActiveRuntimeBackend() === "cpu-fallback"
          ? "GPU unavailable. Using CPU."
          : getPerformanceSettings().useGPU
            ? "No compatible GPU. Using CPU."
            : "Using CPU.") + getSelectedModelContextNote();
      setStatus(getActiveRuntimeBackend() === "webgpu-requested"
        ? "Ready · WebGPU requested"
        : getActiveRuntimeBackend() === "cpu-fallback"
          ? "Ready · CPU fallback"
          : "Ready · CPU", "connected");
      addDiagnostic("Ready", "Model loaded successfully");
      input.focus();
    } catch (error) {
      addDiagnostic("Load failed", error);
      addDiagnostic("Failure stage", getCurrentLoadStage());
      stopLoadTimer();
      loadProgress.hidden = false;
      updateProgress(null, "Loading failed");
      loadWarning.hidden = false;
      modelNote.textContent = getLoadErrorMessage(error);
  
      let cleanupSucceeded = !error.cleanupFailed;
      if (error.cleanupFailed) {
        setRuntimeCleanupFailed(true);
        attemptEngine = null;
        addDiagnostic("Cleanup failed", "The GPU runtime could not be stopped safely; reload this page before retrying");
      }
      if (attemptEngine) {
        addDiagnostic("Cleanup", "Requesting shutdown of this load attempt");
        try {
          await withTimeout(attemptEngine.exit(), 5000, "Wllama shutdown did not finish within 5 seconds.");
          addDiagnostic("Cleanup", "Wllama shutdown completed");
        } catch (cleanupError) {
          cleanupSucceeded = false;
          setRuntimeCleanupFailed(true);
          addDiagnostic("Cleanup failed", cleanupError);
        }
        attemptEngine = null;
      }
  
      if (attemptId === getLoadAttemptId()) {
        setEngine(null);
        setActivePerformanceConfig(null);
        setActiveRuntimeBackend(null);
        setIsLoadingModel(false);
        if (cleanupSucceeded) {
          loadButton.disabled = false;
          loadButton.textContent = "Try loading again";
          changeModelButton.hidden = false;
          changeModelButton.disabled = false;
        } else {
          loadButton.disabled = true;
          loadButton.textContent = "Reload page to retry";
          changeModelButton.hidden = false;
          changeModelButton.disabled = true;
          modelNote.textContent = "Jimmy could not confirm that the old runtime stopped. Reload this page before trying again, to avoid overlapping WebAssembly workers.";
        }
        input.disabled = true;
        sendButton.disabled = true;
        codingInput.disabled = true;
        codingSendButton.disabled = true;
        codingLoadModel.hidden = false;
        codingModelNote.textContent = "No model is currently loaded. Choose one from the Chat tab or here.";
        setStatus("Model unavailable", "offline");
        addMessage("I couldn't load the local model: " + getLoadErrorMessage(error), "error");
      }
    } finally {
      if (attemptId === getLoadAttemptId()) {
        setIsLoadingModel(false);
        updatePerformanceUI();
      }
    }
  }
  async function switchLoadedModel(file) {
    if (!getEngine() || getIsGenerating() || getIsLoadingModel() || isRuntimeCleanupFailed()) return;
  
    const previousEngine = getEngine();
    setEngine(null);
    setActivePerformanceConfig(null);
    setActiveRuntimeBackend(null);
    input.disabled = true;
    sendButton.disabled = true;
    codingInput.disabled = true;
    codingSendButton.disabled = true;
    clearButton.disabled = true;
    codingClearButton.disabled = true;
    changeModelButton.disabled = true;
    setStatus("Switching local model…", "loading");
    modelNote.textContent = "Stopping the current model before loading the replacement…";
  
    try {
      await withTimeout(previousEngine.exit(), 10000, "The current model runtime did not shut down within 10 seconds.");
      addDiagnostic("Model switch", "Previous model stopped cleanly; loading the replacement");
    } catch (error) {
      setRuntimeCleanupFailed(true);
      addDiagnostic("Model switch cleanup failed", error);
      setStatus("Model switch failed · reload required", "offline");
      modelNote.textContent = "Jimmy could not confirm that the current runtime stopped safely. Reload this page before trying another model.";
      loadButton.hidden = false;
      loadButton.disabled = true;
      loadButton.textContent = "Reload page to recover";
      changeModelButton.disabled = true;
      clearButton.disabled = false;
      codingClearButton.disabled = false;
      updatePerformanceUI();
      return;
    }
  
    loadButton.hidden = false;
    loadButton.disabled = false;
    loadButton.textContent = "Load selected model";
    clearButton.disabled = false;
    codingClearButton.disabled = false;
    await loadModel();
  }
  
  
  

  return { loadModel, switchLoadedModel };
}
