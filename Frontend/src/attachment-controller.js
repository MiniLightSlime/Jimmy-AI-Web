import { LARGE_FILE_WARNING_BYTES, MAX_ATTACHMENT_FILE_BYTES, MAX_TOTAL_ATTACHMENT_BYTES } from "./file-attachments.js";

// Attachment UI orchestration is isolated from chat/model lifecycle code.
export function createAttachmentController({
  getWorkspaceUI,
  pendingAttachments,
  isGenerating,
  getEngine,
  setStatus,
  prepareFileAttachment,
  createEditedFile,
  largeFileWarningBytes = LARGE_FILE_WARNING_BYTES,
  maxFileBytes = MAX_ATTACHMENT_FILE_BYTES,
  maxTotalAttachmentBytes = MAX_TOTAL_ATTACHMENT_BYTES,
  getContextSize = () => null
}) {
  function formatAttachmentSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }
  function renderPendingAttachments(mode) {
    const ui = getWorkspaceUI(mode);
    ui.attachmentList.replaceChildren();
    for (const attachment of pendingAttachments[mode]) {
      const item = document.createElement("div");
      item.className = "attachment-item";
      const details = document.createElement("div");
      details.className = "attachment-details";
      const name = document.createElement("span");
      name.className = "attachment-name";
      name.textContent = attachment.name;
      const status = document.createElement("span");
      status.className = "attachment-status";
      status.textContent = attachment.state === "loading" ? "Reading…" :
        attachment.state === "error" ? "Could not attach: " + attachment.error :
        formatAttachmentSize(attachment.size);
      details.append(name, status);
      if (attachment.warning) {
        const warning = document.createElement("p");
        warning.className = "attachment-warning";
        warning.textContent = attachment.warning;
        details.append(warning);
      }
      if (attachment.formatNote) {
        const note = document.createElement("p");
        note.className = "attachment-info";
        note.textContent = attachment.formatNote;
        details.append(note);
      }
      item.append(details);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "attachment-remove";
      remove.textContent = "Remove";
      remove.disabled = isGenerating();
      remove.addEventListener("click", () => {
        pendingAttachments[mode] = pendingAttachments[mode].filter(entry => entry.id !== attachment.id);
        renderPendingAttachments(mode);
      });
      item.append(remove);
      ui.attachmentList.append(item);
    }
    if (pendingAttachments[mode].length) {
      const privacyNote = document.createElement("p");
      privacyNote.className = "attachment-disclosure";
      privacyNote.textContent = "Files stay on this device.";
      ui.attachmentList.append(privacyNote);
    }
    ui.attachmentList.hidden = pendingAttachments[mode].length === 0;
  }
  async function addFilesToWorkspace(mode, files) {
    if (isGenerating()) return;
    for (const file of Array.from(files || [])) {
      const fileSize = Number.isFinite(file?.size) ? Math.max(0, file.size) : 0;
      const pending = {
        id: crypto.randomUUID(),
        file,
        name: file.name,
        size: fileSize,
        state: "loading",
        warning: fileSize > largeFileWarningBytes
          ? "Large file (" + (fileSize / 1048576).toFixed(1) + " MB). Reading it may use extra memory."
          : ""
      };
      pendingAttachments[mode].push(pending);
      renderPendingAttachments(mode);

      const combinedAttachmentBytes = Object.values(pendingAttachments).reduce((total, entries) =>
        total + entries.reduce((subtotal, entry) =>
          entry.state === "error" ? subtotal : subtotal + (Number.isFinite(entry.size) ? Math.max(0, entry.size) : 0), 0), 0);
      if (fileSize > maxFileBytes) {
        pending.state = "error";
        pending.error = "This file exceeds Jimmy's " + Math.round(maxFileBytes / 1048576) +
          " MB per-file attachment limit.";
      } else if (combinedAttachmentBytes > maxTotalAttachmentBytes) {
        pending.state = "error";
        pending.error = "Adding this file would exceed the combined attachment limit of " +
          Math.round(maxTotalAttachmentBytes / 1048576) + " MB across Chat and Coding combined.";
      } else {
        try {
          const prepared = await prepareFileAttachment(file, { contextSize: getContextSize() });
          Object.assign(pending, prepared, { state: "ready" });
        } catch (error) {
          pending.state = "error";
          pending.error = error?.message || String(error);
        }
      }
      renderPendingAttachments(mode);
    }
    if (getEngine() && !isGenerating()) setStatus("Ready", "connected");
  }
  function addEditedFileActions(output, attachments, reply) {
    const actions = document.createElement("div");
    actions.className = "message-file-actions";
    const label = document.createElement("span");
    label.textContent = "File downloads";
    actions.append(label);
    for (const attachment of attachments) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "edited-file-button";
      button.textContent = "Download " + attachment.name;
      button.addEventListener("click", async () => {
        button.disabled = true;
        button.textContent = "Preparing…";
        try {
          const result = await createEditedFile(attachment, reply, attachments.length);
          const url = URL.createObjectURL(result.blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = result.filename;
          link.hidden = true;
          document.body.append(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
          button.textContent = "Download again: " + attachment.name;
        } catch (error) {
          button.textContent = "Export failed";
          button.title = error?.message || String(error);
        } finally {
          button.disabled = false;
        }
      });
      actions.append(button);
    }
    output.append(actions);
  }
  
  return { renderPendingAttachments, addFilesToWorkspace, addEditedFileActions };
}
