import { Wllama } from "@wllama/wllama";
import { createRuntimeDiagnostics } from "./runtime-diagnostics.js";
import { loadModelWithFallback } from "./model-loader.js";
import { fitPromptMessages } from "./prompt-budget.js";
import { createConversationScrollController } from "./conversation-scroll.js";
import { createSamplingOptions } from "./sampling-options.js";
import { getModelGenerationPreset } from "./model-generation-presets.js";
import { systemPrompt } from "./prompts.js";
import { buildPerformanceConfig, getModelMemoryWarning } from "./runtime-config.js";
import { inspectGgufMetadata } from "./gguf-metadata.js";
import { collectChatStream } from "./stream-reader.js";
import { createStreamBatcher } from "./stream-batcher.js";
import "./styles.css";

// Register the offline app shell only on HTTPS. The standalone file:// package does not need a service worker.
if (window.isSecureContext && "serviceWorker" in navigator) {
  navigator.serviceWorker.register(new URL("./sw.js", document.baseURI).href)
    .catch(error => console.warn("Jimmy could not register its offline service worker:", error));
}

const MAX_HISTORY_MESSAGES = 4;
const MODEL_LOAD_TIMEOUT_MS = 10 * 60 * 1000;
// Wllama applies the GGUF chat template during completion; leave a safety
// cushion because this estimate tokenizes role/content text, not the template.
const PROMPT_TEMPLATE_RESERVE_TOKENS = 384;
const appStartedAt = performance.now();
const DIAGNOSTICS_STORAGE_KEY = "jimmyRuntimeDiagnosticsEnabled";

