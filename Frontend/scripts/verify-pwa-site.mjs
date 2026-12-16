import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

const dist = path.resolve("dist");
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const packageInfo = JSON.parse(await readFile(path.resolve("package.json"), "utf8"));
const appVersion = "v" + (process.env.JIMMY_APP_VERSION || packageInfo.version);
const html = await readFile(path.join(dist, "index.html"), "utf8");
const manifest = JSON.parse(await readFile(path.join(dist, "manifest.webmanifest"), "utf8"));
const worker = await readFile(path.join(dist, "sw.js"), "utf8");
const assetFiles = await readdir(path.join(dist, "assets"));
const scripts = await Promise.all(assetFiles.filter(file => file.endsWith(".js"))
  .map(file => readFile(path.join(dist, "assets", file), "utf8")));
const stylesheets = await Promise.all(assetFiles.filter(file => file.endsWith(".css"))
  .map(file => readFile(path.join(dist, "assets", file), "utf8")));
const runtime = scripts.join("\n");
const styles = stylesheets.join("\n");

assert(manifest.display === "standalone", "PWA manifest does not request standalone display.");
assert(manifest.start_url === "./" && manifest.scope === "./", "PWA manifest scope/start URL is incorrect.");
assert(html.includes('rel="manifest"'), "PWA manifest is not linked from index.html.");
assert(html.includes('http-equiv="Content-Security-Policy"'), "PWA must ship a Content Security Policy.");
assert(html.includes("Downloads share your IP and selected model with the provider. Chats stay local.") &&
  html.includes('class="model-download-disclosure"'), "Model-download privacy disclosure is missing beside the model controls.");
assert(html.includes("per-request timing and token usage") &&
  html.includes("Optional. Records the model preset, active sampling settings, per-request timing and token usage") &&
  html.includes("safe error categories") &&
  html.includes("No chats, prompts, generated code, file contents") &&
  html.includes("Diagnostics stay in this browser; nothing is sent.") &&
  html.includes("Reasoning text is never stored.") &&
  html.includes("browser capability details") &&
  html.includes("device settings or IDs") &&
  html.includes("raw error messages"),
  "Diagnostics must disclose detailed local collection and the reduced error-detail policy.");
assert(html.includes("jimmy-icon.svg") && html.includes("brand-mark"), "Jimmy brand mark is missing.");
assert(html.includes('id="app-version"') && html.includes("Jimmy " + appVersion),
  "The app version must appear beside Jimmy's name and in the browser title.");
assert(worker.includes('const CACHE_NAME = "jimmy-pwa-' + appVersion + "-") && /-[a-f0-9]{10}";/.test(worker),
  "The PWA cache name must include the app version and a content fingerprint.");
assert(worker.includes("key !== CACHE_NAME") && worker.includes("caches.delete(key)"),
  "Service worker activation must remove the previous Jimmy build cache.");
const appInfoIndex = html.indexOf('<section class="app-info" id="app-info"');
const welcomeIndex = html.indexOf('<div class="welcome"');
assert(appInfoIndex >= 0 && appInfoIndex < welcomeIndex &&
  html.includes("Download Models") && html.includes('id="downloads-workspace"') &&
  html.includes("Hugging Face") &&
  html.includes("GitHub") &&
  html.includes("SHA-256 checksums") &&
  html.includes("Load a GGUF from your device or use the Download Models workspace.") &&
  html.includes("Qwen3 · 0.6B") &&
  html.includes("DeepSeek-Coder · 1.3B") &&
  html.includes("Qwen2.5-Coder · 1.5B") &&
  html.includes("additional use restrictions") &&
  html.includes("DEEPSEEK-MODEL-LICENSE.txt") &&
  html.includes("DEEPSEEK-CODE-LICENSE.txt"),
  "The seven-model library, licenses/checksums, and file-loading instructions must remain available in the refreshed layout.");
