import { readFile, stat, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const dist = path.resolve("dist");
const htmlPath = path.join(dist, "index.html");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const packageInfo = JSON.parse(await readFile(path.resolve("package.json"), "utf8"));
const appVersion = "v" + (process.env.JIMMY_APP_VERSION || packageInfo.version);
const html = await readFile(htmlPath, "utf8");
const runtimeConfigSource = await readFile(path.resolve("src/runtime-config.js"), "utf8");
const mainSource = await readFile(path.resolve("src/main.js"), "utf8");
assert(html.includes('http-equiv="Content-Security-Policy"'), "Standalone HTML must retain its Content Security Policy.");
const standaloneModule = html.match(/<script type="module" nonce="([^"]+)">([\s\S]*?)<\/script>/);
const standaloneNonce = standaloneModule?.[1];
const standaloneHash = standaloneModule
  ? createHash("sha256").update(standaloneModule[2]).digest("base64")
  : "";
assert(standaloneNonce && html.includes("'nonce-" + standaloneNonce + "'") &&
  standaloneHash && html.includes("'sha256-" + standaloneHash + "'"),
  "The embedded standalone module must be authorized by matching per-build CSP nonce and content hash.");
assert(html.length > 100_000, "Standalone HTML is unexpectedly small.");
assert(html.includes('class="brand-mark"') && html.includes(">J</span>"), "Jimmy monogram is missing from the standalone HTML.");
assert(html.includes('id="app-version"') && html.includes(`Jimmy ${appVersion}`),
  "The standalone app must show its version beside Jimmy's name and in the browser title.");
const appInfoIndex = html.indexOf('<section class="app-info" id="app-info"');
const welcomeIndex = html.indexOf('<div class="welcome"');
assert(appInfoIndex >= 0 && appInfoIndex < welcomeIndex &&
  html.includes("SHA-256 checksums (GitHub mirror files)") &&
  html.includes("Load a GGUF from your device or use the Download Models workspace."),
  "The standalone app must keep model license and loading guidance in the sidebar.");
assert(html.includes('<section class="model-toolbar"') &&
  html.includes('id="downloads-workspace"') &&
  html.includes('id="downloads-tab"') &&
  html.includes('id="load-model"') &&
  html.includes("Download Models") &&
  html.includes("Compare sizes and capabilities, then choose a download source.") &&
  html.includes("Downloads share your IP and selected model with the provider. Chats stay local.") &&
  html.includes('class="model-download-disclosure"'),
  "The standalone app must keep model download sources and their privacy disclosure in its dedicated workspace.");
assert(html.includes("border-left:0") && html.includes("border-radius:0 12px 12px 0"),
  "The standalone app must render the collapsed drawer toggle as an attached tab.");
const standaloneMarkup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
assert(!/<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=/i.test(standaloneMarkup),
  "Standalone HTML markup still contains an external script or stylesheet reference.");
