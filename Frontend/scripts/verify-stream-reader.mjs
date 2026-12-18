import assert from "node:assert/strict";
import { collectChatStream } from "../src/stream-reader.js";

async function* toolStream() {
  yield { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_", function: { name: "run_", arguments: "{\\"html\\":" } }] } }] };
  yield { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "html", arguments: "\\"<html></html>\\"}" } }] }, finish_reason: "tool_calls" }] };
}
const result = await collectChatStream(toolStream());
assert.equal(result.finishReason, "tool_calls");
assert.equal(result.toolCalls.length, 1);
assert.equal(result.toolCalls[0].id, "call_");
assert.equal(result.toolCalls[0].function.name, "run_html");
assert.deepEqual(JSON.parse(result.toolCalls[0].function.arguments), { html: "<html></html>" });
console.log("Streamed native tool-call parsing checks passed.");
