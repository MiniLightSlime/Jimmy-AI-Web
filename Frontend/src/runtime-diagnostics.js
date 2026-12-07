function createRuntimeDiagnostics(summaryElement, logElement) {
  return stats => {
    if (!summaryElement || !logElement) return;
    if (!stats) {
      summaryElement.textContent = "No response has been measured yet.";
      logElement.textContent = "When enabled, this panel displays response timing, token-budget, and output-size statistics only.";
      return;
    }
    const backendLabels = {
      "webgpu-requested": "WebGPU requested; actual GPU layer use is unreported",
      cpu: "CPU",
      "cpu-fallback": "CPU fallback"
    };
    const backend = backendLabels[stats.backend] || "Unknown";
    const tokens = stats.tokens || null;
    const tokenSummary = tokens
      ? " · " + (Number.isFinite(tokens.generatedTokens) ? tokens.generatedTokens.toLocaleString() : "Unknown") + " output tokens"
      : "";
    summaryElement.textContent =
      "Last response (" + backend + "): " + stats.wordsPerSecond.toFixed(2) + " words/sec · " +
      (stats.totalMs / 1000).toFixed(2) + " sec total" + tokenSummary;
    const lines = [
      "Runtime mode: " + backend,
      "Stream setup: " + stats.streamSetupMs.toFixed(0) + " ms",
      "Time to first token: " + stats.firstTokenMs.toFixed(0) + " ms",
      "Generation after first token: " + (stats.generationMs / 1000).toFixed(2) + " sec",
      "Total response time: " + (stats.totalMs / 1000).toFixed(2) + " sec",
      "Output: " + stats.words + " words · " + stats.characters + " characters · approximately " + stats.chunks + " streamed text chunks",
      "Generation rate: " + stats.wordsPerSecond.toFixed(2) + " words/sec"
    ];
    if (tokens) {
      const number = value => Number.isFinite(value) ? value.toLocaleString() : "not reported";
      const finish = tokens.finishReason || "not reported";
      const stop = finish === "length" || finish === "max_tokens" || finish === "max_output_tokens"
        ? "output limit reached"
        : finish === "inferred_length" ? "output limit inferred from token count"
          : finish === "stop" ? "natural stop" : finish;
      lines.push(
        "Token context: " + number(tokens.contextSize),
        "Prompt tokens (all attempts): " + number(tokens.promptTokens),
        "Output allowance (all attempts): " + number(tokens.outputAllowance),
        "Generated tokens: " + number(tokens.generatedTokens),
        "Reasoning tokens: " + number(tokens.reasoningTokens),
        "Stop reason: " + stop,
        "Generation attempts: " + number(tokens.attempts),
        "Automatic continuations: " + number(tokens.continuations)
      );
    }
    logElement.textContent = lines.join("\n");
  };
}
export { createRuntimeDiagnostics };
