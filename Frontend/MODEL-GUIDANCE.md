# Jimmy model context and generation guidance

This document separates each model's published context ceiling from the smaller runtime settings Jimmy may choose for a Chromebook or another memory-constrained browser.

## Model recommendations

| Model | Published/native context | Recommended generation settings | Intended strengths and cautions |
|---|---:|---|---|
| LFM2.5-350M QAD | 32,768 tokens | Temperature 0.1, top-k 50, repetition penalty 1.05 | Liquid AI recommends structured extraction, data extraction, and tool use; it is not recommended for programming or knowledge-intensive tasks. |
| Qwen2.5-Coder-0.5B-Instruct | 32,768 tokens | Temperature 0.7, top-k 20, top-p 0.8, repetition penalty 1.05 | Code-specialized small model; settings follow its published generation_config.json. |
| K2-Horizon-0.9B | 131,072 tokens | Temperature 0.6, top-p 0.95, reasoning_effort=high | Distilled coding, mathematics, science, and instruction-following model. Its best-practice evaluation uses at least 32,768 output tokens; Jimmy's browser response limit is lower. |
| MiniCPM5-1B | 131,072 tokens | Think mode: temperature 0.9, top-p 0.95, enable_thinking=true | Designed for local assistants, coding agents, tool use, and reasoning. Jimmy automatically selects Think mode. |
| LFM2.5-1.2B-Instruct | 32,768 tokens | Temperature 0.1, top-k 50, repetition penalty 1.05 | Liquid AI recommends agentic tasks, extraction, and RAG; it is not recommended for programming or knowledge-intensive tasks. |
| OpenCoder-1.5B-Instruct | 4,096 tokens (4K sequence length) | Greedy decoding: do_sample=false; Jimmy uses temperature 0 and top-k 1 | Code-focused model. Its model card uses max_new_tokens=512 in its Transformers example; Jimmy's response tier is additionally constrained by prompt space. |

Sources:
- [Liquid AI LFM2.5-350M model card](https://huggingface.co/LiquidAI/LFM2.5-350M)
- [Liquid AI LFM2.5-1.2B-Instruct model card](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct)
- [Qwen2.5-Coder-0.5B-Instruct model config](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct/blob/main/config.json) and [generation config](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct/blob/main/generation_config.json)
- [K2-Horizon-0.9B model card and best practices](https://huggingface.co/IFM/K2-Horizon-0.9B)
- [K2-Horizon-0.9B GGUF](https://huggingface.co/IFM/K2-Horizon-0.9B-GGUF)
- [MiniCPM5-1B model card and Think-mode settings](https://huggingface.co/openbmb/MiniCPM5-1B-GGUF)
- [OpenCoder-1.5B-Instruct model card](https://huggingface.co/infly/OpenCoder-1.5B-Instruct)

## Runtime compatibility

Jimmy uses Wllama 4.0.0, which bundles llama.cpp b54752d.

- MiniCPM5-1B uses the standard Llama architecture and its GGUF is intended for llama.cpp.
- K2-Horizon uses the `k2-horizon` architecture. Support was merged into mainline llama.cpp in b11454, which predates the llama.cpp revision bundled by Wllama 4.0.0.
- Wllama supports per-request `chat_template_kwargs`, and Jimmy enables Wllama's reasoning parser at model load so reasoning tokens are separated from final-answer output. Jimmy passes `reasoning_effort: "high"` to K2-Horizon and `enable_thinking: true` to MiniCPM5.

These checks establish expected architecture and API compatibility, not a successful load or inference test on every browser. Real-device testing is still required.

## Runtime context and prompt budgeting

The published context is a model capability ceiling, not a safe browser allocation. Jimmy separately limits context, batch size, microbatch size, and CPU threads using the browser's approximate total-device-memory estimate. Unknown memory is treated conservatively. A model file of at least 1 GB receives stricter limits on devices reporting 4 GB or less.

New installations start at Quartz (256 response tokens). Before each generation, Jimmy reserves at least 1,280 tokens for the system prompt and conversation input, plus 384 tokens for chat-template overhead. The response is reduced to fit the active context; the exact model tokenizer then checks the actual prompt and refuses a request that still does not fit.

Representative context ceilings from the current memory policy:

| Browser memory estimate | Maximum runtime context | Approximate response headroom after prompt and template reserves |
|---|---:|---:|
| Unknown or 2 GB or less | 2,048 | 384 tokens |
| 4 GB | 3,072 | 1,408 tokens |
| Above 4 GB | 8,192 | 6,528 tokens |

These are conservative software limits, not guarantees that a browser has that much free RAM. Other tabs, ChromeOS, WebAssembly buffers, model weights, and the KV cache also consume memory.

K2-Horizon's published best-practice recommendation is at least 32,768 output tokens, but Jimmy's response tier tops out at 8,192 and device-memory limits can reduce it further. A Chromebook may therefore truncate K2's reasoning before its final answer. This is a limitation of the current browser budget, not a model-load incompatibility.

## What the response tiers mean

The gemstone tier is a requested maximum output length. Jimmy may lower the effective output limit to preserve prompt space or obey the GGUF/native context and memory caps. The Settings panel shows the selected runtime context and reports when a live response cap applies. OpenCoder is limited to Sapphire (2,048 output tokens) because its native sequence length is 4,096 tokens and Jimmy reserves prompt space.

Model-card generation settings are starting recommendations, not a guarantee of best output on every quantization or runtime. Users can still adjust the sampling controls.
