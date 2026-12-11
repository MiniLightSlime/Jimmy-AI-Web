const SANDBOX_TIMEOUT_MS = 5000;

function extractHtmlDocument(source) {
  const text = String(source || "");
  const htmlPattern = /<(?:!doctype\s+html|html\b)/i;
  const fence = String.fromCharCode(96).repeat(3);
  let cursor = 0;
  while (true) {
    const blockStart = text.indexOf(fence, cursor);
    if (blockStart < 0) break;
    const lineEnd = text.indexOf("\n", blockStart + fence.length);
    if (lineEnd < 0) break;
    const blockEnd = text.indexOf(fence, lineEnd + 1);
    if (blockEnd < 0) break;
    const block = text.slice(lineEnd + 1, blockEnd);
    if (htmlPattern.test(block)) return block;
    cursor = blockEnd + fence.length;
  }
  return htmlPattern.test(text) ? text : null;
}
export function buildSandboxDocument(html, nonce) {
  const csp = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\'; base-uri \'none\'; navigate-to \'none\';\">";
  const bridge = [
    "<script>",
    "(() => {",
    "  const nonce = " + JSON.stringify(nonce) + ";",
    "  const errors = [];",
    "  const send = (type, detail = {}) => parent.postMessage({ channel: \"jimmy-sandbox\", nonce, type, ...detail }, \"*\");",
    "  addEventListener(\"error\", event => {",
    "    const message = String(event.message || \"Script error\");",
    "    errors.push(message);",
    "    send(\"error\", { message, line: event.lineno || null });",
    "  });",
    "  addEventListener(\"beforeunload\", event => {",
    "    event.preventDefault();",
    "    event.returnValue = \"\";",
    "    send(\"navigation-blocked\");",
    "  });",
    "  addEventListener(\"click\", event => {",
    "    const link = event.target?.closest?.(\"a[href]\");",
    "    if (link) event.preventDefault();",
    "  }, true);",
    "  addEventListener(\"submit\", event => event.preventDefault(), true);",
    "  addEventListener(\"unhandledrejection\", event => {",
    "    const message = String(event.reason?.stack || event.reason?.message || event.reason || \"Unhandled promise rejection\");",
    "    errors.push(message);",
    "    send(\"error\", { message });",
    "  });",
    "  addEventListener(\"load\", () => setTimeout(() => send(\"complete\", { errors }), 100));",
    "  send(\"ready\");",
    "})();",
    "<" + "/script>"
  ].join("\n");
  const withoutRefresh = String(html).replace(/<meta\b(?=[^>]*\bhttp-equiv\s*=\s*["']?refresh["']?)[^>]*>/gi, "");
  if (/<head\b[^>]*>/i.test(withoutRefresh)) {
    return withoutRefresh.replace(/<head\b[^>]*>/i, match => match + csp + bridge);
  }
  const head = "<head>" + csp + bridge + "</head>";
  if (/<html\b[^>]*>/i.test(withoutRefresh)) return withoutRefresh.replace(/<html\b[^>]*>/i, match => match + head);
  const doctype = (withoutRefresh.match(/^\s*<!doctype[^>]*>/i) || [""])[0];
  return doctype + "<html>" + head + withoutRefresh.slice(doctype.length) + "</html>";
}
export function extractRunnableHtml(source) {
  return extractHtmlDocument(String(source || ""));
}

export function findStaticCodeFindings(source) {
  const code = String(source || "");
  const findings = [];
  if (/\b(?:textContent|innerText)\s*\+=\s*1\b/.test(code) ||
      /\b(?:textContent|innerText)\s*=\s*[^;\n]*\b(?:textContent|innerText)\b[^;\n]*\+\s*1\b/.test(code)) {
    findings.push("Potential counter bug: adding 1 directly to textContent or innerText can concatenate text instead of incrementing a number. Update a numeric variable, then assign its value to the element.");
  }
  return findings;
}
export function runHtmlInSandbox(source, timeoutMs = SANDBOX_TIMEOUT_MS) {
  const input = String(source || "");
  const html = extractHtmlDocument(input);
  if (!html) {
    const errors = findStaticCodeFindings(input).map(message => ({ message, line: null }));
    return Promise.resolve({ status: "skipped", reason: "No complete HTML document was found.", errors });
  }

  return new Promise(resolve => {
    const iframe = document.createElement("iframe");
    const nonce = crypto.randomUUID();
    let settled = false;
    const errors = findStaticCodeFindings(html).map(message => ({ message, line: null }));
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      iframe.remove();
      resolve({ ...result, errors: [...errors] });
    };
    const onMessage = event => {
      if (event.source !== iframe.contentWindow || event.data?.channel !== "jimmy-sandbox" || event.data?.nonce !== nonce) return;
      if (event.data.type === "error") errors.push({ message: event.data.message, line: event.data.line || null });
      if (event.data.type === "navigation-blocked") errors.push({ message: "Generated HTML attempted to navigate away from the sandbox.", line: null });
      if (event.data.type === "complete") finish({ status: errors.length ? "failed" : "passed" });
    };
    const timer = setTimeout(() => finish({ status: "timeout", reason: "Execution exceeded the sandbox time limit." }), Math.max(1000, timeoutMs));
    addEventListener("message", onMessage);
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.referrerPolicy = "no-referrer";
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.cssText = "position:fixed;width:1px;height:1px;left:-10000px;top:0;border:0";
    iframe.srcdoc = buildSandboxDocument(html, nonce);
    document.body.append(iframe);
  });
}
