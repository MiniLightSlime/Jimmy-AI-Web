import { copyFile, cp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const publicDir = path.resolve("public");
const licensesDir = path.join(publicDir, "licenses");
const lfmThinkingRevision = "b71945805f7d4d87dabd73e26098d44bcad6c35f";

async function download(url, destination, validate = () => {}) {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  const content = Buffer.from(await response.arrayBuffer());
  validate(content);
  await writeFile(destination, content);
}

await mkdir(licensesDir, { recursive: true });
await mkdir(path.join(publicDir, "wllama"), { recursive: true });
await mkdir(path.join(publicDir, "wllama-compat"), { recursive: true });
await copyFile(path.resolve("../LICENSE"), path.join(licensesDir, "JIMMY-GPL-3.0.txt"));

await download(
  `https://huggingface.co/LiquidAI/LFM2.5-1.2B-Thinking-GGUF/resolve/${lfmThinkingRevision}/LICENSE`,
  path.join(licensesDir, "LFM-OPEN-LICENSE.txt"),
  bytes => {
    const text = bytes.toString("utf8");
    if (bytes.length < 5000 || !text.includes("LFM Open License v1.0")) {
      throw new Error("The pinned LFM Open License could not be verified.");
    }
  }
);
await download(
  "https://www.apache.org/licenses/LICENSE-2.0.txt",
  path.join(licensesDir, "Apache-2.0-LICENSE.txt"),
  bytes => {
    const text = bytes.toString("utf8");
    if (!text.includes("Apache License") || !text.includes("Version 2.0")) {
      throw new Error("The Apache 2.0 license could not be verified.");
    }
  }
);
await download(
  "https://raw.githubusercontent.com/ngxson/wllama/master/LICENCE",
  path.join(licensesDir, "WLLAMA-MIT-LICENSE.txt"),
  bytes => { if (!bytes.length) throw new Error("The Wllama license is empty."); }
);
await download(
  "https://raw.githubusercontent.com/ggml-org/llama.cpp/master/LICENSE",
  path.join(licensesDir, "LLAMA-CPP-MIT-LICENSE.txt"),
  bytes => { if (!bytes.length) throw new Error("The llama.cpp license is empty."); }
);

const wasmSource = path.resolve("node_modules/@wllama/wllama/esm/wasm");
const compatSource = path.resolve("node_modules/@wllama/wllama-compat/wasm/wllama.wasm");
const wasmTarget = path.join(publicDir, "wllama/wasm");
const compatTarget = path.join(publicDir, "wllama-compat/wasm");

await rm(wasmTarget, { recursive: true, force: true });
await rm(compatTarget, { recursive: true, force: true });
await cp(wasmSource, wasmTarget, { recursive: true });
await mkdir(compatTarget, { recursive: true });
await cp(compatSource, path.join(compatTarget, "wllama.wasm"));

for (const file of [path.join(wasmTarget, "wllama.wasm"), path.join(compatTarget, "wllama.wasm")]) {
  if ((await stat(file)).size === 0) throw new Error("Missing or empty WebAssembly runtime: " + file);
}

await writeFile(path.join(licensesDir, "THIRD-PARTY-NOTICES.txt"), `Jimmy includes:
- wllama 4.0.0 and wllama-compat 4.0.0, MIT License
  https://github.com/ngxson/wllama
- llama.cpp, MIT License
  https://github.com/ggml-org/llama.cpp
- Vite 8.4.0, MIT License (build-time tool; not required at runtime)
  https://github.com/vitejs/vite

The model weights are not bundled with Jimmy. License copies are included for:
- Liquid AI LFM2.5 models: LFM Open License v1.0
- MiniCPM5-1B and Gemma 4 12B: Apache License 2.0
`);

console.log("Wllama WebAssembly builds and third-party licenses prepared.");
