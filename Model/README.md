# Browser models

Jimmy supports GGUF models compatible with its Wllama WebAssembly runtime. The welcome screen provides two sorted download menus: one for upstream Hugging Face files and one for their GitHub Release mirrors. Model weights remain separate downloads and are not bundled with Jimmy.

## Available models

The menu order is smallest to largest by approximate file size.

### LFM2.5-350M QAD GGUF

- Publisher: Liquid AI
- Repository: `LiquidAI/LFM2.5-350M-GGUF`
- File: `LFM2.5-350M-QAD-Q4_0.gguf`
- Approximate file size: 219 MB
- Architecture: `lfm2`
- Quantization: Q4_0 Quantization-Aware Distillation (QAD)
- Browser runtime: Wllama 4.0.0 (llama.cpp compiled to WebAssembly)
- Model license: LFM Open License v1.0
- Pinned repository revision: `9969000761ce34de907bf20017cbfc3d52d6eaf9`
- SHA-256: `3d10b6ab8fc91a919534b9558e266255aca0bbc7f6d015963599aa9e74e05b1d`
- [Hugging Face download](https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/9969000761ce34de907bf20017cbfc3d52d6eaf9/LFM2.5-350M-QAD-Q4_0.gguf?download=true)
- [GitHub mirror](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/LFM2.5-350M-QAD-Q4_0.gguf)

### Qwen2.5-Coder-0.5B-Instruct GGUF

- Publisher: Qwen
- Repository: `Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF`
- File: `qwen2.5-coder-0.5b-instruct-q4_k_m.gguf`
- Approximate file size: 491 MB
- Architecture: `qwen2`
- Context length: 32,768 tokens
- Browser runtime: Wllama 4.0.0 (llama.cpp compiled to WebAssembly)
- Model license: Apache License 2.0
- Pinned GGUF repository revision: `bf1da6ca8f02b444067db175f02a14e74f49c5c0`
- Pinned license revision: `d1d892d2c32f1b51e8615fc30dd0ff83e26d3711`
- SHA-256: `1d9614638d18024d0fbb36575a15f1302a3adf044df10345688ec4f6e1c4ff32`
- [Hugging Face download](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF/resolve/bf1da6ca8f02b444067db175f02a14e74f49c5c0/qwen2.5-coder-0.5b-instruct-q4_k_m.gguf?download=true)
- [GitHub mirror](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/qwen2.5-coder-0.5b-instruct-q4_k_m.gguf)

### LFM2.5-1.2B-Instruct GGUF

- Publisher: Liquid AI
- Repository: `LiquidAI/LFM2.5-1.2B-Instruct-GGUF`
- File: `LFM2.5-1.2B-Instruct-Q4_K_M.gguf`
- Approximate file size: 731 MB
- Architecture: `lfm2`
- Browser runtime: Wllama 4.0.0 (llama.cpp compiled to WebAssembly)
- Model license: LFM Open License v1.0
- Pinned repository revision: `8ed288026e23958ad9dfa92d53ed773a8eee7125`
- SHA-256: `b1b3de114215d9507409a662a501a631095a479a419584e8a2ded6304b19b4f5`
- [Hugging Face download](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF/resolve/8ed288026e23958ad9dfa92d53ed773a8eee7125/LFM2.5-1.2B-Instruct-Q4_K_M.gguf?download=true)
- [GitHub mirror](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/LFM2.5-1.2B-Instruct-Q4_K_M.gguf)

### OpenCoder-1.5B-Instruct GGUF

