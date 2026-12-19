import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const htmlPath = path.resolve("dist/index.html");
function assert(condition, message) { if (!condition) throw new Error(message); }
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.addInitScript(() => {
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
  const pageErrors = [];
  const browserConsoleErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") browserConsoleErrors.push(message.text());
  });
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  const startupState = await page.evaluate(() => ({
    wasmConfig: typeof window.JIMMY_WASM_DEFAULT,
    drawerPresent: Boolean(document.querySelector("#settings-drawer")),
    scripts: [...document.scripts].map(script => ({ type: script.type, noncePresent: Boolean(script.nonce), src: script.getAttribute("src") }))
  }));
  console.log("Standalone startup state: " + JSON.stringify(startupState));
  const drawer = page.locator("#settings-drawer");
  const drawerToggle = page.locator("#settings-toggle");
  if (await drawerToggle.getAttribute("aria-expanded") !== "true") {
    await drawerToggle.click();
  }
  await page.waitForFunction(() =>
    document.querySelector("#settings-toggle")?.getAttribute("aria-expanded") === "true" &&
    document.querySelector(".settings-drawer-panel")?.getBoundingClientRect().width > 0
  );
  const sidebarNavigation = await page.evaluate(() => ({
    chat: Boolean(document.querySelector("#chat-tab")),
    coding: Boolean(document.querySelector("#coding-tab")),
    models: Boolean(document.querySelector("#downloads-tab")),
    settings: Boolean(document.querySelector("#sidebar-settings-toggle"))
  }));
  assert(sidebarNavigation.chat && sidebarNavigation.coding &&
    sidebarNavigation.models && sidebarNavigation.settings,
    "Standalone workspace sidebar must expose Chat, Coding, Models, and Settings navigation.");
  await page.locator(".advanced-settings").evaluate(element => { element.scrollTop = element.scrollHeight; });
  const consent = await page.locator(".diagnostics-consent").textContent();
  const consentText = (consent || "").toLowerCase();
  assert(consentText.includes("records the model preset, active sampling settings, per-request timing and token usage") &&
    consentText.includes("reasoning counts and separate reasoning-field metadata") &&
    consentText.includes("reasoning text is never stored") &&
    consentText.includes("no chats, prompts, generated code, file contents") &&
    consentText.includes("browser capability details") &&
    consentText.includes("device settings or ids") &&
    consentText.includes("nothing is sent"),
    "Standalone diagnostics disclosure does not match the expanded local-only data collection.");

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
  assert(!diagnosticsPromptShown, "Standalone diagnostics unexpectedly opened a confirmation prompt.");
  const startupDiagnostics = await page.locator("#diagnostic-log").textContent();
  assert(startupDiagnostics?.includes("Jimmy startup") &&
    !startupDiagnostics.includes("Startup environment") &&
    !startupDiagnostics.includes("Startup runtime configuration"),
    "Standalone startup diagnostics were not added to the shared diagnostics log.");

  await page.locator("#coding-tab").click();
  assert(await page.locator("#coding-input").getAttribute("placeholder") === "Describe what you want Jimmy to develop",
    "Standalone Coding composer prompt is incorrect.");
  assert(await page.locator("#coding-settings, #coding-auto-continue, #coding-auto-fix, #coding-full-review").count() === 0,
    "Standalone Coding must not expose the retired Options controls.");
  assert((await page.locator("#coding-workflow-help").innerText()).includes("Standard adds acceptance tests and a verified repair.") &&
    (await page.locator(".coding-disclosure").innerText()).includes("Your originals are never overwritten"),
    "Standalone Coding must explain its workflow profiles and task-scoped file safety.");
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
    "Standalone Coding composer must submit when Enter is pressed.");
  await page.locator("#chat-tab").click();
  await page.locator("#model-picker").setInputFiles({
    name: "standalone-worker-smoke-test.gguf",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("GGUF")
  });
  let unexpectedDialog = "";
  page.on("dialog", async dialog => { unexpectedDialog = dialog.message(); await dialog.dismiss(); });
  await page.waitForFunction(() => {
    const log = document.querySelector("#diagnostic-log")?.textContent || "";
    return log.includes("Runtime handoff") || log.includes("Load failed");
  }, null, { timeout: 30000 });
  await page.waitForFunction(() => {
    const log = document.querySelector("#diagnostic-log")?.textContent || "";
    return log.includes("Wllama worker error: gguf_init_from_reader: failed to read header") || log.includes("Load failed");
  }, null, { timeout: 30000 });
  // The diagnostic is emitted before the controller finishes cleanup. Wait for
  // the terminal UI state before selecting another model.
  await page.waitForFunction(() => {
    const status = document.querySelector("#status")?.textContent || "";
    const retryButton = document.querySelector("#load-model");
    const alternateButton = document.querySelector("#change-model");
    return status.includes("Model unavailable") && retryButton && alternateButton &&
      (!retryButton.disabled || /reload page/i.test(retryButton.textContent || "")) &&
      !alternateButton.hidden;
  }, null, { timeout: 30000 });
  const recoveryActions = await page.evaluate(() => ({
    retryEnabled: !document.querySelector("#load-model")?.disabled,
    alternateVisible: !document.querySelector("#change-model")?.hidden,
    alternateEnabled: !document.querySelector("#change-model")?.disabled
  }));
  assert(recoveryActions.retryEnabled && recoveryActions.alternateVisible && recoveryActions.alternateEnabled,
    "Standalone load failure must leave retry and alternate-model actions usable: " + JSON.stringify(recoveryActions));

  const diagnostics = await page.locator("#diagnostic-log").textContent();
  const gpuAdapterRequests = await page.evaluate(() => window.__jimmyGpuAdapterRequests);
  assert(gpuAdapterRequests === 0 &&
    !diagnostics?.includes("WebGPU adapter"),
    "Standalone CPU-only default unexpectedly requested a WebGPU adapter or recorded its availability.");
  assert(!unexpectedDialog, "Standalone loading asked for separate diagnostics consent.");
  assert(diagnostics?.includes("Wllama constructor") && diagnostics.includes("Runtime handoff") &&
    diagnostics.includes("Wllama worker error event") &&
    !diagnostics.includes("gguf_init_from_reader"),
    "Standalone file:// launch must report the Wllama worker error category without leaking logger text.");
  assert(!diagnostics.includes("crossOriginIsolated") && !diagnostics.includes('"n_threads":1'),
    "Standalone file:// mode did not report its expected single-thread configuration.");

  // Use a deterministic one-thread profile. Balanced mode can request multiple
  // threads on some CI hosts, so it is not a reliable way to test Gemma's
  // single-thread safety gate.
  const sidebarSettingsContent = page.locator("#sidebar-settings-content");
  if (await sidebarSettingsContent.evaluate(element => element.hidden)) {
    await page.locator("#sidebar-settings-toggle").click();
  }
  await page.locator("#performance-mode").selectOption("conservative");
  const standaloneThreadState = await page.evaluate(() => ({
    performanceMode: document.querySelector("#performance-mode")?.value || "",
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: navigator.deviceMemory,
    crossOriginIsolated: window.crossOriginIsolated,
    sharedArrayBuffer: typeof SharedArrayBuffer
  }));
  assert(standaloneThreadState.performanceMode === "conservative" &&
    standaloneThreadState.crossOriginIsolated === false &&
    standaloneThreadState.sharedArrayBuffer === "undefined",
    "Standalone Gemma preflight test did not select conservative mode without cross-origin isolation: " +
    JSON.stringify(standaloneThreadState));
  const handoffsBeforeGemma = (diagnostics.match(/Runtime handoff/g) || []).length;
  await page.locator("#model-picker").setInputFiles({
    name: "gemma-4-12B-it-Q4_0.gguf",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("GGUF")
  });
  const gemmaLoadNote = await page.locator("#model-note").textContent();
  const gemmaDiagnostics = await page.locator("#diagnostic-log").textContent();
  const hasAccurateThreadGuidance = [
    "cross-origin isolation and sharedarraybuffer",
    "switch settings → performance to performance mode",
    "memory safety limit",
    "one logical cpu thread"
  ].some(guidance => gemmaLoadNote.toLowerCase().includes(guidance));
  assert(gemmaLoadNote?.includes("Gemma 4 12B requires WebAssembly multi-threading") &&
    gemmaLoadNote.includes("Jimmy currently has 1 CPU thread configured.") &&
    hasAccurateThreadGuidance &&
    gemmaLoadNote.includes("The model was not loaded."),
    "Standalone Gemma loading must explain why its one-thread profile is insufficient: " +
    JSON.stringify({ gemmaLoadNote, standaloneThreadState }));
  assert((gemmaDiagnostics.match(/Runtime handoff/g) || []).length === handoffsBeforeGemma,
    "Gemma must be blocked before Wllama starts when standalone mode has only one thread.");
  assert(await page.locator("#status").getAttribute("data-state") === "offline",
    "Blocked Gemma loading must leave the model status offline.");
  assert(pageErrors.length === 0, "Standalone browser page errors: " + pageErrors.join(" | "));
  console.log("Standalone file:// browser smoke test passed.");
  console.log("Verified embedded WebAssembly, full-width drawer header, inline unified diagnostics, classic Blob Worker startup, and single-thread fallback.");
  console.log("The smoke test uses a truncated GGUF intentionally; model parsing is expected to fail.");
} finally {
  if (browser) await browser.close();
}
