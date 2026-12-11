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

export async function collectChatStream(stream, { signal, onChunk = () => {} } = {}) {
  let reply = "";
  let finishReason = null;
  let completionTokens = null;
  let reasoningTokens = null;
  try {
    for await (const chunk of stream) {
      if (signal?.aborted) return { reply, stopped: true, finishReason, usage: { completionTokens, reasoningTokens } };
      const choice = chunk?.choices?.[0];
      const piece = choice?.delta?.content;
      if (typeof piece === "string" && piece) {
        reply += piece;
        onChunk(piece);
      }
      if (typeof choice?.finish_reason === "string" && choice.finish_reason) finishReason = choice.finish_reason;
      const usage = chunk?.usage;
      const completion = Number(usage?.completion_tokens ?? usage?.output_tokens);
      if (Number.isFinite(completion) && completion >= 0) completionTokens = completion;
      const reasoning = Number(usage?.completion_tokens_details?.reasoning_tokens ?? usage?.reasoning_tokens);
      if (Number.isFinite(reasoning) && reasoning >= 0) reasoningTokens = reasoning;
    }
  } catch (error) {
    if (signal?.aborted || error?.name === "AbortError") {
      return { reply, stopped: true, finishReason, usage: { completionTokens, reasoningTokens } };
    }
    try { error.partialReply = reply; } catch {}
    throw error;
  }
  return { reply, stopped: Boolean(signal?.aborted), finishReason, usage: { completionTokens, reasoningTokens } };
}
