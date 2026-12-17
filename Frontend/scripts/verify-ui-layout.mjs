import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";

const root = path.resolve(import.meta.dirname, "..");
const html = await readFile(path.join(root, "index.html"), "utf8");
const css = await readFile(path.join(root, "src", "styles.css"), "utf8");
const workspaceCssPath = path.join(root, "src", "workspace.css");
const workspaceCss = existsSync(workspaceCssPath) ? await readFile(workspaceCssPath, "utf8") : "";
const main = await readFile(path.join(root, "src", "main.js"), "utf8");
const drawerController = await readFile(path.join(root, "src", "settings-drawer-controller.js"), "utf8");
const combinedCss = css + "\\n" + workspaceCss;

const header = html.slice(html.indexOf('<header class="header">'), html.indexOf("</header>"));
assert(header.includes('class="workspace-tabs"'), "Chat and Coding navigation must be in the main header.");
assert(header.includes('id="chat-tab"') && header.includes('id="coding-tab"'),
  "Both workspace tabs must remain available in the header.");
assert(header.includes('class="workspace-tabs"'),
  "Workspace navigation must not be pushed below the model toolbar.");

const appearanceStart = html.indexOf('<details class="settings-group">');
const appearanceEnd = html.indexOf("</details>", appearanceStart);
const appearance = html.slice(appearanceStart, appearanceEnd);
assert(appearance.includes("<span>Appearance</span>") && appearance.includes('id="crystal-theme"'),
  "The crystal theme selector must live inside the Appearance settings group.");
assert.match(html, /<details class="settings-group">\s*<summary><span>Performance<\/span>/,
  "Performance controls must be grouped and collapsed by default.");
assert.match(html, /<details class="settings-group">\s*<summary><span>Generation<\/span>/,
  "Generation controls must have their own settings group.");
assert.match(html, /<details class="settings-group">\s*<summary><span>Diagnostics<\/span>/,
  "Diagnostics must be grouped separately.");
assert.match(html, /<details class="settings-group">\s*<summary><span>About and licenses<\/span>/,
  "Model information and licenses must be grouped separately.");

const chatComposerStart = html.indexOf('<form class="composer" id="chat-form">');
const chatComposerEnd = html.indexOf("</form>", chatComposerStart);
const chatComposer = html.slice(chatComposerStart, chatComposerEnd);
assert(!chatComposer.includes('id="crystal-theme"'),
  "The theme selector should not take up space in the chat composer.");
assert(chatComposer.includes("Conversations stay on this device"),
  "The chat composer should keep the local-storage disclosure visible.");
assert(html.includes('id="clear-chat"') && html.includes('id="coding-clear-chat"'),
  "Chat and Coding must each keep a dedicated New chat action.");

