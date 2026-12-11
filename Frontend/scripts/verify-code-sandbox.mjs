import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sandbox = await readFile(new URL("../src/code-sandbox.js", import.meta.url), "utf8");
const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");

assert.match(sandbox, /setAttribute\("sandbox",\s*"allow-scripts"\)/, "sandbox must not grant same-origin access");
assert.match(sandbox, /connect-src\\s*\\'none\\'/, "sandbox must block network connections");
assert.match(sandbox, /form-action\\s*\\'none\\'/, "sandbox must block form submissions");
assert.match(sandbox, /SANDBOX_TIMEOUT_MS\s*=\s*5000/, "sandbox must have a bounded execution timeout");
assert.match(sandbox, /event\.source\s*!==\s*iframe\.contentWindow/, "sandbox messages must be source-checked");
assert.match(sandbox, /event\.data\?\.nonce\s*!==\s*nonce/, "sandbox messages must be nonce-checked");
assert.match(main, /runHtmlInSandbox\(originalReply\)/, "coding review must execute full HTML in the sandbox");
assert.match(main, /sandboxResult\.status\s*===\s*"failed"/, "runtime failures must trigger AI review");
assert.match(main, /Automated check findings/, "AI review must receive automated findings");

console.log("Code sandbox safety and integration checks passed.");
