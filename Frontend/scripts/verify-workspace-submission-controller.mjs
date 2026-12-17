import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createWorkspaceSubmissionController } from "../src/workspace-submission-controller.js";
import { createStreamBatcher } from "../src/stream-batcher.js";

class FakeElement {
  constructor() {
    this.className = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.disabled = false;
    this.children = [];
    this.classList = {
      contains: name => this.className.split(/\s+/).includes(name)
    };
  }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = [...items]; }
  remove() { this.removed = true; }
  focus() { this.focused = true; }
  scrollToBottom() {}
}

function makeHarness(generate, overrides = {}) {
  const state = {
    generating: false,
    activeController: null,
    status: "",
    codingProgress: [],
    conversations: {
      chat: [{ role: "system", content: "Chat prompt" }],
      coding: [{ role: "system", content: "Coding prompt" }]
    },
    transcripts: { chat: [], coding: [] },
    saves: 0,
    diagnostics: [],
    runtimeDiagnostics: [],
    outputs: [],
    completionAnnouncements: 0,
    announcementClears: 0
  };
  const workspace = mode => ({
    input: Object.assign(new FakeElement(), { value: "test request" }),
    messages: new FakeElement(),
    scroll: { scrollToBottom() {} },
    sendButton: new FakeElement(),
    stopButton: new FakeElement(),
    attachButton: new FakeElement(),
    clearButton: new FakeElement(),
    systemPrompt: { role: "system", content: mode + " prompt" }
  });
  const ui = { chat: workspace("chat"), coding: workspace("coding") };
  const pending = { chat: [], coding: [] };
  const controller = createWorkspaceSubmissionController({
    getWorkspaceUI: mode => ui[mode],
    clearCompletionAnnouncement: () => { state.announcementClears += 1; },
    announceCompletion: () => { state.completionAnnouncements += 1; },
    getEngine: () => ({}),
    getIsGenerating: () => state.generating,
    setIsGenerating: value => { state.generating = value; },
    getPendingAttachments: () => pending,
    setStatus: value => { state.status = value; },
    setCodingProgress: value => { state.codingProgress.push(value); },
    buildAttachmentPrompt: text => text,
    codingWelcome: new FakeElement(),
    welcome: new FakeElement(),
    addMessage: (_text, role) => {
      const element = new FakeElement();
      element.role = role;
      if (role === "thinking") element.className = "message--thinking";
      state.outputs.push(element);
      return element;
    },
    getWorkspaceTranscript: mode => state.transcripts[mode],
    saveWorkspaceTranscript: () => { state.saves += 1; },
    renderPendingAttachments: () => {},
    updatePerformanceUI: () => {},
    setActiveGenerationUI: () => {},
    getActiveGenerationController: () => state.activeController,
    setActiveGenerationController: value => { state.activeController = value; },
    createTokenStats: contextSize => ({
      contextSize, promptTokens: 0, outputAllowance: 0, generatedTokens: 0,
      attempts: 0, continuations: 0, truncated: false, continuationFailed: false,
      requests: [], omittedRequestRecords: 0
    }),
    getActivePerformanceConfig: () => ({ n_ctx: 4096 }),
    createStreamBatcher,
    isRuntimeDiagnosticsEnabled: () => overrides.runtimeDiagnosticsEnabled === true,
    maxHistoryMessages: overrides.maxHistoryMessages ?? 4,
    generateWithContinuations: generate(state),
    getCodingSettings: () => overrides.codingSettings || { autoContinue: false, autoFix: true, fullReview: false },
    getGenerationSettings: () => overrides.generationSettings || {
      temperature: 0.2, topK: 40, topP: 0.9, repeatPenalty: 1.05, reasoningMode: "auto"
    },
    runHtmlInSandbox: overrides.runHtmlInSandbox || (async () => ({ status: "passed", errors: [] })),
    reviewCodingOutput: overrides.reviewCodingOutput || (async () => ({ reply: "", stats: {} })),
    generateCodingTestPlan: overrides.generateCodingTestPlan || (async () => ({ valid: false, tests: [], reason: "not_configured" })),
    mergeTokenStats: overrides.mergeTokenStats || (() => {}),
    looksLikeCode: overrides.looksLikeCode || (() => false),
    renderRuntimeDiagnostics: stats => state.runtimeDiagnostics.push(stats),
    getActiveRuntimeBackend: () => "cpu",
    getModelPresetId: () => overrides.modelPresetId || "test-model",
    addDiagnostic: (...entry) => state.diagnostics.push(entry),
    getWorkspaceConversation: mode => state.conversations[mode],
    setWorkspaceConversation: (mode, messages) => { state.conversations[mode] = messages; },
    renderAssistantMarkdown: (element, text) => { element.textContent = text; },
    hasEditedFilePayload: () => false,
    addEditedFileActions: () => {}
  });
  return { submit: controller, state, ui };
}

