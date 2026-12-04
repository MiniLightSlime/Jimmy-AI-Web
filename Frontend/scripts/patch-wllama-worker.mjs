import { readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";

const packageRoot = path.resolve("node_modules/@wllama/wllama");
const targetPattern = /new Worker\(\s*workerURL\s*,\s*\{\s*type\s*:\s*(['"])module\1\s*\}\s*\)/g;
const replacement = "new Worker(workerURL)";

async function collectJavaScript(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectJavaScript(fullPath));
    else if (entry.isFile() && entry.name.endsWith(".js")) files.push(fullPath);
  }
  return files;
}

const files = await collectJavaScript(packageRoot);
let replacements = 0;
const changedFiles = [];

for (const file of files) {
  const source = await readFile(file, "utf8");
  const matches = [...source.matchAll(targetPattern)];
  if (matches.length === 0) continue;
  if (matches.length !== 1 || replacements !== 0) {
    throw new Error("Expected exactly one Wllama module-worker constructor; found multiple matches.");
  }
  const updated = source.replace(targetPattern, replacement);
  if (!updated.includes(replacement) || targetPattern.test(updated)) {
    throw new Error("Wllama worker patch did not produce a clean classic-worker constructor.");
  }
  targetPattern.lastIndex = 0;
  await writeFile(file, updated, "utf8");
  replacements += 1;
  changedFiles.push(path.relative(packageRoot, file));
}

if (replacements !== 1) {
  throw new Error("Wllama worker patch did not apply exactly once. The dependency source may have changed.");
}

console.log("Patched Wllama Blob worker to classic-worker mode:");
for (const file of changedFiles) console.log(" - " + file);
