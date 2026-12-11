import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";

const dist = path.resolve("dist");
const publicDir = path.resolve("public");

function assetPath(value) {
  return path.resolve(dist, value.replace(/^\.\//, "").replace(/^\//, ""));
}

async function toDataUrl(filePath) {
  const bytes = await readFile(filePath);
  return `data:application/wasm;base64,${bytes.toString("base64")}`;
}

let html = await readFile(path.join(dist, "index.html"), "utf8");
const scriptMatch = html.match(/<script([^>]*)src="([^"]+)"([^>]*)>\s*<\/script>/);
if (!scriptMatch) throw new Error("Could not find the built JavaScript entry in dist/index.html.");

let javascript = await readFile(assetPath(scriptMatch[2]), "utf8");
const mainWasm = await toDataUrl(path.join(publicDir, "wllama/wasm/wllama.wasm"));
const compatWasm = await toDataUrl(path.join(publicDir, "wllama-compat/wasm/wllama.wasm"));
const mainConfig = /(window\.JIMMY_WASM_DEFAULT\s*=\s*)new URL\([^)]*wllama\/wasm\/wllama\.wasm[^)]*\)\.href([;,]?)/;
const compatConfig = /(window\.JIMMY_WASM_COMPAT\s*=\s*)new URL\([^)]*wllama-compat\/wasm\/wllama\.wasm[^)]*\)\.href([;,]?)/;
if (!mainConfig.test(javascript) || !compatConfig.test(javascript)) {
  throw new Error("Could not locate both WebAssembly URL declarations in the built application entry.");
}
javascript = javascript.replace(mainConfig, `$1${JSON.stringify(mainWasm)}$2`);
javascript = javascript.replace(compatConfig, `$1${JSON.stringify(compatWasm)}$2`);

const nonce = randomBytes(18).toString("base64");
const scriptText = `\n${javascript}\n`;
const scriptHash = createHash("sha256").update(scriptText).digest("base64");
const cspPattern = /(<meta http-equiv="Content-Security-Policy" content="[^"]*script-src )/;
if (!cspPattern.test(html)) throw new Error("The standalone package is missing its Content Security Policy.");
html = html.replace(cspPattern, `$1'nonce-${nonce}' 'sha256-${scriptHash}' `);
html = html.replace(scriptMatch[0], () => `<script type="module" nonce="${nonce}">${scriptText}</script>`);

const cssMatches = [...html.matchAll(/<link([^>]*?)href="([^"]+\.css)"([^>]*)>/g)];
for (const match of cssMatches) {
  const css = await readFile(assetPath(match[2]), "utf8");
  html = html.replace(match[0], `<style>\n${css}\n</style>`);
}
html = html.replace(/<link[^>]*rel="modulepreload"[^>]*>/g, "");
html = html.replace(/<link[^>]*rel="manifest"[^>]*>/g, "");
html = html.replace(/<link[^>]*rel="icon"[^>]*>/g, "");

const markupWithoutInlineScripts = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
const remainingReferences = [...markupWithoutInlineScripts.matchAll(/<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=/gi)].map(match => match[0]);
if (remainingReferences.length) {
  throw new Error("Standalone HTML still references external assets: " + remainingReferences.join(" | "));
}
}
if (!html.includes(`nonce="${nonce}"`) || !html.includes(`'nonce-${nonce}'`)) {
  throw new Error("Standalone inline application script is not authorized by its CSP nonce.");
}
await writeFile(path.join(dist, "index.html"), html);
console.log(`Standalone HTML created: ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MiB`);
