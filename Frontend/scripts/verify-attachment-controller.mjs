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
assert.match(pendingAttachments.chat[0].warning, /There is no size cutoff/);
assert.equal(attachmentList.hidden, false,
  "The large-file warning should be visible while the file is still being read.");
assert.equal(status, "", "The ready status must not be announced before file preparation completes.");

releasePreparation({ content: "read content", formatNote: "Plain text" });
await adding;
assert.equal(pendingAttachments.chat[0].state, "ready");
assert.equal(pendingAttachments.chat[0].content, "read content");
assert.equal(status, "Ready");

console.log("Attachment controller pre-read warning and completion tests passed.");
