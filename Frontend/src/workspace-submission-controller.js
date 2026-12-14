// Owns the shared chat/coding submission lifecycle. Workspace-specific UI and
// runtime services are injected by main.js so this controller stays testable.
export function createWorkspaceSubmissionController(dependencies) {
  const {
    getWorkspaceUI,
    getEngine,
    getIsGenerating,
    setIsGenerating,
    getPendingAttachments,
    setStatus,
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
    let reviewCompleted = false;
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
      const recentMessages = workspaceConversation.slice(1).slice(-maxHistoryMessages);
      if (recentMessages[0] && recentMessages[0].role === "assistant") recentMessages.shift();
      const generation = await generateWithContinuations({
        messages: [ui.systemPrompt, ...recentMessages],
        mode: mode,
        signal: generationController.signal,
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
          }
          streamBatcher.push(piece);
        },
        maxContinuations: mode === "coding" && getCodingSettings().autoContinue ? null : 0,
        originalRequest: messageContent
      });
      reply = generation.reply;
      tokenStats = generation.stats;
      streamBatcher.flush();
      if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
      if (!reply.trim()) throw new Error("The model returned an empty response.");
  
      let sandboxResult = null;
      if (mode === "coding" && getCodingSettings().autoReview && !tokenStats.truncated && looksLikeCode(reply)) {
        const originalReply = reply;
        output.className = "message message--thinking";
        output.textContent = "Checking code…";
        setStatus("Checking code…", "loading");
        try {
          sandboxResult = await runHtmlInSandbox(originalReply);
          if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

          const reviewContext = sandboxResult.status === "passed"
            ? "The HTML document loaded in the browser sandbox without reported runtime errors. This does not prove feature completeness or interaction correctness. Check the implementation against every requested feature and look for missing behavior, placeholders, and logic errors."
            : sandboxResult.status === "skipped"
              ? "The browser sandbox could not execute this response: " + (sandboxResult.reason || "No complete HTML document was available.") + " Review the implementation against the user's requirements without claiming it was executed."
              : "Browser sandbox findings (" + sandboxResult.status + "): " + JSON.stringify(sandboxResult.errors || sandboxResult.reason || []);

          output.textContent = "Reviewing code…";
          setStatus("Reviewing code…", "loading");
          const review = await reviewCodingOutput(
            messageContent, originalReply, recentMessages, generationController.signal, reviewContext
          );
          if (review?.stats) mergeTokenStats(tokenStats, review.stats);
          if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

          const reviewedReply = typeof review?.reply === "string" ? review.reply.trim() : "";
          if (review?.stats?.truncated) {
            reviewUnavailable = true;
            reviewUnavailableReason = "output_limit";
            reply = originalReply;
          } else if (reviewedReply && looksLikeCode(reviewedReply)) {
            output.textContent = "Verifying reviewed code…";
            setStatus("Verifying reviewed code…", "loading");
            const correctedSandbox = await runHtmlInSandbox(reviewedReply);
            if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

            const originalWasRunnable = sandboxResult.status !== "skipped";
            const correctedStatusUnexpected = !["passed", "skipped"].includes(correctedSandbox.status);
            const correctionFailed = correctedStatusUnexpected ||
              correctedSandbox.status === "failed" ||
              correctedSandbox.status === "timeout" ||
              (correctedSandbox.errors?.length || 0) > 0 ||
              (originalWasRunnable && correctedSandbox.status !== "passed");

            if (correctionFailed) {
              reviewUnavailable = true;
              reviewUnavailableReason = "verification_failed";
              reply = originalReply;
            } else {
              reply = reviewedReply;
              reviewCompleted = true;
              sandboxResult = correctedSandbox;
            }
          } else {
            reviewUnavailable = true;
            reviewUnavailableReason = reviewedReply ? "incomplete_response" : "empty_response";
            reply = originalReply;
          }
        } catch (error) {
          if (generationController.signal.aborted || error?.name === "AbortError") throw error;
          reviewUnavailable = true;
          reviewUnavailableReason = "generation_error";
          reply = originalReply;
        }
      }
      if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
          const needsModelReview = sandboxResult.status === "failed" || sandboxResult.status === "timeout" || sandboxResult.status === "skipped";
          if (needsModelReview) {
            output.textContent = "Reviewing code…";
            setStatus("Reviewing code…", "loading");
            const review = await reviewCodingOutput(
              messageContent, originalReply, recentMessages, generationController.signal,
              sandboxResult.status === "skipped" ? "No executable HTML document was available for browser testing. Review the implementation against the user's requirements and inspect it for syntax, logic, and completeness issues. " + JSON.stringify(sandboxResult.errors || []) :
                "Browser sandbox findings: " + JSON.stringify(sandboxResult.errors || sandboxResult.reason || [])
            );
            mergeTokenStats(tokenStats, review.stats);
            if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
            if (review.reply.trim() && looksLikeCode(review.reply) && !review.stats.truncated) {
              output.textContent = "Verifying correction…";
              setStatus("Verifying correction…", "loading");
              const correctedSandbox = await runHtmlInSandbox(review.reply);
              if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
              const originalWasRunnable = sandboxResult.status === "failed" || sandboxResult.status === "timeout";
              const correctionFailed = correctedSandbox.status === "failed" ||
                correctedSandbox.status === "timeout" ||
                (correctedSandbox.errors?.length || 0) > 0 ||
                (originalWasRunnable && correctedSandbox.status !== "passed");
              if (correctionFailed) {
                reviewUnavailable = true;
                reply = originalReply;
              } else {
                reply = review.reply;
                reviewCompleted = true;
                sandboxResult = correctedSandbox;
              }
            } else {
              reviewUnavailable = true;
              reply = originalReply;
            }
          } else {
            reviewCompleted = true;
          }
        } catch (error) {
          if (generationController.signal.aborted || error.name === "AbortError") throw error;
          reviewUnavailable = true;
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
      if (reviewCompleted || reviewUnavailable || tokenStats.truncated) {
        const note = document.createElement("span");
        note.className = "message-stopped-note";
        note.textContent = reviewCompleted
          ? sandboxResult?.status === "passed"
            ? "AI review complete. HTML loaded in the sandbox; feature correctness and interactions are not guaranteed."
            : "AI review complete. Code was not executed in the browser."
          : reviewUnavailable
            ? reviewUnavailableReason === "output_limit"
              ? "AI review reached its output limit; the original code was kept."
              : reviewUnavailableReason === "verification_failed"
                ? "AI review produced a correction that failed sandbox verification; the original code was kept."
                : reviewUnavailableReason === "incomplete_response"
                  ? "AI review did not return a complete code response; the original code was kept."
                  : reviewUnavailableReason === "empty_response"
                    ? "AI review returned no usable response; the original code was kept."
                    : "AI review could not finish; the original code was kept."
            : tokenStats.continuationFailed
              ? "A continuation failed; the partial response was kept."
              : "The response reached its output limit and may be incomplete.";
        output.append(note);
      }
      ui.scroll.scrollToBottom("auto");
      setStatus("Ready", "connected");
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
