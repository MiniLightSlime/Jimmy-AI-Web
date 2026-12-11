import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildPerformanceConfig, getModelMemoryWarning, getModelRuntimeConfig, getModelLoadBlockReason, KV_CACHE_CONFIG } from "../src/runtime-config.js";
import { inspectGgufMetadata } from "../src/gguf-metadata.js";
import { collectChatStream, preservePartialReply } from "../src/stream-reader.js";
import { createStreamBatcher } from "../src/stream-batcher.js";

function u32(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; }
function u64(n) { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return b; }
function str(v) { const b = new TextEncoder().encode(v); return [u64(b.length), b]; }
function makeGguf(entries) {
  const parts = [new TextEncoder().encode("GGUF"), u32(3), u64(0), u64(entries.length)];
  for (const [k, t, v] of entries) {
    parts.push(...str(k), u32(t));
    if (t === 8) parts.push(...str(v));
    else if (t === 4) parts.push(u32(v));
  }
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}
function asFile(bytes) { return { size: bytes.length, slice(a, b) { return new Blob([bytes.slice(a, b)]); } }; }

assert.deepEqual(getModelRuntimeConfig(32768), { n_ctx: 32768, n_batch: 256 });
assert.deepEqual(getModelRuntimeConfig(131072, 128), { n_ctx: 131072, n_batch: 128 });
assert.deepEqual(getModelRuntimeConfig(null), { n_ctx: 4096, n_batch: 256 });
assert.deepEqual(KV_CACHE_CONFIG, { cache_type_k: "q8_0", cache_type_v: "q8_0", flash_attn: true });

const fourB = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 32768 });
const fourP = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([fourB.config.n_ctx, fourB.config.n_batch, fourB.config.n_ubatch, fourB.config.n_threads], [3072, 64, 32, 2]);
assert.deepEqual([fourP.config.n_ctx, fourP.config.n_batch, fourP.config.n_ubatch, fourP.config.n_threads], [3072, 64, 32, 2]);
const fourExtended = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 32768, extendedContext: true });
assert.equal(fourExtended.config.n_ctx, 4096);
assert.equal(fourExtended.memoryLimits.extendedContextApplied, true);

const eight = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([eight.config.n_ctx, eight.config.n_batch, eight.config.n_ubatch, eight.config.n_threads], [8192, 256, 128, 8]);
const eightExtended = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 131072, extendedContext: true });
assert.equal(eightExtended.config.n_ctx, 12288);
assert.equal(eightExtended.memoryLimits.extendedContextApplied, true);
assert.deepEqual(
  { cache_type_k: eight.config.cache_type_k, cache_type_v: eight.config.cache_type_v, flash_attn: eight.config.flash_attn },
  KV_CACHE_CONFIG
);

const unknown = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: null, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([unknown.config.n_ctx, unknown.config.n_batch, unknown.config.n_threads], [2048, 64, 2]);
const unknownPerformance = buildPerformanceConfig({ profile: "performance", cores: 8, memory: null, multithreadingAvailable: true, modelContextLength: 131072 });
assert.equal(unknownPerformance.config.n_threads, 2);
const unknownWithoutIsolation = buildPerformanceConfig({ profile: "performance", cores: 8, memory: null, multithreadingAvailable: false, modelContextLength: 131072 });
assert.equal(unknownWithoutIsolation.config.n_threads, 1);

