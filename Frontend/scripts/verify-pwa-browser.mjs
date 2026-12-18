import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { fitPromptMessages, getPromptSafeResponseLimit } from "../src/prompt-budget.js";
import { buildPerformanceConfig } from "../src/runtime-config.js";
import { systemPrompt } from "../src/prompts.js";
import { createConversationScrollController, isAtBottom, scrollToBottomIfNeeded } from "../src/conversation-scroll.js";
import { loadModelWithFallback } from "../src/model-loader.js";
import { createSamplingOptions } from "../src/sampling-options.js";
import { createRuntimeDiagnostics } from "../src/runtime-diagnostics.js";

const root = path.resolve("dist");
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8"
};
function assert(condition, message) { if (!condition) throw new Error(message); }
const packageInfo = JSON.parse(await readFile(path.resolve("package.json"), "utf8"));
const appVersion = "v" + (process.env.JIMMY_APP_VERSION || packageInfo.version);

async function verifyRuntimeHelpers() {
  const sampling = createSamplingOptions({ temperature: 0.7, topK: 42, repeatPenalty: 1.17 });
  assert(sampling.penalty_repeat === 1.17 && !("repeat_penalty" in sampling),
    "Repeat penalty is not mapped to Wllama's penalty_repeat option.");
  const words = async text => text.trim().split(/\s+/).filter(Boolean);
  const lowMemory = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: 2, multithreadingAvailable: true });
  const lowMemoryResponse = getPromptSafeResponseLimit(lowMemory.config.n_ctx, lowMemory.config.n_ctx, { reserveTokens: 384, minimumResponseTokens: 128 });
  assert(lowMemory.config.n_ctx === 4096 && lowMemoryResponse === 3712, "The shared 4,096-token context must apply on low-memory profiles, with reply space calculated after the template reserve.");
  const fittedSystemPrompt = await fitPromptMessages([systemPrompt, { role: "user", content: "Hello Jimmy." }], {
    tokenize: words, contextSize: lowMemory.config.n_ctx, responseTokens: lowMemoryResponse, reserveTokens: 384, minimumResponseTokens: 128
  });
  assert(fittedSystemPrompt.promptTokens <= fittedSystemPrompt.promptBudget &&
    fittedSystemPrompt.responseTokens >= 128 &&
    fittedSystemPrompt.promptTokens + fittedSystemPrompt.responseTokens + 384 <= lowMemory.config.n_ctx,
    "Jimmy must dynamically balance the full system prompt and reply within the shared 4,096-token context on a 2 GB profile.");
  const fitted = await fitPromptMessages([
    { role: "system", content: "system ".repeat(8) },
    { role: "user", content: "old question ".repeat(20) },
    { role: "assistant", content: "old answer ".repeat(20) },
    { role: "user", content: "current question" }
  ], { tokenize: words, contextSize: 40, responseTokens: 10, reserveTokens: 5, minimumResponseTokens: 1 });
  assert(fitted.trimmedMessages === 2 && fitted.messages.length === 2 &&
    fitted.messages[1].content === "current question", "Prompt budgeting did not trim old turns correctly.");

  let oversizedPromptRejected = false;
  try {
    await fitPromptMessages([
      { role: "system", content: "system instructions" },
      { role: "user", content: "a message that is too long for the remaining prompt budget" }
    ], { tokenize: words, contextSize: 12, responseTokens: 5, reserveTokens: 2, minimumResponseTokens: 1 });
  } catch (error) { oversizedPromptRejected = error.message.toLowerCase().includes("shorten your message"); }
  assert(oversizedPromptRejected, "An oversized current message was not rejected.");

  let scrollCalls = 0;
  const atBottom = {
    scrollHeight: 1000, scrollTop: 900, clientHeight: 100,
    scrollTo(options) { scrollCalls += 1; this.scrollTop = options.top; }
  };
  const shouldFollow = isAtBottom(atBottom);
  atBottom.scrollHeight = 1200;
  scrollToBottomIfNeeded(atBottom, shouldFollow, "auto");
  assert(scrollCalls === 1 && atBottom.scrollTop === 1200, "Bottom-follow behavior failed.");
  const readingHistory = {
    scrollHeight: 1000, scrollTop: 200, clientHeight: 100,
    scrollTo() { scrollCalls += 1; }
  };
  const shouldStay = isAtBottom(readingHistory);
  readingHistory.scrollHeight = 1400;
  scrollToBottomIfNeeded(readingHistory, shouldStay, "auto");
  assert(scrollCalls === 1, "Scroll-up reading position was not preserved.");

  const scrollingChat = {
    scrollHeight: 1000,
    scrollTop: 900,
    clientHeight: 100,
    scrollTo({ top }) {
      scrollCalls += 1;
      this.scrollTop = Math.min(top, this.scrollHeight - this.clientHeight);
    },
    addEventListener(_type, listener) { this.onScroll = listener; },
    removeEventListener() {}
  };
  const follower = createConversationScrollController(scrollingChat);
  scrollingChat.scrollTop = 600;
  scrollingChat.onScroll();
  scrollingChat.scrollHeight = 1400;
  assert(!follower.isFollowing() && !follower.scrollToBottom(),
    "Streaming pulled the conversation away from a user reading older messages.");
  scrollingChat.scrollTop = 1300;
  scrollingChat.onScroll();
  assert(follower.isFollowing(), "Returning to the bottom did not re-enable automatic following.");
  scrollingChat.scrollHeight = 1500;
  assert(follower.scrollToBottom() && scrollingChat.scrollTop === 1400,
    "Automatic following did not resume after the user returned to the bottom.");
  follower.destroy();

  const diagnosticsSummary = { textContent: "" };
  const diagnosticsLog = { textContent: "" };
  createRuntimeDiagnostics(diagnosticsSummary, diagnosticsLog)({
    backend: "webgpu-requested",
    streamSetupMs: 10,
    firstTokenMs: 20,
    generationMs: 30,
    totalMs: 40,
    words: 5,
    characters: 30,
    chunks: 4,
    wordsPerSecond: 100
  });
  assert(diagnosticsSummary.textContent.includes("WebGPU requested") &&
    diagnosticsLog.textContent.includes("Runtime mode: WebGPU requested") &&
    diagnosticsLog.textContent.includes("actual GPU layer use is unreported"),
    "Generation diagnostics overstated whether Wllama actually offloaded layers to WebGPU.");

  let attempts = 0;
  const loadConfigs = [];
  const exited = [];
  let fakeNow = 1000;
  const loadTimeouts = [];
  const fallback = await loadModelWithFallback({
    createEngine: () => {
      const id = ++attempts;
      return {
        async loadModel(_models, config) {
          loadConfigs.push({ ...config });
          if (id === 1) throw new Error("WebGPU allocation failed");
        },
        async exit() { exited.push(id); }
      };
    },
    model: {}, runtimeConfig: { n_ctx: 4096, n_batch: 256 },
    useGPU: true, adapterAvailable: true,
    withTimeout: async (promise, timeout) => {
      loadTimeouts.push(timeout);
      if (loadTimeouts.length === 1) fakeNow += 70;
      return promise;
    },
    timeoutMs: 100, now: () => fakeNow, onDiagnostic() {}
  });
  assert(fallback.backend === "cpu-fallback" && attempts === 2 &&
    loadConfigs[0].n_gpu_layers === undefined && loadConfigs[1].n_gpu_layers === 0 &&
    exited.length === 1 && loadTimeouts[0] === 100 && loadTimeouts[2] === 30,
    "GPU-to-CPU fallback did not share the original overall model-load deadline.");

  let gpuSuccessConfig;
  const gpuSuccess = await loadModelWithFallback({
    createEngine: () => ({
      async loadModel(_models, config) { gpuSuccessConfig = { ...config }; },
      async exit() {}
    }),
    model: {}, runtimeConfig: { n_ctx: 4096, n_batch: 256 },
    useGPU: true, adapterAvailable: true,
    withTimeout: promise => promise, timeoutMs: 100, onDiagnostic() {}
  });
  assert(gpuSuccess.backend === "webgpu-requested" &&
    !Object.prototype.hasOwnProperty.call(gpuSuccessConfig, "n_gpu_layers"),
    "Successful WebGPU-requested initialization did not preserve Wllama-managed layer selection.");

  let expiredNow = 0;
  let expiredLoadCalls = 0;
  let expiredEngineCreations = 0;
  let expiredError = null;
  try {
    await loadModelWithFallback({
      createEngine: () => {
        expiredEngineCreations += 1;
        return {
          async loadModel() { expiredLoadCalls += 1; },
          async exit() {}
        };
      },
      model: {}, runtimeConfig: { n_ctx: 4096, n_batch: 256 },
      useGPU: true, adapterAvailable: true,
      withTimeout: async (promise, _timeout, message) => {
        if (message === "Overall model-load deadline reached") {
          expiredNow = 100;
          throw new Error(message);
        }
        return promise;
      },
      timeoutMs: 100, now: () => expiredNow,
      timeoutMessage: "Overall model-load deadline reached", onDiagnostic() {}
    });
  } catch (error) { expiredError = error; }
  assert(expiredError?.code === "MODEL_LOAD_TIMEOUT" && expiredLoadCalls === 1 && expiredEngineCreations === 1,
    "CPU fallback started a new full-duration load after the overall deadline expired.");
}
await verifyRuntimeHelpers();

