export const CODING_WORKFLOW_PROFILES = Object.freeze({
  quick: Object.freeze({
    id: "quick",
    label: "Quick",
    description: "Use up to 2 tool calls and 2 total sandbox runs: one model-requested run and the final check. Skip acceptance tests and AI review.",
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
    label: "Balanced",
    description: "Use up to 6 tool calls and 4 total sandbox runs: two model-requested runs, the final check, and one repair check. Add acceptance tests and one verified repair.",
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
    description: "Use up to 10 tool calls and 6 total sandbox runs: three model-requested runs, the final check, and two repair checks. Add broader review and up to two verified repairs.",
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

export function getCodingWorkflowProfile(profileId) {
  return CODING_WORKFLOW_PROFILES[profileId] || CODING_WORKFLOW_PROFILES.balanced;
}

export function getCodingWorkflowStages(profileId, options = {}) {
  const profile = getCodingWorkflowProfile(profileId);
  const stages = ["planning", "generation", "static-analysis"];
  if (profile.acceptanceTests && options.hasRunnableHtml) stages.push("acceptance-test-design");
  if (options.hasCode) stages.push("sandbox-test");
  if (profile.aiReview && options.hasCode) stages.push("ai-review");
  if (profile.aiReview && options.hasCode && profile.repairAttempts > 0) stages.push("final-verification");
  return stages;
}
