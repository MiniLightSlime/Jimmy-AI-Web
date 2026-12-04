import { copyFile, cp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const publicDir = path.resolve("public");
const licensesDir = path.join(publicDir, "licenses");
const modelRevision = "8ed288026e23958ad9dfa92d53ed773a8eee7125";
const openCoderLicenseRevision = "d1d1fec467bb8cb9cb1b9bd8b5267fabac284df9";
const qwenLicenseRevision = "d1d892d2c32f1b51e8615fc30dd0ff83e26d3711";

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
  `https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF/resolve/${modelRevision}/LICENSE`,
  path.join(licensesDir, "LFM-OPEN-LICENSE.txt"),
  bytes => {
    const text = bytes.toString("utf8");
    if (bytes.length < 5000 || !text.includes("LFM Open License v1.0")) {
      throw new Error("The pinned LFM Open License could not be verified.");
    }
  }
);
await download(
  `https://huggingface.co/infly/OpenCoder-1.5B-Instruct/resolve/${openCoderLicenseRevision}/LICENSE`,
  path.join(licensesDir, "OpenCoder-INF-License.txt"),
  bytes => {
    const text = bytes.toString("utf8");
    if (bytes.length < 1000 || !/license/i.test(text) || text.trimStart().startsWith("<")) {
      throw new Error("The pinned OpenCoder INF license could not be verified.");
    }
  }
);
await download(
  `https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct/resolve/${qwenLicenseRevision}/LICENSE`,
  path.join(licensesDir, "Qwen-Apache-2.0-LICENSE.txt"),
  bytes => {
    const text = bytes.toString("utf8");
    if (!text.includes("Apache License") || !text.includes("Version 2.0")) {
      throw new Error("The pinned Qwen Apache 2.0 license could not be verified.");
    }
  }
);
await download(
  "https://huggingface.co/IFM/K2-Horizon-0.9B-GGUF/resolve/8055ef2dc1d1577663e03b64f0aaa06ac036d8ef/LICENSE",
  path.join(licensesDir, "K2-Horizon-Apache-2.0-LICENSE.txt"),
  bytes => {
    const text = bytes.toString("utf8");
    if (!text.includes("Apache License") || !text.includes("Version 2.0")) {
      throw new Error("The pinned K2-Horizon Apache 2.0 license could not be verified.");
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

for (const file of [
  path.join(wasmTarget, "wllama.wasm"),
  path.join(compatTarget, "wllama.wasm")
]) {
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
- OpenCoder-1.5B-Instruct: custom Infly INF license
- Qwen2.5-Coder-0.5B-Instruct: Apache License 2.0
- K2-Horizon-0.9B and MiniCPM5-1B: Apache License 2.0
`);

console.log("Wllama WebAssembly builds and third-party licenses prepared.");
