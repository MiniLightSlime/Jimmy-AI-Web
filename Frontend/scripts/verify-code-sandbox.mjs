import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildSandboxDocument, extractRunnableHtml, runHtmlInSandbox } from "../src/code-sandbox.js";

const sandbox = await readFile(new URL("../src/code-sandbox.js", import.meta.url), "utf8");
const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const submission = await readFile(new URL("../src/workspace-submission-controller.js", import.meta.url), "utf8");
const appHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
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
assert.match(app, /runHtmlInSandbox\(originalReply\)/, "coding HTML must be sandbox-tested automatically");
assert.match(app, /const shouldRunAiReview = fullReviewEnabled \|\| \(autoFixEnabled && sandboxFailed\)/,
  "AI review should run only when explicitly enabled or when the sandbox fails");
assert.match(app, /const sandboxFailed = sandboxResult\.status !== "passed" && sandboxResult\.status !== "skipped"/,
  "Only actual sandbox failures should trigger automatic correction");
assert.match(app, /const reviewMode = fullReviewEnabled \? "full" : "correction"/,
  "The optional full review must be distinct from targeted failure correction");
assert.match(app, /Automated review context/, "AI review must receive the sandbox context");
assert.match(app, /reviewMode === "correction"/, "Automatic correction must use focused sandbox-failure instructions");
assert.match(app, /Perform a full AI review/, "Full AI review must remain available as a separate mode");
assert.match(app, /const correctedSandbox = await runHtmlInSandbox\(reviewedReply\)/,
  "Corrected HTML must be sandbox-verified before it replaces the original");
assert.match(app, /correctionFailed/, "Corrections with runtime findings must not replace the original");
assert.match(app, /originalWasRunnable && correctedSandbox\.status !== "passed"/,
  "Corrected runnable HTML must pass before replacing the original");
assert.match(app, /Full AI review complete\. HTML loaded in the sandbox; feature correctness and interactions are not guaranteed\./,
  "A successful full review must not be described as proof of feature correctness");
assert.match(appHtml, /id="coding-auto-fix" type="checkbox" checked> Auto-fix sandbox failures/,
  "Automatic correction after sandbox failures must be enabled by default");
assert.match(appHtml, /id="coding-full-review" type="checkbox"> Full AI review/,
  "The full AI review checkbox must be present and unchecked by default");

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
