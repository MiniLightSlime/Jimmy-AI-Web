import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createWorkspaceSubmissionController } from "../src/workspace-submission-controller.js";
import { createStreamBatcher } from "../src/stream-batcher.js";

class FakeElement {
  constructor() {
    this.className = "";
    this._textContent = "";
    this.textHistory = [];
    Object.defineProperty(this, "textContent", {
      get: () => this._textContent,
      set: value => {
        this._textContent = String(value ?? "");
        this.textHistory.push(this._textContent);
      }
    });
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
    statusHistory: [],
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
    setStatus: value => { state.status = value; state.statusHistory.push(value); },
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
    generateCodingWithTools: overrides.generateCodingWithTools || null,
    getCodingSettings: () => overrides.codingSettings || { autoContinue: false, fullReview: false },
    getThinkingEnabled: () => overrides.thinkingEnabled === true,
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
    hasEditedFilePayload: overrides.hasEditedFilePayload || (() => false),
    addEditedFileActions: overrides.addEditedFileActions || (() => {})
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

const workspaceStyles = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
assert.match(workspaceStyles, /\.message--thinking\s*\{[\s\S]*?animation:\s*thinking-text-pulse/,
  "The complete thinking message text should animate.");
assert.match(workspaceStyles, /\.coding-progress:not\(\[hidden\]\)\s*\{[\s\S]*?animation:\s*thinking-text-pulse/,
  "The complete Coding progress label should animate.");
assert.match(workspaceStyles, /prefers-reduced-motion:\s*reduce/,
  "Progress animation must respect reduced-motion preferences.");
assert.doesNotMatch(workspaceStyles, /\.message--thinking::after/,
  "Thinking animation should apply to the message text, not appended decorative dots.");
const codingThinkingAlwaysVisible = makeHarness(() => async ({ onChunk }) => {
  onChunk("<html><body>Generated</body></html>");
  return { reply: "<html><body>Generated</body></html>", stats: { truncated: false } };
}, {
  thinkingEnabled: true,
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "passed", errors: [] }),
  reviewCodingOutput: async () => ({ reply: "NO_CHANGES", stats: { truncated: false } })
});
await codingThinkingAlwaysVisible.submit({ preventDefault() {} }, "coding");
const codingThinkingPanel = thinkingOutput(codingThinkingAlwaysVisible).children.find(child => child.className === "message-reasoning");
assert.equal(codingThinkingPanel, undefined,
  "Coding should not show an empty reasoning panel when the model emits no separate reasoning stream.");
assert.match(thinkingOutput(codingThinkingAlwaysVisible).textContent, /<html><body>Generated/,
  "Coding must retain and display the generated response when no separate reasoning stream is available.");

const reasoningProgress = makeHarness(() => async ({ onReasoning, onChunk }) => {
  onReasoning?.("Reasoning starts.", "reasoning_content");
  onChunk("A generated answer.");
  return { reply: "A generated answer.", stats: { truncated: false } };
}, { thinkingEnabled: true });
await reasoningProgress.submit({ preventDefault() {} }, "coding");
const codingProgressStatus = thinkingOutput(reasoningProgress).children.find(child => child.className === "message-reasoning-status");
assert.ok(codingProgressStatus.textHistory.includes("Reasoning before code…"),
  "The Coding Thinking panel should update when reasoning begins.");
assert.ok(codingProgressStatus.textHistory.includes("Generating code…"),
  "The Coding Thinking panel should update when code generation begins.");
assert.ok(reasoningProgress.state.statusHistory.includes("Checking implementation…"),
  "The application status should report the active Coding stage, not the concatenated Thinking panel contents.");
assert.ok(!reasoningProgress.state.statusHistory.some(status => status.includes("Waiting for the model to provide separate reasoning text")),
  "Thinking panel explanatory text must not leak into the application status.");

const visibleReasoning = makeHarness(() => async ({ onReasoning, onChunk }) => {
  onReasoning?.("First thought. ", "reasoning_content");
  onReasoning?.("Second thought.", "reasoning_content");
  onChunk("A readable answer.");
  return { reply: "A readable answer.", stats: { truncated: false } };
}, { thinkingEnabled: true });
await visibleReasoning.submit({ preventDefault() {} }, "chat");
const reasoningPanel = thinkingOutput(visibleReasoning).children.find(child => child.className === "message-reasoning");
assert.ok(reasoningPanel, "Model-emitted reasoning should be attached to its response.");
assert.equal(reasoningPanel.open, false, "Reasoning should collapse when the response completes.");
assert.equal(reasoningPanel.children[1].textContent, "First thought. Second thought.");
assert.equal(visibleReasoning.state.transcripts.chat.at(-1).content, "A readable answer.",
  "Reasoning text must not be written to saved conversation history.");

const stoppedReasoning = makeHarness(() => async ({ onReasoning }) => {
  onReasoning?.("This thought arrived before stopping.", "reasoning_content");
  throw new DOMException("Stopped", "AbortError");
}, { thinkingEnabled: true });
await stoppedReasoning.submit({ preventDefault() {} }, "chat");
const stoppedReasoningPanel = thinkingOutput(stoppedReasoning).children.find(child => child.className === "message-reasoning");
assert.ok(stoppedReasoningPanel && stoppedReasoningPanel.open === false,
  "Visible reasoning should remain available but collapse when generation is stopped.");

let finishChatStream;
const streamingChat = makeHarness(() => async ({ onChunk }) => {
  onChunk("Streaming chat reply.");
  return await new Promise(resolve => {
    finishChatStream = () => resolve({ reply: "Streaming chat reply.", stats: { truncated: false } });
  });
});
const streamingChatRun = streamingChat.submit({ preventDefault() {} }, "chat");
await new Promise(resolve => setTimeout(resolve, 0));
assert.ok(JSON.stringify(thinkingOutput(streamingChat).children).includes("Streaming chat reply."),
  "Chat must display generated text before the model finishes its response.");
finishChatStream();
await streamingChatRun;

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
assert.equal(interrupted.state.completionAnnouncements, 0, "An interrupted response must not be announced as complete.");
assert.equal(interrupted.state.generating, false);
assert.equal(interrupted.state.activeController, null);
assert.ok(interrupted.state.saves >= 1, "The user request should be persisted even when incomplete Coding output is discarded.");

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
assert.equal(fastPass.state.conversations.coding.at(-1).content, correctedHtml,
  "A semantic-review correction should be kept when the corrected HTML passes the sandbox.");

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
assert.equal(delayedSandboxCalls, 1, "The agent should reach browser verification after generating its implementation.");
assert.ok(JSON.stringify(thinkingOutput(delayedCoding).children).includes(originalHtml),
  "Generated code must stream into the visible Coding response while browser verification is running.");
releaseFirstSandbox({ status: "passed", errors: [] });
await delayedRun;
assert.equal(delayedCoding.state.conversations.coding.at(-1).content, correctedHtml,
  "Only the final reviewed implementation should be saved.");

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
assert.ok(correctionContext.length > 0);
assert.equal(sandboxCalls, 2, "Corrected HTML must be sandbox-verified before replacing the original.");
assert.equal(autoCorrected.state.conversations.coding.at(-1).content, correctedHtml);
assert.equal(autoCorrected.state.codingProgress.at(-1), "");
const correctionDiagnostics = autoCorrected.state.runtimeDiagnostics.at(-1);
assert.equal(correctionDiagnostics.mode, "coding");
assert.deepEqual(correctionDiagnostics.codingSettings, {
  autoContinue: false, fullReview: false, workflowProfile: "balanced"
});
assert.equal(correctionDiagnostics.finalStatus, "completed");
assert.deepEqual(correctionDiagnostics.stages.map(stage => stage.name), [
  "understanding", "planning", "generation", "static-analysis", "sandbox-test", "ai-review", "repair", "final-verification"
], "Coding diagnostics must preserve the actual iterative agent stage order.");
assert.deepEqual(correctionDiagnostics.stages.map(stage => stage.phase), [
  "understand", "plan", "implement", "inspect", "execute", "diagnose", "repair", "verify"
]);
assert.equal(correctionDiagnostics.stages[0].status, "completed");
assert.equal(correctionDiagnostics.stages[1].status, "completed");
assert.equal(correctionDiagnostics.stages[2].status, "completed");
assert.equal(correctionDiagnostics.stages[3].status, "passed");
assert.equal(correctionDiagnostics.stages[4].status, "failed");
assert.equal(correctionDiagnostics.stages[5].status, "completed");
assert.equal(correctionDiagnostics.stages[6].status, "verified");
assert.equal(correctionDiagnostics.stages[7].status, "passed");
assert.deepEqual(correctionDiagnostics.requests.map(request => request.stage), [
  "generation", "ai-review", "ai-review"
], "Each independent review round must be represented in diagnostics.");
assert.equal(correctionDiagnostics.tokens.attempts, 3);
assert.equal(correctionDiagnostics.stages[5].reviewRounds, 2);
assert.equal(correctionDiagnostics.stages[5].verificationRuns, 1);
assert.equal(correctionDiagnostics.stages[5].repairBudget, 1);
assert.doesNotMatch(JSON.stringify(correctionDiagnostics), /<html|Original|Corrected|test request/,
  "Detailed diagnostics must never include prompts or generated code.");

const mutableCodingSettings = { autoContinue: false, fullReview: true, profile: "quick" };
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
  mutableCodingSettings.fullReview = false;
  mutableCodingSettings.profile = "thorough";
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
  autoContinue: false, fullReview: true, profile: "quick"
}, "Coding settings must be snapshotted before asynchronous generation.");
assert.equal(observedSnapshot.generation.temperature, 0.2,
  "Sampling settings must be snapshotted before asynchronous generation.");