function readDiagnosticsPreference() {
  try {
    return localStorage.getItem(DIAGNOSTICS_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

const form = document.querySelector("#chat-form");
const input = document.querySelector("#message-input");
const messagesElement = document.querySelector("#messages");
const conversationElement = document.querySelector(".conversation");
const conversationScroll = createConversationScrollController(conversationElement);
const welcome = document.querySelector("#welcome");
const statusElement = document.querySelector("#status");
const sendButton = document.querySelector("#send-button");
const stopButton = document.querySelector("#stop-button");
const clearButton = document.querySelector("#clear-chat");
const loadButton = document.querySelector("#load-model");
const changeModelButton = document.querySelector("#change-model");
const modelPicker = document.querySelector("#model-picker");
const modelNote = document.querySelector("#model-note");
const loadProgress = document.querySelector("#load-progress");
const progressBar = document.querySelector("#progress-bar");
const progressText = document.querySelector("#progress-text");
const loadElapsed = document.querySelector("#load-elapsed");
const loadWarning = document.querySelector("#load-warning");
const diagnosticLog = document.querySelector("#diagnostic-log");
const copyDiagnosticsButton = document.querySelector("#copy-diagnostics");
const runtimeDiagnosticsToggle = document.querySelector("#runtime-diagnostics-toggle");
const runtimeDiagnosticsPanel = document.querySelector("#runtime-diagnostics-panel");
const runtimeDiagnosticsSummary = document.querySelector("#runtime-diagnostics-summary");
const runtimeDiagnosticsLog = document.querySelector("#runtime-diagnostics-log");
const performanceMode = document.querySelector("#performance-mode");
const performanceSummary = document.querySelector("#performance-summary");
const performanceNote = document.querySelector("#performance-note");
const generationTemperature = document.querySelector("#generation-temperature");
const generationTopK = document.querySelector("#generation-top-k");
const generationTopP = document.querySelector("#generation-top-p");
const generationRepeat = document.querySelector("#generation-repeat");
const generationSummary = document.querySelector("#generation-summary");
const generationPresetNote = document.querySelector("#generation-preset-note");
const applyPerformanceButton = document.querySelector("#apply-performance-settings");
const responseLevel = document.querySelector("#response-level");
const responseNote = document.querySelector("#response-note");
const appElement = document.querySelector(".app");
const settingsDrawer = document.querySelector("#settings-drawer");
const settingsToggle = document.querySelector("#settings-toggle");
const settingsPanel = document.querySelector("#performance-panel");
const gpuAcceleration = document.querySelector("#gpu-acceleration");
const renderRuntimeDiagnostics = createRuntimeDiagnostics(runtimeDiagnosticsSummary, runtimeDiagnosticsLog);
for (const downloadSelect of document.querySelectorAll("[data-model-download-source]")) {
  downloadSelect.addEventListener("change", () => {
    const url = downloadSelect.value;
    if (!url) return;
    const downloadLink = document.createElement("a");
    downloadLink.href = url;
    downloadLink.target = "_blank";
    downloadLink.rel = "noopener noreferrer";
    document.body.append(downloadLink);
    downloadLink.click();
    downloadLink.remove();
    downloadSelect.value = "";
  });
}
let loadStartedAt = 0;
let elapsedInterval = null;
let engine = null;
let conversation = [systemPrompt];
let isGenerating = false;
let activeGenerationController = null;
let selectedModel = null;
let selectedModelMetadata = null;
let loadedModelFile = null;
let isLoadingModel = false;
let loadAttemptId = 0;
let runtimeCleanupFailed = false;
let loadingDiagnosticsEnabled = readDiagnosticsPreference();
let runtimeDiagnosticsEnabled = loadingDiagnosticsEnabled;

const PERFORMANCE_STORAGE_KEY = "jimmyPerformanceSettings";

const CRYSTAL_THEMES = {
  256: {
    name: "quartz",
    accent: "#aebbd0",
    bright: "#e8eef8",
    deep: "#3c4b62",
    rgb: "174, 187, 208",
    gradientStart: "#71829c"
  },
  512: {
    name: "amethyst",
    accent: "#a987e8",
    bright: "#e4d5ff",
    deep: "#4b3675",
    rgb: "169, 135, 232",
    gradientStart: "#7655ad"
  },
  1024: {
    name: "topaz",
    accent: "#e4ae55",
    bright: "#ffe0a0",
    deep: "#70501f",
    rgb: "228, 174, 85",
    gradientStart: "#996722"
  },
  2048: {
    name: "sapphire",
    accent: "#5f9af0",
    bright: "#c5dcff",
    deep: "#244c84",
    rgb: "95, 154, 240",
    gradientStart: "#3a6eae"
  },
  4096: {
    name: "emerald",
    accent: "#56c58b",
    bright: "#b7f0cd",
    deep: "#235b42",
    rgb: "86, 197, 139",
    gradientStart: "#347c59"
  },
  8192: {
    name: "ruby",
    accent: "#e96a7e",
    bright: "#ffc1cb",
    deep: "#733143",
    rgb: "233, 106, 126",
    gradientStart: "#a14156"
  }
};

function updateCrystalTheme() {
  const theme = CRYSTAL_THEMES[generationSettings.maxTokens] || CRYSTAL_THEMES[1024];
  const root = document.documentElement;
  root.dataset.crystal = theme.name;
  root.style.setProperty("--crystal", theme.accent);
  root.style.setProperty("--crystal-bright", theme.bright);
  root.style.setProperty("--crystal-deep", theme.deep);
  root.style.setProperty("--crystal-rgb", theme.rgb);
  root.style.setProperty("--crystal-gradient-start", theme.gradientStart);
}


function readPerformanceSettings() {
  const defaults = { mode: "balanced", useGPU: false };
  try {
    const saved = JSON.parse(localStorage.getItem(PERFORMANCE_STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object") return defaults;
    return {
      mode: ["conservative", "balanced", "performance"].includes(saved.mode) ? saved.mode : defaults.mode,
      useGPU: typeof saved.useGPU === "boolean" ? saved.useGPU : defaults.useGPU
    };
  } catch {
    return defaults;
  }
}

function clampInteger(value, minimum, maximum, fallback) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}

let performanceSettings = readPerformanceSettings();
const GPU_DEFAULT_MIGRATION_KEY = "jimmyGpuDefaultMigrationV043";
function migrateGpuPreferenceToCpuDefault() {
  try {
    if (localStorage.getItem(GPU_DEFAULT_MIGRATION_KEY) === "complete") return;
    // Existing installs may have saved GPU=true before CPU became the recommended default.
    performanceSettings.useGPU = false;
    localStorage.setItem(PERFORMANCE_STORAGE_KEY, JSON.stringify(performanceSettings));
    localStorage.setItem(GPU_DEFAULT_MIGRATION_KEY, "complete");
  } catch {
    // Keep this session CPU-only even when browser storage is unavailable.
    performanceSettings.useGPU = false;
  }
}
migrateGpuPreferenceToCpuDefault();
const GENERATION_STORAGE_KEY = "jimmyGenerationSettings";
function clampNumber(value, minimum, maximum, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}
function readGenerationSettings() {
  const defaults = { temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05, maxTokens: 1024 };
  try {
    const saved = JSON.parse(localStorage.getItem(GENERATION_STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object") return defaults;
    return {
      temperature: clampNumber(saved.temperature, 0, 2, defaults.temperature),
      topK: clampInteger(saved.topK, 1, 100, defaults.topK),
      topP: clampNumber(saved.topP, 0.05, 1, defaults.topP),
      repeatPenalty: clampNumber(saved.repeatPenalty, 1, 2, defaults.repeatPenalty),
      maxTokens: Number(saved.maxTokens) === 128 ? 256 :
        ([256, 512, 1024, 2048, 4096, 8192].includes(Number(saved.maxTokens)) ? Number(saved.maxTokens) : defaults.maxTokens)
    };
  } catch { return defaults; }
}
let generationSettings = readGenerationSettings();
function isOpenCoderModelSelected() {
  const identity = selectedModelMetadata?.identity || "";
  return /opencoder/i.test(identity) || /opencoder/i.test(selectedModel?.name || "");
}
function getModelNativeContextLimit() {
  const value = Number(selectedModelMetadata?.contextLength);
  if (Number.isFinite(value) && value > 0) return value;
  return isOpenCoderModelSelected() ? 4096 : null;
}
function getModelMaxResponseTokens() {
  const context = getModelNativeContextLimit();
  return context ? Math.max(256, Math.min(8192, context - 2048)) : 8192;
}
function updateModelTierAvailability() {
  const maximum = getModelMaxResponseTokens();
  for (const option of responseLevel.options) option.disabled = Number(option.value) > maximum;
  if (generationSettings.maxTokens > maximum) {
    const available = [...responseLevel.options].filter(option => !option.disabled).map(option => Number(option.value));
    generationSettings.maxTokens = Math.max(256, ...available);
    try { localStorage.setItem(GENERATION_STORAGE_KEY, JSON.stringify(generationSettings)); } catch {}
    updateCrystalTheme();
    updateGenerationControls();
  }
}
function getSelectedModelContextNote() {
  if (isOpenCoderModelSelected()) return " OpenCoder has a native 4,096-token context; Jimmy checks GGUF metadata where available and limits this model to the Sapphire response tier (2,048 output tokens).";
  const context = getModelNativeContextLimit();
  return context ? " GGUF metadata reports a native context of " + context.toLocaleString() + " tokens; Jimmy reserves at least 2,048 tokens for the prompt and limits output accordingly." : "";
}
let activePerformanceConfig = null;
let activeRuntimeBackend = null;
let webGPUAdapterAvailable = false;
let wasmPreflightPromise = null;

function getResponseRuntimeConfig() {
  const responseTokens = generationSettings.maxTokens;
  // Reserve context for the system prompt and recent conversation. Context and
  // batch are initialization-time Wllama settings, so changing either reloads.
  const n_ctx = responseTokens >= 8192 ? 16384 : responseTokens >= 4096 ? 8192 : responseTokens >= 2048 ? 4096 : 2048;
  const n_batch = responseTokens >= 2048 ? 512 : responseTokens >= 1024 ? 256 : 128;
  return { n_ctx, n_batch };
}

function getEffectiveResponseLimit() {
  const activeContext = activePerformanceConfig?.n_ctx ?? getPerformanceConfig().config.n_ctx;
  const responseSpace = Math.max(128, activeContext - 1024);
  return Math.min(generationSettings.maxTokens, responseSpace);
}

function hasPendingRuntimeChanges() {
  if (!engine || !activePerformanceConfig) return false;
  const selected = getPerformanceConfig().config;
  return selected.n_threads !== activePerformanceConfig.n_threads ||
    selected.n_ctx !== activePerformanceConfig.n_ctx ||
    selected.n_batch !== activePerformanceConfig.n_batch ||
    selected.n_ubatch !== activePerformanceConfig.n_ubatch ||
    performanceSettings.useGPU !== activePerformanceConfig.useGPU;
}

function updateResponseUI() {
  const selected = getPerformanceConfig().config;
  responseLevel.value = String(generationSettings.maxTokens);
  const activeContext = activePerformanceConfig?.n_ctx;
  const selectedLimit = generationSettings.maxTokens;
  const contextLimited = Boolean(engine && activeContext && selectedLimit > Math.max(128, activeContext - 1024));
  const state = engine
    ? (hasPendingRuntimeChanges() ? " · restart required to apply" : contextLimited ? " · live limit " + getEffectiveResponseLimit().toLocaleString() : " · active")
    : " · used on next load";
  responseNote.hidden = false;
  responseNote.textContent = "Selected context " + selected.n_ctx.toLocaleString() +
    " · batch " + selected.n_batch.toLocaleString() +
    " · microbatch " + selected.n_ubatch.toLocaleString() +
    " · max " + generationSettings.maxTokens.toLocaleString() + " response tokens" + state + ".";
}

function savePerformanceSettings() {
  try {
    localStorage.setItem(PERFORMANCE_STORAGE_KEY, JSON.stringify(performanceSettings));
  } catch {
    // Settings still work for this page session if local storage is unavailable.
  }
}

function detectHardwareProfile() {
  const cores = Math.max(1, Number(navigator.hardwareConcurrency) || 2);
  const memory = Number(navigator.deviceMemory);
  const hasMemoryEstimate = Number.isFinite(memory) && memory > 0;
  const multithreadingAvailable = Boolean(window.crossOriginIsolated && typeof SharedArrayBuffer === "function");
  return {
    cores,
    memory: hasMemoryEstimate ? memory : null,
    multithreadingAvailable
  };
}

function getPerformanceConfig() {
  const detected = detectHardwareProfile();
  return buildPerformanceConfig({
    responseTokens: generationSettings.maxTokens,
    profile: performanceSettings.mode,
    cores: detected.cores,
    memory: detected.memory,
    multithreadingAvailable: detected.multithreadingAvailable,
    modelContextLength: getModelNativeContextLimit(),
    modelSizeBytes: selectedModel?.size || 0
  });
}

function updatePerformanceUI() {
  updateModelTierAvailability();
  const selected = getPerformanceConfig();
  const names = {
    conservative: "Conservative",
    balanced: "Balanced",
    performance: "Performance"
  };
  performanceSummary.textContent = `${names[selected.profile]} · up to ${selected.config.n_threads} CPU thread(s) · context ${selected.config.n_ctx.toLocaleString()} · batch ${selected.config.n_batch} · microbatch ${selected.config.n_ubatch}.`;
  gpuAcceleration.checked = performanceSettings.useGPU;
  const runtimeSettingsBusy = isLoadingModel || isGenerating || runtimeCleanupFailed;
  gpuAcceleration.disabled = runtimeSettingsBusy;
  performanceMode.disabled = runtimeSettingsBusy;
  responseLevel.disabled = runtimeSettingsBusy;
  changeModelButton.disabled = runtimeSettingsBusy || runtimeCleanupFailed;

  const memoryText = selected.hardware.memory
    ? `approximately ${selected.hardware.memory} GB memory reported`
    : "memory estimate unavailable";
  const threadingText = selected.hardware.multithreadingAvailable
    ? `Browser multi-threading is available; this profile requests up to ${selected.requestedThreads} thread(s).`
    : "This launch does not expose cross-origin isolation and SharedArrayBuffer, so CPU inference is limited to one thread regardless of profile.";
  const limits = selected.memoryLimits;
  performanceNote.textContent = `Detected ${selected.hardware.cores} logical CPU thread(s); ${memoryText}. ${threadingText} Profiles target 25%, 50%, or 100% of logical CPUs, with approximate device-memory caps applied in every profile. Conservative caps context at 4,096 tokens and batch at 128; Balanced and Performance also obey the detected memory ceiling instead of requesting unrestricted context. The current safety ceiling is ${limits.maxContext.toLocaleString()} context tokens, batch ${limits.maxBatch}, microbatch ${limits.maxMicrobatch}, and up to ${limits.maxThreads} worker thread(s). Unknown memory estimates use conservative defaults. Large model files receive stricter limits and a pre-load warning. The six gemstone tiers remain visible, while the effective output limit is shown below. GPU acceleration is configured separately.`;
  applyPerformanceButton.disabled = !engine || !hasPendingRuntimeChanges() || isGenerating || isLoadingModel || runtimeCleanupFailed;
  updateResponseUI();
}

function updatePerformanceSetting(key, value) {
  performanceSettings[key] = value;
  savePerformanceSettings();
  updatePerformanceUI();
}
function updateGenerationControls() {
  generationTemperature.value = String(generationSettings.temperature);
  generationTopK.value = String(generationSettings.topK);
  generationTopP.value = String(generationSettings.topP);
  generationRepeat.value = String(generationSettings.repeatPenalty);
  document.querySelector("#temperature-value").textContent = generationSettings.temperature.toFixed(1);
  generationSummary.textContent = "Next reply: temperature " + generationSettings.temperature.toFixed(1) +
    ", top-k " + generationSettings.topK + ", top-p " + generationSettings.topP.toFixed(2) +
    ", repeat penalty " + generationSettings.repeatPenalty.toFixed(2) +
    ", up to " + getEffectiveResponseLimit().toLocaleString() + " tokens.";
}

function saveGenerationSettings() {
  try { localStorage.setItem(GENERATION_STORAGE_KEY, JSON.stringify(generationSettings)); } catch {}
}

function applyModelGenerationPreset(modelFile) {
  const preset = getModelGenerationPreset(modelFile?.name);
  if (!preset) {
    generationPresetNote.textContent = "No recommended preset is registered for this model. Existing generation settings were kept.";
    addDiagnostic("Generation preset", "No matching model preset; existing settings retained");
    return false;
  }

  generationSettings = { ...generationSettings, ...preset.settings };
  saveGenerationSettings();
  updateGenerationControls();
  generationPresetNote.textContent = "Automatically applied " + preset.label + " settings from " + preset.source + ". You can adjust them manually; selecting another model applies its preset.";
  addDiagnostic("Generation preset applied", preset.label, preset.settings);
  return true;
}

function updateGenerationSetting(key, value) {
  if (key === "maxTokens" && isOpenCoderModelSelected()) value = Math.min(Number(value), 2048);
  if (key === "topP") value = clampNumber(value, 0.05, 1, 1);
  generationSettings[key] = value;
  updateCrystalTheme();
  saveGenerationSettings();
  updateGenerationControls();
  updatePerformanceUI();
}

function setStatus(message, state = "loading") {
  statusElement.textContent = message;
  statusElement.dataset.state = state;
}

function stopGeneration() {
  if (!isGenerating || !activeGenerationController || activeGenerationController.signal.aborted) return;
  activeGenerationController.abort();
  stopButton.disabled = true;
  stopButton.textContent = "Stopping…";
  setStatus("Stopping generation…", "loading");
}

function updateProgress(percent, label) {
  if (Number.isFinite(percent)) {
    const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
    progressBar.value = safePercent;
    progressBar.removeAttribute("aria-valuetext");
    progressText.textContent = `${safePercent}% · ${label}`;
  } else {
    progressBar.removeAttribute("value");
    progressBar.setAttribute("aria-valuetext", label);
    progressText.textContent = label;
  }
}

function stopLoadTimer() {
  if (elapsedInterval) clearInterval(elapsedInterval);
  elapsedInterval = null;
}

const diagnosticEntries = [];
let currentLoadStage = "Idle";

function sanitizeDiagnosticText(value) {
  return String(value)
    .replace(/\b(?:https?|file|blob):\/\/[^\s"'<>]+/gi, "[URL removed]")
    .replace(/\b[A-Z]:\\[^\s"'<>]*/gi, "[local path removed]")
    .replace(/(?:^|[\s"'(])\/(?:home|Users|mnt|tmp|private|var|root)\/[^\s"'<>)]*/g, " [local path removed]")
    .replace(/\b[^\\/\s"'<>]+\.(?:gguf|ggml|bin)\b/gi, "[model filename removed]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removed]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[IP address removed]")
    .replace(/\b(?:[0-9A-F]{2}[:-]){5}[0-9A-F]{2}\b/gi, "[hardware address removed]");
}

function formatDiagnosticValue(value) {
  if (value instanceof Error) {
    return (value.name || "Error") + ": " + sanitizeDiagnosticText(value.message || "No error message supplied");
  }
  if (typeof value === "string") return sanitizeDiagnosticText(value);
  if (value && typeof value === "object" && "isTrusted" in value) {
    const error = value.error;
    return JSON.stringify({
      type: value.type || "worker-error",
      message: sanitizeDiagnosticText(value.message || "No message supplied by browser"),
      line: value.lineno || null,
      column: value.colno || null,
      errorName: error?.name || null,
      errorMessage: error?.message ? sanitizeDiagnosticText(error.message) : null
    });
  }
  try {
    return JSON.stringify(value, (key, item) => {
      if (/^(?:filename|filepath|path|url|stack|userAgent|platform|modelName|modelBytes)$/i.test(key)) return "[redacted]";
      return typeof item === "string" ? sanitizeDiagnosticText(item) : item;
    });
  } catch {
    return sanitizeDiagnosticText(value);
  }
}

function addDiagnostic(label, ...values) {
  if (!loadingDiagnosticsEnabled) return;
  const elapsed = Math.max(0, Math.floor((performance.now() - appStartedAt) / 1000));
  const stamp = Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0");
  const detail = values.map(formatDiagnosticValue).filter(Boolean).join(" ");
  const line = "[" + stamp + "] " + label + (detail ? ": " + detail : "");
  diagnosticEntries.push(line);
  if (diagnosticEntries.length > 100) diagnosticEntries.shift();
  diagnosticLog.textContent = diagnosticEntries.join("\n");
  diagnosticLog.scrollTop = diagnosticLog.scrollHeight;
}

function setLoadStage(stage, status = stage) {
  currentLoadStage = stage;
  updateProgress(null, stage);
  setStatus(status);
  addDiagnostic("Stage", stage);
}

renderRuntimeDiagnostics(null);
function withTimeout(promise, timeoutMs, message) {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timeoutId));
}

async function testBlobWorker() {
  if (typeof Worker !== "function" || typeof Blob !== "function" || !URL.createObjectURL) {
    throw new Error("This browser does not expose the Blob Worker APIs required by the embedded runtime.");
  }
  const workerUrl = URL.createObjectURL(new Blob(["self.postMessage('classic-worker-ok');"], { type: "text/javascript" }));
  let worker = null;
  try {
    // The package workflow patches Wllama to use classic Blob workers for file:// compatibility.
    worker = new Worker(workerUrl);
    const response = await withTimeout(new Promise((resolve, reject) => {
      worker.onmessage = (event) => resolve(event.data);
      worker.onerror = (event) => {
        const detail = [
          sanitizeDiagnosticText(event.message || "No browser error message"),
          event.lineno ? "line " + event.lineno : "",
          event.colno ? "column " + event.colno : ""
        ].filter(Boolean).join(" · ");
        reject(new Error("Classic Blob Worker startup failed: " + detail));
      };
      worker.onmessageerror = () => reject(new Error("Classic Blob Worker returned an unreadable message."));
    }), 5000, "A test classic Blob Worker did not respond within 5 seconds.");
    if (response !== "classic-worker-ok") throw new Error("Classic Blob Worker returned an unexpected response.");
  } finally {
    worker?.terminate();
    URL.revokeObjectURL(workerUrl);
  }
}
async function runPreflightChecks() {
  addDiagnostic("Environment", {
    secureContext: window.isSecureContext,
    crossOriginIsolated: window.crossOriginIsolated,
    sharedArrayBufferAvailable: typeof SharedArrayBuffer === "function",
    webGPUApiAvailable: !!navigator.gpu,
    wasmAvailable: typeof WebAssembly === "object",
    workerAvailable: typeof Worker === "function",
    classicBlobWorkerExpected: true,
    jsPIAvailable: typeof WebAssembly.Suspending === "function",
    relaxedSIMDAvailable: WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,15,1,13,0,65,0,253,15,65,0,253,15,253,128,2,11]))
  });
  if (typeof WebAssembly !== "object") throw new Error("WebAssembly is unavailable in this browser.");
  if (!window.JIMMY_WASM_DEFAULT || !window.JIMMY_WASM_COMPAT) {
    throw new Error("The embedded WebAssembly data URLs are missing from this package.");
  }

  setLoadStage("Checking the selected GGUF file…");
  const header = new Uint8Array(await selectedModel.slice(0, 4).arrayBuffer());
  if (String.fromCharCode(...header) !== "GGUF") {
    throw new Error("The selected file does not have a valid GGUF header. Re-select the included .gguf model.");
  }
  addDiagnostic("GGUF header", "Valid");
  selectedModelMetadata = await inspectGgufMetadata(selectedModel);
  addDiagnostic("GGUF model metadata", { identity: selectedModelMetadata.identity, architecture: selectedModelMetadata.architecture, contextLength: selectedModelMetadata.contextLength, metadataTruncated: selectedModelMetadata.truncated });
  updatePerformanceUI();

  setLoadStage("Testing browser worker support…");
  await testBlobWorker();
  addDiagnostic("Blob Classic Worker test", "Passed; generic browser capability only, not an end-to-end Wllama worker test");

  setLoadStage("Checking WebAssembly builds…");
  if (!wasmPreflightPromise) {
    wasmPreflightPromise = (async () => {
      async function inspectWasm(label, url) {
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error("Fetch failed with status " + response.status);
          const bytes = await response.arrayBuffer();
          const valid = WebAssembly.validate(bytes);
          addDiagnostic(label, valid ? "Valid" : "Not supported by this browser", bytes.byteLength + " bytes");
          return { valid };
        } catch (error) {
          addDiagnostic(label, "Unavailable", error);
          return { valid: false };
        }
      }

      const [defaultWasm, compatWasm] = await Promise.all([
        inspectWasm("Default WebAssembly", window.JIMMY_WASM_DEFAULT),
        inspectWasm("Compatibility WebAssembly", window.JIMMY_WASM_COMPAT)
      ]);
      if (!defaultWasm.valid && !compatWasm.valid) {
        throw new Error("Neither embedded WebAssembly build passed browser validation. This Chrome version may lack the required WebAssembly features, or the package may be damaged.");
      }
      addDiagnostic("WebAssembly preflight", "Passed; validation will be reused for this page session");
    })().catch(error => {
      wasmPreflightPromise = null;
      throw error;
    });
  } else {
    addDiagnostic("WebAssembly preflight", "Reusing cached validation from this page session");
  }
  await wasmPreflightPromise;

  webGPUAdapterAvailable = false;
  if (!performanceSettings.useGPU) {
    // Do not wake or initialize the GPU when CPU-only inference is selected.
    addDiagnostic("WebGPU adapter", "Skipped; GPU acceleration is disabled");
  } else if (navigator.gpu && typeof navigator.gpu.requestAdapter === "function") {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      webGPUAdapterAvailable = Boolean(adapter);
      addDiagnostic("WebGPU adapter", webGPUAdapterAvailable ? "Available" : "No compatible adapter returned");
    } catch (error) {
      addDiagnostic("WebGPU adapter check", "Failed", error);
    }
  } else {
    addDiagnostic("WebGPU adapter", "WebGPU API unavailable in this browser or launch context");
  }
  addDiagnostic("GPU setting", performanceSettings.useGPU ? "Enabled; Wllama may offload supported layers if an adapter is available" : "Disabled; CPU-only inference requested");
}

function installRuntimeDiagnostics() {
  window.addEventListener("error", (event) => addDiagnostic("Browser error", event.message || "Unknown window error"));
  window.addEventListener("unhandledrejection", (event) => addDiagnostic("Unhandled promise rejection", event.reason));
}

function appendInlineMarkdown(target, text) {
  const pattern = /(`+)(.+?)\1|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*(?!\s)(.+?)(?<!\s)\*/g;
  let cursor = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) target.append(document.createTextNode(text.slice(cursor, match.index)));
    let node;
    if (match[1]) {
      node = document.createElement("code");
      node.className = "inline-code";
      node.textContent = match[2];
    } else if (match[3] || match[4]) {
      node = document.createElement("strong");
      node.textContent = match[3] || match[4];
    } else if (match[5]) {
      node = document.createElement("del");
      node.textContent = match[5];
    } else {
      node = document.createElement("em");
      node.textContent = match[6];
    }
    target.append(node);
    cursor = pattern.lastIndex;
  }
  if (cursor < text.length) target.append(document.createTextNode(text.slice(cursor)));
}

function renderAssistantMarkdown(message, markdown) {
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  message.replaceChildren();
  let index = 0;

  const isBlockStart = (line) =>
    /^\s{0,3}(`{3,}|~{3,})/.test(line) ||
    /^\s{0,3}#{1,6}\s+/.test(line) ||
    /^\s{0,3}>/.test(line) ||
    /^\s*(?:[-+*]|\d+[.)])\s+/.test(line) ||
    /^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line);

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const language = (fenceMatch[2].trim().split(/\s+/, 1)[0] || "Code")
        .replace(/[^a-zA-Z0-9_+#.-]/g, "").slice(0, 24) || "Code";
      const codeLines = [];
      index += 1;
      while (index < lines.length) {
        const candidate = lines[index].trim();
        if (candidate.length >= fence.length &&
            candidate[0] === fence[0] &&
            [...candidate].every(character => character === fence[0])) {
          index += 1;
          break;
        }
        codeLines.push(lines[index]);
        index += 1;
      }

      const block = document.createElement("div");
      block.className = "code-block";
      const toolbar = document.createElement("div");
      toolbar.className = "code-block-toolbar";
      const label = document.createElement("span");
      label.className = "code-block-language";
      label.textContent = language;
      const copyButton = document.createElement("button");
      copyButton.className = "code-copy-button";
      copyButton.type = "button";
      copyButton.textContent = "Copy";
      copyButton.setAttribute("aria-label", "Copy " + language + " code");
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = codeLines.join("\n");
      code.className = "language-" + language.toLowerCase();
      pre.append(code);
      toolbar.append(label, copyButton);
      block.append(toolbar, pre);
      copyButton.addEventListener("click", async () => {
        const value = code.textContent || "";
        try {
          if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
          await navigator.clipboard.writeText(value);
          copyButton.textContent = "Copied";
        } catch {
          const fallback = document.createElement("textarea");
          fallback.value = value;
          fallback.setAttribute("readonly", "");
          fallback.style.position = "fixed";
          fallback.style.opacity = "0";
          document.body.append(fallback);
          fallback.select();
          let copied = false;
          try { copied = document.execCommand("copy"); } catch {}
          fallback.remove();
          copyButton.textContent = copied ? "Copied" : "Copy failed";
        }
      });
      message.append(block);
      continue;
    }

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length;
      const element = document.createElement(level === 1 ? "h3" : level === 2 ? "h4" : "h5");
      appendInlineMarkdown(element, heading[2]);
      message.append(element);
      index += 1;
      continue;
    }

    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      message.append(document.createElement("hr"));
      index += 1;
      continue;
    }

    if (/^\s{0,3}>/.test(line)) {
      const quotedLines = [];
      while (index < lines.length && /^\s{0,3}>/.test(lines[index])) {
        quotedLines.push(lines[index].replace(/^\s{0,3}>\s?/, ""));
        index += 1;
      }
      const quote = document.createElement("blockquote");
      const paragraph = document.createElement("p");
      appendInlineMarkdown(paragraph, quotedLines.join("\n"));
      quote.append(paragraph);
      message.append(quote);
      continue;
    }

    const listMarker = line.match(/^\s*(?:([-+*])|(\d+)[.)])\s+(.*)$/);
    if (listMarker) {
      const ordered = Boolean(listMarker[2]);
      const list = document.createElement(ordered ? "ol" : "ul");
      if (ordered && Number(listMarker[2]) > 1) list.start = Number(listMarker[2]);
      while (index < lines.length) {
        const itemMatch = lines[index].match(/^\s*(?:([-+*])|(\d+)[.)])\s+(.*)$/);
        if (!itemMatch || Boolean(itemMatch[2]) !== ordered) break;
        const item = document.createElement("li");
        appendInlineMarkdown(item, itemMatch[3]);
        list.append(item);
        index += 1;
      }
      message.append(list);
      continue;
    }

    const paragraphLines = [];
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index])) {
      paragraphLines.push(lines[index]);
      index += 1;
    }
    if (!paragraphLines.length) {
      paragraphLines.push(lines[index]);
      index += 1;
    }
    const paragraph = document.createElement("p");
    appendInlineMarkdown(paragraph, paragraphLines.join("\n"));
    message.append(paragraph);
  }
}

