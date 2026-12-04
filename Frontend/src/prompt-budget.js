export function getPromptSafeResponseLimit(contextSize, requestedTokens, { reserveTokens = 384, minimumPromptTokens = 1280, minimumResponseTokens = 256 } = {}) {
  const available = Math.floor(Number(contextSize) - Number(reserveTokens) - Number(minimumPromptTokens));
  if (!Number.isFinite(available) || available < minimumResponseTokens) throw new Error("The active context is too small to preserve Jimmy's prompt and the minimum response size.");
  const requested = Number(requestedTokens);
  return Math.min(Number.isFinite(requested) && requested > 0 ? requested : minimumResponseTokens, available);
}

function serializePromptMessages(messages) {
  return messages.map(message => message.role + "\n" + message.content).join("\n\n");
}
export async function fitPromptMessages(messages, {
  tokenize, contextSize, responseTokens, reserveTokens = 256
}) {
  if (!Array.isArray(messages) || messages.length < 2) {
    throw new Error("A system prompt and current user message are required.");
  }
  if (typeof tokenize !== "function") {
    throw new Error("The model tokenizer is unavailable; the prompt cannot be checked against its context.");
  }
  const promptBudget = Math.floor(contextSize - responseTokens - reserveTokens);
  if (!Number.isFinite(promptBudget) || promptBudget < 1) {
    throw new Error("The selected response size leaves no room for the prompt in the active context.");
  }
  const fittedMessages = messages.map(message => ({ role: message.role, content: message.content }));
  let trimmedMessages = 0;
  while (true) {
    const tokenIds = await tokenize(serializePromptMessages(fittedMessages), { addSpecial: true });
    const promptTokens = tokenIds.length;
    if (promptTokens <= promptBudget) {
      return { messages: fittedMessages, promptTokens, promptBudget, trimmedMessages };
    }
    if (fittedMessages.length <= 2) {
      throw new Error(
        "Your message and Jimmy's instructions need approximately " + promptTokens +
        " prompt tokens, but only " + promptBudget +
        " are available at this response size. Select a lower response tier or shorten your message."
      );
    }
    let removeCount = 1;
    if (fittedMessages[1]?.role === "user" && fittedMessages[2]?.role === "assistant") removeCount = 2;
    fittedMessages.splice(1, removeCount);
    trimmedMessages += removeCount;
  }
}
