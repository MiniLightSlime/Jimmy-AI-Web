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

  const sandboxResult = await page.evaluate(async () => new Promise((resolve, reject) => {
    const scriptSource = [
      "let count = 0;",
      "document.querySelector('#increase').addEventListener('click', () => { count += 1; document.querySelector('#count').textContent = String(count); });",
      "try { parent.document.body; document.body.dataset.parentAccess = 'open'; } catch { document.body.dataset.parentAccess = 'blocked'; }",
      "fetch('https://example.invalid').catch(() => {});",
      "document.querySelector('#increase').click();",
      "setTimeout(() => parent.postMessage({ type: 'standalone-sandbox-result', text: document.body.innerText, parentAccess: document.body.dataset.parentAccess }, '*'), 50);"
    ].join("\n");
    const blobUrl = URL.createObjectURL(new Blob([scriptSource], { type: "text/javascript" }));
    const html = [
      "<!doctype html><html><head><meta charset=\"UTF-8\">",
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src blob:; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; navigate-to 'none'\">",
      "</head><body><p id=\"count\">0</p><button id=\"increase\">Increase</button>",
      "<script src=\"" + blobUrl + "\"></script></body></html>"
    ].join("");
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("allow", "camera 'none'; microphone 'none'; geolocation 'none'");
    frame.referrerPolicy = "no-referrer";
    const timer = setTimeout(() => { cleanup(); reject(new Error("Standalone srcdoc sandbox did not respond.")); }, 4000);
    const cleanup = () => { clearTimeout(timer); window.removeEventListener("message", listener); URL.revokeObjectURL(blobUrl); frame.remove(); };
    const listener = event => {
      if (event.source !== frame.contentWindow || event.data?.type !== "standalone-sandbox-result") return;
      cleanup();
      resolve(event.data);
    };
    window.addEventListener("message", listener);
    frame.srcdoc = html;
    document.body.append(frame);
  }));
  assert(sandboxResult.text.includes("1") && sandboxResult.parentAccess === "blocked",
    "The file:// standalone sandbox must execute blob scripts while isolating Jimmy.");
  const startupState = await page.evaluate(() => ({
    wasmConfig: typeof window.JIMMY_WASM_DEFAULT,
    drawerPresent: Boolean(document.querySelector("#settings-drawer")),
    scripts: [...document.scripts].map(script => ({ type: script.type, noncePresent: Boolean(script.nonce), src: script.getAttribute("src") }))
  }));
  console.log("Standalone startup state: " + JSON.stringify(startupState));
  const closedToggle = await page.locator("#settings-toggle").evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, viewportHeight: innerHeight };
  });
  assert(Math.abs(closedToggle.left) < 1 &&
    Math.abs(closedToggle.top + closedToggle.height / 2 - closedToggle.viewportHeight / 2) < 1 &&
    closedToggle.width === 30 && closedToggle.height === 112,
    "Standalone collapsed sidebar tab must be slim, tall, and flush against the left edge.");
  await page.locator("#settings-toggle").click();
  try {
    await page.waitForFunction(() => {
      const button = document.querySelector("#settings-toggle")?.getBoundingClientRect();
      const panel = document.querySelector(".settings-drawer-panel")?.getBoundingClientRect();
      return document.querySelector("#settings-drawer")?.dataset.open === "true" &&
        button && panel && Math.abs(panel.left) < 1 && Math.abs(button.right - panel.right) < 1;
    });
  } catch (error) {
    console.error("Standalone initialization diagnostics:", JSON.stringify({
      startupState, browserConsoleErrors, pageErrors
    }));
    throw error;
  }
  const headerGeometry = await page.locator(".header").evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, width: rect.width, viewport: document.documentElement.clientWidth };
  });
  assert(Math.abs(headerGeometry.left) < 1 && Math.abs(headerGeometry.width - headerGeometry.viewport) < 1,
    "Standalone header did not remain full-width while the settings drawer was open.");
  const composerGeometry = await page.locator("#message-input").evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, width: rect.width, viewport: document.documentElement.clientWidth };
  });
  const panelRight = await page.locator(".settings-drawer-panel").evaluate(element => element.getBoundingClientRect().right);
  assert(composerGeometry.width > 200 && composerGeometry.right <= composerGeometry.viewport &&
    composerGeometry.left >= panelRight - 1,
    "Standalone chat composer was clipped by the open sidebar.");
  await page.locator(".advanced-settings").evaluate(element => { element.scrollTop = element.scrollHeight; });
  const consent = await page.locator(".diagnostics-consent").textContent();
  const consentText = (consent || "").toLowerCase();
  assert(consentText.includes("startup and load stages") &&
    consentText.includes("model metadata and generation settings") &&
    consentText.includes("no chats, prompts, model files, or device ids") &&
    consentText.includes("runtime mode, cache settings, timing, output stats, and token counts") &&
    consentText.includes("nothing is sent"),
    "Standalone inline diagnostics disclosure does not cover the information collected.");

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
  assert(await page.locator("#coding-auto-review").isChecked(),
    "Standalone automatic Coding review must be enabled by default.");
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
  await page.locator("#load-model").click();
  await page.waitForFunction(() => {
    const log = document.querySelector("#diagnostic-log")?.textContent || "";
    return log.includes("Runtime handoff") || log.includes("Load failed");
  }, null, { timeout: 30000 });
  await page.waitForFunction(() => {
    const log = document.querySelector("#diagnostic-log")?.textContent || "";
    return log.includes("Wllama worker error: gguf_init_from_reader: failed to read header") || log.includes("Load failed");
  }, null, { timeout: 30000 });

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

  const handoffsBeforeGemma = (diagnostics.match(/Runtime handoff/g) || []).length;
  await page.locator("#model-picker").setInputFiles({
    name: "gemma-4-12B-it-Q4_0.gguf",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("GGUF")
  });
  await page.locator("#load-model").click();
  const gemmaLoadNote = await page.locator("#model-note").textContent();
  const gemmaDiagnostics = await page.locator("#diagnostic-log").textContent();
  assert(gemmaLoadNote?.includes("Gemma 4 12B requires WebAssembly multi-threading") &&
    gemmaLoadNote.toLowerCase().includes("cross-origin isolation and sharedarraybuffer") &&
    gemmaLoadNote.includes("The model was not loaded."),
    "Standalone Gemma loading must explain that multi-threading is unavailable.");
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