function addMessage(text, role) {
  const message = document.createElement("div");
  message.className = `message message--${role}`;
  message.textContent = text;
  messagesElement.append(message);
  conversationScroll.scrollToBottom("auto");
  return message;
}

function getLoadErrorMessage(error) {
  const message = error?.message || String(error || "The model could not be loaded.");
  if (error?.name === "RangeError" || /out of memory|memory access out of bounds|allocation failed|failed to allocate|cannot allocate/i.test(message)) {
    return "The browser appears to have run out of memory while loading or running this model. Choose a smaller GGUF model, close other tabs and applications, use Conservative mode, lower the response tier, and reload Jimmy before trying again.";
  }
  return message;
}

async function loadModel() {
  if (engine || isLoadingModel || runtimeCleanupFailed) return;
  if (!selectedModel) {
    modelPicker.click();
    return;
  }

  const warning = getModelMemoryWarning(selectedModel.size, detectHardwareProfile().memory);
  if (warning && !window.confirm(warning + "\n\nContinue loading this model?")) return;

  isLoadingModel = true;
  const attemptId = ++loadAttemptId;
  let attemptEngine = null;

  loadButton.disabled = true;
  changeModelButton.disabled = true;
  loadButton.textContent = "Loading model…";
  modelNote.textContent = "Running compatibility checks before loading the model.";
  loadProgress.hidden = false;
  loadWarning.hidden = true;
  loadStartedAt = Date.now();
  currentLoadStage = "Starting";
  loadElapsed.textContent = "Elapsed: 0:00";
  updateProgress(null, "Starting diagnostics…");
  addDiagnostic("Load attempt started", "Attempt " + attemptId);
  elapsedInterval = setInterval(() => {
    const seconds = Math.floor((Date.now() - loadStartedAt) / 1000);
    loadElapsed.textContent = "Elapsed: " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    if (seconds >= 120) loadWarning.hidden = false;
  }, 1000);

  try {
    await runPreflightChecks();
    if (attemptId !== loadAttemptId) throw new Error("This model-load attempt was superseded.");

    const performance = getPerformanceConfig();
    addDiagnostic("Performance profile and runtime configuration", {
      profile: performance.profile,
      runtimeConfig: performance.config
    });
    const runtimeLogger = {
      debug: (...args) => addDiagnostic("Wllama debug", ...args),
      log: (...args) => addDiagnostic("Wllama", ...args),
      warn: (...args) => addDiagnostic("Wllama warning", ...args),
      error: (...args) => addDiagnostic("Wllama worker error", ...args)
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
    addDiagnostic("GPU policy", performanceSettings.useGPU
      ? (webGPUAdapterAvailable ? "WebGPU requested; Wllama manages supported layer offload, but actual GPU layer use is not reported" : "WebGPU requested, but no adapter is available; CPU-only mode will be used")
      : "Disabled; CPU-only inference requested");
    addDiagnostic("Runtime handoff", "Calling Wllama loadModel() with the selected runtime policy");
    const loadResult = await loadModelWithFallback({
      createEngine: createAttemptEngine,
      model: selectedModel,
      runtimeConfig: performance.config,
      useGPU: performanceSettings.useGPU,
      adapterAvailable: webGPUAdapterAvailable,
      withTimeout,
      timeoutMs: Math.max(0, MODEL_LOAD_TIMEOUT_MS - (Date.now() - loadStartedAt)),
      timeoutMessage: () => "Model loading exceeded the 10-minute overall limit, including compatibility checks and GPU/CPU attempts. Last stage: " + currentLoadStage + ".",
      onEngine: (instance) => { attemptEngine = instance; },
      onDiagnostic: addDiagnostic
    });
    const runtimeConfig = loadResult.config;
    addDiagnostic("Model load", "Wllama loadModel() completed");

    if (attemptId !== loadAttemptId) throw new Error("This model-load attempt was superseded.");
    engine = loadResult.engine;
    activePerformanceConfig = { ...runtimeConfig, useGPU: performanceSettings.useGPU };
    activeRuntimeBackend = loadResult.backend;
    if (selectedModel !== loadedModelFile) {
      applyModelGenerationPreset(selectedModel);
      loadedModelFile = selectedModel;
    }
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
    input.placeholder = "Message Jimmy…";
    loadButton.hidden = true;
    modelNote.textContent = (activeRuntimeBackend === "webgpu-requested"
      ? "WebGPU was requested. Wllama manages supported layer offloading, but Jimmy cannot confirm whether or how many layers actually ran on the GPU."
      : activeRuntimeBackend === "cpu-fallback"
        ? "GPU initialization failed, so Jimmy retried successfully in CPU-only mode. You can disable GPU acceleration in Settings to avoid another GPU attempt."
        : performanceSettings.useGPU
          ? "Model loaded locally in CPU-only mode because no compatible WebGPU adapter was available."
          : "Model loaded locally in CPU-only mode.") + getSelectedModelContextNote();
    setStatus(activeRuntimeBackend === "webgpu-requested"
      ? "Local model ready · WebGPU requested"
      : activeRuntimeBackend === "cpu-fallback"
        ? "Local model ready · CPU fallback"
        : "Local model ready · CPU", "connected");
    addDiagnostic("Ready", "Model loaded successfully");
    input.focus();
  } catch (error) {
    addDiagnostic("Load failed", error);
    addDiagnostic("Failure stage", currentLoadStage);
    stopLoadTimer();
    loadProgress.hidden = false;
    updateProgress(null, "Loading failed");
    loadWarning.hidden = false;
    modelNote.textContent = getLoadErrorMessage(error);

    let cleanupSucceeded = !error.cleanupFailed;
    if (error.cleanupFailed) {
      runtimeCleanupFailed = true;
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
        runtimeCleanupFailed = true;
        addDiagnostic("Cleanup failed", cleanupError);
      }
      attemptEngine = null;
    }

    if (attemptId === loadAttemptId) {
      engine = null;
      activePerformanceConfig = null;
      activeRuntimeBackend = null;
      isLoadingModel = false;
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
      setStatus("Model unavailable", "offline");
      addMessage("I couldn't load the local model: " + getLoadErrorMessage(error), "error");
    }
  } finally {
    if (attemptId === loadAttemptId) {
      isLoadingModel = false;
      updatePerformanceUI();
    }
  }
}
async function switchLoadedModel(file) {
  if (!engine || isGenerating || isLoadingModel || runtimeCleanupFailed) return;

  const previousEngine = engine;
  engine = null;
  activePerformanceConfig = null;
  activeRuntimeBackend = null;
  input.disabled = true;
  sendButton.disabled = true;
  clearButton.disabled = true;
  changeModelButton.disabled = true;
  setStatus("Switching local model…", "loading");
  modelNote.textContent = "Stopping the current model before loading the replacement…";

  try {
    await withTimeout(previousEngine.exit(), 10000, "The current model runtime did not shut down within 10 seconds.");
    addDiagnostic("Model switch", "Previous model stopped cleanly; loading the replacement");
  } catch (error) {
    runtimeCleanupFailed = true;
    addDiagnostic("Model switch cleanup failed", error);
    setStatus("Model switch failed · reload required", "offline");
    modelNote.textContent = "Jimmy could not confirm that the current runtime stopped safely. Reload this page before trying another model.";
    loadButton.hidden = false;
    loadButton.disabled = true;
    loadButton.textContent = "Reload page to recover";
    changeModelButton.disabled = true;
    clearButton.disabled = false;
    updatePerformanceUI();
    return;
  }

  loadButton.hidden = false;
  loadButton.disabled = false;
  loadButton.textContent = "Load selected model";
  clearButton.disabled = false;
  await loadModel();
}