const requiredIds = [
  "status", "response-announcement", "settings-toggle", "performance-panel",
  "saved-chat-list", "crystal-theme", "performance-mode", "gpu-acceleration",
  "memory-override-enabled", "memory-override-gb", "apply-performance-settings",
  "generation-temperature", "generation-top-k", "generation-top-p", "generation-repeat",
  "generation-reasoning", "model-profile-summary", "generation-summary",
  "generation-preset-note", "runtime-diagnostics-toggle", "runtime-diagnostics-panel",
  "runtime-diagnostics-summary", "runtime-diagnostics-log", "diagnostic-log",
  "copy-diagnostics", "model-picker", "load-model", "change-model", "model-note",
  "load-progress", "progress-bar", "progress-text", "load-elapsed", "load-warning",
  "chat-tab", "coding-tab", "chat-workspace", "coding-workspace", "clear-chat",
  "messages", "chat-form", "message-input", "chat-attach-button", "send-button",
  "stop-button", "chat-file-picker", "chat-attachments", "response-note",
  "coding-progress", "coding-clear-chat", "coding-conversation", "coding-welcome",
  "coding-messages", "coding-form", "coding-input", "coding-attach-button",
  "coding-file-picker", "coding-attachments"
];
const modelCatalogStart = html.indexOf('<div class="model-catalog" aria-label="Available GGUF models">');
const modelCatalogEnd = html.indexOf("</div>", html.indexOf('class="model-download-disclosure"', modelCatalogStart));
const modelCatalog = html.slice(modelCatalogStart, modelCatalogEnd);
assert.deepEqual(
  [...modelCatalog.matchAll(/<h4 class="model-catalog-group-heading" id="model-group-([^"]+)">([^<]+)<\/h4>/g)]
    .map(match => [match[1], match[2]]),
  [["light", "Light"], ["medium", "Medium"], ["heavy", "Heavy"]],
  "The model library should be divided into Light, Medium, and Heavy groups in that order."
);
assert.equal((modelCatalog.match(/<article class="model-catalog-card/g) || []).length, 7,
  "All model download cards should remain available in the grouped catalog.");
assert.match(workspaceCss, /\.model-catalog-group-list\s*\{\s*display:\s*flex;\s*flex-direction:\s*column;/,
  "Each model size group should use a single-column card layout.");
assert.match(workspaceCss, /\.model-catalog-group\s*\+\s*\.model-catalog-group\s*\{[^}]*border-top:/,
  "Adjacent model groups should be separated by dividers.");
assert.doesNotMatch(html, /<details class="coding-settings"|<summary>Options<\/summary>|coding-temperature|coding-auto-continue|coding-auto-fix|coding-full-review/,
  "The retired Coding Options panel and its controls must not appear in the workspace.");
assert.doesNotMatch(main, /codingTemperature|codingAutoContinue|codingAutoFix|codingFullReview|readCodingSettings|persistCodingSettings/,
  "The Coding workspace must not retain dead references to retired option controls or saved settings.");
assert.match(main, /const samplingSettings = generationOptions;/,
  "Coding must use the selected model sampling preset instead of a separate temperature override.");
for (const id of requiredIds) {
  const count = (html.match(new RegExp('\\bid="' + id + '"', "g")) || []).length;
  assert.equal(count, 1, "Expected exactly one element with id=" + id);
}

assert.match(css, /@layer base, workspace;/,
  "The base and workspace styles must declare an explicit cascade order.");
assert.match(css, /@layer base\s*\{/,
  "Foundational styles must be isolated in the base cascade layer.");
assert.match(workspaceCss, /@layer workspace\s*\{/,
  "Workspace refresh overrides must live in their own stylesheet and cascade layer.");
assert(main.includes('import "./workspace.css";'),
  "The workspace stylesheet must be loaded after the base styles.");
assert(main.includes('from "./generation-diagnostics.js"') &&
  !main.includes("function addRequestTokenStats("),
  "Generation diagnostics should be isolated from the main application entry point.");
assert(main.includes('from "./settings-drawer-controller.js"') &&
  !main.includes("function syncSettingsDrawerOffset("),
  "Settings drawer behavior should be isolated from the main application entry point.");
assert(main.indexOf("const { setOpen: setSettingsOpen }") < main.indexOf("const savedChatController = createSavedChatController("),
  "The settings drawer callback must be initialized before saved-chat actions receive it.");
assert.match(html, /cannot interrupt synchronous infinite loops/i,
  "The Coding disclosure must explain that the browser watchdog cannot stop a synchronous infinite loop.");

assert(combinedCss.includes(".settings-drawer {") && combinedCss.includes("position: fixed;"),
  "The settings panel must remain an overlay rather than pushing the workspace.");
assert(combinedCss.includes("grid-template-columns: minmax(190px, 1fr) auto minmax(190px, 1fr)"),
  "The refreshed header should have a clear brand, workspace navigation, and status hierarchy.");
assert(combinedCss.includes("linear-gradient(140deg, var(--crystal-gradient-start)"),
  "The UI should retain the diagonal crystal accent treatment.");
assert(combinedCss.includes("@media (max-width: 760px)") && combinedCss.includes("@media (max-width: 420px)"),
  "The redesigned layout must include tablet and narrow-mobile layouts.");
assert(drawerController.includes('settingsPanel.querySelector("summary, select, input, button")?.focus();'),
  "Opening the settings drawer must focus a visible settings control.");
assert(html.includes("per-request timing and token usage") &&
  html.includes("Reasoning text is never stored.") &&
  html.includes("Diagnostics stay in this browser; nothing is sent."),
  "The expanded diagnostics privacy explanation must remain visible in Settings.");

console.log("Jimmy workspace layout and responsive UI checks passed.");