assert((html.match(/<article class="model-catalog-card/g) || []).length === 7 &&
  (html.match(/<details class="model-card-details"/g) || []).length === 7 &&
  html.includes('class="model-source-link"') &&
  html.includes('class="model-source-link model-source-github"') &&
  html.includes('id="downloads-workspace"') && html.includes('id="downloads-tab"') && html.includes('id="load-model"'),
  "The compact model library must contain seven cards, each individually expandable with download links.");
assert(runtime.includes("JIMMY_WASM_DEFAULT") && runtime.includes("JIMMY_WASM_COMPAT"),
  "WebAssembly runtime URLs are not configured in the application bundle.");

const icon = manifest.icons?.find(item => item.src === "./jimmy-icon.svg" && item.type === "image/svg+xml");
const icon192 = manifest.icons?.find(item => item.src === "./jimmy-icon-192.png" && item.sizes === "192x192" && item.type === "image/png");
const icon512 = manifest.icons?.find(item => item.src === "./jimmy-icon-512.png" && item.sizes === "512x512" && item.type === "image/png");
assert(icon && icon.sizes === "any" && icon192 && icon512, "Manifest must provide SVG plus 192x192 and 512x512 PNG icons.");
const iconSvg = await readFile(path.join(dist, "jimmy-icon.svg"), "utf8");
assert(iconSvg.includes("<svg") && iconSvg.includes("<path"), "Jimmy SVG icon is missing its monogram.");
for (const [filename, expected] of [["jimmy-icon-192.png", 192], ["jimmy-icon-512.png", 512]]) {
  const bytes = await readFile(path.join(dist, filename));
  assert(bytes.toString("hex", 0, 8) === "89504e470d0a1a0a", filename + " is not a PNG.");
  assert(bytes.readUInt32BE(16) === expected && bytes.readUInt32BE(20) === expected,
    filename + " has incorrect pixel dimensions.");
}

assert(worker.includes("Cross-Origin-Opener-Policy") && worker.includes("Cross-Origin-Embedder-Policy"),
  "Offline navigation responses do not restore cross-origin isolation headers.");
assert(worker.includes("cache.addAll") && worker.includes('request.mode === "navigate"'),
  "Service worker does not precache and serve the offline app shell.");
assert(worker.includes("wllama/wasm/wllama.wasm") && worker.includes("wllama-compat/wasm/wllama.wasm"),
  "Service worker does not precache both WebAssembly runtimes.");
assert(html.includes("model-picker"), "Local GGUF file selection is missing.");
assert(html.includes('id="saved-chat-list"') && html.includes('id="chat-save-status"') &&
  runtime.includes("jimmySavedChatsV1") && runtime.includes("Chats stay on this device. Attachments aren't saved."),
  "The PWA must include local saved chat history controls and restore logic.");
assert(html.includes('id="runtime-diagnostics-panel"') &&
  html.includes('id="runtime-diagnostics-log"') &&
  html.includes('id="diagnostic-log"') &&
  html.includes('id="runtime-diagnostics-toggle"') &&
  html.includes("Enable diagnostics") &&
  html.includes("per-request timing and token usage") &&
  html.includes("Reasoning text is never stored.") &&
  html.includes("browser capability details") &&
  html.includes("device settings or IDs") &&
  html.includes("nothing is sent."),
  "Startup, loading, and generation diagnostics must share one clearly disclosed Settings control.");
assert(!/<details[^>]*id="diagnostics"/.test(html),
  "The old separate loading diagnostics disclosure must not remain in the welcome panel.");
assert(html.indexOf('<header class="header">') < html.indexOf('<aside class="settings-drawer"') &&
  html.indexOf('<header class="header">') < html.indexOf('<div class="app-screen">'),
  "The top header must sit outside the drawer and main content so it can span the viewport.");
assert(runtime.includes("penalty_repeat"),
  "Repeat penalty must use Wllama's penalty_repeat sampling option.");
assert(runtime.includes("top_p"),
  "Model-specific Top-p sampling must be included in Wllama generation options.");
assert(runtime.includes("requestAdapter") &&
  runtime.includes("cpu-fallback") &&
  runtime.includes("Runtime mode:") &&
  !runtime.includes("Startup environment") &&
  !runtime.includes("Performance profile and runtime configuration") &&
  !runtime.includes("WebGPU adapter:"),
  "GPU policy must retain CPU fallback and backend reporting without exposing device capability details in diagnostics.");
assert(html.includes('for="gpu-acceleration"') &&
  html.includes("Use GPU (WebGPU)") && html.includes("Optional. Restart to apply."),
  "The GPU setting must explain that WebGPU may underperform CPU and is disabled by default.");
assert(html.includes("LFM2.5-350M-QAD-Q4_0.gguf") &&
  html.includes("Qwen3-0.6B-Q4_K_M.gguf") &&
  html.includes("MiniCPM5-1B-Q4_K_M.gguf") &&
  html.includes("LFM2.5-1.2B-Thinking-Q4_K_M.gguf") &&
  html.includes("deepseek-coder-1.3b-instruct-Q4_K_M.gguf") &&
  html.includes("Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf") &&
  html.includes("gemma-4-12B-it-Q4_0.gguf") &&
  html.includes("model-source-unavailable") &&
  html.includes("GitHub mirror unavailable"),
  "The model library must contain all seven model download sources, with Gemma 4 Hugging Face only.");
assert(runtime.includes("The active context is too small") &&
  runtime.includes("Reply length adjusts automatically.") &&
  runtime.includes("Your message and Jimmy\u0027s instructions need approximately"),
  "The published bundle must include automatic prompt-aware reply budgeting and context safety.");
assert(runtime.includes("document.createTextNode") &&
  runtime.includes("code-block-toolbar"),
  "Assistant Markdown and safe code-block rendering are missing.");
assert(styles.includes("border-left:0") && styles.includes("border-radius:0 12px 12px 0"),
  "The collapsed sidebar toggle must be attached to the viewport edge.");
assert(styles.includes("width:30px") && styles.includes("height:112px"),
  "The collapsed sidebar tab must use the slimmer 30px by 112px dimensions.");
assert(styles.includes(".app-info") && styles.includes(".info-link-list"),
  "The sidebar information section styling is missing.");
assert(styles.includes(".code-block") && styles.includes("radial-gradient") && styles.includes("115% 105%"),
  "Code-block styling and the expanded crystal gradient are missing.");
assert(runtime.includes("contextLength") && runtime.includes("contextSize") &&
  runtime.includes("outputAllowance"),
  "Detailed context and token information must remain available in Diagnostics.");
assert(html.includes('aria-label="Jimmy color theme"') &&
  ["Quartz", "Amethyst", "Sapphire", "Topaz", "Emerald", "Ruby"].every(tier => html.includes(">" + tier + "</option>")) &&
  html.includes('value="amethyst" selected') &&
  !html.includes("Response tier") && !html.includes('id="response-level"'),
  "Six gemstone color themes must be present, defaulting to Amethyst, with no response-tier selector.");
const projectLicense = await readFile(path.join(dist, "licenses/JIMMY-GPL-3.0.txt"), "utf8");
assert(projectLicense.includes("GNU GENERAL PUBLIC LICENSE") && projectLicense.includes("Version 3"),
  "Jimmy's GPLv3 project license is missing from the PWA package.");
const modelLicense = await readFile(path.join(dist, "licenses/LFM-OPEN-LICENSE.txt"), "utf8");
assert(modelLicense.includes("LFM Open License v1.0"), "The LFM model license is missing.");
const apacheLicense = await readFile(path.join(dist, "licenses/Apache-2.0-LICENSE.txt"), "utf8");
assert(apacheLicense.includes("Apache License") && apacheLicense.includes("Version 2.0"),
  "The Apache 2.0 model license is missing.");


const root = await readdir(dist);
assert(root.includes("index.html") && root.includes("sw.js"),
  "PWA deployment root is incomplete.");
assert(!root.includes("models"), "PWA site must not bundle model weights.");

const assets = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(full);
    else assets.push(full);
  }
}
await walk(dist);
for (const file of assets) {
  const info = await stat(file);
  assert(info.size <= 25 * 1024 * 1024, "Unexpectedly large GitHub Pages deployment file: " + path.relative(dist, file));
}
console.log("PWA site verification passed.");
console.log("Files: " + assets.length);
console.log("Original Jimmy SVG app icon is validated.");
console.log("Every file is within Cloudflare Pages' 25 MiB direct-upload limit.");
