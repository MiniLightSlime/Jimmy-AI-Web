# Jimmy browser frontend

This directory contains the complete public source for Jimmy's browser application and its build tooling.

- Wllama 4.0.0 runs GGUF models locally through WebAssembly.
- The PWA caches its application shell and runtime after the first successful online visit. Model weights are separate downloads and are never uploaded by the app.
- Chat and Coding conversations automatically save in browser local storage, remain on the device, and can be reopened or deleted from Saved chats. Attached file contents are not saved; attachment filenames are retained in the transcript.
- Chat and Coding accept local file attachments: text/code, CSV/TSV, JSON, XML, RTF, PDF, DOCX, and XLSX. File contents are extracted in the browser, passed to the local model, and never uploaded. Large files are accepted with a memory/context warning rather than a size cutoff.
- Coding review can run complete HTML documents in a sandboxed iframe. It blocks external resource loads, connection requests, form submissions, common link activation and meta-refresh navigation, and attempts to cancel/report self-navigation; CSP navigation blocking is browser-dependent, so this is not a hardened network boundary. It reports initial load-time runtime errors but does not simulate user interactions or prove correctness. Non-HTML snippets are reviewed but not executed, and long synchronous loops can still affect browser responsiveness.
- Jimmy can create downloadable edited copies. PDF and DOCX exports rebuild text and may lose original layout/formatting; PDF output may replace characters outside Windows-1252; RTF exports rebuild plain text; XLSX edits rebuild the first worksheet from CSV, so formulas and formatting may be lost; other sheets are retained. PDF extraction is best-effort for common unencrypted PDFs with selectable text; scanned/image-only PDFs cannot be read because OCR is not included, and some PDF filters or font encodings may not be supported.
- The welcome screen provides four Hugging Face model choices and GitHub mirrors for the three smaller models, sorted from smallest to largest. Gemma 4 12B is Hugging Face only.
- Jimmy reads GGUF metadata to identify model families and native context length. For consistent testing, every supported model currently uses a fixed 4,096-token runtime context (or a lower native limit if needed). Model-specific sampling and reasoning presets are independent of gemstone themes. Reply length is calculated for each prompt from the remaining runtime context after prompt tokenization and the chat-template safety reserve. Gemstone themes are appearance-only (Quartz, Amethyst, Sapphire, Topaz, Emerald, Ruby), with Amethyst as the default. The original filename is only a fallback when metadata is unavailable.
- Conservative, Balanced, and Performance modes keep the same runtime context while adjusting batch, microbatch, and CPU-thread limits. The browser's memory estimate is approximate; unknown estimates use safe defaults. Large model files on lower-memory devices receive stricter batch limits and a pre-load warning.
- WebGPU is optional. If GPU initialization fails, Jimmy shuts down that attempt and retries in CPU-only mode.

## Development

Requirements: Node.js 22.12 or newer and npm. Run these commands from this directory:

```bash
npm ci
npm run patch:wllama-worker
npm run prepare:runtime
npm run dev
```

`npm run prepare:runtime` copies the Wllama WebAssembly files into `public` and downloads the third-party license notices. It requires an internet connection and should be rerun after reinstalling dependencies or updating Wllama.

Run `npm test` for prompt, model-preset, runtime-safety, prompt-budget, chat-storage, browser-sandbox, and local file-attachment checks plus a syntax check of the manual real-model inference script. It does not run real model inference or verify a generated standalone package. `npm run build` runs the prompt, runtime-safety, sandbox, and file-attachment checks automatically.

To build and verify a standalone package after building the app, run:

```bash
npm run build
node scripts/make-standalone.mjs
npm run verify:standalone
```

To build a PWA site, install ImageMagick and run `npm run generate:icons`, `npm run build`, `node scripts/create-pwa-site.mjs`, and `node scripts/verify-pwa-site.mjs`. Start from a fresh build when switching between the standalone and PWA package targets.

The GitHub Actions workflows prepare the WebAssembly runtime, license notices, and app artwork before building and verifying the PWA or standalone package. Build and publish Jimmy GitHub Pages site synchronizes the verified PWA build to the public repository root for branch-based Pages deployment.

The browser smoke tests use deliberately truncated GGUF files to verify Wllama worker startup and runtime behavior; they do not measure full model quality or device-specific performance. A manual real-model workflow covers all four model choices, checks instruction following and arithmetic, and structurally scores then sandbox-executes generated HTML when it meets basic requirements. Gemma 4 uses a 16 GB browser-memory test profile. Incomplete code-generation results are reported as warnings because capability differs by model; these smoke tests do not replace human quality review.

Model weights are not included in the application site. See Model/README.md for upstream revisions, hashes, and model licenses.

## Release versioning

Use standard semantic versioning: PATCH for fixes (for example, `0.5.1`), MINOR for backward-compatible features (`0.6.0`), and MAJOR for breaking changes (`1.0.0`). Do not use `.patchN` suffixes for new releases.

Routine merges at the current version rebuild the site without creating a release. When a new version is deliberately set in `Frontend/package.json` and `Frontend/package-lock.json`, the next Pages build publishes that version and creates its matching GitHub Release. Add the dated changelog entry before advancing the version.
