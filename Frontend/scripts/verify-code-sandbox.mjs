import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildSandboxDocument, extractRunnableHtml, runHtmlInSandbox } from "../src/code-sandbox.js";

const sandbox = await readFile(new URL("../src/code-sandbox.js", import.meta.url), "utf8");
const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const submission = await readFile(new URL("../src/workspace-submission-controller.js", import.meta.url), "utf8");
const review = await readFile(new URL("../src/coding-review.js", import.meta.url), "utf8");
const agent = await readFile(new URL("../src/coding-agent-loop.js", import.meta.url), "utf8");
const testPlan = await readFile(new URL("../src/coding-test-plan.js", import.meta.url), "utf8");
const workflow = await readFile(new URL("../src/coding-workflow.js", import.meta.url), "utf8");
const codingSettings = await readFile(new URL("../src/settings-storage.js", import.meta.url), "utf8");
const appHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
const app = main + "\\n" + submission + "\\n" + agent;

assert.match(sandbox, /setAttribute\("sandbox",\s*"allow-scripts"\)/, "sandbox must not grant same-origin access");
assert.match(sandbox, /connect-src[^;]*none/, "sandbox must block network connections");
assert.match(sandbox, /form-action[^;]*none/, "sandbox must block form submissions");
assert.match(sandbox, /navigate-to[^;]*none/, "sandbox must request navigation blocking where supported.");
assert.match(sandbox, /referrerPolicy = "no-referrer"/, "Sandbox navigations must not disclose the parent page as a referrer.");
assert.match(sandbox, /event\.preventDefault\(\)/, "Sandbox link activation and form submission must be blocked.");
assert.match(sandbox, /beforeunload/, "Sandbox self-navigation must be cancelled where the browser permits.");
assert.match(sandbox, /navigation-blocked/, "Sandbox navigation attempts must be reported to the review process.");
assert.match(sandbox, /SANDBOX_TIMEOUT_MS\s*=\s*15000/, "sandbox must have a bounded execution timeout");
assert.match(sandbox, /runAcceptanceTests/, "The sandbox must execute structured acceptance assertions.");
assert.match(sandbox, /testsReceived/, "The sandbox must wait for the private test-plan handoff before completing.");
assert.match(sandbox, /testResults/, "The sandbox must return per-step acceptance outcomes.");
assert.match(sandbox, /parentPort\.onmessage/,
  "The parent must accept sandbox results only through the transferred MessagePort.");
assert.doesNotMatch(sandbox, /nonce/,
  "The bridge must not expose a forgeable token or trust a window-message nonce.");
assert.match(app, /runHtmlInSandbox\(originalReply, undefined, acceptanceTestPlan\)/, "coding HTML must run requirement-derived tests in the sandbox");
assert.match(app, /generateCodingTestPlan/, "Coding must generate acceptance tests from the user request and current implementation.");
assert.match(testPlan, /parseCodingTestPlan/, "Generated test plans must be validated before execution.");
assert.match(submission, /const shouldRunAiReview = workflowProfile\.aiReview \|\| codingSettingsSnapshot\.fullReview === true/,
  "AI review must follow the selected workflow profile while honoring an explicit full-review preference.");
assert.match(app, /runCodingAgentLoop/,
  "Coding must use the iterative agent controller rather than a single correction pass.");
assert.match(submission, /maxRepairAttempts:\s*repairBudget/,
  "The repair loop must use the bounded budget selected by the active workflow profile.");
assert.match(workflow, /balanced:[\s\S]*?repairAttempts: 1/,
  "Balanced mode must keep the default repair budget small.");
assert.match(app, /verifyImplementation:\s*async/,
  "Every changed candidate must be independently executed and checked.");
assert.match(app, /runHtmlInSandbox\(candidate, undefined, acceptanceTestPlan\)/,
  "The corrected candidate must be rerun in the isolated browser sandbox.");
assert.match(agent, /hasRuntimeErrors/,
  "Concrete page runtime errors must remain actionable.");
assert.match(agent, /isSandboxInconclusive/,
  "Infrastructure timeouts must remain inconclusive rather than being treated as code failures.");
assert.match(agent, /reviewedReply === "NO_CHANGES"/,
  "A review cannot approve code while actionable findings remain.");
assert.match(app, /sandboxResult\.status === "timeout" \? "sandbox_timeout"/,
  "Diagnostics must distinguish sandbox timeouts from actionable runtime failures");
