import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const frontendDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(frontendDirectory, "../..");

async function collectTextFiles(directory, extensions) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectTextFiles(target, extensions));
    else if (extensions.has(path.extname(entry.name).toLowerCase())) files.push(target);
  }
  return files;
}

const explicitFiles = [
  "README.md",
  "README-FIRST.txt",
  "CHANGELOG.md",
  "Frontend/README.md",
  "Frontend/MODEL-GUIDANCE.md",
  "Model/README.md"
].map(file => path.join(repositoryRoot, file));

const documentationFiles = await collectTextFiles(
  path.join(repositoryRoot, "Documentation"),
  new Set([".md", ".txt"])
);
const workflowFiles = await collectTextFiles(
  path.join(repositoryRoot, ".github/workflows"),
  new Set([".md", ".txt", ".yml", ".yaml"])
);
const files = [...explicitFiles, ...documentationFiles, ...workflowFiles];

const forbiddenReferences = [
  ["device family", /\bChromebook\b/i],
  ["processor family", /\bMediaTek\b|\bKompanio(?:\s+\d+)?\b|\bMali[-\s]?G52\b/i],
  ["specific available-memory note", /\b1\.2\s*GB\s*(?:of\s+)?(?:free|available)\b/i],
  ["specific PC memory note", /\b32\s*GB\s+PC\b/i]
];

const violations = [];
for (const file of files) {
  const content = await readFile(file, "utf8");
  for (const [label, pattern] of forbiddenReferences) {
    if (pattern.test(content)) violations.push(path.relative(repositoryRoot, file) + ": " + label);
  }
}

assert.deepEqual(
  violations,
  [],
  "Public documentation and workflows must not expose device-specific personal hardware details:\n" + violations.join("\n")
);

console.log("Public documentation privacy checks passed (" + files.length + " files scanned).");
