import http from "node:http";
import { open, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { extractHtmlDocument } from "../src/code-review.js";

const root = path.resolve("dist");
const modelPaths = (process.env.JIMMY_MODEL_PATHS || "")
  .split(path.delimiter)
  .filter(Boolean)
  .map(modelPath => path.resolve(modelPath));

if (!modelPaths.length) {
  throw new Error("Set JIMMY_MODEL_PATHS to one or more downloaded GGUF files.");
}

for (const modelPath of modelPaths) {
  const handle = await open(modelPath, "r");
  const header = Buffer.alloc(4);
  try {
    await handle.read(header, 0, 4, 0);
  } finally {
    await handle.close();
  }
  if (header.toString("ascii") !== "GGUF") {
    throw new Error("The selected test file is not a valid GGUF: " + path.basename(modelPath));
  }
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8"
};

const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (pathname === "/__test__/code-sandbox.js") {
      const moduleSource = await readFile(path.resolve("src/code-sandbox.js"));
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" });
      response.end(moduleSource);
      return;
    }
    const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) && file !== path.join(root, "index.html")) {
      response.writeHead(403).end();
      return;
    }
    const bytes = await readFile(file);
    response.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": "no-cache"
    });
    response.end(bytes);
  } catch {
    response.writeHead(404).end("Not found");
  }
});

