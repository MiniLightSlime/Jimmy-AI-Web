export function createSubmissionDiagnostics({
  enabled,
  isEnabled,
  startedAt,
  mode,
  codingSettingsSnapshot,
  getTokenStats,
  getActiveRuntimeBackend,
  getModelPresetId,
  renderRuntimeDiagnostics
}) {
  const stages = [];
  const phaseForStage = name => ({
    understanding: "understand",
    planning: "plan",
    "acceptance-test-design": "plan",
    generation: "implement",
    "tool-inspect_code": "inspect",
    "tool-run_html": "execute",
    "sandbox-test": "execute",
    "static-analysis": "inspect",
    "ai-review": "diagnose",
    repair: "repair",
    "final-verification": "verify"
  })[name] || "workflow";
  let published = false;
  let finalStatus = "completed";
  const isActive = () => Boolean(enabled && isEnabled());

  function startStage() {
    return isActive() ? performance.now() : null;
  }

  function finishStage(name, status, stageStartedAt, details = {}, finishedAt = null) {
    if (!isActive()) return;
    const completedAt = Number.isFinite(finishedAt) ? finishedAt : performance.now();
    stages.push({
      name,
      phase: phaseForStage(name),
      status,
      startedAtMs: stageStartedAt === null ? null : Math.max(0, stageStartedAt - startedAt),
      durationMs: stageStartedAt === null ? null : Math.max(0, completedAt - stageStartedAt),
      ...details
    });
  }

  function publish(finalReply) {
    if (!isActive() || published) return;
    published = true;
    const tokenStats = getTokenStats() || {};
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
          fullReview: codingSettingsSnapshot.fullReview === true,
          workflowProfile: codingSettingsSnapshot.profile || "balanced"
        } : null,
        finalStatus,
        pipelineMs: Math.max(0, performance.now() - startedAt),
        output: {
          words: visibleText.trim() ? visibleText.trim().split(/\s+/).filter(Boolean).length : 0,
          characters: visibleText.length
        },
        stages: [...stages].sort((a, b) => {
          if (a.startedAtMs === null) return b.startedAtMs === null ? 0 : 1;
          if (b.startedAtMs === null) return -1;
          return a.startedAtMs - b.startedAtMs;
        }),
        requests,
        omittedRequestRecords: tokenStats.omittedRequestRecords || 0,
        tokens: {
          contextSize: tokenStats.contextSize,
          promptTokensEstimate: tokenStats.promptTokens,
          promptTokensReported: tokenStats.promptTokensReportedKnown ? tokenStats.promptTokensReported : sumRequestField("promptTokensReported"),
          outputAllowance: tokenStats.outputAllowance,
          completionTokensReported: tokenStats.completionTokensReportedKnown ? tokenStats.completionTokensReported : sumRequestField("completionTokensReported"),
          outputTokensEstimated: tokenStats.outputTokensEstimatedKnown ? tokenStats.outputTokensEstimated : sumRequestField("outputTokensEstimated"),
          totalTokensReported: tokenStats.totalTokensReportedKnown ? tokenStats.totalTokensReported : sumRequestField("totalTokensReported"),
          reasoningTokensReported: tokenStats.reasoningTokensReported ? tokenStats.reasoningTokens : sumRequestField("reasoningTokens"),
          attempts: tokenStats.attempts || requests.length,
          continuations: tokenStats.continuations || 0,
          truncated: Boolean(tokenStats.truncated),
          continuationFailed: Boolean(tokenStats.continuationFailed)
        }
      });
    } catch {
      // Diagnostics must never interrupt generation or cleanup.
    }
  }

  return {
    startStage,
    finishStage,
    publish,
    setFinalStatus(status) { finalStatus = status; },
    hasStage(name) { return stages.some(stage => stage.name === name); }
  };
}