modelPicker.addEventListener("change", async () => {
  const file = modelPicker.files?.[0];
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".gguf")) {
    modelNote.textContent = engine
      ? "Please choose a GGUF model file. The current model is still loaded."
      : "Please choose a GGUF model file.";
    modelPicker.value = "";
    if (!engine) {
      selectedModel = null;
      updatePerformanceUI();
      loadButton.textContent = "Choose local AI model";
      loadButton.disabled = runtimeCleanupFailed || isLoadingModel;
      changeModelButton.hidden = true;
    }
    return;
  }

  selectedModel = file;
  selectedModelMetadata = null;
  updatePerformanceUI();
  if (engine) {
    await switchLoadedModel(file);
    return;
  }

  const selectionMemoryWarning = getModelMemoryWarning(file.size, detectHardwareProfile().memory);
  modelNote.textContent = `${file.name} selected · ${(file.size / 1024 / 1024).toFixed(0)} MB.${getSelectedModelContextNote()}${selectionMemoryWarning ? " Memory warning: " + selectionMemoryWarning : ""} Select Load local AI model to start.`;
  loadButton.textContent = "Load selected model";
  loadButton.disabled = isLoadingModel || runtimeCleanupFailed;
  changeModelButton.hidden = false;
  changeModelButton.disabled = isLoadingModel || runtimeCleanupFailed;
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || !engine || isGenerating) return;

  addMessage(text, "user");
  input.value = "";
  isGenerating = true;
  const generationController = new AbortController();
  activeGenerationController = generationController;
  sendButton.hidden = true;
  stopButton.hidden = false;
  stopButton.disabled = false;
  stopButton.textContent = "Stop";
  sendButton.disabled = true;
  clearButton.disabled = true;
  sendButton.textContent = "Thinking…";

  const output = addMessage("Thinking…", "thinking");
  conversation.push({ role: "user", content: text });

  const generationStartedAt = runtimeDiagnosticsEnabled ? performance.now() : 0;
  let streamReadyAt = null;
  let firstTokenAt = null;
  let streamedChunks = 0;
  let reply = "";
  const streamFadeDurationMs = 135;
  const streamBatcher = createStreamBatcher({
    onBatch: text => {
      const batch = document.createElement("span");
      batch.className = "message-text-batch";
      batch.textContent = text;
      output.append(batch);
      conversationScroll.scrollToBottom("auto");
    }
  });

  try {
    setStatus("Jimmy is thinking…", "loading");
    const recentMessages = conversation.slice(1).slice(-MAX_HISTORY_MESSAGES);
    if (recentMessages[0]?.role === "assistant") recentMessages.shift();

    const responseTokenLimit = getEffectiveResponseLimit();
    const contextSize = activePerformanceConfig?.n_ctx ?? getPerformanceConfig().config.n_ctx;
    const fittedPrompt = await fitPromptMessages(
      [systemPrompt, ...recentMessages],
      {
        tokenize: (content, options) => engine.tokenize(content, options),
        contextSize,
        responseTokens: responseTokenLimit,
        reserveTokens: PROMPT_TEMPLATE_RESERVE_TOKENS
      }
    );
    conversation = fittedPrompt.messages;
    if (generationController.signal.aborted) {
      throw new DOMException("The generation was stopped.", "AbortError");
    }

    const stream = await engine.createChatCompletion({
      messages: fittedPrompt.messages,
      max_tokens: responseTokenLimit,
      ...createSamplingOptions(generationSettings),
      abortSignal: generationController.signal,
      stream: true
    });
    if (runtimeDiagnosticsEnabled) streamReadyAt = performance.now();

    const streamResult = await collectChatStream(stream, {
      signal: generationController.signal,
      onChunk: piece => {
        if (runtimeDiagnosticsEnabled && firstTokenAt === null) firstTokenAt = performance.now();
        if (runtimeDiagnosticsEnabled) streamedChunks += 1;
        if (output.classList.contains("message--thinking")) {
          output.className = "message message--assistant";
          output.replaceChildren();
          setStatus("Jimmy is replying…", "loading");
        }
        streamBatcher.push(piece);
      }
    });
    reply = streamResult.reply;
    streamBatcher.flush();
    if (streamResult.stopped || generationController.signal.aborted) {
      throw new DOMException("The generation was stopped.", "AbortError");
    }
    if (generationController.signal.aborted) {
      throw new DOMException("The generation was stopped.", "AbortError");
    }
    if (reply && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      await new Promise(resolve => window.setTimeout(resolve, streamFadeDurationMs));
    }
    if (generationController.signal.aborted) {
      throw new DOMException("The generation was stopped.", "AbortError");
    }
    const completedReply = reply.trim();
    if (!completedReply) throw new Error("The model returned an empty response.");

    if (runtimeDiagnosticsEnabled) {
      const generationFinishedAt = performance.now();
      const words = completedReply.split(/\s+/).filter(Boolean).length;
      const generationMs = firstTokenAt === null ? 0 : generationFinishedAt - firstTokenAt;
      renderRuntimeDiagnostics({
        backend: activeRuntimeBackend || "unknown",
        streamSetupMs: (streamReadyAt ?? generationFinishedAt) - generationStartedAt,
        firstTokenMs: firstTokenAt === null ? generationFinishedAt - generationStartedAt : firstTokenAt - generationStartedAt,
        generationMs,
        totalMs: generationFinishedAt - generationStartedAt,
        words,
        characters: completedReply.length,
        chunks: streamedChunks,
        wordsPerSecond: generationMs > 0 ? words / (generationMs / 1000) : 0
      });
    }

    conversation.push({ role: "assistant", content: completedReply });
    // Keep the in-memory transcript bounded as well as the prompt sent to Wllama.
    // This matters on memory-constrained devices during long chats.
    const recentHistory = conversation.slice(1).slice(-MAX_HISTORY_MESSAGES);
    if (recentHistory[0]?.role === "assistant") recentHistory.shift();
    conversation = [systemPrompt, ...recentHistory];
    output.className = "message message--assistant";
    renderAssistantMarkdown(output, completedReply);
    conversationScroll.scrollToBottom("auto");
    setStatus("Local model ready", "connected");
  } catch (error) {
    if (generationController.signal.aborted || error?.name === "AbortError") {
      const partialReply = reply.trim();
      if (partialReply) {
        conversation.push({ role: "assistant", content: partialReply });
        const recentHistory = conversation.slice(1).slice(-MAX_HISTORY_MESSAGES);
        if (recentHistory[0]?.role === "assistant") recentHistory.shift();
        conversation = [systemPrompt, ...recentHistory];
        output.className = "message message--assistant";
        renderAssistantMarkdown(output, partialReply);
        const stoppedNote = document.createElement("span");
        stoppedNote.className = "message-stopped-note";
        stoppedNote.textContent = "Generation stopped";
        output.append(stoppedNote);
      } else {
        output.remove();
      }
      addDiagnostic("Generation", "Stopped by user");
      setStatus("Generation stopped", "connected");
    } else {
      conversation.pop();
      output.remove();
      addMessage(`Generation failed: ${error.message || error}`, "error");
      setStatus(engine ? "Local model ready · generation error" : "Model unavailable", engine ? "connected" : "offline");
    }
  } finally {
    streamBatcher.clear();
    if (activeGenerationController === generationController) activeGenerationController = null;
    isGenerating = false;
    stopButton.hidden = true;
    stopButton.disabled = true;
    stopButton.textContent = "Stop";
    sendButton.hidden = false;
    sendButton.disabled = !engine;
    clearButton.disabled = false;
    updatePerformanceUI();
    sendButton.textContent = "Send";
    input.focus();
  }
});

