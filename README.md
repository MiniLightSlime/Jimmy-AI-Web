# Jimmy AI

Jimmy is a local AI assistant that runs in your browser. It uses GGUF models on your device, so there is no hosted AI service handling your chats.

**[Open Jimmy](https://minilightslime.github.io/Jimmy-AI-Web/)**

## Get started

1. Open Jimmy and choose a model from the download list.
2. Select the downloaded `.gguf` file when prompted.
3. Wait for the model to load, then start chatting or open **Coding**.

Available models, smallest to largest:

- LFM2.5-350M QAD — about 219 MB
- Qwen3-0.6B — about 484 MB
- MiniCPM5-1B — about 688 MB
- LFM2.5-1.2B Thinking — about 731 MB
- DeepSeek-Coder 1.3B — about 813 MB
- Qwen2.5-Coder 1.5B — about 986 MB
- Gemma 4 12B — about 7.22 GB; a PC is recommended

Hugging Face hosts all seven models. GitHub mirrors the six smaller downloads. Gemma 4 12B is Hugging Face only. DeepSeek-Coder 1.3B has a separate model license with additional use restrictions; review it before use.

## Features

- Separate Chat and Coding workspaces with saved conversations.
- Local file attachments for common text, code, and document formats.
- Automatic Coding requirements review, bounded correction, and browser acceptance testing for supported HTML/JavaScript programs.
- Six color themes, three performance modes, and a shared 4,096-token context target.
- A shared Thinking toggle with a soft 1,024-token reasoning target across all seven models.

Coding derives acceptance checks from the request when possible, then combines static analysis, browser execution, interaction smoke tests, and an AI requirements review. It makes one correction attempt by default and keeps the latest complete implementation if issues remain. A passing smoke test does not guarantee every feature is correct. Browser execution is currently limited to HTML/JavaScript; other programming languages are not executed. The sandbox blocks network access and navigation, but synchronous JavaScript that never yields can still block its browser renderer. The current sandbox is not a hardened security boundary.

## Privacy

- Model inference and conversation processing happen in your browser.
- Chats are saved in this browser and are not uploaded by Jimmy.
- Attached files are processed locally; their contents are not saved, but filenames may remain in chat history.
- Jimmy does not send chats, attached files, or diagnostic data to a hosted AI service.
- Download providers receive normal download information, such as your IP address and the model requested. The website host may also log ordinary page requests.

Clearing the browser's site data removes saved chats and settings.

## Performance

Smaller models are better suited to devices with limited memory. Gemma 4 12B needs substantially more memory. WebGPU is optional; Jimmy can fall back to CPU inference. Performance modes adjust runtime limits, but cannot guarantee that every model will fit on every device.

## More information

- [Model and performance guidance](Frontend/MODEL-GUIDANCE.md)
- [Developer setup and build instructions](Frontend/README.md)
- [Model revisions, licenses, and checksums](Model/README.md)
- [Changelog](CHANGELOG.md)

## Development

Requires Node.js 22.12 or newer and npm.

```bash
cd Frontend
npm ci
npm run patch:wllama-worker
npm run prepare:runtime
npm run dev
```

Run `npm test` for the automated checks and `npm run build` to build the app. Runtime preparation downloads the WebAssembly files and third-party license notices, so it needs an internet connection.

## License

Jimmy's source code is licensed under **GNU GPL v3.0**. Model weights and third-party components have their own licenses.
