import assert from "node:assert/strict";
import {
  buildCodingPlan,
  buildCodingPlanInstruction,
  inspectCodingImplementation
} from "../src/coding-pipeline.js";

const platformerRequest = "Create a platformer game with keyboard movement, jumping, enemies, and a level exit.";
const platformerPlan = buildCodingPlan(platformerRequest);
assert.equal(platformerPlan.implementationIntent, true);
assert.ok(platformerPlan.requirements.length > 0);
assert.equal(platformerPlan.singleFile, false);
assert.equal("idleGame" in platformerPlan, false);
assert.equal("passiveIncome" in platformerPlan, false);
assert.equal("clickMechanic" in platformerPlan, false);
assert.equal("upgrades" in platformerPlan, false);

const instruction = buildCodingPlanInstruction(platformerPlan);
assert.match(instruction, /functional requirements and acceptance criteria/i);
assert.match(instruction, /user interactions/i);
assert.match(instruction, /Do not invent features or assume a particular application or game genre/i);
assert.doesNotMatch(instruction, /idle game|cookie clicker|passive income|upgrade purchase/i);

const singleFileRequest = "Create a self-contained HTML game in one file with a start screen and keyboard controls.";
const singleFilePlan = buildCodingPlan(singleFileRequest);
assert.equal(singleFilePlan.singleFile, true);

const timeDrivenRequest = "Create an idle game with upgrades for passive income that runs in a single HTML file.";
const timeDrivenPlan = buildCodingPlan(timeDrivenRequest);
assert.equal(timeDrivenPlan.requiresTimeDrivenBehavior, true,
  "Recurring behavior should be derived from the request without adding game-specific implementation rules.");
const missingTimerAudit = inspectCodingImplementation(timeDrivenRequest,
  "<!doctype html><html><body><button>Buy upgrade</button><script>let balance = 0; function buyUpgrade() { balance += 1; }</script></body></html>");
assert.ok(missingTimerAudit.categories.includes("missing_time_driven_behavior"),
  "A request that depends on recurring behavior must be flagged when no timer or scheduler exists.");
const timedImplementationAudit = inspectCodingImplementation(timeDrivenRequest,
  "<!doctype html><html><body><script>let balance = 0; setInterval(() => { balance += 1; }, 1000);</script></body></html>");
assert.equal(timedImplementationAudit.categories.includes("missing_time_driven_behavior"), false,
  "A recognizable timer should satisfy the generic time-driven implementation check.");
const singleFileAudit = inspectCodingImplementation(singleFileRequest,
  '<!doctype html><html><head><script src="game.js"></script></head><body><button>Start</button></body></html>');
assert.ok(singleFileAudit.categories.includes("single_file_boundary"));

const proseOnly = inspectCodingImplementation(platformerRequest,
  "Here is a high-level overview of the steps and the code you would need. First set up the HTML, then add JavaScript.");
assert.ok(proseOnly.categories.includes("missing_artifact"),
  "A build request answered with prose instead of an implementation must be rejected.");

const workingArtifact = inspectCodingImplementation(
  "Create a simple calculator.",
  "function add(a, b) { return a + b; }"
);
assert.equal(workingArtifact.passed, true,
  "General artifact checks must not impose requirements from an unrelated application domain.");

const writingTask = inspectCodingImplementation(
  "Write an essay about game design.",
  "Good game design starts with a clear player experience."
);
assert.equal(writingTask.passed, true,
  "Ordinary writing tasks must not be misclassified as code-generation requests.");

const tutorialTask = inspectCodingImplementation(
  "Create a tutorial about building an idle game.",
  "An idle game usually progresses over time."
);
assert.equal(tutorialTask.passed, true,
  "Requested tutorials must not be treated as missing implementations.");

const pythonSingleFile = inspectCodingImplementation(
  "Create a single Python file that calculates compound interest.",
  "def calculate(principal, rate, periods): return principal * (1 + rate) ** periods"
);
assert.equal(pythonSingleFile.passed, true,
  "Single-file checks must not impose HTML requirements on non-HTML artifacts.");

console.log("General Coding planning and artifact checks passed.");
