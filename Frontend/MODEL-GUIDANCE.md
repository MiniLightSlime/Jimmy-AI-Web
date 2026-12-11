# Jimmy model context and generation guidance

Jimmy applies each supported model's sampling values and required reasoning/chat-template flags before configuring its runtime. For consistent model testing, the app currently uses a fixed **4,096-token runtime context** for every supported model and performance mode, unless a model's native context is lower. It does not impose a fixed per-model output-token target: every request receives the context space remaining after the actual prompt is tokenized and chat-template overhead is reserved.

## Active models

| Model | GGUF file | Native context | Jimmy test context | Default generation settings |
|---|---|---:|---:|---|
| LFM2.5-350M QAD | Q4_0 · 219 MB | 32,768 | 4,096 | Temperature 0.1, top-k 50, top-p 1.0, repeat 1.05 |
| MiniCPM5-1B | Q4_K_M · 688 MB | 131,072 | 4,096 | Temperature 0.9, top-k 40, top-p 0.95, repeat 1.0; thinking enabled |
| LFM2.5-1.2B-Thinking | Q4_K_M · 731 MB | 32,768 | 4,096 | Temperature 0.05, top-k 50, top-p 1.0, repeat 1.05 |
| Gemma 4 12B IT | Q4_0 · 7.22 GB | 262,144 | 4,096 | Temperature 1.0, top-k 64, top-p 0.95, repeat 1.0; thinking enabled |

The native-context column is the model's supported maximum, not the context Jimmy allocates during this testing phase. The sampling defaults are model-specific starting points. Settings remain adjustable, and the selected gemstone theme does not affect sampling, reasoning, or context.

## Reasoning behavior

- MiniCPM5-1B uses `enable_thinking: true` by default and exposes a Thinking/Direct control.
- LFM2.5-1.2B-Thinking is a reasoning model. Jimmy enables its reasoning parser; the model does not expose a separate Direct mode.
- Gemma 4 12B uses the GGUF chat template's `enable_thinking` option. Thinking is enabled by default and can be switched to Direct in Settings.
- LFM2.5-350M QAD uses its standard chat behavior without a reasoning parser.

## Runtime compatibility and context

Jimmy uses Wllama 4.0.0, which bundles a llama.cpp revision with support for the `gemma4` GGUF architecture. GGUF metadata is still read to identify each model's native context, but the active runtime context is capped at 4,096 tokens for consistent testing. All performance modes and installed-memory profiles use the same context; memory profiles continue to adjust batch size, microbatch size, and CPU thread limits.

These are runtime allocations, not guaranteed free memory. The browser, operating system, model weights, WebAssembly buffers, and KV cache all consume RAM. The 7.22 GB Gemma 4 file is intended for a PC-class system; 16 GB installed RAM is a practical starting point, while 32 GB gives more headroom. It is not a suitable choice for a 4 GB Chromebook.

Gemma 4 is a multimodal model, but Jimmy's current interface sends text messages only. Image, audio, and video input are not exposed by the app.

All models use an 8-bit Q8_0 key/value cache with Flash Attention enabled. Q8_0 uses approximately half the memory of the default F16 KV cache, with a small precision trade-off. The cache remains in RAM; model weights and other runtime allocations are not moved to disk.

The browser's `navigator.deviceMemory` value is a coarse estimate of total installed memory, not currently free RAM. Memory estimates still guide batch, microbatch, and thread limits. Large model files trigger a pre-load memory warning, but the warning cannot guarantee that enough memory is available.

## Downloads and licenses

Hugging Face is the upstream source for all four models. The GitHub model-mirror release contains the three smaller models; Gemma 4 12B is Hugging Face only because its Q4_0 file is 7.22 GB.

See [Model/README.md](../Model/README.md) for pinned source revisions, file hashes, download links, and license details.
