const SANDBOX_TIMEOUT_MS = 5000;

function extractHtmlDocument(source) {
  const fenced = source.match(/```(?:html|htm)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : source;
  if (!/<(?:!doctype\s+html|html\b)/i.test(candidate)) return null;
  return candidate;
}

function buildSandboxDocument(html, nonce) {
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\'; base-uri \'none\';">';
  const bridge = `<script>
(() => {
  const nonce = ${JSON.stringify(nonce)};
  const errors = [];
  const send = (type, detail = {}) => parent.postMessage({ channel: "jimmy-sandbox", nonce, type, ...detail }, "*");
  addEventListener("error", event => {
    errors.push(String(event.message || "Script error"));
    send("error", { message: String(event.message || "Script error"), line: event.lineno || null });
  });
  addEventListener("unhandledrejection", event => {
    const message = String(event.reason?.stack || event.reason?.message || event.reason || "Unhandled promise rejection");
    errors.push(message);
    send("error", { message });
  });
  addEventListener("load", () => setTimeout(() => send("complete", { errors }), 100));
  send("ready");
})();
</script>`;
  let document = html.replace(/<head\b[^>]*>/i, match => match + csp);
  if (!/<head\b/i.test(document)) document = csp + document;
  if (/<\/body>/i.test(document)) return document.replace(/<\/body>/i, bridge + "</body>");
  return document + bridge;
}

export function extractRunnableHtml(source) {
  return extractHtmlDocument(String(source || ""));
}

export function runHtmlInSandbox(source, timeoutMs = SANDBOX_TIMEOUT_MS) {
  const html = extractHtmlDocument(String(source || ""));
  if (!html) return Promise.resolve({ status: "skipped", reason: "No complete HTML document was found." });

  return new Promise(resolve => {
    const iframe = document.createElement("iframe");
    const nonce = crypto.randomUUID();
    let settled = false;
    const errors = [];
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
      if (event.data.type === "complete") finish({ status: errors.length ? "failed" : "passed" });
    };
    const timer = setTimeout(() => finish({ status: "timeout", reason: "Execution exceeded the sandbox time limit." }), Math.max(1000, timeoutMs));
    addEventListener("message", onMessage);
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.cssText = "position:fixed;width:1px;height:1px;left:-10000px;top:0;border:0";
    iframe.srcdoc = buildSandboxDocument(html, nonce);
    document.body.append(iframe);
  });
}