assert.equal(snapshotReviewCalls, 1,
  "The Quick profile must enforce its own correction budget.");
assert.deepEqual(observedReviewSnapshot.coding, {
  autoContinue: false, fullReview: true, profile: "quick"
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
    assert.ok(context.length > 0);
    return { reply: reviewCalls === 1 ? correctedHtml : "NO_CHANGES", stats: { truncated: false } };
  }
});
await fullReview.submit({ preventDefault() {} }, "coding");
assert.equal(reviewCalls, 2, "Full review must independently recheck any corrected candidate.");
assert.equal(fullReviewMode, "correction");
assert.equal(fullReview.state.conversations.coding.at(-1).content, correctedHtml);


const thoroughHtml = "<!doctype html><html><body><button>Thorough</button></body></html>";
let thoroughReviewCalls = 0;
let thoroughSandboxCalls = 0;
const thoroughWorkflow = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  runtimeDiagnosticsEnabled: true,
  codingSettings: { autoContinue: false, fullReview: false, profile: "thorough" },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    thoroughSandboxCalls += 1;
    return { status: "passed", errors: [] };
  },
  reviewCodingOutput: async () => {
    thoroughReviewCalls += 1;
    return {
      reply: thoroughReviewCalls === 1 ? correctedHtml
        : thoroughReviewCalls === 2 ? thoroughHtml : "NO_CHANGES",
      stats: { truncated: false }
    };
  }
});
await thoroughWorkflow.submit({ preventDefault() {} }, "coding");
assert.equal(thoroughReviewCalls, 3, "Thorough mode should review after each of its two repair attempts.");
assert.equal(thoroughSandboxCalls, 3, "Each Thorough-mode repair must be independently sandbox-verified.");
assert.equal(thoroughWorkflow.state.conversations.coding.at(-1).content, thoroughHtml);
assert.equal(thoroughWorkflow.state.runtimeDiagnostics.at(-1).stages.find(stage => stage.name === "ai-review").repairBudget, 2);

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
assert.equal(failedVerification.state.conversations.coding.at(-1).content, correctedHtml,
  "The latest complete correction should remain the default even when sandbox verification still finds errors.");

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
  codingSettings: { autoContinue: false, fullReview: false },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "timeout", errorCategory: "bridge_startup_timeout", reason: "bridge did not start", errors: [] }),
  reviewCodingOutput: async (_request, _reply, _history, _signal, context, mode) => {
    staticReviewContext = context;
    staticReviewCalls += 1;
    if (mode === "correction") assert.ok(context.length > 0);
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  }
});
staticAuditRejected.ui.coding.input.value = "Create a small web app that runs in a single HTML file.";
await staticAuditRejected.submit({ preventDefault() {} }, "coding");
assert.ok(staticReviewContext.length > 0);
assert.equal(staticReviewCalls, 2, "Static findings should receive one targeted correction attempt by default.");
assert.equal(staticAuditRejected.state.conversations.coding.at(-1).content, incompleteSingleFileApp,
  "An unchanged AI review must not silently accept code with concrete static requirement failures.");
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
  codingSettings: { autoContinue: false, fullReview: false },
  looksLikeCode: () => false,
  runHtmlInSandbox: async () => ({ status: "skipped", reason: "No complete HTML document was found.", errors: [] }),
  reviewCodingOutput: async () => {
    tutorialReviewCalls += 1;
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  }
});
tutorialRejected.ui.coding.input.value = "Create a small web app that runs in a single HTML file.";
await tutorialRejected.submit({ preventDefault() {} }, "coding");
assert.equal(tutorialReviewCalls, 2, "A prose-only response should receive one targeted correction attempt by default.");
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
      assert.ok(context.length > 0);
      return { reply: correctedHtml, stats: { truncated: false } };
    }
    assert.equal(mode, "correction");
    assert.ok(context.length > 0);
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  }
});
acceptanceRepair.ui.coding.input.value = "Create a small HTML app.";
await acceptanceRepair.submit({ preventDefault() {} }, "coding");
assert.equal(sandboxAcceptanceRuns, 2, "The corrected candidate must be re-executed against the same acceptance suite; observed runs: " + sandboxAcceptanceRuns + ", plan deliveries: " + receivedPlanCount + ".");
assert.equal(acceptanceReviewCalls, 2, "A failed requirement-driven test must trigger correction and a fresh review; observed calls: " + acceptanceReviewCalls + ".");
assert.equal(receivedPlanCount, 2, "The same validated acceptance suite must be reused for each candidate.");
assert.equal(acceptanceRepair.state.conversations.coding.at(-1).content, correctedHtml);
assert.ok(acceptanceRepair.state.codingProgress.length > 0);