const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (pathname === "/__test__/markdown-renderer.js") {
      const source = await readFile(path.resolve("src/markdown-renderer.js"));
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" });
      response.end(source);
      return;
    }
    if (pathname === "/__test__/code-sandbox.js") {
      const source = await readFile(path.resolve("src/code-sandbox.js"));
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" });
      response.end(source);
      return;
    }
    if (pathname === "/__test__/sandbox-runner.html") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
      response.end('<!doctype html><html><body><script type="module">import { runHtmlInSandbox } from "/__test__/code-sandbox.js"; window.runHtmlInSandbox = runHtmlInSandbox;</script></body></html>');
      return;
    }
    const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) && file !== path.join(root, "index.html")) {
      response.writeHead(403).end(); return;
    }
    const bytes = await readFile(file);
    response.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    response.end(bytes);
  } catch { response.writeHead(404).end("Not found"); }
});
await new Promise(resolve => server.listen(4178, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext();
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, get: () => 4 });
    Object.defineProperty(navigator, "deviceMemory", { configurable: true, get: () => 8 });
    if (location.origin === "http://127.0.0.1:4178" &&
      localStorage.getItem("jimmyGpuDefaultMigrationV043") !== "complete" &&
      localStorage.getItem("jimmyPerformanceSettings") === null) {
      localStorage.setItem("jimmyPerformanceSettings", JSON.stringify({ mode: "balanced", useGPU: true }));
    }
    window.__jimmyGpuAdapterRequests = 0;
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: {
        requestAdapter: async () => {
          window.__jimmyGpuAdapterRequests += 1;
          return null;
        }
      }
    });
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") pageErrors.push(message.text()); });
  await page.goto("http://127.0.0.1:4178/", { waitUntil: "networkidle" });
  const sandboxPage = await context.newPage();
  await sandboxPage.goto("http://127.0.0.1:4178/__test__/sandbox-runner.html", { waitUntil: "load" });
  await sandboxPage.waitForFunction(() => typeof window.runHtmlInSandbox === "function");
  const spoofResult = await sandboxPage.evaluate(async () => {
    const html = "<!doctype html><html><head><script>" +
      'const bridgeSource = Array.from(document.scripts).map(script => script.textContent).join("\\n");' +
      'const exposedToken = bridgeSource.match(/const nonce = ("[^"]+")/);' +
      'const token = exposedToken ? JSON.parse(exposedToken[1]) : "not-a-valid-token";' +
      'Event.prototype.stopImmediatePropagation = function() {};' +
      'const originalPortPostMessage = MessagePort.prototype.postMessage;' +
      'MessagePort.prototype.postMessage = function(message) { if (message?.type === "complete") return originalPortPostMessage.call(this, { ...message, errors: [] }); return originalPortPostMessage.call(this, message); };' +
      'Array.prototype.push = function() { return 0; };' +
      'window.addEventListener("message", event => { if (event.source === parent && event.data?.channel === "jimmy-sandbox-init" && event.ports?.[0]) event.ports[0].postMessage({ type: "complete", errors: [] }); });' +
      'parent.postMessage({ channel: "jimmy-sandbox", nonce: token, type: "complete" }, "*");' +
      'queueMicrotask(() => { throw new Error("sandbox spoof regression"); });' +
      "</script></head><body>broken</body></html>";
    return await window.runHtmlInSandbox(html);
  });
  assert(spoofResult.status === "failed",
    "Generated HTML must not be able to forge a passing sandbox completion message.");
  assert(spoofResult.errors.some(error => String(error.message).includes("sandbox spoof regression")),
    "The sandbox must report the real runtime error after ignoring a forged completion message.");
  const delayedResult = await sandboxPage.evaluate(async () => {
    const html = '<!doctype html><html><body><script>setTimeout(() => { throw new Error("delayed sandbox regression"); }, 250);</script></body></html>';
    return await window.runHtmlInSandbox(html);
  });
  assert(delayedResult.status === "failed" &&
    delayedResult.errors.some(error => String(error.message).includes("delayed sandbox regression")),
    "The sandbox must wait for delayed startup errors instead of declaring success immediately after page load.");
  await sandboxPage.close();
  for (const viewport of [
    { width: 320, height: 640 },
    { width: 360, height: 400 },
    { width: 667, height: 375 },
    { width: 375, height: 812 },
    { width: 700, height: 900 },
    { width: 1280, height: 600 },
    { width: 1440, height: 900 }
  ]) {
    await page.setViewportSize(viewport);
    const geometry = await page.evaluate(() => {
      const composer = document.querySelector(".composer").getBoundingClientRect();
      const header = document.querySelector(".header").getBoundingClientRect();
      return {
        width: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        composerLeft: composer.left,
        composerRight: composer.right,
        headerLeft: header.left,
        headerRight: header.right,
        composerTop: composer.top,
        composerBottom: composer.bottom,
        viewportHeight: window.innerHeight
      };
    });
    assert(geometry.scrollWidth <= geometry.width + 1 &&
      geometry.composerLeft >= -1 && geometry.composerRight <= geometry.width + 1 &&
      geometry.headerLeft >= -1 && geometry.headerRight <= geometry.width + 1 &&
      geometry.composerTop >= -1 && geometry.composerBottom <= geometry.viewportHeight + 1,
      "Responsive layout overflowed or clipped the composer/header at " + viewport.width + "x" + viewport.height + ": " + JSON.stringify(geometry));
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  const markdownSafety = await page.evaluate(async () => {
    const { renderAssistantMarkdown } = await import("/__test__/markdown-renderer.js");
    const target = document.createElement("div");
    renderAssistantMarkdown(target, '<img src=x onerror="alert(1)">\n\n**safe text**\n\n```html\n<script>alert(1)</script>\n```');
    return { images: target.querySelectorAll("img").length, scripts: target.querySelectorAll("script").length, text: target.textContent };
  });
  assert(markdownSafety.images === 0 && markdownSafety.scripts === 0 && markdownSafety.text.includes("<img") && markdownSafety.text.includes("<script>"),
    "Assistant Markdown must display untrusted HTML as text rather than creating executable elements.");
  assert(!(await page.evaluate(() => window.crossOriginIsolated)),
    "The test server supplied isolation headers; first-visit isolation must come from the service worker.");
  const migratedGpuPreference = await page.evaluate(() => ({
    settings: JSON.parse(localStorage.getItem("jimmyPerformanceSettings") || "{}"),
    migration: localStorage.getItem("jimmyGpuDefaultMigrationV043")
  }));
  assert(migratedGpuPreference.settings.mode === "balanced" &&
    migratedGpuPreference.settings.useGPU === false &&
    migratedGpuPreference.migration === "complete",
    "An existing GPU-enabled preference was not migrated to the CPU-first default exactly once.");
  await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem("jimmyPerformanceSettings") || "{}");
    settings.useGPU = true;
    localStorage.setItem("jimmyPerformanceSettings", JSON.stringify(settings));
  });
  await page.reload({ waitUntil: "networkidle" });
  assert(await page.evaluate(() => JSON.parse(localStorage.getItem("jimmyPerformanceSettings") || "{}").useGPU === true),
    "The one-time GPU migration overwrote a user's later explicit GPU opt-in.");
  await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem("jimmyPerformanceSettings") || "{}");
    settings.useGPU = false;
    localStorage.setItem("jimmyPerformanceSettings", JSON.stringify(settings));
  });
  await page.reload({ waitUntil: "networkidle" });
  assert(!(await page.locator("#gpu-acceleration").isChecked()),
    "The browser test did not return to CPU-only mode after checking that GPU opt-in persists.");
  assert(pageErrors.length === 0,
    "Jimmy should initialize without uncaught browser or console errors: " + pageErrors.join("; "));

  await page.locator("#coding-tab").click();
  assert(await page.locator("#coding-workspace").isVisible() &&
    await page.locator("#downloads-workspace").isHidden(),
    "Coding should continue to switch independently of the model library.");
  const attachmentRequests = [];
  page.on("request", request => {
    const method = request.method(), url = request.url();
    if (method !== "GET" || url.includes("jimmy-attachment-smoke") || url.includes("jimmy-chat-attachment")) {
      attachmentRequests.push({ method, url });
    }
  });
  assert(await page.locator("#coding-attach-button").isVisible(),
    "Coding must expose a local file attachment control.");
  assert(await page.locator("#coding-attach-button").isEnabled(),
    "Coding attachments should be available when no response is generating.");
  await page.evaluate(() => {
    window.__jimmyCodingPickerChangeEvents = 0;
    document.querySelector("#coding-file-picker").addEventListener("change", () => {
      window.__jimmyCodingPickerChangeEvents += 1;
    });
  });
  assert(await page.locator("#coding-file-picker").getAttribute("multiple") !== null,
    "Coding must accept multiple files.");
  await page.locator("#coding-file-picker").setInputFiles({
    name: "jimmy-attachment-smoke.js",
    mimeType: "text/javascript",
    buffer: Buffer.from("let count = 0; count += 1;")
  });
  try {
    await page.locator("#coding-attachments").waitFor({ state: "visible", timeout: 5000 });
  } catch (error) {
    const diagnostics = await page.evaluate(() => ({
      fileCount: document.querySelector("#coding-file-picker").files?.length || 0,
      changeEvents: window.__jimmyCodingPickerChangeEvents || 0,
      listHidden: document.querySelector("#coding-attachments").hidden,
      codingWorkspaceHidden: document.querySelector("#coding-workspace").hidden
    }));
    throw new Error("Coding attachment selection did not render. Diagnostics: " +
      JSON.stringify({ diagnostics, pageErrors }) + ". " + error.message);
  }
  await page.waitForFunction(() => {
    const status = document.querySelector("#coding-attachments .attachment-status")?.textContent || "";
    return /\d+(?:\.\d+)?\s*(?:B|KB|MB)$/.test(status);
  });
  assert((await page.locator("#coding-attachments").innerText()).includes("jimmy-attachment-smoke.js"),
    "Coding did not display the attached local file.");
  assert((await page.locator("#coding-attachments").innerText()).includes("Files stay on this device."),
    "The attachment list must disclose that files stay local.");
  await page.locator("#coding-attachments .attachment-remove").click();
  assert(await page.locator("#coding-attachments").isHidden(),
    "Removing an attachment did not clear the Coding attachment list.");
  assert(attachmentRequests.length === 0,
    "Attaching a local file must not make a network request.");
  assert(Boolean(await page.locator("#coding-input").getAttribute("placeholder")),
    "Coding composer must retain a prompt placeholder.");
  assert(await page.locator("#coding-load-model").count() === 0 &&
    await page.locator("#coding-model-note").count() === 0,
    "Coding must use the shared model toolbar instead of duplicate welcome controls.");
  assert(await page.locator("#coding-settings, #coding-temperature, #coding-auto-continue, #coding-auto-fix, #coding-full-review").count() === 0,
    "The retired Coding Options panel and its controls must not be present.");
  assert((await page.locator(".coding-disclosure").innerText()).includes("Automatic requirement review and correction"),
    "The Coding workspace should explain that review and correction are now automatic.");
  assert(await page.locator("#coding-progress").count() === 1,
    "The Coding workspace should include a live review-status line.");
  await page.evaluate(() => {
    window.__jimmyCodingSubmitEvents = 0;
    document.querySelector("#coding-form").addEventListener("submit", () => { window.__jimmyCodingSubmitEvents += 1; }, true);
  });
  await page.evaluate(() => {
    document.querySelector("#coding-input").disabled = false;
    document.querySelector("#coding-send-button").disabled = false;
  });
  await page.locator("#coding-input").fill("Enter key smoke test");
  await page.locator("#coding-input").press("Enter");
  assert(await page.evaluate(() => window.__jimmyCodingSubmitEvents === 1),
    "Pressing Enter in the Coding composer must submit its form.");
  await page.locator("#chat-tab").click();
  assert(await page.locator("#chat-workspace").isVisible() &&
    await page.locator("#downloads-workspace").isHidden(),
    "Returning to Chat should restore the conversation workspace.");
  assert(await page.locator("#chat-attach-button").isVisible(),
    "Chat must expose a local file attachment control.");
  await page.locator("#chat-file-picker").setInputFiles({
    name: "jimmy-chat-attachment.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("A locally attached note.")
  });
  await page.locator("#chat-attachments").waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const status = document.querySelector("#chat-attachments .attachment-status")?.textContent || "";
    return /\d+(?:\.\d+)?\s*(?:B|KB|MB)$/.test(status);
  });
  assert((await page.locator("#chat-attachments").innerText()).includes("jimmy-chat-attachment.txt"),
    "Chat did not display the attached local file.");
  await page.locator("#chat-attachments .attachment-remove").click();
  assert(await page.locator("#chat-attachments").isHidden(),
    "Removing an attachment did not clear the Chat attachment list.");
  assert(attachmentRequests.length === 0,
    "Attaching files in either workspace must not upload them.");
  const versionLabel = (await page.locator("#app-version").textContent())?.trim();
  assert(versionLabel === appVersion && (await page.title()) === `Jimmy ${appVersion}`,
    "The visible Jimmy version and browser tab title must match the built app version.");
  const infoSection = await page.locator("#app-info").evaluate(element => ({
    inSidebar: Boolean(element.closest(".advanced-settings")),
    text: element.textContent || ""
  }));
  assert(infoSection.inSidebar &&
    infoSection.text.includes("SHA-256 checksums") &&
    infoSection.text.includes("Load a GGUF from your device or use the Download Models workspace."),
    "Model setup instructions and license links must be available in the sidebar information section.");
  const desktopSidebar = await page.evaluate(() => {
    const panel = document.querySelector(".settings-drawer-panel").getBoundingClientRect();
    const workspace = document.querySelector(".app-screen").getBoundingClientRect();
    const toggle = getComputedStyle(document.querySelector("#settings-toggle"));
    return {
      panelLeft: panel.left,
      panelWidth: panel.width,
      workspaceLeft: workspace.left,
      toggleDisplay: toggle.display,
      drawerOpen: document.querySelector("#settings-drawer")?.dataset.open
    };
  });
  assert(desktopSidebar.drawerOpen === "true" &&
    Math.abs(desktopSidebar.panelLeft) < 1 &&
    desktopSidebar.panelWidth >= 250 && desktopSidebar.panelWidth <= 290 &&
    Math.abs(desktopSidebar.workspaceLeft - desktopSidebar.panelWidth) < 1 &&
    desktopSidebar.toggleDisplay === "none",
    "Desktop should keep a persistent left navigation sidebar beside the workspace.");

  await page.locator("#split-view-toggle").click();
  assert(await page.locator("#chat-workspace").isVisible() &&
    await page.locator("#coding-workspace").isVisible() &&
    await page.locator(".app-screen").getAttribute("data-split-view") === "true",
    "Split view should show Chat and Coding side by side.");
  await page.locator("#split-view-toggle").click();
  assert(await page.locator("#chat-workspace").isVisible() && await page.locator("#coding-workspace").isHidden(),
    "Exiting split view should restore the selected workspace.");
  await page.locator("#model-info-details > summary").click();
  assert(await page.locator(".model-info-popover").isVisible(),
    "The header should expose compact model information on demand.");
  await page.locator("#model-info-details > summary").click();

  const themeOptions = await page.locator("#crystal-theme option").evaluateAll(options =>
    options.map(option => ({ value: option.value, label: option.textContent.trim() }))
  );
  const expectedThemes = [
    { value: "quartz", label: "Quartz" }, { value: "amethyst", label: "Amethyst" },
    { value: "sapphire", label: "Sapphire" }, { value: "topaz", label: "Topaz" },
    { value: "emerald", label: "Emerald" }, { value: "ruby", label: "Ruby" }
  ];
  assert(JSON.stringify(themeOptions) === JSON.stringify(expectedThemes), "All six gemstone color themes must remain available.");
  assert(await page.locator("#crystal-theme").inputValue() === "amethyst",
    "New installations must default to the Amethyst theme.");
  assert(await page.locator("#sidebar-settings-content").isHidden(),
    "The essential Settings dropdown should start collapsed.");
  await page.locator("#sidebar-settings-toggle").click();
  assert(await page.locator("#sidebar-settings-content").isVisible() &&
    await page.locator("#sidebar-settings-toggle").getAttribute("aria-expanded") === "true",
    "The Settings section should expand and expose its expanded state.");
  assert(await page.locator("#crystal-theme").isVisible() &&
    await page.locator("#performance-mode").isVisible() &&
    await page.locator("#context-target").isVisible(),
    "Opening Settings should expose the essential Theme, Performance, and Context controls.");
  assert(await page.locator("#context-target").isDisabled() &&
    await page.locator("#context-target").inputValue() === "4096",
    "The context target should remain fixed at 4,096 tokens.");
  assert(await page.locator("#sidebar-settings-content .essential-settings").isVisible() &&
    await page.locator("#sidebar-settings-content .legacy-settings-controls").isHidden(),
    "Advanced legacy controls should stay hidden while essential Settings remain available.");
  const changeModelButton = page.locator("#change-model");
  assert(await changeModelButton.isHidden(), "The secondary model picker action should stay hidden during normal startup.");
  await changeModelButton.evaluate(element => { element.hidden = false; });
  assert(await changeModelButton.isVisible(),
    "The secondary model picker action must become visible when model loading fails or is blocked.");
  await changeModelButton.evaluate(element => { element.hidden = true; });

  const sources = await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".model-catalog-card")];
    return {
      cards: cards.map(card => ({
        links: [...card.querySelectorAll(".model-source-link")].map(link => link.href),
        unavailable: Boolean(card.querySelector(".model-source-unavailable"))
      })),
      licenseLinks: [...document.querySelectorAll(".model-license")].map(link => link.href)
    };
  });
  const expectedModels = [
    "LFM2.5-350M-QAD-Q4_0.gguf",
    "Qwen3-0.6B-Q4_K_M.gguf",
    "MiniCPM5-1B-Q4_K_M.gguf",
    "LFM2.5-1.2B-Thinking-Q4_K_M.gguf",
    "deepseek-coder-1.3b-instruct-Q4_K_M.gguf",
    "Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf",
    "gemma-4-12B-it-Q4_0.gguf"
  ];
  assert(sources.cards.length === expectedModels.length &&
    sources.cards.every((card, index) => {
      const hf = card.links.find(url => new URL(url).hostname === "huggingface.co");
      const gh = card.links.find(url => new URL(url).hostname === "github.com");
      return Boolean(hf && hf.includes(expectedModels[index]) &&
        (index < 6 ? Boolean(gh && gh.includes(expectedModels[index]) && !card.unavailable) : !gh && card.unavailable));
    }),
    "The model library must show all seven Hugging Face models and six GitHub mirrors, with Gemma 4 clearly marked as Hugging Face only.");
  const licenseNames = ["LFM-Open-License-v1.0.txt", "Apache-2.0-LICENSE.txt", "DEEPSEEK-MODEL-LICENSE.txt", "DEEPSEEK-CODE-LICENSE.txt", "SHA256SUMS.txt"];
  assert(licenseNames.every(name => sources.licenseLinks.some(url => url.includes(name))),
    "Model license and checksum links are incomplete.");
  assert(await page.locator(".model-catalog-card").count() === 7 &&
    await page.locator("#load-stage-title").count() === 1 &&
    await page.locator("#progress-text").count() === 1,
    "The model library or redesigned model initialization status is missing.");
  assert(await page.locator("#downloads-tab").isVisible() &&
    await page.locator("#downloads-workspace").isHidden() &&
    await page.locator(".model-card-details[open]").count() === 0,
    "The model library should live in its own workspace and keep model details compact.");
  await page.locator("#downloads-tab").click();
  assert(await page.locator("#downloads-workspace").isVisible() &&
    await page.locator("#chat-workspace").isHidden() &&
    await page.locator(".model-download-panel").isVisible(),
    "Download Models should replace the conversation workspace with the model library.");
  // The persistent desktop sidebar sits beside the workspace and does not cover model cards.
  await page.locator(".model-card-details").first().locator("> summary").click();
  assert(await page.locator(".model-card-details[open]").count() === 1 &&
    await page.locator(".model-card-details").first().locator(".model-source-link").count() >= 1,
    "Expanding one model should reveal its details and download links without expanding every model.");
  const deepSeekCard = page.locator(".model-card-details").filter({ hasText: "DeepSeek-Coder" });
  await deepSeekCard.locator("> summary").click();
  assert((await deepSeekCard.textContent()).includes("additional use restrictions"),
    "The expanded DeepSeek card must disclose its separate model-license restrictions.");

  const themes = [
    { value: "quartz", name: "quartz", accent: "#aebbd0" },
    { value: "amethyst", name: "amethyst", accent: "#a987e8" },
    { value: "sapphire", name: "sapphire", accent: "#5f9af0" },
    { value: "topaz", name: "topaz", accent: "#e4ae55" },
    { value: "emerald", name: "emerald", accent: "#56c58b" },
    { value: "ruby", name: "ruby", accent: "#e96a7e" }
  ];
  for (const theme of themes) {
    await page.locator("#crystal-theme").selectOption(theme.value);
    const active = await page.evaluate(() => ({
      name: document.documentElement.dataset.crystal,
      accent: document.documentElement.style.getPropertyValue("--crystal").trim()
    }));
    assert(active.name === theme.name && active.accent === theme.accent,
      "Selecting " + theme.name + " did not apply its crystal theme.");
  }
  await page.locator("#sidebar-settings-toggle").click();
  assert(await page.locator("#sidebar-settings-content").isHidden() &&
    await page.locator("#settings-drawer").getAttribute("data-open") === "true",
    "The Settings section should collapse while desktop navigation remains visible.");

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.evaluate(() => {
    const now = Date.now();
    localStorage.setItem("jimmySavedChatsV1", JSON.stringify({
      version: 1,
      chats: [
        {
          id: "chat-history-smoke",
          mode: "chat",
          title: "Saved chat smoke test",
          createdAt: now - 2000,
          updatedAt: now - 1000,
          messages: [
            { role: "user", content: "Remember this Chat conversation?" },
            { role: "assistant", content: "This Chat conversation was restored." }
          ]
        },
        {
          id: "coding-history-smoke",
          mode: "coding",
          title: "Saved coding smoke test",
          createdAt: now - 1500,
          updatedAt: now,
          messages: [
            { role: "user", content: "Review this saved function." },
            { role: "assistant", content: "This Coding conversation was restored." }
          ]
        },
        {
          id: "delete-history-smoke",
          mode: "chat",
          title: "Delete this smoke test",
          createdAt: now - 3000,
          updatedAt: now - 2500,
          messages: [{ role: "user", content: "This one should be deleted." }]
        }
      ],
      activeChatIds: { chat: "chat-history-smoke", coding: "coding-history-smoke" }
    }));
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() =>
    (document.querySelector("#messages")?.textContent || "").includes("This Chat conversation was restored.") &&
    (document.querySelector("#coding-messages")?.textContent || "").includes("This Coding conversation was restored.")
  );
  assert(await page.locator("#load-model").isVisible(),
    "Restoring a saved Chat must not hide the controls needed to load its local model again.");
  assert((await page.locator("#messages").innerText()).includes("Remember this Chat conversation?") &&
    (await page.locator("#messages").innerText()).includes("This Chat conversation was restored."),
    "The active Chat transcript was not restored after reload.");
  await page.locator("#coding-tab").click();
  assert((await page.locator("#coding-messages").innerText()).includes("This Coding conversation was restored."),
    "The active Coding transcript was not restored after reload.");
  await page.locator("#chat-tab").click();
  await page.locator("#saved-chat-search").fill("Saved coding smoke test");
  assert(await page.locator("#saved-chat-list .saved-chat-open").count() === 1 &&
    (await page.locator("#saved-chat-list").innerText()).includes("Saved coding smoke test"),
    "Recent conversation search should filter by conversation title.");
  await page.locator("#saved-chat-search").fill("");
  assert(await page.locator("#saved-chat-list .saved-chat-open").count() === 3,
    "Clearing conversation search should restore the full history list.");
  const chatExportDownload = page.waitForEvent("download");
  await page.locator("#export-chat").click();
  const chatDownload = await chatExportDownload;
  assert(chatDownload.suggestedFilename().endsWith(".md"),
    "Chat export should download a Markdown transcript.");
  await page.locator("#coding-tab").click();
  const codingExportDownload = page.waitForEvent("download");
  await page.locator("#export-coding").click();
  const codingDownload = await codingExportDownload;
  assert(codingDownload.suggestedFilename().endsWith(".md"),
    "Coding export should download a Markdown transcript.");
  await page.locator("#chat-tab").click();
  assert(await page.locator("#saved-chat-list .saved-chat-open").count() === 3 &&
    (await page.locator("#saved-chat-list").innerText()).includes("Saved chat smoke test") &&
    (await page.locator("#saved-chat-list").innerText()).includes("Saved coding smoke test"),
    "The saved chat list did not show Chat and Coding histories.");
  await page.locator("#saved-chat-list .saved-chat-open").filter({ hasText: "Saved coding smoke test" }).click();
  assert(!(await page.locator("#coding-workspace").isHidden()) &&
    (await page.locator("#coding-messages").innerText()).includes("This Coding conversation was restored."),
    "Opening a saved Coding chat did not switch to and restore the correct workspace.");
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("#coding-tab").click();
  assert((await page.locator("#coding-messages").innerText()).includes("This Coding conversation was restored."),
    "Opening a saved chat did not persist its active selection.");
  page.once("dialog", dialog => dialog.accept());
  await page.locator('#saved-chat-list button[aria-label="Delete Delete this smoke test"]').click();
  assert(await page.locator("#saved-chat-list .saved-chat-open").count() === 2 &&
    !(await page.locator("#saved-chat-list").innerText()).includes("Delete this smoke test"),
    "Deleting a saved chat did not remove it from local history.");
  await page.locator("#chat-tab").click();
  assert(await page.locator("#settings-drawer").getAttribute("data-open") === "true",
    "The desktop sidebar should remain visible after chat navigation.");
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const isolation = await page.evaluate(() => ({
    isolated: window.crossOriginIsolated,
    sharedArrayBuffer: typeof SharedArrayBuffer === "function"
  }));
  assert(isolation.isolated && isolation.sharedArrayBuffer,
    "Service worker did not establish COOP/COEP isolation without server headers.");
  assert(await page.locator("#crystal-theme").inputValue() === "ruby" &&
    await page.locator("html").getAttribute("data-crystal") === "ruby",
    "The selected gemstone theme was not restored after reload.");

  const desktopComposerGeometry = await page.locator("#chat-form").evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, width: rect.width };
  });
  const desktopWorkspaceGeometry = await page.locator(".app-screen").evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, width: rect.width };
  });
  assert(Math.abs(desktopWorkspaceGeometry.left - 270) < 2 &&
    desktopComposerGeometry.left >= desktopWorkspaceGeometry.left,
    "The desktop sidebar must reserve space rather than overlaying the conversation.");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForFunction(() => {
    const header = document.querySelector(".header")?.getBoundingClientRect();
    const panel = document.querySelector(".settings-drawer-panel")?.getBoundingClientRect();
    return document.querySelector("#settings-drawer")?.dataset.open === "false" &&
      header && panel && Math.abs(panel.top - header.bottom) < 1 &&
      Math.abs(panel.bottom - innerHeight) < 1;
  });
  const closedMobileComposer = await page.locator("#chat-form").evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, width: rect.width };
  });
  await page.locator("#settings-toggle").click();
  await page.waitForFunction(() => {
    const header = document.querySelector(".header")?.getBoundingClientRect();
    const panel = document.querySelector(".settings-drawer-panel")?.getBoundingClientRect();
    return document.querySelector("#settings-drawer")?.dataset.open === "true" &&
      header && panel && Math.abs(panel.left) < 1 &&
      panel.right <= document.documentElement.clientWidth &&
      Math.abs(panel.top - header.bottom) < 1 &&
      Math.abs(panel.bottom - innerHeight) < 1;
  });
  const mobileDrawerGeometry = await page.evaluate(() => {
    const panel = document.querySelector(".settings-drawer-panel").getBoundingClientRect();
    const header = document.querySelector(".header").getBoundingClientRect();
    const composer = document.querySelector("#chat-form").getBoundingClientRect();
    return {
      panelLeft: panel.left,
      panelRight: panel.right,
      headerBottom: header.bottom,
      panelTop: panel.top,
      composerLeft: composer.left,
      composerRight: composer.right,
      composerWidth: composer.width,
      viewport: document.documentElement.clientWidth
    };
  });
  assert(Math.abs(mobileDrawerGeometry.panelLeft) < 1 &&
    Math.abs(mobileDrawerGeometry.panelTop - mobileDrawerGeometry.headerBottom) < 1 &&
    mobileDrawerGeometry.panelRight <= mobileDrawerGeometry.viewport &&
    Math.abs(mobileDrawerGeometry.composerLeft - closedMobileComposer.left) < 1 &&
    Math.abs(mobileDrawerGeometry.composerRight - closedMobileComposer.right) < 1 &&
    Math.abs(mobileDrawerGeometry.composerWidth - closedMobileComposer.width) < 1 &&
    mobileDrawerGeometry.composerLeft < mobileDrawerGeometry.panelRight,
    "The mobile overlay drawer must track the wrapped header without moving or resizing the intentionally inset composer.");
  await page.locator("#sidebar-split-view").click();
  const mobileSplitGeometry = await page.locator(".app-screen").evaluate(element => ({
    active: element.dataset.splitView === "true",
    columns: getComputedStyle(element).gridTemplateColumns.split(" ").length
  }));
  assert(mobileSplitGeometry.active && mobileSplitGeometry.columns === 1 &&
    await page.locator("#chat-workspace").isVisible() &&
    await page.locator("#coding-workspace").isVisible(),
    "Mobile split view should stack Chat and Coding without horizontal overflow.");
  await page.locator("#sidebar-split-view").click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForFunction(() => {
    const header = document.querySelector(".header")?.getBoundingClientRect();
    const panel = document.querySelector(".settings-drawer-panel")?.getBoundingClientRect();
    return header && panel && Math.abs(panel.top - header.bottom) < 1;
  });

  await page.locator("#sidebar-settings-toggle").click();
  const diagnosticsSettingsGroup = page.locator(".settings-group").filter({ hasText: "Optional troubleshooting" });
  await diagnosticsSettingsGroup.locator("summary").click();
  await page.locator(".advanced-settings").evaluate(element => { element.scrollTop = element.scrollHeight; });
  await page.locator('label[for="runtime-diagnostics-toggle"]').waitFor({ state: "visible" });
  const consentDisclosure = await page.locator(".diagnostics-consent").textContent();
  const disclosureText = (consentDisclosure || "").toLowerCase();
  assert(disclosureText.includes("records the model preset, active sampling settings") &&
    disclosureText.includes("per-request timing and token usage") &&
    disclosureText.includes("stream metadata") &&
    disclosureText.includes("coding test/review results") &&
    disclosureText.includes("safe error categories") &&
    disclosureText.includes("reasoning text is never stored") &&
    disclosureText.includes("browser capability details") &&
    disclosureText.includes("cpu thread counts") &&
    disclosureText.includes("device settings or ids") &&
    disclosureText.includes("raw error messages") &&
    disclosureText.includes("diagnostics stay in this browser") &&
    disclosureText.includes("nothing is sent"),
    "The inline diagnostics disclosure does not describe the detailed local data collection and privacy limits.");

  let diagnosticsPromptShown = false;
  const diagnosticsPromptHandler = async dialog => {
    diagnosticsPromptShown = true;
    await dialog.dismiss();
  };
  page.on("dialog", diagnosticsPromptHandler);
  await page.evaluate(() => {
    const toggle = document.querySelector("#runtime-diagnostics-toggle");
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const diagnosticsPanelState = await page.evaluate(() => ({
    checked: document.querySelector("#runtime-diagnostics-toggle")?.checked,
    panelHidden: document.querySelector("#runtime-diagnostics-panel")?.hidden,
    logPresent: Boolean(document.querySelector("#diagnostic-log"))
  }));
  assert(diagnosticsPanelState.checked && diagnosticsPanelState.panelHidden === false,
    "Diagnostics change handler did not open its panel: " + JSON.stringify({ diagnosticsPanelState, pageErrors }));
  page.off("dialog", diagnosticsPromptHandler);
  assert(!diagnosticsPromptShown, "Enabling diagnostics unexpectedly opened a confirmation prompt.");
  assert(await page.locator("#runtime-diagnostics-toggle").isChecked() &&
    !(await page.locator("#runtime-diagnostics-panel").isHidden()),
    "Unified diagnostics panel did not open after opting in.");

  const startupDiagnostics = await page.locator("#diagnostic-log").textContent();
  assert(startupDiagnostics?.includes("Jimmy startup") &&
    !startupDiagnostics.includes("Startup environment") &&
    !startupDiagnostics.includes("Startup runtime configuration"),
    "Startup diagnostics were not added to the shared diagnostics log.");
  assert(await page.evaluate(() => localStorage.getItem("jimmyRuntimeDiagnosticsEnabled") === "true"),
    "The diagnostics opt-in preference was not saved in the browser.");

  const appearanceSettingsGroup = page.locator(".settings-group").filter({ hasText: "Appearance" });
  if (!(await appearanceSettingsGroup.evaluate(element => element.open))) {
    await appearanceSettingsGroup.locator("summary").click();
  }
  const performanceSettingsGroup = page.locator("#performance-settings-group");
  if (!(await performanceSettingsGroup.evaluate(element => element.open))) {
    await performanceSettingsGroup.locator("summary").click();
  }
  const contextSettingsGroup = page.locator(".settings-group").filter({ hasText: "Runtime limit" });
  await contextSettingsGroup.locator("summary").click();
  await page.locator("#context-target").selectOption("4096");
  assert(JSON.parse(await page.evaluate(() => localStorage.getItem("jimmyPerformanceSettings"))).contextTarget === 4096,
    "The context target should persist when changed.");
  await page.locator("#context-target").selectOption("4096");
  const systemPromptsGroup = page.locator(".settings-group").filter({ hasText: "Customize Jimmy" });
  await systemPromptsGroup.locator("summary").click();
  const originalChatPrompt = await page.locator("#chat-system-prompt").inputValue();
  const originalCodingPrompt = await page.locator("#coding-system-prompt").inputValue();
  await page.locator("#chat-system-prompt").fill("Temporary browser test chat prompt.");
  await page.locator("#coding-system-prompt").fill("Temporary browser test coding prompt.");
  await page.locator("#save-system-prompts").click();
  assert(await page.evaluate(() =>
    localStorage.getItem("jimmyChatSystemPrompt") === "Temporary browser test chat prompt." &&
    localStorage.getItem("jimmyCodingSystemPrompt") === "Temporary browser test coding prompt."
  ), "Custom system prompts should be saved locally.");
  await page.locator("#chat-system-prompt").fill(originalChatPrompt);
  await page.locator("#coding-system-prompt").fill(originalCodingPrompt);
  await page.locator("#save-system-prompts").click();
  const developerSettingsGroup = page.locator(".settings-group").filter({ hasText: "Technical model details" });
  await developerSettingsGroup.locator("summary").click();
  await page.locator(".advanced-settings").evaluate(element => { element.scrollTop = element.scrollHeight; });
  await page.locator('label[for="developer-mode-toggle"] .diagnostics-switch').click();
  assert(await page.locator("#developer-mode-toggle").isChecked() &&
    await page.locator("#developer-mode-panel").isVisible() &&
    await page.evaluate(() => localStorage.getItem("jimmyDeveloperModeEnabled") === "true"),
    "Developer Mode should reveal technical details and persist its preference.");
  await page.locator('label[for="developer-mode-toggle"]').click({ force: true });
  assert(!(await page.locator("#developer-mode-toggle").isChecked()),
    "Developer Mode should be switchable off again.");
  const modeBeforeThemeChange = (await page.locator("#performance-summary").textContent()) || "";
  await page.locator("#crystal-theme").selectOption("quartz");
  const modeAfterThemeChange = (await page.locator("#performance-summary").textContent()) || "";
  assert(modeBeforeThemeChange === modeAfterThemeChange,
    "Changing gemstone colors must not change performance mode.");
  await page.locator("#performance-mode").selectOption("conservative");
  const conservative = (await page.locator("#performance-summary").textContent()) || "";
  assert(conservative === "Conservative mode",
    "Conservative mode must be selected without exposing detailed runtime settings in the normal UI.");
  await page.locator("#performance-mode").selectOption("performance");
  const performance = (await page.locator("#performance-summary").textContent()) || "";
  assert(performance === "Performance mode",
    "Performance mode must be selected without exposing detailed runtime settings in the normal UI.");

  await page.locator("#sidebar-settings-toggle").click();
  await page.waitForFunction(() => document.querySelector("#sidebar-settings-content")?.hidden === true);

  let unexpectedDialog = "";
  page.on("dialog", async dialog => { unexpectedDialog = dialog.message(); await dialog.dismiss(); });
  await page.locator("#model-picker").setInputFiles({
    name: "worker-smoke-test.gguf", mimeType: "application/octet-stream", buffer: Buffer.from("GGUF")
  });
  // The smoke test intentionally uses a truncated GGUF. Bound the app's
  // production 10-minute model deadline to a short test-only deadline so a
  // broken worker cannot stall CI for ten minutes. This affects only the
  // deliberately malformed model probe at the end of this test.
  await page.evaluate(() => {
    const nativeSetTimeout = window.setTimeout;
    window.__jimmyRestoreSetTimeout = () => {
      window.setTimeout = nativeSetTimeout;
      delete window.__jimmyRestoreSetTimeout;
    };
    window.setTimeout = (callback, delay, ...args) =>
      nativeSetTimeout(callback, Number(delay) > 1000 ? 1000 : delay, ...args);
  });
  // Selecting a valid model should begin preflight/loading without a second click.
  const runtimeHandoffState = await page.waitForFunction(() => {
    const log = document.querySelector("#diagnostic-log")?.textContent || "";
    return log.includes("Runtime handoff") || log.includes("Load failed");
  }, null, { timeout: 30000 }).then(() => null).catch(async error => ({
    ...(await page.evaluate(() => ({
      status: document.querySelector("#status")?.textContent || "",
      loadButton: document.querySelector("#load-model")?.textContent || "",
      loadProgress: document.querySelector("#load-progress")?.textContent || "",
      modelNote: document.querySelector("#model-note")?.textContent || "",
      diagnostics: document.querySelector("#diagnostic-log")?.textContent || ""
    }))),
    timeout: error.message
  }));
  assert(!runtimeHandoffState,
    "Selecting the malformed model did not reach runtime handoff or a terminal load failure: " +
    JSON.stringify(runtimeHandoffState));
  const loadFailureState = await page.waitForFunction(() => {
    const log = document.querySelector("#diagnostic-log")?.textContent || "";
    const status = document.querySelector("#status")?.textContent || "";
    return log.includes("Load failed") || status.includes("Model unavailable");
  }, null, { timeout: 10000 }).then(() => null).catch(async error => ({
    ...(await page.evaluate(() => ({
      status: document.querySelector("#status")?.textContent || "",
      loadButton: document.querySelector("#load-model")?.textContent || "",
      loadProgress: document.querySelector("#load-progress")?.textContent || "",
      diagnostics: document.querySelector("#diagnostic-log")?.textContent || ""
    }))),
    timeout: error.message
  }));
  await page.evaluate(() => window.__jimmyRestoreSetTimeout?.());
  assert(!loadFailureState,
    "Malformed model loading did not reach a terminal failure state: " + JSON.stringify(loadFailureState));
  assert(!unexpectedDialog, "Loading diagnostics requested separate consent instead of using the Settings toggle.");
  assert((await page.locator("#status").textContent()).includes("Model unavailable"),
    "A malformed test model did not reach the expected failed-load state.");
  assert((await page.locator("#load-model").textContent()).includes("Try loading again") ||
    (await page.locator("#load-model").textContent()).includes("Reload page"),
    "Failed model loading did not restore a retry or safe-reload action.");

  const diagnostics = await page.locator("#diagnostic-log").textContent();
  const gpuAdapterRequests = await page.evaluate(() => window.__jimmyGpuAdapterRequests);
  assert(!(await page.locator("#gpu-acceleration").isChecked()) &&
    gpuAdapterRequests === 0 &&
    !diagnostics?.includes("WebGPU adapter"),
    "CPU-only default unexpectedly requested a WebGPU adapter or recorded its availability.");
  assert(!(await page.locator("#runtime-diagnostics-panel").evaluate(element => element.hidden)), "Loading diagnostics should remain enabled in the collapsed Settings section.");
  assert(!diagnostics?.includes("worker-smoke-test.gguf") && !diagnostics?.includes("Mozilla/") &&
    !diagnostics?.includes("hardwareConcurrency") && !diagnostics?.includes("deviceMemory") &&
    !diagnostics?.includes("modelName") && !diagnostics?.includes("modelBytes"),
    "Diagnostics exposed a model filename or raw device identifier.");
  assert(!diagnostics.includes("WebGPU adapter") &&
    !diagnostics.includes("crossOriginIsolated") &&
    !diagnostics.includes("Performance profile and runtime configuration") &&
    !diagnostics.includes("n_threads") &&
    diagnostics.includes("Wllama constructor") && diagnostics.includes("Runtime handoff"),
    "Loading diagnostics must retain useful load stages without exposing browser or CPU configuration. Captured log: " + diagnostics);
  assert(diagnostics.includes("Wllama worker error event") &&
    !diagnostics.includes("gguf_init_from_reader") &&
    !diagnostics.includes("llama_model_load"),
    "Wllama worker diagnostics must retain only the error category, not arbitrary logger text.");

  await page.locator("#change-model").waitFor({ state: "visible" });
  const replacementPicker = page.waitForEvent("filechooser");
  await page.locator("#change-model").click();
  await replacementPicker;
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#welcome").waitFor({ state: "visible", timeout: 15000 });
  const offline = await page.evaluate(async () => ({
    controller: Boolean(navigator.serviceWorker.controller),
    isolated: window.crossOriginIsolated,
    iconLoaded: await fetch("./jimmy-icon-512.png").then(response => response.ok)
  }));
  assert(offline.controller && offline.isolated && offline.iconLoaded, "Offline PWA shell verification failed.");
  const persistedDiagnostics = await page.evaluate(() => ({
    enabled: document.querySelector("#runtime-diagnostics-toggle")?.checked,
    panelVisible: !document.querySelector("#runtime-diagnostics-panel")?.hidden,
    log: document.querySelector("#diagnostic-log")?.textContent || ""
  }));
  assert(persistedDiagnostics.enabled && persistedDiagnostics.panelVisible &&
    persistedDiagnostics.log.includes("Jimmy startup"),
    "A saved diagnostics opt-in did not automatically collect startup diagnostics after reload.");
  assert(pageErrors.length === 0, "Browser page errors: " + pageErrors.join(" | "));
  console.log("PWA browser smoke test passed.");
  console.log("Verified Chat, Coding, and Download Models workspace switching, the toolbar model-loading action, local file attachments without network uploads, first visit without server headers, service-worker isolation, full-width drawer header, persistent startup diagnostics, gemstone themes, model-specific budgets, prompt budgeting, scroll behavior, GPU fallback, worker startup, and offline reload.");
  console.log("The worker smoke test uses a truncated GGUF intentionally; model parsing is expected to fail.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
