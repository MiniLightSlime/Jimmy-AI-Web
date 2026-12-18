import assert from "node:assert/strict";
import { collectChatStream } from "../src/stream-reader.js";
import { createRuntimeDiagnostics } from "../src/runtime-diagnostics.js";
import { addRequestTokenStats, createTokenStats, mergeTokenStats } from "../src/generation-diagnostics.js";

async function* makeStream() {
  yield {
    choices: [{
      delta: {
        reasoning_content: "private reasoning ",
        content: "Visible "
      },
      finish_reason: null
    }]
  };
  yield {
    choices: [{
      delta: {
        reasoning_content: "must not be copied",
        content: "reply"
      },
      finish_reason: null
    }]
  };
  yield {
    choices: [{ delta: {}, finish_reason: "stop" }],
    timings: { prompt_ms: 200, predicted_ms: 800, predicted_n: 18, predicted_per_second: 12.5 },
    usage: {
      prompt_tokens: 24,
      completion_tokens: 18,
      total_tokens: 42,
      completion_tokens_details: { reasoning_tokens: 11 }
    }
  };
}

let clock = 0;
const reasoningNotices = [];
const result = await collectChatStream(makeStream(), {
  onReasoning: (piece, field) => reasoningNotices.push({ piece, field }),
  collectMetrics: true,
  now: () => {
    clock += 10;
    return clock;
  }
});
assert.equal(result.reply, "Visible reply", "Only visible content should be returned as the assistant reply.");
assert.equal(result.finishReason, "stop");
assert.deepEqual(result.timings, { prompt_ms: 200, predicted_ms: 800, predicted_n: 18, predicted_per_second: 12.5 });
assert.deepEqual(result.usage, {
  promptTokens: 24,
  completionTokens: 18,
  totalTokens: 42,
  reasoningTokens: 11
});
assert.equal(result.metrics.chunkCount, 3);
assert.equal(result.metrics.contentChunkCount, 2);
assert.equal(result.metrics.reasoningChunkCount, 2);
assert.equal(result.metrics.contentCharacters, "Visible reply".length);
assert.equal(result.metrics.reasoningCharacters, "private reasoning ".length + "must not be copied".length);
assert.deepEqual(result.metrics.reasoningFields, ["reasoning_content"]);
assert.deepEqual(reasoningNotices, [
  { piece: "private reasoning ", field: "reasoning_content" },
  { piece: "must not be copied", field: "reasoning_content" }
], "The live UI callback should receive each model-emitted reasoning chunk and its field.");
assert.ok(Number.isFinite(result.metrics.timeToFirstChunkMs));
assert.ok(Number.isFinite(result.metrics.timeToFirstContentMs));
assert.ok(Number.isFinite(result.metrics.timeToFirstReasoningMs));
assert.ok(Number.isFinite(result.metrics.visibleContentSpanMs));
assert.ok(Number.isFinite(result.metrics.streamDurationMs));
assert.equal(result.reasoning, "private reasoning must not be copied",
  "Model-emitted reasoning should be available separately from the assistant reply.");
assert.doesNotMatch(JSON.stringify(result.metrics), /private reasoning|must not be copied/,
  "Stream metrics must count reasoning metadata without retaining reasoning text.");

const noMetricsReasoningNotices = [];
const withoutMetrics = await collectChatStream(makeStream(), {
  onReasoning: (piece, field) => noMetricsReasoningNotices.push({ piece, field })
});
assert.equal(withoutMetrics.reply, "Visible reply");
assert.deepEqual(noMetricsReasoningNotices, [
  { piece: "private reasoning ", field: "reasoning_content" },
  { piece: "must not be copied", field: "reasoning_content" }
], "Live reasoning display must work even when detailed diagnostics are disabled.");
assert.equal(withoutMetrics.metrics, null,
  "Detailed stream instrumentation should stay off when diagnostics are disabled.");

