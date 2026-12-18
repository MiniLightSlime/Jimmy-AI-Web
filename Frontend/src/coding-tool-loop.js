import { CODING_TOOL_DEFINITIONS } from "./coding-tools.js";

const MAX_TOOL_ROUNDS = 5;

function parseArguments(raw) {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("The model returned empty tool arguments.");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Tool arguments must be a JSON object.");
  }
  return parsed;
}

function makeToolResultMessage(call, result) {
  return {
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify(result)
  };
}

export async function runCodingToolLoop({
  messages,
  signal,
  maxToolRounds = 3,
  maxToolCalls = 6,
  generate,
  executeTool,
  mergeStats = () => {},
  onProgress = () => {}
}) {
  if (typeof generate !== "function" || typeof executeTool !== "function") {
    throw new TypeError("The Coding tool loop requires generation and execution functions.");
  }

  const conversation = Array.isArray(messages) ? messages.slice() : [];
  const roundLimit = Math.max(0, Math.min(MAX_TOOL_ROUNDS, Math.floor(maxToolRounds)));
  const callLimit = Math.max(0, Math.min(12, Math.floor(maxToolCalls)));
  let rounds = 0;
  let callsExecuted = 0;
  let toolErrors = 0;
  let combinedStats = null;
  let finalGeneration = null;
  const initialTaskIndex = conversation.findLastIndex(message => message?.role === "user");

  const runGeneration = async toolChoice => {
    if (signal?.aborted) throw new DOMException("The coding task was stopped.", "AbortError");
    const result = await generate({
      messages: conversation,
      tools: CODING_TOOL_DEFINITIONS,
      tool_choice: toolChoice,
      preserveMessageIndices: [
        ...(initialTaskIndex > 0 ? [initialTaskIndex] : []),
        ...(toolChoice === "none" && conversation.at(-1)?.role === "user" ? [conversation.length - 1] : [])
      ]
    });
    if (result?.stats) {
      if (!combinedStats) combinedStats = result.stats;
      else mergeStats(combinedStats, result.stats);
    }
    return result;
  };

  while (rounds < roundLimit && callsExecuted < callLimit) {
    finalGeneration = await runGeneration("auto");
    if (signal?.aborted) throw new DOMException("The coding task was stopped.", "AbortError");

    const calls = Array.isArray(finalGeneration?.toolCalls) ? finalGeneration.toolCalls : [];
    if (!calls.length || finalGeneration?.stats?.truncated) {
      return {
        ...finalGeneration,
        stats: combinedStats || finalGeneration?.stats,
        toolRounds: rounds,
        toolCallsExecuted: callsExecuted,
        toolErrors
      };
    }

    const validCalls = calls.filter(call => typeof call?.id === "string" && call.id &&
      typeof call?.function?.name === "string" && call.function.name)
      .slice(0, callLimit - callsExecuted);
    if (!validCalls.length) {
      conversation.push({
        role: "assistant",
        content: finalGeneration.reply || "I could not form a valid tool request."
      });
      conversation.push({
        role: "user",
        content: "The previous tool request was malformed because it did not include valid tool call IDs and names. Continue without using tools."
      });
      rounds += 1;
      continue;
    }

    conversation.push({
      role: "assistant",
      content: finalGeneration.reply || null,
      tool_calls: validCalls.map(call => ({
        id: call.id,
        type: "function",
        function: {
          name: call.function.name,
          arguments: call.function.arguments || "{}"
        }
      }))
    });

    for (const call of validCalls) {
      if (callsExecuted >= callLimit) break;
      if (signal?.aborted) throw new DOMException("The coding task was stopped.", "AbortError");
      const toolName = call.function.name;
      onProgress({ stage: "tool-execution", tool: toolName, round: rounds + 1, call: callsExecuted + 1 });
      let result;
      try {
        const args = parseArguments(call.function.arguments);
        result = await executeTool(toolName, args, signal);
      } catch (error) {
        if (signal?.aborted || error?.name === "AbortError") {
          onProgress({
            stage: "tool-result",
            tool: toolName,
            round: rounds + 1,
            call: callsExecuted + 1,
            status: "stopped",
            result: { errorCategory: "aborted" }
          });
          throw error;
        }
        toolErrors += 1;
        result = {
          ok: false,
          error: String(error?.message || error).slice(0, 600)
        };
      }
      callsExecuted += 1;
      conversation.push(makeToolResultMessage(call, { ok: result?.ok !== false, ...result }));
      onProgress({
        stage: "tool-result",
        tool: toolName,
        round: rounds + 1,
        call: callsExecuted,
        status: result?.status || (result?.ok === false ? "failed" : "completed"),
        result: result?.status
          ? { status: result.status, errorCount: Array.isArray(result.errors) ? result.errors.length : 0 }
          : { passed: typeof result?.passed === "boolean" ? result.passed : null, findingCount: result?.findingCount ?? null }
      });
    }
    rounds += 1;
  }

  if (signal?.aborted) throw new DOMException("The coding task was stopped.", "AbortError");
  conversation.push({
    role: "user",
    content: "The available Coding tool-call budget has been reached. Use the tool results already provided to finish the implementation or explain any remaining verification limits. Do not request more tools."
  });
  finalGeneration = await runGeneration("none");
  return {
    ...finalGeneration,
    stats: combinedStats || finalGeneration?.stats,
    toolRounds: rounds,
    toolCallsExecuted: callsExecuted,
    toolErrors
  };
}
