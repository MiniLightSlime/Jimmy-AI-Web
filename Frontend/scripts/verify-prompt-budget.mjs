import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildPerformanceConfig, getResponseRuntimeConfig } from "../src/runtime-config.js";
import { fitPromptMessages, getPromptSafeResponseLimit } from "../src/prompt-budget.js";
import { systemPrompt } from "../src/prompts.js";

const tokenizeWords = async text => text.trim().split(/\s+/).filter(Boolean);
const profiles = [
  { name: "2 GB default Quartz", memory: 2, requested: 256, native: 32768, expectedContext: 2048, expectedResponse: 256 },
  { name: "2 GB requested Topaz is safely reduced", memory: 2, requested: 1024, native: 32768, expectedContext: 2048, expectedResponse: 384 },
  { name: "4 GB Topaz", memory: 4, requested: 1024, native: 32768, expectedContext: 3072, expectedResponse: 1024 },
  { name: "8 GB Sapphire", memory: 8, requested: 2048, native: 32768, expectedContext: 4096, expectedResponse: 2048 },
  { name: "OpenCoder 4K Sapphire", memory: 8, requested: 2048, native: 4096, expectedContext: 4096, expectedResponse: 2048 }
];
for (const profile of profiles) {
  const runtime = buildPerformanceConfig({ responseTokens: profile.requested, profile: "balanced", cores: 8, memory: profile.memory, multithreadingAvailable: true, modelContextLength: profile.native });
  assert.equal(runtime.config.n_ctx, profile.expectedContext, profile.name + " context");
  const safeResponse = getPromptSafeResponseLimit(runtime.config.n_ctx, profile.requested, { reserveTokens: 384, minimumPromptTokens: 1280 });
  assert.equal(safeResponse, profile.expectedResponse, profile.name + " response cap");
  const fitted = await fitPromptMessages([systemPrompt, { role: "user", content: "Hello Jimmy." }], { tokenize: tokenizeWords, contextSize: runtime.config.n_ctx, responseTokens: safeResponse, reserveTokens: 384 });
  assert.ok(fitted.promptTokens <= fitted.promptBudget, profile.name + " must fit Jimmy system prompt");
  assert.ok(fitted.promptBudget >= 1280, profile.name + " must preserve the minimum prompt budget");
  console.log(profile.name + ": context " + runtime.config.n_ctx + ", response " + safeResponse + ", prompt " + fitted.promptTokens + "/" + fitted.promptBudget);
}
assert.equal(getResponseRuntimeConfig(1024).n_ctx, 3072);
assert.equal(getResponseRuntimeConfig(2048).n_ctx, 4096);
const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
assert.match(main, /maxTokens:\s*256/, "New installs must default to Quartz");
assert.ok(main.includes("getPromptSafeResponseLimit"), "The app must apply prompt-safe response caps");
console.log("Prompt-budget verification passed with Jimmy system prompt.");
