import assert from "node:assert/strict";
import { createModelSessionController } from "../src/model-session-controller.js";

globalThis.window = { performance };

function makeElement() {
  return {
    hidden: false,
    disabled: false,
    textContent: "",
    value: "",
    click() { this.clicked = true; },
    focus() { this.focused = true; }
  };
}

function createHarness({ preflight = async () => {}, load = null, initialEngine = null, preset = null, reasoningMode = "direct", withTimeout = promise => promise } = {}) {
  const state = {
    engine: initialEngine,
    loading: false,
    cleanupFailed: false,
    attemptId: 0,
    startedAt: 0,
    interval: null,
    performance: null,
    backend: null,
    status: ""
  };
  const elements = Object.fromEntries([
    "modelPicker", "modelNote", "loadProgress", "loadWarning",
    "loadButton", "changeModelButton", "input", "sendButton", "codingInput",
    "codingSendButton", "clearButton", "codingClearButton",
    "loadElapsed"
  ].map(name => [name, makeElement()]));
  const dependencies = {
    Wllama: class {},
    loadModelWithFallback: load || (async () => { throw new Error("Unexpected model loader call"); }),
    MODEL_LOAD_TIMEOUT_MS: 1000,
    getEngine: () => state.engine,
    setEngine: value => { state.engine = value; },
    getIsLoadingModel: () => state.loading,
    setIsLoadingModel: value => { state.loading = value; },
    getIsGenerating: () => false,
    isRuntimeCleanupFailed: () => state.cleanupFailed,
    setRuntimeCleanupFailed: value => { state.cleanupFailed = value; },
    getSelectedModel: () => ({ name: "smoke-test.gguf", size: 1024 }),
    getSelectedModelMetadata: () => null,
    getGenerationSettings: () => ({ reasoningMode }),
    getPerformanceSettings: () => ({ useGPU: false }),
    getActivePerformanceConfig: () => state.performance,
    setActivePerformanceConfig: value => { state.performance = value; },
    getActiveRuntimeBackend: () => state.backend,
    setActiveRuntimeBackend: value => { state.backend = value; },
    isWebGPUAdapterAvailable: () => false,
    getLoadAttemptId: () => state.attemptId,
    nextLoadAttemptId: () => ++state.attemptId,
    getLoadStartedAt: () => state.startedAt,
    setLoadStartedAt: value => { state.startedAt = value; },
    getCurrentLoadStage: () => "Preflight",
    setCurrentLoadStage: () => {},
    getElapsedInterval: () => state.interval,
    setElapsedInterval: value => { state.interval = value; },
    getPerformanceConfig: () => ({ config: { n_ctx: 4096 }, hardware: { memory: 8 } }),
    getModelLoadBlockReason: () => null,
    getModelMemoryWarning: () => null,
    getModelGenerationPreset: () => preset,
    getLoadErrorMessage: error => error.message,
    ...elements,
    setStatus: message => { state.status = message; },
    setLoadStage: () => {},
    applyModelGenerationPreset: () => {},
    addDiagnostic: () => {},
    updateProgress: () => {},
    runPreflightChecks: preflight,
    stopLoadTimer: () => {
      if (state.interval !== null) clearInterval(state.interval);
      state.interval = null;
    },
    getWorkspaceTranscript: () => [],
    welcome: makeElement(),
    codingWelcome: makeElement(),
    getSelectedModelContextNote: () => " Context: 4,096 tokens.",
    updatePerformanceUI: () => {},
    withTimeout,
    addMessage: () => {}
  };
  return { controller: createModelSessionController(dependencies), state, elements };
}

