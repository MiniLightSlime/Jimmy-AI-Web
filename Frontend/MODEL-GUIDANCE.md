# Jimmy model context and generation guidance

This document separates each model's published context ceiling from the smaller runtime settings Jimmy may choose for a Chromebook or another memory-constrained browser.

## Model recommendations

| Model | Published/native context | Recommended generation settings | Intended strengths and cautions |
|---|---:|---|---|
| LFM2.5-350M QAD | 32,768 tokens | Temperature 0.1, top-k 50, repetition penalty 1.05 | Liquid AI recommends structured extraction, data extraction, and tool use; it is not recommended for programming or knowledge-intensive tasks. |
| Qwen2.5-Coder-0.5B-Instruct | 32,768 tokens | Temperature 0.7, top-k 20, top-p 0.8, repetition penalty 1.05 | Code-specialized small model; settings follow its published generation_config.json. |
| LFM2.5-1.2B-Instruct | 32,768 tokens | Temperature 0.1, top-k 50, repetition penalty 1.05 | Liquid AI recommends agentic tasks, extraction, and RAG; it is not recommended for programming or knowledge-intensive tasks. |
| OpenCoder-1.5B-Instruct | 4,096 tokens (4K sequence length) | Greedy decoding: do_sample=false; Jimmy uses temperature 0 and top-k 1 | Code-focused model. Its model card uses max_new_tokens=512 in its Transformers example; Jimmy's response tier is additionally constrained by prompt space. |

Sources:
- [Liquid AI LFM2.5-350M model card](https://huggingface.co/LiquidAI/LFM2.5-350M)
- [Liquid AI LFM2.5-1.2B-Instruct model card](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct)
- [Qwen2.5-Coder-0.5B-Instruct model config](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct/blob/main/config.json) and [generation config](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct/blob/main/generation_config.json)
- [OpenCoder-1.5B-Instruct model card](https://huggingface.co/infly/OpenCoder-1.5B-Instruct)

## Runtime context and prompt budgeting

The published context is a model capability ceiling, not a safe browser allocation. Jimmy separately limits context, batch size, microbatch size, and CPU threads using the browser's approximate total-device-memory estimate. Unknown memory is treated conservatively. A model file of at least 1 GB receives stricter limits on devices reporting 4 GB or less.

New installations start at Quartz (256 response tokens). Before each generation, Jimmy reserves at least 1,280 tokens for the system prompt and conversation input, plus 384 tokens for chat-template overhead. The response is reduced to fit the active context; the exact model tokenizer then checks the actual prompt and refuses a request that still does not fit.

Representative context ceilings from the current memory policy:

| Browser memory estimate | Maximum runtime context | Approximate response headroom after prompt and template reserves |
|---|---:|---:|
| Unknown or 2 GB or less | 2,048 | 384 tokens |
| 4 GB | 3,072 | 1,408 tokens |
| Above 4 GB | 8,192 | 6,528 tokens |

These are conservative software limits, not guarantees that a browser has that much free RAM. Other tabs, ChromeOS, WebAssembly buffers, model weights, and the KV cache also consume memory. The 1.5B OpenCoder GGUF is large enough to trigger the additional low-/moderate-memory restriction.

## What the response tiers mean

The gemstone tier is a requested maximum output length. Jimmy may lower the effective output limit to preserve prompt space or obey the GGUF/native context and memory caps. The Settings panel shows the selected runtime context and reports when a live response cap applies. OpenCoder is limited to Sapphire (2,048 output tokens) because its native sequence length is 4,096 tokens and Jimmy reserves prompt space.

Model-card generation settings are starting recommendations, not a guarantee of best output on every quantization or runtime. Users can still adjust the sampling controls.
