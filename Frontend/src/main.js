import { Wllama } from "@wllama/wllama";
import { createRuntimeDiagnostics } from "./runtime-diagnostics.js";
import { loadModelWithFallback } from "./model-loader.js";
import { fitPromptMessages, getPromptSafeResponseLimit } from "./prompt-budget.js";
import { createConversationScrollController } from "./conversation-scroll.js";
import { createSamplingOptions } from "./sampling-options.js";
import { getModelChatTemplateKwargs, getModelGenerationPreset } from "./model-generation-presets.js";
import { codingSystemPrompt, systemPrompt } from "./prompts.js";
import { buildPerformanceConfig, getModelMemoryWarning, getModelLoadBlockReason } from "./runtime-config.js";
import { inspectGgufMetadata } from "./gguf-metadata.js";
import { collectChatStream, preservePartialReply } from "./stream-reader.js";
import { createStreamBatcher } from "./stream-batcher.js";
import { runHtmlInSandbox } from "./code-sandbox.js";
import { prepareFileAttachment, buildAttachmentPrompt, createEditedFile, hasEditedFilePayload, LARGE_FILE_WARNING_BYTES } from "./file-attachments.js";
import { renderAssistantMarkdown } from "./markdown-renderer.js";
import { loadChatStore, saveChatStore, createChatId, getChatTitle } from "./chat-storage.js";
import "./styles.css";

// Resolve bundled WebAssembly builds without inline script, keeping the app compatible with its Content Security Policy.
window.JIMMY_WASM_DEFAULT = new URL("./wllama/wasm/wllama.wasm", document.baseURI).href;
window.JIMMY_WASM_COMPAT = new URL("./wllama-compat/wasm/wllama.wasm", document.baseURI).href;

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
const MINIMUM_RESPONSE_TOKENS = 128;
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
const conversationElement = document.querySelector("#chat-workspace .conversation");
const conversationScroll = createConversationScrollController(conversationElement);
const codingConversationElement = document.querySelector("#coding-conversation");
const codingScroll = createConversationScrollController(codingConversationElement);
const welcome = document.querySelector("#welcome");
const statusElement = document.querySelector("#status");
const sendButton = document.querySelector("#send-button");
const stopButton = document.querySelector("#stop-button");
const clearButton = document.querySelector("#clear-chat");
const savedChatList = document.querySelector("#saved-chat-list");
const chatSaveStatus = document.querySelector("#chat-save-status");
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
const memoryOverrideEnabled = document.querySelector("#memory-override-enabled");
const memoryOverrideGB = document.querySelector("#memory-override-gb");
const performanceSummary = document.querySelector("#performance-summary");
const performanceNote = document.querySelector("#performance-note");
const generationTemperature = document.querySelector("#generation-temperature");
const generationTopK = document.querySelector("#generation-top-k");
const generationTopP = document.querySelector("#generation-top-p");
const generationRepeat = document.querySelector("#generation-repeat");
const generationSummary = document.querySelector("#generation-summary");
const generationPresetNote = document.querySelector("#generation-preset-note");
const applyPerformanceButton = document.querySelector("#apply-performance-settings");
const crystalThemeSelect = document.querySelector("#crystal-theme");
const responseNote = document.querySelector("#response-note");
const appElement = document.querySelector(".app");
const settingsDrawer = document.querySelector("#settings-drawer");
const settingsToggle = document.querySelector("#settings-toggle");
const settingsPanel = document.querySelector("#performance-panel");
const gpuAcceleration = document.querySelector("#gpu-acceleration");
const modelProfileSummary = document.querySelector("#model-profile-summary");
const generationReasoning = document.querySelector("#generation-reasoning");
const codingForm = document.querySelector("#coding-form");
const codingInput = document.querySelector("#coding-input");
const codingMessagesElement = document.querySelector("#coding-messages");
const codingSendButton = document.querySelector("#coding-send-button");
const codingStopButton = document.querySelector("#coding-stop-button");
const codingClearButton = document.querySelector("#coding-clear-chat");
const codingWelcome = document.querySelector("#coding-welcome");
const codingLoadModel = document.querySelector("#coding-load-model");
const codingModelNote = document.querySelector("#coding-model-note");
const chatTabButton = document.querySelector("#chat-tab");
const codingTabButton = document.querySelector("#coding-tab");
const chatWorkspacePanel = document.querySelector("#chat-workspace");
const codingWorkspacePanel = document.querySelector("#coding-workspace");
const codingTemperature = document.querySelector("#coding-temperature");
const codingTemperatureValue = document.querySelector("#coding-temperature-value");
const codingAutoContinue = document.querySelector("#coding-auto-continue");
const codingAutoReview = document.querySelector("#coding-auto-review");
const chatAttachButton = document.querySelector("#chat-attach-button");
const chatFilePicker = document.querySelector("#chat-file-picker");
const chatAttachmentList = document.querySelector("#chat-attachments");
const codingAttachButton = document.querySelector("#coding-attach-button");
const codingFilePicker = document.querySelector("#coding-file-picker");
const codingAttachmentList = document.querySelector("#coding-attachments");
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
let codingConversation = [codingSystemPrompt];
let chatTranscript = [];
let codingTranscript = [];
let savedChatStore = loadChatStore();
let pendingAttachments = { chat: [], coding: [] };
let activeGenerationUI = null;
let isGenerating = false;
let activeGenerationController = null;
let selectedModel = null;
let selectedModelMetadata = null;
let isLoadingModel = false;
let loadAttemptId = 0;
let runtimeCleanupFailed = false;
let loadingDiagnosticsEnabled = readDiagnosticsPreference();
let runtimeDiagnosticsEnabled = loadingDiagnosticsEnabled;

const PERFORMANCE_STORAGE_KEY = "jimmyPerformanceSettings";

const CRYSTAL_THEMES = {
  quartz: { name: "quartz", accent: "#aebbd0", bright: "#e8eef8", deep: "#3c4b62", rgb: "174, 187, 208", gradientStart: "#71829c" },
  amethyst: { name: "amethyst", accent: "#a987e8", bright: "#e4d5ff", deep: "#4b3675", rgb: "169, 135, 232", gradientStart: "#7655ad" },
  sapphire: { name: "sapphire", accent: "#5f9af0", bright: "#c5dcff", deep: "#244c84", rgb: "95, 154, 240", gradientStart: "#3a6eae" },
  topaz: { name: "topaz", accent: "#e4ae55", bright: "#ffe0a0", deep: "#70501f", rgb: "228, 174, 85", gradientStart: "#996722" },
  emerald: { name: "emerald", accent: "#56c58b", bright: "#b7f0cd", deep: "#235b42", rgb: "86, 197, 139", gradientStart: "#347c59" },
  ruby: { name: "ruby", accent: "#e96a7e", bright: "#ffc1cb", deep: "#733143", rgb: "233, 106, 126", gradientStart: "#a14156" }
};

const CRYSTAL_THEME_STORAGE_KEY = "jimmyCrystalTheme";
function readCrystalTheme() {
  try {
    const saved = localStorage.getItem(CRYSTAL_THEME_STORAGE_KEY);
    return Object.hasOwn(CRYSTAL_THEMES, saved) ? saved : "amethyst";
  } catch {
    return "amethyst";
  }
}
let selectedCrystalTheme = readCrystalTheme();

function updateCrystalTheme() {
  const theme = CRYSTAL_THEMES[selectedCrystalTheme] || CRYSTAL_THEMES.amethyst;
  const root = document.documentElement;
  root.dataset.crystal = theme.name;
  root.style.setProperty("--crystal", theme.accent);
  root.style.setProperty("--crystal-bright", theme.bright);
  root.style.setProperty("--crystal-deep", theme.deep);
  root.style.setProperty("--crystal-rgb", theme.rgb);
  root.style.setProperty("--crystal-gradient-start", theme.gradientStart);
}

