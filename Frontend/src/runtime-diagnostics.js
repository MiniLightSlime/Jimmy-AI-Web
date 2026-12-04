function createRuntimeDiagnostics(summaryElement, logElement) {
  return stats => {
    if (!summaryElement || !logElement) return;
    if (!stats) {
      summaryElement.textContent = "No response has been measured yet.";
      logElement.textContent = "When enabled, this panel displays response timing and output-size statistics only.";
      return;
    }

    const backendLabels = {
      "webgpu-requested": "WebGPU requested; actual GPU layer use is unreported",
      cpu: "CPU",
      "cpu-fallback": "CPU fallback"
    };
    const backend = backendLabels[stats.backend] || "Unknown";
    summaryElement.textContent =
      "Last response (" + backend + "): " + stats.wordsPerSecond.toFixed(2) + " words/sec · " +
      (stats.totalMs / 1000).toFixed(2) + " sec total";
    logElement.textContent = [
      "Runtime mode: " + backend,
      "Stream setup: " + stats.streamSetupMs.toFixed(0) + " ms",
      "Time to first token: " + stats.firstTokenMs.toFixed(0) + " ms",
      "Generation after first token: " + (stats.generationMs / 1000).toFixed(2) + " sec",
      "Total response time: " + (stats.totalMs / 1000).toFixed(2) + " sec",
      "Output: " + stats.words + " words · " + stats.characters + " characters · approximately " + stats.chunks + " streamed text chunks",
      "Generation rate: " + stats.wordsPerSecond.toFixed(2) + " words/sec"
    ].join("\n");
  };
}

export { createRuntimeDiagnostics };
