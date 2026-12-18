const REQUIREMENT_SPLIT_PATTERN = /(?:^|\n)\s*(?:[-*•]\s+|\d+[.)]\s+)|(?<=[.!?])\s+/g;

export function buildCodingPlan(request) {
  const text = String(request || "").trim();
  const requirements = text
    .split(REQUIREMENT_SPLIT_PATTERN)
    .map(item => item.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter(item => item.length >= 8)
    .slice(0, 8)
    .map(item => item.slice(0, 160));
  const normalized = text.toLowerCase();
  const requiresTimeDrivenBehavior = /\b(passive|periodically|per second|every\s+\d+\s+(?:seconds?|minutes?)|over time|timer|countdown|scheduled|background task)\b/i.test(text);
  const implementationIntent = /\b(create|build|write|implement|develop|generate|make)\b/i.test(text) &&
    /\b(game|website|web app|application|program|script|code|html|python|tool|component|page|calculator|editor|dashboard)\b/i.test(text) &&
    !/\bhow\s+(?:do|can|to)\b|\bexplain\b|\bteach\b|\bshow me how\b|\b(?:essay|story|article|poem|email|message|report|tutorial|guide|overview)\b/i.test(text);
  const requiresInteractionBehavior = implementationIntent && /\b(click(?:er|ing)?|press|keyboard|interact(?:ion)?|input|submit|drag|select|toggle|control|button)\b/i.test(text);
  const singleFile = implementationIntent &&
    (/\b(single|one)\s+html\s+file\b|\bself[- ]contained\s+html\b/.test(normalized) ||
      /\b(single|one)\s+file\b/.test(normalized));
  return { requirements, implementationIntent, singleFile, requiresTimeDrivenBehavior, requiresInteractionBehavior };
}

export function buildCodingPlanInstruction(plan) {
  const requirements = Array.isArray(plan?.requirements) ? plan.requirements : [];
  const checklist = requirements.length
    ? "\nExplicit request checklist:\n" + requirements.map((item, index) => (index + 1) + ". " + item).join("\n")
    : "";
  const constraints = [
    plan?.singleFile ? "keep the requested implementation self-contained in one file" : ""
  ].filter(Boolean);
  const constraintList = constraints.length
    ? "\nDetected implementation constraints:\n- " + constraints.join("\n- ")
    : "";
  return "CODING PIPELINE: Interpret the user's request and derive functional requirements and acceptance criteria without assuming an application type, genre, or unrequested feature. Plan the necessary data/state, program structure, user interactions, event handling, lifecycle, and error handling. Implement the requested artifact directly; do not substitute a tutorial or overview. Build an internal requirement trace: for each requirement, identify the code that performs it, the trigger or input, the state/data it changes, and the observable result. Derive an acceptance test with a starting state, action or elapsed-time trigger, expected state change, and observable result. A label, comment, placeholder, or explanation does not count as implementation. When the request depends on recurring or time-driven behavior, implement a real lifecycle-driven timer or equivalent scheduler, update the relevant state, and keep the displayed result synchronized. Trace each important flow end-to-end and implement any missing step before responding. Use sensible defaults for unspecified details. Do not output the private plan unless asked." + checklist + constraintList;
}

export function inspectCodingImplementation(request, implementation) {
  const plan = buildCodingPlan(request);
  const code = String(implementation || "");
  const findings = [];
  const add = (category, detail) => findings.push({ category, detail });
  const expectsArtifact = plan.implementationIntent;
  const hasCodeArtifact = /`{3}|<!doctype\s+html|<html\b|<script\b|\bfunction\s+\w+\s*\(|\bclass\s+\w+\s*(?:\{|extends\b)|\b(?:const|let|var)\s+\w+\s*=|\bdef\s+\w+\s*\(|\basync\s+function\b/i.test(code);
  if (expectsArtifact && !hasCodeArtifact) {
    add("missing_artifact", "The request asks for a working implementation, but the response contains no recognizable code artifact.");
  }

  if (plan.requiresInteractionBehavior && !/\baddEventListener\s*\(|\bon(?:click|input|change|submit|keydown|keyup)\s*=|\.on(?:click|input|change|submit|keydown|keyup)\s*=/i.test(code)) {
    add("missing_interaction_wiring", "The request requires user interaction, but no recognizable event-handler wiring exists.");
  }

  if (plan.requiresTimeDrivenBehavior && !/\b(setInterval|setTimeout|requestAnimationFrame|requestIdleCallback|new\s+Worker)\b/.test(code)) {
    add("missing_time_driven_behavior", "The request depends on recurring or time-driven behavior, but the implementation contains no recognizable timer or scheduler.");
  }

  if (plan.singleFile) {
    if (/\bhtml\b/i.test(request) && !/<!doctype\s+html|<html\b/i.test(code)) {
      add("single_file_boundary", "The requested single-file HTML artifact does not contain an HTML document.");
    }
    if (/<script\b[^>]*\bsrc\s*=/i.test(code)) {
      add("single_file_boundary", "The requested single-file artifact references an external JavaScript file.");
    }
    if (/<link\b(?=[^>]*\brel\s*=\s*["']?stylesheet)(?=[^>]*\bhref\s*=)[^>]*>/i.test(code)) {
      add("single_file_boundary", "The requested single-file artifact references an external stylesheet.");
    }
  }

  return {
    passed: findings.length === 0,
    findings,
    requirementCount: plan.requirements.length,
    categories: [...new Set(findings.map(finding => finding.category))]
  };
}


/**
 * Resolve the Coding workflow into an explicit, predictable execution policy.
 * Profiles trade additional model calls for stronger verification; sandbox
 * execution and static checks remain available in every profile.
 */
export function getCodingPipelinePolicy(settings = {}) {
  const profile = ["fast", "balanced", "thorough"].includes(settings.profile)
    ? settings.profile
    : "balanced";
  const fullReview = profile === "thorough" || settings.fullReview === true;
  const maxRepairAttempts = settings.autoFix === false
    ? 0
    : profile === "thorough" ? 2 : profile === "balanced" ? 1 : 0;
  return {
    profile,
    generateAcceptanceTests: profile !== "fast",
    runSemanticReview: profile !== "fast",
    reviewMode: fullReview ? "full" : "requirements",
    maxRepairAttempts
  };
}
