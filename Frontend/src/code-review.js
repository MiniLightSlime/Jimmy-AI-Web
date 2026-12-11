function addIssue(issues, code, severity, message) {
  if (!issues.some(issue => issue.code === code)) issues.push({ code, severity, message });
}

export function extractHtmlDocument(response) {
  const source = String(response ?? "").replace(/\r\n?/g, "\n");
  const fence = String.fromCharCode(96).repeat(3);
  const fenced = source.match(new RegExp(fence + "(?:html?|xhtml)\\s*\\n([\\s\\S]*?)" + fence, "i"));
  if (fenced) return fenced[1].trim();

  const start = source.search(/<!doctype\s+html|<html\b/i);
  if (start < 0) return null;
  const close = source.toLowerCase().lastIndexOf("</html>");
  return source.slice(start, close >= start ? close + 7 : undefined).trim();
}

function getCodeBlocks(source) {
  const fence = String.fromCharCode(96).repeat(3);
  return [...source.matchAll(new RegExp(fence + "(?:[a-z0-9_+#.-]+)?\\s*\\r?\\n([\\s\\S]*?)" + fence, "gi"))]
    .map(match => match[1])
    .filter(Boolean);
}

export function analyzeCodeResponse(originalRequest, response) {
  const request = String(originalRequest ?? "");
  const source = String(response ?? "");
  const html = extractHtmlDocument(source);
  const blocks = getCodeBlocks(source);
  const code = html || blocks.join("\n") || source;
  const issues = [];
  const hasCode = Boolean(html || blocks.length || /(?:<!doctype\s+html|<html\b|<script\b|(?:^|\n)\s*(?:const|let|var|function|class|import|export|def|func|fn|async)\b)/i.test(source));

  if (!hasCode) {
    return { hasCode: false, html: null, issues, blockingIssues: [], warnings: [] };
  }

  const htmlMode = Boolean(html);
  if (htmlMode) {
    const openScripts = (html.match(/<script\b/gi) || []).length;
    const closeScripts = (html.match(/<\/script\s*>/gi) || []).length;
    if (openScripts !== closeScripts) {
      addIssue(issues, "unbalanced-script", "blocking",
        "The HTML has an unclosed or unmatched script tag.");
    }

    const interactive = /<(?:button|input|select|textarea)\b|\brole\s*=\s*["']button/i.test(html);
    const hasInlineHandler = /\bon(?:click|submit|change|input)\s*=/i.test(html);
    const hasScript = openScripts > 0;
    const hasListener = /\baddEventListener\s*\(|\.(?:onclick|onsubmit|onchange|oninput)\s*=/i.test(code);
  if (hasInlineHandler) {
    addIssue(issues, "inline-handlers-blocked", "blocking",
      "Inline event handlers are blocked by the sandbox. Use addEventListener instead.");
  }
    if (interactive && !hasScript && !hasInlineHandler) {
      addIssue(issues, "interactive-without-script", "blocking",
        "The page contains interactive controls but no script or inline event handler to make them work.");
    } else if (interactive && hasScript && !hasInlineHandler && !hasListener) {
      addIssue(issues, "controls-without-handlers", "blocking",
        "The page has controls, but no event-handler registration was found. Check that the controls are connected.");
    }

    const ids = new Set([...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]));
    const references = [
      ...code.matchAll(/getElementById\s*\(\s*["']([^"']+)["']\s*\)/g),
      ...code.matchAll(/querySelector(?:All)?\s*\(\s*["']#([A-Za-z_][\w:.-]*)/g)
    ];
    for (const reference of references) {
      if (!ids.has(reference[1])) {
        addIssue(issues, "missing-element-reference", "warning",
          "The code references #" + reference[1] + ", but that ID is not present in the HTML. Verify that the element exists or is created dynamically.");
      }
    }
  }

  const numericStringAppend = /\.(?:textContent|innerText)\s*\+=\s*(\d+(?:\.\d+)?)(?=\s*(?:[;,)\n]|$))/g;
  if (numericStringAppend.test(code)) {
    addIssue(issues, "string-counter-increment", "blocking",
      "Adding a number directly to textContent or innerText concatenates text. Keep the counter as a number and assign its updated value.");
  }

  if (/\b(?:TODO|FIXME|not implemented|coming soon|placeholder button)\b/i.test(code)) {
    addIssue(issues, "unfinished-placeholder", "warning",
      "The response appears to contain a TODO, placeholder, or unfinished feature.");
  }

  if (/\bidle\b/i.test(request)) {
    if (!/\b(?:setInterval|setTimeout|requestAnimationFrame)\s*\(/i.test(code)) {
      addIssue(issues, "idle-no-passive-loop", "blocking",
        "The requested idle game has no visible passive production loop.");
    }
    if (!/\b(?:coin|coins|currency|money|cash|cents|balance|score|points)\b/i.test(html + "\n" + code)) {
      addIssue(issues, "idle-no-currency", "blocking",
        "The requested idle game has no identifiable currency, score, or resource display.");
    }
    if (!/\b(?:upgrade|buy|purchase|cost|price)\b/i.test(code)) {
      addIssue(issues, "idle-no-upgrade", "blocking",
        "The requested idle game has no identifiable purchasable upgrade.");
    }
    if (!/\b(?:income|per\s*second|production|automatic|auto\b|each\s+second|\/s\b)/i.test(code)) {
      addIssue(issues, "idle-no-income", "blocking",
        "The requested idle game does not appear to show or change an income/production rate.");
    }
  }

  const wantsCompleteHtml = /\b(?:single[- ]file|complete html|html page|web page|browser app|web app)\b/i.test(request);
  if (wantsCompleteHtml && htmlMode && !/(?:<!doctype\s+html|<html\b)/i.test(html)) {
    addIssue(issues, "incomplete-html-document", "blocking",
      "The request calls for a complete HTML page, but the response only contains an HTML fragment.");
  }

  return {
    hasCode,
    html,
    issues,
    blockingIssues: issues.filter(issue => issue.severity === "blocking"),
    warnings: issues.filter(issue => issue.severity !== "blocking")
  };
}

export function shouldRunAiCorrection(report) {
  return Boolean(report?.blockingIssues?.length);
}

export function isCorrectionAcceptable(before, after) {
  return Boolean(
    before?.blockingIssues?.length &&
    after?.hasCode &&
    after?.blockingIssues?.length === 0
  );
}

export function formatCodeIssues(issues) {
  return (issues || [])
    .map(issue => "- [" + issue.severity + "] " + issue.message)
    .join("\n");
}
