import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const root = path.resolve("src");
const server = http.createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (pathname === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end("<!doctype html><html><body>Sandbox browser integration test</body></html>");
      return;
    }
    if (pathname === "/code-sandbox.js") {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      response.end(await readFile(path.join(root, "code-sandbox.js")));
      return;
    }
    response.writeHead(404).end();
  } catch (error) {
    response.writeHead(500).end(String(error));
  }
});

await new Promise(resolve => server.listen(4181, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:4181/");
  const passed = await page.evaluate(async () => {
    const { runHtmlInSandbox } = await import("/code-sandbox.js");
    const html = `<!doctype html><html><head></head><body>
      <button id="ready">Ready</button>
      <button>No operation</button>
      <div id="legacy-control" role="button" tabindex="0" style="display:block;min-width:120px;min-height:24px" onclick="this.textContent = &quot;Legacy clicked&quot;">Legacy clickable</div>
      <output id="result"></output>
      <script>
        document.getElementById("ready").addEventListener("click", () => {
          document.getElementById("result").textContent = "clicked";
        });
      </script>
    </body></html>`;
    return runHtmlInSandbox(html);
  });
  assert.equal(passed.status, "passed", "A minimal valid HTML document should complete the sandbox handshake.");
  const milestoneIndex = name => passed.milestones.indexOf(name);
  for (const milestone of ["iframe_loaded", "bridge_booted", "port_transferred", "bridge_ready", "document_loaded", "completion_received"]) {
    assert.ok(milestoneIndex(milestone) >= 0, "The sandbox should report the " + milestone + " milestone.");
  }
  assert.ok(milestoneIndex("bridge_booted") < milestoneIndex("port_transferred"));
  assert.ok(milestoneIndex("port_transferred") < milestoneIndex("bridge_ready"));
  assert.ok(milestoneIndex("bridge_ready") < milestoneIndex("document_loaded"));
  assert.ok(milestoneIndex("document_loaded") < milestoneIndex("completion_received"));
  assert.equal(passed.lastStage, "completion_received");
  assert.ok(passed.interactions?.tested >= 3, "The sandbox should exercise visible buttons and inline-click elements: " + JSON.stringify(passed.interactions));
  assert.ok(passed.interactions?.responded >= 2, "Working buttons and inline-click elements should produce observable UI responses: " + JSON.stringify(passed.interactions));
  assert.ok(passed.interactions?.unresponsive?.includes("No operation"), "The sandbox should report controls with no observable response.");

  const inputPassed = await page.evaluate(async () => {
    const { runHtmlInSandbox } = await import("/code-sandbox.js");
    return runHtmlInSandbox(`<!doctype html><html><body>
      <input id="field"><output id="result"></output>
      <script>
        document.getElementById("field").addEventListener("input", event => {
          document.getElementById("result").textContent = event.target.value;
        });
      </script>
    </body></html>`);
  });
  assert.equal(inputPassed.status, "passed");
  assert.ok(inputPassed.interactions?.tested >= 1 && inputPassed.interactions?.responded >= 1,
    "The sandbox should exercise form inputs and detect their visible response.");
  const fileAndSubmitPassed = await page.evaluate(async () => {
    const { runHtmlInSandbox } = await import("/code-sandbox.js");
    return runHtmlInSandbox(`<!doctype html><html><body>
      <form>
        <input id="upload" type="file">
        <output id="result">Waiting</output>
        <input id="submit" type="submit" value="Upload">
      </form>
      <script>
        document.getElementById("submit").addEventListener("click", event => {
          event.preventDefault();
          document.getElementById("result").textContent = "Submitted";
        });
      </script>
    </body></html>`);
  });
  assert.equal(fileAndSubmitPassed.status, "passed",
    "A valid file input must not cause the sandbox interaction smoke test to fail.");
  assert.ok(fileAndSubmitPassed.interactions?.skipped >= 1,
    "File inputs should be skipped because browser security prevents assigning a test file path.");
  assert.ok(fileAndSubmitPassed.interactions?.tested >= 1 &&
    fileAndSubmitPassed.interactions?.responded >= 1,
    "Input submit controls should be clicked and their visible response detected.");


  const acceptancePassed = await page.evaluate(async () => {
    const { runHtmlInSandbox } = await import("/code-sandbox.js");
    const html = `<!doctype html><html><body>
      <output id="cookies">0</output>
      <output id="income">0</output>
      <button id="buy">Buy producer</button>
      <script>
        let cookies = 0;
        let income = 0;
        document.getElementById("buy").addEventListener("click", () => {
          income += 2;
          document.getElementById("income").textContent = String(income);
          setInterval(() => {
            cookies += income;
            document.getElementById("cookies").textContent = String(cookies);
          }, 100);
        });
      </script>
    </body></html>`;
    const tests = { tests: [{
      name: "Buying a producer creates passive income",
      steps: [
        { assert: "text_equals", selector: "#income", value: "0" },
        { action: "click", selector: "#buy" },
        { assert: "number_increased", selector: "#income" },
        { action: "wait", ms: 250 },
        { assert: "number_increased", selector: "#cookies" }
      ]
    }] };
    return runHtmlInSandbox(html, undefined, tests);
  });
  assert.equal(acceptancePassed.status, "passed", "A program meeting a requirement-derived acceptance test should pass.");
  assert.equal(acceptancePassed.testResults?.passed, 1);
  assert.equal(acceptancePassed.testResults?.stepsPassed, 5);
  assert.equal(acceptancePassed.testResults?.failed, 0);
  assert.equal(acceptancePassed.testResults?.tests?.[0]?.name, "Buying a producer creates passive income");

  const acceptanceFailed = await page.evaluate(async () => {
    const { runHtmlInSandbox } = await import("/code-sandbox.js");
    return runHtmlInSandbox(`<!doctype html><html><body>
      <output id="income">0</output><button id="buy">Buy producer</button>
      <script>document.getElementById("buy").addEventListener("click", () => { document.getElementById("income").textContent = "0"; });</script>
    </body></html>`, undefined, { tests: [{ name: "Upgrade increases income", steps: [
      { action: "click", selector: "#buy" },
      { assert: "number_greater_than", selector: "#income", value: 0 }
    ] }] });
  });
  assert.equal(acceptanceFailed.status, "failed", "A failed acceptance assertion must fail browser verification.");
  assert.equal(acceptanceFailed.testResults?.failed, 1);
  assert.equal(acceptanceFailed.testResults?.stepsFailed, 1);
  assert.match(acceptanceFailed.testResults?.tests?.[0]?.steps?.[1]?.detail || "", /Expected number_greater_than/);

  const failed = await page.evaluate(async () => {
    const { runHtmlInSandbox } = await import("/code-sandbox.js");
    return runHtmlInSandbox('<!doctype html><html><head></head><body><script>throw new Error("known sandbox integration error");</script></body></html>');
  });
  assert.equal(failed.status, "failed", "A known JavaScript error should be reported as a runtime failure.");
  assert.ok(failed.errors.some(error => error.message.includes("known sandbox integration error")),
    "The sandbox should preserve the known runtime error message.");

  console.log("Real-browser sandbox integration passed: handshake, runtime errors, and renderer isolation.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
