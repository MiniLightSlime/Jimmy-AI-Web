# Jimmy model context and generation guidance

Jimmy now applies each supported model's own generation preset **before** configuring its runtime. A preset includes the model's published native context, recommended sampling values, any required reasoning/chat-template flags, and an output-token target. The output target is a generation ceiling, not a promise that the browser can allocate the full amount.

## Model recommendations

| Model | Published/native context | Jimmy output target | Generation settings |
|---|---:|---:|---|
| LFM2.5-350M QAD | 32,768 tokens | 2,048 tokens | Temperature 0.1, top-k 50, top-p 1.0, repetition penalty 1.05 |
| Qwen2.5-Coder-0.5B-Instruct | 32,768 tokens | 8,192 tokens | Temperature 0.7, top-k 20, top-p 0.8, repetition penalty 1.05 |
| K2-Horizon-0.9B | 131,072 tokens | 32,768 tokens | Temperature 0.6, top-p 0.95, reasoning_effort=high |
| MiniCPM5-1B | 131,072 tokens | 4,096 tokens* | Think mode: temperature 0.9, top-p 0.95, enable_thinking=true |
| LFM2.5-1.2B-Instruct | 32,768 tokens | 2,048 tokens | Temperature 0.1, top-k 50, top-p 1.0, repetition penalty 1.05 |
| OpenCoder-1.5B-Instruct | 4,096 tokens | 2,048 tokens | Greedy decoding: temperature 0, top-k 1, top-p 1.0, repetition penalty 1.0 |

*MiniCPM5's model card does not prescribe a fixed maximum output length; 4,096 is Jimmy's default output budget for this model, not an upstream hard limit. Liquid AI's LFM2.5 examples use 256–512 new tokens depending on the example, and OpenCoder's example uses 512; these are demonstration values, not published hard maximums. Jimmy uses a 2,048-token application target for the LFM and OpenCoder models. Qwen's 8K output target follows the Qwen2.5 model-family generation-length guidance. K2-Horizon's 32K target follows its explicit best-practice recommendation.

Sources:
- [Liquid AI LFM2.5-350M model card](https://huggingface.co/LiquidAI/LFM2.5-350M)
- [Liquid AI LFM2.5-1.2B-Instruct model card](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct)
- [Qwen2.5-Coder-0.5B-Instruct model config](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct/blob/main/config.json) and [generation config](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct/blob/main/generation_config.json)
- [Qwen2.5 model-family generation length](https://qwenlm.github.io/blog/qwen2.5-llm/)
- [K2-Horizon-0.9B model card and best practices](https://huggingface.co/IFM/K2-Horizon-0.9B)
- [MiniCPM5-1B model card and Think-mode settings](https://huggingface.co/openbmb/MiniCPM5-1B-GGUF)
- [OpenCoder-1.5B-Instruct model card](https://huggingface.co/infly/OpenCoder-1.5B-Instruct)

## Runtime compatibility

Jimmy uses Wllama 4.0.0, which bundles llama.cpp b54752d.

- MiniCPM5-1B uses the standard Llama architecture and its GGUF is intended for llama.cpp.
- K2-Horizon uses the `k2-horizon` architecture. Support was merged into mainline llama.cpp in b11454, which predates the llama.cpp revision bundled by Wllama 4.0.0.
- Wllama supports per-request `chat_template_kwargs`, and Jimmy enables Wllama's reasoning parser at model load so reasoning tokens are separated from final-answer output. Jimmy passes `reasoning_effort: "high"` to K2-Horizon and `enable_thinking: true` to MiniCPM5.

These checks establish expected architecture and API compatibility, not a successful load or inference test on every browser. Real-device testing is still required.

## Runtime context and prompt budgeting

A model's published context is its capability ceiling, not a safe browser allocation. Jimmy starts from that model's native context and then applies the selected resource profile and device-memory ceilings to context, batch size, microbatch size, and CPU threads. The runtime context is no longer selected by the gemstone theme or by an output-tier slider.

## KV-cache memory

Every model is loaded with Q8_0 quantization for both the key and value KV caches, with Flash Attention enabled. Q8_0 uses approximately half the memory of the default F16 KV cache, while generally introducing only a small precision difference. The cache remains in RAM; this does not move model weights or KV data onto disk. Model weights, WebAssembly memory, prompt buffers, and browser overhead still consume RAM. This optimization does not raise the existing context, batch, or microbatch ceilings.

The browser's `navigator.deviceMemory` value is a coarse, rounded estimate of total device memory, not free RAM. Unknown memory is treated conservatively. A model file of at least 1 GB receives stricter limits on devices reporting 4 GB or less.

Representative context ceilings from the current memory policy:

| Browser memory estimate | Maximum runtime context | Maximum reply headroom before accounting for the actual prompt* |
|---|---:|---:|
| Unknown or 2 GB or less | 2,048 | 1,536 tokens |
| 4 GB | 3,072 | 2,560 tokens |
| Above 4 GB | 8,192 | 7,680 tokens |

These are conservative software limits, not guarantees that a browser has that much free RAM. Other tabs, ChromeOS, WebAssembly buffers, model weights, and the KV cache also consume memory. *The maximum reply headroom assumes only the 128-token minimum reply is reserved; the actual reply allowance is recalculated from each prompt's tokenizer length and never exceeds the selected model's output target. The composer displays the model's output target and the maximum reply headroom before the actual prompt is accounted for.

Jimmy reserves 384 tokens for chat-template overhead and at least 128 tokens for a reply. It tokenizes the actual prompt before generation and dynamically reduces the requested output allowance to fit the remaining context. This means a short prompt can use more of the model's output target, while a longer prompt automatically receives more input room instead of being rejected just because Jimmy reserved the full maximum reply in advance. Older conversation turns are trimmed only when the current prompt cannot fit alongside the minimum reply.

K2-Horizon's published best-practice recommendation is at least 32,768 output tokens. The browser memory policy still limits the maximum reply headroom to 7,680 tokens on devices reporting more than 4 GB, and less on lower-memory devices; longer prompts reduce that allowance further. A Chromebook may therefore truncate K2's reasoning before its final answer. This is a device/runtime budget limitation, not a model-load incompatibility.

## Gemstone themes

Quartz, Amethyst, Sapphire, Topaz, Emerald, and Ruby are now appearance themes only. They change Jimmy's accent colors and gradients; they do not alter model context, sampling, or output length. New installations default to Amethyst, and the selected theme is saved locally in the browser.

Model-card generation settings are starting recommendations, not a guarantee of best output on every quantization or runtime. The sampling controls remain adjustable in Settings; changing them does not alter the model's automatic output target or native context. Regression tests cover all six presets, representative memory classes, and the 1,423-token prompt that previously exceeded the fixed prompt budget.
