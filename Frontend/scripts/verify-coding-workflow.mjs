import assert from "node:assert/strict";
import { CODING_WORKFLOW_PROFILES, getCodingWorkflowProfile, getCodingWorkflowStages } from "../src/coding-workflow.js";

assert.deepEqual(Object.keys(CODING_WORKFLOW_PROFILES), ["quick", "balanced", "thorough"]);
assert.equal(getCodingWorkflowProfile("unknown").id, "balanced");
assert.deepEqual(getCodingWorkflowStages("quick", { hasCode: true, hasRunnableHtml: true }), [
  "planning", "generation", "static-analysis", "sandbox-test"
]);
assert.deepEqual(getCodingWorkflowStages("balanced", { hasCode: true, hasRunnableHtml: true }), [
  "planning", "generation", "static-analysis", "acceptance-test-design", "sandbox-test", "ai-review", "final-verification"
]);
assert.equal(getCodingWorkflowProfile("quick").repairAttempts, 0);
assert.equal(getCodingWorkflowProfile("balanced").repairAttempts, 1);
assert.equal(getCodingWorkflowProfile("thorough").repairAttempts, 2);
assert.equal(getCodingWorkflowProfile("thorough").reviewMode, "full");
assert.deepEqual(["quick", "balanced", "thorough"].map(id => getCodingWorkflowProfile(id).maxToolRounds), [1, 3, 5]);
assert.deepEqual(["quick", "balanced", "thorough"].map(id => getCodingWorkflowProfile(id).maxToolCalls), [2, 6, 10]);
assert.deepEqual(["quick", "balanced", "thorough"].map(id => getCodingWorkflowProfile(id).maxSandboxRuns), [1, 2, 3]);
assert.deepEqual(getCodingWorkflowStages("thorough", { hasCode: false, hasRunnableHtml: false }), [
  "planning", "generation", "static-analysis"
]);
console.log("Coding workflow profile checks passed.");