stopButton.addEventListener("click", stopGeneration);
loadButton.addEventListener("click", loadModel);
changeModelButton.addEventListener("click", () => {
  if (isLoadingModel || isGenerating || runtimeCleanupFailed) return;
  modelPicker.value = "";
  modelPicker.click();
});

async function applyPerformanceSettings() {
  if (!engine || isGenerating || isLoadingModel || runtimeCleanupFailed || !selectedModel) return;
  applyPerformanceButton.disabled = true;
  input.disabled = true;
  sendButton.disabled = true;
  clearButton.disabled = true;
  setStatus("Restarting Jimmy to apply runtime settings…", "loading");
  const previousEngine = engine;
  engine = null;
  activePerformanceConfig = null;
  activeRuntimeBackend = null;
  try {
    await withTimeout(previousEngine.exit(), 10000, "The previous model runtime did not shut down within 10 seconds.");
    addDiagnostic("Runtime reconfiguration", "Previous model stopped cleanly; loading with updated settings");
    loadButton.hidden = false;
    isLoadingModel = false;
    await loadModel();
  } catch (error) {
    runtimeCleanupFailed = true;
    addDiagnostic("Runtime reconfiguration failed", error);
    setStatus("Could not safely restart Jimmy", "offline");
    input.disabled = true;
    sendButton.disabled = true;
    loadButton.disabled = true;
    loadButton.hidden = false;
    loadButton.textContent = "Reload page to recover";
    applyPerformanceButton.disabled = true;
    modelNote.textContent = "Jimmy could not confirm a clean runtime restart. Reload the page before trying again.";
  } finally {
    clearButton.disabled = false;
    if (engine) updatePerformanceUI();
  }
}
applyPerformanceButton.addEventListener("click", applyPerformanceSettings);

