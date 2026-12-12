# Jimmy AI

Jimmy is a local-first AI assistant that runs GGUF language models in the browser using Wllama and WebAssembly.

**This is now the public source repository and the GitHub Pages distribution repository.** It contains the frontend source, build scripts, tests, documentation, license, and the compiled app served from the repository root. The internal privacy-audit document and private development history are not included.

## Browser app

Jimmy runs locally in a supported browser. Model weights are separate downloads; users choose a downloaded GGUF file through the browser's file picker. The file is read locally and is not uploaded by Jimmy.

Available models, smallest to largest:

- LFM2.5-350M QAD Q4_0 — about 219 MB
- MiniCPM5-1B Q4_K_M — about 688 MB
- LFM2.5-1.2B-Thinking Q4_K_M — about 731 MB
- Gemma 4 12B IT Q4_0 — about 7.22 GB (PC recommended; Hugging Face only)

Hugging Face is the upstream source. GitHub Release assets mirror the three smaller models; Gemma 4 12B is downloaded from Hugging Face only. See Model/README.md for pinned revisions, checksums, and license information.

Gemstone themes are Quartz, Amethyst, Sapphire, Topaz, Emerald, and Ruby; they control appearance only and default to Amethyst. Each supported model automatically receives its own sampling preset, native context metadata, and supported reasoning configuration. For consistent testing, Jimmy currently uses a fixed 4,096-token runtime context across all models and performance modes (or a lower native limit if a model supports less). Reply length is calculated for every prompt from the remaining context after prompt tokenization and a safety reserve; there is no fixed output-token cap. Memory profiles adjust batch, microbatch, and worker limits rather than changing context size.

Jimmy has separate Chat and Coding tabs with independent histories. Conversations are automatically saved in browser storage, restored after reload, and can be reopened or deleted from the Saved chats list. Chat text stays on the device; attached file contents are not saved. Coding uses a dedicated code-focused prompt, a separate creativity setting, optional continuation when the runtime reports an output-length stop or token counts show the response used its allowance, and an optional model-based review/repair pass. The review pass does not execute or test generated code. Opt-in local diagnostics can show prompt/output token counts, available reply allowance, context size, stop reason, and reasoning-token counts when the runtime reports them; diagnostic values stay in the page and are not sent automatically.

## Memory and performance

Jimmy keeps the runtime context fixed at 4,096 tokens for consistent testing (or uses a lower native limit if a model supports less). The browser's navigator.deviceMemory value is a coarse, rounded estimate of total device memory, not free RAM. When unavailable, Jimmy uses conservative batch and thread limits. Devices reporting 4 GB or less receive reduced batch, microbatch, and worker limits across all resource profiles; large model files receive a warning before loading. These limits reduce risk but cannot guarantee that a browser will have enough memory, because other tabs and operating-system processes also consume RAM.

All models use an 8-bit Q8_0 key/value (KV) cache with Flash Attention enabled. Compared with the default F16 cache, Q8_0 uses approximately half the KV-cache memory, with a small precision trade-off. This is an in-memory optimization, not disk-backed inference: model weights, the WebAssembly runtime, prompt buffers, and other allocations still occupy RAM. The 4,096-token context remains fixed while memory profiles adjust batch and thread settings.

Gemma 4 12B's native 256K-token context is read from GGUF metadata when available, but Jimmy currently allocates only 4,096 tokens for consistent testing. Its thinking mode and sampling settings are model-specific and independent of the selected gemstone appearance theme.

WebGPU is optional and disabled by default. If WebGPU initialization fails, Jimmy shuts down that attempt and retries in CPU-only mode. Multi-threaded WebAssembly requires cross-origin isolation and SharedArrayBuffer; the service worker supplies isolation headers for controlled navigation responses on GitHub Pages.

## Privacy

