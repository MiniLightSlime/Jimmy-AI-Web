const MODEL_GENERATION_PRESETS = [
  {
    id: "lfm2.5-350m",
    pattern: /lfm2\.5-350m/i,
    label: "LFM2.5-350M",
    source: "Liquid AI model card and inference example",
    contextLength: 32768,
    contextSource: "Liquid AI model card",
    settings: Object.freeze({ temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05 })
  },
  {
    id: "qwen2.5-coder-0.5b",
    pattern: /qwen2\.5-coder-0\.5b-instruct/i,
    label: "Qwen2.5-Coder-0.5B",
    source: "Qwen generation_config.json and model configuration",
    contextLength: 32768,
    contextSource: "Qwen2.5-Coder model config",
    settings: Object.freeze({ temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1.05 })
  },
  {
    id: "k2-horizon-0.9b",
    pattern: /k2-horizon-(?:0[.]9b|1b)/i,
    label: "K2-Horizon-0.9B",
    source: "K2-Horizon model card (high reasoning effort)",
    contextLength: 131072,
    reasoning: true,
    contextSource: "K2-Horizon model card (128K context)",
    settings: Object.freeze({ temperature: 0.6, topK: 40, topP: 0.95, repeatPenalty: 1 }),
    chatTemplateKwargs: Object.freeze({ reasoning_effort: "high" }),
    reasoningConfig: Object.freeze({ kind: "effort", default: "high", options: Object.freeze([{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }]) }),
    reasoningConfig: Object.freeze({ kind: "effort", default: "high", options: Object.freeze([{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }]) })
  },
  {
    id: "minicpm5-1b",
    pattern: /minicpm5-1b/i,
    label: "MiniCPM5-1B",
    source: "MiniCPM5-1B model card (Think mode)",
    contextLength: 131072,
    reasoning: true,
    contextSource: "MiniCPM5-1B model card (128K context)",
    settings: Object.freeze({ temperature: 0.9, topK: 40, topP: 0.95, repeatPenalty: 1 }),
    chatTemplateKwargs: Object.freeze({ enable_thinking: true }),
    reasoningConfig: Object.freeze({ kind: "toggle", default: "thinking", options: Object.freeze([{ value: "thinking", label: "Thinking" }, { value: "direct", label: "Direct (no thinking)" }]) }),
    reasoningConfig: Object.freeze({ kind: "toggle", default: "thinking", options: Object.freeze([{ value: "thinking", label: "Thinking" }, { value: "direct", label: "Direct (no thinking)" }]) })
  },
  {
    id: "lfm2.5-1.2b",
    pattern: /lfm2\.5-1\.2b-instruct/i,
    label: "LFM2.5-1.2B",
    source: "Liquid AI model card and inference example",
    contextLength: 32768,
    contextSource: "Liquid AI model card",
    settings: Object.freeze({ temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05 })
  },
  {
    id: "opencoder-1.5b",
    pattern: /opencoder-1\.5b-instruct/i,
    label: "OpenCoder-1.5B",
    source: "OpenCoder model-card inference example (greedy decoding)",
    contextLength: 4096,
    contextSource: "OpenCoder GGUF metadata / model guidance",
    // llama.cpp/Wllama equivalent of do_sample=false.
    settings: Object.freeze({ temperature: 0, topK: 1, topP: 1, repeatPenalty: 1 })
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
