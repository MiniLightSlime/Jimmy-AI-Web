export function preservePartialReply(error, previousReply = "") {
  const currentReply = typeof error?.partialReply === "string" ? error.partialReply : "";
  const combinedReply = (typeof previousReply === "string" ? previousReply : "") + currentReply;
  if (!combinedReply) return error;

  if (error && (typeof error === "object" || typeof error === "function")) {
    try {
      error.partialReply = combinedReply;
      return error;
    } catch {
      // Fall through and wrap errors that cannot accept additional properties.
    }
  }

  const wrapped = new Error(typeof error === "string" ? error : "Generation failed");
  wrapped.cause = error;
  wrapped.partialReply = combinedReply;
  return wrapped;
}

function readUsageNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

const REASONING_DELTA_FIELDS = ["reasoning_content", "reasoning", "analysis", "thinking"];

export async function collectChatStream(stream, {
  signal,
  onChunk = () => {},
  onReasoning = () => {},
  collectMetrics = false,
  now = () => performance.now()
} = {}) {
  let reply = "";
  let finishReason = null;
  let runtimeTimings = null;
  const toolCalls = new Map();
  const usage = {
    promptTokens: null,
    completionTokens: null,
    totalTokens: null,
    reasoningTokens: null
  };
  const startedAt = collectMetrics ? now() : null;
  let firstChunkAt = null;
  let firstContentAt = null;
  let lastContentAt = null;
  let firstReasoningAt = null;
  let chunkCount = 0;
  let contentChunkCount = 0;
  let reasoningChunkCount = 0;
  let contentCharacters = 0;
  let reasoningCharacters = 0;
  const reasoningFields = new Set();

  const buildMetrics = () => {
    if (!collectMetrics) return null;
    const finishedAt = now();
    return {
      chunkCount,
      contentChunkCount,
      reasoningChunkCount,
      contentCharacters,
      reasoningCharacters,
      reasoningFields: [...reasoningFields],
      timeToFirstChunkMs: firstChunkAt === null ? null : Math.max(0, firstChunkAt - startedAt),
      timeToFirstContentMs: firstContentAt === null ? null : Math.max(0, firstContentAt - startedAt),
      timeToFirstReasoningMs: firstReasoningAt === null ? null : Math.max(0, firstReasoningAt - startedAt),
      visibleContentSpanMs: firstContentAt === null || lastContentAt === null
        ? null
        : Math.max(0, lastContentAt - firstContentAt),
      streamDurationMs: Math.max(0, finishedAt - startedAt)
    };
  };

  try {
    for await (const chunk of stream) {
      if (collectMetrics) {
        chunkCount += 1;
        if (firstChunkAt === null) firstChunkAt = now();
      }
      if (signal?.aborted) {
        return { reply, stopped: true, finishReason, usage, timings: runtimeTimings, toolCalls: [...toolCalls.values()], metrics: buildMetrics() };
      }

      if (chunk?.timings && typeof chunk.timings === "object") runtimeTimings = { ...chunk.timings };
      const choice = chunk?.choices?.[0];
      const delta = choice?.delta;
      const piece = delta?.content;
      if (typeof piece === "string" && piece) {
        reply += piece;
        if (collectMetrics) {
          contentChunkCount += 1;
          contentCharacters += piece.length;
          if (firstContentAt === null) firstContentAt = now();
          lastContentAt = now();
        }
        onChunk(piece);
      }

      if (Array.isArray(delta?.tool_calls)) {
        for (const call of delta.tool_calls) {
          const index = Number.isInteger(call?.index) ? call.index : toolCalls.size;
          if (!toolCalls.has(index)) {
            toolCalls.set(index, { id: "", type: "function", function: { name: "", arguments: "" } });
          }
          const entry = toolCalls.get(index);
          if (typeof call?.id === "string" && call.id) entry.id = call.id;
          if (typeof call?.function?.name === "string") entry.function.name += call.function.name;
          if (typeof call?.function?.arguments === "string") entry.function.arguments += call.function.arguments;
        }
      }

      if (delta && typeof delta === "object") {
        for (const field of REASONING_DELTA_FIELDS) {
          const reasoningPiece = delta[field];
          if (typeof reasoningPiece !== "string" || !reasoningPiece) continue;
          try { onReasoning(reasoningPiece, field); } catch {}
          if (collectMetrics) {
            reasoningFields.add(field);
            reasoningChunkCount += 1;
            reasoningCharacters += reasoningPiece.length;
            if (firstReasoningAt === null) firstReasoningAt = now();
          }
        }
        if (delta.reasoning_details && typeof delta.reasoning_details === "object") {
          if (collectMetrics) reasoningFields.add("reasoning_details");
        }
      }

      if (typeof choice?.finish_reason === "string" && choice.finish_reason) {
        finishReason = choice.finish_reason;
      }

      const chunkUsage = chunk?.usage;
      if (chunkUsage && typeof chunkUsage === "object") {
        usage.promptTokens = readUsageNumber(chunkUsage.prompt_tokens ?? chunkUsage.input_tokens) ?? usage.promptTokens;
        usage.completionTokens = readUsageNumber(chunkUsage.completion_tokens ?? chunkUsage.output_tokens) ?? usage.completionTokens;
        usage.totalTokens = readUsageNumber(chunkUsage.total_tokens) ?? usage.totalTokens;
        usage.reasoningTokens = readUsageNumber(
          chunkUsage.completion_tokens_details?.reasoning_tokens ?? chunkUsage.reasoning_tokens
        ) ?? usage.reasoningTokens;
      }
    }
  } catch (error) {
    if (signal?.aborted || error?.name === "AbortError") {
      return { reply, stopped: true, finishReason, usage, timings: runtimeTimings, metrics: buildMetrics() };
    }
    try {
      error.partialReply = reply;
      error.streamUsage = { ...usage };
      error.streamTimings = runtimeTimings;
      if (collectMetrics) error.streamMetrics = buildMetrics();
    } catch {
      // Preserve the original stream error if it cannot accept diagnostic metadata.
    }
    throw error;
  }

  return {
    reply,
    stopped: Boolean(signal?.aborted),
    finishReason,
    usage,
    timings: runtimeTimings,
    toolCalls: [...toolCalls.values()],
    metrics: buildMetrics()
  };
}
