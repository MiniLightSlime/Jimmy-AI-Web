const MODEL_GENERATION_PRESETS = [
  {
    id: "lfm2.5-350m",
    pattern: /lfm2\.5-350m/i,
    label: "LFM2.5-350M",
    source: "Liquid AI model card",
    contextLength: 32768,
    contextSource: "Liquid AI model card",
    settings: Object.freeze({ temperature: 0.1, topK: 50, topP: 1, repeatPenalty: 1.05 })
  },
  {
    id: "qwen2.5-coder-0.5b",
    pattern: /qwen2\.5-coder-0\.5b-instruct/i,
    label: "Qwen2.5-Coder-0.5B",
    source: "Qwen generation_config.json",
    contextLength: 32768,
    contextSource: "Qwen2.5-Coder model config",
    settings: Object.freeze({ temperature: 0.7, topK: 20, topP: 0.8, repeatPenalty: 1.05 })
  },
  {
    id: "lfm2.5-1.2b",
    pattern: /lfm2\.5-1\.2b-instruct/i,
    label: "LFM2.5-1.2B",
    source: "Liquid AI model card",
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
    contextSource: "OpenCoder model card (4K sequence length)",
    // llama.cpp/Wllama equivalent of do_sample=false.
    settings: Object.freeze({ temperature: 0, topK: 1, topP: 1, repeatPenalty: 1 })
  }
];

export function getModelGenerationPreset(filename) {
  const name = String(filename ?? "");
  return MODEL_GENERATION_PRESETS.find(preset => preset.pattern.test(name)) ?? null;
}