function thinkingOutput(harness) {
  return harness.state.outputs.find(element => element.role === "thinking");
}

globalThis.document = { createElement: () => new FakeElement() };
globalThis.window = {
  matchMedia: () => ({ matches: true }),
  setTimeout
};

const mainSource = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const controllerSource = await readFile(new URL("../src/workspace-submission-controller.js", import.meta.url), "utf8");
const workspaceStyles = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
assert.match(workspaceStyles, /\.message--thinking::after\s*\{[\s\S]*?animation:\s*thinking-dots-pulse/,
  "Pipeline progress messages should show an animated activity indicator.");
assert.match(workspaceStyles, /prefers-reduced-motion:\s*reduce/,
  "Progress animation must respect reduced-motion preferences.");
assert.match(workspaceStyles, /\.message--thinking\s*\{[\s\S]*?background:\s*rgba\(48, 54, 64/,
  "Pipeline progress messages should use a neutral grey bubble.");

assert.match(mainSource, /const MAX_HISTORY_MESSAGES = 8;/,
  "Jimmy should retain up to eight recent messages across workspaces.");
assert.match(mainSource, /const MAX_AUTO_CONTINUATIONS = 2;/,
  "Automatic coding continuation must have a bounded request budget.");
assert.match(mainSource, /maxAutoContinuations: MAX_AUTO_CONTINUATIONS/,
  "The application must pass its shared continuation cap to the workspace controller.");
assert.match(controllerSource, /maxContinuations: mode === "coding" && codingSettingsSnapshot\.autoContinue \? maxAutoContinuations : 0/,
  "Coding continuation must use the explicitly configured bounded request budget.");
assert.match(mainSource, /maxContinuations: MAX_AUTO_CONTINUATIONS,/,
  "AI review continuation must use the same bounded request budget.");
assert.match(mainSource, /continuationBaseMessages = Array\.isArray\(options\.messages\) \? options\.messages\.slice\(0, -1\) : \[\]/,
  "Continuation requests must retain prior conversation context.");
assert.match(mainSource, /currentMessages = \[\.\.\.continuationBaseMessages, \{ role: "user", content: continuationPrompt \}\]/,
  "Continuation requests must replace only the latest task prompt, not discard earlier requirements.");

const reasoningProgress = makeHarness(() => async ({ onReasoning, onChunk }) => {
  onReasoning?.("reasoning_content");
  onChunk("A generated answer.");
  return { reply: "A generated answer.", stats: { truncated: false } };
});
await reasoningProgress.submit({ preventDefault() {} }, "coding");
assert.ok(reasoningProgress.state.codingProgress.includes("Reasoning before code…"),
  "Coding should show when a thinking model is reasoning before visible code arrives.");

const successful = makeHarness(() => async ({ onChunk }) => {
  onChunk("A complete reply.");
  return { reply: "A complete reply.", stats: { truncated: false } };
});
await successful.submit({ preventDefault() {} }, "chat");
assert.equal(successful.state.conversations.chat.at(-1).content, "A complete reply.");
assert.equal(successful.state.transcripts.chat.at(-1).content, "A complete reply.");
assert.equal(successful.state.generating, false, "Successful generation must release the workspace lock.");
assert.equal(successful.state.activeController, null, "Successful generation must clear its abort controller.");
assert.equal(successful.state.status, "Ready", "Successful generation should restore the ready state.");
assert.equal(successful.state.completionAnnouncements, 1, "A completed response should trigger one concise accessibility announcement.");
assert.equal(successful.state.announcementClears, 1, "A new response should clear the previous completion announcement.");
assert.equal(successful.ui.chat.input.disabled, false);
assert.equal(successful.ui.coding.input.disabled, false);

const interrupted = makeHarness(() => async ({ onChunk }) => {
  onChunk("Partial response");
  const error = new Error("Worker disconnected");
  error.partialReply = "Partial response";
  throw error;
});
await interrupted.submit({ preventDefault() {} }, "coding");
assert.equal(interrupted.state.conversations.coding.length, 1,
  "An interrupted Coding run must not save an incomplete implementation as an assistant turn.");
assert.equal(interrupted.state.transcripts.coding.some(message => message.content === "Partial response"), false,
  "An interrupted Coding run must not reveal or persist partial generated code.");
assert.equal(interrupted.state.status, "Ready · generation error");
assert.equal(interrupted.state.completionAnnouncements, 0, "An interrupted response must not be announced as complete.");
assert.equal(interrupted.state.generating, false);
assert.equal(interrupted.state.activeController, null);
assert.ok(interrupted.state.saves >= 2, "User and partial assistant turns should both be persisted.");

const originalHtml = "<!doctype html><html><body><button>Original</button></body></html>";
const correctedHtml = "<!doctype html><html><body><button>Corrected</button></body></html>";
const sampleRequestDiagnostics = (stage, stageMode = null) => ({
  stage,
  stageMode,
  attempt: 1,
  kind: "initial",
  modelPresetId: "test-model",
  contextSize: 4096,
  promptTokensEstimate: 18,
  promptTokensReported: 18,
  promptMessagesTrimmed: 1,
  promptBudget: 900,
  requestedResponseTokens: 1024,
  responseAllowance: 3000,
  completionTokensReported: 42,
  outputTokensEstimated: 38,
  totalTokensReported: 60,
  reasoningTokens: 4,
  finishReason: "stop",
  stopped: false,
  timing: {
    promptFitMs: 5, streamSetupMs: 10, timeToFirstStreamChunkMs: 3,
    timeToFirstVisibleTextMs: 18, timeToFirstReasoningFieldMs: null,
    streamDurationMs: 22, visibleContentSpanMs: 18, tokenCountMs: 2, totalRequestMs: 40
  },
  stream: {
    chunkCount: 6, contentChunkCount: 4, reasoningChunkCount: 0,
    contentCharacters: 90, reasoningCharacters: 0, reasoningFields: []
  },
  sampling: { temperature: 0.3, topK: 40, topP: 0.9, repeatPenalty: 1.05 }
});

let sandboxCalls = 0;
let reviewCalls = 0;
const fastPass = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  maxHistoryMessages: 8,
  codingSettings: { autoContinue: false, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    sandboxCalls += 1;
    return { status: "passed", errors: [] };
  },
  reviewCodingOutput: async () => {
    reviewCalls += 1;
    return { reply: reviewCalls === 1 ? correctedHtml : "NO_CHANGES", stats: { truncated: false } };
  }
});
await fastPass.submit({ preventDefault() {} }, "coding");
assert.equal(sandboxCalls, 2, "Generated HTML and any semantic-review correction must be sandbox-tested.");
assert.equal(reviewCalls, 2, "A correction must receive a fresh independent review after verification.");
assert.ok(fastPass.state.codingProgress.includes("Writing code…"), "Coding should show when code generation starts.");
assert.ok(fastPass.state.codingProgress.includes("Generating code…"), "Coding should show when streamed code generation begins.");
assert.equal(fastPass.state.conversations.coding.at(-1).content, correctedHtml,
  "A semantic-review correction should be kept when the corrected HTML passes the sandbox.");
assert.ok(fastPass.state.codingProgress.includes("Testing HTML…"), "The Coding workspace should show the sandbox-test step.");
assert.equal(fastPass.state.codingProgress.at(-1), "", "The progress line should clear when testing finishes.");
assert.match(thinkingOutput(fastPass).children.at(-1).textContent, /Requirement review repaired the implementation/i);

let releaseFirstSandbox;
let delayedSandboxCalls = 0;
let delayedReviewCalls = 0;
const delayedCoding = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    delayedSandboxCalls += 1;
    if (delayedSandboxCalls === 1) return await new Promise(resolve => { releaseFirstSandbox = resolve; });
    return { status: "passed", errors: [] };
  },
  reviewCodingOutput: async () => {
    delayedReviewCalls += 1;
    return { reply: delayedReviewCalls === 1 ? correctedHtml : "NO_CHANGES", stats: { truncated: false } };
  }
});
const delayedRun = delayedCoding.submit({ preventDefault() {} }, "coding");
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(delayedSandboxCalls, 1, "The agent should reach browser verification before revealing its implementation.");
assert.equal(thinkingOutput(delayedCoding).textContent, "Testing HTML…",
  "Coding should keep its progress state visible while generated code is being tested.");