- Publisher: OpenCoder / Infly
- GGUF repository: `mradermacher/OpenCoder-1.5B-Instruct-GGUF`
- Original model repository: `infly/OpenCoder-1.5B-Instruct`
- File: `OpenCoder-1.5B-Instruct.Q4_K_M.gguf`
- Approximate file size: 1.42 GB
- Native context length: 4,096 tokens
- Browser runtime: Wllama 4.0.0 (llama.cpp compiled to WebAssembly)
- Model license: custom Infly INF license; a copy must accompany redistribution
- Pinned GGUF revision: `2cf0715e00e81df32ee6c7ed57736e579f7c1f70`
- Pinned original model/license revision: `d1d1fec467bb8cb9cb1b9bd8b5267fabac284df9`
- SHA-256: `c098347b4fdea9ff319fc54eacd57c271951737b4452f6d1b39f9818505c22ef`
- [Hugging Face download](https://huggingface.co/mradermacher/OpenCoder-1.5B-Instruct-GGUF/resolve/2cf0715e00e81df32ee6c7ed57736e579f7c1f70/OpenCoder-1.5B-Instruct.Q4_K_M.gguf?download=true)
- [GitHub mirror](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/OpenCoder-1.5B-Instruct.Q4_K_M.gguf)

Jimmy reads GGUF metadata for model identity and native context length, then limits OpenCoder to the Sapphire response tier (2,048 output tokens) so the prompt and response fit within its native 4,096-token context. Renaming the file does not bypass this limit. The filename is used only as a fallback if metadata is unavailable.

## Recommended generation settings

After a supported model finishes loading, Jimmy automatically applies the upstream generation settings below. Users can still adjust the controls manually; selecting a different model applies that model's preset.

| Model | Temperature | Top-k | Top-p | Repeat penalty |
| --- | ---: | ---: | ---: | ---: |
| LFM2.5-350M QAD | 0.1 | 50 | 1.0 | 1.05 |
| Qwen2.5-Coder-0.5B-Instruct | 0.7 | 20 | 0.8 | 1.05 |
| LFM2.5-1.2B-Instruct | 0.1 | 50 | 1.0 | 1.05 |
| OpenCoder-1.5B-Instruct | 0.0 | 1 | 1.0 | 1.0 |

Liquid AI publishes temperature 0.1, top-k 50, and repetition penalty 1.05 for both LFM2.5 models; top-p is left at 1.0 because the model card does not specify a top-p filter. Qwen's generation configuration specifies temperature 0.7, top-k 20, top-p 0.8, and repetition penalty 1.05. OpenCoder's official inference example uses greedy decoding (do_sample=false); Jimmy represents that in llama.cpp/Wllama with temperature 0, top-k 1, and no top-p filtering or repetition penalty.

These are publisher-provided starting points, not guarantees of optimal results for every task or quantization. Balanced/Conservative/Performance resource profiles and gemstone response tiers remain independent of generation sampling.

## Distribution and licenses

The GitHub mirror release is [jimmy-models-v1](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/tag/jimmy-models-v1). It contains the four GGUF files, the applicable model license texts, a SHA-256 checksum file, and a release README. Hugging Face remains the upstream source; the GitHub assets are secondary mirrors.

Model licenses are separate from Jimmy's GPLv3 project license:

- Both Liquid AI models use the LFM Open License v1.0.
- OpenCoder uses Infly's custom INF license. Its license copy is included with the mirror; retain it when redistributing that model.
- Qwen2.5-Coder uses Apache License 2.0.

After downloading a GGUF file, the user selects it through the browser's file picker. The model file is not uploaded to Jimmy.

## Runtime considerations

- File size is not the same as runtime memory use. WebAssembly, context, and runtime buffers require additional memory.
- LFM2.5-350M and Qwen2.5-Coder support longer contexts than Jimmy's usual target settings. OpenCoder has a 4,096-token native context and is limited to Sapphire in Jimmy.
- All resource profiles apply context, batch, microbatch, and worker ceilings based on the browser's approximate device-memory estimate. Unknown estimates use conservative defaults; large model files on lower-memory devices receive stricter limits and a warning. Browser multi-threading requires cross-origin isolation and `SharedArrayBuffer`.
- WebGPU availability does not guarantee that model layers are actually offloaded. The app provides an explicit CPU-only option for comparison.
- Actual model loading, generation quality, speed, and memory use vary by browser and device and must be tested on the intended target.
