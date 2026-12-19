import assert from "node:assert/strict";
import { runCodingToolLoop } from "../src/coding-tool-loop.js";

const task = { role: "user", content: "Build and verify a small page." };
const assistantCall = {
  id: "call_1",
  type: "function",
  function: { name: "inspect_code", arguments: JSON.stringify({ code: "<html><body><button>Go</button></body></html>" }) }
};
const calls = [];
const toolResults = [];
const progressEvents = [];
let generationIndex = 0;
const result = await runCodingToolLoop({
  messages: [{ role: "system", content: "Coding system" }, task],
  maxToolRounds: 3,
  maxToolCalls: 4,
  generate: async options => {
    calls.push(options);
    generationIndex += 1;
    if (generationIndex === 1) return { reply: "", toolCalls: [assistantCall], stats: { requests: [] } };
    return { reply: "The implementation is ready.", toolCalls: [], stats: { requests: [] } };
  },
  executeTool: async (name, args) => {
    toolResults.push({ name, args });
    return { passed: true, findingCount: 0 };
  },
  onProgress: event => progressEvents.push(event)
});
assert.equal(result.reply, "The implementation is ready.");
assert.equal(result.toolCallsExecuted, 1);
assert.equal(result.toolRounds, 1);
assert.equal(toolResults[0].name, "inspect_code");
assert.deepEqual(progressEvents.map(event => event.stage), ["tool-execution", "tool-result"]);
assert.equal(progressEvents[1].status, "completed");
assert.equal(calls[0].tool_choice, "auto");
assert.deepEqual(calls[0].preserveMessageIndices, [1]);
const toolConversation = calls[1].messages;
assert.deepEqual(calls[1].preserveMessageIndices, [1, 2, 3],
  "The current task and the latest complete tool-call/result exchange must survive prompt trimming.");
assert.equal(toolConversation[2].role, "assistant");
assert.equal(toolConversation[2].tool_calls[0].id, "call_1");
assert.equal(toolConversation[3].role, "tool");
assert.equal(toolConversation[3].tool_call_id, "call_1");
assert.equal(JSON.parse(toolConversation[3].content).passed, true);

let finalChoice = null;
const budgetResult = await runCodingToolLoop({
  messages: [{ role: "system", content: "Coding system" }, task],
  maxToolRounds: 1,
  maxToolCalls: 1,
  generate: async options => {
    if (options.tool_choice === "none") {
      finalChoice = options;
      return { reply: "Finished with the available evidence.", stats: { requests: [] } };
    }
    return { reply: "", toolCalls: [assistantCall], stats: { requests: [] } };
  },
  executeTool: async () => ({ passed: true })
});
assert.equal(budgetResult.toolCallsExecuted, 1);
assert.equal(finalChoice.tool_choice, "none");
assert.deepEqual(finalChoice.preserveMessageIndices, [1, 2, 3, finalChoice.messages.length - 1],
  "Budget-exhaustion finalization must retain the latest tool results as well as the task.");

const abortController = new AbortController();
const abortedProgress = [];
await assert.rejects(() => runCodingToolLoop({
  messages: [{ role: "system", content: "Coding system" }, task],
  signal: abortController.signal,
  maxToolRounds: 1,
  maxToolCalls: 1,
  generate: async () => ({ reply: "", toolCalls: [assistantCall], stats: { requests: [] } }),
  executeTool: async () => {
    abortController.abort();
    const error = new Error("Stopped");
    error.name = "AbortError";
    throw error;
  },
  onProgress: event => abortedProgress.push(event)
}), error => error.name === "AbortError");
assert.deepEqual(abortedProgress.map(event => event.status), [undefined, "stopped"]);

console.log("Coding tool loop checks passed.");

const malformedOnly = await runCodingToolLoop({
  messages: [{ role: "system", content: "Coding system" }, task],
  maxToolRounds: 1,
  maxToolCalls: 2,
  generate: async options => options.tool_choice === "none"
    ? { reply: "Recovered without malformed tools.", stats: { requests: [] } }
    : { reply: "", toolCalls: [{ id: "", function: { name: "inspect_code", arguments: "{}" } }], stats: { requests: [] } },
  executeTool: async () => { throw new Error("A malformed call must never execute."); }
});
assert.equal(malformedOnly.toolErrors, 1, "Malformed model tool calls must be counted as tool errors.");
assert.equal(malformedOnly.reply, "Recovered without malformed tools.");

let boundedCalls = 0;
const bounded = await runCodingToolLoop({
  messages: [{ role: "system", content: "Coding system" }, task],
  maxToolRounds: Number.NaN,
  maxToolCalls: Number.NaN,
  generate: async options => {
    boundedCalls += 1;
    return { reply: "No tools required.", toolCalls: [], stats: { requests: [] } };
  },
  executeTool: async () => ({})
});
assert.equal(boundedCalls, 1, "Non-finite workflow limits should safely use defaults.");
assert.equal(bounded.toolCallsExecuted, 0);

