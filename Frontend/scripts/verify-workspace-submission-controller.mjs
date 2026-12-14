import assert from "node:assert/strict";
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

function makeHarness(generate) {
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
    diagnostics: []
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
    buildAttachmentPrompt: (text) => text,
    codingWelcome: new FakeElement(),
    welcome: new FakeElement(),
    addMessage: (_text, role) => {
      const element = new FakeElement();
      if (role === "thinking") element.className = "message--thinking";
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
    maxHistoryMessages: 4,
    generateWithContinuations: generate(state),
    getCodingSettings: () => ({ autoContinue: false, autoReview: false }),
    runHtmlInSandbox: async () => ({ status: "passed", errors: [] }),
    reviewCodingOutput: async () => ({ reply: "", stats: {} }),
    mergeTokenStats: () => {},
    looksLikeCode: () => false,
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

globalThis.document = { createElement: () => new FakeElement() };
globalThis.window = {
  matchMedia: () => ({ matches: true }),
  setTimeout
};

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

console.log("Workspace submission lifecycle tests passed.");
