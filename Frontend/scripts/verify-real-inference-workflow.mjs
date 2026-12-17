import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../../.github/workflows/test-real-inference.yml", import.meta.url), "utf8");
const models = [
  ["350m", "LFM2.5-350M-QAD-Q4_0.gguf", "3d10b6ab8fc91a919534b9558e266255aca0bbc7f6d015963599aa9e74e05b1d"],
  ["qwen3-0.6b", "Qwen3-0.6B-Q4_K_M.gguf", "cd47557a67d7e8f2891d98b5e1dbf2988544569fdf4f1bdb30e92b71aa61b548"],
  ["minicpm5-1b", "MiniCPM5-1B-Q4_K_M.gguf", "81b64d05a23b17b34c475f42b3e72fbde62d4b92cc34541f7a8031d0752deafa"],
  ["lfm-thinking-1.2b", "LFM2.5-1.2B-Thinking-Q4_K_M.gguf", "4a1e1824f71091f368137b6966094461019f6af3a5aadd96033bee59fc9eaeea"],
  ["deepseek-coder-1.3b", "deepseek-coder-1.3b-instruct-Q4_K_M.gguf", "8c4693963806b5c9d7d3bd8faeb70a2b25dc5d1bc76701364f88fd43c8cdc806"],
  ["qwen2.5-coder-1.5b", "Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf", "1d83cb9a0d38610fd6e44a56f92856eb96ae12304edf67b6fed023345928f5a5"],
  ["gemma4-12b", "gemma-4-12B-it-Q4_0.gguf", "3712b9bd32cae83a22f67ee7a4466d8d7a4f21646ac8a07d19bf9418e8767a70"]
];
for (const [selection, filename, checksum] of models) {
  assert.ok(workflow.includes(`"${selection}"`) || workflow.includes(selection + ")"),
    "The manual workflow should expose a selection for " + selection);
  assert.ok(workflow.includes(filename), "The workflow should download and run " + filename);
  assert.ok(workflow.includes(checksum), "The workflow should verify SHA-256 for " + filename);
}
const allCase = workflow.match(/all\)\s*([\s\S]*?)\n\s*;;/);
assert.ok(allCase, "The all-model selection should have a dedicated execution case.");
for (const [, filename] of models) {
  assert.ok(allCase[1].includes(filename), "The all-model run should load " + filename);
}
console.log("Real-inference workflow covers all seven model files and checksums.");
