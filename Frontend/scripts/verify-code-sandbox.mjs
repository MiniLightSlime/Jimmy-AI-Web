import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildSandboxDocument, extractRunnableHtml, runHtmlInSandbox } from "../src/code-sandbox.js";

const sandbox = await readFile(new URL("../src/code-sandbox.js", import.meta.url), "utf8");
const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const submission = await readFile(new URL("../src/workspace-submission-controller.js", import.meta.url), "utf8");
const app = main + "\\n" + submission;

assert.match(sandbox, /setAttribute\("sandbox",\s*"allow-scripts"\)/, "sandbox must not grant same-origin access");
assert.match(sandbox, /connect-src[^;]*none/, "sandbox must block network connections");
assert.match(sandbox, /form-action[^;]*none/, "sandbox must block form submissions");
assert.match(sandbox, /navigate-to[^;]*none/, "sandbox must request navigation blocking where supported.");
assert.match(sandbox, /referrerPolicy = "no-referrer"/, "Sandbox navigations must not disclose the parent page as a referrer.");
assert.match(sandbox, /event\.preventDefault\(\)/, "Sandbox link activation and form submission must be blocked.");
assert.match(sandbox, /beforeunload/, "Sandbox self-navigation must be cancelled where the browser permits.");
assert.match(sandbox, /navigation-blocked/, "Sandbox navigation attempts must be reported to the review process.");
assert.match(sandbox, /SANDBOX_TIMEOUT_MS\s*=\s*5000/, "sandbox must have a bounded execution timeout");
assert.match(sandbox, /event\.source\s*!==\s*iframe\.contentWindow/, "sandbox messages must be source-checked");
assert.match(sandbox, /event\.data\?\.nonce\s*!==\s*nonce/, "sandbox messages must be nonce-checked");
assert.match(app, /runHtmlInSandbox\(originalReply\)/, "coding review must execute full HTML in the sandbox");
assert.match(app, /const reviewContext = sandboxResult\.status === "passed"/, "a successful page load must still trigger requirements review");
assert.match(app, /Browser sandbox findings/, "runtime failures must be included in AI review context");
assert.match(app, /reviewCodingOutput\(/, "AI review must run after the sandbox check regardless of its result");
assert.match(app, /Automated review context/, "AI review must receive the general review context.");
assert.match(sandbox, /match => match \+ csp \+ bridge/, "The error bridge must be installed in the document head before generated scripts run");
assert.doesNotMatch(sandbox, /<\/script>/i, "The bundled JavaScript must not contain a literal closing script tag");
assert.match(app, /const correctedSandbox = await runHtmlInSandbox\(reviewedReply\)/, "Reviewed code must be sandboxed before it replaces the original");
assert.match(app, /correctionFailed/, "Corrections with runtime findings must not replace the original response");
assert.match(app, /originalWasRunnable && correctedSandbox\.status !== "passed"/, "Corrected runnable HTML must pass before replacing the original");
assert.match(app, /AI review complete\. HTML loaded in the sandbox; feature correctness and interactions are not guaranteed\./, "A sandbox pass must not be described as proof of feature correctness");

const strippedRefresh = buildSandboxDocument(
  "<!doctype html><html><head><meta http-equiv=\"refresh\" content=\"0;url=https://example.invalid\"></head><body>ok</body></html>",
  "test-nonce"
);
assert.doesNotMatch(strippedRefresh, /http-equiv=\"refresh\"/i, "Meta refresh navigation must be stripped before sandbox execution.");
assert.match(strippedRefresh, /navigate-to \'none\'/, "The sandbox document must carry the navigation CSP directive.");
assert.equal(extractRunnableHtml("<!doctype html><html><body>ok</body></html>") !== null, true);
const fence = String.fromCharCode(96).repeat(3);
const mixedBlocks = "Notes first.\n" + fence + "js\nconsole.log(1);\n" + fence + "\n" + fence + "html\n<!doctype html><html><body>ok</body></html>\n" + fence;
assert.match(extractRunnableHtml(mixedBlocks), /<html>/i, "The sandbox must find HTML even when another code block appears first.");
const skippedCheck = await runHtmlInSandbox("const value = 1;");
assert.equal(skippedCheck.status, "skipped");
assert.deepEqual(skippedCheck.errors, [], "A code snippet without a complete HTML document should report that browser execution was unavailable, not infer task-specific bugs.");

console.log("Code sandbox safety and integration checks passed.");