const createdFile = {
  name: "app.js",
  extension: "js",
  kind: "text",
  isNew: true,
  file: new Blob([], { type: "text/plain;charset=utf-8" }),
  generatedContent: "console.log('created');"
};
let offeredGeneratedFiles = [];
const generatedFileHarness = makeHarness(() => async () => ({
  reply: "Created app.js.",
  stats: { truncated: false }
}), {
  generateCodingWithTools: async () => ({
    reply: "Created app.js.\\n\\napp.js\\n\x60\x60\x60app.js\\nconsole.log('created');\\n\x60\x60\x60",
    stats: { truncated: false },
    generatedFiles: [createdFile]
  }),
  hasEditedFilePayload: (_reply, attachment) => attachment.name === "app.js",
  addEditedFileActions: (_output, attachments) => { offeredGeneratedFiles = attachments; },
  looksLikeCode: () => false
});
await generatedFileHarness.submit({ preventDefault() {} }, "coding");
assert.equal(offeredGeneratedFiles.length, 1,
  "Files created by Coding tools must be included in the downloadable file actions.");
assert.equal(offeredGeneratedFiles[0].name, "app.js");
assert.equal(offeredGeneratedFiles[0].isNew, true);

console.log("Workspace submission and sandbox-review lifecycle tests passed.");


