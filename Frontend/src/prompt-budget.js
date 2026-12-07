export function getPromptSafeResponseLimit(contextSize, requestedTokens, {
  reserveTokens = 384,
  minimumResponseTokens = 128
} = {}) {
  const available = Math.floor(Number(contextSize) - Number(reserveTokens) - Number(minimumResponseTokens));
  if (!Number.isFinite(available) || available < minimumResponseTokens) {
    throw new Error("The active context is too small to preserve Jimmy's prompt, chat-template overhead, and a minimum reply.");
  }
  const requested = Number(requestedTokens);
  return Math.min(Number.isFinite(requested) && requested > 0 ? requested : minimumResponseTokens, available);
}

function serializePromptMessages(messages) {
  return messages.map(message => message.role + "\n" + message.content).join("\n\n");
}

export async function fitPromptMessages(messages, {
  tokenize,
  contextSize,
  responseTokens,
  reserveTokens = 256,
  minimumResponseTokens = 128
}) {
  if (!Array.isArray(messages) || messages.length < 2) {
    throw new Error("A system prompt and current user message are required.");
  }
  if (typeof tokenize !== "function") {
    throw new Error("The model tokenizer is unavailable; the prompt cannot be checked against its context.");
  }
  const context = Math.floor(Number(contextSize));
  const reserve = Math.max(0, Math.floor(Number(reserveTokens)) || 0);
  const minimumReply = Math.max(1, Math.floor(Number(minimumResponseTokens)) || 128);
  const requested = Number(responseTokens);
  const targetReply = Number.isFinite(requested) && requested > 0
    ? Math.floor(requested)
    : minimumReply;
  if (!Number.isFinite(context) || context <= reserve + minimumReply) {
    throw new Error("The selected model context is too small for the prompt, chat-template overhead, and a minimum reply.");
  }

  const fittedMessages = messages.map(message => ({ role: message.role, content: message.content }));
  let trimmedMessages = 0;
  while (true) {
    const tokenIds = await tokenize(serializePromptMessages(fittedMessages), { addSpecial: true });
    const promptTokens = tokenIds.length;
    const availableReplyTokens = Math.floor(context - promptTokens - reserve);
    if (availableReplyTokens >= minimumReply) {
      const fittedResponseTokens = Math.min(targetReply, availableReplyTokens);
      return {
        messages: fittedMessages,
        promptTokens,
        promptBudget: context - reserve - fittedResponseTokens,
        responseTokens: fittedResponseTokens,
        requestedResponseTokens: targetReply,
        trimmedMessages
      };
    }
    if (fittedMessages.length <= 2) {
      const maximumPromptTokens = context - reserve - minimumReply;
      throw new Error(
        "Your message and Jimmy's instructions need approximately " + promptTokens +
        " prompt tokens, but the active context can fit at most " + maximumPromptTokens +
        " while preserving chat-template overhead and a " + minimumReply +
        "-token reply. Shorten your message to continue."
      );
    }
    let removeCount = 1;
    if (fittedMessages[1]?.role === "user" && fittedMessages[2]?.role === "assistant") removeCount = 2;
    fittedMessages.splice(1, removeCount);
    trimmedMessages += removeCount;
  }
}