function readPerformanceSettings() {
  const defaults = { mode: "balanced", useGPU: false, memoryOverrideEnabled: false, memoryOverrideGB: 32 };
  try {
    const saved = JSON.parse(localStorage.getItem(PERFORMANCE_STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object") return defaults;
    return {
      mode: ["conservative", "balanced", "performance"].includes(saved.mode) ? saved.mode : defaults.mode,
      useGPU: typeof saved.useGPU === "boolean" ? saved.useGPU : defaults.useGPU,
      memoryOverrideEnabled: saved.memoryOverrideEnabled === true,
      memoryOverrideGB: clampInteger(saved.memoryOverrideGB, 1, 256, defaults.memoryOverrideGB)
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
const GENERATION_STORAGE_KEY = "jimmyGenerationSettingsByModel";
const DEFAULT_GENERATION_SETTINGS = Object.freeze({ temperature: 0.7, topK: 40, topP: 0.9, repeatPenalty: 1.05 });
function clampNumber(value, minimum, maximum, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}
function readGenerationSettingsByModel() {
  try {
    const saved = JSON.parse(localStorage.getItem(GENERATION_STORAGE_KEY) || "null");
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
}
let generationSettingsByModel = readGenerationSettingsByModel();
let generationSettings = { ...DEFAULT_GENERATION_SETTINGS };
const CODING_SETTINGS_STORAGE_KEY = "jimmyCodingSettings";
function readCodingSettings() {
  const defaults = { temperature: 0.3, autoContinue: true, autoReview: true };
  try {
    const saved = JSON.parse(localStorage.getItem(CODING_SETTINGS_STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object") return defaults;
    return {
      temperature: clampNumber(saved.temperature, 0, 1, defaults.temperature),
      autoContinue: typeof saved.autoContinue === "boolean" ? saved.autoContinue : defaults.autoContinue,
      autoReview: typeof saved.autoReview === "boolean" ? saved.autoReview : defaults.autoReview
    };
  } catch { return defaults; }
}
let codingSettings = readCodingSettings();
function getSelectedModelPreset() {
  return getModelGenerationPreset(selectedModelMetadata?.identity) ||
    getModelGenerationPreset(selectedModel?.name);
}
function getSelectedModelChatTemplateKwargs() {
  return getModelChatTemplateKwargs(getSelectedModelPreset(), generationSettings.reasoningMode);
}
function getModelNativeContextLimit() {
  const metadataContext = Number(selectedModelMetadata?.contextLength);
  const preset = getSelectedModelPreset();
  const presetContext = Number(preset?.contextLength);
  if (Number.isFinite(metadataContext) && metadataContext > 0 &&
      Number.isFinite(presetContext) && presetContext > 0) {
    return Math.min(metadataContext, presetContext);
  }
  if (Number.isFinite(metadataContext) && metadataContext > 0) return metadataContext;
  return Number.isFinite(presetContext) && presetContext > 0 ? presetContext : null;
}
function getSelectedModelContextNote() {
  const context = getModelNativeContextLimit();
  const preset = getModelGenerationPreset(selectedModelMetadata?.identity) || getModelGenerationPreset(selectedModel?.name);
  const source = selectedModelMetadata?.contextLength ? "GGUF metadata" : (preset?.contextSource || "model guidance");
  const runtimeContext = activePerformanceConfig?.n_ctx ?? getPerformanceConfig().config.n_ctx;
  const nativeNote = context
    ? " Native context: " + context.toLocaleString() + " tokens (" + source + ")."
    : " Native context: unknown.";
  return nativeNote + " Jimmy runtime context: " + runtimeContext.toLocaleString() + " tokens.";
}
let activePerformanceConfig = null;
let activeRuntimeBackend = null;
let webGPUAdapterAvailable = false;
let wasmPreflightPromise = null;

function getEffectiveResponseLimit() {
  const activeContext = activePerformanceConfig?.n_ctx ?? getPerformanceConfig().config.n_ctx;
  return getPromptSafeResponseLimit(activeContext, activeContext, { reserveTokens: PROMPT_TEMPLATE_RESERVE_TOKENS, minimumResponseTokens: MINIMUM_RESPONSE_TOKENS });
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
  const activeContext = activePerformanceConfig?.n_ctx ?? selected.n_ctx;
  const effectiveLimit = getPromptSafeResponseLimit(
    activeContext,
    activeContext,
    { reserveTokens: PROMPT_TEMPLATE_RESERVE_TOKENS, minimumResponseTokens: MINIMUM_RESPONSE_TOKENS }
  );
  const state = engine
    ? (hasPendingRuntimeChanges() ? " · restart required to apply" : " · active")
    : " · used on next load";
  responseNote.hidden = false;
  responseNote.textContent = "Context " + activeContext.toLocaleString() + " · reply limit " + effectiveLimit.toLocaleString() + state + ".";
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
    memory: performanceSettings.memoryOverrideEnabled ? performanceSettings.memoryOverrideGB : (hasMemoryEstimate ? memory : null),
    multithreadingAvailable
  };
}

function getPerformanceConfig() {
  const detected = detectHardwareProfile();
  const preset = getSelectedModelPreset();
  return buildPerformanceConfig({
    profile: performanceSettings.mode,
    cores: detected.cores,
    memory: detected.memory,
    multithreadingAvailable: detected.multithreadingAvailable,
    modelContextLength: getModelNativeContextLimit(),
    recommendedBatch: preset?.recommendedBatch || null
  });
}
function updatePerformanceUI() {
  const selected = getPerformanceConfig();
  const names = {
    conservative: "Conservative",
    balanced: "Balanced",
    performance: "Performance"
  };
  performanceSummary.textContent = `${names[selected.profile]} · ${selected.config.n_threads} CPU threads · ${selected.config.n_ctx.toLocaleString()} context`;
  const runtimeSettingsBusy = isLoadingModel || isGenerating || runtimeCleanupFailed;
  gpuAcceleration.checked = performanceSettings.useGPU;
  memoryOverrideEnabled.checked = performanceSettings.memoryOverrideEnabled;
  memoryOverrideEnabled.disabled = runtimeSettingsBusy;
  memoryOverrideGB.value = String(performanceSettings.memoryOverrideGB);
  memoryOverrideGB.disabled = runtimeSettingsBusy || !performanceSettings.memoryOverrideEnabled;
  gpuAcceleration.disabled = runtimeSettingsBusy;
  updateReasoningControl();
  updateModelProfileUI();
  performanceMode.disabled = runtimeSettingsBusy;
  changeModelButton.disabled = runtimeSettingsBusy || runtimeCleanupFailed;

  const memoryText = selected.hardware.memory
    ? `${selected.hardware.memory} GB ${performanceSettings.memoryOverrideEnabled ? "manual installed-RAM setting" : "browser RAM estimate"}`
    : "memory estimate unavailable";
  const threadingText = selected.hardware.multithreadingAvailable
    ? `Browser multi-threading is available; this profile requests up to ${selected.requestedThreads} thread(s).`
    : "This launch does not expose cross-origin isolation and SharedArrayBuffer, so CPU inference is limited to one thread regardless of profile.";
  const limits = selected.memoryLimits;
  performanceNote.textContent = `${selected.hardware.cores} CPU threads · ${memoryText}. ${threadingText} Limits: ${limits.maxContext.toLocaleString()} context, batch ${limits.maxBatch}, up to ${limits.maxThreads} CPU threads. Limits scale with the RAM estimate, not model file size. Model settings and reply length are automatic. Themes only change colors.`;
  applyPerformanceButton.disabled = !engine || !hasPendingRuntimeChanges() || isGenerating || isLoadingModel || runtimeCleanupFailed;
  updateResponseUI();
}

function updatePerformanceSetting(key, value) {
  performanceSettings[key] = value;
  savePerformanceSettings();
  updatePerformanceUI();
}
function updateReasoningControl() {
  const preset = getSelectedModelPreset();
  const config = preset?.reasoningConfig;
  const profileKey = config
    ? config.kind + ":" + config.default + ":" + config.options.map(option => option.value + "=" + option.label).join("|")
    : "none";
  if (generationReasoning.dataset.profile !== profileKey) {
    generationReasoning.replaceChildren();
    if (!config) {
      const option = document.createElement("option");
      option.value = "auto";
      option.textContent = "Not configurable for this model";
      generationReasoning.append(option);
    } else {
      const recommended = config.kind === "effort"
        ? "Model recommendation (" + config.default + ")"
        : "Model recommendation (" + (config.default === "thinking" ? "Thinking" : "Direct") + ")";
      const options = [{ value: "auto", label: recommended }, ...config.options];
      for (const item of options) {
        const option = document.createElement("option");
        option.value = item.value;
        option.textContent = item.label;
        generationReasoning.append(option);
      }
    }
    generationReasoning.dataset.profile = profileKey;
  }
  if (!config) {
    generationReasoning.value = "auto";
    generationReasoning.disabled = true;
    return;
  }
  const validModes = ["auto", ...config.options.map(option => option.value)];
  const current = validModes.includes(generationSettings.reasoningMode) ? generationSettings.reasoningMode : "auto";
  generationSettings.reasoningMode = current;
  generationReasoning.value = current;
  generationReasoning.disabled = isGenerating || isLoadingModel;
}
function updateModelProfileUI() {
  const preset = getSelectedModelPreset();
  if (!preset) {
    modelProfileSummary.textContent = "Default model settings.";
    return;
  }
  const native = getModelNativeContextLimit();
  const selectedRuntime = getPerformanceConfig().config.n_ctx;
  const activeRuntime = activePerformanceConfig?.n_ctx;
  const runtimeText = activeRuntime
    ? "Active runtime context " + activeRuntime.toLocaleString() +
      (selectedRuntime !== activeRuntime ? " · next-load context " + selectedRuntime.toLocaleString() : "")
    : "Runtime context on next load " + selectedRuntime.toLocaleString();
  const reasoning = preset.reasoningConfig ? "model-specific reasoning controls available" : "model-default reasoning";
  modelProfileSummary.textContent = preset.label + " · Native context " + (native ? native.toLocaleString() : "unknown") + " · " + runtimeText;
}
function updateGenerationControls() {
  generationTemperature.value = String(generationSettings.temperature);
  generationTopK.value = String(generationSettings.topK);
  generationTopP.value = String(generationSettings.topP);
  generationRepeat.value = String(generationSettings.repeatPenalty);
  document.querySelector("#temperature-value").textContent = generationSettings.temperature.toFixed(1);
  generationSummary.textContent = "Next reply · Temp " + generationSettings.temperature.toFixed(1) + " · Top-k " + generationSettings.topK + " · Top-p " + generationSettings.topP.toFixed(2) + " · Repeat " + generationSettings.repeatPenalty.toFixed(2);
  updateModelProfileUI();
}
function saveGenerationSettings() {
  const key = getSelectedModelPreset()?.id || "unrecognized";
  generationSettingsByModel[key] = {
    temperature: generationSettings.temperature,
    topK: generationSettings.topK,
    topP: generationSettings.topP,
    repeatPenalty: generationSettings.repeatPenalty,
    ...(generationSettings.reasoningMode ? { reasoningMode: generationSettings.reasoningMode } : {})
  };
  try { localStorage.setItem(GENERATION_STORAGE_KEY, JSON.stringify(generationSettingsByModel)); } catch {}
}
function saveCodingSettings() {
  try { localStorage.setItem(CODING_SETTINGS_STORAGE_KEY, JSON.stringify(codingSettings)); } catch {}
}
function updateCodingSettingsUI() {
  codingTemperature.value = String(codingSettings.temperature);
  codingTemperatureValue.textContent = codingSettings.temperature.toFixed(2);
  codingAutoContinue.checked = codingSettings.autoContinue;
  codingAutoReview.checked = codingSettings.autoReview;
}

function applyModelGenerationPreset(modelFile) {
  const preset = getModelGenerationPreset(selectedModelMetadata?.identity) ||
    getModelGenerationPreset(modelFile?.name);
  const key = preset?.id || "unrecognized";
  const saved = generationSettingsByModel[key] && typeof generationSettingsByModel[key] === "object"
    ? generationSettingsByModel[key]
    : {};
  const defaults = preset?.settings || DEFAULT_GENERATION_SETTINGS;
  generationSettings = {
    temperature: clampNumber(saved.temperature, 0, 2, defaults.temperature),
    topK: clampInteger(saved.topK, 1, 100, defaults.topK),
    topP: clampNumber(saved.topP, 0.05, 1, defaults.topP),
    repeatPenalty: clampNumber(saved.repeatPenalty, 1, 2, defaults.repeatPenalty),
    ...(preset?.reasoningConfig ? {
      reasoningMode: preset.reasoningConfig.options.some(option => option.value === saved.reasoningMode)
        ? saved.reasoningMode
        : "auto"
    } : {})
  };
  updateGenerationControls();
  updateReasoningControl();
  if (!preset) {
    generationPresetNote.textContent = "Using default settings for this model.";
    addDiagnostic("Generation preset", "Default settings applied");
    return false;
  }
  const templateNote = preset.reasoningConfig ? " Its reasoning mode can be adjusted separately." : "";
  generationPresetNote.textContent = "Using " + preset.label + " defaults. You can adjust sampling settings." + templateNote;
  addDiagnostic("Generation preset applied", preset.label, {
    ...preset.settings,
    contextLength: preset.contextLength
  });
  return true;
}
function updateGenerationSetting(key, value) {
  if (key === "topP") value = clampNumber(value, 0.05, 1, 1);
  generationSettings[key] = value;
  saveGenerationSettings();
  updateGenerationControls();
  updateReasoningControl();
  updatePerformanceUI();
}
function setStatus(message, state = "loading") {
  statusElement.textContent = message;
  statusElement.dataset.state = state;
}

function stopGeneration() {
  if (!isGenerating || !activeGenerationController || activeGenerationController.signal.aborted) return;
  activeGenerationController.abort();
  const activeStopButton = activeGenerationUI?.stopButton || stopButton;
  activeStopButton.disabled = true;
  activeStopButton.textContent = "Stopping…";
  setStatus("Stopping…", "loading");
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

const SAFE_DIAGNOSTIC_KEYS = new Set([
  "architecture", "contextLength", "metadataTruncated",
  "temperature", "topK", "topP", "repeatPenalty",
  "contextSize", "promptTokens", "outputAllowance", "generatedTokens", "reasoningTokens", "attempts", "continuations", "finishReason",
  "cache_type_k", "cache_type_v", "flash_attn"
]);

const SAFE_DIAGNOSTIC_TEXT = new Set([
  "Default settings applied",
  "Valid",
  "Passed; validation will be reused for this page session",
  "Reusing cached validation from this page session",
  "Failed",
  "Completed",
  "Configured; Wllama selects the supported build",
  "Calling Wllama loadModel() with the selected runtime policy",
  "Wllama loadModel() completed", "Promise resolved",
  "Model loaded successfully", "Requesting shutdown of this load attempt",
  "Wllama shutdown completed",
  "Previous model stopped cleanly; loading the replacement",
  "Stopped by user",
  "Previous model stopped cleanly; loading with updated settings",
  "The GPU runtime could not be stopped safely; reload this page before retrying",
  "Details withheld", "stop", "length", "max_tokens", "max_output_tokens", "inferred_length", "not_reported",
  "Checking the selected GGUF file…", "Testing browser worker support…",
  "Checking WebAssembly builds…", "Creating Wllama instance…",
  "Configuring compatibility runtime…", "Starting local WebAssembly runtime…"
]);

function formatDiagnosticValue(value) {
  // Only known, application-authored status strings and explicitly approved
  // numeric/boolean fields are retained. Error text and arbitrary strings
  // are never copied into diagnostics.
  if (value instanceof Error) return "Error (details withheld)";
  if (typeof value === "string") return SAFE_DIAGNOSTIC_TEXT.has(value) ? value : "";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const safe = {};
  for (const [key, item] of Object.entries(value)) {
    if (!SAFE_DIAGNOSTIC_KEYS.has(key)) continue;
    if (typeof item === "number" && Number.isFinite(item)) safe[key] = item;
    else if (typeof item === "boolean") safe[key] = item;
    else if (key === "architecture" && typeof item === "string" && /^[a-z0-9_-]{1,32}$/i.test(item)) safe[key] = item;
    else if (key === "finishReason" && ["stop", "length", "max_tokens", "max_output_tokens", "inferred_length", "not_reported"].includes(item)) safe[key] = item;
  }
  return Object.keys(safe).length ? JSON.stringify(safe) : "";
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
async function runPreflightChecks(deadlineAt) {
  const remaining = () => Math.max(0, deadlineAt - performance.now());
  const withinDeadline = (promise, stage) => withTimeout(promise, remaining(), "Model loading exceeded the 10-minute overall limit during " + stage + ".");

  if (typeof WebAssembly !== "object") throw new Error("WebAssembly is unavailable in this browser.");
  if (!window.JIMMY_WASM_DEFAULT || !window.JIMMY_WASM_COMPAT) {
    throw new Error("The embedded WebAssembly data URLs are missing from this package.");
  }

  setLoadStage("Checking the selected GGUF file…");
  const header = new Uint8Array(await withinDeadline(selectedModel.slice(0, 4).arrayBuffer(), "GGUF header check"));
  if (String.fromCharCode(...header) !== "GGUF") {
    throw new Error("The selected file does not have a valid GGUF header. Re-select the included .gguf model.");
  }
  addDiagnostic("GGUF header", "Valid");
  selectedModelMetadata = await withinDeadline(inspectGgufMetadata(selectedModel), "GGUF metadata inspection");
  addDiagnostic("GGUF model metadata", { architecture: selectedModelMetadata.architecture, contextLength: selectedModelMetadata.contextLength, metadataTruncated: selectedModelMetadata.truncated });
  const metadataLoadBlockReason = getModelLoadBlockReason({
    name: selectedModel?.name,
    identity: selectedModelMetadata.identity,
    architecture: selectedModelMetadata.architecture
  }, getPerformanceConfig());
  if (metadataLoadBlockReason) throw new Error(metadataLoadBlockReason);
  updatePerformanceUI();

  setLoadStage("Testing browser worker support…");
  await withinDeadline(testBlobWorker(), "browser worker checks");

  setLoadStage("Checking WebAssembly builds…");
  if (!wasmPreflightPromise) {
    wasmPreflightPromise = (async () => {
      async function inspectWasm(label, url) {
        try {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), remaining());
          try {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) throw new Error("Fetch failed with status " + response.status);
            const bytes = await response.arrayBuffer();
            const valid = WebAssembly.validate(bytes);
            return { valid };
          } finally {
            window.clearTimeout(timer);
          }
        } catch (error) {
          if (remaining() <= 0) throw new Error("Model loading exceeded the 10-minute overall limit during WebAssembly checks.");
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
  await withinDeadline(wasmPreflightPromise, "WebAssembly checks");

  webGPUAdapterAvailable = false;
  if (performanceSettings.useGPU && navigator.gpu && typeof navigator.gpu.requestAdapter === "function") {
    try {
      const adapter = await withinDeadline(navigator.gpu.requestAdapter(), "WebGPU adapter check");
      webGPUAdapterAvailable = Boolean(adapter);
    } catch (error) {
      if (performance.now() >= deadlineAt) throw new Error("Model loading exceeded the 10-minute overall limit during WebGPU adapter check.");
    }
  }
}

function installRuntimeDiagnostics() {
  window.addEventListener("error", () => addDiagnostic("Browser error", "Details withheld"));
  window.addEventListener("unhandledrejection", () => addDiagnostic("Unhandled promise rejection", "Details withheld"));
}

function addMessage(text, role, targetMessages = messagesElement, targetScroll = conversationScroll) {
  const message = document.createElement("div");
  message.className = `message message--${role}`;
  message.textContent = text;
  targetMessages.append(message);
  targetScroll.scrollToBottom("auto");
  return message;
}

function getLoadErrorMessage(error) {
  const message = error?.message || String(error || "The model could not be loaded.");
  if (error?.name === "RangeError" || /out of memory|memory access out of bounds|allocation failed|failed to allocate|cannot allocate/i.test(message)) {
    return "The browser appears to have run out of memory while loading or running this model. Choose a smaller GGUF model, close other tabs and applications, switch to Conservative mode, and reload Jimmy before trying again.";
  }
  return message;
}

async function loadModel() {
  if (engine || isLoadingModel || runtimeCleanupFailed) return;
  if (!selectedModel) {
    modelPicker.click();
    return;
  }

  const loadBlockReason = getModelLoadBlockReason(selectedModel, getPerformanceConfig());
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

  const warning = getModelMemoryWarning(selectedModel.size, getPerformanceConfig().hardware.memory);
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
  const loadDeadlineAt = performance.now() + MODEL_LOAD_TIMEOUT_MS;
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
    await runPreflightChecks(loadDeadlineAt);
    if (attemptId !== loadAttemptId) throw new Error("This model-load attempt was superseded.");

    // Apply this model's preset before runtime sizing, not after load.
    applyModelGenerationPreset(selectedModel);
    const performance = getPerformanceConfig();
    const modelPreset = getModelGenerationPreset(selectedModelMetadata?.identity) ||
      getModelGenerationPreset(selectedModel?.name);
    const modelRuntimeConfig = {
      ...performance.config,
      ...(modelPreset?.reasoning ? { reasoning: generationSettings.reasoningMode !== "direct" } : {})
    };
;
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
      model: selectedModel,
      runtimeConfig: modelRuntimeConfig,
      useGPU: performanceSettings.useGPU,
      adapterAvailable: webGPUAdapterAvailable,
      withTimeout,
      timeoutMs: Math.max(0, loadDeadlineAt - window.performance.now()),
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
    if (chatTranscript.length) welcome.hidden = true;
    if (codingTranscript.length) codingWelcome.hidden = true;
    codingModelNote.textContent = "Using the same model. Separate coding chat.";
    input.placeholder = "Message Jimmy…";
    loadButton.hidden = true;
    modelNote.textContent = (activeRuntimeBackend === "webgpu-requested"
      ? "WebGPU requested. GPU use may vary."
      : activeRuntimeBackend === "cpu-fallback"
        ? "GPU unavailable. Using CPU."
        : performanceSettings.useGPU
          ? "No compatible GPU. Using CPU."
          : "Using CPU.") + getSelectedModelContextNote();
    setStatus(activeRuntimeBackend === "webgpu-requested"
      ? "Ready · WebGPU requested"
      : activeRuntimeBackend === "cpu-fallback"
        ? "Ready · CPU fallback"
        : "Ready · CPU", "connected");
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
    runtimeCleanupFailed = true;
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

modelPicker.addEventListener("change", async () => {
  const file = modelPicker.files?.[0];
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".gguf")) {
    modelNote.textContent = engine
      ? "Please choose a GGUF model file. The current model is still loaded."
      : "Please choose a GGUF model file.";
    modelPicker.value = "";
    codingModelNote.textContent = "Please choose a valid GGUF model file.";
    if (!engine) {
      selectedModel = null;
      updatePerformanceUI();
      loadButton.textContent = "Choose local AI model";
      loadButton.disabled = runtimeCleanupFailed || isLoadingModel;
      changeModelButton.hidden = true;
    }
    return;
  }

  const loadBlockReason = getModelLoadBlockReason(file, getPerformanceConfig());
  if (loadBlockReason && engine) {
    modelNote.textContent = loadBlockReason + " Your currently loaded model remains active.";
    codingModelNote.textContent = "Gemma 4 was not loaded. Your current model remains active.";
    modelPicker.value = "";
    return;
  }

  selectedModel = file;
  selectedModelMetadata = null;
  applyModelGenerationPreset(file);
  codingModelNote.textContent = file.name + " selected. Load it from the Chat tab or the Coding tab.";
  codingLoadModel.hidden = false;
  updatePerformanceUI();
  if (engine) {
    await switchLoadedModel(file);
    return;
  }

  const selectionMemoryWarning = getModelMemoryWarning(file.size, getPerformanceConfig().hardware.memory);
  modelNote.textContent = `${file.name} selected · ${(file.size / 1024 / 1024).toFixed(0)} MB.${getSelectedModelContextNote()}${selectionMemoryWarning ? " Memory warning: " + selectionMemoryWarning : ""}${loadBlockReason ? " " + loadBlockReason : " Select Load local AI model to start."}`;
  loadButton.textContent = "Load selected model";
  loadButton.disabled = isLoadingModel || runtimeCleanupFailed;
  changeModelButton.hidden = false;
  changeModelButton.disabled = isLoadingModel || runtimeCleanupFailed;
});


function getWorkspaceUI(mode) {
  if (mode === "coding") return {
    form: codingForm, input: codingInput, messages: codingMessagesElement,
    sendButton: codingSendButton, stopButton: codingStopButton,
    clearButton: codingClearButton, scroll: codingScroll, systemPrompt: codingSystemPrompt,
    attachButton: codingAttachButton, filePicker: codingFilePicker, attachmentList: codingAttachmentList
  };
  return {
    form, input, messages: messagesElement,
    sendButton, stopButton, clearButton, scroll: conversationScroll, systemPrompt,
    attachButton: chatAttachButton, filePicker: chatFilePicker, attachmentList: chatAttachmentList
  };
}
function formatAttachmentSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}
function renderPendingAttachments(mode) {
  const ui = getWorkspaceUI(mode);
  ui.attachmentList.replaceChildren();
  for (const attachment of pendingAttachments[mode]) {
    const item = document.createElement("div");
    item.className = "attachment-item";
    const details = document.createElement("div");
    details.className = "attachment-details";
    const name = document.createElement("span");
    name.className = "attachment-name";
    name.textContent = attachment.name;
    const status = document.createElement("span");
    status.className = "attachment-status";
    status.textContent = attachment.state === "loading" ? "Reading…" :
      attachment.state === "error" ? "Could not attach: " + attachment.error :
      formatAttachmentSize(attachment.size);
    details.append(name, status);
    if (attachment.warning) {
      const warning = document.createElement("p");
      warning.className = "attachment-warning";
      warning.textContent = attachment.warning;
      details.append(warning);
    }
    if (attachment.formatNote) {
      const note = document.createElement("p");
      note.className = "attachment-info";
      note.textContent = attachment.formatNote;
      details.append(note);
    }
    item.append(details);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "attachment-remove";
    remove.textContent = "Remove";
    remove.disabled = isGenerating;
    remove.addEventListener("click", () => {
      pendingAttachments[mode] = pendingAttachments[mode].filter(entry => entry.id !== attachment.id);
      renderPendingAttachments(mode);
    });
    item.append(remove);
    ui.attachmentList.append(item);
  }
  if (pendingAttachments[mode].length) {
    const privacyNote = document.createElement("p");
    privacyNote.className = "attachment-disclosure";
    privacyNote.textContent = "Files stay on this device.";
    ui.attachmentList.append(privacyNote);
  }
  ui.attachmentList.hidden = pendingAttachments[mode].length === 0;
}
async function addFilesToWorkspace(mode, files) {
  if (isGenerating) return;
  for (const file of Array.from(files || [])) {
    const pending = { id: crypto.randomUUID(), file, name: file.name, size: file.size, state: "loading", warning: file.size > LARGE_FILE_WARNING_BYTES ? "Large file (" + (file.size / 1048576).toFixed(1) + " MB). There is no size cutoff, but reading it uses extra memory and its contents may exceed the model context." : "" };
    pendingAttachments[mode].push(pending);
    renderPendingAttachments(mode);
    try {
      const prepared = await prepareFileAttachment(file);
      Object.assign(pending, prepared, { state: "ready" });
    } catch (error) {
      pending.state = "error";
      pending.error = error?.message || String(error);
    }
    renderPendingAttachments(mode);
  }
  if (engine && !isGenerating) setStatus("Ready", "connected");
}
function addEditedFileActions(output, attachments, reply) {
  const actions = document.createElement("div");
  actions.className = "message-file-actions";
  const label = document.createElement("span");
  label.textContent = "Edited copies";
  actions.append(label);
  for (const attachment of attachments) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "edited-file-button";
    button.textContent = "Download " + attachment.name;
    button.addEventListener("click", async () => {
      button.disabled = true;
      button.textContent = "Preparing…";
      try {
        const result = await createEditedFile(attachment, reply, attachments.length);
        const url = URL.createObjectURL(result.blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = result.filename;
        link.hidden = true;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        button.textContent = "Download again: " + attachment.name;
      } catch (error) {
        button.textContent = "Export failed";
        button.title = error?.message || String(error);
      } finally {
        button.disabled = false;
      }
    });
    actions.append(button);
  }
  output.append(actions);
}
function getWorkspaceConversation(mode) {
  return mode === "coding" ? codingConversation : conversation;
}
function setWorkspaceConversation(mode, next) {
  if (mode === "coding") codingConversation = next;
  else conversation = next;
}
function setActiveWorkspace(mode) {
  const coding = mode === "coding";
  chatWorkspacePanel.hidden = coding;
  codingWorkspacePanel.hidden = !coding;
  chatTabButton.setAttribute("aria-selected", String(!coding));
  codingTabButton.setAttribute("aria-selected", String(coding));
  chatTabButton.tabIndex = coding ? -1 : 0;
  codingTabButton.tabIndex = coding ? 0 : -1;
}
chatTabButton.addEventListener("click", () => setActiveWorkspace("chat"));
codingTabButton.addEventListener("click", () => setActiveWorkspace("coding"));
function getWorkspaceTranscript(mode) {
  return mode === "coding" ? codingTranscript : chatTranscript;
}
function setWorkspaceTranscript(mode, messages) {
  if (mode === "coding") codingTranscript = messages;
  else chatTranscript = messages;
}
function updateWorkspaceModelContext(mode) {
  const ui = getWorkspaceUI(mode);
  const recent = getWorkspaceTranscript(mode).slice(-MAX_HISTORY_MESSAGES);
  if (recent[0]?.role === "assistant") recent.shift();
  setWorkspaceConversation(mode, [ui.systemPrompt, ...recent]);
}
function persistSavedChatStore() {
  const saved = saveChatStore(savedChatStore);
  chatSaveStatus.textContent = saved
    ? "Chats save on this device. Attached files are not stored."
    : "Could not save chats. Browser storage may be unavailable or full.";
  chatSaveStatus.dataset.saveState = saved ? "saved" : "error";
  renderSavedChatList();
  return saved;
}
function renderSavedChatList() {
  savedChatList.replaceChildren();
  const chats = [...savedChatStore.chats].sort((a, b) => b.updatedAt - a.updatedAt);
  if (!chats.length) {
    const empty = document.createElement("li");
    empty.className = "saved-chat-empty";
    empty.textContent = "No saved chats yet.";
    savedChatList.append(empty);
    return;
  }
  for (const chat of chats) {
    const item = document.createElement("li");
    item.className = "saved-chat-item";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "saved-chat-open";
    open.dataset.active = String(savedChatStore.activeChatIds[chat.mode] === chat.id);
    const title = document.createElement("span");
    title.className = "saved-chat-name";
    title.textContent = chat.title;
    const details = document.createElement("span");
    details.className = "saved-chat-details";
    const date = Number.isFinite(chat.updatedAt) && chat.updatedAt > 0
      ? new Date(chat.updatedAt).toLocaleDateString()
      : "";
    details.textContent = (chat.mode === "coding" ? "Coding" : "Chat") + (date ? " · " + date : "");
    open.append(title, details);
    open.addEventListener("click", () => openSavedChat(chat.id));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "saved-chat-delete";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Delete " + chat.title);
    remove.addEventListener("click", () => deleteSavedChat(chat.id));
    item.append(open, remove);
    savedChatList.append(item);
  }
}
function saveWorkspaceTranscript(mode) {
  const messages = getWorkspaceTranscript(mode);
  if (!messages.length) return true;
  const activeId = savedChatStore.activeChatIds[mode];
  let chat = savedChatStore.chats.find(item => item.id === activeId && item.mode === mode);
  const now = Date.now();
  if (!chat) {
    chat = {
      id: createChatId(now),
      mode,
      title: "New chat",
      createdAt: now,
      updatedAt: now,
      messages: []
    };
    savedChatStore.chats.push(chat);
    savedChatStore.activeChatIds[mode] = chat.id;
  }
  chat.messages = messages.map(message => ({ role: message.role, content: message.content }));
  chat.title = getChatTitle(chat.messages);
  chat.updatedAt = now;
  return persistSavedChatStore();
}
function renderWorkspaceTranscript(mode) {
  const ui = getWorkspaceUI(mode);
  const transcript = getWorkspaceTranscript(mode);
  ui.messages.replaceChildren();
  const workspaceWelcome = mode === "coding" ? codingWelcome : welcome;
  workspaceWelcome.hidden = transcript.length > 0 && Boolean(engine);
  for (const message of transcript) {
    const element = addMessage(message.content, message.role, ui.messages, ui.scroll);
    if (message.role === "assistant") renderAssistantMarkdown(element, message.content);
  }
  ui.scroll.scrollToBottom("auto");
}
function startNewChat(mode) {
  if (isGenerating) return;
  const ui = getWorkspaceUI(mode);
  savedChatStore.activeChatIds[mode] = null;
  setWorkspaceTranscript(mode, []);
  setWorkspaceConversation(mode, [ui.systemPrompt]);
  pendingAttachments[mode] = [];
  renderPendingAttachments(mode);
  renderWorkspaceTranscript(mode);
  persistSavedChatStore();
  ui.input.focus();
}
function openSavedChat(id) {
  if (isGenerating) return;
  const chat = savedChatStore.chats.find(item => item.id === id);
  if (!chat) return;
  savedChatStore.activeChatIds[chat.mode] = chat.id;
  setWorkspaceTranscript(chat.mode, chat.messages.map(message => ({ ...message })));
  updateWorkspaceModelContext(chat.mode);
  pendingAttachments[chat.mode] = [];
  renderPendingAttachments(chat.mode);
  renderWorkspaceTranscript(chat.mode);
  setActiveWorkspace(chat.mode);
  persistSavedChatStore();
  setSettingsOpen(false);
  getWorkspaceUI(chat.mode).input.focus();
}
function deleteSavedChat(id) {
  if (isGenerating) return;
  const chat = savedChatStore.chats.find(item => item.id === id);
  if (!chat || !window.confirm("Delete this saved chat?")) return;
  savedChatStore.chats = savedChatStore.chats.filter(item => item.id !== id);
  if (savedChatStore.activeChatIds[chat.mode] === id) {
    savedChatStore.activeChatIds[chat.mode] = null;
    setWorkspaceTranscript(chat.mode, []);
    setWorkspaceConversation(chat.mode, [getWorkspaceUI(chat.mode).systemPrompt]);
    pendingAttachments[chat.mode] = [];
    renderPendingAttachments(chat.mode);
    renderWorkspaceTranscript(chat.mode);
  }
  persistSavedChatStore();
}
function restoreSavedChatWorkspaces() {
  for (const mode of ["chat", "coding"]) {
    const id = savedChatStore.activeChatIds[mode];
    const chat = savedChatStore.chats.find(item => item.id === id && item.mode === mode);
    if (chat) {
      setWorkspaceTranscript(mode, chat.messages.map(message => ({ ...message })));
      updateWorkspaceModelContext(mode);
      renderWorkspaceTranscript(mode);
    } else {
      savedChatStore.activeChatIds[mode] = null;
    }
  }
}
restoreSavedChatWorkspaces();
renderSavedChatList();
for (const tab of [chatTabButton, codingTabButton]) {
  tab.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = tab === chatTabButton ? codingTabButton : chatTabButton;
    next.focus();
    next.click();
  });
}

async function countTextTokens(text) {
  try {
    const tokenIds = await engine.tokenize(text, { addSpecial: false });
    return Array.isArray(tokenIds) ? tokenIds.length : null;
  } catch {
    return null;
  }
}
function isLengthFinishReason(reason) {
  return ["length", "max_tokens", "max_output_tokens", "inferred_length"].includes(String(reason || "").toLowerCase());
}
function createTokenStats(contextSize) {
  return {
    contextSize: contextSize,
    promptTokens: 0,
    outputAllowance: 0,
    generatedTokens: 0,
    generatedTokensKnown: true,
    reasoningTokens: 0,
    reasoningTokensReported: false,
    finishReason: "not_reported",
    attempts: 0,
    continuations: 0,
    truncated: false,
    continuationFailed: false
  };
}
function addRequestTokenStats(stats, request) {
  stats.promptTokens += request.fittedPrompt.promptTokens;
  stats.outputAllowance += request.fittedPrompt.responseTokens;
  if (Number.isFinite(request.generatedTokens)) stats.generatedTokens += request.generatedTokens;
  else stats.generatedTokensKnown = false;
  const reasoning = request.streamResult.usage && request.streamResult.usage.reasoningTokens;
  if (Number.isFinite(reasoning)) {
    stats.reasoningTokens += reasoning;
    stats.reasoningTokensReported = true;
  }
  const reason = request.streamResult.finishReason;
  const allowanceReached = Number.isFinite(request.generatedTokens) &&
    request.generatedTokens >= Math.max(1, request.fittedPrompt.responseTokens - 2);
  stats.finishReason = isLengthFinishReason(reason) ? reason : allowanceReached ? "inferred_length" : reason || "not_reported";
  stats.attempts += 1;
}
function mergeTokenStats(target, source) {
  target.contextSize = Math.max(target.contextSize || 0, source.contextSize || 0);
  target.promptTokens += source.promptTokens;
  target.outputAllowance += source.outputAllowance;
  target.generatedTokens += source.generatedTokens;
  target.generatedTokensKnown = target.generatedTokensKnown && source.generatedTokensKnown;
  if (source.reasoningTokensReported) {
    target.reasoningTokens += source.reasoningTokens;
    target.reasoningTokensReported = true;
  }
  target.attempts += source.attempts;
  target.continuations += source.continuations;
  target.finishReason = source.finishReason || target.finishReason;
  target.truncated = target.truncated || source.truncated;
  target.continuationFailed = target.continuationFailed || source.continuationFailed;
}
async function requestGeneration(messages, mode, signal, onChunk, onStreamReady) {
  const contextSize = activePerformanceConfig && activePerformanceConfig.n_ctx
    ? activePerformanceConfig.n_ctx
    : getPerformanceConfig().config.n_ctx;
  const fittedPrompt = await fitPromptMessages(messages, {
    tokenize: (content, options) => engine.tokenize(content, options),
    contextSize: contextSize,
    responseTokens: getEffectiveResponseLimit(),
    reserveTokens: PROMPT_TEMPLATE_RESERVE_TOKENS,
    minimumResponseTokens: MINIMUM_RESPONSE_TOKENS
  });
  const samplingSettings = mode === "coding"
    ? { ...generationSettings, temperature: codingSettings.temperature }
    : generationSettings;
  const templateKwargs = getSelectedModelChatTemplateKwargs();
  const stream = await engine.createChatCompletion({
    messages: fittedPrompt.messages,
    max_tokens: fittedPrompt.responseTokens,
    ...createSamplingOptions(samplingSettings),
    ...(templateKwargs ? { chat_template_kwargs: templateKwargs } : {}),
    abortSignal: signal,
    stream: true
  });
  if (onStreamReady) onStreamReady();
  const streamResult = await collectChatStream(stream, { signal, onChunk: onChunk });
  const generatedTokens = Number.isFinite(streamResult.usage && streamResult.usage.completionTokens)
    ? streamResult.usage.completionTokens
    : (runtimeDiagnosticsEnabled || (mode === "coding" && codingSettings.autoContinue))
      ? await countTextTokens(streamResult.reply)
      : null;
  return { fittedPrompt, streamResult, generatedTokens, contextSize };
}
async function generateWithContinuations(options) {
  const mode = options.mode;
  const signal = options.signal;
  const maxContinuations = Number.isFinite(options.maxContinuations)
    ? Math.max(0, options.maxContinuations)
    : Infinity;
  const contextSize = activePerformanceConfig && activePerformanceConfig.n_ctx
    ? activePerformanceConfig.n_ctx
    : getPerformanceConfig().config.n_ctx;
  const stats = createTokenStats(contextSize);
  let reply = "";
  let currentMessages = options.messages;
  let consecutiveEmptyContinuations = 0;
  for (let attempt = 0; attempt <= maxContinuations; attempt++) {
    let request;
    try {
      request = await requestGeneration(currentMessages, mode, signal, options.onChunk, options.onStreamReady);
    } catch (error) {
      error = preservePartialReply(error, reply);
      if (typeof error?.partialReply === "string") reply = error.partialReply;
      if (attempt > 0 && reply) {
        stats.continuationFailed = true;
        stats.truncated = true;
        break;
      }
      throw error;
    }
    const previousLength = reply.length;
    reply += request.streamResult.reply;
    addRequestTokenStats(stats, request);
    if (signal.aborted || request.streamResult.stopped) break;
    if (!isLengthFinishReason(stats.finishReason)) break;
    if (reply.length === previousLength) {
      consecutiveEmptyContinuations += 1;
      if (consecutiveEmptyContinuations >= 2) {
        stats.continuationFailed = true;
        stats.truncated = true;
        break;
      }
    } else {
      consecutiveEmptyContinuations = 0;
    }
    if (attempt === maxContinuations) {
      stats.truncated = true;
      break;
    }
    stats.continuations += 1;
    const continuationPrompt =
      "Original request:\n" + (options.originalRequest || "") +
      "\n\nThe previous response reached the output token limit. Continue exactly where it stopped. Do not repeat earlier text, restart, or change the requested task. Preserve code fences and formatting.\n\nPrevious partial response:\n" +
      reply + "\n\nContinue now with only the remaining response.";
    currentMessages = [mode === "coding" ? codingSystemPrompt : systemPrompt, { role: "user", content: continuationPrompt }];
  }
  if (isLengthFinishReason(stats.finishReason)) stats.truncated = true;
  return { reply: reply, stats: stats };
}
function looksLikeCode(text) {
  return text.indexOf(String.fromCharCode(96).repeat(3)) >= 0 ||
    /(?:<!doctype\s+html|<html\b|<script\b|(?:^|\n)\s*(?:const|let|var|function|class|import|export|def|func|fn|using|public|private|return|print|async|await)\b|<div\b|\b(?:SELECT|CREATE|INSERT|UPDATE|DELETE)\b)/i.test(text);
}
async function reviewCodingOutput(originalRequest, generatedReply, conversationHistory, signal, reviewContext = "Automated review requested.") {
  const priorContext = conversationHistory
    .filter(message => message && (message.role === "user" || message.role === "assistant"))
    .slice(-MAX_HISTORY_MESSAGES);
  if (priorContext.at(-1)?.role === "user" && priorContext.at(-1).content === originalRequest) {
    priorContext.pop();
  }
  const reviewPrompt =
    "Latest user request:\n" + originalRequest +
    "\n\nGenerated response to review:\n" + generatedReply +
    "\n\nAutomated review context:\n" + reviewContext +
    "\n\nReview the response for missing requested features, obvious syntax/logic mistakes, broken event/state flow, and incomplete placeholders. Treat the preceding conversation as requirements. Do not remove or rewrite existing functionality unless the latest request explicitly asks for it. If you find a concrete problem, return the complete corrected response, preserving all requested behavior and code fences. If no concrete correction is needed, return the original response unchanged. Do not return only a review report or claim that you executed or tested the code.";
  return generateWithContinuations({
    messages: [codingSystemPrompt, ...priorContext, { role: "user", content: reviewPrompt }],
    mode: "coding",
    signal: signal,
    onChunk: () => {},
    maxContinuations: codingSettings.autoContinue ? null : 0,
    originalRequest: originalRequest
  });
}
async function submitWorkspaceMessage(event, mode) {
  event.preventDefault();
  const ui = getWorkspaceUI(mode);
  const text = ui.input.value.trim();
  if (!text || !engine || isGenerating) return;
  if (pendingAttachments[mode].some(item => item.state === "loading")) {
    setStatus("Still reading attached files…", "loading");
    return;
  }
  const sentAttachments = pendingAttachments[mode].filter(item => item.state === "ready");
  const messageContent = buildAttachmentPrompt(text, sentAttachments);
  for (const attachment of sentAttachments) attachment.content = "";
  const visibleText = text + (sentAttachments.length
    ? "\n\nAttached: " + sentAttachments.map(item => item.name).join(", ")
    : "");
  const workspaceWelcome = mode === "coding" ? codingWelcome : welcome;
  workspaceWelcome.hidden = true;

  addMessage(visibleText, "user", ui.messages, ui.scroll);
  getWorkspaceTranscript(mode).push({ role: "user", content: visibleText });
  saveWorkspaceTranscript(mode);
  pendingAttachments[mode] = pendingAttachments[mode].filter(item => item.state === "error");
  renderPendingAttachments(mode);
  ui.input.value = "";
  isGenerating = true;
  activeGenerationUI = ui;
  updatePerformanceUI();
  const generationController = new AbortController();
  activeGenerationController = generationController;
  ui.sendButton.hidden = true;
  ui.stopButton.hidden = false;
  ui.stopButton.disabled = false;
  ui.stopButton.textContent = "Stop";
  ui.sendButton.disabled = true;
  ui.attachButton.disabled = true;
  ui.clearButton.disabled = true;
  const otherUI = getWorkspaceUI(mode === "coding" ? "chat" : "coding");
  otherUI.sendButton.disabled = true;
  otherUI.attachButton.disabled = true;
  otherUI.input.disabled = true;
  otherUI.clearButton.disabled = true;

  const output = addMessage("Thinking…", "thinking", ui.messages, ui.scroll);
  const workspaceConversation = getWorkspaceConversation(mode);
  workspaceConversation.push({ role: "user", content: messageContent });
  const generationStartedAt = runtimeDiagnosticsEnabled ? performance.now() : 0;
  let streamReadyAt = null;
  let firstTokenAt = null;
  let streamedChunks = 0;
  let reply = "";
  let tokenStats = createTokenStats(activePerformanceConfig ? activePerformanceConfig.n_ctx : 0);
  let reviewCompleted = false;
  let reviewUnavailable = false;
  const streamFadeDurationMs = 135;
  const streamBatcher = createStreamBatcher({
    onBatch: batchText => {
      const batch = document.createElement("span");
      batch.className = "message-text-batch";
      batch.textContent = batchText;
      output.append(batch);
      ui.scroll.scrollToBottom("auto");
    }
  });

  try {
    setStatus(mode === "coding" ? "Writing code…" : "Thinking…", "loading");
    const recentMessages = workspaceConversation.slice(1).slice(-MAX_HISTORY_MESSAGES);
    if (recentMessages[0] && recentMessages[0].role === "assistant") recentMessages.shift();
    const generation = await generateWithContinuations({
      messages: [ui.systemPrompt, ...recentMessages],
      mode: mode,
      signal: generationController.signal,
      onStreamReady: () => {
        if (runtimeDiagnosticsEnabled && streamReadyAt === null) streamReadyAt = performance.now();
      },
      onChunk: piece => {
        if (runtimeDiagnosticsEnabled && firstTokenAt === null) firstTokenAt = performance.now();
        if (runtimeDiagnosticsEnabled) streamedChunks += 1;
        if (output.classList.contains("message--thinking")) {
          output.className = "message message--assistant";
          output.replaceChildren();
          setStatus(mode === "coding" ? "Generating code…" : "Replying…", "loading");
        }
        streamBatcher.push(piece);
      },
      maxContinuations: mode === "coding" && codingSettings.autoContinue ? null : 0,
      originalRequest: messageContent
    });
    reply = generation.reply;
    tokenStats = generation.stats;
    streamBatcher.flush();
    if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
    if (!reply.trim()) throw new Error("The model returned an empty response.");

    let sandboxResult = null;
    if (mode === "coding" && codingSettings.autoReview && !tokenStats.truncated && looksLikeCode(reply)) {
      const originalReply = reply;
      output.className = "message message--thinking";
      output.textContent = "Checking code…";
      setStatus("Checking code…", "loading");
      try {
        sandboxResult = await runHtmlInSandbox(originalReply);
        if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
        const needsModelReview = sandboxResult.status === "failed" || sandboxResult.status === "timeout" || sandboxResult.status === "skipped";
        if (needsModelReview) {
          output.textContent = "Reviewing code…";
          setStatus("Reviewing code…", "loading");
          const review = await reviewCodingOutput(
            messageContent, originalReply, recentMessages, generationController.signal,
            sandboxResult.status === "skipped" ? "No executable HTML document was available for browser testing. Review the implementation against the user's requirements and inspect it for syntax, logic, and completeness issues. " + JSON.stringify(sandboxResult.errors || []) :
              "Browser sandbox findings: " + JSON.stringify(sandboxResult.errors || sandboxResult.reason || [])
          );
          mergeTokenStats(tokenStats, review.stats);
          if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
          if (review.reply.trim() && looksLikeCode(review.reply) && !review.stats.truncated) {
            output.textContent = "Verifying correction…";
            setStatus("Verifying correction…", "loading");
            const correctedSandbox = await runHtmlInSandbox(review.reply);
            if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
            const originalWasRunnable = sandboxResult.status === "failed" || sandboxResult.status === "timeout";
            const correctionFailed = correctedSandbox.status === "failed" ||
              correctedSandbox.status === "timeout" ||
              (correctedSandbox.errors?.length || 0) > 0 ||
              (originalWasRunnable && correctedSandbox.status !== "passed");
            if (correctionFailed) {
              reviewUnavailable = true;
              reply = originalReply;
            } else {
              reply = review.reply;
              reviewCompleted = true;
              sandboxResult = correctedSandbox;
            }
          } else {
            reviewUnavailable = true;
            reply = originalReply;
          }
        } else {
          reviewCompleted = true;
        }
      } catch (error) {
        if (generationController.signal.aborted || error.name === "AbortError") throw error;
        reviewUnavailable = true;
        reply = originalReply;
      }
    }

    if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
    if (reply && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      await new Promise(resolve => window.setTimeout(resolve, streamFadeDurationMs));
    }
    if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
    const completedReply = reply.trim();
    if (!completedReply) throw new Error("The model returned an empty response.");

    if (runtimeDiagnosticsEnabled) {
      const generationFinishedAt = performance.now();
      const words = completedReply.split(/\s+/).filter(Boolean).length;
      const generationMs = firstTokenAt === null ? 0 : generationFinishedAt - firstTokenAt;
      const diagnosticTokens = {
        contextSize: tokenStats.contextSize,
        promptTokens: tokenStats.promptTokens,
        outputAllowance: tokenStats.outputAllowance,
        generatedTokens: tokenStats.generatedTokensKnown ? tokenStats.generatedTokens : null,
        reasoningTokens: tokenStats.reasoningTokensReported ? tokenStats.reasoningTokens : null,
        finishReason: tokenStats.finishReason,
        attempts: tokenStats.attempts,
        continuations: tokenStats.continuations
      };
      renderRuntimeDiagnostics({
        backend: activeRuntimeBackend || "unknown",
        streamSetupMs: (streamReadyAt === null ? generationFinishedAt : streamReadyAt) - generationStartedAt,
        firstTokenMs: firstTokenAt === null ? generationFinishedAt - generationStartedAt : firstTokenAt - generationStartedAt,
        generationMs: generationMs,
        totalMs: generationFinishedAt - generationStartedAt,
        words: words,
        characters: completedReply.length,
        chunks: streamedChunks,
        wordsPerSecond: generationMs > 0 ? words / (generationMs / 1000) : 0,
        tokens: diagnosticTokens
      });
      addDiagnostic("Generation token usage", diagnosticTokens);
    }

    workspaceConversation.push({ role: "assistant", content: completedReply });
    getWorkspaceTranscript(mode).push({ role: "assistant", content: completedReply });
    saveWorkspaceTranscript(mode);
    const recentHistory = workspaceConversation.slice(1).slice(-MAX_HISTORY_MESSAGES);
    if (recentHistory[0] && recentHistory[0].role === "assistant") recentHistory.shift();
    setWorkspaceConversation(mode, [ui.systemPrompt, ...recentHistory]);
    output.className = "message message--assistant";
    renderAssistantMarkdown(output, completedReply);
    const editableAttachments = sentAttachments.filter(attachment =>
      hasEditedFilePayload(completedReply, attachment, sentAttachments.length)
    );
    if (editableAttachments.length) addEditedFileActions(output, editableAttachments, completedReply);
    if (reviewCompleted || reviewUnavailable || tokenStats.truncated) {
      const note = document.createElement("span");
      note.className = "message-stopped-note";
      note.textContent = reviewCompleted
        ? sandboxResult?.status === "passed"
          ? "Sandbox execution passed. Feature correctness is not guaranteed."
          : "AI review complete. Code not executed."
        : reviewUnavailable
          ? "AI self-review could not be completed; the original generated response was kept."
          : tokenStats.continuationFailed
            ? "A continuation failed; the partial response was kept."
            : "The response reached its output limit and may be incomplete.";
      output.append(note);
    }
    ui.scroll.scrollToBottom("auto");
    setStatus("Ready", "connected");
  } catch (error) {
    if (generationController.signal.aborted || error?.name === "AbortError") {
      const partialReply = reply.trim();
      if (partialReply) {
        workspaceConversation.push({ role: "assistant", content: partialReply });
        getWorkspaceTranscript(mode).push({ role: "assistant", content: partialReply });
        saveWorkspaceTranscript(mode);
        const recentHistory = workspaceConversation.slice(1).slice(-MAX_HISTORY_MESSAGES);
        if (recentHistory[0] && recentHistory[0].role === "assistant") recentHistory.shift();
        setWorkspaceConversation(mode, [ui.systemPrompt, ...recentHistory]);
        output.className = "message message--assistant";
        renderAssistantMarkdown(output, partialReply);
        const stoppedNote = document.createElement("span");
        stoppedNote.className = "message-stopped-note";
        stoppedNote.textContent = "Stopped";
        output.append(stoppedNote);
      } else {
        output.remove();
      }
      addDiagnostic("Generation", "Stopped by user");
      setStatus("Stopped", "connected");
    } else {
      const partialReply = (reply.trim()
        ? reply
        : (typeof error?.partialReply === "string" ? error.partialReply : "")).trim();
      streamBatcher.flush();
      if (partialReply) {
        const lastMessage = workspaceConversation.at(-1);
        if (lastMessage?.role !== "assistant" || lastMessage.content !== partialReply) {
          workspaceConversation.push({ role: "assistant", content: partialReply });
          const transcript = getWorkspaceTranscript(mode);
          if (transcript.at(-1)?.role !== "assistant" || transcript.at(-1).content !== partialReply) {
            transcript.push({ role: "assistant", content: partialReply });
          }
          saveWorkspaceTranscript(mode);
        }
        const recentHistory = workspaceConversation.slice(1).slice(-MAX_HISTORY_MESSAGES);
        if (recentHistory[0] && recentHistory[0].role === "assistant") recentHistory.shift();
        setWorkspaceConversation(mode, [ui.systemPrompt, ...recentHistory]);
        output.className = "message message--assistant";
        renderAssistantMarkdown(output, partialReply);
        const partialNote = document.createElement("span");
        partialNote.className = "message-stopped-note";
        partialNote.textContent = "Generation was interrupted by an error. The partial response was saved.";
        output.append(partialNote);
      } else {
        workspaceConversation.pop();
        setWorkspaceConversation(mode, workspaceConversation);
        output.remove();
      }
      addMessage("Error: " + (error?.message || error), "error", ui.messages, ui.scroll);
      setStatus(engine ? "Ready · generation error" : "Model unavailable", engine ? "connected" : "offline");
    }
  } finally {
    streamBatcher.clear();
    if (activeGenerationController === generationController) activeGenerationController = null;
    activeGenerationUI = null;
    isGenerating = false;
    for (const workspace of [getWorkspaceUI("chat"), getWorkspaceUI("coding")]) {
      workspace.sendButton.hidden = false;
      workspace.stopButton.hidden = true;
      workspace.stopButton.disabled = true;
      workspace.stopButton.textContent = "Stop";
      workspace.input.disabled = !engine;
      workspace.sendButton.disabled = !engine;
      workspace.attachButton.disabled = false;
      workspace.clearButton.disabled = false;
    }
    updatePerformanceUI();
    ui.input.focus();
  }
}
form.addEventListener("submit", event => submitWorkspaceMessage(event, "chat"));
codingForm.addEventListener("submit", event => submitWorkspaceMessage(event, "coding"));
for (const mode of ["chat", "coding"]) {
  const ui = getWorkspaceUI(mode);
  ui.attachButton.addEventListener("click", () => ui.filePicker.click());
  ui.filePicker.addEventListener("change", () => {
    addFilesToWorkspace(mode, ui.filePicker.files);
    ui.filePicker.value = "";
  });
  ui.form.addEventListener("dragover", event => {
    if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return;
    event.preventDefault();
    ui.form.classList.add("composer--drag-over");
  });
  ui.form.addEventListener("dragleave", event => {
    if (!ui.form.contains(event.relatedTarget)) ui.form.classList.remove("composer--drag-over");
  });
  ui.form.addEventListener("drop", event => {
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    ui.form.classList.remove("composer--drag-over");
    addFilesToWorkspace(mode, event.dataTransfer.files);
  });
}


stopButton.addEventListener("click", stopGeneration);
codingStopButton.addEventListener("click", stopGeneration);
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
  codingInput.disabled = true;
  codingSendButton.disabled = true;
  clearButton.disabled = true;
  codingClearButton.disabled = true;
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
    codingInput.disabled = true;
    codingSendButton.disabled = true;
    loadButton.disabled = true;
    loadButton.hidden = false;
    loadButton.textContent = "Reload page to recover";
    applyPerformanceButton.disabled = true;
    modelNote.textContent = "Jimmy could not confirm a clean runtime restart. Reload the page before trying again.";
  } finally {
    clearButton.disabled = false;
    codingClearButton.disabled = false;
    if (engine) updatePerformanceUI();
  }
}
applyPerformanceButton.addEventListener("click", applyPerformanceSettings);

performanceMode.value = performanceSettings.mode;
memoryOverrideEnabled.checked = performanceSettings.memoryOverrideEnabled;
memoryOverrideGB.value = String(performanceSettings.memoryOverrideGB);
memoryOverrideEnabled.disabled = isLoadingModel || isGenerating || runtimeCleanupFailed;
memoryOverrideGB.disabled = !performanceSettings.memoryOverrideEnabled || isLoadingModel || isGenerating || runtimeCleanupFailed;
memoryOverrideEnabled.addEventListener("change", () => {
  performanceSettings.memoryOverrideEnabled = memoryOverrideEnabled.checked;
  savePerformanceSettings();
  updatePerformanceUI();
});
memoryOverrideGB.addEventListener("change", () => {
  performanceSettings.memoryOverrideGB = clampInteger(memoryOverrideGB.value, 1, 256, 32);
  memoryOverrideGB.value = String(performanceSettings.memoryOverrideGB);
  savePerformanceSettings();
  updatePerformanceUI();
});
gpuAcceleration.checked = performanceSettings.useGPU;
gpuAcceleration.addEventListener("change", () => {
  performanceSettings.useGPU = gpuAcceleration.checked;
  savePerformanceSettings();
  updatePerformanceUI();
});
generationReasoning.addEventListener("change", () => updateGenerationSetting("reasoningMode", generationReasoning.value));
codingTemperature.addEventListener("input", () => {
  codingTemperatureValue.textContent = Number(codingTemperature.value).toFixed(2);
});
codingTemperature.addEventListener("change", () => {
  codingSettings.temperature = clampNumber(codingTemperature.value, 0, 1, 0.3);
  saveCodingSettings();
  updateCodingSettingsUI();
});
codingAutoContinue.addEventListener("change", () => {
  codingSettings.autoContinue = codingAutoContinue.checked;
  saveCodingSettings();
});
codingAutoReview.addEventListener("change", () => {
  codingSettings.autoReview = codingAutoReview.checked;
  saveCodingSettings();
});
codingLoadModel.addEventListener("click", () => {
  setActiveWorkspace("chat");
  if (!selectedModel) modelPicker.click();
  else if (!engine) loadModel();
});
codingClearButton.addEventListener("click", () => startNewChat("coding"));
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
crystalThemeSelect.value = selectedCrystalTheme;
crystalThemeSelect.addEventListener("change", () => {
  selectedCrystalTheme = Object.hasOwn(CRYSTAL_THEMES, crystalThemeSelect.value)
    ? crystalThemeSelect.value
    : "amethyst";
  try { localStorage.setItem(CRYSTAL_THEME_STORAGE_KEY, selectedCrystalTheme); } catch {}
  updateCrystalTheme();
});
updateCrystalTheme();
updateGenerationControls();
performanceMode.addEventListener("change", () => updatePerformanceSetting("mode", performanceMode.value));
updatePerformanceUI();

clearButton.addEventListener("click", () => startNewChat("chat"));

function setSettingsOpen(open) {
  appElement.dataset.settingsOpen = String(open);
  settingsDrawer.dataset.open = String(open);
  settingsToggle.setAttribute("aria-expanded", String(open));
  settingsToggle.setAttribute("aria-label", open ? "Close chats and settings" : "Open chats and settings");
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
  addDiagnostic("Jimmy startup", "Interface initialized; diagnostics enabled " +
    Math.round(performance.now() - appStartedAt) + " ms after page start");
}

settingsPanel.inert = true;
settingsPanel.setAttribute("aria-hidden", "true");
runtimeDiagnosticsToggle.checked = runtimeDiagnosticsEnabled;
runtimeDiagnosticsPanel.hidden = !runtimeDiagnosticsEnabled;
setActiveWorkspace("chat");
updateCodingSettingsUI();
updateReasoningControl();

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
    "You are about to copy local startup/load stages, model metadata, generation preset and cache settings, runtime mode, relative timing, output statistics, token counts, response limits, stop reasons, and error categories. Raw errors and logger text are excluded. No browser capability details, CPU thread counts, device identifiers, conversations, prompts, generated code, or model contents are included. Review the text before sharing it. Continue?"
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


setStatus("Ready · No model", "loading");
