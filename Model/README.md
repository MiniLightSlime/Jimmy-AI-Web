# Jimmy model downloads

Jimmy's active model list contains seven GGUF files. Hugging Face is the upstream source for all seven. The GitHub release mirror still contains the three previously mirrored files; the three newly added models are Hugging Face only.

## Active models

### 1. LFM2.5-350M QAD

- File: `LFM2.5-350M-QAD-Q4_0.gguf`
- Size: about 219 MB
- Native context: 32,768 tokens
- Upstream: [LiquidAI/LFM2.5-350M-GGUF](https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF)
- Pinned revision: `9969000761ce34de907bf20017cbfc3d52d6eaf9`
- [Download from Hugging Face](https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/9969000761ce34de907bf20017cbfc3d52d6eaf9/LFM2.5-350M-QAD-Q4_0.gguf?download=true)
- [Download from GitHub mirror](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/LFM2.5-350M-QAD-Q4_0.gguf)
- SHA-256: `3d10b6ab8fc91a919534b9558e266255aca0bbc7f6d015963599aa9e74e05b1d`
- License: LFM Open License v1.0.

### 2. MiniCPM5-1B

- File: `MiniCPM5-1B-Q4_K_M.gguf`
- Size: about 688 MB
- Native context: 131,072 tokens
- Upstream: [openbmb/MiniCPM5-1B-GGUF](https://huggingface.co/openbmb/MiniCPM5-1B-GGUF)
- Pinned revision: `5385560dd3e232bcc3577fd9442c332cad2facbd`
- [Download from Hugging Face](https://huggingface.co/openbmb/MiniCPM5-1B-GGUF/resolve/5385560dd3e232bcc3577fd9442c332cad2facbd/MiniCPM5-1B-Q4_K_M.gguf?download=true)
- [Download from GitHub mirror](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/MiniCPM5-1B-Q4_K_M.gguf)
- SHA-256: `81b64d05a23b17b34c475f42b3e72fbde62d4b92cc34541f7a8031d0752deafa`
- License: Apache License 2.0.

### 3. LFM2.5-1.2B-Thinking

- File: `LFM2.5-1.2B-Thinking-Q4_K_M.gguf`
- Size: about 731 MB
- Native context: 32,768 tokens
- Upstream: [LiquidAI/LFM2.5-1.2B-Thinking-GGUF](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Thinking-GGUF)
- Pinned revision: `b71945805f7d4d87dabd73e26098d44bcad6c35f`
- [Download from Hugging Face](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Thinking-GGUF/resolve/b71945805f7d4d87dabd73e26098d44bcad6c35f/LFM2.5-1.2B-Thinking-Q4_K_M.gguf?download=true)
- [Download from GitHub mirror](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/LFM2.5-1.2B-Thinking-Q4_K_M.gguf)
- SHA-256: `4a1e1824f71091f368137b6966094461019f6af3a5aadd96033bee59fc9eaeea`
- License: LFM Open License v1.0.

### 4. Gemma 4 12B IT

- File: `gemma-4-12B-it-Q4_0.gguf`
- Size: about 7.22 GB
- Native context: 262,144 tokens (256K)
- Upstream GGUF: [ggml-org/gemma-4-12B-it-GGUF](https://huggingface.co/ggml-org/gemma-4-12B-it-GGUF)
- Original model card: [google/gemma-4-12B-it](https://huggingface.co/google/gemma-4-12B-it)
- Pinned GGUF revision: `40f93e48293c7a12c1608d2a8959d2084641f5fb`
- [Download from Hugging Face](https://huggingface.co/ggml-org/gemma-4-12B-it-GGUF/resolve/40f93e48293c7a12c1608d2a8959d2084641f5fb/gemma-4-12B-it-Q4_0.gguf?download=true)
- SHA-256: `3712b9bd32cae83a22f67ee7a4466d8d7a4f21646ac8a07d19bf9418e8767a70`
- License: Apache License 2.0.
- GitHub mirror: not provided; the 7.22 GB file is distributed through Hugging Face.

Jimmy enables Gemma 4's `enable_thinking` chat-template option by default. Settings can switch it to Direct mode. Jimmy currently supports text chat only; the model's image, audio, and video capabilities are not exposed.

### 5. Qwen3-0.6B

- File: `Qwen3-0.6B-Q4_K_M.gguf`
- Size: about 484 MB
- Quantization: Q4_K_M, used for the same model file on every test device.
- Native context: 32,768 tokens
- Original model: [Qwen/Qwen3-0.6B](https://huggingface.co/Qwen/Qwen3-0.6B)
- GGUF quantization: [tensorblock/Qwen_Qwen3-0.6B-GGUF](https://huggingface.co/tensorblock/Qwen_Qwen3-0.6B-GGUF)
- [Download from Hugging Face](https://huggingface.co/tensorblock/Qwen_Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf?download=true)
- License: Apache License 2.0.
- GitHub mirror and verified SHA-256: not yet provided.

### 6. DeepSeek-Coder-1.3B-Instruct

- File: `deepseek-coder-1.3b-instruct-Q4_K_M.gguf`
- Size: about 813 MB
- Native context: 16,384 tokens
- Upstream model: [deepseek-ai/deepseek-coder-1.3b-instruct](https://huggingface.co/deepseek-ai/deepseek-coder-1.3b-instruct)
- GGUF quantization: [tensorblock/deepseek-coder-1.3b-instruct-GGUF](https://huggingface.co/tensorblock/deepseek-coder-1.3b-instruct-GGUF)
- [Download Q4_K_M from Hugging Face](https://huggingface.co/tensorblock/deepseek-coder-1.3b-instruct-GGUF/resolve/main/deepseek-coder-1.3b-instruct-Q4_K_M.gguf?download=true)
- License: DeepSeek Coder Model License ([LICENSE-MODEL](https://github.com/deepseek-ai/DeepSeek-Coder/blob/main/LICENSE-MODEL)); the source repository code is MIT-licensed.
- GitHub mirror and verified SHA-256: not yet provided.

### 7. Qwen2.5-Coder-1.5B-Instruct

- File: `qwen2.5-coder-1.5b-instruct-q4_k_m.gguf`
- Size: about 1.12 GB
- Native GGUF context: 32,768 tokens
- Upstream GGUF: [Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF)
- [Download Q4_K_M from Hugging Face](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf?download=true)
- License: Apache License 2.0.
- GitHub mirror and verified SHA-256: not yet provided.

## Checksums and licenses

The GitHub mirror release includes `SHA256SUMS.txt` for the three mirrored GGUF files and the license copies. The Gemma 4 checksum is listed above and is also available from the upstream file metadata.

- [LFM Open License v1.0](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/LFM-Open-License-v1.0.txt)
- [Apache License 2.0](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/Apache-2.0-LICENSE.txt)
- [GitHub mirror SHA-256 sums](https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/download/jimmy-models-v1/SHA256SUMS.txt)

Model files are separate downloads. Select the downloaded `.gguf` file with Jimmy's file picker. Jimmy reads the file locally and does not upload model weights or conversation content.
