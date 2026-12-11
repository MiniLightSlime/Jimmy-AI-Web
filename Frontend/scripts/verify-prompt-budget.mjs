import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildPerformanceConfig } from "../src/runtime-config.js";
import { fitPromptMessages, getPromptSafeResponseLimit } from "../src/prompt-budget.js";
import { systemPrompt } from "../src/prompts.js";

const tokenizeWords = async text => text.trim().split(/\s+/).filter(Boolean);
const profiles = [
  { name: "2 GB LFM2.5-350M uses all context remaining after the template reserve", memory: 2, native: 32768, expectedContext: 2048, expectedHeadroom: 1664 },
  { name: "4 GB MiniCPM5 uses all context remaining after the template reserve", memory: 4, native: 131072, expectedContext: 3072, expectedHeadroom: 2688 },
  { name: "8 GB LFM2.5 Thinking uses all context remaining after the template reserve", memory: 8, native: 32768, expectedContext: 8192, expectedHeadroom: 7808 },
  { name: "8 GB MiniCPM5 uses all context remaining after the template reserve", memory: 8, native: 131072, expectedContext: 8192, expectedHeadroom: 7808 },
  { name: "16 GB Gemma 4 uses all context remaining after the template reserve", memory: 16, native: 262144, expectedContext: 32768, expectedHeadroom: 32384 },
  { name: "32 GB Gemma 4 uses all context remaining after the template reserve", memory: 32, native: 262144, expectedContext: 65536, expectedHeadroom: 65152 },
  { name: "32 GB Gemma 4 extended context uses all context remaining after the template reserve", memory: 32, native: 262144, extendedContext: true, expectedContext: 131072, expectedHeadroom: 130688 }
];

for (const profile of profiles) {
  const runtime = buildPerformanceConfig({
    profile: "balanced",
    cores: 8,
    memory: profile.memory,
    multithreadingAvailable: true,
    modelContextLength: profile.native,
    extendedContext: profile.extendedContext === true
  });
  assert.equal(runtime.config.n_ctx, profile.expectedContext, profile.name + " context");
  const safeResponse = getPromptSafeResponseLimit(runtime.config.n_ctx, runtime.config.n_ctx, {
    reserveTokens: 384,
    minimumResponseTokens: 128
  });
  assert.equal(safeResponse, profile.expectedHeadroom, profile.name + " automatic response headroom");
  const fitted = await fitPromptMessages([systemPrompt, { role: "user", content: "Hello Jimmy." }], {
    tokenize: tokenizeWords,
    contextSize: runtime.config.n_ctx,
    responseTokens: safeResponse,
    reserveTokens: 384,
    minimumResponseTokens: 128
  });
  assert.ok(fitted.promptTokens <= fitted.promptBudget, profile.name + " must fit Jimmy system prompt");
  assert.ok(fitted.responseTokens >= 128, profile.name + " must preserve a minimum reply");
  assert.equal(fitted.responseTokens, runtime.config.n_ctx - fitted.promptTokens - 384, profile.name + " must use all context left after the actual prompt and template reserve");
  assert.equal(fitted.requestedResponseTokens, safeResponse, profile.name + " must not apply a hidden per-model output cap");
  console.log(profile.name + ": context " + runtime.config.n_ctx + ", automatic maximum before prompt " + safeResponse + ", actual reply " + fitted.responseTokens + ", prompt " + fitted.promptTokens + "/" + fitted.promptBudget);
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
  responseTokens: 1664,
  reserveTokens: 384,
  minimumResponseTokens: 128
});
assert.equal(lowMemoryPrompt.promptTokens, 1423);
assert.equal(lowMemoryPrompt.responseTokens, 241);
assert.equal(lowMemoryPrompt.promptBudget, 1423);

const eightGbPrompt = await fitPromptMessages(reportedPrompt, {
  tokenize: tokenizeWords,
  contextSize: 8192,
  responseTokens: 7808,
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
  responseTokens: 1664,
  reserveTokens: 384,
  minimumResponseTokens: 128
});
assert.equal(trimmed.messages.at(-1).content, "latest question");
assert.ok(trimmed.trimmedMessages > 0, "Old conversation history should be trimmed before rejecting the current prompt");

const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
assert.ok(!main.includes("maxTokens") && !main.includes("maxOutputTokens"), "The app must not apply a fixed output-token target");
assert.ok(main.includes("getPromptSafeResponseLimit"), "The app must calculate the automatic context-based reply ceiling");
assert.ok(main.includes("Model settings and reply length are automatic."), "The UI must explain automatic per-prompt output budgeting");
const presets = await readFile(new URL("../src/model-generation-presets.js", import.meta.url), "utf8");
assert.ok(!presets.includes("maxOutputTokens") && !presets.includes("outputTokensSource"), "Model presets must not impose output caps");
assert.equal(getPromptSafeResponseLimit(2048, 2048, { reserveTokens: 384, minimumResponseTokens: 128 }), 1664);
assert.throws(() => getPromptSafeResponseLimit(500, 500, { reserveTokens: 384, minimumResponseTokens: 128 }), /too small/);
assert.ok(main.includes("minimumResponseTokens: MINIMUM_RESPONSE_TOKENS"), "The app must reserve a minimum reply and adapt to actual prompt size");
assert.ok(main.includes("max_tokens: fittedPrompt.responseTokens"), "Generation must use the prompt-adjusted output allowance");
assert.ok(!main.includes("MINIMUM_PROMPT_BUDGET_TOKENS"), "A fixed 1,280-token prompt reservation must not restrict every request");
assert.ok(main.includes('return "amethyst";'), "Amethyst must be the default gemstone theme");
assert.ok(!main.includes("responseLevel"), "Gemstone themes must not set output-token limits");
assert.ok(html.includes('id="crystal-theme"'), "The UI must expose gemstone theme selection");
assert.ok(!html.includes('id="response-level"'), "The old response-tier selector must be removed");

console.log("Prompt-budget verification passed with automatic prompt-aware generation budgets for all runtime contexts.");


const extendedRuntime = buildPerformanceConfig({
  profile: "balanced", cores: 8, memory: 4, multithreadingAvailable: true,
  modelContextLength: 131072, extendedContext: true
});
assert.equal(extendedRuntime.config.n_ctx, 4096, "Opt-in extended context must raise the 4 GB runtime ceiling to 4,096 tokens.");
