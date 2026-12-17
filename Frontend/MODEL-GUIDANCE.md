# Jimmy model context and generation guidance

Jimmy runs GGUF models locally in the browser through Wllama/WebAssembly. Model weights are selected by the user and are not hosted with the application.

## Active models

The table describes each model's native context, not the context allocated by Jimmy. Jimmy currently caps active runtime context at **6,144 tokens** for consistent testing across devices. Output allowance is calculated from the actual prompt size and reserved chat-template overhead.

| Model | GGUF quantization | Approx. file size | Native context | Default sampling |
|---|---|---:|---:|---|
| LFM2.5-350M QAD | Q4_0 | 219 MB | 32,768 | Temp 0.1 · top-k 50 · top-p 1.0 · repeat 1.05 |
| Qwen3-0.6B | Q4_K_M | 484 MB | 32,768 | Temp 0.7 · top-k 20 · top-p 0.8 · repeat 1.0 |
| MiniCPM5-1B | Q4_K_M | 688 MB | 131,072 | Temp 0.7 · top-k 40 · top-p 0.95 · repeat 1.0 |
| LFM2.5-1.2B Thinking | Q4_K_M | 731 MB | 32,768 | Temp 0.05 · top-k 50 · top-p 1.0 · repeat 1.05 |
| DeepSeek-Coder-1.3B Instruct | Q4_K_M | 813 MB | 16,384 | Temp 0 · top-k 50 · top-p 0.95 · repeat 1.0 |
| Qwen2.5-Coder-1.5B Instruct | Q4_K_M | 986 MB | 32,768 | Temp 0.7 · top-k 20 · top-p 0.8 · repeat 1.1 |
| Gemma 4 12B IT | Q4_0 | 7.22 GB | 262,144 | Temp 1.0 · top-k 64 · top-p 0.95 · repeat 1.0 |

These are model-specific starting presets, not guaranteed optimal settings. Users can adjust sampling after selecting a model. The runtime applies the same model preset to Chat and Coding. The shared 6,144-token context cap is intentionally independent of each model's native context.

## Reasoning behavior

- **Qwen3-0.6B:** Uses the GGUF chat template's `enable_thinking: false` setting; Jimmy does not expose a Thinking toggle for this model.
- **MiniCPM5-1B:** Direct/non-thinking mode is the default for lower latency. A Thinking/Direct toggle is available; Thinking uses the model-specific soft guidance.
- **LFM2.5-1.2B Thinking:** Uses its reasoning parser and model-specific soft reasoning guidance. It has no separate Direct mode.
- **Gemma 4 12B:** Thinking is enabled by default through the GGUF chat-template option; Direct mode is selectable.
- **LFM2.5-350M, DeepSeek-Coder-1.3B, and Qwen2.5-Coder-1.5B:** Use standard chat behavior without a separate reasoning mode.

Reasoning guidance is a soft prompt target, not a hard generation cutoff. It can increase latency, especially on CPU-only devices.

## Runtime compatibility and memory

Jimmy uses Wllama 4.0.0 and a llama.cpp WebAssembly runtime. Model weights, browser memory, WebAssembly buffers, and the KV cache all consume RAM. Hardware-specific thread and batch limits remain adaptive even though model presets and active context defaults are shared across devices.

The browser's `navigator.deviceMemory` is only a coarse estimate of installed memory, not currently free RAM. Large-model warnings cannot guarantee that a model will fit. Gemma 4 12B's 7.22 GB file is intended for a PC-class system; it is not a practical choice for a 4 GB Chromebook.

All supported models use an 8-bit Q8_0 key/value cache with Flash Attention enabled where supported. This reduces KV-cache memory compared with F16, with a small precision trade-off.

Gemma 4 is multimodal, but Jimmy currently exposes text chat only. Image, audio, and video input are not available in the interface.

## Downloads and licenses

Hugging Face hosts all seven model choices. The GitHub model-mirror release contains the six smaller models; Gemma 4 12B is available from Hugging Face only. DeepSeek-Coder has a separate model license with additional use restrictions.

See [Model/README.md](../Model/README.md) for source revisions, checksums, download links, and license details.