performanceMode.value = performanceSettings.mode;
gpuAcceleration.checked = performanceSettings.useGPU;
gpuAcceleration.addEventListener("change", () => {
  performanceSettings.useGPU = gpuAcceleration.checked;
  savePerformanceSettings();
  updatePerformanceUI();
});
generationTemperature.value = String(generationSettings.temperature);
generationTopK.value = String(generationSettings.topK);
generationTopP.value = String(generationSettings.topP);
generationRepeat.value = String(generationSettings.repeatPenalty);
generationTemperature.addEventListener("input", () => {
  document.querySelector("#temperature-value").textContent = Number(generationTemperature.value).toFixed(1);
});
generationTemperature.addEventListener("change", () => updateGenerationSetting("temperature", clampNumber(generationTemperature.value, 0, 2, 0.1)));
generationTopK.addEventListener("change", () => updateGenerationSetting("topK", clampInteger(generationTopK.value, 1, 100, 50)));
generationTopP.addEventListener("change", () => updateGenerationSetting("topP", clampNumber(generationTopP.value, 0.05, 1, 1)));
generationRepeat.addEventListener("change", () => updateGenerationSetting("repeatPenalty", clampNumber(generationRepeat.value, 1, 2, 1.05)));
updateGenerationSetting("maxTokens", generationSettings.maxTokens);
performanceMode.addEventListener("change", () => updatePerformanceSetting("mode", performanceMode.value));
updatePerformanceUI();

