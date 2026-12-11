import assert from "node:assert/strict";
import { analyzeCodeResponse, extractHtmlDocument, isCorrectionAcceptable, shouldRunAiCorrection } from "../src/code-review.js";
import { buildSandboxDocument, prepareSandboxDocument } from "../src/code-sandbox.js";

const brokenCounter = [
  "<!doctype html>",
  "<html><head><title>Counter</title></head><body>",
  "<p id=\"counter\">0</p>",
  "<button id=\"increase\">Increase</button>",
  "<script>",
  "document.getElementById(\"increase\").addEventListener(\"click\", () => {",
  "  document.getElementById(\"counter\").textContent += 1;",
  "});",
  "</script></body></html>"
].join("\n");

const counterReport = analyzeCodeResponse("Make a counter with an increase button.", brokenCounter);
assert.ok(counterReport.blockingIssues.some(issue => issue.code === "string-counter-increment"),
  "A textContent += 1 counter bug must be detected.");
assert.ok(shouldRunAiCorrection(counterReport),
  "A concrete counter bug must trigger a targeted AI correction.");

const correctedCounter = [
  "<!doctype html>",
  "<html><head><title>Counter</title></head><body>",
  "<p id=\"counter\">0</p>",
  "<button id=\"increase\">Increase</button>",
  "<script>",
  "let count = 0;",
  "const counter = document.getElementById(\"counter\");",
  "document.getElementById(\"increase\").addEventListener(\"click\", () => {",
  "  count += 1;",
  "  counter.textContent = String(count);",
  "});",
  "</script></body></html>"
].join("\n");
const correctedReport = analyzeCodeResponse("Make a counter with an increase button.", correctedCounter);
assert.equal(correctedReport.blockingIssues.length, 0);
assert.equal(shouldRunAiCorrection(correctedReport), false,
  "A clean counter must pass without a second full model generation.");
assert.ok(isCorrectionAcceptable(counterReport, correctedReport),
  "A correction should be accepted only after all blocking issues are gone.");

const idleGame = [
  "<!doctype html>",
  "<html><head><title>Idle Game</title></head><body>",
  "<p>Coins: <span id=\"coins\">0</span></p>",
  "<p>Income: <span id=\"income\">1</span> per second</p>",
  "<button id=\"buy-upgrade\">Buy upgrade · Cost 10</button>",
  "<script>",
  "let coins = 0;",
  "let income = 1;",
  "let cost = 10;",
  "const coinsElement = document.getElementById(\"coins\");",
  "const incomeElement = document.getElementById(\"income\");",
  "document.getElementById(\"buy-upgrade\").addEventListener(\"click\", () => {",
  "  if (coins < cost) return;",
  "  coins -= cost;",
  "  income += 1;",
  "  cost *= 2;",
  "  incomeElement.textContent = String(income);",
  "});",
  "setInterval(() => {",
  "  coins += income;",
  "  coinsElement.textContent = String(coins);",
  "}, 1000);",
  "</script></body></html>"
].join("\n");
const idleReport = analyzeCodeResponse("Make a simple idle game.", idleGame);
assert.equal(idleReport.blockingIssues.length, 0,
  "A basic idle game with passive income, currency, and a purchasable upgrade should pass static checks.");

const incompleteIdle = "<!doctype html><html><body><button>Click</button><p id=\"counter\">0</p><script>document.getElementById(\"counter\").textContent += 1;</script></body></html>";
const idleFailure = analyzeCodeResponse("Make a simple idle game.", incompleteIdle);
assert.ok(idleFailure.blockingIssues.some(issue => issue.code === "idle-no-passive-loop"));
assert.ok(idleFailure.blockingIssues.some(issue => issue.code === "idle-no-upgrade"));
assert.ok(idleFailure.blockingIssues.some(issue => issue.code === "string-counter-increment"));

const noScript = analyzeCodeResponse("Make a complete HTML page with a working button.",
  "<!doctype html><html><body><button>Click</button></body></html>");
assert.ok(noScript.blockingIssues.some(issue => issue.code === "interactive-without-script"));
const scriptWithoutHandler = analyzeCodeResponse("Make a complete HTML page with a working button.",
  "<!doctype html><html><body><button>Click</button><script>const label = 'ready';</script></body></html>");
assert.ok(scriptWithoutHandler.blockingIssues.some(issue => issue.code === "controls-without-handlers"),
  "Interactive controls with a script but no event handlers must be flagged.");
const inlineHandler = analyzeCodeResponse("Make a complete HTML page with a working button.",
  "<!doctype html><html><body><button onclick='this.textContent = \"Clicked\"'>Click</button></body></html>");
assert.ok(inlineHandler.blockingIssues.some(issue => issue.code === "inline-handlers-blocked"),
  "Inline event handlers must be flagged because the sandbox only permits blob scripts.");

const fence = String.fromCharCode(96).repeat(3);
const htmlFence = "Here is the page:\n" + fence + "html\n" + correctedCounter + "\n" + fence + "\n";
assert.equal(extractHtmlDocument(htmlFence), correctedCounter);
assert.equal(analyzeCodeResponse("Make a counter.", htmlFence).blockingIssues.length, 0);

const sandboxDocument = buildSandboxDocument("<!doctype html><html><head></head><body><p>Sandbox</p></body></html>", "test-token");
assert.ok(sandboxDocument.includes("default-src &#39;none&#39;") || sandboxDocument.includes("default-src 'none'"),
  "The sandbox document must include a restrictive Content Security Policy.");
assert.ok(sandboxDocument.includes("connect-src &#39;none&#39;") || sandboxDocument.includes("connect-src 'none'"),
  "The sandbox must block network connections.");
assert.ok(sandboxDocument.includes("jimmy-sandbox-inspect"), "The sandbox inspection harness is missing.");
assert.ok(!sandboxDocument.includes("allow-same-origin"), "The sandbox must not share the app's origin.");
assert.ok(sandboxDocument.includes("script-src blob:"),
  "The sandbox must restrict scripts to the isolated blob execution path.");
const preparedSandbox = prepareSandboxDocument(correctedCounter, "test-token");
assert.ok(preparedSandbox.html.includes("script-src blob:") && (preparedSandbox.html.match(/src="blob:/g) || []).length >= 2,
  "Inline bootstrap and app scripts must be converted to isolated blob scripts for CSP-compatible execution.");
for (const url of preparedSandbox.blobUrls) URL.revokeObjectURL(url);

assert.equal(isCorrectionAcceptable(correctedReport, counterReport), false,
  "A correction must not be accepted when blocking issues remain.");
console.log("Code-review and sandbox policy regressions passed.");
