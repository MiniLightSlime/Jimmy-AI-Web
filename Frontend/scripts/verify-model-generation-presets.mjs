import assert from "node:assert/strict";
import { getModelChatTemplateKwargs, getModelGenerationPreset } from "../src/model-generation-presets.js";
import { createSamplingOptions } from "../src/sampling-options.js";

const cases = [
  ["deepseek-coder-1.3b-instruct-Q4_K_M.gguf", { temperature: 0.7, topK: 50, topP: 0.95, repeatPenalty: 1 }],
  ["Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf", { temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1.1 }],
  ["Qwen3-0.6B-Q4_K_M.gguf", { temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1, presencePenalty: 1.5 }],
  ["LFM2.5-350M-QAD-Q4_0.gguf", { temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05 }],
  ["MiniCPM5-1B-Q4_K_M.gguf", { temperature: 0.9, topK: 40, topP: 0.95, repeatPenalty: 1 }],
  ["LFM2.5-1.2B-Thinking-Q4_K_M.gguf", { temperature: 0.05, topK: 50, topP: 1, repeatPenalty: 1.05 }],
  ["gemma-4-12B-it-Q4_0.gguf", { temperature: 1, topK: 64, topP: 0.95, repeatPenalty: 1 }]
];

for (const [filename, expectedSettings] of cases) {
  const preset = getModelGenerationPreset(filename);
  assert.ok(preset, "Missing generation preset for " + filename);
  assert.deepEqual(preset.settings, expectedSettings, "Incorrect settings for " + filename);
  assert.ok(preset.contextLength > 0, "Missing native context for " + filename);
  assert.equal(Object.hasOwn(preset, "maxOutputTokens"), false, "Presets must not impose fixed output caps");
  assert.equal(Object.hasOwn(preset, "outputTokensSource"), false, "Presets must not contain fixed output-cap guidance");
}
for (const retired of [
  "qwen2.5-coder-0.5b-instruct-q4_k_m.gguf",
  "K2-Horizon-1B-Q4_K_M.gguf",
  "LFM2.5-1.2B-Instruct-Q4_K_M.gguf",
  "OpenCoder-1.5B-Instruct.Q4_K_M.gguf"
]) {
  assert.equal(getModelGenerationPreset(retired), null, "Retired model should not have an active preset: " + retired);
}
assert.equal(getModelGenerationPreset("unrecognized-model.gguf"), null);
assert.equal(getModelGenerationPreset("deepseek-coder-1.3b-instruct-Q4_K_M.gguf").contextLength, 16384);
assert.equal(getModelGenerationPreset("Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("Qwen3-0.6B-Q4_K_M.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("Qwen3-0.6B-Q4_K_M.gguf").reasoning, true);
assert.equal(getModelGenerationPreset("Qwen3-0.6B-Q4_K_M.gguf").reasoningBudgetTokens, 512);
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("Qwen3-0.6B-Q4_K_M.gguf"), "auto"), { enable_thinking: false });
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("Qwen3-0.6B-Q4_K_M.gguf"), "thinking"), { enable_thinking: true });
assert.equal(getModelGenerationPreset("LFM2.5-350M-QAD-Q4_0.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").contextLength, 131072);
assert.equal(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").reasoning, true);
assert.equal(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").reasoningBudgetTokens, 1024);
assert.equal(getModelGenerationPreset("LFM2.5-1.2B-Thinking-Q4_K_M.gguf").reasoningBudgetTokens, 512);
assert.equal(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf").reasoningBudgetTokens, 1024);
assert.deepEqual(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").chatTemplateKwargs, { enable_thinking: true });
assert.equal(getModelGenerationPreset("LFM2.5-1.2B-Thinking-Q4_K_M.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("LFM2.5-1.2B-Thinking-Q4_K_M.gguf").reasoning, true);
assert.equal(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf").contextLength, 262144);
assert.equal(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf").reasoning, true);
assert.equal(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf").reasoningConfig.default, "thinking");
assert.deepEqual(createSamplingOptions({ temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1.1 }),
  { temperature: 0.7, top_k: 20, top_p: 0.8, penalty_repeat: 1.1, seed: 42 });
assert.deepEqual(createSamplingOptions({ temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1, presencePenalty: 1.5 }),
  { temperature: 0.7, top_k: 20, top_p: 0.8, penalty_repeat: 1, presence_penalty: 1.5, seed: 42 });
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf"), "auto"), { enable_thinking: true });
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf"), "direct"), { enable_thinking: false });
assert.equal(getModelChatTemplateKwargs(getModelGenerationPreset("LFM2.5-1.2B-Thinking-Q4_K_M.gguf"), "auto"), null);
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf"), "auto"), { enable_thinking: true });
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf"), "direct"), { enable_thinking: false });

console.log("Model generation preset verification passed (7 models, native contexts, reasoning templates, sampling, and automatic output budgeting).");
