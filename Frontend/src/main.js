import { Wllama } from "@wllama/wllama";
import { createRuntimeDiagnostics } from "./runtime-diagnostics.js";
import {
  addRequestTokenStats,
  appendRequestDiagnostics,
  createDiagnosticSamplingSnapshot,
  createTokenStats,
  getDiagnosticErrorCategory,
  getSafeFinishReason,
  isLengthFinishReason,
  mergeTokenStats
} from "./generation-diagnostics.js";
import { createSettingsDrawerController } from "./settings-drawer-controller.js";
import { loadModelWithFallback } from "./model-loader.js";
import { fitPromptMessages, getPromptSafeResponseLimit } from "./prompt-budget.js";
import { createConversationScrollController } from "./conversation-scroll.js";
import { createWorkspaceState } from "./workspace-state.js";
import { createSavedChatController } from "./saved-chat-controller.js";
import { createAttachmentController } from "./attachment-controller.js";
import { createWorkspaceSubmissionController } from "./workspace-submission-controller.js";
import { buildCodingReviewRequest } from "./coding-review.js";
import { buildCodingTestPlanRequest, parseCodingTestPlan } from "./coding-test-plan.js";
import { createModelSessionController } from "./model-session-controller.js";
import { createSamplingOptions } from "./sampling-options.js";
import { applyModelReasoningGuidance, getModelChatTemplateKwargs, getModelGenerationPreset, REASONING_TARGET_TOKENS } from "./model-generation-presets.js";
import { codingSystemPrompt, systemPrompt } from "./prompts.js";
import { getCodingWorkflowProfile } from "./coding-workflow.js";
import { createCodingToolExecutor } from "./coding-tools.js";
import { runCodingToolLoop } from "./coding-tool-loop.js";
import { buildPerformanceConfig, getModelMemoryWarning, getModelLoadBlockReason } from "./runtime-config.js";
import { inspectGgufMetadata } from "./gguf-metadata.js";
import { collectChatStream, preservePartialReply } from "./stream-reader.js";
import { createStreamBatcher } from "./stream-batcher.js";
import { runHtmlInSandbox } from "./code-sandbox.js";
import { prepareFileAttachment, buildAttachmentPrompt, createEditedFile, hasEditedFilePayload, LARGE_FILE_WARNING_BYTES } from "./file-attachments.js";
import { renderAssistantMarkdown } from "./markdown-renderer.js";
import { createChatId, loadChatStore, saveChatStore } from "./chat-storage.js";
import { applyCrystalTheme, CRYSTAL_THEMES, readCrystalTheme, saveCrystalTheme } from "./theme.js";
import {
  clampInteger,
  clampNumber,
  DEFAULT_GENERATION_SETTINGS,
  migrateGpuPreferenceToCpuDefault,
  readDiagnosticsPreference,
  readCodingSettings,
  readGenerationSettingsByModel,
  readPerformanceSettings,
  saveDiagnosticsPreference,
  saveCodingSettings,
  saveGenerationSettingsByModel,
  savePerformanceSettings as persistPerformanceSettings
} from "./settings-storage.js";
import "./styles.css";
import "./workspace.css";

// Resolve bundled WebAssembly builds without inline script, keeping the app compatible with its Content Security Policy.
window.JIMMY_WASM_DEFAULT = new URL("./wllama/wasm/wllama.wasm", document.baseURI).href;
window.JIMMY_WASM_COMPAT = new URL("./wllama-compat/wasm/wllama.wasm", document.baseURI).href;

// Register the offline app shell only on HTTPS. The standalone file:// package does not need a service worker.
if (window.isSecureContext && "serviceWorker" in navigator) {
  navigator.serviceWorker.register(new URL("./sw.js", document.baseURI).href)
    .catch(error => console.warn("Jimmy could not register its offline service worker:", error));
}

// Retain more recent turns for multi-step work; prompt fitting trims older turns when context is tight.
const MAX_HISTORY_MESSAGES = 8;
const MAX_AUTO_CONTINUATIONS = 2;
const MODEL_LOAD_TIMEOUT_MS = 10 * 60 * 1000;
// Wllama applies the GGUF chat template during completion; leave a safety
// cushion because this estimate tokenizes role/content text, not the template.
const PROMPT_TEMPLATE_RESERVE_TOKENS = 384;
const MINIMUM_RESPONSE_TOKENS = 128;
const appStartedAt = performance.now();
const form = document.querySelector("#chat-form");
const input = document.querySelector("#message-input");
const messagesElement = document.querySelector("#messages");
const conversationElement = document.querySelector("#chat-workspace .conversation");
const conversationScroll = createConversationScrollController(conversationElement);
const codingConversationElement = document.querySelector("#coding-conversation");
const codingScroll = createConversationScrollController(codingConversationElement);
const welcome = document.querySelector("#welcome");
const statusElement = document.querySelector("#status");
const responseAnnouncement = document.querySelector("#response-announcement");
const sendButton = document.querySelector("#send-button");
const stopButton = document.querySelector("#stop-button");
const clearButton = document.querySelector("#clear-chat");
const savedChatList = document.querySelector("#saved-chat-list");
const savedChatSearch = document.querySelector("#saved-chat-search");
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
const contextTargetSelect = document.querySelector("#context-target");
const batchTargetSelect = document.querySelector("#batch-target");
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
const modelNameElement = document.querySelector("#model-name");
const modelInfoSummary = document.querySelector("#model-info-summary");
const modelInfoArchitecture = document.querySelector("#model-info-architecture");
const modelInfoPreset = document.querySelector("#model-info-preset");
const modelInfoEffectiveContext = document.querySelector("#model-info-effective-context");
const modelInfoContext = document.querySelector("#model-info-context");
const modelInfoRuntime = document.querySelector("#model-info-runtime");
const modelInfoSize = document.querySelector("#model-info-size");
const splitViewToggle = document.querySelector("#split-view-toggle");
const sidebarSplitView = document.querySelector("#sidebar-split-view");
const sidebarSettingsToggle = document.querySelector("#sidebar-settings-toggle");
const sidebarSettingsContent = document.querySelector("#sidebar-settings-content");
const chatExportButton = document.querySelector("#export-chat");
const codingExportButton = document.querySelector("#export-coding");
const chatSystemPromptInput = document.querySelector("#chat-system-prompt");
const codingSystemPromptInput = document.querySelector("#coding-system-prompt");
const saveSystemPromptsButton = document.querySelector("#save-system-prompts");
const systemPromptStatus = document.querySelector("#system-prompt-status");
const developerModeToggle = document.querySelector("#developer-mode-toggle");
const developerModePanel = document.querySelector("#developer-mode-panel");
const developerModelName = document.querySelector("#developer-model-name");
const developerModelArchitecture = document.querySelector("#developer-model-architecture");
const developerModelContext = document.querySelector("#developer-model-context");
const developerRuntimeBackend = document.querySelector("#developer-runtime-backend");
const developerEffectiveContext = document.querySelector("#developer-effective-context");
const developerPerformanceProfile = document.querySelector("#developer-performance-profile");
const developerBatch = document.querySelector("#developer-batch");
const developerThreads = document.querySelector("#developer-threads");
const developerMemoryClass = document.querySelector("#developer-memory-class");
const developerSampling = document.querySelector("#developer-sampling");
const developerReasoningMode = document.querySelector("#developer-reasoning-mode");