assert.ok(!JSON.stringify(thinkingOutput(delayedCoding).children).includes(originalHtml),
  "Generated code must not be appended to the visible progress bubble.");
releaseFirstSandbox({ status: "passed", errors: [] });
await delayedRun;
assert.ok(thinkingOutput(delayedCoding).textContent.includes("Corrected"),
  "Only the final reviewed implementation should replace the progress message.");

let releaseFirstSandbox;
let delayedSandboxCalls = 0;
let delayedReviewCalls = 0;
const delayedCoding = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    delayedSandboxCalls += 1;
    if (delayedSandboxCalls === 1) return await new Promise(resolve => { releaseFirstSandbox = resolve; });
    return { status: "passed", errors: [] };
  },
  reviewCodingOutput: async () => {
    delayedReviewCalls += 1;
    return { reply: delayedReviewCalls === 1 ? correctedHtml : "NO_CHANGES", stats: { truncated: false } };
  }
});
const delayedRun = delayedCoding.submit({ preventDefault() {} }, "coding");
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(delayedSandboxCalls, 1, "The agent should reach browser verification before revealing its implementation.");
assert.equal(thinkingOutput(delayedCoding).textContent, "Testing HTML…",
  "Coding should keep its progress state visible while generated code is being tested.");
assert.ok(!JSON.stringify(thinkingOutput(delayedCoding).children).includes(originalHtml),
  "Generated code must not be appended to the visible progress bubble.");
