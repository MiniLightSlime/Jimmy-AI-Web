const MAX_DIAGNOSTIC_REQUESTS = 40;

export function isLengthFinishReason(reason) {
  return ["length", "max_tokens", "max_output_tokens", "inferred_length"].includes(String(reason || "").toLowerCase());
}

export function createTokenStats(contextSize) {
  return {
    contextSize,
    promptTokens: 0,
    promptTokensReported: 0,
    promptTokensReportedKnown: false,
    outputAllowance: 0,
    generatedTokens: 0,
    generatedTokensKnown: true,
    completionTokensReported: 0,
    completionTokensReportedKnown: false,
    outputTokensEstimated: 0,
    outputTokensEstimatedKnown: false,
    totalTokensReported: 0,
    totalTokensReportedKnown: false,
    reasoningTokens: 0,
    reasoningTokensReported: false,
    finishReason: "not_reported",
    attempts: 0,
    continuations: 0,
    truncated: false,
    continuationFailed: false,
    requests: [],
    omittedRequestRecords: 0
  };
}

export function getDiagnosticErrorCategory(error) {
  if (error?.name === "AbortError") return "aborted";
  if (error?.name === "RangeError") return "range_error";
  const message = String(error?.message || error || "");
  if (/out of memory|allocation failed|cannot allocate|memory access out of bounds/i.test(message)) return "memory";
  if (/timeout|timed out/i.test(message)) return "timeout";
  return "request_error";
}

export function getSafeFinishReason(reason) {
  const value = String(reason || "").toLowerCase();
  return ["stop", "length", "max_tokens", "max_output_tokens", "inferred_length", "not_reported"].includes(value)
    ? value
    : value ? "other" : "not_reported";
}

export function createDiagnosticSamplingSnapshot(settings, templateKwargs) {
  const snapshot = {};
  for (const key of ["temperature", "topK", "topP", "repeatPenalty"]) {
    if (Number.isFinite(settings?.[key])) snapshot[key] = settings[key];
  }
  if (typeof settings?.reasoningMode === "string" && /^[a-z0-9_-]{1,24}$/i.test(settings.reasoningMode)) {
    snapshot.reasoningMode = settings.reasoningMode;
  }
  if (typeof templateKwargs?.enable_thinking === "boolean") {
    snapshot.templateThinkingEnabled = templateKwargs.enable_thinking;
  }
  if (typeof templateKwargs?.reasoning_effort === "string" &&
      /^[a-z0-9_-]{1,24}$/i.test(templateKwargs.reasoning_effort)) {
    snapshot.templateReasoningEffort = templateKwargs.reasoning_effort;
  }
  return snapshot;
}

export function appendRequestDiagnostics(stats, requestDiagnostics, diagnosticsEnabled = false) {
  if (!diagnosticsEnabled || !requestDiagnostics) return;
  if (!Array.isArray(stats.requests)) stats.requests = [];
  if (stats.requests.length < MAX_DIAGNOSTIC_REQUESTS) {
    stats.requests.push(requestDiagnostics);
  } else {
    stats.omittedRequestRecords = (stats.omittedRequestRecords || 0) + 1;
  }
}

export function addRequestTokenStats(stats, request, requestMeta = {}, diagnosticsEnabled = false) {
  stats.promptTokens += request.fittedPrompt.promptTokens;
  stats.outputAllowance += request.fittedPrompt.responseTokens;
  if (Number.isFinite(request.generatedTokens)) stats.generatedTokens += request.generatedTokens;
  else stats.generatedTokensKnown = false;

  const usage = request.streamResult.usage || {};
  if (Number.isFinite(usage.promptTokens)) {
    stats.promptTokensReported += usage.promptTokens;
    stats.promptTokensReportedKnown = true;
  }
  if (Number.isFinite(usage.completionTokens)) {
    stats.completionTokensReported += usage.completionTokens;
    stats.completionTokensReportedKnown = true;
  }
  if (Number.isFinite(usage.totalTokens)) {
    stats.totalTokensReported += usage.totalTokens;
    stats.totalTokensReportedKnown = true;
  }
  if (Number.isFinite(request.outputTokensEstimated)) {
    stats.outputTokensEstimated += request.outputTokensEstimated;
    stats.outputTokensEstimatedKnown = true;
  }
  if (Number.isFinite(usage.reasoningTokens)) {
    stats.reasoningTokens += usage.reasoningTokens;
    stats.reasoningTokensReported = true;
  }

  const rawReason = request.streamResult.finishReason;
  const safeReason = getSafeFinishReason(rawReason);
  const hasReportedFinishReason = rawReason !== null && rawReason !== undefined && String(rawReason).trim() !== "";
  const allowanceReached = Number.isFinite(request.generatedTokens) &&
    request.generatedTokens >= Math.max(1, request.fittedPrompt.responseTokens - 2);
  stats.finishReason = isLengthFinishReason(safeReason)
    ? safeReason
    : hasReportedFinishReason
      ? safeReason
      : allowanceReached ? "inferred_length" : "not_reported";

  stats.attempts += 1;
  if (request.diagnostics) {
    appendRequestDiagnostics(stats, {
      ...request.diagnostics,
      stage: requestMeta.stage || request.diagnostics.stage || "generation",
      stageMode: requestMeta.stageMode || request.diagnostics.stageMode || null,
      attempt: requestMeta.attemptIndex + 1,
      kind: requestMeta.attemptIndex > 0 ? "continuation" : "initial"
    }, diagnosticsEnabled);
  }
}

export function mergeTokenStats(target, source) {
  target.contextSize = Math.max(target.contextSize || 0, source.contextSize || 0);
  target.promptTokens += source.promptTokens || 0;
  target.promptTokensReported += source.promptTokensReported || 0;
  target.promptTokensReportedKnown = target.promptTokensReportedKnown || source.promptTokensReportedKnown === true;
  target.outputAllowance += source.outputAllowance || 0;
  target.generatedTokens += source.generatedTokens || 0;
  target.generatedTokensKnown = target.generatedTokensKnown && source.generatedTokensKnown !== false;
  target.completionTokensReported += source.completionTokensReported || 0;
  target.completionTokensReportedKnown = target.completionTokensReportedKnown || source.completionTokensReportedKnown === true;
  target.outputTokensEstimated += source.outputTokensEstimated || 0;
  target.outputTokensEstimatedKnown = target.outputTokensEstimatedKnown || source.outputTokensEstimatedKnown === true;
  target.totalTokensReported += source.totalTokensReported || 0;
  target.totalTokensReportedKnown = target.totalTokensReportedKnown || source.totalTokensReportedKnown === true;
  if (source.reasoningTokensReported) {
    target.reasoningTokens += source.reasoningTokens;
    target.reasoningTokensReported = true;
  }
  target.attempts += source.attempts || 0;
  target.continuations += source.continuations || 0;
  target.finishReason = source.finishReason || target.finishReason;
  target.truncated = target.truncated || source.truncated;
  target.continuationFailed = target.continuationFailed || source.continuationFailed;
  if (!Array.isArray(target.requests)) target.requests = [];
  const sourceRequests = Array.isArray(source.requests) ? source.requests : [];
  for (const request of sourceRequests) appendRequestDiagnostics(target, request, true);
  target.omittedRequestRecords = (target.omittedRequestRecords || 0) +
    (source.omittedRequestRecords || 0);
}
