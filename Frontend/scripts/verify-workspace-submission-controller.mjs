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
      contains: name => this.className.split(/\\s+/).includes(name)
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
    conversations: {
      chat: [{ role: "system", content: "Chat prompt" }],
      coding: [{ role: "system", content: "Coding prompt" }]
    },
    transcripts: { chat: [], coding: [] },
    saves: 0,
    diagnostics: [],
    outputs: []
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
    getEngine: () => ({}),
    getIsGenerating: () => state.generating,
    setIsGenerating: value => { state.generating = value; },
    getPendingAttachments: () => pending,
    setStatus: value => { state.status = value; },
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
    createTokenStats: contextSize => ({ contextSize, truncated: false }),
    getActivePerformanceConfig: () => ({ n_ctx: 4096 }),
    createStreamBatcher,
    isRuntimeDiagnosticsEnabled: () => false,
    maxHistoryMessages: overrides.maxHistoryMessages ?? 4,
    generateWithContinuations: generate(state),
    getCodingSettings: () => overrides.codingSettings || { autoContinue: false, autoReview: false },
    runHtmlInSandbox: overrides.runHtmlInSandbox || (async () => ({ status: "passed", errors: [] })),
    reviewCodingOutput: overrides.reviewCodingOutput || (async () => ({ reply: "", stats: {} })),
    mergeTokenStats: overrides.mergeTokenStats || (() => {}),
    looksLikeCode: overrides.looksLikeCode || (() => false),
    renderRuntimeDiagnostics: () => {},
    getActiveRuntimeBackend: () => "cpu",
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
assert.match(mainSource, /const MAX_HISTORY_MESSAGES = 8;/,
  "Jimmy should retain up to eight recent messages across workspaces.");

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
assert.equal(successful.ui.chat.input.disabled, false);
assert.equal(successful.ui.coding.input.disabled, false);

const interrupted = makeHarness(() => async ({ onChunk }) => {
  onChunk("Partial response");
  const error = new Error("Worker disconnected");
  error.partialReply = "Partial response";
  throw error;
});
await interrupted.submit({ preventDefault() {} }, "coding");
assert.equal(interrupted.state.conversations.coding.at(-1).content, "Partial response",
  "A worker error must preserve its partial response in the active conversation.");
assert.equal(interrupted.state.transcripts.coding.at(-1).content, "Partial response",
  "A worker error must persist its partial response to the visible transcript.");
assert.equal(interrupted.state.status, "Ready · generation error");
assert.equal(interrupted.state.generating, false);
assert.equal(interrupted.state.activeController, null);
assert.ok(interrupted.state.saves >= 2, "User and partial assistant turns should both be persisted.");

const originalHtml = "<!doctype html><html><body><button>Original</button></body></html>";
const correctedHtml = "<!doctype html><html><body><button>Corrected</button></body></html>";
let reviewCalls = 0;
let reviewContext = "";
const reviewed = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  maxHistoryMessages: 8,
  codingSettings: { autoContinue: false, autoReview: true },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "passed", errors: [] }),
  reviewCodingOutput: async (_request, _reply, _history, _signal, context) => {
    reviewCalls += 1;
    reviewContext = context;
    return { reply: correctedHtml, stats: { truncated: false } };
  }
});
await reviewed.submit({ preventDefault() {} }, "coding");
assert.equal(reviewCalls, 1,
  "AI review must run even when the initial HTML sandbox load succeeds.");
assert.match(reviewContext, /does not prove feature completeness/i,
  "A successful sandbox load must not suppress requirements and logic review.");
assert.equal(reviewed.state.conversations.coding.at(-1).content, correctedHtml,
  "A reviewed correction that passes sandbox verification should replace the original.");
assert.match(thinkingOutput(reviewed).children.at(-1).textContent, /AI review complete/i);

const proseReview = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, autoReview: true },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "passed", errors: [] }),
  reviewCodingOutput: async () => ({ reply: "The code looks fine.", stats: { truncated: false } })
});
await proseReview.submit({ preventDefault() {} }, "coding");
assert.equal(proseReview.state.conversations.coding.at(-1).content, originalHtml,
  "A prose-only review must never replace the original code.");
assert.match(thinkingOutput(proseReview).children.at(-1).textContent, /did not return a complete code response/i);

let sandboxCalls = 0;
const failedVerification = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, autoReview: true },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => {
    sandboxCalls += 1;
    return sandboxCalls === 1
      ? { status: "passed", errors: [] }
      : { status: "failed", errors: [{ message: "syntax error" }] };
  },
  reviewCodingOutput: async () => ({ reply: correctedHtml, stats: { truncated: false } })
});
await failedVerification.submit({ preventDefault() {} }, "coding");
assert.equal(failedVerification.state.conversations.coding.at(-1).content, originalHtml,
  "A correction that fails sandbox verification must not replace the original code.");
assert.match(thinkingOutput(failedVerification).children.at(-1).textContent, /failed sandbox verification/i);

const truncatedReview = makeHarness(() => async ({ onChunk }) => {
  onChunk(originalHtml);
  return { reply: originalHtml, stats: { truncated: false } };
}, {
  codingSettings: { autoContinue: false, autoReview: true },
  looksLikeCode: value => /<html/i.test(value),
  runHtmlInSandbox: async () => ({ status: "passed", errors: [] }),
  reviewCodingOutput: async () => ({ reply: correctedHtml, stats: { truncated: true } })
});
await truncatedReview.submit({ preventDefault() {} }, "coding");
assert.equal(truncatedReview.state.conversations.coding.at(-1).content, originalHtml,
  "A truncated review must preserve the original code.");
assert.match(thinkingOutput(truncatedReview).children.at(-1).textContent, /reached its output limit/i);

console.log("Workspace submission and automatic code-review tests passed.");
