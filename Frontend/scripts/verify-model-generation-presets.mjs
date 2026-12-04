import assert from "node:assert/strict";
import { getModelGenerationPreset } from "../src/model-generation-presets.js";
import { createSamplingOptions } from "../src/sampling-options.js";

const cases = [
  ["LFM2.5-350M-QAD-Q4_0.gguf", { temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05 }, 2048],
  ["qwen2.5-coder-0.5b-instruct-q4_k_m.gguf", { temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1.05 }, 8192],
  ["K2-Horizon-1B-Q4_K_M.gguf", { temperature: 0.6, topK: 40, topP: 0.95, repeatPenalty: 1 }, 32768],
  ["MiniCPM5-1B-Q4_K_M.gguf", { temperature: 0.9, topK: 40, topP: 0.95, repeatPenalty: 1 }, 4096],
  ["LFM2.5-1.2B-Instruct-Q4_K_M.gguf", { temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05 }, 2048],
  ["OpenCoder-1.5B-Instruct.Q4_K_M.gguf", { temperature: 0, topK: 1, topP: 1, repeatPenalty: 1 }, 2048]
];

for (const [filename, expectedSettings, expectedOutputTokens] of cases) {
  const preset = getModelGenerationPreset(filename);
  assert.ok(preset, "Missing generation preset for " + filename);
  assert.deepEqual(preset.settings, expectedSettings, "Incorrect settings for " + filename);
  assert.equal(preset.maxOutputTokens, expectedOutputTokens, "Incorrect output budget for " + filename);
  assert.ok(preset.contextLength > 0, "Missing native context for " + filename);
}

assert.equal(getModelGenerationPreset("unrecognized-model.gguf"), null);
assert.equal(getModelGenerationPreset("LFM2.5-350M-QAD-Q4_0.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("qwen2.5-coder-0.5b-instruct-q4_k_m.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("K2-Horizon-1B-Q4_K_M.gguf").contextLength, 131072);
assert.deepEqual(getModelGenerationPreset("K2-Horizon-1B-Q4_K_M.gguf").chatTemplateKwargs, { reasoning_effort: "high" });
assert.equal(getModelGenerationPreset("K2-Horizon-1B-Q4_K_M.gguf").reasoning, true);
assert.equal(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").contextLength, 131072);
assert.deepEqual(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").chatTemplateKwargs, { enable_thinking: true });
assert.equal(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").reasoning, true);
assert.equal(getModelGenerationPreset("LFM2.5-1.2B-Instruct-Q4_K_M.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("OpenCoder-1.5B-Instruct.Q4_K_M.gguf").contextLength, 4096);
assert.deepEqual(
  createSamplingOptions({ temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1.05 }),
  { temperature: 0.7, top_k: 20, top_p: 0.8, penalty_repeat: 1.05 }
);

console.log("Model generation preset verification passed (6 models, output budgets, native contexts, reasoning templates, and sampling).");
