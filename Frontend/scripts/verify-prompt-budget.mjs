import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildPerformanceConfig } from "../src/runtime-config.js";
import { fitPromptMessages, getPromptSafeResponseLimit } from "../src/prompt-budget.js";
import { systemPrompt } from "../src/prompts.js";

const tokenizeWords = async text => text.trim().split(/\s+/).filter(Boolean);
const profiles = [
  { name: "2 GB LFM target is constrained by memory", memory: 2, requested: 2048, native: 32768, expectedContext: 2048, expectedResponse: 384 },
  { name: "2 GB K2 target is constrained by memory", memory: 2, requested: 32768, native: 131072, expectedContext: 2048, expectedResponse: 384 },
  { name: "4 GB LFM target uses remaining context budget", memory: 4, requested: 2048, native: 32768, expectedContext: 3072, expectedResponse: 1408 },
  { name: "8 GB Qwen target is constrained by runtime context", memory: 8, requested: 8192, native: 32768, expectedContext: 8192, expectedResponse: 6528 },
  { name: "8 GB K2 target is constrained by runtime context", memory: 8, requested: 32768, native: 131072, expectedContext: 8192, expectedResponse: 6528 },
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
  const safeResponse = getPromptSafeResponseLimit(runtime.config.n_ctx, profile.requested, { reserveTokens: 384, minimumPromptTokens: 1280 });
  assert.equal(safeResponse, profile.expectedResponse, profile.name + " response cap");
  const fitted = await fitPromptMessages([systemPrompt, { role: "user", content: "Hello Jimmy." }], {
    tokenize: tokenizeWords,
    contextSize: runtime.config.n_ctx,
    responseTokens: safeResponse,
    reserveTokens: 384
  });
  assert.ok(fitted.promptTokens <= fitted.promptBudget, profile.name + " must fit Jimmy system prompt");
  assert.ok(fitted.promptBudget >= 1280, profile.name + " must preserve the minimum prompt budget");
  console.log(profile.name + ": context " + runtime.config.n_ctx + ", response " + safeResponse + ", prompt " + fitted.promptTokens + "/" + fitted.promptBudget);
}

const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
assert.ok(main.includes("maxTokens: 1024"), "Unknown models must use a bounded fallback output budget");
assert.ok(main.includes("getPromptSafeResponseLimit"), "The app must apply prompt-safe response caps");
assert.ok(main.includes('return "amethyst";'), "Amethyst must be the default gemstone theme");
assert.ok(!main.includes("responseLevel"), "Gemstone themes must not set output-token limits");
assert.ok(html.includes('id="crystal-theme"'), "The UI must expose gemstone theme selection");
assert.ok(!html.includes('id="response-level"'), "The old response-tier selector must be removed");

console.log("Prompt-budget verification passed with model-specific output budgets.");
