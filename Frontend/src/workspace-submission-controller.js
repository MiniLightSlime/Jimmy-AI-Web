import { buildCodingPlan, buildCodingPlanInstruction, inspectCodingImplementation } from "./coding-pipeline.js";
import { runCodingAgentLoop } from "./coding-agent-loop.js";
import { extractRunnableHtml } from "./code-sandbox.js";
import { createSubmissionDiagnostics } from "./workspace-submission-diagnostics.js";
import { REASONING_TARGET_TOKENS } from "./model-generation-presets.js";
import { getCodingWorkflowProfile } from "./coding-workflow.js";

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
    generateCodingWithTools = null,
    getCodingSettings,
    getCodingCapabilities = () => ({}),
    getGenerationSettings = () => ({}),
    getThinkingEnabled = () => true,
    runHtmlInSandbox,
    reviewCodingOutput,
    generateCodingTestPlan = async () => ({ tests: [], valid: false, reason: "unavailable" }),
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
      coding: { ...(getCodingSettings() || {}) },
      thinkingEnabled: Boolean(getThinkingEnabled())
    };
    const codingSettingsSnapshot = settingsSnapshot.coding;
    if (getPendingAttachments()[mode].some(item => item.state === "loading")) {
      setStatus("Still reading attached files…", "loading");
      return;
    }
    const sentAttachments = getPendingAttachments()[mode].filter(item => item.state === "ready");
    const messageContent = buildAttachmentPrompt(text, sentAttachments);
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
    let reasoningDetails = null;
    let reasoningContent = null;
    let reasoningText = "";
    let codingProgressElement = null;
    let currentOutputProgress = "Thinking…";
    const setOutputProgress = message => {
      currentOutputProgress = String(message);
      if (mode === "coding" && codingProgressElement) codingProgressElement.textContent = currentOutputProgress;
      else output.textContent = currentOutputProgress;
    };
    if (mode === "coding") {
      codingProgressElement = document.createElement("div");
      codingProgressElement.className = "message-reasoning-status";
      codingProgressElement.textContent = "Preparing implementation…";
      output.append(codingProgressElement);
    }
    const workspaceConversation = getWorkspaceConversation(mode);
    workspaceConversation.push({ role: "user", content: messageContent });
    const diagnosticsEnabled = isRuntimeDiagnosticsEnabled();
    const diagnosticsStartedAt = diagnosticsEnabled ? performance.now() : null;
    let reply = "";
    let tokenStats = createTokenStats(getActivePerformanceConfig() ? getActivePerformanceConfig().n_ctx : 0);
    const diagnostics = createSubmissionDiagnostics({
      enabled: diagnosticsEnabled,
      isEnabled: isRuntimeDiagnosticsEnabled,
      startedAt: diagnosticsStartedAt,
      mode,
      codingSettingsSnapshot,
      getTokenStats: () => tokenStats,
      getActiveRuntimeBackend,
      getModelPresetId,
      renderRuntimeDiagnostics
    });
    const {
      startStage: startDiagnosticStage,
      finishStage: finishDiagnosticStage,
      publish: publishDiagnostics
    } = diagnostics;
    const toolStageStarts = new Map();
    let fullReviewCompleted = false;
    let requirementReviewCompleted = false;
    let correctionVerificationInconclusive = false;
    let correctionCompleted = false;
    let reviewUnavailable = false;
    let reviewUnavailableReason = null;
    const streamFadeDurationMs = 135;
    let codingPlan = null;
    const workflowProfile = getCodingWorkflowProfile(codingSettingsSnapshot.profile, getCodingCapabilities());
    const repairBudget = workflowProfile.repairAttempts;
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
        const understandingStartedAt = startDiagnosticStage();
        codingPlan = buildCodingPlan(messageContent);
        finishDiagnosticStage("understanding", "completed", understandingStartedAt, {
          implementationIntent: codingPlan.implementationIntent,
          requirementCount: codingPlan.requirements.length
        });
        const planningStartedAt = startDiagnosticStage();
        finishDiagnosticStage("planning", "completed", planningStartedAt, {
          requirementCount: codingPlan.requirements.length,
          workflowProfile: workflowProfile.id,
          acceptanceTestsEnabled: workflowProfile.acceptanceTests,
          aiReviewEnabled: workflowProfile.aiReview,
          repairBudget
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
        const generateTask = mode === "coding" && typeof generateCodingWithTools === "function"
          ? generateCodingWithTools
          : generateWithContinuations;
        generation = await generateTask({
          messages: [generationSystemPrompt, ...recentMessages],
          mode: mode,
          signal: generationController.signal,
          settingsSnapshot,
          onReasoning: (piece, field) => {
            if (!settingsSnapshot.thinkingEnabled || typeof piece !== "string" || !piece) return;
            if (field === undefined && ["reasoning_content", "reasoning", "analysis", "thinking"].includes(piece)) {
              const progress = mode === "coding" ? "Reasoning before code…" : "Reasoning…";
              setOutputProgress(progress);
              setStatus(progress, "loading");
              if (mode === "coding") setCodingProgress(progress);
              return;
            }
            if (!reasoningDetails) {
              reasoningDetails = document.createElement("details");
              reasoningDetails.className = "message-reasoning";
              reasoningDetails.open = true;
              const summary = document.createElement("summary");
              summary.textContent = "Thinking · " + REASONING_TARGET_TOKENS.toLocaleString() + "-token target";
              reasoningContent = document.createElement("div");
              reasoningContent.className = "message-reasoning-content";
              reasoningDetails.append(summary, reasoningContent);
              output.append(reasoningDetails);
              const progress = mode === "coding" ? "Reasoning before code…" : "Reasoning…";
              if (mode === "coding") setOutputProgress(progress);
              setStatus(progress, "loading");
              if (mode === "coding") setCodingProgress(progress);
            }
            reasoningText += piece;
            reasoningContent.textContent = reasoningText;
          },
          onChunk: piece => {
            if (mode !== "coding" && output.classList.contains("message--thinking")) {
              output.className = "message message--assistant";
              if (!reasoningDetails) output.replaceChildren();
              setStatus("Replying…", "loading");
            }
            if (mode === "coding" && output.classList.contains("message--thinking")) {
              setOutputProgress("Generating code…");
              setStatus("Generating code…", "loading");
              setCodingProgress("Generating code…");
            }
            streamBatcher.push(piece);
          },
          maxContinuations: mode === "coding" && codingSettingsSnapshot.autoContinue ? maxAutoContinuations : 0,
          originalRequest: messageContent,
          attachments: mode === "coding" ? sentAttachments : [],
          onToolProgress: progress => {
            if (progress?.stage === "tool-execution") {
              toolStageStarts.set(progress.call, startDiagnosticStage());
              const label = progress.tool === "run_html"
                ? "Running HTML in the sandbox…"
                : progress.tool === "inspect_code"
                  ? "Inspecting implementation…"
                  : "Executing " + String(progress.tool || "tool") + "…";
              setOutputProgress(label);
              setStatus(label, "loading");
              if (mode === "coding") setCodingProgress(label);
              return;
            }
            if (progress?.stage === "tool-result") {
              const startedAt = toolStageStarts.get(progress.call) ?? null;
              toolStageStarts.delete(progress.call);
              finishDiagnosticStage("tool-" + String(progress.tool || "unknown"), progress.status || "completed", startedAt, {
                round: progress.round,
                call: progress.call,
                outcome: progress.result || null
              });
            }
          }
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
      for (const attachment of sentAttachments) attachment.content = "";
      reply = generation.reply;
      tokenStats = generation.stats;
      if (tokenStats.truncated) diagnostics.setFinalStatus("truncated");
      finishDiagnosticStage(
        "generation",
        generationController.signal.aborted ? "stopped" : tokenStats.truncated ? "truncated" : "completed",
        generationStageStartedAt,
        {
          attempts: tokenStats.attempts || 0,
          continuations: tokenStats.continuations || 0,
          toolRounds: Number(generation.toolRounds) || 0,
          toolCallsExecuted: Number(generation.toolCallsExecuted) || 0,
          toolErrors: Number(generation.toolErrors) || 0,
          toolSupportUnavailable: generation.toolSupportUnavailable === true
        }
      );
      streamBatcher.flush();
      if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");
      if (!reply.trim()) throw new Error("The model returned an empty response.");
  
      let sandboxResult = null;
      let acceptanceTestPlan = null;
      let acceptanceTestPlanStatus = "not_applicable";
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
        const fullReviewEnabled = codingSettingsSnapshot.fullReview === true || workflowProfile.reviewMode === "full";
        const hasRunnableCode = looksLikeCode(originalReply);
        if (workflowProfile.acceptanceTests && extractRunnableHtml(originalReply) && codingPlan?.implementationIntent) {
          acceptanceTestPlanStatus = "unavailable";
          const testPlanStartedAt = startDiagnosticStage();
          setOutputProgress("Designing acceptance tests…");
          setStatus(currentOutputProgress, "loading");
          setCodingProgress(currentOutputProgress);
          try {
            const generatedPlan = await generateCodingTestPlan(messageContent, originalReply, recentMessages, generationController.signal, settingsSnapshot);
            if (generatedPlan?.stats) mergeTokenStats(tokenStats, generatedPlan.stats);
            if (generatedPlan?.valid && Array.isArray(generatedPlan.tests)) {
              acceptanceTestPlan = generatedPlan;
              acceptanceTestPlanStatus = "ready";
            }
            finishDiagnosticStage("acceptance-test-design", acceptanceTestPlan ? "completed" : "unavailable", testPlanStartedAt, {
              testCount: acceptanceTestPlan?.tests.length || 0,
              stepCount: acceptanceTestPlan?.totalSteps || 0,
              reason: acceptanceTestPlan ? null : generatedPlan?.reason || "no_valid_tests"
            });
          } catch (error) {
            if (generationController.signal.aborted || error?.name === "AbortError") throw error;
            finishDiagnosticStage("acceptance-test-design", "unavailable", testPlanStartedAt, { reason: "generation_failed" });
          }
        }
        setOutputProgress(acceptanceTestPlan ? "Running acceptance tests…" : hasRunnableCode ? "Testing HTML…" : "Checking implementation…");
        setStatus(currentOutputProgress, "loading");
        setCodingProgress(currentOutputProgress);
        const sandboxStartedAt = startDiagnosticStage();
        try {
          try {
            sandboxResult = await runHtmlInSandbox(originalReply, undefined, acceptanceTestPlan);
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
            scope: acceptanceTestPlan ? "requirement_driven_acceptance_tests_and_interaction_smoke_test" : "load_runtime_and_safe_interaction_smoke_test",
            acceptanceTestCount: Number(sandboxResult.testResults?.tests?.length) || 0,
            acceptanceTestsPassed: Number(sandboxResult.testResults?.passed) || 0,
            acceptanceTestsFailed: Number(sandboxResult.testResults?.failed) || 0,
            acceptanceTestStepsPassed: Number(sandboxResult.testResults?.stepsPassed) || 0,
            acceptanceTestStepsFailed: Number(sandboxResult.testResults?.stepsFailed) || 0,
            lastStage: sandboxResult.lastStage || null,
            milestones: Array.isArray(sandboxResult.milestones) ? sandboxResult.milestones : [],
            errorCount: Array.isArray(sandboxResult.errors) ? sandboxResult.errors.length : 0,
            interactionCount: Number(sandboxResult.interactions?.tested) || 0,
            interactionResponses: Number(sandboxResult.interactions?.responded) || 0,
            unresponsiveControlCount: Array.isArray(sandboxResult.interactions?.unresponsive) ? sandboxResult.interactions.unresponsive.length : 0,
            errorCategory: sandboxResult.errorCategory || (sandboxResult.status === "failed"
              ? (sandboxResult.testResults?.failed > 0 ? "acceptance_test_failure" : Array.isArray(sandboxResult.errors) && sandboxResult.errors.length ? "runtime_error" : "sandbox_error")
              : sandboxResult.status === "timeout" ? "sandbox_timeout" : null)
          });
          sandboxStageRecorded = true;
          if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

          // Every generated code response receives a semantic requirements audit.
          // Sandbox success only proves page-load/runtime health; timeouts and bridge
          // failures remain inconclusive and must not suppress this independent review.
          const shouldRunAiReview = workflowProfile.aiReview || codingSettingsSnapshot.fullReview === true;
          if (shouldRunAiReview) {
            const reviewMode = fullReviewEnabled ? "full" : "requirements";
            const reviewStartedAt = startDiagnosticStage();
            let reviewFinishedAt = null;
            let reviewStatus = "completed";
            let reviewOutcome = "unchanged";
            let reviewReason = "none";
            let reviewErrorCategory = null;
            let correctionRetryCount = 0;
            let repairStageStartedAt = null;
            let agentReviewCalls = 0;
            let agentVerificationRuns = 0;
            try {
              const agentResult = await runCodingAgentLoop({
                originalRequest: messageContent,
                initialCode: originalReply,
                initialAudit: staticAudit,
                initialSandbox: sandboxResult,
                signal: generationController.signal,
                maxRepairAttempts: repairBudget,
                initialReviewMode: reviewMode,
                isImplementation: value => Boolean(value && looksLikeCode(value)),
                reviewImplementation: async ({ code, context, mode, round }) => {
                  const label = round === 0
                    ? (mode === "full" ? "Full AI review…" : "Checking requested features…")
                    : "Repair review " + round + "…";
                  setOutputProgress(label);
                  setStatus(label, "loading");
                  setCodingProgress(label);
                  const result = await reviewCodingOutput(
                    messageContent, code, recentMessages, generationController.signal,
                    context, mode, settingsSnapshot
                  );
                  if (result?.stats) mergeTokenStats(tokenStats, result.stats);
                  return result;
                },
                verifyImplementation: async (candidate, details) => {
                  setOutputProgress("Re-running browser and requirement tests…");
                  setStatus(currentOutputProgress, "loading");
                  setCodingProgress(currentOutputProgress);
                  const verificationStartedAt = startDiagnosticStage();
                  const audit = inspectCodingImplementation(messageContent, candidate);
                  let tested;
                  try {
                    tested = await runHtmlInSandbox(candidate, undefined, acceptanceTestPlan);
                  } catch (error) {
                    if (generationController.signal.aborted || error?.name === "AbortError") throw error;
                    tested = {
                      status: "failed",
                      reason: "Sandbox verification could not complete: " + (error?.message || String(error)),
                      errors: []
                    };
                  }
                  staticAudit = audit;
                  sandboxResult = tested;
                  finishDiagnosticStage("final-verification", tested.status, verificationStartedAt, {
                    scope: acceptanceTestPlan ? "static_analysis_acceptance_tests_and_interaction_smoke_test" : "static_analysis_and_load_runtime_safe_interaction",
                    acceptanceTestCount: Number(tested.testResults?.tests?.length) || 0,
                    acceptanceTestsPassed: Number(tested.testResults?.passed) || 0,
                    acceptanceTestsFailed: Number(tested.testResults?.failed) || 0,
                    acceptanceTestStepsPassed: Number(tested.testResults?.stepsPassed) || 0,
                    acceptanceTestStepsFailed: Number(tested.testResults?.stepsFailed) || 0,
                    repairAttempt: details.repairAttempts,
                    findingCount: audit.findings.length,
                    findingCategories: audit.categories,
                    errorCount: Array.isArray(tested.errors) ? tested.errors.length : 0,
                    interactionCount: Number(tested.interactions?.tested) || 0,
                    interactionResponses: Number(tested.interactions?.responded) || 0,
                    errorCategory: tested.errorCategory || (tested.status === "failed"
                      ? (tested.testResults?.failed > 0 ? "acceptance_test_failure" : tested.errors?.length ? "runtime_error" : "sandbox_error")
                      : tested.status === "timeout" ? "sandbox_timeout" : null),
                    lastStage: tested.lastStage || null,
                    milestones: Array.isArray(tested.milestones) ? tested.milestones : []
                  });
                  verificationStageRecorded = true;
                  if (repairStageStartedAt !== null) {
                    finishDiagnosticStage("repair", audit.passed && tested.status === "passed" ? "verified" : "findings", repairStageStartedAt, {
                      repairAttempt: details.repairAttempts,
                      findingCount: audit.findings.length,
                      browserStatus: tested.status
                    });
                    repairStageStartedAt = null;
                  }
                  return { audit, sandbox: tested };
                },
                onProgress: progress => {
                  if (progress.stage === "verification") {
                    repairStageStartedAt = startDiagnosticStage();
                    setOutputProgress("Verifying correction " + (progress.round + 1) + "…");
                    setStatus(currentOutputProgress, "loading");
                    setCodingProgress(currentOutputProgress);
                  }
                }
              });
              reviewFinishedAt = diagnosticsEnabled ? performance.now() : null;
              correctionRetryCount = agentResult.repairAttempts;
              agentReviewCalls = agentResult.reviewCalls;
              agentVerificationRuns = agentResult.verificationRuns;
              if (generationController.signal.aborted) throw new DOMException("The generation was stopped.", "AbortError");

              if (agentResult.accepted) {
                reply = agentResult.code;
                reviewOutcome = reply === originalReply ? "unchanged" : "corrected";
                reviewReason = agentResult.reason;
                fullReviewCompleted = fullReviewEnabled;
                requirementReviewCompleted = true;
                correctionCompleted = reply !== originalReply && agentResult.reason === "verified";
                correctionVerificationInconclusive = Boolean(agentResult.verificationInconclusive);
              } else {
                reply = agentResult.code || originalReply;
                reviewStatus = "failed";
                reviewReason = agentResult.reason;
                reviewUnavailable = true;
                reviewUnavailableReason = agentResult.reason === "output_limit" ? "output_limit"
                  : agentResult.reason === "incomplete_response" || agentResult.reason === "empty_response"
                    ? agentResult.reason
                    : agentResult.audit?.findings?.length
                      ? "static_findings_unresolved"
                      : agentResult.sandbox?.testResults?.failed > 0
                        ? "acceptance_tests_unresolved" : "verification_failed";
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
                correctionRetries: correctionRetryCount,
                reviewRounds: agentReviewCalls,
                verificationRuns: agentVerificationRuns,
                repairBudget,
                workflowProfile: workflowProfile.id,
                errorCategory: reviewErrorCategory
              }, reviewFinishedAt);
              reviewStageRecorded = true;
            }
          } else {
            finishDiagnosticStage("ai-review", "skipped", null, { reason: "not_run" });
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
      if (reasoningDetails) {
        reasoningDetails.open = false;
        output.append(reasoningDetails);
      }
      const generatedFiles = Array.isArray(generation.generatedFiles) ? generation.generatedFiles : [];
      const fileAttachments = [...sentAttachments, ...generatedFiles];
      const editableAttachments = fileAttachments.filter(attachment =>
        hasEditedFilePayload(completedReply, attachment, fileAttachments.length)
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
            ? acceptanceTestPlan
              ? "Requirement review repaired the implementation; " + (sandboxResult?.testResults?.passed || 0) + " acceptance tests passed and " + (sandboxResult?.testResults?.stepsPassed || 0) + " assertion steps passed, followed by an independent review. Other untested behavior may still be incorrect."
              : "Requirement review repaired the implementation; static checks, browser smoke tests, and a follow-up review passed. Untested behavior may still be incorrect."
            : correctionVerificationInconclusive
              ? "Requirement review corrected the implementation, but browser verification was inconclusive."
              : reviewUnavailable
              ? reviewUnavailableReason === "output_limit"
                  ? "AI review reached its output limit; the latest complete implementation was kept."
                  : reviewUnavailableReason === "verification_failed"
                  ? "AI correction did not pass verification; the latest complete implementation was kept."
                  : reviewUnavailableReason === "no_correction"
                    ? "AI correction did not resolve every issue; the latest complete implementation was kept."
                    : reviewUnavailableReason === "static_findings_unresolved"
                      ? "Static analysis still found missing or incomplete requirements; the latest complete implementation was kept."
                      : reviewUnavailableReason === "acceptance_tests_unresolved"
                        ? "Some requirement-driven acceptance tests still failed; the latest complete implementation was kept."
                      : reviewUnavailableReason === "incomplete_response"
                      ? "AI review did not return a usable correction; the latest complete implementation was kept."
                      : reviewUnavailableReason === "empty_response"
                        ? "AI review returned no usable correction; the latest complete implementation was kept."
                        : "AI review could not finish; the latest complete implementation was kept."
               : !workflowProfile.aiReview && codingSettingsSnapshot.fullReview !== true
                ? sandboxResult?.status === "passed"
                  ? "Basic workflow completed its local browser checks; the additional AI review was skipped."
                  : "Basic workflow completed without conclusive browser verification; the additional AI review was skipped."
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
        if (Number(generation.toolCallsExecuted) > 0) {
          note.textContent += " Used " + generation.toolCallsExecuted + " local tool call" +
            (generation.toolCallsExecuted === 1 ? "" : "s") + " (" + (generation.toolRounds || 0) + " round" +
            (generation.toolRounds === 1 ? "" : "s") + ").";
        }
        if (generation.toolErrors > 0) {
          note.textContent += " " + generation.toolErrors + " tool call" +
            (generation.toolErrors === 1 ? " returned an error." : "s returned errors.");
        }
        if (generation.toolSupportUnavailable) {
          note.textContent += " This model's chat template does not support native tool calls; normal generation continued.";
        }
        if (acceptanceTestPlan && sandboxResult?.testResults) {
          note.textContent += " Acceptance tests: " + sandboxResult.testResults.passed + " passed, " + sandboxResult.testResults.failed + " failed (" + (sandboxResult.testResults.stepsPassed || 0) + "/" + ((sandboxResult.testResults.stepsPassed || 0) + (sandboxResult.testResults.stepsFailed || 0)) + " assertions passed).";
        } else if (acceptanceTestPlanStatus === "unavailable") {
          note.textContent += " Requirement-driven acceptance tests could not be generated; only static and generic browser checks were available.";
        }
        output.append(note);
      }
      ui.scroll.scrollToBottom("auto");
      setStatus("Ready", "connected");
      announceCompletion();
    } catch (error) {
      diagnostics.setFinalStatus(generationController.signal.aborted || error?.name === "AbortError" ? "stopped" : "failed");
      if (error?.generationStats) tokenStats = error.generationStats;
      if (mode === "coding") {
        const skippedReason = generationController.signal.aborted || error?.name === "AbortError"
          ? "aborted"
          : "generation_failed";
        if (!diagnostics.hasStage("sandbox-test")) {
          finishDiagnosticStage("sandbox-test", "skipped", null, { reason: skippedReason });
        }
        if (!diagnostics.hasStage("ai-review")) {
          finishDiagnosticStage("ai-review", "skipped", null, { reason: skippedReason });
        }
        if (!diagnostics.hasStage("final-verification")) {
          finishDiagnosticStage("final-verification", "skipped", null, { reason: "no_reviewed_change" });
        }
      }
      if (generationController.signal.aborted || error?.name === "AbortError") {
        const partialReply = mode === "coding" ? "" : reply.trim();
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
          if (reasoningDetails) {
            reasoningDetails.open = false;
            output.append(reasoningDetails);
          }
          const stoppedNote = document.createElement("span");
          stoppedNote.className = "message-stopped-note";
          stoppedNote.textContent = "Stopped";
          output.append(stoppedNote);
        } else if (reasoningDetails) {
          output.className = "message message--assistant";
          reasoningDetails.open = false;
          output.replaceChildren(reasoningDetails);
          const stoppedNote = document.createElement("span");
          stoppedNote.className = "message-stopped-note";
          stoppedNote.textContent = "Stopped before a reply was produced.";
          output.append(stoppedNote);
        } else {
          output.remove();
        }
        addDiagnostic("Generation", "Stopped by user");
        setStatus("Stopped", "connected");
      } else {
        const partialReply = mode === "coding" ? "" : (reply.trim()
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
          if (reasoningDetails) {
            reasoningDetails.open = false;
            output.append(reasoningDetails);
          }
          const partialNote = document.createElement("span");
          partialNote.className = "message-stopped-note";
          partialNote.textContent = "Generation was interrupted by an error. The partial response was saved.";
          output.append(partialNote);
        } else if (reasoningDetails) {
          workspaceConversation.pop();
          setWorkspaceConversation(mode, workspaceConversation);
          output.className = "message message--assistant";
          reasoningDetails.open = false;
          output.replaceChildren(reasoningDetails);
          const failedNote = document.createElement("span");
          failedNote.className = "message-stopped-note";
          failedNote.textContent = "Generation ended before a reply was produced.";
          output.append(failedNote);
        } else {
          workspaceConversation.pop();
          setWorkspaceConversation(mode, workspaceConversation);
          output.remove();
        }
        addMessage("Error: " + (error?.message || error), "error", ui.messages, ui.scroll);
        setStatus(getEngine() ? "Ready · generation error" : "Model unavailable", getEngine() ? "connected" : "offline");
      }
    } finally {
      if (reasoningDetails) reasoningDetails.open = false;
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
