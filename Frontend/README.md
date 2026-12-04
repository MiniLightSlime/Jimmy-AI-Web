# Jimmy browser frontend

This directory contains the complete public source for Jimmy's browser application and its build tooling.

- Wllama 4.0.0 runs GGUF models locally through WebAssembly.
- The PWA caches its application shell and runtime after the first successful online visit. Model weights are separate downloads and are never uploaded by the app.
- The welcome screen provides Hugging Face and GitHub mirror menus for four models, sorted from smallest to largest.
- Jimmy reads GGUF metadata to identify model families and native context length. OpenCoder's 4,096-token context is limited to the Sapphire response tier (2,048 output tokens), even if the downloaded file is renamed. The original filename is only a fallback when metadata is unavailable.
- Resource ceilings are applied in Conservative, Balanced, and Performance modes. The browser's memory estimate is approximate; unknown estimates use safe defaults. Large model files on lower-memory devices receive stricter context/batch limits and a pre-load warning.
- WebGPU is optional. If GPU initialization fails, Jimmy shuts down that attempt and retries in CPU-only mode.

## Development

Requirements: Node.js 22 and npm. Run npm ci, npm run patch:wllama-worker, and npm run dev from this directory.

Run npm run verify:runtime-safety for memory, GGUF metadata, streaming cancellation, partial-response, and batching tests. npm run build runs prompt and runtime-safety checks automatically.

The GitHub Actions workflows prepare the WebAssembly runtime, license notices, and app artwork before building and verifying the PWA or standalone package. Build and publish Jimmy GitHub Pages site synchronizes the verified PWA build to the public repository root for branch-based Pages deployment.

The browser smoke tests use deliberately truncated GGUF files to verify Wllama worker startup and runtime behavior; they do not measure full model quality or device-specific performance. A manual real-model workflow checks that selected models load and return non-empty output.

Model weights are not included in the application site. See Model/README.md for upstream revisions, hashes, and model licenses.