const settingsDrawerElement = document.querySelector("#settings-drawer");
if (window.matchMedia?.("(min-width: 761px)").matches) settingsDrawerElement.dataset.open = "true";
const { setOpen: setSettingsOpen } = createSettingsDrawerController({
  appElement: document.querySelector(".app"),
  headerElement: document.querySelector(".header"),
  settingsDrawer: settingsDrawerElement,
  settingsToggle: document.querySelector("#settings-toggle"),
  settingsPanel: document.querySelector("#performance-panel")
});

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
const codingProgress = document.querySelector("#coding-progress");
const codingWorkflowSelect = document.querySelector("#coding-workflow-profile");
const chatTabButton = document.querySelector("#chat-tab");
const codingTabButton = document.querySelector("#coding-tab");
const downloadsTabButton = document.querySelector("#downloads-tab");
const chatWorkspacePanel = document.querySelector("#chat-workspace");
const codingWorkspacePanel = document.querySelector("#coding-workspace");
const downloadsWorkspacePanel = document.querySelector("#downloads-workspace");
const chatAttachButton = document.querySelector("#chat-attach-button");
const chatFilePicker = document.querySelector("#chat-file-picker");
const chatAttachmentList = document.querySelector("#chat-attachments");
const codingAttachButton = document.querySelector("#coding-attach-button");
const chatThinkingToggle = document.querySelector("#chat-thinking-toggle");
const codingThinkingToggle = document.querySelector("#coding-thinking-toggle");
const codingFilePicker = document.querySelector("#coding-file-picker");
const codingAttachmentList = document.querySelector("#coding-attachments");
const renderRuntimeDiagnostics = createRuntimeDiagnostics(runtimeDiagnosticsSummary, runtimeDiagnosticsLog);
let loadStartedAt = 0;
let elapsedInterval = null;
let engine = null;
function readSystemPromptOverride(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? { role: "system", content: stored.slice(0, 16000) } : fallback;
  } catch {
    return fallback;
  }
}
let activeChatSystemPrompt = readSystemPromptOverride("jimmyChatSystemPrompt", systemPrompt);
let activeCodingSystemPrompt = readSystemPromptOverride("jimmyCodingSystemPrompt", codingSystemPrompt);
const workspaceState = createWorkspaceState(activeChatSystemPrompt, activeCodingSystemPrompt);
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
let developerModeEnabled = false;
try { developerModeEnabled = localStorage.getItem("jimmyDeveloperModeEnabled") === "true"; } catch {}

