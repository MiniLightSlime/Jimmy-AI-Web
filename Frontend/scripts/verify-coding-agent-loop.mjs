import assert from "node:assert/strict";
import { runCodingAgentLoop } from "../src/coding-agent-loop.js";

const original = "<html><body><button>Start</button></body></html>";
const repairedOnce = "<html><body><button id='start'>Start</button><script>document.querySelector('#start').onclick = () => document.body.dataset.started = 'yes';</script></body></html>";
const repairedTwice = "<html><body><button id='start'>Start</button><output>Ready</output><script>document.querySelector('#start').onclick = () => document.querySelector('output').textContent = 'Started';</script></body></html>";
const passed = { passed: true, findings: [], categories: [] };
const cleanSandbox = { status: "passed", errors: [], interactions: { tested: 1, responded: 1, unresponsive: [] } };
const finding = { passed: false, findings: [{ category: "missing_behavior", detail: "A requested behavior is not implemented." }], categories: ["missing_behavior"] };

let reviews = 0;
let verifications = 0;
const repaired = await runCodingAgentLoop({
  originalRequest: "Create an interactive program.",
  initialCode: original,
  initialAudit: finding,
  initialSandbox: { status: "passed", errors: [] },
  maxRepairAttempts: 3,
  reviewImplementation: async ({ code, mode }) => {
    reviews += 1;
    if (reviews === 1) {
      assert.equal(mode, "requirements");
      assert.equal(code, original);
      return { reply: repairedOnce, stats: { truncated: false } };
    }
    assert.equal(mode, "correction");
    assert.equal(code, repairedOnce);
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  },
  verifyImplementation: async code => {
    verifications += 1;
    assert.equal(code, repairedOnce);
    return { audit: passed, sandbox: cleanSandbox };
  }
});
assert.equal(repaired.accepted, true);
assert.equal(repaired.code, repairedOnce);
assert.equal(repaired.reason, "verified");
assert.equal(reviews, 2, "A corrected candidate must receive a fresh independent review after its tests pass.");
assert.equal(verifications, 1);

reviews = 0;
verifications = 0;
const twoRepairs = await runCodingAgentLoop({
  originalRequest: "Create an interactive program.",
  initialCode: original,
  initialAudit: finding,
  initialSandbox: cleanSandbox,
  maxRepairAttempts: 1,
  reviewImplementation: async ({ code }) => {
    reviews += 1;
    if (reviews === 1) {
      assert.equal(code, original);
      return { reply: repairedOnce, stats: { truncated: false } };
    }
    assert.equal(code, repairedOnce);
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  },
  verifyImplementation: async code => {
    verifications += 1;
    return {
      audit: code === repairedTwice ? passed : finding,
      sandbox: cleanSandbox
    };
  }
});
assert.equal(twoRepairs.accepted, false);
assert.equal(twoRepairs.code, repairedOnce);
assert.equal(twoRepairs.repairAttempts, 1);
assert.equal(twoRepairs.reviewCalls, 2);
assert.equal(twoRepairs.verificationRuns, 1,
  "The default budget should permit one correction and one final independent review.");

reviews = 0;
const falseApproval = await runCodingAgentLoop({
  originalRequest: "Create a working program.",
  initialCode: original,
  initialAudit: finding,
  initialSandbox: cleanSandbox,
  maxRepairAttempts: 2,
  reviewImplementation: async () => {
    reviews += 1;
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  },
  verifyImplementation: async () => {
    throw new Error("A reviewer approval cannot bypass known static findings.");
  }
});
assert.equal(falseApproval.accepted, false);
assert.equal(falseApproval.code, original);
assert.equal(reviews, 3, "False NO_CHANGES approvals must be retried only within the configured bound.");
assert.equal(falseApproval.reason, "review_ignored_actionable_findings");

const inconclusive = await runCodingAgentLoop({
  originalRequest: "Create a working program.",
  initialCode: original,
  initialAudit: passed,
  initialSandbox: { status: "timeout", errorCategory: "bridge_startup_timeout", errors: [] },
  reviewImplementation: async () => ({ reply: "NO_CHANGES", stats: { truncated: false } }),
  verifyImplementation: async () => { throw new Error("No repair should be necessary."); }
});
assert.equal(inconclusive.accepted, true);
assert.equal(inconclusive.verificationInconclusive, true);
assert.equal(inconclusive.reason, "reviewed_browser_inconclusive",
  "Infrastructure timeouts must remain inconclusive rather than being misreported as code failures.");

const failedAcceptanceTests = await runCodingAgentLoop({
  originalRequest: "Create a program that increases income when an upgrade is purchased.",
  initialCode: original,
  initialAudit: passed,
  initialSandbox: {
    status: "failed",
    errors: [],
    testResults: {
      passed: 0, failed: 1, total: 1, stepsPassed: 1, stepsFailed: 1,
      tests: [{ name: "Upgrade increases income", passed: false, steps: [
        { index: 0, passed: true, action: "click", detail: "" },
        { index: 1, passed: false, action: "number_greater_than", detail: "Expected number_greater_than 0; observed 0" }
      ] }]
    }
  },
  maxRepairAttempts: 1,
  reviewImplementation: async ({ context }) => {
    assert.match(context, /Requirement-driven acceptance tests: 0 tests passed, 1 failed/);
    assert.match(context, /Upgrade increases income/);
    assert.match(context, /observed 0/);
    return { reply: "NO_CHANGES", stats: { truncated: false } };
  },
  verifyImplementation: async () => { throw new Error("Failed acceptance tests must not be approved."); }
});
assert.equal(failedAcceptanceTests.accepted, false);
assert.equal(failedAcceptanceTests.reason, "review_ignored_actionable_findings",
  "A reviewer cannot approve code while a requirement-derived acceptance assertion fails.");

const truncated = await runCodingAgentLoop({
  originalRequest: "Create a working program.",
  initialCode: original,
  initialAudit: passed,
  initialSandbox: cleanSandbox,
  reviewImplementation: async () => ({ reply: "", stats: { truncated: true } }),
  verifyImplementation: async () => { throw new Error("Truncated reviews cannot be accepted."); }
});
assert.equal(truncated.accepted, false);
assert.equal(truncated.reason, "output_limit");
assert.equal(truncated.code, original, "A truncated review must preserve the latest complete implementation.");

const abortController = new AbortController();
abortController.abort();
await assert.rejects(() => runCodingAgentLoop({
  originalRequest: "Create a working program.",
  initialCode: original,
  initialAudit: passed,
  initialSandbox: cleanSandbox,
  signal: abortController.signal,
  reviewImplementation: async () => { throw new Error("Aborted tasks must not start a model request."); },
  verifyImplementation: async () => ({ audit: passed, sandbox: cleanSandbox })
}), error => error.name === "AbortError");

console.log("Iterative Coding agent repair and verification tests passed.");

const retainedCorrection = await runCodingAgentLoop({
  originalRequest: "Create a working program.",
  initialCode: original,
  initialAudit: finding,
  initialSandbox: cleanSandbox,
  maxRepairAttempts: 1,
  reviewImplementation: async () => ({ reply: repairedOnce, stats: { truncated: false } }),
  verifyImplementation: async () => ({ audit: finding, sandbox: { status: "failed", errors: [{ message: "still broken" }] } })
});
assert.equal(retainedCorrection.accepted, false);
assert.equal(retainedCorrection.code, repairedOnce,
  "The latest complete correction must be returned even when verification still finds issues.");
