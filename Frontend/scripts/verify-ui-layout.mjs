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
assert(!header.includes('id="load-model"') && !header.includes('id="change-model"'),
  "Model loading actions must no longer occupy the top header.");
const modelToolbar = html.slice(html.indexOf('<section class="model-toolbar"'), html.indexOf('</section>', html.indexOf('<section class="model-toolbar"')));
assert(modelToolbar.includes('id="load-model"') && modelToolbar.includes('class="load-button model-load-button"'),
  "A prominent model-loading action must live in the workspace toolbar.");
assert(modelToolbar.includes('id="change-model"') && /id="change-model"[^>]*hidden/.test(modelToolbar),
  "The old secondary model button must remain hidden as a compatibility hook.");
assert(header.includes('id="status"') && header.includes('id="model-name"'),
  "The top header must show model status and the selected model.");
assert(!header.includes('class="workspace-tabs"'),
  "Workspace navigation belongs in the left sidebar, not the header.");
const sidebar = html.slice(html.indexOf('<aside class="settings-drawer"'), html.indexOf("</aside>"));
assert(sidebar.includes('id="chat-tab"') && sidebar.includes('id="coding-tab"') && sidebar.includes('id="downloads-tab"'),
  "Chat, Coding, and Models navigation must be available in the sidebar.");
assert(sidebar.includes("Recent conversations") && sidebar.includes('id="saved-chat-list"'),
  "The sidebar must expose recent saved conversations.");
assert(sidebar.includes('id="sidebar-settings-toggle"') && sidebar.includes('id="sidebar-settings-content"'),
  "Settings must be reachable from the sidebar without a permanent right-side controls column.");
assert(sidebar.includes('id="sidebar-split-view"'),
  "Split view must be reachable from the workspace sidebar.");

const settingsStart = sidebar.indexOf('id="sidebar-settings-content"');
const settingsContent = sidebar.slice(settingsStart, sidebar.indexOf("</aside>"));
assert(settingsContent.includes('class="essential-settings settings-group-content"'),
  "The Settings dropdown should expose its essential controls directly, without nested menus.");
assert(settingsContent.includes('id="crystal-theme"') &&
  settingsContent.includes('id="performance-mode"') &&
  settingsContent.includes('id="context-target"') &&
  settingsContent.includes('id="apply-performance-settings"'),
  "Essential settings must retain theme, performance mode, context window, and runtime apply controls.");
assert(settingsContent.includes('class="legacy-settings-controls" hidden'),
  "Advanced controls must stay hidden from the simplified Settings menu while preserving runtime compatibility.");
const visibleSettingsContent = settingsContent.slice(0, settingsContent.indexOf('class="legacy-settings-controls"'));
assert(!visibleSettingsContent.includes("<details") &&
  !visibleSettingsContent.includes("<summary"),
  "The simplified Settings menu must expose its essential controls without nested dropdowns.");
assert.match(html, /id="context-target" disabled[^>]*>[\\s\\S]*?<option value="4096" selected>/,
  "The context target must be fixed at 4,096 tokens for every model.");
assert(!html.includes("6,144"), "The previous 6,144-token context target must be retired.");
const codingComposerStart = html.indexOf('<form class="composer coding-composer" id="coding-form">');
const codingComposerEnd = html.indexOf("</form>", codingComposerStart);
const codingComposer = html.slice(codingComposerStart, codingComposerEnd);
assert(codingComposer.indexOf('id="coding-attach-button"') < codingComposer.indexOf('id="coding-input"') && codingComposer.includes('>+</button>'),
  "Coding attachments should be a plus control at the leading edge of the composer.");
assert(codingComposer.includes('id="coding-thinking-toggle"') && codingComposer.indexOf('id="coding-thinking-toggle"') > codingComposer.indexOf('id="coding-send-button"'),
  "The Coding Thinking toggle should sit beside Generate.");
assert.match(html, /id="context-target" disabled[^>]*>[\\s\\S]*?<option value="4096" selected>/);
assert(!html.includes("6,144"), "The previous 6,144-token context cap must be retired.");
const codingComposerStart = html.indexOf('<form class="composer coding-composer" id="coding-form">');
const codingComposerEnd = html.indexOf("</form>", codingComposerStart);
const codingComposer = html.slice(codingComposerStart, codingComposerEnd);
assert(codingComposer.indexOf('id="coding-attach-button"') < codingComposer.indexOf('id="coding-input"') && codingComposer.includes('>+</button>'));
assert(codingComposer.includes('id="coding-thinking-toggle"') && codingComposer.indexOf('id="coding-thinking-toggle"') > codingComposer.indexOf('id="coding-send-button"'));
const downloadsStart = html.indexOf('id="downloads-workspace"');
const downloadsEnd = html.indexOf('<p class="model-download-disclosure"', downloadsStart);
const downloadWorkspace = html.slice(downloadsStart, downloadsEnd);
assert(downloadWorkspace.includes('Small · Under 500 MB') &&
  downloadWorkspace.includes('Medium · 500 MB–1 GB') &&
  downloadWorkspace.includes('Large · Over 1 GB'),
  "The model library must be separated into clear download-size groups.");
