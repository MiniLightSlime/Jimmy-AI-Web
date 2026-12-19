import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DEFAULT_CONTEXT_SIZE, MAX_CONTEXT_SIZE, buildPerformanceConfig, getModelMemoryWarning, getModelRuntimeConfig, getModelLoadBlockReason, KV_CACHE_CONFIG } from "../src/runtime-config.js";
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

assert.equal(DEFAULT_CONTEXT_SIZE, 4096);
assert.equal(MAX_CONTEXT_SIZE, 4096);
assert.deepEqual(getModelRuntimeConfig(32768), { n_ctx: 4096, n_batch: 256 });
assert.deepEqual(getModelRuntimeConfig(131072, 128), { n_ctx: 4096, n_batch: 128 });
assert.deepEqual(getModelRuntimeConfig(2048), { n_ctx: 2048, n_batch: 256 });
assert.deepEqual(getModelRuntimeConfig(null), { n_ctx: 4096, n_batch: 256 });
assert.deepEqual(getModelRuntimeConfig(32768, 256, 2048), { n_ctx: 2048, n_batch: 256 });
assert.deepEqual(getModelRuntimeConfig(1024, 256, 4096), { n_ctx: 1024, n_batch: 256 },
  "A model's native context length must remain an upper bound on the selected target.");
assert.deepEqual(KV_CACHE_CONFIG, { cache_type_k: "q8_0", cache_type_v: "q8_0", flash_attn: true });

const selectedContext = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 32768, contextTarget: 4096 });
const reducedContext = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 32768, contextTarget: 2048 });
assert.equal(reducedContext.config.n_ctx, 2048);
const reducedBatch = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 32768, batchTarget: 64 });
assert.equal(reducedBatch.config.n_batch, 64);
const clampedBatch = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 32768, batchTarget: 256 });
assert.equal(clampedBatch.config.n_batch, 64, "The device memory safety limit must override a larger user batch target.");
assert.equal(selectedContext.config.n_ctx, 4096,
  "The selected context target should be applied without exceeding the shared maximum.");
