export const REASONING_TARGET_TOKENS = 1024;

const MODEL_GENERATION_PRESETS = [
  {
    id: "deepseek-coder-1.3b-instruct",
    pattern: /deepseek-coder-1\.3b-instruct/i,
    label: "DeepSeek-Coder-1.3B-Instruct",
    source: "DeepSeek-Coder 1.3B model card (greedy decoding)",
    contextLength: 16384,
    contextSource: "DeepSeek-Coder model card (16K window)",
    settings: Object.freeze({ temperature: 0, topK: 50, topP: 0.95, repeatPenalty: 1 }),
    reasoningTargetTokens: REASONING_TARGET_TOKENS,
  },
  {
    id: "qwen2.5-coder-1.5b-instruct",
    pattern: /qwen2\.5-coder-1\.5b-instruct/i,
    label: "Qwen2.5-Coder-1.5B-Instruct",
    source: "Qwen2.5-Coder-1.5B generation_config.json",
    contextLength: 32768,
    contextSource: "Qwen2.5-Coder model configuration",
    settings: Object.freeze({ temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1.1 }),
    reasoningTargetTokens: REASONING_TARGET_TOKENS,
  },
  {
    id: "qwen3-0.6b",
    pattern: /qwen3-0\.6b/i,
    label: "Qwen3-0.6B",
    source: "Qwen3 model card (non-thinking mode)",
    contextLength: 32768,
    contextSource: "Qwen3 model configuration",
    reasoning: true,
    reasoningTargetTokens: REASONING_TARGET_TOKENS,
    reasoningGuidance: "Use a shared reasoning target of about 1,024 generated reasoning tokens as a soft limit, not a hard cutoff. Focus on the essential reasoning and then answer clearly.",
    reasoningConfig: Object.freeze({ kind: "toggle", default: "direct", options: Object.freeze([{ value: "thinking", label: "Thinking" }, { value: "direct", label: "Direct (no thinking)" }]) }),
    settings: Object.freeze({ temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1 })
  },
  {
    id: "lfm2.5-350m",
    pattern: /lfm2\.5-350m/i,
    label: "LFM2.5-350M",
    source: "Liquid AI LFM2.5-350M model card",
    contextLength: 32768,
    contextSource: "Liquid AI model card",
    settings: Object.freeze({ temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05 }),
    reasoningTargetTokens: REASONING_TARGET_TOKENS,
  },
  {
    id: "minicpm5-1b",
    pattern: /minicpm5-1b/i,
    label: "MiniCPM5-1B",
    source: "MiniCPM5-1B model card (No-Think mode; lower-latency Coding default)",
    contextLength: 131072,
    reasoning: true,
    reasoningTargetTokens: REASONING_TARGET_TOKENS,
    reasoningGuidance: "MiniCPM5-1B Thinking: Treat roughly 1,024 generated reasoning tokens as a soft target, not a hard limit. As you approach it, stop exploring secondary possibilities, finish the essential reasoning already underway, and transition to the final answer. Do not abruptly truncate a thought or sacrifice correctness just to meet the target.",
    contextSource: "MiniCPM5-1B model card (128K context)",
    settings: Object.freeze({ temperature: 0.7, topK: 40, topP: 0.95, repeatPenalty: 1 }),
    chatTemplateKwargs: Object.freeze({ enable_thinking: false }),
    reasoningConfig: Object.freeze({ kind: "toggle", default: "direct", options: Object.freeze([{ value: "thinking", label: "Thinking" }, { value: "direct", label: "Direct (no thinking)" }]) })
  },
  {
    id: "lfm2.5-1.2b-thinking",
    pattern: /lfm2\.5-1\.2b-thinking/i,
    label: "LFM2.5-1.2B Thinking",
    source: "Liquid AI LFM2.5-1.2B-Thinking model card",
    contextLength: 32768,
    reasoning: true,
    reasoningTargetTokens: REASONING_TARGET_TOKENS,
    reasoningGuidance: "LFM2.5-1.2B-Thinking: Treat roughly 1,024 generated reasoning tokens as a soft target, not a hard limit. As you approach it, stop exploring secondary possibilities, finish the essential reasoning already underway, and transition to the final answer. Do not abruptly truncate a thought or sacrifice correctness just to meet the target.",
    contextSource: "Liquid AI LFM2.5-1.2B-Thinking model card",
    settings: Object.freeze({ temperature: 0.05, topK: 50, topP: 1, repeatPenalty: 1.05 })
  },
  {
    id: "gemma-4-12b-it",
    pattern: /gemma-4-12b-it/i,
    label: "Gemma 4 12B",
    source: "Google Gemma 4 model card and GGUF metadata",
    contextLength: 262144,
    reasoning: true,
    reasoningTargetTokens: REASONING_TARGET_TOKENS,
    reasoningGuidance: "Gemma 4 Thinking: Treat roughly 1,024 generated reasoning tokens as a soft target, not a hard limit. As you approach it, prioritize the key steps, finish the essential reasoning already underway, and transition to the final answer. Do not abruptly truncate a thought or sacrifice correctness just to meet the target.",
    contextSource: "Gemma 4 GGUF metadata / model guidance",
    settings: Object.freeze({ temperature: 1, topK: 64, topP: 0.95, repeatPenalty: 1 }),
    chatTemplateKwargs: Object.freeze({ enable_thinking: true }),
    reasoningConfig: Object.freeze({ kind: "toggle", default: "thinking", options: Object.freeze([{ value: "thinking", label: "Thinking" }, { value: "direct", label: "Direct (no thinking)" }]) })
  }
];

export function getModelGenerationPreset(filename) {
  const name = String(filename ?? "");
  return MODEL_GENERATION_PRESETS.find(preset => preset.pattern.test(name)) ?? null;
}

export function getModelChatTemplateKwargs(preset, selectedMode = "auto") {
  if (!preset) return null;
  const config = preset.reasoningConfig;
  if (!config) return preset.chatTemplateKwargs ?? null;
  const requested = selectedMode === "auto" || !selectedMode ? config.default : selectedMode;
  const valid = config.options.some(option => option.value === requested);
  const mode = valid ? requested : config.default;
  if (config.kind === "effort") return { reasoning_effort: mode };
  if (config.kind === "toggle") return { enable_thinking: mode === "thinking" };
  return preset.chatTemplateKwargs ?? null;
}

export function getModelReasoningGuidance(preset, selectedMode = "auto", thinkingEnabled = true) {
  if (!thinkingEnabled || !preset?.reasoning || !preset.reasoningGuidance) return null;
  const config = preset.reasoningConfig;
  if (config) {
    const requested = selectedMode === "auto" || !selectedMode ? config.default : selectedMode;
    const valid = config.options.some(option => option.value === requested);
    const mode = valid ? requested : config.default;
    if (mode !== "thinking") return null;
  }
  return preset.reasoningGuidance;
}

export function applyModelReasoningGuidance(messages, preset, selectedMode = "auto", thinkingEnabled = true) {
  if (!thinkingEnabled || !Array.isArray(messages) || messages[0]?.role !== "system") return messages;
  const guidance = getModelReasoningGuidance(preset, selectedMode, true) ||
    "Thinking mode is enabled. Work through the important parts of the task using up to about 1,024 generated reasoning tokens as a shared soft target, not a hard cutoff. Do not sacrifice correctness to meet the target; then provide a concise, useful answer.";
  return [
    { ...messages[0], content: messages[0].content + "\n\n" + guidance },
    ...messages.slice(1)
  ];
}
