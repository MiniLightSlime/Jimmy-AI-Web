import { buildCodingPlan, buildCodingPlanInstruction, inspectCodingImplementation } from "./coding-pipeline.js";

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
    getModelPresetId = () => "unknown",
    maxAutoContinuations = 2,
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
    const diagnosticsEnabled = isRuntimeDiagnosticsEnabled();
    const diagnosticsStartedAt = diagnosticsEnabled ? performance.now() : null;
    const diagnosticStages = [];
    let diagnosticsPublished = false;
    let diagnosticFinalStatus = "completed";
    let reply = "";
    const isDiagnosticsActive = () => diagnosticsEnabled && isRuntimeDiagnosticsEnabled();
    let tokenStats = createTokenStats(getActivePerformanceConfig() ? getActivePerformanceConfig().n_ctx : 0);

    const startDiagnosticStage = () => isDiagnosticsActive() ? performance.now() : null;
    const finishDiagnosticStage = (name, status, startedAt, details = {}, finishedAt = null) => {
      if (!isDiagnosticsActive()) return;
      const completedAt = Number.isFinite(finishedAt) ? finishedAt : performance.now();
      diagnosticStages.push({
        name,
        status,
        startedAtMs: startedAt === null ? null : Math.max(0, startedAt - diagnosticsStartedAt),
        durationMs: startedAt === null ? null : Math.max(0, completedAt - startedAt),
        ...details
      });
    };
    const publishDiagnostics = finalReply => {
      if (!isDiagnosticsActive() || diagnosticsPublished) return;
      diagnosticsPublished = true;
      const requests = Array.isArray(tokenStats.requests) ? tokenStats.requests : [];
      const sumRequestField = key => {
        let total = 0;
        let found = false;
        for (const request of requests) {
          if (!Number.isFinite(request?.[key])) continue;
          total += request[key];
          found = true;
        }
        return found ? total : null;
      };
      const visibleText = typeof finalReply === "string" ? finalReply : "";
      try {
        renderRuntimeDiagnostics({
        backend: getActiveRuntimeBackend() || "unknown",
        mode,
        modelPresetId: getModelPresetId() || "unknown",
        codingSettings: mode === "coding" ? {
          autoContinue: Boolean(codingSettingsSnapshot.autoContinue),
          autoFix: codingSettingsSnapshot.autoFix !== false,
          fullReview: codingSettingsSnapshot.fullReview === true
        } : null,
        finalStatus: diagnosticFinalStatus,
        pipelineMs: Math.max(0, performance.now() - diagnosticsStartedAt),
        output: {
          words: visibleText.trim() ? visibleText.trim().split(/\s+/).filter(Boolean).length : 0,
          characters: visibleText.length
        },
        stages: [...diagnosticStages].sort((a, b) => {
          if (a.startedAtMs === null) return b.startedAtMs === null ? 0 : 1;
          if (b.startedAtMs === null) return -1;
          return a.startedAtMs - b.startedAtMs;
        }),
        requests,
        omittedRequestRecords: tokenStats.omittedRequestRecords || 0,
        tokens: {
          contextSize: tokenStats.contextSize,
          promptTokensEstimate: tokenStats.promptTokens,
          promptTokensReported: tokenStats.promptTokensReportedKnown
            ? tokenStats.promptTokensReported
            : sumRequestField("promptTokensReported"),
          outputAllowance: tokenStats.outputAllowance,
          completionTokensReported: tokenStats.completionTokensReportedKnown
            ? tokenStats.completionTokensReported
            : sumRequestField("completionTokensReported"),
          outputTokensEstimated: tokenStats.outputTokensEstimatedKnown
            ? tokenStats.outputTokensEstimated
            : sumRequestField("outputTokensEstimated"),
          totalTokensReported: tokenStats.totalTokensReportedKnown
            ? tokenStats.totalTokensReported
            : sumRequestField("totalTokensReported"),
          reasoningTokensReported: tokenStats.reasoningTokensReported
            ? tokenStats.reasoningTokens
            : sumRequestField("reasoningTokens"),
          attempts: tokenStats.attempts || requests.length,
          continuations: tokenStats.continuations || 0,
          truncated: Boolean(tokenStats.truncated),
          continuationFailed: Boolean(tokenStats.continuationFailed)
        }
        });
      } catch {
        // Diagnostics must never interrupt generation or cleanup.
      }
    };
    let fullReviewCompleted = false;
    let requirementReviewCompleted = false;
    let correctionVerificationInconclusive = false;
    let correctionCompleted = false;
    let reviewUnavailable = false;
    let reviewUnavailableReason = null;
    const streamFadeDurationMs = 135;
    let codingPlan = null;
    let staticAudit = null;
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
      const recentMessages = workspaceConversation.slice(1).slice(-maxHistoryMessages);
      if (recentMessages[0] && recentMessages[0].role === "assistant") recentMessages.shift();
      if (mode === "coding") {
        const planningStartedAt = startDiagnosticStage();
        codingPlan = buildCodingPlan(messageContent);
        finishDiagnosticStage("planning", "completed", planningStartedAt, {
          requirementCount: codingPlan.requirements.length
        });
      }
      setStatus(mode === "coding" ? "Writing code…" : "Thinking…", "loading");
      if (mode === "coding") setCodingProgress("Writing code…");
      const generationStageStartedAt = startDiagnosticStage();
      let generation;
      const generationSystemPrompt = mode === "coding" && codingPlan
        ? { ...ui.systemPrompt, content: ui.systemPrompt.content + "\n\n" + buildCodingPlanInstruction(codingPlan) }
        : ui.systemPrompt;
      try {
        generation = await generateWithContinuations({
          messages: [generationSystemPrompt, ...recentMessages],
          mode: mode,
          signal: generationController.signal,
          settingsSnapshot,
          onReasoning: () => {
            if (!output.classList.contains("message--thinking")) return;
            const progress = mode === "coding" ? "Reasoning before code…" : "Reasoning…";
            setStatus(progress, "loading");
            if (mode === "coding") setCodingProgress(progress);
          },
          onChunk: piece => {
            if (output.classList.contains("message--thinking")) {
              output.className = "message message--assistant";
              output.replaceChildren();
              setStatus(mode === "coding" ? "Generating code…" : "Replying…", "loading");
              if (mode === "coding") setCodingProgress("Generating code…");
            }
            streamBatcher.push(piece);
          },
          maxContinuations: mode === "coding" && codingSettingsSnapshot.autoContinue ? maxAutoContinuations : 0,
          originalRequest: messageContent
        });
      } catch (error) {
        if (error?.generationStats) tokenStats = error.generationStats;
        finishDiagnosticStage(
          "generation",
          error?.name === "AbortError" ? "stopped" : "failed",
          generationStageStartedAt,
          {
            attempts: tokenStats.attempts || 1,
            continuations: tokenStats.continuations || 0,
            errorCategory: error?.requestDiagnostics?.errorCategory ||
              (error?.name === "AbortError" ? "aborted" : "request_error")
          }
        );
        throw error;
      }
      reply = generation.reply;
      tokenStats = generation.stats;
      if (tokenStats.truncated) diagnosticFinalStatus = "truncated";
      finishDiagnosticStage(
        "generation",
        generationController.signal.aborted ? "stopped" : tokenStats.truncated ? "truncated" : "completed",
        generationStageStartedAt,
        { attempts: tokenStats.attempts || 0, continuations: tokenStats.continuations || 0 }
      );
      streamBatcher.flush();
      if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
      if (!reply.trim()) throw new Error("The model returned an empty response.");
  
      let sandboxResult = null;
      let sandboxChecked = false;
      let sandboxStageRecorded = false;
      let reviewStageRecorded = false;
      let verificationStageRecorded = false;
      if (mode === "coding" && !tokenStats.truncated) {
        const staticAnalysisStartedAt = startDiagnosticStage();
        staticAudit = inspectCodingImplementation(messageContent, reply);
        finishDiagnosticStage("static-analysis", staticAudit.passed ? "passed" : "findings", staticAnalysisStartedAt, {
          findingCount: staticAudit.findings.length,
          findingCategories: staticAudit.categories
        });
        const originalReply = reply;
        const fullReviewEnabled = codingSettingsSnapshot.fullReview === true;
        output.className = "message message--thinking";
        const hasRunnableCode = looksLikeCode(originalReply);
        output.textContent = hasRunnableCode ? "Testing HTML…" : "Checking implementation…";
        setStatus(output.textContent, "loading");
        setCodingProgress(output.textContent);
        const sandboxStartedAt = startDiagnosticStage();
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
          finishDiagnosticStage("sandbox-test", sandboxResult.status, sandboxStartedAt, {
            scope: "load_runtime_and_safe_interaction_smoke_test",
            lastStage: sandboxResult.lastStage || null,
            milestones: Array.isArray(sandboxResult.milestones) ? sandboxResult.milestones : [],
            errorCount: Array.isArray(sandboxResult.errors) ? sandboxResult.errors.length : 0,
            interactionCount: Number(sandboxResult.interactions?.tested) || 0,
            interactionResponses: Number(sandboxResult.interactions?.responded) || 0,
            unresponsiveControlCount: Array.isArray(sandboxResult.interactions?.unresponsive) ? sandboxResult.interactions.unresponsive.length : 0,
            errorCategory: sandboxResult.errorCategory || (sandboxResult.status === "failed"
              ? (Array.isArray(sandboxResult.errors) && sandboxResult.errors.length ? "runtime_error" : "sandbox_error")
              : sandboxResult.status === "timeout" ? "sandbox_timeout" : null)
          });
          sandboxStageRecorded = true;
          if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

          // Every generated code response receives a semantic requirements audit.
          // Sandbox success only proves page-load/runtime health; timeouts and bridge
          // failures remain inconclusive and must not suppress this independent review.
          const shouldRunAiReview = true;
          if (shouldRunAiReview) {
            const reviewMode = fullReviewEnabled ? "full" : "requirements";
            const sandboxContext = sandboxResult.status === "passed"
              ? "The HTML document loaded in the browser sandbox without reported runtime errors. This does not prove feature completeness or interaction correctness."
              : sandboxResult.status === "skipped"
                ? "The browser sandbox could not execute this response: " + (sandboxResult.reason || "No complete HTML document was available.") + " Review the implementation without claiming it was executed."
                : "Browser sandbox findings (" + sandboxResult.status + "): " + JSON.stringify(
                  sandboxResult.errors?.length ? sandboxResult.errors : sandboxResult.reason || []
                );
            const staticContext = staticAudit?.findings.length
              ? "\n\nStatic implementation findings:\n" + staticAudit.findings.map(finding => "- [" + finding.category + "] " + finding.detail).join("\n")
              : "";
            const interactionContext = sandboxResult.interactions
              ? "\\n\\nBrowser interaction smoke test: " + sandboxResult.interactions.tested + " controls exercised, " + sandboxResult.interactions.responded + " produced an observable UI change, " + sandboxResult.interactions.unresponsive.length + " had no observable change. Controls with no observed change: " + sandboxResult.interactions.unresponsive.join(", ") + ". This is heuristic evidence, not proof that a control is broken; consider the requested behavior and inspect its handler before changing code."
              : "";
            const reviewContext = sandboxContext + staticContext + interactionContext;

            output.textContent = fullReviewEnabled
              ? "Full AI review…"
              : reviewMode === "requirements" ? "Checking requested features…" : "Fixing sandbox errors…";
            setStatus(output.textContent, "loading");
            setCodingProgress(output.textContent);
            const reviewStartedAt = startDiagnosticStage();
            let reviewFinishedAt = null;
            let reviewStatus = "completed";
            let reviewOutcome = "unchanged";
            let reviewReason = "none";
            let reviewErrorCategory = null;
            try {
              let review = await reviewCodingOutput(
                messageContent, originalReply, recentMessages, generationController.signal, reviewContext, reviewMode, settingsSnapshot
              );
              if (review?.stats) mergeTokenStats(tokenStats, review.stats);
              if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

              const initialReviewReply = typeof review?.reply === "string" ? review.reply.trim() : "";
              const hasActionableFindings = Boolean(staticAudit?.findings.length) ||
                (sandboxResult.status === "failed" && Array.isArray(sandboxResult.errors) && sandboxResult.errors.length > 0);
              let correctionRetryCount = 0;
              if (initialReviewReply === "NO_CHANGES" && hasActionableFindings && codingSettingsSnapshot.autoFix !== false) {
                correctionRetryCount = 1;
                output.textContent = "Retrying targeted corrections…";
                setStatus(output.textContent, "loading");
                setCodingProgress(output.textContent);
                const retryContext = reviewContext + "\n\nMANDATORY CORRECTION RETRY: The previous review left actionable findings unresolved. Correct every listed static-analysis and browser runtime finding in the complete implementation. Do not return NO_CHANGES unless each finding is demonstrably resolved in code.";
                review = await reviewCodingOutput(
                  messageContent, originalReply, recentMessages, generationController.signal, retryContext, "correction", settingsSnapshot
                );
                if (review?.stats) mergeTokenStats(tokenStats, review.stats);
                if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
              }
              reviewFinishedAt = diagnosticsEnabled ? performance.now() : null;
              const reviewedReply = typeof review?.reply === "string" ? review.reply.trim() : "";
              const reviewReturnedNoChange = reviewedReply === "NO_CHANGES";
              const reviewedCode = reviewReturnedNoChange ? originalReply : reviewedReply;
              if (review?.stats?.truncated) {
                reviewUnavailable = true;
                reviewUnavailableReason = "output_limit";
                reviewStatus = "failed";
                reviewReason = "output_limit";
                reply = originalReply;
              } else if (reviewReturnedNoChange || (reviewedCode && looksLikeCode(reviewedCode))) {
                if (reviewedCode === originalReply) {
                  if (staticAudit?.findings.length) {
                    reviewUnavailable = true;
                    reviewUnavailableReason = "static_findings_unresolved";
                    reviewStatus = "failed";
                    reviewReason = "static_findings_unresolved";
                  } else {
                    fullReviewCompleted = fullReviewEnabled;
                    requirementReviewCompleted = reviewMode === "requirements" || fullReviewEnabled;
                  }
                  if (sandboxResult.status === "failed" &&
                      Array.isArray(sandboxResult.errors) && sandboxResult.errors.length > 0 &&
                      codingSettingsSnapshot.autoFix !== false && !fullReviewEnabled && !staticAudit?.findings.length) {
                    reviewUnavailable = true;
                    reviewUnavailableReason = "no_correction";
                    reviewStatus = "failed";
                    reviewReason = "no_correction";
                  }
                  reviewOutcome = "unchanged";
                  reply = originalReply;
                } else {
                  output.textContent = "Rechecking HTML…";
                  setStatus("Rechecking HTML…", "loading");
                  setCodingProgress("Rechecking HTML…");
                  const verificationStartedAt = startDiagnosticStage();
                  let correctedSandbox;
                  try {
                    correctedSandbox = await runHtmlInSandbox(reviewedCode);
                  } catch (error) {
                    if (generationController.signal.aborted || error?.name === "AbortError") {
                      finishDiagnosticStage("final-verification", "stopped", verificationStartedAt, {
                        scope: "load_runtime_and_safe_interaction_smoke_test",
                        errorCategory: "aborted"
                      });
                      verificationStageRecorded = true;
                      throw error;
                    }
                    correctedSandbox = { status: "failed", errors: [] };
                  }
                  finishDiagnosticStage("final-verification", correctedSandbox.status, verificationStartedAt, {
                    scope: "load_runtime_and_safe_interaction_smoke_test",
                    errorCount: Array.isArray(correctedSandbox.errors) ? correctedSandbox.errors.length : 0,
                    errorCategory: correctedSandbox.errorCategory || (correctedSandbox.status === "failed"
                      ? (Array.isArray(correctedSandbox.errors) && correctedSandbox.errors.length ? "runtime_error" : "sandbox_error")
                      : correctedSandbox.status === "timeout" ? "sandbox_timeout" : null),
                    lastStage: correctedSandbox.lastStage || null,
                    milestones: Array.isArray(correctedSandbox.milestones) ? correctedSandbox.milestones : []
                  });
                  verificationStageRecorded = true;
                  if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

                  const originalWasRunnable = sandboxResult.status !== "skipped";
                  const correctedSandboxHasRuntimeErrors = Array.isArray(correctedSandbox.errors) &&
                    correctedSandbox.errors.length > 0;
                  const correctedSandboxInconclusive = ["timeout", "failed"].includes(correctedSandbox.status) &&
                    !correctedSandboxHasRuntimeErrors;
                  const correctedStaticAudit = inspectCodingImplementation(messageContent, reviewedCode);
                  const correctionFailed = !correctedStaticAudit.passed || correctedSandboxHasRuntimeErrors ||
                    (correctedSandbox.status === "skipped" && originalWasRunnable) ||
                    (correctedSandbox.status === "failed" && !correctedSandboxInconclusive) ||
                    (correctedSandbox.status === "timeout" && !correctedSandboxInconclusive);

                  if (correctionFailed) {
                    reviewUnavailable = true;
                    reviewUnavailableReason = "verification_failed";
                    reviewStatus = "failed";
                    reviewReason = "verification_failed";
                    reply = originalReply;
                  } else {
                    reply = reviewedCode;
                    reviewOutcome = "corrected";
                    reviewReason = "corrected";
                    fullReviewCompleted = fullReviewEnabled;
                    requirementReviewCompleted = reviewMode === "requirements" || fullReviewEnabled;
                    correctionCompleted = !fullReviewEnabled && correctedSandbox.status === "passed";
                    correctionVerificationInconclusive = correctedSandboxInconclusive;
                    sandboxResult = correctedSandbox;
                  }
                }
              } else {
                reviewUnavailable = true;
                reviewUnavailableReason = reviewedReply ? "incomplete_response" : "empty_response";
                reviewStatus = "failed";
                reviewReason = reviewUnavailableReason;
                reply = originalReply;
              }
            } catch (error) {
              if (generationController.signal.aborted || error?.name === "AbortError") {
                reviewStatus = "stopped";
                reviewReason = "aborted";
                reviewErrorCategory = "aborted";
                throw error;
              }
              if (error?.generationStats) mergeTokenStats(tokenStats, error.generationStats);
              reviewUnavailable = true;
              reviewUnavailableReason = "generation_error";
              reviewStatus = "failed";
              reviewReason = "generation_error";
              reviewErrorCategory = error?.requestDiagnostics?.errorCategory || "request_error";
              reply = originalReply;
            } finally {
              finishDiagnosticStage("ai-review", reviewStatus, reviewStartedAt, {
                mode: reviewMode,
                outcome: reviewOutcome,
                reason: reviewReason,
                correctionRetries: typeof correctionRetryCount === "number" ? correctionRetryCount : 0,
                errorCategory: reviewErrorCategory
              }, reviewFinishedAt);
              reviewStageRecorded = true;
            }
          } else {
            finishDiagnosticStage("ai-review", "skipped", null, {
              reason: sandboxResult.status === "timeout" ? "sandbox_timeout" :
                sandboxFailed && !sandboxHasActionableErrors ? "no_actionable_errors" :
                sandboxFailed ? "disabled" : sandboxResult.status === "skipped" ? "not_runnable" : "not_needed"
            });
            reviewStageRecorded = true;
          }
          if (!verificationStageRecorded) {
            finishDiagnosticStage("final-verification", "skipped", null, { reason: "no_reviewed_change" });
            verificationStageRecorded = true;
          }
        } catch (error) {
          if (generationController.signal.aborted || error?.name === "AbortError") {
            if (!sandboxStageRecorded) {
              finishDiagnosticStage("sandbox-test", "stopped", sandboxStartedAt, {
                scope: "load_runtime_and_safe_interaction_smoke_test",
                errorCategory: "aborted"
              });
              sandboxStageRecorded = true;
            }
            if (!reviewStageRecorded) {
              finishDiagnosticStage("ai-review", "skipped", null, { reason: "aborted" });
              reviewStageRecorded = true;
            }
            if (!verificationStageRecorded) {
              finishDiagnosticStage("final-verification", "skipped", null, { reason: "aborted" });
              verificationStageRecorded = true;
            }
            throw error;
          }
          if (!sandboxStageRecorded) {
            finishDiagnosticStage("sandbox-test", "failed", sandboxStartedAt, {
              scope: "load_runtime_and_safe_interaction_smoke_test",
              errorCount: 0,
              errorCategory: "sandbox_error"
            });
            sandboxStageRecorded = true;
          }
          if (!reviewStageRecorded) {
            finishDiagnosticStage("ai-review", "skipped", null, { reason: "sandbox_error" });
            reviewStageRecorded = true;
          }
          if (!verificationStageRecorded) {
            finishDiagnosticStage("final-verification", "skipped", null, { reason: "no_reviewed_change" });
            verificationStageRecorded = true;
          }
          reviewUnavailable = true;
          reviewUnavailableReason = "generation_error";
          reply = originalReply;
        }
      } else if (mode === "coding") {
        const skipReason = tokenStats.truncated ? "generation_truncated" : "not_code";
        finishDiagnosticStage("sandbox-test", "skipped", null, { reason: skipReason });
        finishDiagnosticStage("ai-review", "skipped", null, { reason: "not_run" });
        finishDiagnosticStage("final-verification", "skipped", null, { reason: "no_reviewed_change" });
      }
      if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
      if (reply && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        await new Promise(resolve => window.setTimeout(resolve, streamFadeDurationMs));
      }
      if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
      const completedReply = reply.trim();
      if (!completedReply) throw new Error("The model returned an empty response.");
  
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
            ? "Full AI review complete. HTML loaded and safe controls were smoke-tested; feature correctness is not guaranteed."
            : "Full AI review complete. Browser verification was inconclusive."
          : correctionCompleted
            ? "Requirement review corrected the implementation; the updated HTML passed verification."
            : correctionVerificationInconclusive
              ? "Requirement review corrected the implementation, but browser verification was inconclusive."
              : reviewUnavailable
              ? reviewUnavailableReason === "output_limit"
                ? "AI review reached its output limit; the original code was kept."
                : reviewUnavailableReason === "verification_failed"
                  ? "AI correction failed sandbox verification; the original code was kept."
                  : reviewUnavailableReason === "no_correction"
                    ? "AI correction did not resolve the sandbox failure; the original code was kept."
                    : reviewUnavailableReason === "static_findings_unresolved"
                      ? "Static analysis found missing or incomplete requirements that the AI review did not resolve; the original code was kept."
                      : reviewUnavailableReason === "incomplete_response"
                      ? "AI review did not return a complete code response; the original code was kept."
                      : reviewUnavailableReason === "empty_response"
                        ? "AI review returned no usable response; the original code was kept."
                        : "AI review could not finish; the original code was kept."
              : requirementReviewCompleted
                ? sandboxResult?.status === "passed"
                  ? "Automatic requirement review complete. The HTML sandbox passed its load/runtime and safe-control smoke checks; feature correctness is not guaranteed."
                  : sandboxResult?.status === "failed" && Array.isArray(sandboxResult.errors) && sandboxResult.errors.length > 0
                    ? "Automatic requirement review complete, but the sandbox reported runtime errors that were not corrected and verified."
                    : "Automatic requirement review complete. Browser verification was inconclusive; no code defect was inferred from the sandbox failure."
                : sandboxChecked
                  ? sandboxResult?.status === "passed"
                    ? "Sandbox test passed, but the requirement review did not complete."
                    : sandboxResult?.status === "skipped"
                      ? "Sandbox test skipped; the requirement review did not complete."
                      : "Sandbox verification was inconclusive; the requirement review did not complete."
                  : tokenStats.continuationFailed
                  ? "A continuation failed; the partial response was kept."
                  : "The response reached its output limit and may be incomplete.";
        output.append(note);
      }
      ui.scroll.scrollToBottom("auto");
      setStatus("Ready", "connected");
      announceCompletion();
    } catch (error) {
      diagnosticFinalStatus = generationController.signal.aborted || error?.name === "AbortError" ? "stopped" : "failed";
      if (error?.generationStats) tokenStats = error.generationStats;
      if (mode === "coding") {
        const skippedReason = generationController.signal.aborted || error?.name === "AbortError"
          ? "aborted"
          : "generation_failed";
        if (!diagnosticStages.some(stage => stage.name === "sandbox-test")) {
          finishDiagnosticStage("sandbox-test", "skipped", null, { reason: skippedReason });
        }
        if (!diagnosticStages.some(stage => stage.name === "ai-review")) {
          finishDiagnosticStage("ai-review", "skipped", null, { reason: skippedReason });
        }
        if (!diagnosticStages.some(stage => stage.name === "final-verification")) {
          finishDiagnosticStage("final-verification", "skipped", null, { reason: "no_reviewed_change" });
        }
      }
      if (generationController.signal.aborted || error?.name === "AbortError") {
        const partialReply = reply.trim();
        reply = partialReply;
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
        reply = partialReply;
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
      publishDiagnostics(reply.trim());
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
