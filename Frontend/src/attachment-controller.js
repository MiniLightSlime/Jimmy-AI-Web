// Attachment UI orchestration is isolated from chat/model lifecycle code.
export function createAttachmentController({
  getWorkspaceUI,
  pendingAttachments,
  isGenerating,
  getEngine,
  setStatus,
  prepareFileAttachment,
  createEditedFile,
  largeFileWarningBytes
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
      const pending = { id: crypto.randomUUID(), file, name: file.name, size: file.size, state: "loading", warning: file.size > largeFileWarningBytes ? "Large file (" + (file.size / 1048576).toFixed(1) + " MB). There is no size cutoff, but reading it uses extra memory and its contents may exceed the model context." : "" };
      pendingAttachments[mode].push(pending);
      renderPendingAttachments(mode);
      try {
        const prepared = await prepareFileAttachment(file);
        Object.assign(pending, prepared, { state: "ready" });
      } catch (error) {
        pending.state = "error";
        pending.error = error?.message || String(error);
      }
      renderPendingAttachments(mode);
    }
    if (getEngine() && !isGenerating()) setStatus("Ready", "connected");
  }
  function addEditedFileActions(output, attachments, reply) {
    const actions = document.createElement("div");
    actions.className = "message-file-actions";
    const label = document.createElement("span");
    label.textContent = "Edited copies";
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
