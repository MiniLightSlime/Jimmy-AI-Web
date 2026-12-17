function createRuntimeDiagnostics(summaryElement, logElement) {
  const number = value => Number.isFinite(value) ? value.toLocaleString() : "not reported";
  const duration = value => Number.isFinite(value) ? value < 1000
    ? value.toFixed(0) + " ms"
    : (value / 1000).toFixed(2) + " sec" : "not measured";
  const backendLabels = {
    "webgpu-requested": "WebGPU requested; actual GPU layer use is unreported",
    cpu: "CPU",
    "cpu-fallback": "CPU fallback"
  };
  const stageLabels = {
    planning: "Implementation planning",
    generation: "Initial generation",
    "static-analysis": "Static implementation analysis",
    "sandbox-test": "Sandbox test",
    "ai-review": "AI review / correction",
    "final-verification": "Final verification"
  };
  const statusLabels = {
    completed: "completed",
    passed: "passed",
    failed: "failed",
    stopped: "stopped",
    truncated: "output limit reached",
    skipped: "skipped",
    timeout: "timed out",
    findings: "findings detected"
  };
  const reasonLabels = {
    disabled: "disabled in settings",
    not_needed: "not needed",
    not_runnable: "response was not runnable HTML",
    generation_truncated: "generation was truncated",
    not_code: "response was not recognized as code",
    not_run: "not run",
    no_reviewed_change: "no changed response to verify",
    output_limit: "review reached its output limit",
    no_correction: "review returned no correction",
    verification_failed: "corrected response failed verification",
    static_findings_unresolved: "static implementation findings remain unresolved",
    incomplete_response: "review did not return complete code",
    empty_response: "review returned no usable response",
    generation_error: "review request failed",
    sandbox_error: "sandbox could not complete",
    sandbox_timeout: "sandbox watchdog timed out; no code defect was confirmed",
    no_actionable_errors: "sandbox failed without a concrete runtime finding",
    aborted: "stopped by user",
    generation_failed: "generation failed before Coding checks",
    none: "no changes were needed",
    corrected: "correction passed verification"
  };
  const finishLabels = {
    stop: "natural stop",
    length: "output limit reached",
    max_tokens: "output limit reached",
    max_output_tokens: "output limit reached",
    inferred_length: "output limit inferred from token count",
    not_reported: "not reported",
    other: "unrecognized finish reason"
  };
  const stageName = value => stageLabels[value] || "Other stage";
  const statusName = value => statusLabels[value] || "not reported";
  const reasonName = value => reasonLabels[value] || "not reported";

  return stats => {
    if (!summaryElement || !logElement) return;
    if (!stats) {
      summaryElement.textContent = "No response has been measured yet.";
      logElement.textContent = "When enabled, this panel separates model requests, Coding stages, stream timing, and token usage. It records metadata and counts only—not prompts, reasoning text, or generated code.";
      return;
    }

    const backend = backendLabels[stats.backend] || "Unknown";
    const requests = Array.isArray(stats.requests) ? stats.requests : [];
    const stages = Array.isArray(stats.stages) ? stats.stages : [];
    const tokens = stats.tokens || {};
    const mode = stats.mode === "coding" ? "Coding" : stats.mode === "chat" ? "Chat" : "Unknown workspace";
    const requestCount = Number.isFinite(tokens.attempts) ? tokens.attempts : requests.length;
    const finalStatus = statusName(stats.finalStatus);
    summaryElement.textContent =
      "Last " + mode + " run (" + backend + "): " + requestCount + " model request" +
      (requestCount === 1 ? "" : "s") + " · " + duration(stats.pipelineMs) + " total · " + finalStatus;

    const lines = [
      "Workspace: " + mode,
      "Runtime mode: " + backend,
      "Model preset: " + (typeof stats.modelPresetId === "string" ? stats.modelPresetId : "not reported"),
      "Overall pipeline time: " + duration(stats.pipelineMs),
      ...(stats.codingSettings ? [
        "Coding options: auto-continue " + (stats.codingSettings.autoContinue ? "on" : "off") +
          " · auto-fix " + (stats.codingSettings.autoFix ? "on" : "off") +
          " · full AI review " + (stats.codingSettings.fullReview ? "on" : "off")
      ] : []),
      "Final result: " + finalStatus,
      "Final visible output: " + number(stats.output?.words) + " words · " + number(stats.output?.characters) + " characters",
      "",
      "PIPELINE STAGES"
    ];

    if (stages.length) {
      for (const stage of stages) {
        const label = stageName(stage.name);
        const status = statusName(stage.status);
        const details = [];
        if (Number.isFinite(stage.startedAtMs)) details.push("started at " + duration(stage.startedAtMs));
        if (Number.isFinite(stage.durationMs)) details.push(duration(stage.durationMs));
        if (Number.isFinite(stage.requirementCount)) details.push(stage.requirementCount + " checklist item(s)");
        if (Number.isFinite(stage.findingCount)) details.push(stage.findingCount + " static finding(s)");
        if (Array.isArray(stage.findingCategories) && stage.findingCategories.length) {
          details.push("finding types: " + stage.findingCategories.join(", "));
        }
        if (Number.isFinite(stage.errorCount)) details.push(stage.errorCount + " sandbox error(s)");
        if (Number.isFinite(stage.interactionCount)) details.push(stage.interactionCount + " controls exercised");
        if (Number.isFinite(stage.interactionResponses)) details.push(stage.interactionResponses + " controls produced an observable response");
        if (Number.isFinite(stage.unresponsiveControlCount)) details.push(stage.unresponsiveControlCount + " controls had no observable response");
        if (stage.scope === "load_and_runtime_errors_only") details.push("HTML load/runtime checks only");
        if (stage.scope === "load_runtime_and_safe_interaction_smoke_test") details.push("safe visible-control smoke test; not a full feature test");
        if (typeof stage.lastStage === "string") details.push("last sandbox handshake stage: " + stage.lastStage);
        if (stage.mode === "full" || stage.mode === "correction") {
          details.push(stage.mode === "full" ? "full review" : "targeted correction");
        }
        if (stage.outcome === "corrected") details.push("changed response accepted");
        else if (stage.outcome === "unchanged") details.push("response unchanged");
        if (stage.reason) details.push(reasonName(stage.reason));
        if (stage.errorCategory) details.push("error category: " + stage.errorCategory);
        lines.push("- " + label + ": " + status + (details.length ? " · " + details.join(" · ") : ""));
      }
    } else {
      lines.push("No separate pipeline stages were recorded.");
    }

    lines.push(
      "",
      "AGGREGATED TOKEN USAGE (ALL MODEL REQUESTS)",
      "Context size per request: " + number(tokens.contextSize),
      "Estimated prompt tokens combined: " + number(tokens.promptTokensEstimate),
      "Runtime-reported prompt tokens combined: " + number(tokens.promptTokensReported),
      "Combined output allowance across requests: " + number(tokens.outputAllowance),
      "Runtime-reported completion tokens combined: " + number(tokens.completionTokensReported),
      "Locally estimated visible-output tokens combined: " + number(tokens.outputTokensEstimated),
      "Runtime-reported reasoning tokens combined: " + number(tokens.reasoningTokensReported),
      "Runtime-reported total tokens combined: " + number(tokens.totalTokensReported),
      "Model requests: " + number(tokens.attempts),
      "Automatic continuations: " + number(tokens.continuations),
      "Any request truncated: " + (tokens.truncated ? "yes" : "no"),
      "Continuation failed: " + (tokens.continuationFailed ? "yes" : "no")
    );
    if (Number.isFinite(stats.omittedRequestRecords) && stats.omittedRequestRecords > 0) {
      lines.push("Additional request records omitted to keep diagnostics bounded: " + number(stats.omittedRequestRecords));
    }

    lines.push("", "INDIVIDUAL MODEL REQUESTS");
    if (!requests.length) {
      lines.push("No per-request records were captured.");
    }
    requests.forEach((request, index) => {
      const stage = stageName(request.stage);
      const kind = request.kind === "continuation" ? "continuation" : "initial request";
      const stageMode = request.stageMode === "full" ? " · full review"
        : request.stageMode === "correction" ? " · targeted correction" : "";
      const timing = request.timing || {};
      const stream = request.stream || {};
      const sampling = request.sampling || {};
      lines.push(
        "",
        "Request " + (index + 1) + " — " + stage + stageMode + " · " + kind + " " + number(request.attempt),
        "Model preset: " + (typeof request.modelPresetId === "string" ? request.modelPresetId : "not reported"),
        "Context size: " + number(request.contextSize),
        "Prompt tokens: estimated " + number(request.promptTokensEstimate) +
          " · runtime reported " + number(request.promptTokensReported),
        "Prompt history messages trimmed: " + number(request.promptMessagesTrimmed),
        "Prompt budget after reserve: " + number(request.promptBudget),
        "Requested response target: " + number(request.requestedResponseTokens),
        "Maximum output tokens for this request: " + number(request.responseAllowance),
        "Completion tokens reported by runtime: " + number(request.completionTokensReported),
        "Total generated tokens from Wllama timings: " + number(request.generatedTokensFromTimings),
        "Visible-output tokens estimated locally: " + number(request.outputTokensEstimated),
        "Reasoning tokens reported by runtime: " + number(request.reasoningTokens),
        "Reasoning budget configured: " + number(sampling.reasoningBudgetTokens),
        "Total tokens reported by runtime: " + number(request.totalTokensReported),
        "Finish reason: " + (finishLabels[request.finishReason] || "unrecognized finish reason"),
        "Stopped: " + (request.stopped ? "yes" : "no")
      );
      if (request.errorCategory) lines.push("Request error category: " + request.errorCategory);
      lines.push(
        "Timing: prompt fit " + duration(timing.promptFitMs) +
          " · stream setup " + duration(timing.streamSetupMs) +
          " · first stream chunk " + duration(timing.timeToFirstStreamChunkMs),
        "Time to first visible text (from request start): " + duration(timing.timeToFirstVisibleTextMs),
        "Time to first reasoning field (from request start): " + duration(timing.timeToFirstReasoningFieldMs),
        "Stream read duration: " + duration(timing.streamDurationMs) +
          " · visible-content span " + duration(timing.visibleContentSpanMs),
        "Wllama prompt processing: " + duration(request.runtimeTimings?.prompt_ms) +
          " · generation: " + duration(request.runtimeTimings?.predicted_ms) +
          " · generation speed: " + (Number.isFinite(request.runtimeTimings?.predicted_per_second)
            ? request.runtimeTimings.predicted_per_second.toFixed(2) + " tokens/sec" : "not reported"),
        "Post-stream token counting: " + duration(timing.tokenCountMs) +
          " · total request time " + duration(timing.totalRequestMs)
      );
      if (stream.chunkCount !== undefined) {
        lines.push(
          "Stream chunks: " + number(stream.chunkCount) +
            " · visible-text chunks: " + number(stream.contentChunkCount) +
            " · visible characters: " + number(stream.contentCharacters),
          "Separate reasoning chunks: " + number(stream.reasoningChunkCount) +
            " · reasoning characters counted (content not stored): " + number(stream.reasoningCharacters),
          "Reasoning stream fields observed: " +
            (Array.isArray(stream.reasoningFields) && stream.reasoningFields.length
              ? stream.reasoningFields.join(", ")
              : "none detected; this does not prove no reasoning occurred")
        );
      } else {
        lines.push("Stream metadata: not captured.");
      }
      const samplingLines = [];
      for (const [key, label] of [
        ["temperature", "temperature"],
        ["topK", "top-k"],
        ["topP", "top-p"],
        ["repeatPenalty", "repeat penalty"]
      ]) {
        if (Number.isFinite(sampling[key])) samplingLines.push(label + " " + sampling[key]);
      }
      if (typeof sampling.reasoningMode === "string") samplingLines.push("reasoning mode " + sampling.reasoningMode);
      if (Number.isFinite(sampling.reasoningBudgetTokens)) samplingLines.push("reasoning budget " + sampling.reasoningBudgetTokens + " tokens");
      if (typeof sampling.templateThinkingEnabled === "boolean") {
        samplingLines.push("template thinking " + (sampling.templateThinkingEnabled ? "enabled" : "disabled"));
      }
      if (typeof sampling.templateReasoningEffort === "string") {
        samplingLines.push("template reasoning effort " + sampling.templateReasoningEffort);
      }
      lines.push("Sampling: " + (samplingLines.length ? samplingLines.join(" · ") : "not reported"));
    });

    lines.push(
      "",
      "Privacy: no prompts, conversation text, generated code, file contents, browser capability details, CPU thread counts, device settings or IDs, or raw error messages are included. Reasoning text is never stored or copied; only field names and character counts may appear."
    );
    logElement.textContent = lines.join("\n");
  };
}

export { createRuntimeDiagnostics };
