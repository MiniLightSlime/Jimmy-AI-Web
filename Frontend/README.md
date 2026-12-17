# Frontend development

This folder contains Jimmy's browser app source and build scripts. Edit files here; the static files in the repository root are generated for GitHub Pages.

Jimmy uses Wllama 4.0.0 to run GGUF models locally through WebAssembly. Model weights are downloaded separately and are not included in the app.

## Requirements

- Node.js 22.12 or newer
- npm
- ImageMagick only when generating PWA icons

## Run locally

From this directory:

```bash
npm ci
npm run patch:wllama-worker
npm run prepare:runtime
npm run dev
```

Runtime preparation copies the WebAssembly files into `public` and downloads third-party license notices. It requires an internet connection.

## Test and build

```bash
npm test
npm run build
```

The test suite checks prompts, settings, model presets, prompt budgets, runtime safety, chat storage, attachments, sandbox behavior, and workspace flows. It does not measure model quality or run full real-model benchmarks.

For a PWA package, run:

```bash
npm run generate:icons
npm run build
node scripts/create-pwa-site.mjs
node scripts/verify-pwa-site.mjs
```

For a standalone HTML package, run:

```bash
npm run build
node scripts/make-standalone.mjs
npm run verify:standalone
```

GitHub Actions also builds and verifies the PWA and standalone packages. The manual real-model workflow can load any of the seven catalog models, verify each downloaded file against its SHA-256 value, and run instruction-following and arithmetic smoke tests. Select an individual model or all seven in the workflow's manual dispatch options. These checks do not measure coding quality or replace human review.

## Releases

Use semantic versioning: PATCH for fixes, MINOR for compatible features, and MAJOR for breaking changes. Add the dated entry to `CHANGELOG.md` before changing the version in `package.json` and `package-lock.json`.

See [model guidance](MODEL-GUIDANCE.md) for supported models, runtime limits, and performance notes. Model weights and their licenses are documented in [Model/README.md](../Model/README.md).
