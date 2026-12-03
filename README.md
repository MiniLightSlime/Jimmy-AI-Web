# Jimmy AI Web

This repository hosts the compiled static web distribution of Jimmy AI.

The browser application runs GGUF models locally using WebAssembly. Model
weights are separate downloads. The model mirror release contains four
models, sorted from smallest to largest:

- LFM2.5-350M QAD Q4_0 — about 219 MB
- Qwen2.5-Coder-0.5B-Instruct Q4_K_M — about 491 MB
- LFM2.5-1.2B-Instruct Q4_K_M — about 731 MB
- OpenCoder-1.5B-Instruct Q4_K_M — about 1.42 GB

Each is available from its upstream Hugging Face repository and as a secondary
GitHub Release mirror:

- [Jimmy model mirrors](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/tag/jimmy-models-v1)

The mirror release includes the applicable model license texts and SHA-256
checksums. The Liquid AI models use the LFM Open License v1.0, OpenCoder uses
Infly's custom INF license, and Qwen2.5-Coder uses Apache License 2.0.
Chat inference and conversation content remain in the browser.

This repository contains the deployable application and model mirror release
assets only. It does not contain Jimmy's development source files.

For GitHub Pages, select **Settings → Pages → Deploy from a branch**,
then choose **main** and **/(root)**.

## Project documentation

- [Release changelog](CHANGELOG.md)