responseLevel.addEventListener("change", () => {
  updateGenerationSetting("maxTokens", clampInteger(responseLevel.value, 256, 8192, 1024));
});

clearButton.addEventListener("click", () => {
  if (isGenerating) return;
  conversation = [systemPrompt];
  messagesElement.replaceChildren();
  // The model is already loaded; do not reopen the model-selection welcome screen.
  welcome.hidden = false;
  input.focus();
});

function setSettingsOpen(open) {
  appElement.dataset.settingsOpen = String(open);
  settingsDrawer.dataset.open = String(open);
  settingsToggle.setAttribute("aria-expanded", String(open));
  settingsToggle.setAttribute("aria-label", open ? "Close settings" : "Open settings");
  settingsToggle.textContent = open ? "‹" : "›";
  settingsPanel.inert = !open;
  settingsPanel.setAttribute("aria-hidden", String(!open));
  if (open) {
    settingsPanel.querySelector("select, input, button")?.focus();
  } else {
    settingsToggle.focus();
  }
}

settingsToggle.addEventListener("click", () => {
  setSettingsOpen(settingsDrawer.dataset.open !== "true");
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || settingsDrawer.dataset.open !== "true") return;
  setSettingsOpen(false);
});

function recordStartupDiagnostics() {
  const profile = getPerformanceConfig();
  let relaxedSIMDAvailable = false;
  try {
    relaxedSIMDAvailable = typeof WebAssembly === "object" &&
      typeof WebAssembly.validate === "function" &&
      WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,15,1,13,0,65,0,253,15,65,0,253,15,253,128,2,11]));
  } catch {}

  addDiagnostic("Jimmy startup", "Interface initialized; diagnostics enabled " +
    Math.round(performance.now() - appStartedAt) + " ms after page start");
  addDiagnostic("Startup environment", {
    secureContext: window.isSecureContext,
    crossOriginIsolated: window.crossOriginIsolated,
    sharedArrayBufferAvailable: typeof SharedArrayBuffer === "function",
    webGPUApiAvailable: Boolean(navigator.gpu),
    webAssemblyAvailable: typeof WebAssembly === "object",
    workerAvailable: typeof Worker === "function",
    classicBlobWorkerAvailable: typeof Worker === "function" &&
      typeof Blob === "function" && typeof URL.createObjectURL === "function",
    jsPIAvailable: typeof WebAssembly === "object" && typeof WebAssembly.Suspending === "function",
    relaxedSIMDAvailable
  });
  addDiagnostic("Startup runtime configuration", {
    profile: profile.profile,
    requestedCpuThreads: profile.requestedThreads,
    runtimeConfig: profile.config,
    gpuAcceleration: performanceSettings.useGPU ? "Enabled" : "Disabled"
  });
}

