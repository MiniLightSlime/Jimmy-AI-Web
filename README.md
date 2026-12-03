# Jimmy AI Web

This repository hosts the compiled static web distribution of Jimmy AI.

The browser application runs GGUF models locally using WebAssembly. Model
weights are separate downloads and are not included in the application.
Each supported model is available from its upstream Hugging Face repository
and as a secondary GitHub Release mirror:

- [Jimmy model mirrors](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/tag/jimmy-models-v1)

The model mirror includes the LFM Open License v1.0 and SHA-256 checksums.
Chat inference and conversation content remain in the browser.

This repository contains the deployable application and required runtime
assets only. It does not contain Jimmy's development source files.

For GitHub Pages, select **Settings → Pages → Deploy from a branch**,
then choose **main** and **/(root)**.

## Project documentation

- [Release changelog](CHANGELOG.md)
- [Privacy audit](PRIVACY-AUDIT.md)
