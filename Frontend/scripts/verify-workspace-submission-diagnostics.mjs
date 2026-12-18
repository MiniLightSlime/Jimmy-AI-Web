import assert from "node:assert/strict";
import { createSubmissionDiagnostics } from "../src/workspace-submission-diagnostics.js";

let enabled = true;
let captured = null;
const diagnostics = createSubmissionDiagnostics({
  enabled: true,
  isEnabled: () => enabled,
  startedAt: performance.now(),
  mode: "coding",
  codingSettingsSnapshot: { autoContinue: true, fullReview: false, profile: "thorough" },
  getTokenStats: () => ({
    contextSize: 6144,
    promptTokens: 120,
    outputAllowance: 500,
    attempts: 1,
    requests: [{ promptTokensReported: 120, completionTokensReported: 42 }]
  }),
  getActiveRuntimeBackend: () => "wasm",
  getModelPresetId: () => "qwen3-0.6b",
  renderRuntimeDiagnostics: value => { captured = value; }
});

const understandingStarted = diagnostics.startStage();
diagnostics.finishStage("understanding", "completed", understandingStarted);
const stageStarted = diagnostics.startStage();
diagnostics.finishStage("generation", "completed", stageStarted, { attempts: 1 });
const repairStarted = diagnostics.startStage();
diagnostics.finishStage("repair", "verified", repairStarted);
assert.equal(diagnostics.hasStage("generation"), true);
diagnostics.setFinalStatus("completed");
diagnostics.publish("complete response");
assert.equal(captured.finalStatus, "completed");
assert.equal(captured.mode, "coding");
assert.equal(captured.codingSettings.fullReview, false);
assert.equal("autoFix" in captured.codingSettings, false);
assert.equal(captured.codingSettings.workflowProfile, "thorough");
assert.equal(captured.output.characters, "complete response".length);
assert.equal(captured.stages.length, 3);
assert.equal(captured.stages[0].name, "understanding");
assert.equal(captured.stages[0].phase, "understand");
assert.equal(captured.stages[1].name, "generation");
assert.equal(captured.stages[1].phase, "implement", "Diagnostics should group low-level stages into the explicit coding pipeline.");
assert.equal(captured.stages[2].name, "repair");
assert.equal(captured.stages[2].phase, "repair");
assert.equal(captured.tokens.contextSize, 6144);
assert.equal(JSON.stringify(captured).includes("complete response"), false,
  "Diagnostics must not include generated response text.");

let disabledCapture = false;
enabled = false;
const disabled = createSubmissionDiagnostics({
  enabled: true,
  isEnabled: () => enabled,
  startedAt: performance.now(),
  mode: "chat",
  codingSettingsSnapshot: {},
  getTokenStats: () => ({}),
  getActiveRuntimeBackend: () => "unknown",
  getModelPresetId: () => "unknown",
  renderRuntimeDiagnostics: () => { disabledCapture = true; }
});
assert.equal(disabled.startStage(), null);
disabled.finishStage("generation", "completed", null);
disabled.publish("");
assert.equal(disabledCapture, false);

console.log("Submission diagnostics module checks passed.");