- Model inference and conversation processing happen in the browser; there is no hosted inference API.
- Jimmy can read the GGUF model selected by the user and files explicitly attached to a Chat or Coding message. Supported attachments include text and code files, CSV/TSV, JSON, XML, RTF, PDF, DOCX, and XLSX.
- Attached files are processed locally in the browser and are not uploaded. Extracted contents stay in page memory and are cleared when the page reloads.
- Coding review can run complete HTML documents in a sandboxed iframe. It blocks external resource loads, connection requests, form submissions, common link activation and meta-refresh navigation, and attempts to cancel/report self-navigation; CSP navigation blocking is browser-dependent, so this is not a hardened network boundary. It reports initial load-time runtime errors but does not simulate user interactions or prove correctness. Non-HTML snippets are reviewed but not executed, and long synchronous loops can still affect browser responsiveness.
- Jimmy cannot scan folders or access unattached files. Edited files are created as downloadable copies; the originals are never overwritten.
- There is no attachment-size cutoff. Large files display a warning, but browser memory and the model's context still limit how much can be processed in one request.
- PDF extraction is best-effort for common unencrypted PDFs with selectable text; scanned/image-only PDFs cannot be read because OCR is not included, and some PDF filters or font encodings may not be supported. PDF and DOCX exports rebuild document text and may not preserve the original layout or rich formatting; PDF output may replace characters outside Windows-1252; RTF exports rebuild plain text. XLSX edits rebuild the first worksheet from CSV, so its formulas and formatting may be lost; other sheets are retained.
- Chat and Coding transcripts automatically save in the browser's local storage and are restored after reload. They are not uploaded by Jimmy; clearing the browser's site data removes them. Attached file contents and file objects are not saved, although attachment filenames appear in the transcript.
- Diagnostics are opt-in, remain local to the page, and are not sent automatically. Copying diagnostics requires a confirmation prompt. An explicit allowlist limits diagnostic fields; arbitrary error messages, runtime logger text, conversation text, prompts, model contents, browser identity, and device identifiers are excluded.
- Downloading a model contacts the selected provider, which receives ordinary request metadata needed to deliver the file (such as IP address, request time, and requested model). Jimmy does not send the provider conversations or the selected local model.
- GitHub Pages and other static hosts may log ordinary website request metadata.

## Development

Requirements: Node.js 22.12 or newer and npm. Run these commands from the repository root:

```bash
cd Frontend
npm ci
npm run patch:wllama-worker
npm run prepare:runtime
npm run dev
```

`npm run prepare:runtime` copies the Wllama WebAssembly files into `Frontend/public` and downloads the third-party license notices. It requires an internet connection. Run it again after reinstalling dependencies or when updating Wllama.

Run `npm test` from `Frontend` for prompt, model-preset, runtime-safety, prompt-budget, chat-storage, sandbox, file-attachment, and real-inference-script checks. This does not load real model weights or run the manual inference benchmark. `npm run build` also runs the safety, sandbox, and file-attachment checks automatically.

For a PWA build, install ImageMagick, then run `npm run generate:icons`, `npm run build`, `node scripts/create-pwa-site.mjs`, and `node scripts/verify-pwa-site.mjs` from `Frontend`. For the standalone package, run `npm run build`, `node scripts/make-standalone.mjs`, and `npm run verify:standalone`. Run the package workflows from a fresh build when producing each package.

The runtime-safety tests cover memory ceilings, large-model warnings, GGUF metadata detection, stream cancellation, partial-response retention, and stream batching. Browser workflows verify the PWA and standalone packages. Real-model inference checks are available as a manual GitHub Actions workflow for all four models; they check instruction following and arithmetic, then structurally score and sandbox-execute generated HTML when it meets the basic requirements. Code-quality shortfalls are reported as warnings because model capability varies; these smoke tests do not replace human review.

## Build and publishing

- Build and publish Jimmy GitHub Pages site rebuilds the app from Frontend, runs verification, and synchronizes the generated static site into the repository root. GitHub Pages continues to deploy from main / (root).
- Package Jimmy PWA for GitHub Pages creates a versioned installable PWA archive.
- Package Jimmy Standalone creates a single-file HTML package.
- Package Jimmy AI Web release packages the current static app together with the public source tree and publishes the version from CHANGELOG.md.

The root static files are generated output. Make application changes in Frontend; do not edit the compiled root bundle directly.

## License

Jimmy's project source is licensed under GNU GPL v3.0; see LICENSE. Wllama, llama.cpp, downloaded model weights, and other third-party components have separate licenses. Their notices are retained with the distribution.

Model context windows, recommended generation settings, and Chromebook runtime limits are documented in [Frontend/MODEL-GUIDANCE.md](Frontend/MODEL-GUIDANCE.md).
