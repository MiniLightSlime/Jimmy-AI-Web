import http from "node:http";
import { open, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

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
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("http://127.0.0.1:4178/", { waitUntil: "networkidle" });
  await page.waitForFunction(
    () => window.crossOriginIsolated && typeof SharedArrayBuffer === "function",
    null,
    { timeout: 15000 }
  );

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

    await page.locator("#response-level").selectOption("256");
    const assistantCount = await page.locator("#messages .message--assistant").count();
    const errorCount = await page.locator("#messages .message--error").count();
    await page.locator("#message-input").fill("Reply with the single word READY.");
    await page.locator("#send-button").click();

    await page.waitForFunction(
      ({ assistantCountBefore, errorCountBefore }) => {
        const send = document.querySelector("#send-button");
        const assistantCountNow = document.querySelectorAll("#messages .message--assistant").length;
        const errorCountNow = document.querySelectorAll("#messages .message--error").length;
        return send && !send.disabled &&
          (assistantCountNow > assistantCountBefore || errorCountNow > errorCountBefore);
      },
      { assistantCountBefore: assistantCount, errorCountBefore: errorCount },
      { timeout: 240000 }
    );

    const latestErrorCount = await page.locator("#messages .message--error").count();
    if (latestErrorCount > errorCount) {
      const errorText = await page.locator("#messages .message--error").last().textContent();
      throw new Error("Inference failed (" + modelName + "): " + errorText);
    }

    const reply = (await page.locator("#messages .message--assistant").last().textContent())?.trim();
    if (!reply) throw new Error("The model produced an empty response: " + modelName);
    console.log("Real inference passed: " + modelName + " (" + reply.length + " response characters).");
  }

  if (pageErrors.length) {
    throw new Error("Browser page errors: " + pageErrors.join("; "));
  }
  console.log("All selected real-model inference checks passed.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
