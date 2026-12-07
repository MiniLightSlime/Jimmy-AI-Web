# Browser models

Jimmy supports GGUF models compatible with its Wllama WebAssembly runtime. The welcome screen provides two sorted download menus: one for upstream Hugging Face files and one for GitHub Release mirrors. Model weights remain separate downloads and are not bundled with Jimmy.

## Available models

The menu order is smallest to largest by approximate Q4 file size.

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

### K2-Horizon-0.9B GGUF

- Publisher: Institute of Foundation Models (IFM)
- Repository: `IFM/K2-Horizon-0.9B-GGUF`
- Upstream file: `K2-Horizon-1B-Q4_K_M.gguf` (the upstream filename says 1B; the model card identifies this checkpoint as 0.9B)
- Approximate file size: 666 MB
- Architecture: `k2-horizon`
- Native context length: 131,072 tokens
- Quantization: Q4_K_M
- Browser runtime: Wllama 4.0.0, which bundles llama.cpp b54752d; K2-Horizon support was merged into mainline llama.cpp in b11454
- Model license: Apache License 2.0
- Pinned GGUF repository revision: `8055ef2dc1d1577663e03b64f0aaa06ac036d8ef`
- SHA-256: `78bff592aeba235c767c93a0bda5870d5a4a8dca21c2a2d502930dd3078c79f2`
- Recommended sampling: temperature 0.6, top-p 0.95
- Chat-template settings: `reasoning_effort: "high"`
- [Hugging Face download](https://huggingface.co/IFM/K2-Horizon-0.9B-GGUF/resolve/8055ef2dc1d1577663e03b64f0aaa06ac036d8ef/K2-Horizon-1B-Q4_K_M.gguf?download=true)
- [GitHub mirror](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/K2-Horizon-1B-Q4_K_M.gguf)

### MiniCPM5-1B GGUF

- Publisher: OpenBMB
- Repository: `openbmb/MiniCPM5-1B-GGUF`
- File: `MiniCPM5-1B-Q4_K_M.gguf`
- Approximate file size: 688 MB
- Architecture: standard `llama` / LlamaForCausalLM
- Native context length: 131,072 tokens
- Quantization: Q4_K_M
- Browser runtime: Wllama 4.0.0 (llama.cpp compiled to WebAssembly)
- Model license: Apache License 2.0
- Pinned GGUF repository revision: `5385560dd3e232bcc3577fd9442c332cad2facbd`
- SHA-256: `81b64d05a23b17b34c475f42b3e72fbde62d4b92cc34541f7a8031d0752deafa`
- Recommended Think-mode sampling: temperature 0.9, top-p 0.95
- Chat-template settings: `enable_thinking: true`
- [Hugging Face download](https://huggingface.co/openbmb/MiniCPM5-1B-GGUF/resolve/5385560dd3e232bcc3577fd9442c332cad2facbd/MiniCPM5-1B-Q4_K_M.gguf?download=true)
- [GitHub mirror](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/MiniCPM5-1B-Q4_K_M.gguf)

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

Jimmy reads GGUF metadata for model identity and native context length, then applies the matched model's sampling preset before configuring the runtime. Runtime context is based on the model's native context and reduced as needed by the resource profile and device-memory ceilings. For every request, the reply budget is calculated from the active runtime context after tokenizing the prompt and reserving chat-template overhead. The filename is used as a fallback if metadata is unavailable.

## Recommended generation settings

Before runtime configuration, Jimmy automatically applies each supported model's sampling settings and native context. Model-specific chat-template arguments are also passed to Wllama when required. Users can still adjust the sampling controls manually; output length is determined automatically for each prompt from the remaining runtime context.

| Model | Temperature | Top-k | Top-p | Repeat penalty | Chat-template setting |
| --- | ---: | ---: | ---: | ---: | --- |
| LFM2.5-350M QAD | 0.1 | 50 | 1.0 | 1.05 | — |
| Qwen2.5-Coder-0.5B-Instruct | 0.7 | 20 | 0.8 | 1.05 | — |
| K2-Horizon-0.9B | 0.6 | 40 | 0.95 | 1.0 | reasoning_effort=high |
| MiniCPM5-1B Think | 0.9 | 40 | 0.95 | 1.0 | enable_thinking=true |
| LFM2.5-1.2B-Instruct | 0.1 | 50 | 1.0 | 1.05 | — |
| OpenCoder-1.5B-Instruct | 0.0 | 1 | 1.0 | 1.0 | — |

Liquid AI publishes temperature 0.1, top-k 50, and repetition penalty 1.05 for both LFM2.5 models; top-p is left at 1.0 because the model card does not specify a top-p filter. Liquid AI's LFM2.5 examples use 256–512 new tokens depending on the example, and OpenCoder's example uses 512; these are demonstrations, not published hard maximums. Qwen's generation configuration specifies temperature 0.7, top-k 20, top-p 0.8, and repetition penalty 1.05. OpenCoder's official inference example uses greedy decoding (do_sample=false); Jimmy represents greedy decoding in llama.cpp/Wllama with temperature 0, top-k 1, and neutral top-p/repetition values. K2-Horizon's best-practice recommendation is at least 32K output tokens, but this is not a fixed application limit. MiniCPM5 does not publish a fixed output ceiling. These upstream output examples and recommendations do not constrain Jimmy: each response receives the context space remaining after tokenizing the prompt and reserving 384 tokens for chat-template overhead, while preserving at least 128 tokens for a reply. K2-Horizon and MiniCPM5 sampling values follow their published reasoning recommendations; top-k 40 and repeat penalty 1.0 are neutral runtime values where the model cards do not specify alternatives.

Wllama supports per-request `chat_template_kwargs`, and Jimmy enables Wllama's reasoning parser at model load so reasoning tokens are separated from final-answer output. Jimmy passes K2-Horizon's high reasoning effort and MiniCPM5's Think-mode flag on each generation request. The models' full published context lengths are not the same as Jimmy's runtime allocation.

## Distribution and licenses

The GitHub mirror release is [jimmy-models-v1](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/tag/jimmy-models-v1). It contains the six GGUF files, applicable model license texts, a SHA-256 checksum file, and a release README. Hugging Face remains the upstream source; the GitHub assets are secondary mirrors.

Model licenses are separate from Jimmy's GPLv3 project license:

- Both Liquid AI models use the LFM Open License v1.0.
- OpenCoder uses Infly's custom INF license. Its license copy is included with the mirror; retain it when redistributing that model.
- Qwen2.5-Coder, K2-Horizon, and MiniCPM5 use Apache License 2.0. The release includes the applicable Apache 2.0 license text.

After downloading a GGUF file, the user selects it through the browser's file picker. The model file is not uploaded to Jimmy.

## SHA-256 integrity verification

Jimmy currently validates the GGUF header and reads its metadata, but it does **not** automatically hash the complete model file. The SHA-256 values above and the `SHA256SUMS.txt` release asset are provided for manual integrity checks.

On Linux or ChromeOS Linux, run `sha256sum model-file.gguf` and compare the result with the matching value above. On Windows PowerShell, run `Get-FileHash .\\model-file.gguf -Algorithm SHA256` and compare its `Hash` value. A mismatch means the file should not be used.

Automatic verification is intentionally deferred: the browser's built-in Web Crypto digest API is one-shot, and reading a 1.4 GB model into memory just to hash it could cause an out-of-memory failure on the low-memory devices Jimmy is designed to support. Any automatic verifier should use a tested incremental SHA-256 implementation with bounded memory.

## Runtime considerations

- File size is not the same as runtime memory use. WebAssembly, context, prompt buffers, and the KV cache require additional memory.
- K2-Horizon and MiniCPM5 are approximately 666 MB and 688 MB respectively. They are smaller than OpenCoder-1.5B, but they can still exceed the available memory on some Chromebooks. Test one model at a time and close other heavy tabs first.
- K2-Horizon supports a 128K native context and recommends at least 32,768 output tokens. Jimmy does not enforce a separate K2 output target: device-memory limits cap maximum reply headroom at 1,664, 2,688, or 7,808 tokens before prompt accounting for the representative memory classes. The actual allowance is reduced by the current prompt's token count, with 384 tokens reserved for chat-template overhead and at least 128 reply tokens preserved. A Chromebook may therefore still truncate K2's reasoning before its final answer, so published benchmark scores should not be expected from this browser configuration.
- MiniCPM5 supports Think and No-Think modes. Jimmy currently selects Think mode automatically for this model; there is no separate UI toggle yet.
- All resource profiles apply context, batch, microbatch, and worker ceilings based on the browser's approximate device-memory estimate. Unknown estimates use conservative defaults; large model files on lower-memory devices receive stricter limits and a warning. Browser multi-threading requires cross-origin isolation and `SharedArrayBuffer`.
- WebGPU availability does not guarantee that model layers are actually offloaded. The app provides an explicit CPU-only option for comparison.
- Actual model loading, generation quality, speed, and memory use vary by browser and device and must be tested on the intended target.
