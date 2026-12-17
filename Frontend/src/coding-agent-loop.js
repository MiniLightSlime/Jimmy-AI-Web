export const DEFAULT_MAX_CODING_REPAIR_ATTEMPTS = 1;

function hasRuntimeErrors(sandbox) {
  return Array.isArray(sandbox?.errors) && sandbox.errors.length > 0;
}

function isSandboxInconclusive(sandbox) {
  return !sandbox || sandbox.status !== "passed" && !hasRuntimeErrors(sandbox) && !hasFailedAcceptanceTests(sandbox);
}

function hasFailedAcceptanceTests(sandbox) {
  return Number(sandbox?.testResults?.failed) > 0;
}

function hasActionableFindings(audit, sandbox) {
  return Boolean(audit && !audit.passed) || hasRuntimeErrors(sandbox) || hasFailedAcceptanceTests(sandbox);
}

function buildEvidence(audit, sandbox, previousRound, maxRepairAttempts) {
  const sections = [];
  if (previousRound > 0) {
    sections.push("Agent repair round " + previousRound + " of " + maxRepairAttempts + ".");
  }
  sections.push(sandbox?.status === "passed"
    ? "Browser verification passed: the document loaded and the sandbox interaction smoke test completed without reported runtime errors. This is not proof of semantic correctness."
    : hasFailedAcceptanceTests(sandbox)
      ? "Requirement-driven acceptance tests failed. Correct the specific failed expectations and rerun the program."
      : hasRuntimeErrors(sandbox)
        ? "Browser execution reported runtime errors. Correct each concrete error and rerun the program."
        : "Browser verification is inconclusive (" + (sandbox?.status || "unavailable") + "): " + (sandbox?.reason || sandbox?.errorCategory || "No conclusive browser result was available.") + ". Do not infer a code defect from a bridge timeout alone.");
  if (audit?.findings?.length) {
    sections.push("Static implementation findings:\n" + audit.findings.map(item => "- [" + item.category + "] " + item.detail).join("\n"));
  } else {
    sections.push("Static implementation checks found no known structural defects.");
  }
  if (sandbox?.testResults) {
    sections.push("Requirement-driven acceptance tests: " + sandbox.testResults.passed + " tests passed, " + sandbox.testResults.failed + " failed; " + (sandbox.testResults.stepsPassed || 0) + "/" + ((sandbox.testResults.stepsPassed || 0) + (sandbox.testResults.stepsFailed || 0)) + " assertion steps passed.");
    for (const test of sandbox.testResults.tests || []) {
      if (test.passed) continue;
      sections.push("Failed acceptance test: " + test.name + "\n" + test.steps.filter(step => !step.passed).map(step => "- Step " + (step.index + 1) + " (" + step.action + "): " + step.detail).join("\n"));
    }
  }
  if (sandbox?.errors?.length) {
    sections.push("Browser runtime errors:\n" + sandbox.errors.map(item => "- " + item.message + (item.line ? " (line " + item.line + ")" : "")).join("\n"));
  }
  if (sandbox?.interactions) {
    sections.push("Generic interaction smoke test: " + sandbox.interactions.tested + " controls exercised; " + sandbox.interactions.responded + " caused an observable page change. This is heuristic only and is not a semantic acceptance test.");
  }
  return sections.join("\n\n");
}

/**
 * Repeatedly review, repair, and re-run independent checks. A candidate is only
 * accepted as verified after a subsequent review confirms the tested candidate.
 */
export async function runCodingAgentLoop({
  originalRequest,
  initialCode,
  initialAudit,
  initialSandbox,
  signal,
  maxRepairAttempts = DEFAULT_MAX_CODING_REPAIR_ATTEMPTS,
  initialReviewMode = "requirements",
  reviewImplementation,
  verifyImplementation,
  isImplementation = value => /<html\b|\bfunction\b|\b(?:const|let|var)\b|\bdef\b/i.test(value),
  onProgress = () => {}
}) {
  const original = String(initialCode || "");
  let currentCode = original;
  let currentAudit = initialAudit;
  let currentSandbox = initialSandbox;
  let repairAttempts = 0;
  let reviewCalls = 0;
  let verificationRuns = 0;
  let lastReviewReason = "not_reviewed";

  for (let round = 0; round <= maxRepairAttempts; round += 1) {
    if (signal?.aborted) throw new DOMException("The coding task was stopped.", "AbortError");
    const mode = round === 0 ? initialReviewMode : "correction";
    const context = buildEvidence(currentAudit, currentSandbox, round, maxRepairAttempts);
    onProgress({ stage: "review", round, mode });
    const review = await reviewImplementation({
      code: currentCode,
      context,
      mode,
      round
    });
    reviewCalls += 1;
    if (signal?.aborted) throw new DOMException("The coding task was stopped.", "AbortError");
    if (review?.stats?.truncated) {
      return {
        accepted: false, code: currentCode, reason: "output_limit",
        repairAttempts, reviewCalls, verificationRuns, audit: currentAudit, sandbox: currentSandbox
      };
    }

    const reviewedReply = typeof review?.reply === "string" ? review.reply.trim() : "";
    if (reviewedReply === "NO_CHANGES") {
      if (!hasActionableFindings(currentAudit, currentSandbox)) {
        return {
          accepted: true,
          code: currentCode,
          reason: isSandboxInconclusive(currentSandbox) ? "reviewed_browser_inconclusive" : "verified",
          verificationInconclusive: isSandboxInconclusive(currentSandbox),
          repairAttempts, reviewCalls, verificationRuns, audit: currentAudit, sandbox: currentSandbox
        };
      }
      lastReviewReason = "review_ignored_actionable_findings";
    } else if (isImplementation(reviewedReply)) {
      if (reviewedReply !== currentCode && repairAttempts >= maxRepairAttempts) {
        lastReviewReason = "repair_budget_exhausted";
        break;
      }
      if (reviewedReply === currentCode) {
        lastReviewReason = hasActionableFindings(currentAudit, currentSandbox)
          ? "review_ignored_actionable_findings" : "review_returned_unchanged_code";
      } else {
        repairAttempts += 1;
        currentCode = reviewedReply;
        onProgress({ stage: "verification", round, mode: "correction" });
        const verification = await verifyImplementation(currentCode, { round, repairAttempts });
        verificationRuns += 1;
        currentAudit = verification.audit;
        currentSandbox = verification.sandbox;
        if (signal?.aborted) throw new DOMException("The coding task was stopped.", "AbortError");
        lastReviewReason = hasActionableFindings(currentAudit, currentSandbox)
          ? "findings_remain_after_correction"
          : "candidate_requires_independent_review";
      }
    } else {
      lastReviewReason = reviewedReply ? "incomplete_response" : "empty_response";
    }

    if (round >= maxRepairAttempts) break;
  }

  return {
    accepted: false,
    code: currentCode,
    reason: lastReviewReason,
    repairAttempts,
    reviewCalls,
    verificationRuns,
    audit: currentAudit,
    sandbox: currentSandbox
  };
}
