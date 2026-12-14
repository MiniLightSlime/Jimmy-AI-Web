// Owns the shared chat/coding submission lifecycle. Workspace-specific UI and
// runtime services are injected by main.js so this controller stays testable.
export function createWorkspaceSubmissionController(dependencies) {
  const {
    getWorkspaceUI,
    clearCompletionAnnouncement = () => {},
    announceCompletion = () => {},
    getEngine,
    getIsGenerating,
    setIsGenerating,
    getPendingAttachments,
    setStatus,
    setCodingProgress = () => {},
    buildAttachmentPrompt,
    codingWelcome,
    welcome,
    addMessage,
    getWorkspaceTranscript,
    saveWorkspaceTranscript,
    renderPendingAttachments,
    updatePerformanceUI,
    setActiveGenerationUI,
    getActiveGenerationController,
    setActiveGenerationController,
    createTokenStats,
    getActivePerformanceConfig,
    createStreamBatcher,
    isRuntimeDiagnosticsEnabled,
    maxHistoryMessages,
    generateWithContinuations,
    getCodingSettings,
    getGenerationSettings = () => ({}),
    runHtmlInSandbox,
    reviewCodingOutput,
    mergeTokenStats,
    looksLikeCode,
    renderRuntimeDiagnostics,
    getActiveRuntimeBackend,
    addDiagnostic,
    getWorkspaceConversation,
    setWorkspaceConversation,
    renderAssistantMarkdown,
    hasEditedFilePayload,
    addEditedFileActions
  } = dependencies;

  async function submitWorkspaceMessage(event, mode) {
    event.preventDefault();
    const ui = getWorkspaceUI(mode);
    const text = ui.input.value.trim();
    if (!text || !getEngine() || getIsGenerating()) return;
    clearCompletionAnnouncement();
    const settingsSnapshot = {
      generation: { ...(getGenerationSettings() || {}) },
      coding: { ...(getCodingSettings() || {}) }
    };
    const codingSettingsSnapshot = settingsSnapshot.coding;
    if (getPendingAttachments()[mode].some(item => item.state === "loading")) {
      setStatus("Still reading attached files…", "loading");
      return;
    }
    const sentAttachments = getPendingAttachments()[mode].filter(item => item.state === "ready");
    const messageContent = buildAttachmentPrompt(text, sentAttachments);
    for (const attachment of sentAttachments) attachment.content = "";
    const visibleText = text + (sentAttachments.length
      ? "\n\nAttached: " + sentAttachments.map(item => item.name).join(", ")
      : "");
    const workspaceWelcome = mode === "coding" ? codingWelcome : welcome;
    workspaceWelcome.hidden = true;
  
    addMessage(visibleText, "user", ui.messages, ui.scroll);
    getWorkspaceTranscript(mode).push({ role: "user", content: visibleText });
    saveWorkspaceTranscript(mode);
    getPendingAttachments()[mode] = getPendingAttachments()[mode].filter(item => item.state === "error");
    renderPendingAttachments(mode);
    ui.input.value = "";
    setIsGenerating(true);
    setActiveGenerationUI(ui);
    updatePerformanceUI();
    const generationController = new AbortController();
    setActiveGenerationController(generationController);
    ui.sendButton.hidden = true;
    ui.stopButton.hidden = false;
    ui.stopButton.disabled = false;
    ui.stopButton.textContent = "Stop";
    ui.sendButton.disabled = true;
    ui.attachButton.disabled = true;
    ui.clearButton.disabled = true;
    const otherUI = getWorkspaceUI(mode === "coding" ? "chat" : "coding");
    otherUI.sendButton.disabled = true;
    otherUI.attachButton.disabled = true;
    otherUI.input.disabled = true;
    otherUI.clearButton.disabled = true;
  
    const output = addMessage("Thinking…", "thinking", ui.messages, ui.scroll);
    const workspaceConversation = getWorkspaceConversation(mode);
    workspaceConversation.push({ role: "user", content: messageContent });
    const generationStartedAt = isRuntimeDiagnosticsEnabled() ? performance.now() : 0;
    let streamReadyAt = null;
    let firstTokenAt = null;
    let streamedChunks = 0;
    let reply = "";
    let tokenStats = createTokenStats(getActivePerformanceConfig() ? getActivePerformanceConfig().n_ctx : 0);
    let fullReviewCompleted = false;
    let correctionCompleted = false;
    let reviewUnavailable = false;
    let reviewUnavailableReason = null;
    const streamFadeDurationMs = 135;
    const streamBatcher = createStreamBatcher({
      onBatch: batchText => {
        const batch = document.createElement("span");
        batch.className = "message-text-batch";
        batch.textContent = batchText;
        output.append(batch);
        ui.scroll.scrollToBottom("auto");
      }
    });
  
    try {
      setStatus(mode === "coding" ? "Writing code…" : "Thinking…", "loading");
      if (mode === "coding") setCodingProgress("Writing code…");
      const recentMessages = workspaceConversation.slice(1).slice(-maxHistoryMessages);
      if (recentMessages[0] && recentMessages[0].role === "assistant") recentMessages.shift();
      const generation = await generateWithContinuations({
        messages: [ui.systemPrompt, ...recentMessages],
        mode: mode,
        signal: generationController.signal,
        settingsSnapshot,
        onStreamReady: () => {
          if (isRuntimeDiagnosticsEnabled() && streamReadyAt === null) streamReadyAt = performance.now();
        },
        onChunk: piece => {
          if (isRuntimeDiagnosticsEnabled() && firstTokenAt === null) firstTokenAt = performance.now();
          if (isRuntimeDiagnosticsEnabled()) streamedChunks += 1;
          if (output.classList.contains("message--thinking")) {
            output.className = "message message--assistant";
            output.replaceChildren();
            setStatus(mode === "coding" ? "Generating code…" : "Replying…", "loading");
            if (mode === "coding") setCodingProgress("Generating code…");
          }
          streamBatcher.push(piece);
        },
        maxContinuations: mode === "coding" && codingSettingsSnapshot.autoContinue ? null : 0,
        originalRequest: messageContent
      });
      reply = generation.reply;
      tokenStats = generation.stats;
      streamBatcher.flush();
      if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
      if (!reply.trim()) throw new Error("The model returned an empty response.");
  
      let sandboxResult = null;
      let sandboxChecked = false;
      if (mode === "coding" && !tokenStats.truncated && looksLikeCode(reply)) {
        const originalReply = reply;
        const codingSettings = codingSettingsSnapshot;
        const autoFixEnabled = codingSettings.autoFix !== false;
        const fullReviewEnabled = codingSettings.fullReview === true;
        output.className = "message message--thinking";
        output.textContent = "Testing HTML…";
        setStatus("Testing HTML…", "loading");
        if (mode === "coding") setCodingProgress("Testing HTML…");
        try {
          try {
            sandboxResult = await runHtmlInSandbox(originalReply);
          } catch (error) {
            if (generationController.signal.aborted || error?.name === "AbortError") throw error;
            sandboxResult = {
              status: "failed",
              reason: "Sandbox test could not complete: " + (error?.message || String(error)),
              errors: []
            };
          }
          sandboxChecked = true;
          if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

          const sandboxFailed = sandboxResult.status !== "passed" && sandboxResult.status !== "skipped";
          const shouldRunAiReview = fullReviewEnabled || (autoFixEnabled && sandboxFailed);
          if (shouldRunAiReview) {
            const reviewMode = fullReviewEnabled ? "full" : "correction";
            const reviewContext = sandboxResult.status === "passed"
              ? "The HTML document loaded in the browser sandbox without reported runtime errors. This does not prove feature completeness or interaction correctness."
              : sandboxResult.status === "skipped"
                ? "The browser sandbox could not execute this response: " + (sandboxResult.reason || "No complete HTML document was available.") + " Review the implementation without claiming it was executed."
                : "Browser sandbox findings (" + sandboxResult.status + "): " + JSON.stringify(
                  sandboxResult.errors?.length ? sandboxResult.errors : sandboxResult.reason || []
                );

            output.textContent = fullReviewEnabled ? "Full AI review…" : "Fixing sandbox errors…";
            setStatus(output.textContent, "loading");
            if (mode === "coding") setCodingProgress(output.textContent);
            const review = await reviewCodingOutput(
              messageContent, originalReply, recentMessages, generationController.signal, reviewContext, reviewMode, settingsSnapshot
            );
            if (review?.stats) mergeTokenStats(tokenStats, review.stats);
            if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

            const reviewedReply = typeof review?.reply === "string" ? review.reply.trim() : "";
            if (review?.stats?.truncated) {
              reviewUnavailable = true;
              reviewUnavailableReason = "output_limit";
              reply = originalReply;
            } else if (reviewedReply && looksLikeCode(reviewedReply)) {
              if (reviewedReply === originalReply) {
                if (sandboxResult.status === "passed" || sandboxResult.status === "skipped") {
                  fullReviewCompleted = fullReviewEnabled;
                  reply = originalReply;
                } else {
                  reviewUnavailable = true;
                  reviewUnavailableReason = "no_correction";
                  reply = originalReply;
                }
              } else {
                output.textContent = "Rechecking HTML…";
                setStatus("Rechecking HTML…", "loading");
                if (mode === "coding") setCodingProgress("Rechecking HTML…");
                const correctedSandbox = await runHtmlInSandbox(reviewedReply);
                if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

                const originalWasRunnable = sandboxResult.status !== "skipped";
                const correctionFailed = !["passed", "skipped"].includes(correctedSandbox.status) ||
                  (correctedSandbox.errors?.length || 0) > 0 ||
                  (originalWasRunnable && correctedSandbox.status !== "passed");

                if (correctionFailed) {
                  reviewUnavailable = true;
                  reviewUnavailableReason = "verification_failed";
                  reply = originalReply;
                } else {
                  reply = reviewedReply;
                  fullReviewCompleted = fullReviewEnabled;
                  correctionCompleted = !fullReviewEnabled;
                  sandboxResult = correctedSandbox;
                }
              }
            } else {
              reviewUnavailable = true;
              reviewUnavailableReason = reviewedReply ? "incomplete_response" : "empty_response";
              reply = originalReply;
            }
          }
        } catch (error) {
          if (generationController.signal.aborted || error?.name === "AbortError") throw error;
          reviewUnavailable = true;
          reviewUnavailableReason = "generation_error";
          reply = originalReply;
        }
      }
      if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
      if (reply && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        await new Promise(resolve => window.setTimeout(resolve, streamFadeDurationMs));
      }
      if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
      const completedReply = reply.trim();
      if (!completedReply) throw new Error("The model returned an empty response.");
  
      if (isRuntimeDiagnosticsEnabled()) {
        const generationFinishedAt = performance.now();
        const words = completedReply.split(/\s+/).filter(Boolean).length;
        const generationMs = firstTokenAt === null ? 0 : generationFinishedAt - firstTokenAt;
        const diagnosticTokens = {
          contextSize: tokenStats.contextSize,
          promptTokens: tokenStats.promptTokens,
          outputAllowance: tokenStats.outputAllowance,
          generatedTokens: tokenStats.generatedTokensKnown ? tokenStats.generatedTokens : null,
          reasoningTokens: tokenStats.reasoningTokensReported ? tokenStats.reasoningTokens : null,
          finishReason: tokenStats.finishReason,
          attempts: tokenStats.attempts,
          continuations: tokenStats.continuations
        };
        renderRuntimeDiagnostics({
          backend: getActiveRuntimeBackend() || "unknown",
          streamSetupMs: (streamReadyAt === null ? generationFinishedAt : streamReadyAt) - generationStartedAt,
          firstTokenMs: firstTokenAt === null ? generationFinishedAt - generationStartedAt : firstTokenAt - generationStartedAt,
          generationMs: generationMs,
          totalMs: generationFinishedAt - generationStartedAt,
          words: words,
          characters: completedReply.length,
          chunks: streamedChunks,
          wordsPerSecond: generationMs > 0 ? words / (generationMs / 1000) : 0,
          tokens: diagnosticTokens
        });
        addDiagnostic("Generation token usage", diagnosticTokens);
      }
  
      workspaceConversation.push({ role: "assistant", content: completedReply });
      getWorkspaceTranscript(mode).push({ role: "assistant", content: completedReply });
      saveWorkspaceTranscript(mode);
      const recentHistory = workspaceConversation.slice(1).slice(-maxHistoryMessages);
      if (recentHistory[0] && recentHistory[0].role === "assistant") recentHistory.shift();
      setWorkspaceConversation(mode, [ui.systemPrompt, ...recentHistory]);
      output.className = "message message--assistant";
      renderAssistantMarkdown(output, completedReply);
      const editableAttachments = sentAttachments.filter(attachment =>
        hasEditedFilePayload(completedReply, attachment, sentAttachments.length)
      );
      if (editableAttachments.length) addEditedFileActions(output, editableAttachments, completedReply);
      if (fullReviewCompleted || correctionCompleted || reviewUnavailable || sandboxChecked || tokenStats.truncated) {
        const note = document.createElement("span");
        note.className = "message-stopped-note";
        note.textContent = fullReviewCompleted
          ? sandboxResult?.status === "passed"
            ? "Full AI review complete. HTML loaded in the sandbox; feature correctness and interactions are not guaranteed."
            : "Full AI review complete. Code was not executable in the browser sandbox."
          : correctionCompleted
            ? "Sandbox errors were corrected; the updated HTML passed verification."
            : reviewUnavailable
              ? reviewUnavailableReason === "output_limit"
                ? "AI review reached its output limit; the original code was kept."
                : reviewUnavailableReason === "verification_failed"
                  ? "AI correction failed sandbox verification; the original code was kept."
                  : reviewUnavailableReason === "no_correction"
                    ? "AI correction did not resolve the sandbox failure; the original code was kept."
                    : reviewUnavailableReason === "incomplete_response"
                      ? "AI review did not return a complete code response; the original code was kept."
                      : reviewUnavailableReason === "empty_response"
                        ? "AI review returned no usable response; the original code was kept."
                        : "AI review could not finish; the original code was kept."
              : sandboxChecked
                ? sandboxResult?.status === "passed"
                  ? "Sandbox test passed. Full AI review is off; feature completeness and interactions were not checked."
                  : sandboxResult?.status === "skipped"
                    ? "Sandbox test skipped. Full AI review is off; only complete HTML documents can be executed."
                    : "Sandbox test failed. Auto-fix and full AI review are off."
                : tokenStats.continuationFailed
                  ? "A continuation failed; the partial response was kept."
                  : "The response reached its output limit and may be incomplete.";
        output.append(note);
      }
      ui.scroll.scrollToBottom("auto");
      setStatus("Ready", "connected");
      announceCompletion();
    } catch (error) {
      if (generationController.signal.aborted || error?.name === "AbortError") {
        const partialReply = reply.trim();
        if (partialReply) {
          workspaceConversation.push({ role: "assistant", content: partialReply });
          getWorkspaceTranscript(mode).push({ role: "assistant", content: partialReply });
          saveWorkspaceTranscript(mode);
          const recentHistory = workspaceConversation.slice(1).slice(-maxHistoryMessages);
          if (recentHistory[0] && recentHistory[0].role === "assistant") recentHistory.shift();
          setWorkspaceConversation(mode, [ui.systemPrompt, ...recentHistory]);
          output.className = "message message--assistant";
          renderAssistantMarkdown(output, partialReply);
          const stoppedNote = document.createElement("span");
          stoppedNote.className = "message-stopped-note";
          stoppedNote.textContent = "Stopped";
          output.append(stoppedNote);
        } else {
          output.remove();
        }
        addDiagnostic("Generation", "Stopped by user");
        setStatus("Stopped", "connected");
      } else {
        const partialReply = (reply.trim()
          ? reply
          : (typeof error?.partialReply === "string" ? error.partialReply : "")).trim();
        streamBatcher.flush();
        if (partialReply) {
          const lastMessage = workspaceConversation.at(-1);
          if (lastMessage?.role !== "assistant" || lastMessage.content !== partialReply) {
            workspaceConversation.push({ role: "assistant", content: partialReply });
            const transcript = getWorkspaceTranscript(mode);
            if (transcript.at(-1)?.role !== "assistant" || transcript.at(-1).content !== partialReply) {
              transcript.push({ role: "assistant", content: partialReply });
            }
            saveWorkspaceTranscript(mode);
          }
          const recentHistory = workspaceConversation.slice(1).slice(-maxHistoryMessages);
          if (recentHistory[0] && recentHistory[0].role === "assistant") recentHistory.shift();
          setWorkspaceConversation(mode, [ui.systemPrompt, ...recentHistory]);
          output.className = "message message--assistant";
          renderAssistantMarkdown(output, partialReply);
          const partialNote = document.createElement("span");
          partialNote.className = "message-stopped-note";
          partialNote.textContent = "Generation was interrupted by an error. The partial response was saved.";
          output.append(partialNote);
        } else {
          workspaceConversation.pop();
          setWorkspaceConversation(mode, workspaceConversation);
          output.remove();
        }
        addMessage("Error: " + (error?.message || error), "error", ui.messages, ui.scroll);
        setStatus(getEngine() ? "Ready · generation error" : "Model unavailable", getEngine() ? "connected" : "offline");
      }
    } finally {
      streamBatcher.clear();
      if (getActiveGenerationController() === generationController) setActiveGenerationController(null);
      setActiveGenerationUI(null);
      if (mode === "coding") setCodingProgress("");
      setIsGenerating(false);
      for (const workspace of [getWorkspaceUI("chat"), getWorkspaceUI("coding")]) {
        workspace.sendButton.hidden = false;
        workspace.stopButton.hidden = true;
        workspace.stopButton.disabled = true;
        workspace.stopButton.textContent = "Stop";
        workspace.input.disabled = !getEngine();
        workspace.sendButton.disabled = !getEngine();
        workspace.attachButton.disabled = false;
        workspace.clearButton.disabled = false;
      }
      updatePerformanceUI();
      ui.input.focus();
    }
  }
  
  

  return submitWorkspaceMessage;
}