releaseFirstSandbox({ status: "passed", errors: [] });
await delayedRun;
assert.ok(thinkingOutput(delayedCoding).textContent.includes("Corrected"),
  "Only the final reviewed implementation should replace the progress message.");

let correctionContext = "";
let correctionMode = "";
sandboxCalls = 0;
reviewCalls = 0;
const autoCorrected = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return {
    reply: originalHtml,
    stats: {
      contextSize: 4096, promptTokens: 18, outputAllowance: 3000,
      generatedTokens: 42, attempts: 1, continuations: 0,
      truncated: false, continuationFailed: false,
      requests: [sampleRequestDiagnostics("generation")]
    }
  };
}, {
  runtimeDiagnosticsEnabled: true,
  codingSettings: { autoContinue: false, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    sandboxCalls += 1;
    return sandboxCalls === 1
      ? { status: "failed", reason: "ReferenceError: score is not defined", errors: [{ message: "ReferenceError: score is not defined", line: 12 }] }
      : { status: "passed", errors: [] };
  },
  reviewCodingOutput: async (_request, code, _history, _signal, context, mode) => {
    reviewCalls += 1;
    if (reviewCalls === 1) {
      correctionContext = context;
      correctionMode = mode;
    }
    return {
      reply: reviewCalls === 1 ? correctedHtml : "NO_CHANGES",
      stats: {
        contextSize: 4096, promptTokens: 18, outputAllowance: 3000,
        generatedTokens: 42, attempts: 1, continuations: 0,
        truncated: false, continuationFailed: false,
        requests: [sampleRequestDiagnostics("ai-review", reviewCalls === 1 ? "requirements" : "correction")]
      }
    };
  },
  mergeTokenStats: (target, source) => {
    target.requests.push(...(source.requests || []));
    target.attempts += source.attempts || 0;
    target.promptTokens += source.promptTokens || 0;
    target.outputAllowance += source.outputAllowance || 0;
    target.generatedTokens += source.generatedTokens || 0;
    target.continuations += source.continuations || 0;
  }
});
await autoCorrected.submit({ preventDefault() {} }, "coding");
assert.equal(reviewCalls, 2, "A corrected implementation must be reviewed again after browser verification.");
assert.equal(correctionMode, "requirements", "Generated code must receive the mandatory requirements audit.");
assert.match(correctionContext, /Browser runtime errors/i);
assert.match(correctionContext, /score is not defined/, "An empty errors array must not hide the sandbox reason.");
assert.equal(sandboxCalls, 2, "Corrected HTML must be sandbox-verified before replacing the original.");
assert.equal(autoCorrected.state.conversations.coding.at(-1).content, correctedHtml);
assert.ok(autoCorrected.state.codingProgress.includes("Checking requested features…"), "The Coding workspace should show when the semantic requirements audit is running.");
assert.ok(autoCorrected.state.codingProgress.includes("Re-running browser and requirement tests…"), "The Coding workspace should show when corrected HTML is being re-verified.");
assert.equal(autoCorrected.state.codingProgress.at(-1), "");
assert.match(thinkingOutput(autoCorrected).children.at(-1).textContent, /repaired.*follow-up review passed/i);
const correctionDiagnostics = autoCorrected.state.runtimeDiagnostics.at(-1);
assert.equal(correctionDiagnostics.mode, "coding");
assert.deepEqual(correctionDiagnostics.codingSettings, {
  autoContinue: false, autoFix: true, fullReview: false
});
assert.equal(correctionDiagnostics.finalStatus, "completed");
assert.deepEqual(correctionDiagnostics.stages.map(stage => stage.name), [
  "planning", "generation", "static-analysis", "sandbox-test", "ai-review", "final-verification"
], "Coding diagnostics must preserve the actual iterative agent stage order.");
assert.equal(correctionDiagnostics.stages[0].status, "completed");
assert.equal(correctionDiagnostics.stages[1].status, "completed");
assert.equal(correctionDiagnostics.stages[2].status, "passed");
assert.equal(correctionDiagnostics.stages[3].status, "failed");
assert.equal(correctionDiagnostics.stages[3].scope, "load_runtime_and_safe_interaction_smoke_test");
assert.equal(correctionDiagnostics.stages[4].status, "completed");
assert.equal(correctionDiagnostics.stages[4].mode, "requirements");
assert.equal(correctionDiagnostics.stages[4].outcome, "corrected");
assert.equal(correctionDiagnostics.stages[5].status, "passed");
assert.equal(correctionDiagnostics.stages[5].scope, "static_analysis_and_load_runtime_safe_interaction");
assert.deepEqual(correctionDiagnostics.requests.map(request => request.stage), [
  "generation", "ai-review", "ai-review"
], "Each independent review round must be represented in diagnostics.");
assert.equal(correctionDiagnostics.tokens.attempts, 3);
assert.equal(correctionDiagnostics.stages[4].reviewRounds, 2);
assert.equal(correctionDiagnostics.stages[4].verificationRuns, 1);
assert.equal(correctionDiagnostics.stages[4].repairBudget, 3);
assert.doesNotMatch(JSON.stringify(correctionDiagnostics), /<html|Original|Corrected|test request/,
  "Detailed diagnostics must never include prompts or generated code.");