const gemmaBalancedOneThread = buildPerformanceConfig({ profile: "balanced", cores: 2, memory: 8, multithreadingAvailable: true, modelContextLength: 262144 });
assert.equal(gemmaBalancedOneThread.config.n_threads, 1);
assert.match(getModelLoadBlockReason("gemma-4-12B-it-Q4_0.gguf", gemmaBalancedOneThread), /Performance mode/);
const gemmaWithoutIsolation = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 8, multithreadingAvailable: false, modelContextLength: 262144 });
assert.match(getModelLoadBlockReason("gemma-4-12B-it-Q4_0.gguf", gemmaWithoutIsolation), /[Cc]ross-origin isolation and SharedArrayBuffer/);
assert.match(getModelLoadBlockReason({ name: "renamed-model.gguf", identity: "gemma-4-12B-it", architecture: "gemma4" }, gemmaWithoutIsolation), /Gemma 4 12B requires WebAssembly multi-threading/);
const gemmaReady = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 262144 });
assert.ok(gemmaReady.config.n_threads > 1);
assert.equal(getModelLoadBlockReason("gemma-4-12B-it-Q4_0.gguf", gemmaReady), null);
assert.equal(getModelLoadBlockReason("MiniCPM5-1B-Q4_K_M.gguf", gemmaBalancedOneThread), null);
const unknownExtended = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: null, multithreadingAvailable: true, modelContextLength: 131072, extendedContext: true });
assert.equal(unknownExtended.config.n_ctx, 2048);
assert.equal(unknownExtended.memoryLimits.extendedContextApplied, false);

const sixteen = buildPerformanceConfig({ profile: "performance", cores: 16, memory: 16, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([sixteen.config.n_ctx, sixteen.config.n_batch, sixteen.config.n_ubatch, sixteen.config.n_threads], [32768, 512, 256, 16]);
const thirtyTwo = buildPerformanceConfig({ profile: "performance", cores: 16, memory: 32, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([thirtyTwo.config.n_ctx, thirtyTwo.config.n_batch, thirtyTwo.config.n_ubatch, thirtyTwo.config.n_threads], [65536, 512, 256, 16]);

// Model file size must not impose a separate runtime cap.
const largeOnFourGB = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 262144, recommendedBatch: 256, modelSizeBytes: 7220000000 });
const ordinaryOnFourGB = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 262144, recommendedBatch: 256 });
assert.deepEqual(largeOnFourGB.config, ordinaryOnFourGB.config);
const largeOnEightGB = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 262144, recommendedBatch: 256, modelSizeBytes: 7220000000 });
assert.deepEqual(largeOnEightGB.config, { ...eight.config, n_ctx: 8192 });
assert.equal(getModelMemoryWarning(7220000000, 32), null);
assert.ok(getModelMemoryWarning(7220000000, 16)?.includes("approximate 16 GB"));
assert.ok(getModelMemoryWarning(7220000000, 4)?.includes("approximate 4 GB"));
assert.equal(getModelMemoryWarning(350000000, 4), null);
assert.ok(getModelMemoryWarning(7220000000, null)?.includes("does not provide a RAM estimate"));

const bytes = makeGguf([["general.name", 8, "gemma-4-12B-it"], ["general.architecture", 8, "gemma4"], ["gemma4.context_length", 4, 262144]]);
const meta = await inspectGgufMetadata(asFile(bytes));
assert.match(meta.identity, /gemma-4-12B-it/i);
assert.equal(meta.architecture, "gemma4");
assert.equal(meta.contextLength, 262144);
assert.equal(meta.truncated, false);
assert.equal((await inspectGgufMetadata(asFile(bytes.slice(0, 30)))).truncated, true);

const pieces = [];
const stream = (async function* () {
  yield { choices: [{ delta: { content: "Jimmy " } }] };
  yield { choices: [{ delta: { content: "works." } }] };
  yield { choices: [{ delta: {}, finish_reason: "length" }], usage: { completion_tokens: 12, completion_tokens_details: { reasoning_tokens: 3 } } };
})();
const full = await collectChatStream(stream, { onChunk: x => pieces.push(x) });
assert.equal(full.reply, "Jimmy works.");
assert.deepEqual(pieces, ["Jimmy ", "works."]);
assert.equal(full.finishReason, "length");
assert.equal(full.usage.completionTokens, 12);
assert.equal(full.usage.reasoningTokens, 3);

const controller = new AbortController();
let resolveChunk;
const got = new Promise(resolve => { resolveChunk = resolve; });
const interrupted = (async function* () {
  const abort = new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true }));
  yield { choices: [{ delta: { content: "partial output" } }] };
  await abort;
})();
const pending = collectChatStream(interrupted, { signal: controller.signal, onChunk: resolveChunk });
await got;
controller.abort();
const partial = await pending;
assert.equal(partial.reply, "partial output");
assert.equal(partial.stopped, true);