let inconclusiveReviewCalls = 0;
const timedOutSandbox = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  runtimeDiagnosticsEnabled: true,
  codingSettings: { autoContinue: false, fullReview: false },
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
  codingSettings: { autoContinue: false, fullReview: false },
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


let quickFullReviewCalls = 0;
let quickFullReviewSandboxRuns = 0;
const quickFullReview = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  runtimeDiagnosticsEnabled: true,
  codingSettings: { autoContinue: false, fullReview: true, profile: "quick" },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    quickFullReviewSandboxRuns += 1;
    return { status: "passed", errors: [] };
  },
  reviewCodingOutput: async () => {
    quickFullReviewCalls += 1;
    return { reply: correctedHtml, stats: { truncated: false } };
  }
});
await quickFullReview.submit({ preventDefault() {} }, "coding");
assert.equal(quickFullReviewCalls, 1, "A full-review override may request a review in Quick mode.");
assert.equal(quickFullReviewSandboxRuns, 1, "Quick mode must not exceed its total sandbox budget.");
assert.equal(quickFullReview.state.conversations.coding.at(-1).content, originalHtml,
  "Review depth must not silently increase the selected profile's repair budget.");
assert.equal(quickFullReview.state.runtimeDiagnostics.at(-1).stages.find(stage => stage.name === "ai-review").repairBudget, 0,
  "Diagnostics must report the profile's actual repair budget.");