const mutableCodingSettings = { autoContinue: false, autoFix: false, fullReview: false };
const mutableGenerationSettings = {
  temperature: 0.2, topK: 40, topP: 0.9, repeatPenalty: 1.05, reasoningMode: "auto"
};
let observedSnapshot = null;
let observedContinuationLimit = null;
let snapshotReviewCalls = 0;
let observedReviewSnapshot = null;
const settingsSnapshot = makeHarness(() => async options => {
  observedSnapshot = options.settingsSnapshot;
  observedContinuationLimit = options.maxContinuations;
  mutableCodingSettings.autoContinue = true;
  mutableCodingSettings.autoFix = true;
  mutableCodingSettings.fullReview = true;
  mutableGenerationSettings.temperature = 1.8;
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: mutableCodingSettings,
  generationSettings: mutableGenerationSettings,
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "failed", reason: "The sandbox runtime was unavailable.", errors: [] }),
  reviewCodingOutput: async (_request, _reply, _history, _signal, _context, _mode, reviewSnapshot) => {
    snapshotReviewCalls += 1;
    observedReviewSnapshot = reviewSnapshot;
    return { reply: snapshotReviewCalls === 1 ? correctedHtml : "NO_CHANGES", stats: { truncated: false } };
  }
});
await settingsSnapshot.submit({ preventDefault() {} }, "coding");
assert.equal(observedContinuationLimit, 0, "Continuation behavior must use the settings captured when submission starts.");
assert.deepEqual(observedSnapshot.coding, {
  autoContinue: false, autoFix: false, fullReview: false
}, "Coding settings must be snapshotted before asynchronous generation.");
assert.equal(observedSnapshot.generation.temperature, 0.2,
  "Sampling settings must be snapshotted before asynchronous generation.");
assert.equal(snapshotReviewCalls, 2,
  "The corrected candidate must be reviewed again using the submission's captured settings.");
assert.deepEqual(observedReviewSnapshot.coding, {
  autoContinue: false, autoFix: false, fullReview: false
}, "The semantic review must use the same immutable settings snapshot as initial generation.");

let fullReviewMode = "";
sandboxCalls = 0;
reviewCalls = 0;
const fullReview = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, fullReview: true },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    sandboxCalls += 1;
    return { status: "passed", errors: [] };
  },
  reviewCodingOutput: async (_request, _reply, _history, _signal, context, mode) => {
    fullReviewMode = mode;
    reviewCalls += 1;
    if (reviewCalls === 1) assert.equal(mode, "full");
    else assert.equal(mode, "correction");
    assert.match(context, /Browser verification passed/i);
    return { reply: reviewCalls === 1 ? correctedHtml : "NO_CHANGES", stats: { truncated: false } };
  }
});
await fullReview.submit({ preventDefault() {} }, "coding");
assert.equal(reviewCalls, 2, "Full review must independently recheck any corrected candidate.");
assert.equal(fullReviewMode, "correction");
assert.ok(fullReview.state.codingProgress.includes("Full AI review…"), "The Coding workspace should show when full AI review is running.");
assert.equal(sandboxCalls, 2, "Changed output from a full review must be sandbox-verified.");
assert.equal(fullReview.state.conversations.coding.at(-1).content, correctedHtml);
assert.match(thinkingOutput(fullReview).children.at(-1).textContent, /Full AI review complete/i);