let performanceSettings = readPerformanceSettings();
migrateGpuPreferenceToCpuDefault(performanceSettings);
let selectedCrystalTheme = readCrystalTheme();
let generationSettings = { ...DEFAULT_GENERATION_SETTINGS };
let generationSettingsByModel = readGenerationSettingsByModel();
let thinkingEnabled = true;
try {
  const savedThinking = localStorage.getItem("jimmyThinkingEnabled");
  if (savedThinking !== null) thinkingEnabled = savedThinking === "true";
} catch {}
let codingSettings = readCodingSettings();
function getSelectedModelPreset() {
  return getModelGenerationPreset(selectedModelMetadata?.identity) ||
    getModelGenerationPreset(selectedModel?.name);
}
function getSelectedModelChatTemplateKwargs(reasoningMode = generationSettings.reasoningMode) {
  return getModelChatTemplateKwargs(getSelectedModelPreset(), reasoningMode);
}
function syncThinkingToggles() {
  for (const toggle of [chatThinkingToggle, codingThinkingToggle]) {
    toggle.setAttribute("aria-pressed", String(thinkingEnabled));
    toggle.setAttribute("aria-label", "Thinking mode " + (thinkingEnabled ? "on" : "off"));
    toggle.title = thinkingEnabled
      ? "Thinking on · shared 1,024-token soft target"
      : "Thinking off · use direct model responses";
  }
}
function setThinkingEnabled(enabled) {
  thinkingEnabled = Boolean(enabled);
  try { localStorage.setItem("jimmyThinkingEnabled", String(thinkingEnabled)); } catch {}
  syncThinkingToggles();
}
syncThinkingToggles();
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
  responseNote.hidden = true;
  responseNote.textContent = "";
}
function savePerformanceSettings() {
  persistPerformanceSettings(performanceSettings);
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
    recommendedBatch: preset?.recommendedBatch || null,
    contextTarget: performanceSettings.contextTarget,
    batchTarget: performanceSettings.batchTarget
  });
}
function updatePerformanceUI() {
  const selected = getPerformanceConfig();
  const names = {
    conservative: "Conservative",
    balanced: "Balanced",
    performance: "Performance"
  };
  performanceSummary.textContent = `${names[selected.profile]} mode`;
  const runtimeSettingsBusy = isLoadingModel || isGenerating || runtimeCleanupFailed;
  gpuAcceleration.checked = performanceSettings.useGPU;
  memoryOverrideEnabled.checked = performanceSettings.memoryOverrideEnabled;
  memoryOverrideEnabled.disabled = runtimeSettingsBusy;
  memoryOverrideGB.value = String(performanceSettings.memoryOverrideGB);
  memoryOverrideGB.disabled = runtimeSettingsBusy || !performanceSettings.memoryOverrideEnabled;
  gpuAcceleration.disabled = runtimeSettingsBusy;
  updateReasoningControl();
  updateGenerationControlAvailability();
  updateModelProfileUI();
  updateModelInfoUI();
  performanceMode.disabled = runtimeSettingsBusy;
  contextTargetSelect.value = String(performanceSettings.contextTarget);
  contextTargetSelect.disabled = runtimeSettingsBusy;
  if (batchTargetSelect) {
    batchTargetSelect.value = String(performanceSettings.batchTarget);
    batchTargetSelect.disabled = runtimeSettingsBusy;
  }
  changeModelButton.disabled = runtimeSettingsBusy;

  performanceNote.textContent = "Limits adjust automatically based on available memory.";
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
function updateModelInfoUI() {
  const modelName = selectedModel?.name || "No model loaded";
  const fileSize = Number(selectedModel?.size);
  const nativeContext = selectedModelMetadata?.contextLength;
  const backend = activeRuntimeBackend || "Not loaded";
  modelNameElement.textContent = modelName;
  modelInfoSummary.textContent = engine ? "Loaded locally" : selectedModel ? "Selected · not loaded" : "Local model";
  if (!isLoadingModel) loadButton.textContent = engine
    ? "Change model · " + modelName
    : selectedModel ? "Load " + modelName : "Choose a model to load";
  modelInfoArchitecture.textContent = selectedModelMetadata?.architecture || "Not identified";
  modelInfoPreset.textContent = getSelectedModelPreset()?.label || "Default";
  modelInfoContext.textContent = Number.isFinite(Number(nativeContext)) && Number(nativeContext) > 0
    ? Number(nativeContext).toLocaleString() + " tokens"
    : "Not reported";
  modelInfoRuntime.textContent = backend;
  modelInfoSize.textContent = Number.isFinite(fileSize) && fileSize > 0
    ? (fileSize / (1024 ** 3)).toFixed(2) + " GB"
    : "Not available";
  developerModelName.textContent = modelName;
  developerModelArchitecture.textContent = selectedModelMetadata?.architecture || "Unknown";
  developerModelContext.textContent = Number.isFinite(Number(nativeContext)) && Number(nativeContext) > 0
    ? Number(nativeContext).toLocaleString() + " tokens"
    : "Unknown";
  developerRuntimeBackend.textContent = backend;
  const runtime = activePerformanceConfig || getPerformanceConfig().config;
  const effectiveContext = runtime.n_ctx;
  modelInfoEffectiveContext.textContent = effectiveContext.toLocaleString() + " tokens";
  developerEffectiveContext.textContent = effectiveContext.toLocaleString() + " tokens";
  developerPerformanceProfile.textContent = performanceSettings.mode;
  developerBatch.textContent = runtime.n_batch + " / " + runtime.n_ubatch;
  developerThreads.textContent = String(runtime.n_threads);
  developerMemoryClass.textContent = getPerformanceConfig().memoryLimits.memoryClass;
  developerSampling.textContent = [
    "T " + Number(generationSettings.temperature).toFixed(2),
    "K " + generationSettings.topK,
    "P " + Number(generationSettings.topP).toFixed(2),
    "Repeat " + Number(generationSettings.repeatPenalty).toFixed(2)
  ].join(" · ");
  developerReasoningMode.textContent = generationSettings.reasoningMode || "Model default";
}
function updateModelProfileUI() {
  const preset = getSelectedModelPreset();
  modelProfileSummary.textContent = preset?.label || "Default model settings.";
}
function updateGenerationControlAvailability() {
  const busy = isGenerating || isLoadingModel;
  for (const control of [generationTemperature, generationTopK, generationTopP, generationRepeat, generationReasoning]) {
    control.disabled = busy || (control === generationReasoning && !getSelectedModelPreset()?.reasoningConfig);
  }
}
function updateGenerationControls() {
  generationTemperature.value = String(generationSettings.temperature);
  generationTopK.value = String(generationSettings.topK);
  generationTopP.value = String(generationSettings.topP);
  generationRepeat.value = String(generationSettings.repeatPenalty);
  document.querySelector("#temperature-value").textContent = generationSettings.temperature.toFixed(1);
  generationSummary.textContent = "";
  updateGenerationControlAvailability();
  updateModelProfileUI();
  updateModelInfoUI();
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
  saveGenerationSettingsByModel(generationSettingsByModel);
}
function applyModelGenerationPreset(modelFile) {
  const preset = getModelGenerationPreset(selectedModelMetadata?.identity) ||
    getModelGenerationPreset(modelFile?.name);
  const key = preset?.id || "unrecognized";
  // A model's published preset is the reproducible baseline on every device.
  // Local slider overrides must not silently replace that baseline on reload.
  const defaults = preset?.settings || DEFAULT_GENERATION_SETTINGS;
  generationSettings = {
    temperature: defaults.temperature,
    topK: defaults.topK,
    topP: defaults.topP,
    repeatPenalty: defaults.repeatPenalty,
    ...(preset?.reasoningConfig ? {
      reasoningMode: preset.reasoningConfig.default
    } : {})
  };
  if (preset) {
    generationSettingsByModel[key] = {
      ...defaults,
      ...(preset.reasoningConfig ? { reasoningMode: preset.reasoningConfig.default } : {})
    };
    saveGenerationSettingsByModel(generationSettingsByModel);
  }
  updateGenerationControls();
  updateReasoningControl();
  if (!preset) {
    generationPresetNote.textContent = "Reply length adjusts automatically.";
    addDiagnostic("Generation preset", "Default settings applied");
    return false;
  }
  generationPresetNote.textContent = "Reply length adjusts automatically.";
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
function setCodingProgress(message = "") {
  codingProgress.textContent = message;
  codingProgress.hidden = !message;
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
  const stageTitle = document.querySelector("#load-stage-title");
  const normalizedLabel = String(label || "").toLowerCase();
  const stageCopy = [
    [/failed|error/, "Model loading failed", "Review the message above. You can retry after addressing the issue."],
    [/loaded|ready/, "Model ready", "Jimmy is initialized and ready for local inference."],
    [/compatibility|preflight|diagnostic/, "Checking compatibility", "Checking browser support, memory requirements, and runtime prerequisites."],
    [/wllama instance|runtime/, "Starting local runtime", "Preparing the WebAssembly engine and connecting the model files."],
    [/configur/, "Configuring runtime", "Applying the selected model's runtime and performance settings."],
    [/gpu|cpu fallback/, "Preparing compute backend", "Initializing the requested backend. Jimmy may fall back to CPU if GPU initialization fails."],
    [/starting/, "Preparing your model", "Starting compatibility checks and initializing the local runtime."]
  ];
  const copy = stageCopy.find(([pattern]) => pattern.test(normalizedLabel));
  if (stageTitle) stageTitle.textContent = copy?.[1] || "Loading model";
  if (Number.isFinite(percent)) {
    const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
    progressBar.value = safePercent;
    progressBar.removeAttribute("aria-valuetext");
    progressText.textContent = `${safePercent}% · ${label}`;
  } else {
    progressBar.removeAttribute("value");
    progressBar.setAttribute("aria-valuetext", label);
    progressText.textContent = copy?.[2] || label;
  }
}

function stopLoadTimer() {
  if (elapsedInterval) clearInterval(elapsedInterval);
  elapsedInterval = null;
}

const diagnosticEntries = [];
let lastDiagnosticSignature = null;
let lastDiagnosticRepeatCount = 1;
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
  const signature = label + "\u0000" + detail;
  const line = "[" + stamp + "] " + label + (detail ? ": " + detail : "");
  if (signature === lastDiagnosticSignature && diagnosticEntries.length) {
    lastDiagnosticRepeatCount += 1;
    diagnosticEntries[diagnosticEntries.length - 1] = line + " (repeated " + lastDiagnosticRepeatCount + " times)";
  } else {
    lastDiagnosticSignature = signature;
    lastDiagnosticRepeatCount = 1;
    diagnosticEntries.push(line);
    if (diagnosticEntries.length > 100) diagnosticEntries.shift();
  }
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

      const defaultWasm = await inspectWasm("Default WebAssembly", window.JIMMY_WASM_DEFAULT);
      if (defaultWasm.valid) {
        addDiagnostic("WebAssembly preflight", "Default build passed; compatibility build was not downloaded");
      } else {
        addDiagnostic("Default WebAssembly", "Validation failed; checking compatibility build");
        const compatWasm = await inspectWasm("Compatibility WebAssembly", window.JIMMY_WASM_COMPAT);
        if (!compatWasm.valid) {
          throw new Error("Neither embedded WebAssembly build passed browser validation. This Chrome version may lack the required WebAssembly features, or the package may be damaged.");
        }
        addDiagnostic("WebAssembly preflight", "Compatibility build passed; validation will be reused for this page session");
      }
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

function addMessage(text, role, targetMessages = messagesElement, targetScroll = conversationScroll, shouldScroll = true) {
  const message = document.createElement("div");
  message.className = `message message--${role}`;
  message.textContent = text;
  targetMessages.append(message);
  if (shouldScroll) targetScroll.scrollToBottom("auto");
  return message;
}

function getLoadErrorMessage(error) {
  const message = error?.message || String(error || "The model could not be loaded.");
  if (error?.name === "RangeError" || /out of memory|memory access out of bounds|allocation failed|failed to allocate|cannot allocate/i.test(message)) {
    return "The browser appears to have run out of memory while loading or running this model. Choose a smaller GGUF model, close other tabs and applications, switch to Conservative mode, and reload Jimmy before trying again.";
  }
  return message;
}

const { loadModel, switchLoadedModel } = createModelSessionController({
  Wllama,
  loadModelWithFallback,
  MODEL_LOAD_TIMEOUT_MS,
  getEngine: () => engine,
  setEngine: value => { engine = value; },
  getIsLoadingModel: () => isLoadingModel,
  setIsLoadingModel: value => { isLoadingModel = value; },
  getIsGenerating: () => isGenerating,
  isRuntimeCleanupFailed: () => runtimeCleanupFailed,
  setRuntimeCleanupFailed: value => { runtimeCleanupFailed = value; },
  getSelectedModel: () => selectedModel,
  getSelectedModelMetadata: () => selectedModelMetadata,
  getGenerationSettings: () => generationSettings,
  getPerformanceSettings: () => performanceSettings,
  getActivePerformanceConfig: () => activePerformanceConfig,
  setActivePerformanceConfig: value => { activePerformanceConfig = value; },
  getActiveRuntimeBackend: () => activeRuntimeBackend,
  setActiveRuntimeBackend: value => { activeRuntimeBackend = value; },
  isWebGPUAdapterAvailable: () => webGPUAdapterAvailable,
  getLoadAttemptId: () => loadAttemptId,
  nextLoadAttemptId: () => ++loadAttemptId,
  getLoadStartedAt: () => loadStartedAt,
  setLoadStartedAt: value => { loadStartedAt = value; },
  getCurrentLoadStage: () => currentLoadStage,
  setCurrentLoadStage: value => { currentLoadStage = value; },
  getElapsedInterval: () => elapsedInterval,
  setElapsedInterval: value => { elapsedInterval = value; },
  getPerformanceConfig,
  getModelLoadBlockReason,
  getModelMemoryWarning,
  getModelGenerationPreset,
  getLoadErrorMessage,
  modelPicker,
  modelNote,
  loadProgress,
  loadWarning,
  loadElapsed,
  loadButton,
  changeModelButton,
  input,
  sendButton,
  codingInput,
  codingSendButton,
  clearButton,
  codingClearButton,
  setStatus,
  setLoadStage,
  applyModelGenerationPreset,
  addDiagnostic,
  updateProgress,
  runPreflightChecks,
  stopLoadTimer,
  getWorkspaceTranscript,
  welcome,
  codingWelcome,
  updatePerformanceUI,
  withTimeout,
  addMessage
});

modelPicker.addEventListener("change", async () => {
  const file = modelPicker.files?.[0];
  if (isLoadingModel) {
    modelPicker.value = "";
    modelNote.textContent = "A model is already loading. Wait for it to finish before selecting another.";
    return;
  }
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

  const loadBlockReason = getModelLoadBlockReason(file, getPerformanceConfig());
  if (loadBlockReason && engine) {
    modelNote.textContent = loadBlockReason + " Your currently loaded model remains active.";
    modelPicker.value = "";
    return;
  }

  selectedModel = file;
  selectedModelMetadata = null;
  applyModelGenerationPreset(file);
  updatePerformanceUI();
  if (engine) {
    await switchLoadedModel(file);
    return;
  }

  const selectionMemoryWarning = getModelMemoryWarning(file.size, getPerformanceConfig().hardware.memory);
  modelNote.textContent = `${file.name} selected.${selectionMemoryWarning ? " " + selectionMemoryWarning : ""}${loadBlockReason ? " " + loadBlockReason : ""}`;
  loadButton.textContent = "Load " + file.name;
  loadButton.disabled = isLoadingModel || runtimeCleanupFailed;
  changeModelButton.hidden = false;
  changeModelButton.disabled = isLoadingModel || runtimeCleanupFailed;

  // Selecting a GGUF is the load action: initialize the model now so the
  // first chat message does not have to wait for model startup.
  await loadModel();
});


function getWorkspaceUI(mode) {
  if (mode === "coding") return {
    form: codingForm, input: codingInput, messages: codingMessagesElement,
    sendButton: codingSendButton, stopButton: codingStopButton,
    clearButton: codingClearButton, scroll: codingScroll, systemPrompt: activeCodingSystemPrompt,
    attachButton: codingAttachButton, thinkingToggle: codingThinkingToggle, filePicker: codingFilePicker, attachmentList: codingAttachmentList
  };
  return {
    form, input, messages: messagesElement,
    sendButton, stopButton, clearButton, scroll: conversationScroll, systemPrompt: activeChatSystemPrompt,
    attachButton: chatAttachButton, thinkingToggle: chatThinkingToggle, filePicker: chatFilePicker, attachmentList: chatAttachmentList
  };
}
const { renderPendingAttachments, addFilesToWorkspace, addEditedFileActions } = createAttachmentController({
  getWorkspaceUI,
  pendingAttachments,
  isGenerating: () => isGenerating,
  getEngine: () => engine,
  setStatus,
  prepareFileAttachment,
  createEditedFile,
  largeFileWarningBytes: LARGE_FILE_WARNING_BYTES,
  getContextSize: () => activePerformanceConfig?.n_ctx || getPerformanceConfig().config.n_ctx
});

function getWorkspaceConversation(mode) {
  return workspaceState.getConversation(mode);
}
function setWorkspaceConversation(mode, next) {
  workspaceState.setConversation(mode, next);
}
function setActiveWorkspace(mode) {
  const split = mode === "split";
  document.querySelector(".app-screen").dataset.splitView = String(split);
  splitViewToggle.setAttribute("aria-pressed", String(split));
  sidebarSplitView.setAttribute("aria-pressed", String(split));
  splitViewToggle.textContent = split ? "Exit split" : "Split view";
  sidebarSplitView.textContent = split ? "Exit split view" : "Open split view";
  const activeTabs = { chat: chatTabButton, coding: codingTabButton, downloads: downloadsTabButton };
  chatWorkspacePanel.hidden = mode !== "chat" && !split;
  codingWorkspacePanel.hidden = mode !== "coding" && !split;
  downloadsWorkspacePanel.hidden = mode !== "downloads";
  for (const [name, tab] of Object.entries(activeTabs)) {
    const selected = split ? name === "chat" || name === "coding" : name === mode;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
}
chatTabButton.addEventListener("click", () => setActiveWorkspace("chat"));
codingTabButton.addEventListener("click", () => setActiveWorkspace("coding"));
downloadsTabButton.addEventListener("click", () => setActiveWorkspace("downloads"));
splitViewToggle.addEventListener("click", () => setActiveWorkspace(
  document.querySelector(".app-screen").dataset.splitView === "true" ? "chat" : "split"
));
sidebarSplitView.addEventListener("click", () => setActiveWorkspace(
  document.querySelector(".app-screen").dataset.splitView === "true" ? "chat" : "split"
));
sidebarSettingsToggle.addEventListener("click", () => {
  const expanded = sidebarSettingsToggle.getAttribute("aria-expanded") === "true";
  sidebarSettingsToggle.setAttribute("aria-expanded", String(!expanded));
  sidebarSettingsContent.hidden = expanded;
  if (!expanded) sidebarSettingsContent.querySelector("summary, input, select, textarea, button")?.focus();
});
function getWorkspaceTranscript(mode) {
  return workspaceState.getTranscript(mode);
}
function setWorkspaceTranscript(mode, messages) {
  workspaceState.setTranscript(mode, messages);
}
function updateWorkspaceModelContext(mode) {
  const ui = getWorkspaceUI(mode);
  const recent = getWorkspaceTranscript(mode).slice(-MAX_HISTORY_MESSAGES);
  if (recent[0]?.role === "assistant") recent.shift();
  setWorkspaceConversation(mode, [ui.systemPrompt, ...recent]);
}
const savedChatController = createSavedChatController({
  store: savedChatStore,
  savedChatList,
  savedChatSearch,
  chatSaveStatus,
  saveChatStore,
  createChatId,
  getWorkspaceUI,
  getWorkspaceWelcome: mode => mode === "coding" ? codingWelcome : welcome,
  getWorkspaceTranscript,
  setWorkspaceTranscript,
  setWorkspaceConversation,
  updateWorkspaceModelContext,
  pendingAttachments,
  renderPendingAttachments,
  renderAssistantMarkdown,
  addMessage,
  getIsGenerating: () => isGenerating,
  getEngine: () => engine,
  setActiveWorkspace,
  setSettingsOpen,
  confirmDeleteChat: message => window.confirm(message)
});
const {
  persistSavedChatStore,
  renderSavedChatList,
  saveWorkspaceTranscript,
  renderWorkspaceTranscript,
  startNewChat,
  openSavedChat,
  deleteSavedChat,
  restoreSavedChatWorkspaces
} = savedChatController;
restoreSavedChatWorkspaces();
renderSavedChatList();
savedChatSearch.addEventListener("input", renderSavedChatList);

function exportWorkspaceTranscript(mode) {
  const transcript = getWorkspaceTranscript(mode);
  if (!transcript.length) {
    setStatus("Nothing to export yet", "loading");
    return;
  }
  const title = mode === "coding" ? "Jimmy Coding conversation" : "Jimmy conversation";
  const markdown = ["# " + title, "", ...transcript.map(message =>
    "## " + (message.role === "user" ? "You" : "Jimmy") + "\n\n" + message.content
  )].join("\n\n");
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "jimmy-" + mode + "-" + new Date().toISOString().slice(0, 10) + ".md";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
chatExportButton.addEventListener("click", () => exportWorkspaceTranscript("chat"));
codingExportButton.addEventListener("click", () => exportWorkspaceTranscript("coding"));

const workspaceTabs = [chatTabButton, codingTabButton, downloadsTabButton];
for (const tab of workspaceTabs) {
  tab.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const currentIndex = workspaceTabs.indexOf(tab);
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const next = workspaceTabs[(currentIndex + direction + workspaceTabs.length) % workspaceTabs.length];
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
async function requestGeneration(messages, mode, signal, onChunk, onStreamReady, settingsSnapshot, requestMeta = {}) {
  const contextSize = activePerformanceConfig && activePerformanceConfig.n_ctx
    ? activePerformanceConfig.n_ctx
    : getPerformanceConfig().config.n_ctx;
  const diagnosticsEnabled = runtimeDiagnosticsEnabled;
  const requestStartedAt = diagnosticsEnabled ? performance.now() : null;
  let promptFitMs = null;
  let streamSetupMs = null;
  let streamReadyAt = null;
  let streamResult = null;
  let fittedPrompt = null;
  let outputTokensEstimated = null;
  let tokenCountMs = null;
  let toolDefinitionTokens = 0;
  let samplingSnapshot = null;
  let modelPresetId = null;
  try {
    const generationOptions = settingsSnapshot?.generation || generationSettings;
    const thinkingForRequest = settingsSnapshot?.thinkingEnabled !== false;
    const requestMessages = applyModelReasoningGuidance(messages, getSelectedModelPreset(), thinkingForRequest ? "thinking" : "direct", thinkingForRequest);
    const promptFitStartedAt = diagnosticsEnabled ? performance.now() : null;
    if (Array.isArray(requestMeta.tools) && requestMeta.tools.length) {
      const toolTokens = await engine.tokenize(JSON.stringify(requestMeta.tools), { addSpecial: false });
      toolDefinitionTokens = Array.isArray(toolTokens) ? toolTokens.length : 0;
    }
    fittedPrompt = await fitPromptMessages(requestMessages, {
      tokenize: (content, options) => engine.tokenize(content, options),
      contextSize: contextSize,
      responseTokens: getEffectiveResponseLimit(),
      reserveTokens: PROMPT_TEMPLATE_RESERVE_TOKENS + toolDefinitionTokens,
      minimumResponseTokens: MINIMUM_RESPONSE_TOKENS,
      preserveMessageIndices: requestMeta.preserveMessageIndices || []
    });
    if (diagnosticsEnabled) promptFitMs = performance.now() - promptFitStartedAt;

    const samplingSettings = generationOptions;
    const templateKwargs = getSelectedModelChatTemplateKwargs(thinkingForRequest ? "thinking" : "direct");
    if (diagnosticsEnabled) {
      samplingSnapshot = createDiagnosticSamplingSnapshot(samplingSettings, templateKwargs);
      samplingSnapshot.reasoningTargetTokens = thinkingForRequest ? REASONING_TARGET_TOKENS : null;
      modelPresetId = getSelectedModelPreset()?.id || "unrecognized";
    }

    const streamSetupStartedAt = diagnosticsEnabled ? performance.now() : null;
    const stream = await engine.createChatCompletion({
      messages: fittedPrompt.messages,
      max_tokens: fittedPrompt.responseTokens,
      ...createSamplingOptions(samplingSettings),
      ...(templateKwargs ? { chat_template_kwargs: templateKwargs } : {}),
      ...(Array.isArray(requestMeta.tools) && requestMeta.tools.length ? { tools: requestMeta.tools } : {}),
      ...(requestMeta.toolChoice ? { tool_choice: requestMeta.toolChoice } : {}),
      abortSignal: signal,
      timings_per_token: diagnosticsEnabled || mode === "coding",
      stream: true
    });
    streamReadyAt = diagnosticsEnabled ? performance.now() : null;
    if (diagnosticsEnabled) streamSetupMs = streamReadyAt - streamSetupStartedAt;
    if (onStreamReady) onStreamReady();

    streamResult = await collectChatStream(stream, {
      signal,
      onChunk,
      onReasoning: requestMeta.onReasoning,
      collectMetrics: diagnosticsEnabled
    });
    const shouldCountForContinuation = mode === "coding" && !streamResult.finishReason;
    if (diagnosticsEnabled || shouldCountForContinuation) {
      const tokenCountStartedAt = diagnosticsEnabled ? performance.now() : null;
      outputTokensEstimated = await countTextTokens(streamResult.reply);
      if (diagnosticsEnabled) tokenCountMs = performance.now() - tokenCountStartedAt;
    }
    const generatedTokens = Number.isFinite(streamResult.usage?.completionTokens)
      ? streamResult.usage.completionTokens
      : Number.isFinite(streamResult.timings?.predicted_n)
        ? streamResult.timings.predicted_n
        : shouldCountForContinuation ? outputTokensEstimated : null;

    let diagnostics = null;
    if (diagnosticsEnabled) {
      const metrics = streamResult.metrics;
      const streamBaseMs = streamReadyAt - requestStartedAt;
      diagnostics = {
        stage: requestMeta.stage || "generation",
        stageMode: requestMeta.stageMode || null,
        contextSize,
        promptTokensEstimate: fittedPrompt.promptTokens,
        promptTokensReported: streamResult.usage?.promptTokens ?? null,
        promptMessagesTrimmed: fittedPrompt.trimmedMessages,
        promptBudget: fittedPrompt.promptBudget,
        toolDefinitionTokens,
        requestedResponseTokens: fittedPrompt.requestedResponseTokens,
        responseAllowance: fittedPrompt.responseTokens,
        completionTokensReported: streamResult.usage?.completionTokens ?? null,
        outputTokensEstimated,
        totalTokensReported: streamResult.usage?.totalTokens ?? null,
        reasoningTokens: streamResult.usage?.reasoningTokens ?? null,
        runtimeTimings: streamResult.timings ?? null,
        generatedTokensFromTimings: Number.isFinite(streamResult.timings?.predicted_n) ? streamResult.timings.predicted_n : null,
        finishReason: getSafeFinishReason(streamResult.finishReason),
        stopped: Boolean(streamResult.stopped),
        errorCategory: null,
        timing: {
          promptFitMs,
          streamSetupMs,
          timeToFirstStreamChunkMs: metrics?.timeToFirstChunkMs ?? null,
          timeToFirstVisibleTextMs: metrics?.timeToFirstContentMs == null
            ? null
            : streamBaseMs + metrics.timeToFirstContentMs,
          timeToFirstReasoningFieldMs: metrics?.timeToFirstReasoningMs == null
            ? null
            : streamBaseMs + metrics.timeToFirstReasoningMs,
          streamDurationMs: metrics?.streamDurationMs ?? null,
          visibleContentSpanMs: metrics?.visibleContentSpanMs ?? null,
          tokenCountMs,
          totalRequestMs: performance.now() - requestStartedAt
        },
        stream: metrics,
        sampling: samplingSnapshot,
        modelPresetId
      };
    }
    return { fittedPrompt, streamResult, generatedTokens, outputTokensEstimated, contextSize, diagnostics };
  } catch (error) {
    if (diagnosticsEnabled) {
      const metrics = streamResult?.metrics || error?.streamMetrics || null;
      const usage = streamResult?.usage || error?.streamUsage || {};
      const streamBaseMs = streamReadyAt === null ? null : streamReadyAt - requestStartedAt;
      const requestDiagnostics = {
        stage: requestMeta.stage || "generation",
        stageMode: requestMeta.stageMode || null,
        contextSize,
        promptTokensEstimate: fittedPrompt?.promptTokens ?? null,
        promptTokensReported: usage.promptTokens ?? null,
        promptMessagesTrimmed: fittedPrompt?.trimmedMessages ?? null,
        promptBudget: fittedPrompt?.promptBudget ?? null,
        toolDefinitionTokens,
        requestedResponseTokens: fittedPrompt?.requestedResponseTokens ?? null,
        responseAllowance: fittedPrompt?.responseTokens ?? null,
        completionTokensReported: usage.completionTokens ?? null,
        outputTokensEstimated,
        totalTokensReported: usage.totalTokens ?? null,
        reasoningTokens: usage.reasoningTokens ?? null,
        runtimeTimings: streamResult?.timings ?? error?.streamTimings ?? null,
        generatedTokensFromTimings: Number.isFinite((streamResult?.timings ?? error?.streamTimings)?.predicted_n)
          ? (streamResult?.timings ?? error?.streamTimings).predicted_n : null,
        finishReason: getSafeFinishReason(streamResult?.finishReason),
        stopped: Boolean(signal?.aborted),
        errorCategory: getDiagnosticErrorCategory(error),
        timing: {
          promptFitMs,
          streamSetupMs,
          timeToFirstStreamChunkMs: metrics?.timeToFirstChunkMs ?? null,
          timeToFirstVisibleTextMs: metrics?.timeToFirstContentMs == null || streamBaseMs === null
            ? null
            : streamBaseMs + metrics.timeToFirstContentMs,
          timeToFirstReasoningFieldMs: metrics?.timeToFirstReasoningMs == null || streamBaseMs === null
            ? null
            : streamBaseMs + metrics.timeToFirstReasoningMs,
          streamDurationMs: metrics?.streamDurationMs ?? null,
          visibleContentSpanMs: metrics?.visibleContentSpanMs ?? null,
          tokenCountMs,
          totalRequestMs: performance.now() - requestStartedAt
        },
        stream: metrics,
        sampling: samplingSnapshot,
        modelPresetId
      };
      try { error.requestDiagnostics = requestDiagnostics; } catch {}
    }
    throw error;
  }
}
async function generateWithContinuations(options) {
  const mode = options.mode;
  const signal = options.signal;
  const settingsSnapshot = options.settingsSnapshot || {
    generation: { ...generationSettings },
    coding: { ...codingSettings }
  };
  const maxContinuations = Number.isFinite(options.maxContinuations)
    ? Math.max(0, options.maxContinuations)
    : MAX_AUTO_CONTINUATIONS;
  const lastMessage = options.messages?.at(-1);
  const continuationBaseMessages = Array.isArray(options.messages)
    ? lastMessage?.role === "user" ? options.messages.slice(0, -1) : options.messages.slice()
    : [];
  const latestUserMessage = Array.isArray(options.messages)
    ? [...options.messages].reverse().find(message => message?.role === "user")
    : null;
  const continuationTaskPrompt = latestUserMessage?.content || options.originalRequest || "";
  const contextSize = activePerformanceConfig && activePerformanceConfig.n_ctx
    ? activePerformanceConfig.n_ctx
    : getPerformanceConfig().config.n_ctx;
  const stats = createTokenStats(contextSize);
  const stage = options.stage || "generation";
  const stageMode = options.stageMode || null;
  let reply = "";
  let toolCalls = [];
  let finishReason = null;
  let currentMessages = options.messages;
  let consecutiveEmptyContinuations = 0;
  for (let attempt = 0; attempt <= maxContinuations; attempt++) {
    let request;
    try {
      request = await requestGeneration(
        currentMessages,
        mode,
        signal,
        options.onChunk,
        options.onStreamReady,
        settingsSnapshot,
        {
          stage,
          stageMode,
          attemptIndex: attempt,
          onReasoning: options.onReasoning,
          tools: options.tools,
          toolChoice: options.tool_choice,
          preserveMessageIndices: options.preserveMessageIndices || []
        }
      );
    } catch (error) {
      error = preservePartialReply(error, reply);
      if (typeof error?.partialReply === "string") reply = error.partialReply;
      stats.attempts += 1;
      if (error?.requestDiagnostics) {
        const failedRequest = error.requestDiagnostics;
        if (Number.isFinite(failedRequest.promptTokensEstimate)) stats.promptTokens += failedRequest.promptTokensEstimate;
        if (Number.isFinite(failedRequest.responseAllowance)) stats.outputAllowance += failedRequest.responseAllowance;
        if (Number.isFinite(failedRequest.promptTokensReported)) {
          stats.promptTokensReported += failedRequest.promptTokensReported;
          stats.promptTokensReportedKnown = true;
        }
        if (Number.isFinite(failedRequest.completionTokensReported)) {
          stats.completionTokensReported += failedRequest.completionTokensReported;
          stats.completionTokensReportedKnown = true;
          stats.generatedTokens += failedRequest.completionTokensReported;
        } else if (Number.isFinite(failedRequest.generatedTokensFromTimings)) {
          stats.generatedTokens += failedRequest.generatedTokensFromTimings;
        } else if (Number.isFinite(failedRequest.outputTokensEstimated)) {
          stats.outputTokensEstimated += failedRequest.outputTokensEstimated;
          stats.outputTokensEstimatedKnown = true;
          stats.generatedTokens += failedRequest.outputTokensEstimated;
        } else {
          stats.generatedTokensKnown = false;
        }
        if (Number.isFinite(failedRequest.totalTokensReported)) {
          stats.totalTokensReported += failedRequest.totalTokensReported;
          stats.totalTokensReportedKnown = true;
        }
        if (Number.isFinite(failedRequest.reasoningTokens)) {
          stats.reasoningTokens += failedRequest.reasoningTokens;
          stats.reasoningTokensReported = true;
        }
        appendRequestDiagnostics(stats, {
          ...failedRequest,
          stage,
          stageMode,
          attempt: attempt + 1,
          kind: attempt > 0 ? "continuation" : "initial"
        }, runtimeDiagnosticsEnabled);
      }
      if (attempt > 0 && reply) {
        stats.continuationFailed = true;
        stats.truncated = true;
        break;
      }
      try { error.generationStats = stats; } catch {}
      throw error;
    }
    const previousLength = reply.length;
    reply += request.streamResult.reply;
    toolCalls = Array.isArray(request.streamResult.toolCalls) ? request.streamResult.toolCalls : [];
    finishReason = request.streamResult.finishReason;
    addRequestTokenStats(stats, request, { stage, stageMode, attemptIndex: attempt }, runtimeDiagnosticsEnabled);
    if (signal.aborted || request.streamResult.stopped) break;
    if (toolCalls.length || finishReason === "tool_calls") break;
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
      (continuationTaskPrompt && continuationTaskPrompt !== options.originalRequest
        ? "Current task instructions and context:\n" + continuationTaskPrompt
        : "Original request:\n" + (options.originalRequest || "")) +
      "\n\nThe previous response reached the output token limit. Continue exactly where it stopped. Do not repeat earlier text, restart, or change the requested task. Preserve code fences and formatting.\n\nPrevious partial response:\n" +
      reply + "\n\nContinue now with only the remaining response.";
    currentMessages = [...continuationBaseMessages, { role: "user", content: continuationPrompt }];
  }
  if (isLengthFinishReason(stats.finishReason)) stats.truncated = true;
  return { reply: reply, stats: stats, toolCalls, finishReason };
}
function looksLikeCode(text) {
  return text.indexOf(String.fromCharCode(96).repeat(3)) >= 0 ||
    /(?:<!doctype\s+html|<html\b|<script\b|(?:^|\n)\s*(?:const|let|var|function|class|import|export|def|func|fn|using|public|private|return|print|async|await)\b|<div\b|\b(?:SELECT|CREATE|INSERT|UPDATE|DELETE)\b)/i.test(text);
}
async function reviewCodingOutput(originalRequest, generatedReply, conversationHistory, signal, reviewContext = "Automated review requested.", reviewMode = "full", settingsSnapshot = null) {
  const reviewRequest = buildCodingReviewRequest({
    originalRequest,
    generatedReply,
    conversationHistory,
    reviewContext,
    reviewMode,
    settingsSnapshot: settingsSnapshot || {
      generation: { ...generationSettings },
      coding: { ...codingSettings }
    }
  });
  return generateWithContinuations({
    messages: reviewRequest.messages,
    mode: "coding",
    signal: signal,
    onChunk: () => {},
    maxContinuations: MAX_AUTO_CONTINUATIONS,
    originalRequest: originalRequest,
    settingsSnapshot: reviewRequest.settingsSnapshot,
    stage: "ai-review",
    stageMode: reviewMode
  });
}

async function generateCodingTestPlan(originalRequest, implementation, conversationHistory, signal, settingsSnapshot = null) {
  const request = buildCodingTestPlanRequest({
    originalRequest,
    implementation,
    conversationHistory,
    settingsSnapshot: settingsSnapshot || {
      generation: { ...generationSettings },
      coding: { ...codingSettings }
    }
  });
  const generated = await generateWithContinuations({
    messages: request.messages,
    mode: "coding",
    signal,
    onChunk: () => {},
    maxContinuations: 0,
    originalRequest: "Create executable acceptance tests for the current implementation.",
    settingsSnapshot: request.settingsSnapshot,
    stage: "acceptance-test-design",
    stageMode: "direct"
  });
  if (generated.stats?.truncated) return { valid: false, tests: [], reason: "output_truncated", stats: generated.stats };
  return { ...parseCodingTestPlan(generated.reply), stats: generated.stats };
}
function isToolCallingUnavailableError(error) {
  const message = String(error?.message || error || "");
  return /(?:tool(?:[-_ ]?call(?:ing)?)?|function call).*(?:not supported|unsupported|unavailable|not available)|(?:not supported|unsupported|unavailable).*(?:tool|function call)|chat template.*(?:tool|function)/i.test(message);
}

async function generateCodingWithTools(options) {
  const profile = getCodingWorkflowProfile(options.settingsSnapshot?.coding?.profile, getCodingCapabilities());
  const executeTool = createCodingToolExecutor({
    originalRequest: options.originalRequest,
    runHtmlInSandbox,
    maxSandboxRuns: profile.maxToolSandboxRuns,
    attachments: Array.isArray(options.attachments) ? options.attachments : []
  });
  let toolSupportUnavailable = false;
  const generate = async ({ messages, tools, tool_choice, preserveMessageIndices }) => {
    if (toolSupportUnavailable) {
      return generateWithContinuations({
        ...options,
        messages,
        preserveMessageIndices,
        stage: "generation",
        stageMode: "tool-calling-unavailable"
      });
    }
    try {
      return await generateWithContinuations({
        ...options,
        messages,
        tools,
        tool_choice,
        preserveMessageIndices,
        stage: "tool-use",
        stageMode: profile.id
      });
    } catch (error) {
      if (!isToolCallingUnavailableError(error) || String(error?.partialReply || "").trim()) throw error;
      toolSupportUnavailable = true;
      return generateWithContinuations({
        ...options,
        messages,
        preserveMessageIndices,
        stage: "generation",
        stageMode: "tool-calling-unavailable"
      });
    }
  };
  const result = await runCodingToolLoop({
    messages: options.messages,
    signal: options.signal,
    maxToolRounds: profile.maxToolRounds,
    maxToolCalls: profile.maxToolCalls,
    generate,
    executeTool,
    mergeStats: mergeTokenStats,
    onProgress: options.onToolProgress
  });
  const stagedFiles = executeTool.getChangedFiles();
  if (stagedFiles.length) {
    const fileBlocks = stagedFiles.map(file => {
      const label = file.kind === "xlsx" ? file.name + " csv" : file.name;
      const fence = String.fromCharCode(96).repeat(3);
      return "\n\n" + label + "\n" + fence + label + "\n" +
        file.generatedContent + "\n" + fence;
    }).join("");
    result.reply = String(result.reply || "") + fileBlocks;
  }
  return {
    ...result,
    toolSupportUnavailable,
    generatedFiles: stagedFiles.filter(file => file.isNew === true)
  };
}

function getCodingCapabilities() {
  const runtime = getPerformanceConfig();
  return {
    memoryClass: runtime.memoryLimits?.memoryClass || "unknown",
    sandboxAvailable: typeof MessageChannel === "function"
  };
}

const submitWorkspaceMessage = createWorkspaceSubmissionController({
  getWorkspaceUI,
  clearCompletionAnnouncement: () => { responseAnnouncement.textContent = ""; },
  announceCompletion: () => { responseAnnouncement.textContent = "Jimmy finished responding."; },
  getEngine: () => engine,
  getIsGenerating: () => isGenerating,
  setIsGenerating: value => { isGenerating = value; },
  getPendingAttachments: () => pendingAttachments,
  setStatus,
  setCodingProgress,
  buildAttachmentPrompt,
  codingWelcome,
  welcome,
  addMessage,
  getWorkspaceTranscript,
  saveWorkspaceTranscript,
  renderPendingAttachments,
  updatePerformanceUI,
  setActiveGenerationUI: value => { activeGenerationUI = value; },
  getActiveGenerationController: () => activeGenerationController,
  setActiveGenerationController: value => { activeGenerationController = value; },
  createTokenStats,
  getActivePerformanceConfig: () => activePerformanceConfig,
  createStreamBatcher,
  isRuntimeDiagnosticsEnabled: () => runtimeDiagnosticsEnabled,
  maxHistoryMessages: MAX_HISTORY_MESSAGES,
  generateWithContinuations,
  generateCodingWithTools,
  getCodingSettings: () => ({ ...codingSettings }),
  getCodingCapabilities,
  getGenerationSettings: () => ({ ...generationSettings }),
  getThinkingEnabled: () => thinkingEnabled,
  runHtmlInSandbox,
  reviewCodingOutput,
  generateCodingTestPlan,
  mergeTokenStats,
  looksLikeCode,
  renderRuntimeDiagnostics,
  getActiveRuntimeBackend: () => activeRuntimeBackend,
  getModelPresetId: () => getSelectedModelPreset()?.id || "unrecognized",
  maxAutoContinuations: MAX_AUTO_CONTINUATIONS,
  addDiagnostic,
  getWorkspaceConversation,
  setWorkspaceConversation,
  renderAssistantMarkdown,
  hasEditedFilePayload,
  addEditedFileActions
});

form.addEventListener("submit", event => submitWorkspaceMessage(event, "chat"));
codingForm.addEventListener("submit", event => submitWorkspaceMessage(event, "coding"));
if (codingWorkflowSelect) {
  codingWorkflowSelect.value = codingSettings.profile;
  codingWorkflowSelect.title = getCodingWorkflowProfile(codingSettings.profile, getCodingCapabilities()).description;
  codingWorkflowSelect.addEventListener("change", () => {
    codingSettings = { ...codingSettings, profile: codingWorkflowSelect.value };
    saveCodingSettings(codingSettings);
    const profile = getCodingWorkflowProfile(codingSettings.profile, getCodingCapabilities());
    codingWorkflowSelect.title = profile.description;
  });
}
for (const mode of ["chat", "coding"]) {
  const ui = getWorkspaceUI(mode);
  ui.thinkingToggle.addEventListener("click", () => setThinkingEnabled(!thinkingEnabled));
  ui.attachButton.addEventListener("click", () => ui.filePicker.click());
  ui.filePicker.addEventListener("change", () => {
    const files = Array.from(ui.filePicker.files || []);
    ui.filePicker.value = "";
    if (files.length) void addFilesToWorkspace(mode, files);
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
loadButton.addEventListener("click", () => {
  if (isLoadingModel || isGenerating || runtimeCleanupFailed) return;
  if (engine) { modelPicker.value = ""; modelPicker.click(); return; }
  loadModel();
});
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
  selectedCrystalTheme = saveCrystalTheme(selectedCrystalTheme);
  applyCrystalTheme(selectedCrystalTheme);
});
applyCrystalTheme(selectedCrystalTheme);
updateGenerationControls();
performanceMode.addEventListener("change", () => updatePerformanceSetting("mode", performanceMode.value));
contextTargetSelect.addEventListener("change", () => updatePerformanceSetting(
  "contextTarget",
  clampInteger(contextTargetSelect.value, 1024, 4096, 4096)
));
if (batchTargetSelect) batchTargetSelect.addEventListener("change", () => updatePerformanceSetting(
  "batchTarget",
  clampInteger(batchTargetSelect.value, 64, 256, 128)
));
updatePerformanceUI();

clearButton.addEventListener("click", () => startNewChat("chat"));

function recordStartupDiagnostics() {
  addDiagnostic("Jimmy startup", "Interface initialized; diagnostics enabled " +
    Math.round(performance.now() - appStartedAt) + " ms after page start");
}

runtimeDiagnosticsToggle.checked = runtimeDiagnosticsEnabled;
runtimeDiagnosticsPanel.hidden = !runtimeDiagnosticsEnabled;
developerModeToggle.checked = developerModeEnabled;
developerModePanel.hidden = !developerModeEnabled;
developerModeToggle.addEventListener("change", () => {
  developerModeEnabled = developerModeToggle.checked;
  developerModePanel.hidden = !developerModeEnabled;
  try { localStorage.setItem("jimmyDeveloperModeEnabled", String(developerModeEnabled)); } catch {}
  updateModelInfoUI();
});
chatSystemPromptInput.value = activeChatSystemPrompt.content;
codingSystemPromptInput.value = activeCodingSystemPrompt.content;
saveSystemPromptsButton.addEventListener("click", () => {
  const chatContent = chatSystemPromptInput.value.trim();
  const codingContent = codingSystemPromptInput.value.trim();
  if (!chatContent || !codingContent) {
    systemPromptStatus.textContent = "Both system prompts must contain text.";
    return;
  }
  activeChatSystemPrompt = { role: "system", content: chatContent.slice(0, 12000) };
  activeCodingSystemPrompt = { role: "system", content: codingContent.slice(0, 16000) };
  let stored = true;
  try {
    localStorage.setItem("jimmyChatSystemPrompt", activeChatSystemPrompt.content);
    localStorage.setItem("jimmyCodingSystemPrompt", activeCodingSystemPrompt.content);
  } catch { stored = false; }
  for (const mode of ["chat", "coding"]) {
    const conversation = workspaceState.getConversation(mode);
    conversation[0] = mode === "coding" ? activeCodingSystemPrompt : activeChatSystemPrompt;
  }
  systemPromptStatus.textContent = stored
    ? "System prompts saved on this device."
    : "System prompts updated for this session; browser storage is unavailable.";
});
setActiveWorkspace("chat");
updateReasoningControl();

runtimeDiagnosticsToggle.addEventListener("change", () => {
  const enabled = runtimeDiagnosticsToggle.checked;
  runtimeDiagnosticsEnabled = enabled;
  loadingDiagnosticsEnabled = enabled;
  saveDiagnosticsPreference(enabled);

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
    "You are about to copy local startup/load stages, model preset and sampling settings, per-request timing and token usage, stream metadata, Coding test/review outcomes, and error categories. Reasoning token counts and field names may appear when the runtime exposes them, but reasoning text is never stored. Raw errors and logger text are excluded. No conversations, prompts, generated code, file contents, browser capability details, CPU thread counts, device settings, device identifiers, or model contents are included. Review the text before sharing it. Continue?"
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