const fourB = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 32768 });
const fourP = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 131072 });
const conservative = buildPerformanceConfig({ profile: "conservative", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([fourB.config.n_ctx, fourB.config.n_batch, fourB.config.n_ubatch, fourB.config.n_threads], [4096, 64, 32, 2]);
assert.deepEqual([fourP.config.n_ctx, fourP.config.n_batch, fourP.config.n_ubatch, fourP.config.n_threads], [4096, 64, 32, 2]);
assert.deepEqual([conservative.config.n_ctx, conservative.config.n_batch, conservative.config.n_ubatch, conservative.config.n_threads], [4096, 128, 64, 2],
  "Conservative mode must retain the same shared context as other performance modes.");

const eight = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([eight.config.n_ctx, eight.config.n_batch, eight.config.n_ubatch, eight.config.n_threads], [4096, 256, 128, 8]);
assert.deepEqual(
  { cache_type_k: eight.config.cache_type_k, cache_type_v: eight.config.cache_type_v, flash_attn: eight.config.flash_attn },
  KV_CACHE_CONFIG
);

const unknown = buildPerformanceConfig({ profile: "balanced", cores: 8, memory: null, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([unknown.config.n_ctx, unknown.config.n_batch, unknown.config.n_threads], [4096, 64, 2]);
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
const sixteen = buildPerformanceConfig({ profile: "performance", cores: 16, memory: 16, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([sixteen.config.n_ctx, sixteen.config.n_batch, sixteen.config.n_ubatch, sixteen.config.n_threads], [4096, 512, 256, 16]);
const thirtyTwo = buildPerformanceConfig({ profile: "performance", cores: 16, memory: 32, multithreadingAvailable: true, modelContextLength: 131072 });
assert.deepEqual([thirtyTwo.config.n_ctx, thirtyTwo.config.n_batch, thirtyTwo.config.n_ubatch, thirtyTwo.config.n_threads], [4096, 512, 256, 16]);

// Model file size must not impose a separate runtime cap.
const largeOnFourGB = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 262144, recommendedBatch: 256, modelSizeBytes: 7220000000 });
const ordinaryOnFourGB = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 4, multithreadingAvailable: true, modelContextLength: 262144, recommendedBatch: 256 });
assert.deepEqual(largeOnFourGB.config, ordinaryOnFourGB.config);
const largeOnEightGB = buildPerformanceConfig({ profile: "performance", cores: 8, memory: 8, multithreadingAvailable: true, modelContextLength: 262144, recommendedBatch: 256, modelSizeBytes: 7220000000 });
assert.deepEqual(largeOnEightGB.config, eight.config);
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

const unsupportedType = makeGguf([["general.architecture", 13, 0]]);
assert.equal((await inspectGgufMetadata(asFile(unsupportedType))).truncated, true,
  "Unknown GGUF metadata types must fail closed without throwing into model selection.");

const excessiveEntries = new Uint8Array([
  ...new TextEncoder().encode("GGUF"), ...u32(3), ...u64(0), ...u64(100001)
]);
assert.equal((await inspectGgufMetadata(asFile(excessiveEntries))).truncated, true,
  "GGUF metadata entry counts above the parser limit must be rejected.");

let metadataReadEnd = null;
const boundedMetadataFile = {
  size: 20 * 1024 * 1024,
  slice(start, end) {
    assert.equal(start, 0);
    metadataReadEnd = end;
    return new Blob([bytes]);
  }
};
const boundedMetadata = await inspectGgufMetadata(boundedMetadataFile);
assert.equal(metadataReadEnd, 2 * 1024 * 1024,
  "GGUF metadata inspection must never read beyond its 2 MiB metadata budget.");
assert.equal(boundedMetadata.contextLength, 262144);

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

const sourceFiles = await Promise.all([
  "main.js",
  "model-session-controller.js",
  "workspace-submission-controller.js",
  "coding-review.js",
  "coding-agent-loop.js"
].map(file => readFile(new URL("../src/" + file, import.meta.url), "utf8")));
const source = sourceFiles.join("\\n");
const [indexHtml, styles, savedChatController] = await Promise.all([
  readFile(new URL("../index.html", import.meta.url), "utf8"),
  readFile(new URL("../src/styles.css", import.meta.url), "utf8"),
  readFile(new URL("../src/saved-chat-controller.js", import.meta.url), "utf8")
]);
const modelToolbarPosition = indexHtml.indexOf('class="model-toolbar"');
const welcomePosition = indexHtml.indexOf('id="welcome"');
assert.ok(modelToolbarPosition >= 0 && modelToolbarPosition < welcomePosition,
  "Model loading and download controls must remain outside the welcome panel so they survive a conversation.");
for (const controlId of ["model-picker", "load-model", "change-model", "model-note", "load-progress"]) {
  assert.ok(indexHtml.includes('id="' + controlId + '"'), "Persistent model toolbar is missing " + controlId);
}
assert.doesNotMatch(indexHtml, /id="messages" aria-live=/,
  "The entire streaming transcript must not be announced as a live region.");
assert.doesNotMatch(indexHtml, /id="coding-messages" aria-live=/,
  "The Coding transcript must not be announced on every streamed update.");
assert.match(source, /function updateGenerationControlAvailability\(\)/);
assert.doesNotMatch(source, /function updateCodingControlAvailability\(\)/,
  "The retired Coding options controls must not remain in the application.");
assert.match(source, /const shouldCountForContinuation = mode === "coding" && !streamResult\.finishReason/);
assert.match(source, /const generatedTokens = Number\.isFinite\(streamResult\.usage\?\.completionTokens\)\s*\? streamResult\.usage\.completionTokens\s*:\s*Number\.isFinite\(streamResult\.timings\?\.predicted_n\)\s*\? streamResult\.timings\.predicted_n\s*:\s*shouldCountForContinuation \? outputTokensEstimated : null/,
  "Opt-in diagnostics must not turn a natural stop into an automatic continuation based only on the visible-text estimate.");
assert.match(source, /const defaultWasm = await inspectWasm\("Default WebAssembly"/);
assert.ok(!/Promise\.all\(\[\s*inspectWasm/.test(source),
  "WASM preflight must not download both large builds when the default build passes.");
assert.match(savedChatController, /changedMessageIndex/);
assert.match(savedChatController, /upsertSavedChatListItem/);
assert.match(savedChatController, /ui\.scroll\.scrollToBottom\("auto"\)/);
assert.ok(styles.includes("@media (prefers-reduced-motion: reduce)"),
  "Reduced-motion accessibility support must remain available.");

assert.ok(source.includes('setStatus(getEngine() ? "Ready · generation error" : "Model unavailable", getEngine() ? "connected" : "offline")'));
assert.ok(source.includes("collectChatStream") && source.includes("createStreamBatcher"));
assert.ok(source.includes("getModelLoadBlockReason") && source.includes("Multi-threading required"), "Gemma must be blocked with a clear multi-threading explanation when only one CPU thread is configured.");
assert.ok(source.includes("preservePartialReply") && source.includes("error?.partialReply"), "Unexpected stream failures must preserve generated partial text.");
assert.ok(source.includes("applyModelGenerationPreset(getSelectedModel());"));
assert.ok(source.indexOf("applyModelGenerationPreset(getSelectedModel());") < source.indexOf("const performance = getPerformanceConfig();"));
assert.ok(!source.includes("responseLevel"), "Gemstone selection must not control response limits");
assert.ok(source.includes("const SAFE_DIAGNOSTIC_KEYS = new Set("), "Diagnostics must use an explicit field allowlist");
assert.ok(source.includes('"cache_type_k", "cache_type_v", "flash_attn"'), "Diagnostics may expose only the explicit KV-cache configuration fields");
const diagnosticAllowlistStart = source.indexOf("const SAFE_DIAGNOSTIC_KEYS = new Set(");
const diagnosticAllowlistEnd = source.indexOf("]);", diagnosticAllowlistStart);
const diagnosticAllowlist = source.slice(diagnosticAllowlistStart, diagnosticAllowlistEnd);
assert.ok(!/secureContext|crossOriginIsolated|sharedArrayBufferAvailable|webGPUApiAvailable|requestedCpuThreads|runtimeConfig|n_threads|deviceMemory|hardwareConcurrency/.test(diagnosticAllowlist), "Diagnostics must not collect browser capability or device/runtime configuration details");
assert.ok(!source.includes('addDiagnostic("Environment"') && !source.includes('addDiagnostic("Performance profile and runtime configuration"'), "Startup diagnostics must not record device environment or CPU configuration");
assert.ok(source.includes('async function reviewCodingOutput(originalRequest, generatedReply, conversationHistory, signal, reviewContext = "Automated review requested.", reviewMode = "full", settingsSnapshot = null)'), "Coding review must receive prior conversation context, an explicit review mode, and the active request settings snapshot");
const codingReviewSource = sourceFiles.find((_, index) => index === 3);
assert.ok(source.includes("buildCodingReviewRequest"), "The review pipeline must use the dedicated compact review builder.");
assert.ok(codingReviewSource.includes('reviewMode === "correction"') &&
  codingReviewSource.includes('reviewMode === "requirements"') &&
  codingReviewSource.includes('reviewMode === "full"'),
  "Targeted sandbox correction, mandatory requirements review, and optional full review must remain distinct.");
assert.ok(codingReviewSource.includes('reasoningMode: "direct"') &&
  codingReviewSource.includes("temperature: 0.2"),
  "The review stage must use direct template mode and deterministic sampling without changing initial generation settings.");
assert.ok(source.includes("const shouldRunAiReview = workflowProfile.aiReview || codingSettingsSnapshot.fullReview === true") &&
  source.includes("maxRepairAttempts: repairBudget") &&
  source.includes("runCodingAgentLoop") &&
  source.includes("verifyImplementation") &&
  source.includes("hasRuntimeErrors") &&
  source.includes("isSandboxInconclusive"),
  "Every code response must enter the iterative review, repair, and re-verification loop, while infrastructure failures remain distinct from runtime errors");
assert.ok(codingReviewSource.includes("compactPriorRequirements") &&
  codingReviewSource.includes('message?.role === "user"') &&
  codingReviewSource.includes(".slice(-2)"),
  "Automatic Coding review must retain only a small amount of prior user requirements, not prior assistant code.");
assert.ok(source.includes("messageContent, code, recentMessages, generationController.signal"), "Each review round must include the active request and current candidate code with conversation history.");
assert.ok(source.includes('getWorkspaceTranscript(mode).push({ role: "user", content: visibleText })') &&
  source.includes('getWorkspaceTranscript(mode).push({ role: "assistant", content: completedReply })') &&
  source.includes("saveWorkspaceTranscript(mode);") && source.includes("restoreSavedChatWorkspaces();"),
  "Chat and Coding transcripts must save automatically and restore from local storage.");
assert.ok(codingReviewSource.includes('"Latest user request:') &&
  codingReviewSource.includes('"Implementation to audit:') &&
  codingReviewSource.includes("Audit every requested feature against the implementation") &&
  codingReviewSource.includes("no external libraries, packages, CDNs"),
  "Automatic Coding review must verify requested features and enforce the no-external-dependency policy.");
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


console.log("Runtime safety tests passed.");


const workspaceHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
const mainSource = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const codingSettingsSource = await readFile(new URL("../src/settings-storage.js", import.meta.url), "utf8");
const generationDiagnostics = await readFile(new URL("../src/generation-diagnostics.js", import.meta.url), "utf8");
const baseStyles = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
const workspaceStyles = await readFile(new URL("../src/workspace.css", import.meta.url), "utf8");
const runtimeSource = mainSource + "\\n" + generationDiagnostics;
const combinedStyles = baseStyles + "\\n" + workspaceStyles;
assert.ok(workspaceHtml.includes('id="chat-tab"') && workspaceHtml.includes('id="coding-tab"') &&
  workspaceHtml.includes('id="chat-workspace"') && workspaceHtml.includes('id="coding-workspace"'),
  "Separate Chat and Coding workspaces are missing.");
assert.doesNotMatch(workspaceHtml, /id="coding-auto-continue"|id="coding-auto-fix"|id="coding-full-review"/,
  "The legacy Coding Options controls must be removed from the workspace.");
assert.ok(workspaceHtml.includes('id="generation-reasoning"') &&
  workspaceHtml.includes('id="context-target"') &&
  workspaceHtml.includes('id="batch-target"') &&
  workspaceHtml.includes("Jimmy applies your targets within model and device safety limits.") &&
  !workspaceHtml.includes('id="extended-context-toggle"'),
  "Model reasoning or the configurable, safety-bounded runtime controls are missing.");
assert.ok(mainSource.includes("codingConversation") && mainSource.includes("getModelChatTemplateKwargs") &&
  runtimeSource.includes("finishReason") && codingSettingsSource.includes("autoContinue: true") &&
  mainSource.includes("maxContinuations: MAX_AUTO_CONTINUATIONS") &&
  generationDiagnostics.includes("inferred_length") && generationDiagnostics.includes("request.generatedTokens >="),
  "Separate coding history, model reasoning, or token-aware continuation is missing.");
assert.ok(combinedStyles.includes(".workspace-tabs") && combinedStyles.includes(".coding-workspace"));
