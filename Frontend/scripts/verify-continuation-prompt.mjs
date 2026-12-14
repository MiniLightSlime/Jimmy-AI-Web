import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildContinuationPrompt } from "../src/continuation-prompt.js";

const tokenize = async text => new Array(Math.ceil(text.length / 4));
const systemMessage = { role: "system", content: "S".repeat(180) };
const request = "Build a complete single-file browser game with an upgrade and persistent progress.";
const previousReply = "START-OF-OLD-RESPONSE\n" + "const value = 1;\n".repeat(5000) + "END-OF-OLD-RESPONSE";

const fitted = await buildContinuationPrompt({
  systemMessage,
  originalRequest: request,
  previousReply,
  tokenize,
  contextSize: 4096,
  reserveTokens: 384,
  minimumResponseTokens: 512
});

assert.ok(fitted.promptTokens <= fitted.promptBudget, "Continuation context must leave the reserved reply budget available.");
assert.ok(fitted.previousReplyTruncated, "Long responses must be reduced to a usable ending excerpt.");
assert.ok(fitted.previousReplyCharacters < previousReply.length);
assert.ok(fitted.prompt.includes("END-OF-OLD-RESPONSE"), "The ending of the previous response must be preserved.");
assert.ok(!fitted.prompt.includes("START-OF-OLD-RESPONSE"), "Old response content must not crowd out the continuation budget.");
assert.ok(fitted.prompt.includes(request), "A short original request should remain intact.");
assert.ok(fitted.prompt.includes("Continue now with only the remaining response."));

const longRequest = "REQUEST-START\n" + "R".repeat(40_000) + "\nREQUEST-END";
const compacted = await buildContinuationPrompt({
  systemMessage,
  originalRequest: longRequest,
  previousReply: "Previous response ending.",
  tokenize,
  contextSize: 2048,
  reserveTokens: 128,
  minimumResponseTokens: 256
});

assert.ok(compacted.promptTokens <= compacted.promptBudget);
assert.ok(compacted.originalRequestTruncated, "Very long original requests must be compacted rather than making continuation impossible.");
assert.ok(compacted.prompt.includes("REQUEST-START"));
assert.ok(compacted.prompt.includes("REQUEST-END"));
assert.ok(compacted.prompt.includes("Earlier request context omitted"));

await assert.rejects(
  buildContinuationPrompt({ systemMessage, originalRequest: request, previousReply, contextSize: 4096 }),
  /tokenizer is required/
);
await assert.rejects(
  buildContinuationPrompt({
    systemMessage,
    originalRequest: request,
    previousReply,
    tokenize,
    contextSize: 512,
    reserveTokens: 384,
    minimumResponseTokens: 512
  }),
  /too small/
);

const mainSource = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
assert.match(mainSource, /buildContinuationPrompt/, "Coding generation must use the token-budgeted continuation builder.");
assert.match(mainSource, /previousReply:\s*reply/, "Continuation context must be built from the generated response.");
assert.match(mainSource, /minimumResponseTokens:\s*Math\.max\(MINIMUM_RESPONSE_TOKENS,\s*512\)/,
  "Continuation prompts must leave a meaningful response budget for the next generation.");
assert.match(mainSource, /reply\.trimEnd\(\)\.length === previousMeaningfulLength/,
  "Whitespace-only continuation chunks must count as no meaningful progress.");

console.log("Continuation prompt budgeting tests passed.");
