# Jimmy browser frontend

This directory contains the complete public source for Jimmy's browser application and its build tooling.

- Wllama 4.0.0 runs GGUF models locally through WebAssembly.
- The PWA caches its application shell and runtime after the first successful online visit. Model weights are separate downloads and are never uploaded by the app.
- The welcome screen provides Hugging Face and GitHub mirror menus for six models, sorted from smallest to largest.
- Jimmy reads GGUF metadata to identify model families and native context length. OpenCoder's native 4,096-token context is detected from GGUF metadata when available; model-specific sampling presets are applied independently of gemstone themes. Reply length is calculated for each prompt from the active runtime context after prompt tokenization and the chat-template safety reserve. Gemstone themes are appearance-only (Quartz, Amethyst, Sapphire, Topaz, Emerald, Ruby), with Amethyst as the default. The original filename is only a fallback when metadata is unavailable.
- Resource ceilings are applied in Conservative, Balanced, and Performance modes. The browser's memory estimate is approximate; unknown estimates use safe defaults. Large model files on lower-memory devices receive stricter context/batch limits and a pre-load warning.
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

Run `npm test` for the prompt, model-preset, runtime-safety, and prompt-budget checks plus a syntax check of the manual real-model inference script. It does not run real model inference or verify a generated standalone package. `npm run build` runs prompt, runtime-safety, and prompt-budget checks automatically.

To build and verify a standalone package after building the app, run:

```bash
npm run build
node scripts/make-standalone.mjs
npm run verify:standalone
```

To build a PWA site, install ImageMagick and run `npm run generate:icons`, `npm run build`, `node scripts/create-pwa-site.mjs`, and `node scripts/verify-pwa-site.mjs`. Start from a fresh build when switching between the standalone and PWA package targets.

The GitHub Actions workflows prepare the WebAssembly runtime, license notices, and app artwork before building and verifying the PWA or standalone package. Build and publish Jimmy GitHub Pages site synchronizes the verified PWA build to the public repository root for branch-based Pages deployment.

The browser smoke tests use deliberately truncated GGUF files to verify Wllama worker startup and runtime behavior; they do not measure full model quality or device-specific performance. A manual real-model workflow covers all six model choices, checks instruction following and arithmetic, and structurally scores then sandbox-executes generated HTML when it meets basic requirements. Incomplete code-generation results are reported as warnings because capability differs by model; these smoke tests do not replace human quality review.

Model weights are not included in the application site. See Model/README.md for upstream revisions, hashes, and model licenses.

## Release versioning

Automatic Pages builds keep the current package version when its base release already exists; they do not create maintenance patch tags automatically. A new base release is created when the package version is deliberately advanced. Maintenance patch releases require a manual workflow dispatch with an explicit patch tag and `allow_patch: true`, so ordinary merges can be collected and published together.
