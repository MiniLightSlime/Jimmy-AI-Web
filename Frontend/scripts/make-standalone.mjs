import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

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
if (!scriptMatch) {
  throw new Error("Could not find the built JavaScript entry in dist/index.html.");
}
const javascript = await readFile(assetPath(scriptMatch[2]), "utf8");
html = html.replace(
  scriptMatch[0],
  `<script type="module">\n${javascript}\n</script>`
);

const cssMatches = [...html.matchAll(/<link([^>]*?)href="([^"]+\.css)"([^>]*)>/g)];
for (const match of cssMatches) {
  const css = await readFile(assetPath(match[2]), "utf8");
  html = html.replace(match[0], `<style>\n${css}\n</style>`);
}

html = html.replace(/<link[^>]*rel="modulepreload"[^>]*>/g, "");
html = html.replace(/<link[^>]*rel="manifest"[^>]*>/g, "");
html = html.replace(/<link[^>]*rel="icon"[^>]*>/g, "");

const mainWasm = await toDataUrl(
  path.join(publicDir, "wllama/wasm/wllama.wasm")
);
const compatWasm = await toDataUrl(
  path.join(publicDir, "wllama-compat/wasm/wllama.wasm")
);
const embeddedConfig =
  `<script>window.JIMMY_WASM_DEFAULT=${JSON.stringify(mainWasm)};window.JIMMY_WASM_COMPAT=${JSON.stringify(compatWasm)};</script>`;

html = html.replace("</head>", `${embeddedConfig}\n</head>`);

if (/<script[^>]+src=|<link[^>]+href=/.test(html)) {
  throw new Error("Standalone HTML still references an external script or stylesheet.");
}

await writeFile(path.join(dist, "index.html"), html);
console.log(
  `Standalone HTML created: ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MiB`
);
