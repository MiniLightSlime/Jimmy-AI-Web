import assert from "node:assert/strict";
import { createAttachmentController } from "../src/attachment-controller.js";
import { LARGE_FILE_WARNING_BYTES } from "../src/file-attachments.js";

class FakeElement {
  constructor() {
    this.children = [];
    this.hidden = false;
    this.textContent = "";
    this.disabled = false;
  }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = [...items]; }
  addEventListener() {}
}

globalThis.document = { createElement: () => new FakeElement() };
globalThis.crypto ??= { randomUUID: () => "attachment-test-id" };

const attachmentList = new FakeElement();
const pendingAttachments = { chat: [], coding: [] };
let releasePreparation;
let preparationStarted = false;
let status = "";
const controller = createAttachmentController({
  getWorkspaceUI: () => ({ attachmentList }),
  pendingAttachments,
  isGenerating: () => false,
  getEngine: () => ({}),
  setStatus: value => { status = value; },
  prepareFileAttachment: () => {
    preparationStarted = true;
    return new Promise(resolve => { releasePreparation = resolve; });
  },
  createEditedFile: async () => ({ blob: new Blob(["edited"]), filename: "edited.txt" }),
  largeFileWarningBytes: LARGE_FILE_WARNING_BYTES
});

const largeFile = {
  name: "large-document.txt",
  size: LARGE_FILE_WARNING_BYTES + 1
};
const adding = controller.addFilesToWorkspace("chat", [largeFile]);
assert.equal(preparationStarted, true, "Attachment reading should begin after its pending UI state is rendered.");
assert.equal(pendingAttachments.chat[0].state, "loading");
assert.match(pendingAttachments.chat[0].warning, /Large file/);
assert.match(pendingAttachments.chat[0].warning, /may use extra memory/);
assert.equal(attachmentList.hidden, false,
  "The large-file warning should be visible while the file is still being read.");
assert.equal(status, "", "The ready status must not be announced before file preparation completes.");

releasePreparation({ content: "read content", formatNote: "Plain text" });
await adding;
assert.equal(pendingAttachments.chat[0].state, "ready");
assert.equal(pendingAttachments.chat[0].content, "read content");
assert.equal(status, "Ready");

const aggregatePending = {
  chat: [],
  coding: [{ id: "existing", name: "existing.txt", size: 14 * 1024 * 1024, state: "ready" }]
};
const aggregateCalls = [];
const aggregateController = createAttachmentController({
  getWorkspaceUI: () => ({ attachmentList: new FakeElement() }),
  pendingAttachments: aggregatePending,
  isGenerating: () => false,
  getEngine: () => ({}),
  setStatus: () => {},
  prepareFileAttachment: async file => {
    aggregateCalls.push(file.name);
    return { content: file.name };
  },
  createEditedFile: async () => ({ blob: new Blob(["edited"]), filename: "edited.txt" }),
  largeFileWarningBytes: LARGE_FILE_WARNING_BYTES,
  maxFileBytes: 15 * 1024 * 1024,
  maxTotalAttachmentBytes: 25 * 1024 * 1024,
  getContextSize: () => 8192
});
await aggregateController.addFilesToWorkspace("chat", [
  { name: "second.txt", size: 12 * 1024 * 1024 }
]);
assert.deepEqual(aggregateCalls, [],
  "Chat and Coding attachments must share one combined memory budget.");
assert.equal(aggregatePending.chat[0].state, "error");
assert.match(aggregatePending.chat[0].error, /combined attachment limit/i);

console.log("Attachment controller pre-read warnings, aggregate limits, and completion tests passed.");
