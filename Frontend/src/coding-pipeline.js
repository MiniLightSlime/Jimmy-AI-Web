const REQUIREMENT_SPLIT_PATTERN = /(?:^|\n)\s*(?:[-*•]\s+|\d+[.)]\s+)|(?<=[.!?])\s+/g;

export function buildCodingPlan(request) {
  const text = String(request || "").trim();
  const requirements = text
    .split(REQUIREMENT_SPLIT_PATTERN)
    .map(item => item.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter(item => item.length >= 8)
    .slice(0, 4)
    .map(item => item.slice(0, 120));
  const normalized = text.toLowerCase();
  const implementationIntent = /\b(create|build|write|implement|develop|generate|make)\b/i.test(text) &&
    /\b(game|website|web app|application|program|script|code|html|python|tool|component|page|calculator|editor|dashboard)\b/i.test(text) &&
    !/\bhow\s+(?:do|can|to)\b|\bexplain\b|\bteach\b|\bshow me how\b|\b(?:essay|story|article|poem|email|message|report|tutorial|guide|overview)\b/i.test(text);
  const singleHtmlFile = implementationIntent &&
    (/\b(single|one)\s+html\s+file\b|\bself[- ]contained\s+html\b/.test(normalized));
  return {
    requirements,
    implementationIntent,
    singleFile: singleHtmlFile,
    idleGame: implementationIntent && (/\bidle\s+game\b|cookie\s*clicker/.test(normalized)),
    passiveIncome: implementationIntent && (/\bpassive\s+income\b|\bincome\s+per\s+second\b|\bautomatic(?:ally)?\s+(?:earn|generate|produce)\b/.test(normalized)),
    clickMechanic: implementationIntent && (/\bclick(?:ing)?\b|\bclicker\b|\btap(?:ping)?\b/.test(normalized)),
    upgrades: implementationIntent && (/\bupgrade(?:s|d|ing)?\b|\bimprovements?\b/.test(normalized))
  };
}

export function buildCodingPlanInstruction(plan) {
  const requirements = Array.isArray(plan?.requirements) ? plan.requirements : [];
  const checklist = requirements.length
    ? "\nExplicit request checklist:\n" + requirements.map((item, index) => (index + 1) + ". " + item).join("\n")
    : "";
  const constraints = [
    plan?.singleFile ? "keep HTML, CSS, and JavaScript in one self-contained file" : "",
    plan?.idleGame ? "implement a functioning idle-game loop with real player progression" : "",
    plan?.clickMechanic ? "connect the game click/tap target to a meaningful state change" : "",
    plan?.passiveIncome ? "implement recurring passive-income updates, not just a displayed rate" : "",
    plan?.upgrades ? "make upgrades check affordability, deduct their cost, and change gameplay" : ""
  ].filter(Boolean);
  const constraintList = constraints.length
    ? "\nDetected implementation constraints:\n- " + constraints.join("\n- ")
    : "";
  return "CODING PIPELINE: First silently turn the user's request into a checklist. Plan the required state, functions, event handlers, file boundaries, and lifecycle before writing. Implement the requested artifact directly; when an implementation is requested, do not substitute a tutorial or a high-level overview. After drafting, trace every checklist item to concrete implementation. A visible control must have a working behavior, and a claimed feature must exist in executable code. Do not output the private plan unless the user asks for it." + checklist + constraintList;
}

export function inspectCodingImplementation(request, implementation) {
  const plan = buildCodingPlan(request);
  const code = String(implementation || "");
  const findings = [];
  const add = (category, detail) => findings.push({ category, detail });
  const expectsArtifact = plan.implementationIntent;
  const hasCodeArtifact = /\x60{3}|<!doctype\s+html|<html\b|<script\b|\bfunction\s+\w+\s*\(|\bclass\s+\w+\s*(?:\{|extends\b)|\b(?:const|let|var)\s+\w+\s*=|\bdef\s+\w+\s*\(|\basync\s+function\b/i.test(code);
  if (expectsArtifact && !hasCodeArtifact) {
    add("missing_artifact", "The request asks for a working implementation, but the response contains no recognizable code artifact.");
  }

  if (plan.singleFile) {
    if (!/<!doctype\s+html|<html\b/i.test(code)) {
      add("single_file_boundary", "The requested single-file HTML artifact does not contain an HTML document.");
    }
    if (/<script\b[^>]*\bsrc\s*=/i.test(code)) {
      add("single_file_boundary", "The requested single-file artifact references an external JavaScript file.");
    }
    if (/<link\b(?=[^>]*\brel\s*=\s*["']?stylesheet)(?=[^>]*\bhref\s*=)[^>]*>/i.test(code)) {
      add("single_file_boundary", "The requested single-file artifact references an external stylesheet.");
    }
  }

  if (plan.idleGame) {
    const hasClickHandler = /(?:cookie|clicker|canvas|gameArea|game-area|game-board)\w*\s*\.\s*addEventListener\s*\(\s*["'](?:click|pointerdown|touchstart)["']|(?:getElementById|querySelector)\s*\(\s*["'][^"']*(?:cookie|clicker|canvas|game)[^"']*["']\s*\)\s*\.\s*addEventListener\s*\(\s*["'](?:click|pointerdown|touchstart)["']|<[^>]*(?:id|class)\s*=\s*["'][^"']*(?:cookie|clicker)[^"']*["'][^>]*\bonclick\s*=/i.test(code);
    const hasCurrencyState = /\b(?:let|const|var)\s+(?:cookies?|currency|money|coins?|score|points?)\b|\b(?:cookies?|currency|money|coins?|score|points?)\s*=/i.test(code);
    const hasPassiveTimer = /\bsetInterval\s*\(|\bsetTimeout\s*\(/i.test(code);
    const hasPassiveRate = /\b(?:perSecond|per_sec|\w+PerSecond|\w+_per_second|passiveIncome|incomeRate)\b/i.test(code);
    const hasPurchaseDeduction = /\b(?:cookies?|currency|money|coins?|score|points?)\s*(?:-=|=\s*\w+\s*-\s*)/i.test(code) || /\b(?:spend|deduct|purchase)\w*\s*\(/i.test(code);
    const hasUpgradeMechanism = /\bupgrade\w*\b/i.test(code) && /\w*cost\b|\bprice\b|\bafford\w*\b|>=/i.test(code) && hasPurchaseDeduction;

    if (plan.clickMechanic && !hasClickHandler) {
      add("missing_interaction", "The requested click/tap mechanic has no detectable event handler.");
    }
    if (!hasCurrencyState) {
      add("missing_currency_state", "The idle game has no detectable currency or score state.");
    }
    if (plan.passiveIncome && (!hasPassiveTimer || !hasPassiveRate)) {
      add("missing_passive_income", "Passive income needs both a recurring update and a detectable income-rate value.");
    }
    if (plan.upgrades && !hasUpgradeMechanism) {
      add("missing_upgrade_purchase", "The requested upgrades lack a detectable upgrade and purchase-cost/affordability mechanism.");
    }
  }

  return {
    passed: findings.length === 0,
    findings,
    requirementCount: plan.requirements.length,
    categories: [...new Set(findings.map(finding => finding.category))]
  };
}
