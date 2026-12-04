export function createSamplingOptions(settings) {
  return {
    temperature: settings.temperature,
    top_k: settings.topK,
    top_p: settings.topP,
    penalty_repeat: settings.repeatPenalty
  };
}