sandboxCalls = 0;
reviewCalls = 0;
const unchangedFullReview = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, fullReview: true },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    sandboxCalls += 1;
    return { status: "passed", errors: [] };
  },
  reviewCodingOutput: async () => {
    reviewCalls += 1;
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  }
});
await unchangedFullReview.submit({ preventDefault() {} }, "coding");
assert.equal(reviewCalls, 1);
assert.equal(sandboxCalls, 1, "An unchanged review should not trigger a redundant second sandbox run.");
assert.equal(unchangedFullReview.state.conversations.coding.at(-1).content, originalHtml);
assert.match(thinkingOutput(unchangedFullReview).children.at(-1).textContent, /Full AI review complete/i);

const proseReview = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, fullReview: true },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "passed", errors: [] }),
  reviewCodingOutput: async () => ({ reply: "The code looks fine.", stats: { truncated: false } })
});
await proseReview.submit({ preventDefault() {} }, "coding");
assert.equal(proseReview.state.conversations.coding.at(-1).content, originalHtml,
  "A prose-only review must never replace the original code.");
assert.match(thinkingOutput(proseReview).children.at(-1).textContent, /did not return a complete code response/i);

sandboxCalls = 0;
const failedVerification = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    sandboxCalls += 1;
    return sandboxCalls === 1
      ? { status: "failed", errors: [{ message: "syntax error" }] }
      : { status: "failed", errors: [{ message: "syntax error remains" }] };
  },
  reviewCodingOutput: async (_request, code) => ({ reply: code === originalHtml ? correctedHtml : "NO_CHANGES", stats: { truncated: false } })
});
await failedVerification.submit({ preventDefault() {} }, "coding");
assert.equal(failedVerification.state.conversations.coding.at(-1).content, originalHtml,
  "A correction that fails sandbox verification must not replace the original code.");
assert.match(thinkingOutput(failedVerification).children.at(-1).textContent, /failed sandbox verification/i);

const truncatedReview = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, fullReview: true },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "passed", errors: [] }),
  reviewCodingOutput: async () => ({ reply: correctedHtml, stats: { truncated: true } })
});
await truncatedReview.submit({ preventDefault() {} }, "coding");
assert.equal(truncatedReview.state.conversations.coding.at(-1).content, originalHtml,
  "A truncated review must preserve the original code.");
assert.match(thinkingOutput(truncatedReview).children.at(-1).textContent, /reached its output limit/i);

let skippedReviewCalls = 0;
const skippedSandbox = makeHarness(() => async ({ onChunk }) => {
  onChunk("const answer = 42;");
  return { reply: "const answer = 42;", stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, fullReview: false },
  looksLikeCode: value => /const answer/.test(value),
  runHtmlInSandbox: async () => ({ status: "skipped", reason: "No complete HTML document was found.", errors: [] }),
  reviewCodingOutput: async () => {
    skippedReviewCalls += 1;
    return { reply: skippedReviewCalls === 1 ? "const answer = 43;" : "NO_CHANGES", stats: { truncated: false } };
  }
});
await skippedSandbox.submit({ preventDefault() {} }, "coding");
assert.equal(skippedReviewCalls, 2, "Code snippets must receive a requirements audit and a post-correction review even when browser execution is unavailable.");
assert.equal(skippedSandbox.state.conversations.coding.at(-1).content, "const answer = 43;");
assert.match(thinkingOutput(skippedSandbox).children.at(-1).textContent, /browser verification was inconclusive/i);

let disabledAutoFixCalls = 0;
const disabledAutoFix = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, autoFix: false, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "failed", errors: [{ message: "runtime error" }] }),
  reviewCodingOutput: async () => {
    disabledAutoFixCalls += 1;
    return { reply: correctedHtml, stats: { truncated: false } };
  }
});
await disabledAutoFix.submit({ preventDefault() {} }, "coding");
assert.equal(disabledAutoFixCalls, 4, "Unresolved runtime errors must trigger bounded repair and re-review attempts.");
assert.equal(disabledAutoFix.state.conversations.coding.at(-1).content, originalHtml,
  "A semantic-review change that still has confirmed runtime errors must be rejected.");
