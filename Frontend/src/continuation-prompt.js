const MAX_INITIAL_TAIL_CHARS = 16_000;
const MIN_TAIL_CHARS = 256;
const MIN_REQUEST_CHARS = 512;
const CONTINUATION_INSTRUCTIONS =
  "The previous response reached the output token limit. Continue exactly where it stopped. " +
  "Do not repeat earlier text, restart, or change the requested task. Preserve code fences and formatting. " +
  "The previous-response section is an ending excerpt, not the complete response. Continue with only the remaining content.";

function truncateMiddle(value, limit) {
  if (value.length <= limit) return value;
  const marker = "\n[Earlier request context omitted to fit the model context.]\n";
  if (limit <= marker.length + 2) return value.slice(-limit);
  const contentLimit = limit - marker.length;
  const headLength = Math.ceil(contentLimit * 0.65);
  const tailLength = contentLimit - headLength;
  return value.slice(0, headLength) + marker + (tailLength ? value.slice(-tailLength) : "");
}

export async function buildContinuationPrompt({
  systemMessage,
  originalRequest = "",
  previousReply = "",
  tokenize,
  contextSize,
  reserveTokens = 384,
  minimumResponseTokens = 512
} = {}) {
  if (typeof tokenize !== "function") {
    throw new TypeError("A model tokenizer is required to fit continuation context.");
  }

  const context = Math.floor(Number(contextSize));
  const reserveValue = Number(reserveTokens);
  const minimumValue = Number(minimumResponseTokens);
  const reserve = Number.isFinite(reserveValue) ? Math.max(0, Math.floor(reserveValue)) : 384;
  const minimumReply = Number.isFinite(minimumValue) ? Math.max(1, Math.floor(minimumValue)) : 512;
  const promptBudget = context - reserve - minimumReply;

  if (!Number.isFinite(context) || context <= 0 || promptBudget < 1) {
    throw new Error("The model context is too small to safely continue this response.");
  }

  const systemRole = typeof systemMessage?.role === "string" ? systemMessage.role : "system";
  const systemContent = typeof systemMessage?.content === "string"
    ? systemMessage.content
    : String(systemMessage ?? "");
  const request = String(originalRequest ?? "");
  const response = String(previousReply ?? "");
  let requestLimit = request.length;
  let tailLimit = Math.min(response.length, MAX_INITIAL_TAIL_CHARS);

  const buildPrompt = (requestContext, replyContext) =>
    "Original request:\n" + requestContext +
    "\n\nThe previous response reached the output token limit. Continue exactly where it stopped. " +
    "Do not repeat earlier text, restart, or change the requested task. Preserve code fences and formatting. " +
    "The previous-response section is an ending excerpt, not the complete response.\n\n" +
    "Previous response ending:\n" + replyContext +
    "\n\nContinue now with only the remaining response.";

  async function countPromptTokens(prompt) {
    const serialized = systemRole + "\n" + systemContent + "\n\nuser\n" + prompt;
    const tokenIds = await tokenize(serialized, { addSpecial: true });
    const count = Number(tokenIds?.length);
    if (!Number.isFinite(count)) {
      throw new Error("The model tokenizer did not return a usable token count for continuation context.");
    }
    return count;
  }

  for (let attempt = 0; attempt < 64; attempt += 1) {
    const requestContext = truncateMiddle(request, requestLimit);
    const replyContext = tailLimit > 0 ? response.slice(-tailLimit) : "";
    const prompt = buildPrompt(requestContext, replyContext);
    const promptTokens = await countPromptTokens(prompt);

    if (promptTokens <= promptBudget) {
      return {
        prompt,
        promptTokens,
        promptBudget,
        minimumResponseTokens: minimumReply,
        previousReplyCharacters: replyContext.length,
        previousReplyTruncated: replyContext.length < response.length,
        originalRequestTruncated: requestContext.length < request.length
      };
    }

    if (tailLimit > MIN_TAIL_CHARS) {
      tailLimit = Math.max(MIN_TAIL_CHARS, Math.floor(tailLimit * 0.7));
      continue;
    }

    if (requestLimit > MIN_REQUEST_CHARS) {
      requestLimit = Math.max(MIN_REQUEST_CHARS, Math.floor(requestLimit * 0.75));
      continue;
    }

    if (tailLimit > 0) {
      tailLimit = 0;
      continue;
    }

    if (requestLimit > 0) {
      requestLimit = 0;
      continue;
    }

    break;
  }

  throw new Error("The continuation context could not fit within the model's available token budget.");
}