assert.match(app, /const reviewMode = fullReviewEnabled \? "full" : "requirements"/,
  "The optional full review must be distinct from targeted failure correction");
assert.match(review, /reviewContext/, "AI review must receive execution and static-analysis context.");
assert.match(review, /reviewMode === "correction"/, "The review builder must retain a focused runtime-correction mode");
assert.match(review, /Audit every requested feature against the implementation/, "Mandatory requirement review must check generated code against the prompt");
assert.match(review, /no external libraries, packages, CDNs, remote assets, or network imports/, "Review instructions must enforce the no-external-dependency policy");
assert.match(review, /reviewMode === "full"/, "Full AI review must remain available as a separate mode");
assert.match(app, /verifyImplementation:\s*async/,
  "Each candidate correction must be checked before acceptance.");
assert.match(agent, /return \{\s*accepted: false,\s*code: currentCode/,
  "The latest complete implementation must be retained when verification cannot establish a fully safe result.");
assert.match(agent, /repairAttempts >= maxRepairAttempts/,
  "Repeated repairs must remain bounded.");
assert.match(app, /safe controls were smoke-tested/,
  "A successful review must describe the interaction smoke test without claiming complete feature verification");
assert.match(codingSettings, /profile: "balanced"/,
  "The Balanced workflow should remain the default correction policy.");
assert.match(codingSettings, /fullReview: false/,
  "Full review should remain opt-in unless the Thorough workflow is selected.");
assert.doesNotMatch(appHtml, /coding-auto-fix|coding-full-review|<summary>Options<\/summary>/,
  "Retired Coding options must not remain in the workspace UI.");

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
const protectedBridge = buildSandboxDocument("<html><head></head><body>safe</body></html>", "private-test-token");
assert.doesNotMatch(protectedBridge, /private-test-token/,
  "The bridge must not embed a token that generated scripts can read from their own document.");
assert.match(sandbox, /runAcceptanceTests/, "The sandbox must execute structured acceptance actions and assertions.");
assert.match(sandbox, /run_tests/, "Acceptance tests must be handed to the iframe through the private sandbox port.");
assert.match(sandbox, /testResults/, "Sandbox results must report individual acceptance test outcomes.");
assert.match(sandbox, /new MessageChannel\(\)/,
  "Sandbox results must travel over a private MessagePort rather than a forgeable window message.");
assert.match(sandbox, /event\.ports\?\.\[0\]/,
  "The bridge must receive its private MessagePort from the parent.");
assert.match(sandbox, /nativeStopImmediatePropagation/,
  "Generated code must not be able to disable the bridge's event handoff isolation.");
assert.match(sandbox, /nativePortPostMessage/,
  "Generated code must not be able to rewrite the bridge's completion message.");
assert.match(sandbox, /event\.isTrusted/,
  "Synthetic load events must not trigger sandbox completion.");
assert.match(sandbox, /nativeArrayPush/,
  "Generated code must not be able to suppress recorded runtime errors by replacing Array.prototype.push.");
assert.match(sandbox, /nativeApply\(nativeStopImmediatePropagation,\s*event,\s*\[\]\)/,
  "Generated message listeners must not be able to intercept the private channel handoff.");
assert.match(sandbox, /iframe\.contentWindow\.postMessage/,
  "The parent must transfer the private channel to the sandbox after it loads.");
assert.match(sandbox, /iframe_loaded/, "The sandbox must record iframe load completion.");
assert.match(sandbox, /bridge_booted/, "The child must announce bridge startup before the parent transfers its private port.");
assert.match(sandbox, /event\.source !== iframe\.contentWindow/, "The parent must accept bridge startup only from the sandbox frame.");
assert.match(sandbox, /markStage\("port_transferred"\)/, "The sandbox must record private port transfer.");
assert.match(sandbox, /bridge_ready/, "The sandbox must record child bridge readiness.");
assert.match(sandbox, /document_loaded/, "The sandbox must record child document readiness.");
assert.match(sandbox, /Last successful stage:/, "Timeout diagnostics must identify the last successful handshake stage.");
assert.match(sandbox, /cannot interrupt synchronous JavaScript/i,
  "The timeout must not be described as a hard stop for synchronous infinite loops.");
const skippedCheck = await runHtmlInSandbox("const value = 1;");
assert.equal(skippedCheck.status, "skipped");
assert.deepEqual(skippedCheck.errors, [], "A code snippet without a complete HTML document should report that browser execution was unavailable, not infer task-specific bugs.");

console.log("Code sandbox safety and integration checks passed.");