assert.match(thinkingOutput(disabledAutoFix).children.at(-1).textContent, /failed sandbox verification/i);


const incompleteSingleFileApp = `<!doctype html><html><head><script src="app.js"></script></head><body>
  <main><h1>Example app</h1><button id="actionButton">Run</button></main>
  <script>
    document.getElementById("actionButton").addEventListener("click", () => {});
  </script>
</body></html>`;
let staticReviewContext = "";
let staticReviewCalls = 0;
const staticAuditRejected = makeHarness(() => async ({ onChunk }) => {
  onChunk(incompleteSingleFileApp);
  return { reply: incompleteSingleFileApp, stats: { truncated: false } };
}, {
  runtimeDiagnosticsEnabled: true,
  codingSettings: { autoContinue: false, autoFix: true, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "timeout", errorCategory: "bridge_startup_timeout", reason: "bridge did not start", errors: [] }),
  reviewCodingOutput: async (_request, _reply, _history, _signal, context, mode) => {
    staticReviewContext = context;
    staticReviewCalls += 1;
    if (mode === "correction") assert.match(context, /Static implementation findings/);
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  }
});
staticAuditRejected.ui.coding.input.value = "Create a small web app that runs in a single HTML file.";
await staticAuditRejected.submit({ preventDefault() {} }, "coding");
assert.match(staticReviewContext, /single_file_boundary/);
assert.equal(staticReviewCalls, 4, "Unresolved static findings must receive bounded correction retries rather than a single retry.");
assert.equal(staticAuditRejected.state.conversations.coding.at(-1).content, incompleteSingleFileApp,
  "An unchanged AI review must not silently accept code with concrete static requirement failures.");
assert.match(thinkingOutput(staticAuditRejected).children.at(-1).textContent, /Static analysis found missing or incomplete requirements/i);
const staticStages = staticAuditRejected.state.runtimeDiagnostics.at(-1).stages;
assert.equal(staticStages.find(stage => stage.name === "static-analysis").status, "findings");
assert.ok(staticStages.find(stage => stage.name === "static-analysis").findingCount >= 1);


const tutorialOnlyReply = "Here is a high-level overview of the steps and the code you would need. First set up the HTML, then add JavaScript.";
let tutorialReviewCalls = 0;
const tutorialRejected = makeHarness(() => async ({ onChunk }) => {
  onChunk(tutorialOnlyReply);
  return { reply: tutorialOnlyReply, stats: { truncated: false } };
}, {
  runtimeDiagnosticsEnabled: true,
  codingSettings: { autoContinue: false, autoFix: true, fullReview: false },
  looksLikeCode: () => false,
  runHtmlInSandbox: async () => ({ status: "skipped", reason: "No complete HTML document was found.", errors: [] }),
  reviewCodingOutput: async () => {
    tutorialReviewCalls += 1;
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  }
});
tutorialRejected.ui.coding.input.value = "Create a small web app that runs in a single HTML file.";
await tutorialRejected.submit({ preventDefault() {} }, "coding");
assert.equal(tutorialReviewCalls, 4, "A prose-only response must receive bounded attempts to produce the missing artifact.");
assert.match(thinkingOutput(tutorialRejected).children.at(-1).textContent, /Static analysis found missing or incomplete requirements/i);
assert.ok(tutorialRejected.state.runtimeDiagnostics.at(-1).stages.some(stage =>
  stage.name === "static-analysis" && stage.findingCategories.includes("missing_artifact")
));