const brokenStream = (async function* () {
  yield { choices: [{ delta: { content: "partial before failure" } }] };
  throw new Error("worker disconnected");
})();
await assert.rejects(
  collectChatStream(brokenStream),
  error => error.partialReply === "partial before failure"
);
const continuationError = new Error("continuation worker disconnected");
continuationError.partialReply = "second part";
const preservedContinuationError = preservePartialReply(continuationError, "first part ");
assert.equal(preservedContinuationError.partialReply, "first part second part");
const errorWithoutStreamText = preservePartialReply(new Error("worker disconnected"), "already generated");
assert.equal(errorWithoutStreamText.partialReply, "already generated");

const batches = [];
const batcher = createStreamBatcher({ onBatch: x => batches.push(x), characterLimit: 3, schedule: () => 1, cancel: () => {} });
batcher.push("ab");
assert.deepEqual(batches, []);
batcher.push("c");
assert.deepEqual(batches, ["abc"]);
batcher.push("d");
batcher.flush();
assert.deepEqual(batches, ["abc", "d"]);
batcher.push("x");
batcher.clear();
assert.deepEqual(batches, ["abc", "d"]);

const source = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
assert.ok(source.includes('setStatus(engine ? "Ready · generation error" : "Model unavailable", engine ? "connected" : "offline")'));
assert.ok(source.includes("collectChatStream") && source.includes("createStreamBatcher"));
assert.ok(source.includes("getModelLoadBlockReason") && source.includes("Multi-threading required"), "Gemma must be blocked with a clear multi-threading explanation when only one CPU thread is configured.");
assert.ok(source.includes("preservePartialReply") && source.includes("error?.partialReply"), "Unexpected stream failures must preserve generated partial text.");
assert.ok(source.includes("applyModelGenerationPreset(selectedModel);"));
assert.ok(source.indexOf("applyModelGenerationPreset(selectedModel);") < source.indexOf("const performance = getPerformanceConfig();"));
assert.ok(!source.includes("responseLevel"), "Gemstone selection must not control response limits");
assert.ok(source.includes("const SAFE_DIAGNOSTIC_KEYS = new Set("), "Diagnostics must use an explicit field allowlist");
assert.ok(source.includes('"cache_type_k", "cache_type_v", "flash_attn"'), "Diagnostics may expose only the explicit KV-cache configuration fields");
const diagnosticAllowlistStart = source.indexOf("const SAFE_DIAGNOSTIC_KEYS = new Set(");
const diagnosticAllowlistEnd = source.indexOf("]);", diagnosticAllowlistStart);
const diagnosticAllowlist = source.slice(diagnosticAllowlistStart, diagnosticAllowlistEnd);
assert.ok(!/secureContext|crossOriginIsolated|sharedArrayBufferAvailable|webGPUApiAvailable|requestedCpuThreads|runtimeConfig|n_threads|deviceMemory|hardwareConcurrency/.test(diagnosticAllowlist), "Diagnostics must not collect browser capability or device/runtime configuration details");
assert.ok(!source.includes('addDiagnostic("Environment"') && !source.includes('addDiagnostic("Performance profile and runtime configuration"'), "Startup diagnostics must not record device environment or CPU configuration");
assert.ok(source.includes("async function reviewCodingOutput(originalRequest, generatedReply, conversationHistory, signal, issues)"), "Targeted Coding correction must receive prior conversation context and concrete issues.");
assert.ok(source.includes("shouldRunAiCorrection(initialReport)") && source.includes("inspectHtmlInSandbox") && source.includes("isCorrectionAcceptable(initialReport, correctedReport)"), "Coding review must run fast checks first, execute HTML in the sandbox, and verify any correction.");
assert.ok(source.includes("Fixing detected issues…") && source.includes("Verifying correction…"), "Coding review must expose the correction and verification stages.");
assert.ok(source.includes("messages: [codingSystemPrompt, ...priorContext, { role: \"user\", content: reviewPrompt }]"), "Automatic Coding review must keep prior turns separate so prompt budgeting can preserve recent context");
assert.ok(source.includes("text, originalReply, recentMessages, generationController.signal, initialReport.blockingIssues"), "Automatic Coding correction must include active conversation history and the concrete issue list.");
assert.ok(source.includes("reply = originalReply;") && source.includes("The correction did not pass the checks; the original response was kept."), "A failed or unverified correction must preserve the original generated code and disclose the failure.");
assert.ok(source.includes("function addHtmlPreviewControls") && source.includes("mountHtmlPreview"), "Generated HTML must have an explicit isolated preview control.");
assert.ok(source.includes("disposeHtmlPreview(previewFrame)"), "Closing or restarting a preview must release its sandbox resources.");
assert.ok(source.includes("const SAFE_DIAGNOSTIC_TEXT = new Set("), "Diagnostic status text must use an explicit safe-string allowlist");
assert.ok(source.includes('if (typeof value === "number" || typeof value === "boolean")'), "Diagnostic strings must not be copied verbatim");
assert.ok(source.includes('return "Error (details withheld)"'), "Diagnostic errors must not expose arbitrary error messages");
assert.ok(source.includes('debug: () => addDiagnostic("Wllama debug event")'), "Wllama logger arguments must not be forwarded");
assert.ok(source.includes('window.addEventListener("error", () => addDiagnostic("Browser error", "Details withheld"))'), "Browser error text must not enter diagnostics");
assert.ok(!source.includes("Select a lower response tier"), "Prompt-budget guidance must not reference removed response tiers");
const appHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
assert.ok(appHtml.includes("memory-override-enabled") && appHtml.includes("memory-override-gb"), "Manual installed-RAM override controls are missing.");
assert.ok(source.includes("memoryOverrideEnabled") && source.includes("memoryOverrideGB"), "Manual installed-RAM override is not connected to runtime detection.");
assert.ok(appHtml.includes('http-equiv="Content-Security-Policy"'), "The app must ship a Content Security Policy");
assert.ok(appHtml.includes("Downloads share your IP and selected model with the provider. Chats stay local.") &&
  appHtml.includes('class="model-download-disclosure"'), "External model-download privacy must be disclosed beside the download controls");

