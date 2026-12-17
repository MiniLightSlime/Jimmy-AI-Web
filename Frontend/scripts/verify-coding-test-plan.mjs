import assert from "node:assert/strict";
import { buildCodingTestPlanRequest, parseCodingTestPlan } from "../src/coding-test-plan.js";

const plan = parseCodingTestPlan(JSON.stringify({
  tests: [{
    name: "Passive income increases after buying an upgrade",
    steps: [
      { assert: "text_contains", selector: "#income", value: "0" },
      { action: "click", selector: "#buy-upgrade" },
      { assert: "number_increased", selector: "#income" },
      { assert: "text_changed", selector: "#status" },
      { action: "wait", ms: 1000 },
      { assert: "number_greater_than", selector: "#cookies", value: 0 }
    ]
  }]
}));
assert.equal(plan.valid, true);
assert.equal(plan.tests.length, 1);
assert.equal(plan.totalSteps, 6);
assert.equal(plan.tests[0].steps[2].assert, "number_increased");

const request = buildCodingTestPlanRequest({
  originalRequest: "Build an idle game with passive income.",
  implementation: "<html><body>example</body></html>",
  settingsSnapshot: { generation: { temperature: 0.7 }, coding: { temperature: 0.7 } }
});
assert.match(request.messages[0].content, /Return only valid JSON/);
assert.match(request.messages[0].content, /number_increased/);
assert.match(request.messages[0].content, /text_changed/);
assert.match(request.messages[1].content, /passive income/);
assert.equal(request.settingsSnapshot.generation.reasoningMode, "direct");
assert.equal(request.settingsSnapshot.generation.temperature, 0.1);

for (const invalid of [
  { tests: [{ name: "bad", steps: [{ action: "execute", code: "alert(1)" }] }] },
  { tests: [{ name: "bad", steps: [{ action: "click", selector: "#x".repeat(100) }] }] },
  { tests: [{ name: "bad", steps: [{ action: "wait", ms: 4000 }, { action: "wait", ms: 2000 }] }] },
  { tests: [{ name: "bad", steps: [{ assert: "eval", expression: "1+1" }] }] },
  { tests: Array.from({ length: 9 }, (_, index) => ({ name: String(index), steps: [{ action: "wait", ms: 0 }] })) }
]) {
  assert.equal(parseCodingTestPlan(JSON.stringify(invalid)).valid, false,
    "Unsupported actions, arbitrary code, oversized plans, and excessive waits must be rejected.");
}
assert.equal(parseCodingTestPlan("not json").valid, false);
assert.equal(parseCodingTestPlan(JSON.stringify({ tests: [] })).valid, false);

console.log("Coding acceptance test-plan validation passed.");
