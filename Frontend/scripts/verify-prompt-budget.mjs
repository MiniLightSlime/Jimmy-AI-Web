import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildPerformanceConfig } from "../src/runtime-config.js";
import { fitPromptMessages, getPromptSafeResponseLimit } from "../src/prompt-budget.js";
import { systemPrompt } from "../src/prompts.js";

const tokenizeWords = async text => text.trim().split(/\\s+/).filter(Boolean);
const profiles = [
  { name: "2 GB LFM target is constrained by memory", memory: 2, requested: 2048, native: 32768, expectedContext: 2048, expectedResponse: 1536 },
  { name: "2 GB K2 target is constrained by memory", memory: 2, requested: 32768, native: 131072, expectedContext: 2048, expectedResponse: 1536 },
  { name: "4 GB LFM target uses remaining context budget", memory: 4, requested: 2048, native: 32768, expectedContext: 3072, expectedResponse: 2048 },
  { name: "8 GB Qwen target is constrained by runtime context", memory: 8, requested: 8192, native: 32768, expectedContext: 8192, expectedResponse: 7680 },
  { name: "8 GB K2 target is constrained by runtime context", memory: 8, requested: 32768, native: 131072, expectedContext: 8192, expectedResponse: 7680 },
  { name: "8 GB MiniCPM5 application default fits", memory: 8, requested: 4096, native: 131072, expectedContext: 8192, expectedResponse: 4096 },
  { name: "OpenCoder code-generation budget fits its 4K native context", memory: 8, requested: 2048, native: 4096, expectedContext: 4096, expectedResponse: 2048 }
];

for (const profile of profiles) {
  const runtime = buildPerformanceConfig({
    profile: "balanced",
    cores: 8,
    memory: profile.memory,
    multithreadingAvailable: true,
    modelContextLength: profile.native
  });
  assert.equal(runtime.config.n_ctx, profile.expectedContext, profile.name + " context");
  const safeResponse = getPromptSafeResponseLimit(runtime.config.n_ctx, profile.requested, {
    reserveTokens: 384,
    minimumResponseTokens: 128
  });
  assert.equal(safeResponse, profile.expectedResponse, profile.name + " maximum response headroom");
  const fitted = await fitPromptMessages([systemPrompt, { role: "user", content: "Hello Jimmy." }], {
    tokenize: tokenizeWords,
    contextSize: runtime.config.n_ctx,
    responseTokens: safeResponse,
    reserveTokens: 384,
    minimumResponseTokens: 128
  });
  assert.ok(fitted.promptTokens <= fitted.promptBudget, profile.name + " must fit Jimmy system prompt");
  assert.ok(fitted.responseTokens >= 128, profile.name + " must preserve a minimum reply");
  assert.ok(fitted.responseTokens <= safeResponse, profile.name + " must not exceed the model/device cap");
  console.log(profile.name + ": context " + runtime.config.n_ctx + ", maximum reply " + safeResponse + ", actual reply " + fitted.responseTokens + ", prompt " + fitted.promptTokens + "/" + fitted.promptBudget);
}

// Regression for the reported failure: a 1,423-token prompt must not be rejected
// merely because Jimmy initially reserved the entire maximum reply allowance.
const reportedPrompt = [
  { role: "system", content: "system ".repeat(1099) },
  { role: "user", content: "question ".repeat(322) }
];
const lowMemoryPrompt = await fitPromptMessages(reportedPrompt, {
  tokenize: tokenizeWords,
  contextSize: 2048,
  responseTokens: 1536,
  reserveTokens: 384,
  minimumResponseTokens: 128
});
assert.equal(lowMemoryPrompt.promptTokens, 1423);
assert.equal(lowMemoryPrompt.responseTokens, 241);
assert.equal(lowMemoryPrompt.promptBudget, 1423);

const eightGbPrompt = await fitPromptMessages(reportedPrompt, {
  tokenize: tokenizeWords,
  contextSize: 8192,
  responseTokens: 7680,
  reserveTokens: 384,
  minimumResponseTokens: 128
});
assert.equal(eightGbPrompt.promptTokens, 1423);
assert.equal(eightGbPrompt.responseTokens, 6385);

const trimmed = await fitPromptMessages([
  { role: "system", content: "system" },
  { role: "user", content: "old question ".repeat(700) },
  { role: "assistant", content: "old answer ".repeat(700) },
  { role: "user", content: "latest question" }
], {
  tokenize: tokenizeWords,
  contextSize: 2048,
  responseTokens: 1536,
  reserveTokens: 384,
  minimumResponseTokens: 128
});
assert.equal(trimmed.messages.at(-1).content, "latest question");
assert.ok(trimmed.trimmedMessages > 0, "Old conversation history should be trimmed before rejecting the current prompt");

const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
assert.ok(main.includes("maxTokens: 1024"), "Unknown models must use a bounded fallback output budget");
assert.ok(main.includes("getPromptSafeResponseLimit"), "The app must apply prompt-safe response caps");
assert.ok(main.includes("minimumResponseTokens: MINIMUM_RESPONSE_TOKENS"), "The app must reserve a minimum reply and adapt to actual prompt size");
assert.ok(main.includes("max_tokens: fittedPrompt.responseTokens"), "Generation must use the prompt-adjusted output allowance");
assert.ok(!main.includes("MINIMUM_PROMPT_BUDGET_TOKENS"), "A fixed 1,280-token prompt reservation must not restrict every request");
assert.ok(main.includes('return "amethyst";'), "Amethyst must be the default gemstone theme");
assert.ok(!main.includes("responseLevel"), "Gemstone themes must not set output-token limits");
assert.ok(html.includes('id="crystal-theme"'), "The UI must expose gemstone theme selection");
assert.ok(!html.includes('id="response-level"'), "The old response-tier selector must be removed");

console.log("Prompt-budget verification passed with prompt-aware model-specific output budgets.");
