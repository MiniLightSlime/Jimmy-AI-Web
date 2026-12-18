import assert from "node:assert/strict";
import { applyModelReasoningGuidance, getModelChatTemplateKwargs, getModelGenerationPreset, getModelReasoningGuidance, REASONING_TARGET_TOKENS } from "../src/model-generation-presets.js";
import { createSamplingOptions } from "../src/sampling-options.js";

const cases = [
  ["LFM2.5-350M-QAD-Q4_0.gguf", { temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05 }],
  ["deepseek-coder-1.3b-instruct-Q4_K_M.gguf", { temperature: 0, topK: 50, topP: 0.95, repeatPenalty: 1 }],
  ["Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf", { temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1.1 }],
  ["Qwen3-0.6B-Q4_K_M.gguf", { temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1 }],
  ["MiniCPM5-1B-Q4_K_M.gguf", { temperature: 0.7, topK: 40, topP: 0.95, repeatPenalty: 1 }],
  ["LFM2.5-1.2B-Thinking-Q4_K_M.gguf", { temperature: 0.05, topK: 50, topP: 1, repeatPenalty: 1.05 }],
  ["gemma-4-12B-it-Q4_0.gguf", { temperature: 1, topK: 64, topP: 0.95, repeatPenalty: 1 }]
];

assert.equal(REASONING_TARGET_TOKENS, 1024);
for (const [filename, expectedSettings] of cases) {
  const preset = getModelGenerationPreset(filename);
  assert.ok(preset, "Missing generation preset for " + filename);
  assert.deepEqual(preset.settings, expectedSettings, "Incorrect settings for " + filename);
  assert.ok(preset.contextLength > 0, "Missing native context for " + filename);
  assert.equal(preset.reasoningTargetTokens, REASONING_TARGET_TOKENS, "Every model must share the 1,024-token reasoning target: " + filename);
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
assert.equal(getModelGenerationPreset("LFM2.5-350M-QAD-Q4_0.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("deepseek-coder-1.3b-instruct-Q4_K_M.gguf").contextLength, 16384);
assert.equal(getModelGenerationPreset("Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("Qwen3-0.6B-Q4_K_M.gguf").contextLength, 32768);
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("Qwen3-0.6B-Q4_K_M.gguf"), "auto"), { enable_thinking: false });
assert.equal(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").contextLength, 131072);
assert.equal(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").reasoning, true);
assert.equal(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").reasoningConfig.default, "direct");
assert.equal(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").reasoningTargetTokens, 1024);
assert.equal(getModelGenerationPreset("LFM2.5-1.2B-Thinking-Q4_K_M.gguf").reasoningTargetTokens, 1024);
assert.equal(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf").reasoningTargetTokens, 1024);
assert.deepEqual(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf").chatTemplateKwargs, { enable_thinking: false });
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf"), "auto"), { enable_thinking: false });
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf"), "thinking"), { enable_thinking: true });
assert.equal(getModelGenerationPreset("LFM2.5-1.2B-Thinking-Q4_K_M.gguf").contextLength, 32768);
assert.equal(getModelGenerationPreset("LFM2.5-1.2B-Thinking-Q4_K_M.gguf").reasoning, true);
assert.equal(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf").contextLength, 262144);
assert.equal(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf").reasoning, true);
assert.equal(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf").reasoningConfig.default, "thinking");
assert.deepEqual(createSamplingOptions({ temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1.05 }),
  { temperature: 0.7, top_k: 20, top_p: 0.8, penalty_repeat: 1.05 });
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf"), "direct"), { enable_thinking: false });
assert.equal(getModelChatTemplateKwargs(getModelGenerationPreset("LFM2.5-1.2B-Thinking-Q4_K_M.gguf"), "auto"), null);
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf"), "auto"), { enable_thinking: true });
assert.deepEqual(getModelChatTemplateKwargs(getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf"), "direct"), { enable_thinking: false });

const minicpm = getModelGenerationPreset("MiniCPM5-1B-Q4_K_M.gguf");
const lfmThinking = getModelGenerationPreset("LFM2.5-1.2B-Thinking-Q4_K_M.gguf");
const gemma = getModelGenerationPreset("gemma-4-12B-it-Q4_0.gguf");
for (const preset of [minicpm, lfmThinking, gemma]) {
  assert.equal(preset.reasoningTargetTokens, 1024, "Every thinking preset should share the soft target.");
  assert.match(preset.reasoningGuidance, /soft target, not a hard limit/i);
}
assert.ok(getModelReasoningGuidance(minicpm, "thinking"));
assert.equal(getModelReasoningGuidance(minicpm, "auto"), null, "MiniCPM5 automatic Direct mode should not receive thinking guidance.");
assert.equal(getModelReasoningGuidance(minicpm, "direct"), null);
assert.ok(getModelReasoningGuidance(lfmThinking, "auto"), "The dedicated Thinking model should always receive its guidance.");
assert.ok(getModelReasoningGuidance(gemma, "auto"));
assert.equal(getModelReasoningGuidance(gemma, "direct"), null);
assert.equal(Object.hasOwn(minicpm, "reasoningBudgetTokens"), false, "Reasoning targets must not masquerade as hard runtime budgets.");
const baseMessages = [{ role: "system", content: "Base instructions" }, { role: "user", content: "Test" }];
const guidedMessages = applyModelReasoningGuidance(baseMessages, lfmThinking, "auto", true);
assert.match(guidedMessages[0].content, /soft target, not a hard limit/i);
assert.equal(baseMessages[0].content, "Base instructions", "Applying guidance must not mutate saved system prompts.");
assert.equal(guidedMessages[1], baseMessages[1], "Non-system conversation messages should be preserved.");
assert.equal(applyModelReasoningGuidance(baseMessages, minicpm, "direct", false), baseMessages,
  "Direct mode must not add thinking guidance.");


for (const [filename] of cases) {
  const guided = applyModelReasoningGuidance(baseMessages, getModelGenerationPreset(filename), "thinking", true);
  assert.match(guided[0].content, /1,024 generated reasoning tokens/);
}
console.log("Model generation preset verification passed (7 models, shared reasoning target, native contexts, templates, sampling, and automatic output budgeting).");