const successEngine = { async exit() {} };
const successful = createHarness({
  load: async ({ onEngine }) => {
    onEngine(successEngine);
    return {
      engine: successEngine,
      config: { n_ctx: 4096 },
      backend: "cpu"
    };
  }
});
await successful.controller.loadModel();
assert.equal(successful.state.engine, successEngine, "A successful load should install the returned engine.");
assert.equal(successful.state.loading, false, "A successful load must clear the loading state.");
assert.equal(successful.state.status, "Ready · CPU", "A successful CPU load should report ready.");
assert.equal(successful.elements.loadButton.hidden, false, "The primary model action should remain visible after loading.");
assert.equal(successful.elements.loadButton.textContent, "Change model · smoke-test.gguf",
  "The primary model action should identify the loaded model and allow switching.");
assert.equal(successful.elements.input.disabled, false, "Chat input should unlock after success.");
assert.equal(successful.state.interval, null, "The elapsed timer must stop after success.");

const reasoningPreset = {
  reasoning: true,
  reasoningTargetTokens: 1024
};
let capturedRuntimeConfig = null;
const reasoningLoad = createHarness({
  preset: reasoningPreset,
  reasoningMode: "thinking",
  load: async ({ runtimeConfig, onEngine }) => {
    capturedRuntimeConfig = runtimeConfig;
    onEngine(successEngine);
    return { engine: successEngine, config: runtimeConfig, backend: "cpu" };
  }
});
await reasoningLoad.controller.loadModel();
assert.equal(capturedRuntimeConfig.reasoning, true);
assert.equal(Object.hasOwn(capturedRuntimeConfig, "reasoning_budget_tokens"), false,
  "Soft reasoning targets must not be passed to Wllama as a hard runtime budget.");

const failed = createHarness({
  preflight: async () => { throw new Error("Synthetic preflight failure"); }
});
await failed.controller.loadModel();
assert.equal(failed.state.engine, null, "A preflight failure must not install an engine.");
assert.equal(failed.state.loading, false, "A preflight failure must clear the loading state.");
assert.equal(failed.state.status, "Model unavailable", "A preflight failure should leave a clear unavailable state.");
assert.equal(failed.elements.loadButton.textContent, "Retry loading smoke-test.gguf",
  "A recoverable preflight failure should offer a retry.");
assert.equal(failed.elements.input.disabled, true, "Chat input must remain disabled without a model.");
assert.equal(failed.state.interval, null, "The elapsed timer must stop after failure.");

const selectedDuringLoad = createHarness({
  preflight: async () => { throw new Error("Synthetic preflight failure"); }
});
selectedDuringLoad.state.loading = true;
selectedDuringLoad.elements.modelPicker.value = "replacement.gguf";
await selectedDuringLoad.controller.loadModel();
assert.equal(selectedDuringLoad.state.attemptId, 0,
  "A second load request must not create a competing model-load attempt.");

const unsafeEngine = {
  async exit() { throw new Error("Synthetic worker shutdown failure"); }
};
const unsafeFailure = createHarness({
  load: async ({ onEngine }) => {
    onEngine(unsafeEngine);
    throw new Error("Synthetic runtime initialization failure");
  }
});
await unsafeFailure.controller.loadModel();
assert.equal(unsafeFailure.state.cleanupFailed, true,
  "A failed worker shutdown must permanently block another load attempt in this page session.");
assert.equal(unsafeFailure.elements.loadButton.disabled, true);
assert.equal(unsafeFailure.elements.loadButton.textContent, "Reload page to retry");
assert.match(unsafeFailure.elements.modelNote.textContent, /Reload this page/);

const switchEngine = {
  async exit() { throw new Error("Synthetic previous-model shutdown failure"); }
};
const unsafeSwitch = createHarness({
  initialEngine: switchEngine,
  withTimeout: promise => promise
});
await unsafeSwitch.controller.switchLoadedModel({ name: "replacement.gguf" });
assert.equal(unsafeSwitch.state.cleanupFailed, true,
  "A model switch must stop if the previous runtime cannot be confirmed shut down.");
assert.equal(unsafeSwitch.state.engine, null);
assert.match(unsafeSwitch.state.status, /reload required/);
assert.equal(unsafeSwitch.elements.changeModelButton.disabled, true);

console.log("Model session controller lifecycle tests passed.");