await new Promise(resolve => server.listen(4178, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext();
  const testMemory = Number(process.env.JIMMY_DEVICE_MEMORY || 8);
  const testThreads = Number(process.env.JIMMY_HARDWARE_THREADS || 8);
  await context.addInitScript(({ memory, threads }) => {
    Object.defineProperty(navigator, "deviceMemory", { configurable: true, get: () => memory });
    Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, get: () => threads });
  }, { memory: testMemory, threads: testThreads });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("dialog", dialog => dialog.accept());

  await page.goto("http://127.0.0.1:4178/", { waitUntil: "networkidle" });
  await page.waitForFunction(
    () => window.crossOriginIsolated && typeof SharedArrayBuffer === "function",
    null,
    { timeout: 15000 }
  );

  console.log("Browser profile: " + JSON.stringify(await page.evaluate(() => ({ deviceMemory: navigator.deviceMemory ?? null, hardwareConcurrency: navigator.hardwareConcurrency ?? null, crossOriginIsolated: window.crossOriginIsolated }))));

  for (let index = 0; index < modelPaths.length; index += 1) {
    const modelPath = modelPaths[index];
    const modelName = path.basename(modelPath);

    if (index === 0) {
      await page.locator("#model-picker").setInputFiles(modelPath);
      await page.locator("#load-model").click();
    } else {
      await page.locator("#change-model").waitFor({ state: "visible" });
      const chooserPromise = page.waitForEvent("filechooser");
      await page.locator("#change-model").click();
      const chooser = await chooserPromise;
      await chooser.setFiles(modelPath);
    }

    await page.waitForFunction(
      () => {
        const status = document.querySelector("#status");
        return status?.dataset.state === "connected" || status?.dataset.state === "offline";
      },
      null,
      { timeout: 650000 }
    );

    const loadState = await page.locator("#status").getAttribute("data-state");
    if (loadState !== "connected") {
      const detail = await page.locator("#model-note").textContent().catch(() => "");
      throw new Error("Model failed to load (" + modelName + "): " + detail);
    }

    if (await page.locator("#crystal-theme").inputValue() !== "amethyst") throw new Error("New installs must default to the Amethyst appearance theme.");
    async function ask(prompt, label) {
      const assistantCount = await page.locator("#messages .message--assistant").count();
      const errorCount = await page.locator("#messages .message--error").count();
      await page.locator("#message-input").fill(prompt);
      await page.locator("#send-button").click();
      await page.waitForFunction(({ a, e }) => {
        const send = document.querySelector("#send-button");
        return send && !send.disabled && (document.querySelectorAll("#messages .message--assistant").length > a || document.querySelectorAll("#messages .message--error").length > e);
      }, { a: assistantCount, e: errorCount }, { timeout: 240000 });
      if (await page.locator("#messages .message--error").count() > errorCount) throw new Error(label + " failed (" + modelName + "): " + await page.locator("#messages .message--error").last().textContent());
      const reply = (await page.locator("#messages .message--assistant").last().textContent())?.trim();
      if (!reply) throw new Error(label + " returned an empty response: " + modelName);
      await page.locator("#clear-chat").click();
      return reply;
    }
    async function askCoding(prompt, label) {
      await page.locator("#coding-tab").click();
      if (!(await page.locator("#coding-auto-review").isChecked())) {
        throw new Error("Automatic code checks are not enabled by default.");
      }
      const assistantCount = await page.locator("#coding-messages .message--assistant").count();
      const errorCount = await page.locator("#coding-messages .message--error").count();
      await page.locator("#coding-input").fill(prompt);
      await page.locator("#coding-send-button").click();
      await page.waitForFunction(({ a, e }) => {
        const send = document.querySelector("#coding-send-button");
        return send && !send.disabled &&
          (document.querySelectorAll("#coding-messages .message--assistant").length > a ||
            document.querySelectorAll("#coding-messages .message--error").length > e);
      }, { a: assistantCount, e: errorCount }, { timeout: 600000 });
      if (await page.locator("#coding-messages .message--error").count() > errorCount) {
        throw new Error(label + " failed (" + modelName + "): " +
          await page.locator("#coding-messages .message--error").last().textContent());
      }
      const message = page.locator("#coding-messages .message--assistant").last();
      const reply = (await message.textContent())?.trim();
      const reviewNote = (await message.locator(".message-stopped-note").textContent().catch(() => ""))?.trim();
      if (!reply) throw new Error(label + " returned an empty response: " + modelName);
      if (!reviewNote) throw new Error(label + " did not report an automatic code-check result: " + modelName);
      if (/original response was kept|correction was incomplete|could not be completed/i.test(reviewNote)) {
        throw new Error(label + " automatic correction failed (" + modelName + "): " + reviewNote);
      }
      await page.locator("#coding-clear-chat").click();
      await page.locator("#chat-tab").click();
      return { reply, reviewNote };
    }
    const readyReply = await ask("Reply with exactly the word READY and nothing else.", "Instruction-following test");
    if (!/^READY[.!]?$/i.test(readyReply)) throw new Error("Instruction-following test failed (" + modelName + "): " + readyReply);
    const arithmeticReply = await ask("What is 17 + 25? Reply with only the number.", "Arithmetic test");
    if (!/\b42\b/.test(arithmeticReply)) throw new Error("Arithmetic test failed (" + modelName + "): " + arithmeticReply);
    await page.locator("#crystal-theme").selectOption("sapphire");
    const codingResult = await askCoding("Write a minimal complete HTML page that adds two numbers from two number inputs when a button is clicked. Include HTML and JavaScript. Return only the code.", "Code-generation test");
    const codeReply = codingResult.reply;
    console.log("Automatic code review result (" + modelName + "): " + codingResult.reviewNote);
    const codeChecks = {
      html: /<!doctype html|<html/i.test(codeReply),
      numberInputs: (codeReply.match(/<input\b[^>]*type=["']?number/gi) || []).length >= 2,
      button: /<button\b/i.test(codeReply),
      event: /addEventListener|onclick/i.test(codeReply),
      result: /textContent|innerText|innerHTML|<output/i.test(codeReply),
      addition: /\+/.test(codeReply)
    };
    const missing = Object.entries(codeChecks).filter(([, ok]) => !ok).map(([name]) => name);
    let functionalResult = "";
    let executionError = "";
    if (!missing.length) {
      try {
        const htmlSource = extractHtmlDocument(codeReply) || codeReply;
        const sandboxResult = await page.evaluate(async source => {
          const { inspectHtmlInSandbox } = await import("/__test__/code-sandbox.js");
          const result = await inspectHtmlInSandbox(source, {
            timeoutMs: 5000,
            probe: {
              selector: "button",
              inputSelector: 'input[type="number"]',
              inputValues: ["17", "25"],
              waitMs: 120
            }
          });
          if (result.status !== "executed") throw new Error(result.errors?.[0] || "The sandbox did not finish.");
          if (result.errors.length) throw new Error(result.errors.join("; "));
          return result;
        }, htmlSource);
        functionalResult = sandboxResult.probe?.text || sandboxResult.text || "";
      } catch (error) {
        executionError = error.message;
      }
    }
    const functionallyAdds = /\b42\b/.test(functionalResult);
    if (missing.length || !functionallyAdds) {
      throw new Error(
        "Functional code-generation benchmark failed (" + modelName + "): missing structure: " +
        (missing.join(", ") || "none") + "; execution: " +
        (executionError || "expected result 42 was not displayed") + "."
      );
    }
    console.log("Functional code-generation benchmark passed: " + modelName + " (two number inputs, button interaction, displayed result 42).");
    console.log("Real-model behavior passed: " + modelName + " (instruction following, arithmetic, and functional code generation).");
  }

  if (pageErrors.length) {
    throw new Error("Browser page errors: " + pageErrors.join("; "));
  }
  console.log("All selected real-model inference checks passed.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