const acceptancePlan = { valid: true, totalSteps: 2, tests: [{ name: "The main action updates the result", steps: [
  { action: "click", selector: "#action" },
  { assert: "text_equals", selector: "#result", value: "Done" }
] }] };
let sandboxAcceptanceRuns = 0;
let acceptanceReviewCalls = 0;
let receivedPlanCount = 0;
const acceptanceRepair = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  looksLikeCode: value => /<html/i.test(value),
  generateCodingTestPlan: async () => acceptancePlan,
  runHtmlInSandbox: async (_code, _timeout, plan) => {
    receivedPlanCount += Array.isArray(plan?.tests) ? plan.tests.length : 0;
    sandboxAcceptanceRuns += 1;
    return sandboxAcceptanceRuns === 1
      ? { status: "failed", errors: [], testResults: { passed: 0, failed: 1, total: 1, stepsPassed: 1, stepsFailed: 1, tests: [{ name: "The main action updates the result", passed: false, steps: [{ index: 0, passed: true, action: "click", detail: "" }, { index: 1, passed: false, action: "text_equals", detail: "Expected Done; observed empty" }] }] } }
      : { status: "passed", errors: [], testResults: { passed: 1, failed: 0, total: 1, stepsPassed: 2, stepsFailed: 0, tests: [{ name: "The main action updates the result", passed: true, steps: [] }] } };
  },
  reviewCodingOutput: async (_request, code, _history, _signal, context, mode) => {
    acceptanceReviewCalls += 1;
    if (acceptanceReviewCalls === 1) {
      assert.match(context, /Requirement-driven acceptance tests: 0 tests passed, 1 failed/);
      assert.match(context, /Expected Done/);
      return { reply: correctedHtml, stats: { truncated: false } };
    }
    assert.equal(mode, "correction");
    assert.match(context, /1 tests passed, 0 failed/);
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  }
});
acceptanceRepair.ui.coding.input.value = "Create a small HTML app.";
await acceptanceRepair.submit({ preventDefault() {} }, "coding");
assert.equal(sandboxAcceptanceRuns, 2, "The corrected candidate must be re-executed against the same acceptance suite; observed runs: " + sandboxAcceptanceRuns + ", plan deliveries: " + receivedPlanCount + ".");
assert.equal(acceptanceReviewCalls, 2, "A failed requirement-driven test must trigger correction and a fresh review; observed calls: " + acceptanceReviewCalls + ".");
assert.equal(receivedPlanCount, 2, "The same validated acceptance suite must be reused for each candidate.");
assert.equal(acceptanceRepair.state.conversations.coding.at(-1).content, correctedHtml);
assert.ok(acceptanceRepair.state.codingProgress.some(value => /acceptance tests/i.test(value)));

console.log("Workspace submission and sandbox-review lifecycle tests passed.");


let inconclusiveReviewCalls = 0;
const timedOutSandbox = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  runtimeDiagnosticsEnabled: true,
  codingSettings: { autoContinue: false, autoFix: true, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "timeout", errorCategory: "bridge_startup_timeout", reason: "watchdog elapsed", errors: [] }),
  reviewCodingOutput: async (_request, code) => {
    inconclusiveReviewCalls += 1;
    return { reply: code === originalHtml ? correctedHtml : "NO_CHANGES", stats: { truncated: false } };
  }
});
await timedOutSandbox.submit({ preventDefault() {} }, "coding");
assert.equal(inconclusiveReviewCalls, 2, "A sandbox timeout must not suppress the independent requirements audit or the post-repair review.");
assert.equal(timedOutSandbox.state.conversations.coding.at(-1).content, correctedHtml,
  "A semantic correction may be retained when re-verification is inconclusive, with that limitation reported.");
assert.equal(timedOutSandbox.state.runtimeDiagnostics.at(-1).stages.find(stage => stage.name === "sandbox-test").errorCategory, "bridge_startup_timeout");
assert.equal(timedOutSandbox.state.runtimeDiagnostics.at(-1).stages.find(stage => stage.name === "ai-review").mode, "requirements",
  "Diagnostics must show that the requirements audit ran despite the sandbox timeout.");
assert.equal(timedOutSandbox.state.runtimeDiagnostics.at(-1).stages.find(stage => stage.name === "final-verification").status, "timeout");

let infrastructureReviewCalls = 0;
const infrastructureFailure = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  runtimeDiagnosticsEnabled: true,
  codingSettings: { autoContinue: false, autoFix: true, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "failed", reason: "private message bridge unavailable", errors: [] }),
  reviewCodingOutput: async (_request, code) => {
    infrastructureReviewCalls += 1;
    return { reply: code === originalHtml ? correctedHtml : "NO_CHANGES", stats: { truncated: false } };
  }
});
await infrastructureFailure.submit({ preventDefault() {} }, "coding");
assert.equal(infrastructureReviewCalls, 2,
  "A sandbox infrastructure failure must not suppress semantic requirements review or post-repair review.");
assert.equal(infrastructureFailure.state.conversations.coding.at(-1).content, correctedHtml,
  "A requirements correction may be retained when sandbox verification is inconclusive.");

assert.equal(infrastructureFailure.state.runtimeDiagnostics.at(-1).stages.find(stage => stage.name === "sandbox-test").errorCategory, "sandbox_error",
  "A sandbox bridge failure without page errors must be classified as infrastructure, not a generated-code runtime error.");