settingsPanel.inert = true;
settingsPanel.setAttribute("aria-hidden", "true");
runtimeDiagnosticsToggle.checked = runtimeDiagnosticsEnabled;
runtimeDiagnosticsPanel.hidden = !runtimeDiagnosticsEnabled;

runtimeDiagnosticsToggle.addEventListener("change", () => {
  const enabled = runtimeDiagnosticsToggle.checked;
  runtimeDiagnosticsEnabled = enabled;
  loadingDiagnosticsEnabled = enabled;
  try {
    localStorage.setItem(DIAGNOSTICS_STORAGE_KEY, String(enabled));
  } catch {
    // Diagnostics still work for this page session if local storage is unavailable.
  }

  if (enabled) {
    diagnosticEntries.length = 0;
    diagnosticLog.textContent = "Collecting startup diagnostics…";
    renderRuntimeDiagnostics(null);
    recordStartupDiagnostics();
  } else {
    diagnosticEntries.length = 0;
    diagnosticLog.textContent = "Startup and model-loading diagnostics are disabled.";
    renderRuntimeDiagnostics(null);
  }
  runtimeDiagnosticsPanel.hidden = !enabled;
});
installRuntimeDiagnostics();
if (runtimeDiagnosticsEnabled) {
  recordStartupDiagnostics();
}
copyDiagnosticsButton.addEventListener("click", async () => {
  const diagnosticText = [
    "STARTUP AND MODEL-LOADING DIAGNOSTICS",
    diagnosticLog.textContent || "No model-loading diagnostics have been collected.",
    "",
    "GENERATION DIAGNOSTICS",
    runtimeDiagnosticsSummary.textContent || "No generation measurements are available.",
    runtimeDiagnosticsLog.textContent || ""
  ].join("\n");
  const approved = window.confirm(
    "You are about to copy startup, model-loading, and generation diagnostics. They may contain browser capability flags, runtime configuration values, relative loading times, performance measurements, and sanitized error details. They do not contain conversation text, prompts, model contents, browser identity, or device identifiers. Review the text before sharing it. Continue?"
  );
  if (!approved) return;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
    await navigator.clipboard.writeText(diagnosticText);
    copyDiagnosticsButton.textContent = "Copied";
  } catch {
    const copyBuffer = document.createElement("textarea");
    copyBuffer.className = "diagnostics-copy-fallback";
    copyBuffer.value = diagnosticText;
    copyBuffer.setAttribute("aria-label", "Diagnostics to copy");
    runtimeDiagnosticsPanel.append(copyBuffer);
    copyBuffer.focus();
    copyBuffer.select();
    copyDiagnosticsButton.textContent = "Select, then Ctrl+C";
    copyBuffer.addEventListener("blur", () => copyBuffer.remove(), { once: true });
  }
});


setStatus("Embedded browser runtime ready · model not selected", "loading");
