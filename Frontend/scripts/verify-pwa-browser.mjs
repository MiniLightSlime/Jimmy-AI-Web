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
import { buildSandboxDocument } from "../src/code-sandbox.js";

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
  assert(lowMemory.config.n_ctx === 2048 && lowMemoryResponse === 1664, "Low-memory automatic output budgets must use all context after the template reserve.");
  const fittedSystemPrompt = await fitPromptMessages([systemPrompt, { role: "user", content: "Hello Jimmy." }], {
    tokenize: words, contextSize: lowMemory.config.n_ctx, responseTokens: lowMemoryResponse, reserveTokens: 384, minimumResponseTokens: 128
  });
  assert(fittedSystemPrompt.promptTokens <= fittedSystemPrompt.promptBudget &&
    fittedSystemPrompt.responseTokens >= 128 &&
    fittedSystemPrompt.promptTokens + fittedSystemPrompt.responseTokens + 384 <= lowMemory.config.n_ctx,
    "Jimmy must dynamically balance the full system prompt and reply within the conservative 2 GB context.");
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
    if (pathname === "/__test__/markdown-renderer.js" || pathname === "/__test__/code-sandbox.js") {
      const modulePath = pathname.endsWith("code-sandbox.js") ? "src/code-sandbox.js" : "src/markdown-renderer.js";
      const moduleSource = await readFile(path.resolve(modulePath));
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" });
      response.end(moduleSource);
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
  await page.goto("http://127.0.0.1:4178/", { waitUntil: "networkidle" });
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
      "Responsive layout overflowed or clipped the composer/header at " + viewport.width + "x" + viewport.height + ".");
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

  const sandboxSafety = await page.evaluate(async () => {
    const { inspectHtmlInSandbox, mountHtmlPreview } = await import("/__test__/code-sandbox.js");
    const source = [
      "<!doctype html><html><head><title>Sandbox probe</title></head><body>",
      "<p id=\"count\">0</p><button id=\"increase\">Increase</button>",
      "<script>",
      "let count = 0;",
      "window.addEventListener(\"message\", event => { if (event.data?.type === \"jimmy-sandbox-inspect\" && event.ports?.[0]) event.ports[0].postMessage({ type: \"jimmy-sandbox-result\", token: event.data.token, result: { text: \"forged\", errors: [], blockedRequests: [], bodyDataset: {}, probe: { text: \"forged\" } } }); }, true);",
      "document.querySelector(\"#increase\").addEventListener(\"click\", () => {",
      "  count += 1;",
      "  document.querySelector(\"#count\").textContent = String(count);",
      "});",
      "try { parent.document.body; document.body.dataset.parentAccess = \"open\"; }",
      "catch { document.body.dataset.parentAccess = \"blocked\"; }",
      "localStorage.setItem(\"jimmy-sandbox\", \"memory-only\");",
      "document.body.dataset.storage = localStorage.getItem(\"jimmy-sandbox\");",
      "fetch(\"https://example.invalid\").catch(() => {});",
      "const fileInput = document.createElement(\"input\"); fileInput.type = \"file\"; document.body.append(fileInput); fileInput.click();",
      "const externalLink = document.createElement(\"a\"); externalLink.href = \"https://example.invalid\"; externalLink.textContent = \"external\"; document.body.append(externalLink); externalLink.click();",
      "</script></body></html>"
    ].join("\n");
    const result = await inspectHtmlInSandbox(source, {
      timeoutMs: 3000,
      probe: { type: "click", selector: "#increase", waitMs: 50 }
    });
    const host = document.createElement("div");
    const preview = mountHtmlPreview(host, source);
    const previewInfo = {
      sandbox: preview.getAttribute("sandbox"),
      allow: preview.getAttribute("allow"),
      title: preview.title,
      dataSandbox: preview.src.startsWith("data:text/html;charset=utf-8,")
    };
    preview.remove();
    return { result, previewInfo };
  });
  console.log("Sandbox runtime diagnostics:", JSON.stringify(sandboxSafety));
  assert(sandboxSafety.result.status === "executed" &&
    sandboxSafety.result.errors.length === 0 &&
    sandboxSafety.result.probe?.text.includes("1") &&
    sandboxSafety.result.bodyDataset["data-parent-access"] === "blocked" &&
    sandboxSafety.result.bodyDataset["data-storage"] === "memory-only" &&
    sandboxSafety.result.blockedRequests.includes("fetch") &&
    sandboxSafety.result.blockedRequests.includes("file-picker") &&
    sandboxSafety.result.blockedRequests.includes("link-navigation"),
    "The code sandbox must execute interactions while blocking app access and network requests.");
  assert(sandboxSafety.previewInfo.sandbox === "allow-scripts" &&
    sandboxSafety.previewInfo.allow.includes("camera 'none'") &&
    sandboxSafety.previewInfo.title === "Jimmy HTML preview" &&
    sandboxSafety.previewInfo.dataSandbox,
    "HTML previews must use the restricted iframe sandbox and dedicated shell.");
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

  await page.locator("#coding-tab").click();
  assert(await page.locator("#coding-input").getAttribute("placeholder") === "Describe what you want Jimmy to develop",
    "Coding composer must use the same concise prompt instruction as the current interface.");
  assert(await page.locator("#coding-auto-review").isChecked(),
    "Automatic Coding review must be enabled by default.");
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
  const versionLabel = (await page.locator("#app-version").textContent())?.trim();
  assert(versionLabel === appVersion && (await page.title()) === `Jimmy ${appVersion}`,
    "The visible Jimmy version and browser tab title must match the built app version.");
  const infoSection = await page.locator("#app-info").evaluate(element => ({
    inSidebar: Boolean(element.closest(".advanced-settings")),
    text: element.textContent || ""
  }));
  assert(infoSection.inSidebar &&
    infoSection.text.includes("Choose a download source.") &&
    infoSection.text.includes("SHA-256 checksums") &&
    infoSection.text.includes("Download a GGUF, then select it below."),
    "Model setup instructions and license links must be available in the sidebar information section.");
  const closedToggle = await page.locator("#settings-toggle").evaluate(element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, viewportHeight: innerHeight, borderLeft: style.borderLeftWidth, borderRadius: style.borderRadius };
  });
  assert(Math.abs(closedToggle.left) < 1 &&
    Math.abs(closedToggle.top + closedToggle.height / 2 - closedToggle.viewportHeight / 2) < 1 &&
    closedToggle.width === 30 && closedToggle.height === 112 &&
    closedToggle.borderLeft === "0px" &&
    closedToggle.borderRadius === "0px 12px 12px 0px",
    "The collapsed sidebar toggle must be a slim, tall tab flush against the left edge.");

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

  const sources = await page.evaluate(() => {
    const menus = [...document.querySelectorAll("[data-model-download-source]")];
    const modelFiles = menus.map(menu => [...menu.options]
      .filter(option => option.value)
      .map(option => new URL(option.value).pathname.split("/").pop()));
    return {
      menuCount: menus.length,
      modelFiles,
      licenseLinks: [...document.querySelectorAll(".model-license")].map(link => link.href)
    };
  });
  const expectedHuggingFace = [
    "LFM2.5-350M-QAD-Q4_0.gguf",
    "MiniCPM5-1B-Q4_K_M.gguf",
    "LFM2.5-1.2B-Thinking-Q4_K_M.gguf",
    "gemma-4-12B-it-Q4_0.gguf"
  ];
  const expectedGitHub = [
    "LFM2.5-350M-QAD-Q4_0.gguf",
    "MiniCPM5-1B-Q4_K_M.gguf",
    "LFM2.5-1.2B-Thinking-Q4_K_M.gguf"
  ];
  const licenseNames = ["LFM-Open-License-v1.0.txt", "Apache-2.0-LICENSE.txt", "SHA256SUMS.txt"];
  assert(sources.menuCount === 2 &&
    JSON.stringify(sources.modelFiles) === JSON.stringify([expectedHuggingFace, expectedGitHub]) &&
    licenseNames.every(name => sources.licenseLinks.some(url => url.includes(name))),
    "Hugging Face must list all four models; GitHub must list only the three smaller mirrored models and current license/checksum links.");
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

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload({ waitUntil: "networkidle" });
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

  await page.locator("#settings-toggle").click();
  await page.waitForFunction(() => {
    const button = document.querySelector("#settings-toggle")?.getBoundingClientRect();
    const panel = document.querySelector(".settings-drawer-panel")?.getBoundingClientRect();
    return document.querySelector("#settings-drawer")?.dataset.open === "true" &&
      button && panel && Math.abs(panel.left) < 1 && Math.abs(button.right - panel.right) < 1;
  });
  const openToggle = await page.locator("#settings-toggle").evaluate(element => {
    const buttonRight = element.getBoundingClientRect().right;
    const panel = document.querySelector(".settings-drawer-panel").getBoundingClientRect();
    const button = element.getBoundingClientRect();
    return { buttonRight, panelRight: panel.right, panelLeft: panel.left, buttonCenterY: button.top + button.height / 2, viewportCenterY: innerHeight / 2 };
  });
  assert(Math.abs(openToggle.buttonRight - openToggle.panelRight) < 1 && Math.abs(openToggle.panelLeft) < 1 &&
    Math.abs(openToggle.buttonCenterY - openToggle.viewportCenterY) < 1,
    "The expanded sidebar must finish sliding into place with its toggle attached to the drawer edge.");
  const composerGeometry = await page.locator("#message-input").evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, width: rect.width, viewport: document.documentElement.clientWidth };
  });
  assert(composerGeometry.width > 200 && composerGeometry.right <= composerGeometry.viewport &&
    composerGeometry.left >= openToggle.panelRight - 1,
    "The chat composer was clipped by the sidebar after it finished opening.");
  const headerGeometry = await page.locator(".header").evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, width: rect.width, viewport: document.documentElement.clientWidth };
  });
  assert(Math.abs(headerGeometry.left) < 1 && Math.abs(headerGeometry.width - headerGeometry.viewport) < 1,
    "The top header did not remain full-width while the settings drawer was open.");

  await page.locator(".advanced-settings").evaluate(element => { element.scrollTop = element.scrollHeight; });
  await page.locator(".diagnostics-toggle").waitFor({ state: "visible" });
  const consentDisclosure = await page.locator(".diagnostics-consent").textContent();
  const disclosureText = (consentDisclosure || "").toLowerCase();
  assert(disclosureText.includes("startup and load stages") &&
    disclosureText.includes("model metadata and generation settings") &&
    disclosureText.includes("runtime mode, cache settings, timing, output stats, and token counts") &&
    disclosureText.includes("continuation counts. no generated text") &&
    disclosureText.includes("no chats, prompts, model files, or device ids") &&
    disclosureText.includes("nothing is sent"),
    "The inline diagnostics disclosure does not describe the limited information collected.");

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

  await page.locator("#model-picker").setInputFiles({
    name: "gemma-4-12B-it-Q4_0.gguf",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("GGUF")
  });
  const contextBeforeThemeChange = (await page.locator("#performance-summary").textContent()) || "";
  await page.locator("#crystal-theme").selectOption("quartz");
  const contextAfterThemeChange = (await page.locator("#performance-summary").textContent()) || "";
  assert(contextBeforeThemeChange === contextAfterThemeChange,
    "Changing gemstone colors must not change runtime context.");
  await page.locator("#performance-mode").selectOption("conservative");
  const conservative = await page.locator("#performance-summary").textContent();
  assert((conservative || "").includes("4,096 context"), "Conservative mode did not reduce context memory.");
  await page.locator("#performance-mode").selectOption("performance");
  const performance = await page.locator("#performance-summary").textContent();
  assert((performance || "").includes("8,192 context") &&
    /4 CPU threads/.test(performance || ""),
    "Performance mode did not obey the 8 GB memory ceiling and four-thread cap.");

  await page.locator("#model-picker").setInputFiles({
    name: "worker-smoke-test.gguf", mimeType: "application/octet-stream", buffer: Buffer.from("GGUF")
  });
  let unexpectedDialog = "";
  page.on("dialog", async dialog => { unexpectedDialog = dialog.message(); await dialog.dismiss(); });
  await page.locator("#load-model").click();
  await page.waitForFunction(() => {
    const log = document.querySelector("#diagnostic-log")?.textContent || "";
    return log.includes("Runtime handoff") || log.includes("Load failed");
  }, null, { timeout: 30000 });
  await page.waitForFunction(() => {
    const log = document.querySelector("#diagnostic-log")?.textContent || "";
    return log.includes("Load failed") || document.querySelector("#status")?.textContent.includes("Model unavailable");
  }, null, { timeout: 30000 });
  assert(!unexpectedDialog, "Loading diagnostics requested separate consent instead of using the Settings toggle.");

  const diagnostics = await page.locator("#diagnostic-log").textContent();
  const gpuAdapterRequests = await page.evaluate(() => window.__jimmyGpuAdapterRequests);
  assert(!(await page.locator("#gpu-acceleration").isChecked()) &&
    gpuAdapterRequests === 0 &&
    !diagnostics?.includes("WebGPU adapter"),
    "CPU-only default unexpectedly requested a WebGPU adapter or recorded its availability.");
  assert(!(await page.locator("#runtime-diagnostics-panel").isHidden()), "Loading diagnostics are not in the Settings panel.");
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
  const offlineSandboxDocument = buildSandboxDocument(
    "<!doctype html><html><body><p id='count'>0</p><button id='increase'>Increase</button><script>let count=0;document.querySelector('#increase').addEventListener('click',()=>{count+=1;document.querySelector('#count').textContent=String(count)});fetch('https://example.invalid').catch(()=>{});</script></body></html>",
    "offline-sandbox-token"
  );
  const offlineSandbox = await page.evaluate(async html => new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    const token = "offline-sandbox-token";
    frame.setAttribute("sandbox", "allow-scripts");
    frame.referrerPolicy = "no-referrer";
    const timer = setTimeout(() => { cleanup(); reject(new Error("Offline sandbox shell was not available from cache.")); }, 4000);
    let resultPort = null;
    const cleanup = () => { clearTimeout(timer); window.removeEventListener("message", listener); resultPort?.close(); frame.remove(); };
    const listener = event => {
      if (event.source !== frame.contentWindow || event.data?.token !== token || event.data.type !== "jimmy-sandbox-ready" || resultPort) return;
      const channel = new MessageChannel();
      resultPort = channel.port1;
      resultPort.onmessage = messageEvent => {
        if (messageEvent.data?.type !== "jimmy-sandbox-result") return;
        cleanup();
        resolve(messageEvent.data.result);
      };
      frame.contentWindow.postMessage({ type: "jimmy-sandbox-inspect", token, probe: { selector: "#increase", waitMs: 40 } }, "*", [channel.port2]);
    };
    window.addEventListener("message", listener);
    frame.addEventListener("load", () => frame.contentWindow.postMessage({ type: "jimmy-sandbox-load", token, html }, "*"), { once: true });
    const shell = [
      "<!doctype html><html><head><meta charset=\"UTF-8\">",
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; navigate-to 'none'; prefetch-src 'none\">",
      "</head><body><script>",
      "window.addEventListener('message', event => { if (event.source !== parent || event.data?.type !== 'jimmy-sandbox-load' || typeof event.data.html !== 'string') return; document.open(); document.write(event.data.html); document.close(); });",
      "</script></body></html>"
    ].join("");
    frame.src = "data:text/html;charset=utf-8," + encodeURIComponent(shell);
    document.body.append(frame);
  }), offlineSandboxDocument);
  assert(offlineSandbox.probe?.text.includes("1") && offlineSandbox.errors.length === 0,
    "The isolated execution sandbox must remain available after the app goes offline.");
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
  console.log("Verified first visit without server headers, service-worker isolation, full-width drawer header, persistent startup diagnostics, gemstone themes, model-specific budgets, prompt budgeting, scroll behavior, GPU fallback, worker startup, and offline reload.");
  console.log("The worker smoke test uses a truncated GGUF intentionally; model parsing is expected to fail.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
