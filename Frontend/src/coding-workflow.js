export const CODING_WORKFLOW_PROFILES = Object.freeze({
  quick: Object.freeze({
    id: "quick",
    label: "Basic",
    description: "Basic: use up to 2 tool calls and 2 total sandbox runs. Skip acceptance tests and AI review.",
    acceptanceTests: false,
    aiReview: false,
    reviewMode: "requirements",
    repairAttempts: 0,
    maxToolRounds: 1,
    maxToolCalls: 2,
    maxSandboxRuns: 2,
    maxToolSandboxRuns: 1
  }),
  balanced: Object.freeze({
    id: "balanced",
    label: "Standard",
    description: "Standard: use up to 6 tool calls and 4 total sandbox runs. Add acceptance tests, requirements review, and one verified repair.",
    acceptanceTests: true,
    aiReview: true,
    reviewMode: "requirements",
    repairAttempts: 1,
    maxToolRounds: 3,
    maxToolCalls: 6,
    maxSandboxRuns: 4,
    maxToolSandboxRuns: 2
  }),
  thorough: Object.freeze({
    id: "thorough",
    label: "Thorough",
    description: "Thorough: use up to 10 tool calls and 6 total sandbox runs. Add broader review and up to two verified repairs.",
    acceptanceTests: true,
    aiReview: true,
    reviewMode: "full",
    repairAttempts: 2,
    maxToolRounds: 5,
    maxToolCalls: 10,
    maxSandboxRuns: 6,
    maxToolSandboxRuns: 3
  })
});

export function getCodingWorkflowProfile(profileId, capabilities = {}) {
  const base = CODING_WORKFLOW_PROFILES[profileId] || CODING_WORKFLOW_PROFILES.balanced;
  if (capabilities.sandboxAvailable === false) {
    return Object.freeze({
      ...base,
      acceptanceTests: false,
      maxToolSandboxRuns: 0,
      maxSandboxRuns: 1,
      repairAttempts: 0,
      resourceAdjusted: true,
      sandboxUnavailable: true
    });
  }
  const memoryClass = capabilities.memoryClass || "high";
  if (!["unknown", "low", "moderate"].includes(memoryClass)) return base;

  // Conservative devices still get the same stages, but fewer model/sandbox
  // calls. These are ceilings, not promises: model and browser capabilities
  // may further reduce what can run.
  const limits = {
    quick: { maxToolRounds: 1, maxToolCalls: 2, maxToolSandboxRuns: 1, repairAttempts: 0 },
    balanced: { maxToolRounds: 2, maxToolCalls: 4, maxToolSandboxRuns: 1, repairAttempts: 1 },
    thorough: { maxToolRounds: 3, maxToolCalls: 6, maxToolSandboxRuns: 2, repairAttempts: 1 }
  }[base.id];
  return Object.freeze({
    ...base,
    ...limits,
    maxSandboxRuns: limits.maxToolSandboxRuns + 1 + limits.repairAttempts,
    resourceAdjusted: true,
    resourceClass: memoryClass
  });
}

export function getCodingWorkflowStages(profileId, options = {}) {
  const profile = getCodingWorkflowProfile(profileId, options.capabilities || {});
  const stages = ["understanding", "planning", "generation", "static-analysis"];
  if (profile.acceptanceTests && options.hasRunnableHtml && !profile.sandboxUnavailable) stages.push("acceptance-test-design");
  if (options.hasCode && !profile.sandboxUnavailable) stages.push("sandbox-test");
  if (profile.aiReview && options.hasCode) stages.push("ai-review");
  if (profile.aiReview && options.hasCode && profile.repairAttempts > 0) {
    stages.push("repair", "final-verification");
  }
  return stages;
}
