import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DEFAULT_CONTEXT_SIZE, MAX_CONTEXT_SIZE, buildPerformanceConfig } from "../src/runtime-config.js";
import { fitPromptMessages, getPromptSafeResponseLimit } from "../src/prompt-budget.js";
import { systemPrompt } from "../src/prompts.js";

const tokenizeWords = async text => text.trim().split(/\s+/).filter(Boolean);
assert.equal(DEFAULT_CONTEXT_SIZE, 4096);
assert.equal(MAX_CONTEXT_SIZE, 4096);
const profiles = [
  { name: "2 GB LFM2.5-350M", memory: 2, native: 32768, expectedContext: DEFAULT_CONTEXT_SIZE },
  { name: "4 GB LFM2.5 Thinking", memory: 4, native: 32768, expectedContext: DEFAULT_CONTEXT_SIZE },
  { name: "8 GB MiniCPM5", memory: 8, native: 131072, expectedContext: DEFAULT_CONTEXT_SIZE },
  { name: "16 GB Gemma 4", memory: 16, native: 262144, expectedContext: DEFAULT_CONTEXT_SIZE },
  { name: "32 GB Gemma 4", memory: 32, native: 262144, expectedContext: DEFAULT_CONTEXT_SIZE },
  { name: "Unknown memory", memory: null, native: 32768, expectedContext: DEFAULT_CONTEXT_SIZE }
].map(profile => ({ ...profile, expectedHeadroom: profile.expectedContext - 384 }));

for (const profile of profiles) {
  for (const mode of ["conservative", "balanced", "performance"]) {
    const modeRuntime = buildPerformanceConfig({
      profile: mode,
      cores: 8,
      memory: profile.memory,
      multithreadingAvailable: true,
      modelContextLength: profile.native
    });
    assert.equal(modeRuntime.config.n_ctx, profile.expectedContext, profile.name + " context in " + mode + " mode");
  }
  const runtime = buildPerformanceConfig({
    profile: "balanced",
    cores: 8,
    memory: profile.memory,
    multithreadingAvailable: true,
    modelContextLength: profile.native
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

const nativeLimited = buildPerformanceConfig({
  profile: "balanced",
  cores: 8,
  memory: 8,
  multithreadingAvailable: true,
  modelContextLength: 2048
});
assert.equal(nativeLimited.config.n_ctx, 2048, "Runtime context must never exceed the model's native context.");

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

const fixedContextPrompt = await fitPromptMessages(reportedPrompt, {
  tokenize: tokenizeWords,
  contextSize: MAX_CONTEXT_SIZE,
  responseTokens: MAX_CONTEXT_SIZE - 384,
  reserveTokens: 384,
  minimumResponseTokens: 128
});
assert.equal(fixedContextPrompt.promptTokens, 1423);
assert.equal(fixedContextPrompt.responseTokens, MAX_CONTEXT_SIZE - 384 - 1423);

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


const toolConversation = [
  { role: "system", content: "system" },
  { role: "user", content: "Keep this original coding task." },
  {
    role: "assistant",
    content: null,
    tool_calls: [{ id: "call_1", type: "function", function: { name: "run_html", arguments: JSON.stringify({ html: "<html>" }) } }]
  },
  { role: "tool", tool_call_id: "call_1", content: JSON.stringify({ status: "passed" }) }
];
const preservedTools = await fitPromptMessages(toolConversation, {
  tokenize: tokenizeWords,
  contextSize: 2048,
  responseTokens: 512,
  reserveTokens: 384,
  minimumResponseTokens: 128,
  preserveMessageIndices: [1]
});
assert.equal(preservedTools.messages[2].tool_calls[0].id, "call_1");
assert.equal(preservedTools.messages[3].tool_call_id, "call_1");
const oversizedToolHistory = [
  ...toolConversation.slice(0, 2),
  {
    role: "assistant",
    content: null,
    tool_calls: [{ id: "large_call", type: "function", function: { name: "run_html", arguments: "code ".repeat(5000) } }]
  },
  { role: "tool", tool_call_id: "large_call", content: "result ".repeat(5000) }
];
const trimmedToolHistory = await fitPromptMessages(oversizedToolHistory, {
  tokenize: tokenizeWords,
  contextSize: 2048,
  responseTokens: 512,
  reserveTokens: 384,
  minimumResponseTokens: 128,
  preserveMessageIndices: [1]
});
assert.equal(trimmedToolHistory.messages.length, 2, "Old tool-call and tool-result pairs should be removed together.");
assert.equal(trimmedToolHistory.messages[1].content, "Keep this original coding task.");

const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const theme = await readFile(new URL("../src/theme.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
assert.ok(!main.includes("maxTokens") && !main.includes("maxOutputTokens"), "The app must not apply a fixed output-token target");
assert.ok(main.includes("getPromptSafeResponseLimit"), "The app must calculate the automatic context-based reply ceiling");
assert.ok(main.includes("Reply length adjusts automatically."), "The UI must briefly explain automatic per-prompt output budgeting");
const presets = await readFile(new URL("../src/model-generation-presets.js", import.meta.url), "utf8");
assert.ok(!presets.includes("maxOutputTokens") && !presets.includes("outputTokensSource"), "Model presets must not impose output caps");
assert.equal(getPromptSafeResponseLimit(2048, 2048, { reserveTokens: 384, minimumResponseTokens: 128 }), 1664);
assert.throws(() => getPromptSafeResponseLimit(500, 500, { reserveTokens: 384, minimumResponseTokens: 128 }), /too small/);
assert.ok(main.includes("minimumResponseTokens: MINIMUM_RESPONSE_TOKENS"), "The app must reserve a minimum reply and adapt to actual prompt size");
assert.ok(main.includes("max_tokens: fittedPrompt.responseTokens"), "Generation must use the prompt-adjusted output allowance");
assert.ok(!main.includes("MINIMUM_PROMPT_BUDGET_TOKENS"), "A fixed 1,280-token prompt reservation must not restrict every request");
assert.ok(theme.includes('return "amethyst";'), "Amethyst must be the default gemstone theme");
assert.ok(!main.includes("responseLevel"), "Gemstone themes must not set output-token limits");
assert.ok(html.includes('id="crystal-theme"'), "The UI must expose gemstone theme selection");
assert.ok(html.includes("Jimmy applies your targets within model and device safety limits.") && html.includes('id="context-target"'), "The UI must explain configurable context targets and safety clamping.");
assert.ok(!html.includes('id="extended-context-toggle"'), "The temporary fixed-context test configuration must not expose an ineffective extended-context toggle.");
assert.ok(!html.includes('id="response-level"'), "The old response-tier selector must be removed");

console.log("Prompt-budget verification passed with configurable context targets and automatic prompt-aware generation budgets.");