const realModelScript = await readFile(new URL("./verify-real-model-browser.mjs", import.meta.url), "utf8");
assert.ok(realModelScript.includes("throw new Error(") && realModelScript.includes("Functional code-generation benchmark failed ("), "Real-model code-generation failures must fail the inference workflow.");
assert.ok(!realModelScript.includes("::warning::Code-generation quality benchmark incomplete"), "Real-model code-generation failures must not be downgraded to warnings.");

console.log("Runtime safety tests passed.");


const workspaceHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
const mainSource = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const workspaceStyles = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
assert.ok(workspaceHtml.includes('id="chat-tab"') && workspaceHtml.includes('id="coding-tab"') &&
  workspaceHtml.includes('id="chat-workspace"') && workspaceHtml.includes('id="coding-workspace"'),
  "Separate Chat and Coding workspaces are missing.");
assert.ok(workspaceHtml.includes('id="coding-auto-continue"') && workspaceHtml.includes('id="coding-auto-review"') &&
  workspaceHtml.includes('id="generation-reasoning"') && workspaceHtml.includes('id="extended-context-toggle"'),
  "Coding automation, reasoning, or extended-context controls are missing.");
assert.ok(mainSource.includes("codingConversation") && mainSource.includes("getModelChatTemplateKwargs") &&
  mainSource.includes("finishReason") && mainSource.includes("codingSettings.autoContinue") &&
  mainSource.includes("inferred_length") && mainSource.includes("request.generatedTokens >="),
  "Separate coding history, model reasoning, or token-aware continuation is missing.");
assert.ok(workspaceStyles.includes(".workspace-tabs") && workspaceStyles.includes(".coding-workspace"));
