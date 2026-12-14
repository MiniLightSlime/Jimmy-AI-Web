# Browser runtime and packaging

## Runtime

The browser frontend uses Wllama 4.0.0 to run llama.cpp through WebAssembly. CPU inference is the default; WebGPU is optional, and failed GPU initialization is shut down before a CPU-only retry.

The user selects a separate GGUF file through the browser's file picker. Jimmy does not scan the filesystem, access neighboring files, or upload the selected model.

## Memory safety and model metadata

Jimmy reads GGUF header metadata before loading. It uses model identity and native context metadata when available, so model-family capabilities and generation presets can be identified even if a filename changes. For consistent model testing, the runtime context is currently fixed at 4,096 tokens across all supported models and performance modes, unless a model's native context is lower. Gemstone themes are appearance-only and do not control output length. Filename matching is only a fallback when metadata is missing or incomplete.

Memory profiles adjust batch size, microbatch size, and worker count, but do not change the fixed runtime context. The browser's navigator.deviceMemory value is approximate total device memory, not free memory; when it is unavailable, Jimmy uses conservative batch and thread defaults. On lower-memory devices, very large model files trigger a warning and stricter batch limits. These safeguards reduce risk but cannot guarantee that a model will fit in the memory available to the browser.

## Installable web app

The PWA build contains the frontend, Wllama runtime, WebAssembly files, app icons, manifest, service worker, and applicable notices. It excludes model weights.

After the first successful online visit, the service worker caches the application shell and runtime for offline use. The user downloads and selects a model separately. Chat and Coding transcripts are automatically saved in browser local storage and restored after reload; they are not uploaded by Jimmy. Attached file contents are not persisted, and clearing browser site data removes saved chats.

GitHub Pages serves the root static app. The service worker restores COOP/COEP isolation headers on controlled navigation responses so supported browsers can use SharedArrayBuffer and threaded WebAssembly. On the first visit, allow the service worker to install and reload once; if cross-origin isolation is unavailable, Jimmy falls back to one CPU thread.

## Standalone HTML

The standalone build embeds JavaScript, CSS, icon artwork, and both WebAssembly runtime builds into one HTML file. The GGUF model remains separate and is selected by the user. Local-file browser security restrictions can limit WebAssembly threading.

## Build and validation

From the repository root, run:

```bash
cd Frontend
npm ci
npm run patch:wllama-worker
npm run prepare:runtime
npm run verify:runtime-safety
npm run build
```

`npm run prepare:runtime` copies the installed Wllama WebAssembly runtime into `public` and downloads the third-party license notices. It requires network access. Run it after installing dependencies and whenever Wllama is updated.

For a standalone package, run `node scripts/make-standalone.mjs` after the build, then `npm run verify:standalone`. For a PWA package, install ImageMagick and run `npm run generate:icons`, `node scripts/create-pwa-site.mjs`, and `node scripts/verify-pwa-site.mjs`. Start from a fresh `npm run build` when switching package targets.

The public GitHub Actions workflows build the GitHub Pages app from source, synchronize the generated static site to the repository root, and provide separate PWA and standalone packages. Browser smoke tests use a deliberately truncated GGUF file to verify worker startup and stream helpers; they do not validate full model quality. A separate manual workflow can load each of the four supported models and check instruction following and arithmetic, then structurally score and sandbox-execute generated HTML when it meets basic requirements. This remains a smoke test, not a full model-quality evaluation.

## Artwork and licensing

The app uses an original Jimmy SVG monogram as its app icon. The project source is GPLv3; Wllama, llama.cpp, model weights, and other third-party components have separate licenses. Their notices are retained with distributions.
