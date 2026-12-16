import assert from "node:assert/strict";
import {
  buildCodingPlan,
  buildCodingPlanInstruction,
  inspectCodingImplementation
} from "../src/coding-pipeline.js";

const request = "Create an idle game like Cookie Clicker with upgrades for passive income that runs in a single HTML file.";
const plan = buildCodingPlan(request);
assert.equal(plan.singleFile, true);
assert.equal(plan.idleGame, true);
assert.equal(plan.passiveIncome, true);
assert.equal(plan.clickMechanic, true);
assert.equal(plan.upgrades, true);
assert.ok(plan.requirements.length > 0);

const instruction = buildCodingPlanInstruction(plan);
assert.match(instruction, /silently turn the user's request into a checklist/);
assert.match(instruction, /single HTML file/i);
assert.match(instruction, /recurring passive-income updates/i);
assert.match(instruction, /check affordability, deduct their cost/i);

const incomplete = `<!doctype html>
<html><head><script src="game.js"></script></head><body>
  <canvas id="gameCanvas"></canvas>
  <button id="upgradeButton">Upgrade</button>
  <script>
    let score = 0;
    let upgradeCost = 10;
    function gameLoop() { requestAnimationFrame(gameLoop); }
    gameLoop();
    document.getElementById("upgradeButton").addEventListener("click", () => {
      if (score >= upgradeCost) {
        score += upgradeCost;
        upgradeCost *= 2;
      }
    });
  </script>
</body></html>`;
const audit = inspectCodingImplementation(request, incomplete);
assert.equal(audit.passed, false);
assert.deepEqual(audit.categories.sort(), [
  "missing_interaction",
  "missing_passive_income",
  "missing_upgrade_purchase",
  "single_file_boundary"
].sort());

const complete = `<!doctype html>
<html><head><style>body { font-family: sans-serif; }</style></head><body>
  <button id="cookie">Click cookie</button>
  <button id="upgrade">Buy upgrade</button>
  <output id="balance">0</output>
  <script>
    let cookies = 0;
    let cookiesPerSecond = 0;
    let upgradeCost = 10;
    const cookie = document.getElementById("cookie");
    const upgrade = document.getElementById("upgrade");
    cookie.addEventListener("click", () => { cookies += 1; });
    upgrade.addEventListener("click", () => {
      if (cookies >= upgradeCost) {
        cookies -= upgradeCost;
        cookiesPerSecond += 1;
        upgradeCost *= 2;
      }
    });
    setInterval(() => { cookies += cookiesPerSecond; }, 1000);
  </script>
</body></html>`;
const completeAudit = inspectCodingImplementation(request, complete);
assert.equal(completeAudit.passed, true);
assert.deepEqual(completeAudit.findings, []);

const proseOnly = inspectCodingImplementation(request,
  "Here is a high-level overview of the steps and the code you would need. First set up the HTML, then add JavaScript.");
assert.ok(proseOnly.categories.includes("missing_artifact"),
  "A build request answered with prose instead of an implementation must be rejected.");
assert.ok(proseOnly.categories.includes("single_file_boundary"),
  "A single-file request without an HTML document must be rejected.");

const writingTask = inspectCodingImplementation("Write an essay about idle games.", "An idle game is a game that progresses over time.");
assert.equal(writingTask.passed, true, "Implementation checks must not misclassify ordinary writing tasks as code-generation requests.");

const pythonSingleFile = inspectCodingImplementation(
  "Create a single Python file that calculates compound interest.",
  "def calculate(principal, rate, periods): return principal * (1 + rate) ** periods"
);
assert.equal(pythonSingleFile.passed, true,
  "HTML-specific single-file checks must not require an HTML document for a Python artifact.");

const tutorialTask = inspectCodingImplementation("Create a tutorial about idle games.", "An idle game usually has currency and upgrades.");
assert.equal(tutorialTask.passed, true, "Requested tutorials must not be treated as missing implementations.");

const unrelated = inspectCodingImplementation("Write a simple calculator.", "function add(a, b) { return a + b; }");
assert.equal(unrelated.passed, true, "Domain-specific game checks must not affect unrelated coding requests.");

console.log("Coding plan and static requirement checks passed.");
