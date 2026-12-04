import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const source = path.resolve("public/jimmy-icon.svg");

for (const size of [192, 512]) {
  const output = path.resolve(`public/jimmy-icon-${size}.png`);
  execFileSync("convert", [
    source,
    "-resize", `${size}x${size}`,
    "-background", "#101a13",
    "-alpha", "remove",
    "-alpha", "off",
    "-strip",
    output
  ], { stdio: "inherit" });

  const bytes = await readFile(output);
  if (bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a") {
    throw new Error("Generated icon is not a PNG: " + path.basename(output));
  }
  if (bytes.readUInt32BE(16) !== size || bytes.readUInt32BE(20) !== size) {
    throw new Error("Generated icon has incorrect dimensions: " + path.basename(output));
  }
  if ((await stat(output)).size === 0) throw new Error("Generated icon is empty: " + output);
}

console.log("Generated original Jimmy PNG app icons: 192x192 and 512x512.");
