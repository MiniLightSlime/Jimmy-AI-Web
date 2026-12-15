const MODEL_GENERATION_PRESETS = [
  {
    id: "lfm2.5-350m",
    pattern: /lfm2\.5-350m/i,
    label: "LFM2.5-350M",
    source: "Liquid AI LFM2.5-350M model card",
    contextLength: 32768,
    contextSource: "Liquid AI model card",
    settings: Object.freeze({ temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05 })
  },
  {
    id: "minicpm5-1b",
    pattern: /minicpm5-1b/i,
    label: "MiniCPM5-1B",
    source: "MiniCPM5-1B model card (Think mode)",
    contextLength: 131072,
    reasoning: true,
    reasoningBudgetTokens: 1024,
    contextSource: "MiniCPM5-1B model card (128K context)",
    settings: Object.freeze({ temperature: 0.9, topK: 40, topP: 0.95, repeatPenalty: 1 }),
    chatTemplateKwargs: Object.freeze({ enable_thinking: true }),
    reasoningConfig: Object.freeze({ kind: "toggle", default: "thinking", options: Object.freeze([{ value: "thinking", label: "Thinking" }, { value: "direct", label: "Direct (no thinking)" }]) })
  },
  {
    id: "lfm2.5-1.2b-thinking",
    pattern: /lfm2\.5-1\.2b-thinking/i,
    label: "LFM2.5-1.2B Thinking",
    source: "Liquid AI LFM2.5-1.2B-Thinking model card",
    contextLength: 32768,
    reasoning: true,
    reasoningBudgetTokens: 512,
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
    reasoningBudgetTokens: 1024,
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
