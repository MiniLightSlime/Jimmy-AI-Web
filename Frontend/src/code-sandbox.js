export const SANDBOX_LOAD_MESSAGE = "jimmy-sandbox-load";
export const SANDBOX_READY_MESSAGE = "jimmy-sandbox-ready";
export const SANDBOX_INSPECT_MESSAGE = "jimmy-sandbox-inspect";
export const SANDBOX_RESULT_MESSAGE = "jimmy-sandbox-result";

const SANDBOX_POLICY = [
  "default-src 'none'",
  "script-src blob:",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "worker-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "navigate-to 'none'",
  "prefetch-src 'none'"
].join("; ");

const MAX_SANDBOX_SOURCE_LENGTH = 750000;

function makeToken() {
  const bytes = new Uint8Array(16);
  try {
    globalThis.crypto.getRandomValues(bytes);
  } catch {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
}

function escapeAttribute(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function createBootstrap(token) {
  const lines = [
    "(() => {",
    "  \"use strict\";",
    "  const token = " + JSON.stringify(token) + ";",
    "  const errors = [];",
    "  const blockedRequests = [];",
    "  const nativeSetTimeout = window.setTimeout.bind(window);",
    "  const nativePortPostMessage = MessagePort.prototype.postMessage;",
    "  const stringify = value => {",
    "    try {",
    "      if (typeof value === \"string\") return value;",
    "      if (value && typeof value.message === \"string\") return value.message;",
    "      return JSON.stringify(value) || String(value);",
    "    } catch { return String(value); }",
    "  };",
    "  const addError = value => {",
    "    const message = stringify(value).slice(0, 300);",
    "    if (message && !errors.includes(message)) errors.push(message);",
    "  };",
    "  window.addEventListener(\"error\", event => addError(event.message || \"Uncaught script error\"));",
    "  window.addEventListener(\"unhandledrejection\", event => addError(\"Unhandled rejection: \" + stringify(event.reason)));",
    "  window.addEventListener(\"securitypolicyviolation\", event => {",
    "    const directive = event.violatedDirective || \"resource\";",
    "    const blocked = directive + (event.blockedURI && event.blockedURI !== \"inline\" ? \": \" + event.blockedURI : \"\");",
    "    if (!blockedRequests.includes(blocked)) blockedRequests.push(blocked);",
    "  });",
    "  const originalConsoleError = console.error.bind(console);",
    "  console.error = (...args) => {",
    "    addError(\"console.error: \" + args.map(stringify).join(\" \"));",
    "    originalConsoleError(...args);",
    "  };",
    "  function createMemoryStorage() {",
    "    const values = new Map();",
    "    return {",
    "      get length() { return values.size; },",
    "      key(index) { return [...values.keys()][index] ?? null; },",
    "      getItem(key) { key = String(key); return values.has(key) ? values.get(key) : null; },",
    "      setItem(key, value) { values.set(String(key), String(value)); },",
    "      removeItem(key) { values.delete(String(key)); },",
    "      clear() { values.clear(); }",
    "    };",
    "  }",
    "  try { Object.defineProperty(window, \"localStorage\", { configurable: true, value: createMemoryStorage() }); } catch {}",
    "  try { Object.defineProperty(window, \"sessionStorage\", { configurable: true, value: createMemoryStorage() }); } catch {}",
    "  const blockNetwork = name => (..._args) => {",
    "    if (!blockedRequests.includes(name)) blockedRequests.push(name);",
    "    return Promise.reject(new TypeError(\"Network access is disabled in the Jimmy sandbox.\"));",
    "  };",
    "  try { Object.defineProperty(window, \"fetch\", { configurable: true, writable: true, value: blockNetwork(\"fetch\") }); } catch {}",
    "  try { Object.defineProperty(window, \"XMLHttpRequest\", { configurable: true, writable: true, value: class BlockedXMLHttpRequest { open() { blockedRequests.push(\"XMLHttpRequest\"); throw new TypeError(\"Network access is disabled in the Jimmy sandbox.\"); } send() { blockedRequests.push(\"XMLHttpRequest\"); throw new TypeError(\"Network access is disabled in the Jimmy sandbox.\"); } setRequestHeader() {} } }); } catch {}",
    "  try { Object.defineProperty(window, \"WebSocket\", { configurable: true, writable: true, value: class BlockedWebSocket { constructor() { blockedRequests.push(\"WebSocket\"); throw new TypeError(\"Network access is disabled in the Jimmy sandbox.\"); } } }); } catch {}",
    "  try { Object.defineProperty(window, \"EventSource\", { configurable: true, writable: true, value: class BlockedEventSource { constructor() { blockedRequests.push(\"EventSource\"); throw new TypeError(\"Network access is disabled in the Jimmy sandbox.\"); } } }); } catch {}",
    "  try { Object.defineProperty(navigator, \"sendBeacon\", { configurable: true, value: () => { blockedRequests.push(\"sendBeacon\"); return false; } }); } catch {}",
    "  window.open = () => { blockedRequests.push(\"window.open\"); return null; };",
    "  window.alert = () => {};",
    "  window.confirm = () => false;",
    "  window.prompt = () => null;",
    "  document.addEventListener(\"click\", event => {",
    "    const target = event.target;",
    "    const fileInput = target?.matches?.(\"input[type=file]\") ? target : target?.closest?.(\"label\")?.control;",
    "    if (fileInput?.type === \"file\") { event.preventDefault(); event.stopImmediatePropagation(); blockedRequests.push(\"file-picker\"); }",
    "  }, true);",
    "  document.addEventListener(\"drop\", event => { event.preventDefault(); blockedRequests.push(\"file-drop\"); }, true);",
    "  document.addEventListener(\"dragover\", event => event.preventDefault(), true);",
    "  const blockFileApi = name => () => { blockedRequests.push(name); return Promise.reject(new DOMException(\"File access is disabled in the Jimmy sandbox.\", \"SecurityError\")); };",
    "  for (const name of [\"showOpenFilePicker\", \"showSaveFilePicker\", \"showDirectoryPicker\"]) { try { Object.defineProperty(window, name, { configurable: true, value: blockFileApi(name) }); } catch {} }",
    "  document.addEventListener(\"click\", event => { const link = event.target?.closest?.(\"a[href]\"); if (link && !String(link.getAttribute(\"href\") || \"\").startsWith(\"#\")) { event.preventDefault(); blockedRequests.push(\"link-navigation\"); } }, true);",
    "  const getText = () => (document.body?.innerText || document.body?.textContent || \"\").slice(0, 5000);",
    "  async function runProbe(probe) {",
    "    if (!probe || typeof probe !== \"object\") return null;",
    "    if (Array.isArray(probe.inputValues)) {",
    "      const selector = typeof probe.inputSelector === \"string\" ? probe.inputSelector : \"input\";",
    "      const inputs = [...document.querySelectorAll(selector)];",
    "      for (let index = 0; index < Math.min(inputs.length, probe.inputValues.length); index += 1) {",
    "        inputs[index].value = String(probe.inputValues[index]);",
    "        inputs[index].dispatchEvent(new Event(\"input\", { bubbles: true }));",
    "        inputs[index].dispatchEvent(new Event(\"change\", { bubbles: true }));",
    "      }",
    "    }",
    "    const selector = typeof probe.selector === \"string\" ? probe.selector : \"\";",
    "    let target = null;",
    "    try { target = selector ? document.querySelector(selector) : null; } catch {}",
    "    if (!target) return { found: false, text: getText() };",
    "    const before = getText();",
    "    target.click();",
    "    const waitMs = Math.max(0, Math.min(1000, Number(probe.waitMs) || 100));",
    "    await new Promise(resolve => nativeSetTimeout(resolve, waitMs));",
    "    const after = getText();",
    "    return { found: true, changed: before !== after, before, after, text: after };",
    "  }",
    "  window.addEventListener(\"message\", async event => {",
    "    if (event.source !== parent || event.data?.type !== " + JSON.stringify(SANDBOX_INSPECT_MESSAGE) + " || event.data?.token !== token) return;",
    "    event.stopImmediatePropagation();",
    "    const resultPort = event.ports?.[0];",
    "    if (!resultPort) return;",
    "    let probe = null;",
    "    try { probe = await runProbe(event.data.probe); } catch (error) { addError(\"Probe failed: \" + stringify(error)); }",
    "    const bodyDataset = {};",
    "    for (const attribute of [...(document.body?.attributes || [])]) {",
    "      if (attribute.name.startsWith(\"data-\")) bodyDataset[attribute.name] = attribute.value;",
    "    }",
    "    const result = {",
    "      title: document.title || \"\",",
    "      text: getText(),",
    "      buttonCount: document.querySelectorAll(\"button, [role='button'], input[type='button'], input[type='submit']\").length,",
    "      inputCount: document.querySelectorAll(\"input\").length,",
    "      scriptCount: document.querySelectorAll(\"script\").length,",
    "      hasDoctype: Boolean(document.doctype),",
    "      errors: errors.slice(0, 20),",
    "      blockedRequests: [...new Set(blockedRequests)].slice(0, 20),",
    "      bodyDataset,",
    "      probe",
    "    };",
    "    Reflect.apply(nativePortPostMessage, resultPort, [{ type: " + JSON.stringify(SANDBOX_RESULT_MESSAGE) + ", token, result }]);",
    "  }, true);",
    "  parent.postMessage({ type: " + JSON.stringify(SANDBOX_READY_MESSAGE) + ", token }, \"*\");",
    "})();"
  ];
  return "<script>" + lines.join("\n") + "</script>";
}

export function buildSandboxDocument(source, token = makeToken()) {
  const raw = String(source ?? "");
  if (raw.length > MAX_SANDBOX_SOURCE_LENGTH) {
    throw new Error("The HTML is too large to run in Jimmy's sandbox.");
  }
  const policy = '<meta http-equiv="Content-Security-Policy" content="' + escapeAttribute(SANDBOX_POLICY) + '">';
  const bootstrap = createBootstrap(token);
  let html = raw.trim();
  const documentStart = html.search(/<!doctype\s+html|<html\b/i);
  if (documentStart > 0) html = html.slice(documentStart);
  html = html.replace(/<link\b[^>]*\brel\s*=\s*["']?(?:preconnect|dns-prefetch|prefetch|prerender|preload|modulepreload)[^>]*>/gi, "");
  html = html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, "");

  if (!/<html\b/i.test(html)) {
    if (/<head\b/i.test(html) || /<body\b/i.test(html)) {
      html = "<!doctype html><html>" + html + "</html>";
    } else {
      html = "<!doctype html><html><head></head><body>" + html + "</body></html>";
    }
  }

  const head = /<head\b[^>]*>/i.exec(html);
  if (head) {
    const insertAt = head.index + head[0].length;
    return html.slice(0, insertAt) + policy + bootstrap + html.slice(insertAt);
  }

  const root = /<html\b[^>]*>/i.exec(html);
  if (root) {
    const insertAt = root.index + root[0].length;
    return html.slice(0, insertAt) + "<head>" + policy + bootstrap + "</head>" + html.slice(insertAt);
  }

  return "<!doctype html><html><head>" + policy + bootstrap + "</head><body>" + html + "</body></html>";
}

export function prepareSandboxDocument(source, token = makeToken()) {
  const html = buildSandboxDocument(source, token);
  const blobUrls = [];
  const preparedHtml = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (whole, attributes, scriptSource) => {
    if (/\bsrc\s*=/.test(attributes)) return whole;
    const typeMatch = /\btype\s*=\s*(["'])(.*?)\1/i.exec(attributes);
    const scriptType = typeMatch ? typeMatch[2].toLowerCase() : "";
    if (scriptType && !/(?:javascript|ecmascript|module)/i.test(scriptType)) return whole;
    const url = URL.createObjectURL(new Blob([scriptSource], { type: "text/javascript" }));
    blobUrls.push(url);
    return "<script" + attributes + ' src="' + url + '"></script>';
  });
  return { html: preparedHtml, blobUrls };
}

function createSandboxFrame(title) {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("allow", "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; payment 'none'; usb 'none'; serial 'none'; hid 'none'; bluetooth 'none'; midi 'none'; display-capture 'none'; fullscreen 'none'");
  frame.referrerPolicy = "no-referrer";
  frame.title = title;
  return frame;
}

function startSandboxFrame(frame, prepared) {
  frame.srcdoc = prepared.html;
  frame._jimmySandboxBlobUrls = prepared.blobUrls;
}

export function inspectHtmlInSandbox(source, options = {}) {
  const timeoutMs = Math.max(500, Math.min(15000, Number(options.timeoutMs) || 3500));
  const token = makeToken();
  const prepared = prepareSandboxDocument(source, token);
  const frame = createSandboxFrame("Jimmy automated code check");
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;opacity:0;pointer-events:none;";
  return new Promise(resolve => {
    let settled = false;
    let resultPort = null;
    let inspectionStarted = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      options.signal?.removeEventListener("abort", onAbort);
      resultPort?.close();
      for (const url of prepared.blobUrls) URL.revokeObjectURL(url);
      frame.remove();
      resolve(result);
    };
    const onAbort = () => finish({ status: "stopped", errors: [], blockedRequests: [], probe: null });
    const onMessage = event => {
      if (event.source !== frame.contentWindow || event.data?.token !== token ||
          event.data?.type !== SANDBOX_READY_MESSAGE || inspectionStarted) return;
      inspectionStarted = true;
      try {
        const channel = new MessageChannel();
        resultPort = channel.port1;
        resultPort.onmessage = messageEvent => {
          if (messageEvent.data?.type !== SANDBOX_RESULT_MESSAGE || messageEvent.data?.token !== token) return;
          finish({ status: "executed", ...messageEvent.data.result });
        };
        frame.contentWindow.postMessage({
          type: SANDBOX_INSPECT_MESSAGE,
          token,
          probe: options.probe || null
        }, "*", [channel.port2]);
      } catch {
        finish({ status: "error", errors: ["The sandbox could not receive its inspection request."], blockedRequests: [], probe: null });
      }
    };
    const timer = window.setTimeout(() => finish({
      status: "timeout",
      errors: ["The sandbox did not finish loading and responding within " + timeoutMs + " ms."],
      blockedRequests: [],
      probe: null
    }), timeoutMs);
    window.addEventListener("message", onMessage);
    options.signal?.addEventListener("abort", onAbort, { once: true });
    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    document.body.append(frame);
    startSandboxFrame(frame, prepared);
  });
}

export function disposeHtmlPreview(frame) {
  if (!frame) return;
  for (const url of frame._jimmySandboxBlobUrls || []) URL.revokeObjectURL(url);
  frame._jimmySandboxBlobUrls = [];
  frame.remove();
}

export function mountHtmlPreview(container, source) {
  if (!container) throw new Error("A preview container is required.");
  const token = makeToken();
  const prepared = prepareSandboxDocument(source, token);
  const frame = createSandboxFrame("Jimmy HTML preview");
  frame.className = "code-preview-frame";
  container.replaceChildren(frame);
  startSandboxFrame(frame, prepared);
  return frame;
}