assert.equal((downloadWorkspace.match(/class="model-catalog-card/g) || []).length, 7,
  "All seven model choices must remain available across the size groups.");

const chatComposerStart = html.indexOf('<form class="composer" id="chat-form">');
const chatComposerEnd = html.indexOf("</form>", chatComposerStart);
const chatComposer = html.slice(chatComposerStart, chatComposerEnd);
assert(!chatComposer.includes('id="crystal-theme"'),
  "The theme selector should not take up space in the chat composer.");
assert(chatComposer.indexOf('id="chat-attach-button"') < chatComposer.indexOf('id="message-input"') && chatComposer.includes('>+</button>'),
  "Chat attachments should be a plus control at the leading edge of the composer.");
assert(chatComposer.includes('id="chat-thinking-toggle"') && chatComposer.indexOf('id="chat-thinking-toggle"') > chatComposer.indexOf('id="send-button"'),
  "The Chat Thinking toggle should sit beside Send.");
assert(chatComposer.indexOf('id="chat-attach-button"') < chatComposer.indexOf('id="message-input"') && chatComposer.includes('>+</button>'),
  "Chat attachments should be a plus control at the leading edge of the composer.");
assert(chatComposer.includes('id="chat-thinking-toggle"') && chatComposer.indexOf('id="chat-thinking-toggle"') > chatComposer.indexOf('id="send-button"'),
  "The Chat Thinking toggle should sit beside Send.");
assert(chatComposer.includes("Conversations stay on this device"),
  "The chat composer should keep the local-storage disclosure visible.");
assert(html.includes('id="clear-chat"') && html.includes('id="coding-clear-chat"'),
  "Chat and Coding must each keep a dedicated New chat action.");

const requiredIds = [
  "status", "response-announcement", "settings-toggle", "performance-panel",
  "saved-chat-list", "saved-chat-search", "sidebar-settings-toggle", "sidebar-settings-content",
  "sidebar-split-view", "split-view-toggle", "model-name", "model-info-summary",
  "model-info-architecture", "model-info-preset", "model-info-effective-context",
  "model-info-context", "model-info-runtime", "model-info-size",
  "chat-system-prompt", "coding-system-prompt", "save-system-prompts", "system-prompt-status",
  "context-target", "developer-mode-toggle", "developer-mode-panel", "developer-model-name",
  "developer-model-architecture", "developer-model-context", "developer-runtime-backend",
  "developer-effective-context", "developer-performance-profile", "developer-batch",
  "developer-threads", "developer-memory-class", "developer-sampling", "developer-reasoning-mode",
  "export-chat", "export-coding",
  "crystal-theme", "performance-mode", "gpu-acceleration",
  "memory-override-enabled", "memory-override-gb", "apply-performance-settings",
  "generation-temperature", "generation-top-k", "generation-top-p", "generation-repeat",
  "generation-reasoning", "model-profile-summary", "generation-summary",
  "generation-preset-note", "runtime-diagnostics-toggle", "runtime-diagnostics-panel",
  "runtime-diagnostics-summary", "runtime-diagnostics-log", "diagnostic-log",
  "copy-diagnostics", "model-picker", "load-model", "change-model", "model-note",
  "load-progress", "progress-bar", "progress-text", "load-elapsed", "load-warning",
  "chat-tab", "coding-tab", "chat-workspace", "coding-workspace", "clear-chat",
  "messages", "chat-form", "message-input", "chat-attach-button", "chat-thinking-toggle", "send-button",
  "stop-button", "chat-file-picker", "chat-attachments", "response-note",
  "coding-progress", "coding-clear-chat", "coding-conversation", "coding-welcome",
  "coding-messages", "coding-form", "coding-input", "coding-attach-button", "coding-thinking-toggle", "coding-thinking-toggle",
  "coding-file-picker", "coding-attachments"
];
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
  "The sidebar must remain anchored to the workspace shell.");
assert(combinedCss.includes(".sidebar-workspace-button") && combinedCss.includes(".sidebar-settings-toggle"),
  "The sidebar navigation and settings controls must have dedicated visual styles.");
assert(combinedCss.includes("grid-template-columns: minmax(0, 1fr) auto"),
  "The header should prioritize branding and model actions without a redundant tab row.");
assert(combinedCss.includes(".app-screen[data-split-view=\"true\"]"),
  "Split view must have a dedicated responsive layout.");
assert(combinedCss.includes(".model-info-popover") && combinedCss.includes(".developer-info-list"),
  "Model details and Developer Mode must use compact disclosure panels.");

assert(combinedCss.includes("linear-gradient(140deg, var(--crystal-gradient-start)"),
  "The UI should retain the diagonal crystal accent treatment.");
assert(combinedCss.includes("@media (max-width: 760px)") && combinedCss.includes("@media (max-width: 420px)"),
  "The redesigned layout must include tablet and narrow-mobile layouts.");
assert(drawerController.includes('settingsPanel.querySelector(".sidebar-workspace-button, summary, select, input, button")?.focus();'),
  "Opening the settings drawer must focus a visible settings control.");
assert(html.includes("per-request timing and token usage") &&
  html.includes("Reasoning text is never stored.") &&
  html.includes("Diagnostics stay in this browser; nothing is sent."),
  "The expanded diagnostics privacy explanation must remain visible in Settings.");

assert.match(main, /function exportWorkspaceTranscript\(mode\)/,
  "Chat and Coding must support Markdown conversation export.");
assert.match(main, /activeChatSystemPrompt = readSystemPromptOverride/,
  "User-customized system prompts must load from local storage.");
assert.match(main, /developerModeToggle.addEventListener/,
  "Developer Mode must have a working preference control.");
assert.match(main, /savedChatSearch.addEventListener\("input", renderSavedChatList\)/,
  "Recent conversations should support live search.");
assert.match(main, /sidebarSettingsContent.hidden = expanded/,
  "The Settings section must expand and collapse from the sidebar.");
console.log("Jimmy workspace layout and responsive UI checks passed.");