assert(/window\.JIMMY_WASM_DEFAULT\s*=\s*["']data:application\/wasm;base64,/i.test(html),
  "Default WebAssembly data URL was not embedded.");
assert(/window\.JIMMY_WASM_COMPAT\s*=\s*["']data:application\/wasm;base64,/i.test(html),
  "Compatibility WebAssembly data URL was not embedded.");
assert(html.includes("PIPELINE STAGES") && html.includes("MODEL REQUESTS") &&
  html.includes("Enable diagnostics") &&
  html.includes("per-request timing and token usage") &&
  html.includes("Optional. Records the model preset, active sampling settings, per-request timing and token usage") &&
  html.includes("No chats, prompts, generated code, file contents") &&
  html.includes("raw error messages") &&
  html.includes("Diagnostics stay in this browser; nothing is sent.") &&
  html.includes("Reasoning text is never stored.") &&
  html.includes("browser capability details") &&
  html.includes("device settings or IDs") &&
  html.includes("nothing is sent") &&
  html.includes('id="runtime-diagnostics-panel"') &&
  html.includes('id="runtime-diagnostics-log"') &&
  html.includes('id="diagnostic-log"') &&
  html.includes('id="runtime-diagnostics-toggle"') &&
  html.includes("Jimmy startup") &&
  !html.includes("Startup environment") &&
  !html.includes("Startup runtime configuration") &&
  html.includes("jimmyRuntimeDiagnosticsEnabled"),
  "Startup, model-loading, and generation diagnostics must share one disclosed, local-only Settings control.");
assert(!/<details[^>]*id="diagnostics"/.test(html),
  "The old separate loading diagnostics disclosure must not remain in the welcome panel.");
assert(html.includes("penalty_repeat"), "Repeat penalty must use Wllama's penalty_repeat sampling option.");
assert(html.includes("prompt tokens") && html.toLowerCase().includes("shorten your message"),
  "Prompt token budgeting and history trimming are missing.");
assert(html.includes("GPU model loading failed and CPU fallback also failed") &&
  html.includes("CPU fallback"),
  "GPU-to-CPU model loading fallback is missing.");
assert(html.includes("value=\"conservative\"") && html.includes("4096"),
  "Conservative mode must cap context independently of the gemstone theme.");
assert(html.includes('id="change-model"'),
  "The replacement model picker control is missing from the standalone HTML.");
// The in-memory transcript limit is covered by source-level runtime tests; comments are removed from the minified standalone bundle.
assert(html.includes("Checking WebAssembly builds") && html.includes("Reusing cached validation from this page session"),
  "Cached compatibility-aware preflight is missing.");
// The standalone browser smoke test verifies the actual Blob Worker; minified local variable names are not asserted.
assert(html.includes("classic-worker-ok"), "Classic Blob Worker test payload is missing.");
const promptBudgetStrings = [
  "active context can fit at most",
  "Shorten your message or reduce the amount of tool output.",
  "Context size per request:",
  "Estimated prompt tokens combined:",
  "Prompt history messages trimmed:",
  "Maximum output tokens for this request:"
];
const missingPromptBudgetStrings = promptBudgetStrings.filter(value => !html.includes(value));
assert(missingPromptBudgetStrings.length === 0,
  "Automatic prompt-aware output sizing and per-request token diagnostics are missing from the standalone build: " + missingPromptBudgetStrings.join(" | "));
assert(html.includes('id="gpu-acceleration"'), "GPU acceleration toggle is missing from the standalone build.");
assert(html.includes('id="gpu-acceleration" type="checkbox"') &&
  !html.includes('id="gpu-acceleration" type="checkbox" checked') &&
  html.includes("Runtime mode:") &&
  html.includes("jimmyGpuDefaultMigrationV043") &&
  html.includes("WebGPU requested; actual GPU layer use is unreported"),
  "Standalone build must keep GPU opt-in by default and report the selected inference backend.");
assert(html.includes("requestAdapter()"), "WebGPU adapter detection is missing from the standalone build.");
assert(html.includes("n_gpu_layers"), "CPU-only mode must explicitly disable GPU layers in the runtime configuration.");
assert(mainSource.includes("async function applyPerformanceSettings") &&
  mainSource.includes("await withTimeout(previousEngine.exit()") &&
  mainSource.includes("await loadModel();") &&
  mainSource.includes("Restarting Jimmy to apply runtime settings"),
  "Runtime restart handling for GPU/context/batch changes is missing.");
assert(["conservative", "balanced", "performance"].every(value =>
  html.includes('value="' + value + '"')
), "Distinct CPU resource profile options are missing.");
assert(mainSource.includes("navigator.deviceMemory") && runtimeConfigSource.includes("maxContext") && runtimeConfigSource.includes("maxThreads"), "Memory-aware CPU resource limits are missing.");
assert(runtimeConfigSource.includes("n_ubatch") && runtimeConfigSource.includes("maxMicrobatch"), "Profile-specific microbatch limits are missing.");
assert(html.includes("aria-hidden") && html.includes(".inert"), "Closed settings drawer accessibility handling is missing.");
assert(mainSource.includes('window.crossOriginIsolated && typeof SharedArrayBuffer === "function"') &&
  html.includes("Cross-origin isolation and SharedArrayBuffer must be available"),
  "Browser threading capability detection and its current recovery guidance are missing.");
assert(html.includes('id="crystal-theme"') &&
  ["Quartz", "Amethyst", "Sapphire", "Topaz", "Emerald", "Ruby"].every(theme => html.includes(">" + theme + "</option>")) &&
  html.includes('value="amethyst" selected') &&
  !html.includes("Response tier") && !html.includes('id="response-level"'),
  "Six gemstone color themes must be present, defaulting to Amethyst, with no response-tier selector.");
const expectedModelFiles = [
  "LFM2.5-350M-QAD-Q4_0.gguf",
  "Qwen3-0.6B-Q4_K_M.gguf",
  "MiniCPM5-1B-Q4_K_M.gguf",
  "LFM2.5-1.2B-Thinking-Q4_K_M.gguf",
  "deepseek-coder-1.3b-instruct-Q4_K_M.gguf",
  "Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf",
  "gemma-4-12B-it-Q4_0.gguf"
];
assert((html.match(/<article class="model-catalog-card/g) || []).length === 7 &&
  (html.match(/<details class="model-card-details"/g) || []).length === 7 &&
  expectedModelFiles.every(filename => html.includes(filename)),
  "The standalone model library must contain all seven supported models in expandable cards.");
assert((html.match(/class="model-source-link(?:\s|")/g) || []).length === 13 &&
  (html.match(/class="model-source-link model-source-github"/g) || []).length === 6 &&
  html.includes("model-source-unavailable") && html.includes("GitHub mirror unavailable"),
  "The standalone model library must expose seven Hugging Face links, six GitHub mirrors, and the unavailable Gemma mirror state.");
assert(html.includes("additional use restrictions") &&
  html.includes("DEEPSEEK-MODEL-LICENSE.txt") &&
  html.includes("DEEPSEEK-CODE-LICENSE.txt"),
  "The standalone model library must disclose DeepSeek's separate model and code licenses.");
assert(!/<details class="model-card-details" open/.test(html),
  "Model cards must remain collapsed by default to preserve progressive disclosure.");
assert(html.includes("document.createTextNode") &&
  html.includes("code-block-toolbar") &&
  html.includes(".code-block") &&
  html.includes("115% 105%"),
  "Assistant Markdown code rendering and the expanded crystal gradient must be included in the standalone app.");
assert(mainSource.includes("contextLength") && mainSource.includes("contextSize") &&
  mainSource.includes("outputAllowance") && runtimeConfigSource.includes("DEFAULT_CONTEXT_SIZE") &&
  runtimeConfigSource.includes("MAX_CONTEXT_SIZE") &&
  html.includes("Jimmy applies your targets within model and device safety limits.") &&
  html.includes('id="context-target"') && html.includes('id="batch-target"') &&
  ["1024", "2048", "4096", "64", "128", "256"].every(value => html.includes('value="' + value + '"')),
  "The standalone app must retain configurable context/batch targets, safety clamping, and prompt-aware response budgeting.");
assert(!html.includes("moduleWorkerExpected"), "Obsolete module-worker preflight remains in the package.");

const projectLicense = await readFile(path.join(dist, "licenses/JIMMY-GPL-3.0.txt"), "utf8");
assert(projectLicense.includes("GNU GENERAL PUBLIC LICENSE") && projectLicense.includes("Version 3"),
  "The packaged Jimmy GPLv3 project license is invalid.");

const lfmLicensePath = path.join(dist, "licenses/LFM-OPEN-LICENSE.txt");
const lfmLicense = await readFile(lfmLicensePath, "utf8");
const lfmLicenseInfo = await stat(lfmLicensePath);
assert(lfmLicenseInfo.size > 5_000, "The full LFM Open License was not packaged.");
assert(lfmLicense.includes("LFM Open License v1.0"), "The packaged LFM license text is invalid.");
const apacheLicensePath = path.join(dist, "licenses/Apache-2.0-LICENSE.txt");
const apacheLicense = await readFile(apacheLicensePath, "utf8");
assert((await stat(apacheLicensePath)).size > 1000 &&
  apacheLicense.includes("Apache License") && apacheLicense.includes("Version 2.0"),
  "The packaged Apache 2.0 model license text is invalid.");

for (const required of [
  "licenses/JIMMY-GPL-3.0.txt",
  "licenses/WLLAMA-MIT-LICENSE.txt",
  "licenses/LLAMA-CPP-MIT-LICENSE.txt",
  "licenses/Apache-2.0-LICENSE.txt",
  "licenses/THIRD-PARTY-NOTICES.txt",
]) {
  const info = await stat(path.join(dist, required));
  assert(info.size > 0, "Required license file is missing or empty: " + required);
}

const rootFiles = await readdir(dist);
assert(rootFiles.includes("index.html") && rootFiles.includes("licenses"),
  "Standalone package is missing required top-level entries.");
assert(!rootFiles.includes("models"), "Model weights must remain separate downloads.");
console.log("Standalone package verification passed.");
console.log("HTML size: " + (Buffer.byteLength(html) / 1024 / 1024).toFixed(1) + " MiB");
console.log("Model weights are separate downloads.");


const standaloneHeader = html.slice(html.indexOf('<header class="header">'), html.indexOf("</header>"));
const standaloneSidebar = html.slice(html.indexOf('<aside class="settings-drawer"'), html.indexOf("</aside>"));
const standaloneModelToolbar = html.slice(html.indexOf('<section class="model-toolbar"'), html.indexOf("</section>", html.indexOf('<section class="model-toolbar"')));
assert(html.includes('id="chat-tab"') && html.includes('id="coding-tab"') &&
  html.includes('id="chat-workspace"') && html.includes('id="coding-workspace"') &&
  standaloneSidebar.includes('id="chat-tab"') && standaloneSidebar.includes('id="coding-tab"') &&
  standaloneModelToolbar.includes('id="load-model"') && !standaloneHeader.includes('id="load-model"') &&
  !standaloneHeader.includes('class="workspace-tabs"'),
  "The standalone app must keep Chat and Coding navigation in the sidebar and the model-loading action in the workspace toolbar.");
const legacySettingsIndex = standaloneSidebar.indexOf('class="legacy-settings-controls"');
const legacySettingsTag = legacySettingsIndex >= 0
  ? standaloneSidebar.slice(legacySettingsIndex, standaloneSidebar.indexOf(">", legacySettingsIndex))
  : "";
const essentialSettingsChecks = {
  toggle: standaloneSidebar.includes('id="sidebar-settings-toggle"'),
  content: standaloneSidebar.includes('id="sidebar-settings-content"'),
  essentialGroup: standaloneSidebar.includes('class="essential-settings'),
  theme: standaloneSidebar.includes('id="crystal-theme"'),
  performance: standaloneSidebar.includes('id="performance-mode"'),
  context: standaloneSidebar.includes('id="context-target"'),
  batch: standaloneSidebar.includes('id="batch-target"'),
  contextChoices: ["1024", "2048", "4096"].every(value => standaloneSidebar.includes('value="' + value + '"')),
  batchChoices: ["64", "128", "256"].every(value => standaloneSidebar.includes('value="' + value + '"')),
  legacyHidden: /\bhidden\b/.test(legacySettingsTag),
  legacyAriaHidden: /\baria-hidden\b/.test(legacySettingsTag),
  localConversationNote: html.includes("Conversations stay on this device")
};
assert(Object.values(essentialSettingsChecks).every(Boolean),
  "The standalone app must expose essential Theme, Performance, and configurable Context/Batch controls in Settings: " + JSON.stringify(essentialSettingsChecks) + " · legacy tag: " + legacySettingsTag);
assert(html.includes('id="chat-thinking-toggle"') && html.includes('id="coding-thinking-toggle"') &&
  html.includes('class="thinking-toggle"') &&
  html.includes('id="chat-attach-button"') && html.includes('id="coding-attach-button"'),
  "Both composers must contain their shared Thinking toggle and leading attachment action.");
assert(html.includes('id="coding-messages"') && html.includes('id="coding-form"') &&
  html.includes('id="coding-progress"') &&
  !/id="coding-auto-continue"|id="coding-auto-fix"|id="coding-full-review"|id="coding-settings"/.test(html) &&
  html.includes('id="coding-workflow-help"') &&
  html.includes("Standard adds acceptance tests and a verified repair."),
  "The separate Coding workspace must expose its workflow profiles without the retired Options controls.");
assert(html.includes("Jimmy applies your targets within model and device safety limits.") &&
  html.includes('id="context-target"') && html.includes('id="batch-target"') &&
  !html.includes('id="extended-context-toggle"') &&
  html.includes('id="generation-reasoning"') &&
  html.includes('id="model-profile-summary"'),
  "Configurable context/batch targets and retained model-specific reasoning/profile metadata are missing.");
assert(html.includes("per-request timing and token usage") &&
  html.includes("Reasoning text is never stored.") &&
  html.includes("No chats, prompts, generated code, file contents, browser capability details") &&
  html.includes("device settings or IDs"),
  "Detailed local diagnostics and their privacy disclosure are missing.");