const summary = { textContent: "" };
const log = { textContent: "" };
const render = createRuntimeDiagnostics(summary, log);
render({
  backend: "cpu",
  mode: "coding",
  modelPresetId: "lfm2.5-1.2b-thinking",
  finalStatus: "completed",
  pipelineMs: 2400,
  output: { words: 3, characters: 18 },
  codingSettings: { autoContinue: true, autoFix: true, fullReview: false },
  stages: [
    { name: "planning", status: "completed", durationMs: 12, requirementCount: 4 },
    { name: "generation", status: "completed", durationMs: 1700, attempts: 1, continuations: 0 },
    { name: "static-analysis", status: "findings", durationMs: 3, findingCount: 2, findingCategories: ["missing_interaction", "missing_passive_income"] },
    { name: "sandbox-test", status: "failed", durationMs: 40, errorCount: 1, errorCategory: "runtime_error", scope: "load_runtime_and_safe_interaction_smoke_test", interactionCount: 3, interactionResponses: 2, unresponsiveControlCount: 1 },
    { name: "ai-review", status: "completed", durationMs: 600, mode: "correction", outcome: "corrected", reason: "corrected" },
    { name: "final-verification", status: "passed", durationMs: 35, errorCount: 0 }
  ],
  requests: [{
    stage: "generation",
    stageMode: null,
    attempt: 1,
    kind: "initial",
    modelPresetId: "lfm2.5-1.2b-thinking",
    contextSize: 6144,
    promptTokensEstimate: 120,
    promptTokensReported: 120,
    promptMessagesTrimmed: 2,
    promptBudget: 500,
    requestedResponseTokens: 6000,
    responseAllowance: 5400,
    completionTokensReported: 80,
    outputTokensEstimated: 65,
    totalTokensReported: 200,
    reasoningTokens: 15,
    finishReason: "stop",
    stopped: false,
    errorCategory: null,
    timing: {
      promptFitMs: 80,
      streamSetupMs: 900,
      timeToFirstStreamChunkMs: 100,
      timeToFirstVisibleTextMs: 1080,
      timeToFirstReasoningFieldMs: 990,
      streamDurationMs: 600,
      visibleContentSpanMs: 450,
      tokenCountMs: 10,
      totalRequestMs: 1600
    },
    stream: {
      chunkCount: 22,
      contentChunkCount: 15,
      reasoningChunkCount: 4,
      contentCharacters: 180,
      reasoningCharacters: 70,
      reasoningFields: ["reasoning_content"]
    },
    sampling: {
      temperature: 0.3,
      topK: 50,
      topP: 1,
      repeatPenalty: 1.05,
      reasoningMode: "auto",
      reasoningBudgetTokens: 512
    },
    runtimeTimings: { prompt_ms: 200, predicted_ms: 800, predicted_per_second: 12.5 }
  }],
  tokens: {
    contextSize: 6144,
    promptTokensEstimate: 120,
    promptTokensReported: 120,
    outputAllowance: 5400,
    completionTokensReported: 80,
    outputTokensEstimated: 65,
    reasoningTokensReported: 15,
    totalTokensReported: 200,
    attempts: 1,
    continuations: 0,
    truncated: false,
    continuationFailed: false
  }
});
assert.match(summary.textContent, /Coding run/);
assert.match(log.textContent, /PIPELINE STAGES/);
assert.match(log.textContent, /Implementation planning: completed/);
assert.match(log.textContent, /4 checklist item/);
assert.match(log.textContent, /Static implementation analysis: findings detected/);
assert.match(log.textContent, /2 static finding/);
assert.match(log.textContent, /missing_interaction, missing_passive_income/);
assert.match(log.textContent, /Sandbox test: failed/);
assert.match(log.textContent, /safe visible-control smoke test/);
assert.match(log.textContent, /AI review \/ correction: completed/);
assert.match(log.textContent, /Request 1 — Initial generation/);
assert.match(log.textContent, /Coding options: auto-continue on · auto-fix on · full AI review off/);
assert.match(log.textContent, /Prompt history messages trimmed: 2/);
assert.match(log.textContent, /Requested response target: 6,000/);
assert.match(log.textContent, /Time to first visible text/);
assert.match(log.textContent, /Reasoning tokens reported by runtime: 15/);
assert.match(log.textContent, /Reasoning budget configured: 512/);
assert.match(log.textContent, /generation speed: 12.50 tokens\/sec/);
assert.match(log.textContent, /reasoning_content/);
assert.match(log.textContent, /Reasoning text is never stored/);
assert.doesNotMatch(log.textContent, /secret prompt text|private reasoning|generated html payload/,
  "The formatted diagnostics must not contain prompt, reasoning, or generated-code content.");

const nearLimitNaturalStop = createTokenStats(6144);
addRequestTokenStats(nearLimitNaturalStop, {
  fittedPrompt: { promptTokens: 20, responseTokens: 128 },
  generatedTokens: 126,
  streamResult: { reply: "finished", finishReason: "stop", usage: {} }
}, { stage: "generation", attemptIndex: 0 });
assert.equal(nearLimitNaturalStop.finishReason, "stop",
  "An explicit natural stop must take precedence over a near-limit token estimate.");

const missingFinishReason = createTokenStats(6144);
addRequestTokenStats(missingFinishReason, {
  fittedPrompt: { promptTokens: 20, responseTokens: 128 },
  generatedTokens: 126,
  streamResult: { reply: "partial", finishReason: null, usage: {} }
}, { stage: "generation", attemptIndex: 0 });
assert.equal(missingFinishReason.finishReason, "inferred_length",
  "A near-limit token estimate may infer truncation only when the runtime did not report a finish reason.");

const mergedStats = createTokenStats(4096);
const sourceStats = createTokenStats(6144);
sourceStats.promptTokens = 24;
sourceStats.attempts = 2;
sourceStats.continuations = 1;
sourceStats.requests = [{ stage: "sandbox", attempt: 1 }];
sourceStats.omittedRequestRecords = 3;
mergeTokenStats(mergedStats, sourceStats);
assert.equal(mergedStats.contextSize, 6144);
assert.equal(mergedStats.promptTokens, 24);
assert.equal(mergedStats.attempts, 2);
assert.equal(mergedStats.continuations, 1);
assert.deepEqual(mergedStats.requests, [{ stage: "sandbox", attempt: 1 }]);
assert.equal(mergedStats.omittedRequestRecords, 3);

console.log("Generation stream and diagnostics tests passed.");
