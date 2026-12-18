export function getPromptSafeResponseLimit(contextSize, requestedTokens, {
  reserveTokens = 384,
  minimumResponseTokens = 128
} = {}) {
  const available = Math.floor(Number(contextSize) - Number(reserveTokens));
  if (!Number.isFinite(available) || available < minimumResponseTokens) {
    throw new Error("The active context is too small to preserve chat-template overhead and a minimum reply.");
  }
  const requested = Number(requestedTokens);
  return Math.min(Number.isFinite(requested) && requested > 0 ? requested : minimumResponseTokens, available);
}

function serializePromptMessages(messages) {
  return messages.map(message => {
    const fields = ["role: " + message.role];
    if (message.name) fields.push("name: " + message.name);
    if (message.tool_call_id) fields.push("tool_call_id: " + message.tool_call_id);
    if (message.content !== undefined && message.content !== null) {
      fields.push("content: " + (typeof message.content === "string" ? message.content : JSON.stringify(message.content)));
    }
    if (Array.isArray(message.tool_calls)) fields.push("tool_calls: " + JSON.stringify(message.tool_calls));
    return fields.join("\n");
  }).join("\n\n");
}

function getRemovalRange(messages, pinnedIndices) {
  let start = 1;
  while (start < messages.length - 1 && pinnedIndices.has(start)) start += 1;
  if (start >= messages.length - 1) return null;

  const first = messages[start];
  let end = start;
  if (first.role === "user" && messages[start + 1]?.role === "assistant") {
    end = start + 1;
  }
  if (messages[end]?.role === "assistant" && Array.isArray(messages[end].tool_calls)) {
    while (messages[end + 1]?.role === "tool") end += 1;
  } else if (first.role === "tool") {
    while (messages[end + 1]?.role === "tool") end += 1;
  }
  return { start, count: end - start + 1 };
}

export async function fitPromptMessages(messages, {
  tokenize,
  contextSize,
  responseTokens,
  reserveTokens = 256,
  minimumResponseTokens = 128,
  preserveMessageIndices = []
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

  const fittedMessages = messages.map(message => ({
    ...message,
    ...(Array.isArray(message.tool_calls) ? {
      tool_calls: message.tool_calls.map(call => ({
        ...call,
        function: call.function ? { ...call.function } : call.function
      }))
    } : {})
  }));
  const pinnedIndices = new Set(preserveMessageIndices.filter(index =>
    Number.isInteger(index) && index > 0 && index < fittedMessages.length
  ));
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
    const range = getRemovalRange(fittedMessages, pinnedIndices);
    if (!range) {
      const maximumPromptTokens = context - reserve - minimumReply;
      throw new Error(
        "Your message, tool history, and Jimmy's instructions need approximately " + promptTokens +
        " prompt tokens, but the active context can fit at most " + maximumPromptTokens +
        " while preserving chat-template overhead and a " + minimumReply +
        "-token reply. Shorten the task or reduce the amount of tool output."
      );
    }
    fittedMessages.splice(range.start, range.count);
    const nextPinned = new Set();
    for (const index of pinnedIndices) {
      if (index < range.start) nextPinned.add(index);
      else if (index >= range.start + range.count) nextPinned.add(index - range.count);
    }
    pinnedIndices.clear();
    for (const index of nextPinned) pinnedIndices.add(index);
    trimmedMessages += range.count;
  }
}
