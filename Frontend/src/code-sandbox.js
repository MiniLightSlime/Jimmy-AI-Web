const SANDBOX_TIMEOUT_MS = 15000;
const SANDBOX_INIT_CHANNEL = "jimmy-sandbox-init";

function extractHtmlDocument(source) {
  const text = String(source || "");
  const htmlPattern = /<(?:!doctype\\s+html|html\\b)/i;
  const fence = String.fromCharCode(96).repeat(3);
  let cursor = 0;
  while (true) {
    const blockStart = text.indexOf(fence, cursor);
    if (blockStart < 0) break;
    const lineEnd = text.indexOf("\\n", blockStart + fence.length);
    if (lineEnd < 0) break;
    const blockEnd = text.indexOf(fence, lineEnd + 1);
    if (blockEnd < 0) break;
    const block = text.slice(lineEnd + 1, blockEnd);
    if (htmlPattern.test(block)) return block;
    cursor = blockEnd + fence.length;
  }
  return htmlPattern.test(text) ? text : null;
}

export function buildSandboxDocument(html) {
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\'; base-uri \'none\'; navigate-to \'none\';">';
  const bridge = [
    "<script>",
    "(() => {",
    "  let port = null;",
    "  let loaded = false;",
    "  let completionSent = false;",
    "  const errors = [];",
    "  const nativeApply = Reflect.apply;",
    "  const nativeString = String;",
    "  const nativeSetTimeout = setTimeout;",
    "  const nativeArrayPush = Array.prototype.push;",
    "  const nativePortPostMessage = MessagePort.prototype.postMessage;",
    "  const nativePortStart = MessagePort.prototype.start;",
    "  const nativeStopImmediatePropagation = Event.prototype.stopImmediatePropagation;",
    "  const send = (type, detail = {}) => {",
    "    if (port) nativeApply(nativePortPostMessage, port, [{ type, ...detail }]);",
    "  };",
    "  const reportError = (message, line = null, type = \"error\") => {",
    "    nativeApply(nativeArrayPush, errors, [{ type, message: nativeString(message || \"Script error\"), line }]);",
    "  };",
    "  const completeIfReady = () => {",
    "    if (!loaded || !port || completionSent) return;",
    "    completionSent = true;",
    "    send(\"complete\", { errors });",
    "  };",
    "  addEventListener(\"message\", event => {",
    "    if (event.data?.channel !== \"jimmy-sandbox-init\" || !event.ports?.[0]) return;",
    "    nativeApply(nativeStopImmediatePropagation, event, []);",
    "    port = event.ports[0];",
    "    nativeApply(nativePortStart, port, []);",
    "    send(\"ready\");",
    "    completeIfReady();",
    "  }, true);",
    "  addEventListener(\"error\", event => {",
    "    reportError(nativeString(event.message || \"Script error\"), event.lineno || null);",
    "  }, true);",
    "  addEventListener(\"beforeunload\", event => {",
    "    event.preventDefault();",
    "    event.returnValue = \"\";",
    "    reportError(\"Generated HTML attempted to navigate away from the sandbox.\", null, \"navigation-blocked\");",
    "  });",
    "  addEventListener(\"click\", event => {",
    "    const link = event.target?.closest?.(\"a[href]\");",
    "    if (link) event.preventDefault();",
    "  }, true);",
    "  addEventListener(\"submit\", event => event.preventDefault(), true);",
    "  addEventListener(\"unhandledrejection\", event => {",
    "    const message = nativeString(event.reason?.stack || event.reason?.message || event.reason || \"Unhandled promise rejection\");",
    "    reportError(message);",
    "  });",
    "  addEventListener(\"load\", event => {",
    "    if (!event.isTrusted) return;",
    "    nativeSetTimeout(() => { loaded = true; send(\"document_loaded\"); completeIfReady(); }, 250);",
    "  });",
    "  // Announce only after the private-port listener is installed. The parent",
    "  // transfers the port in response, avoiding a load-event/bridge-start race.",
    "  parent.postMessage({ channel: \"jimmy-sandbox-init\", type: \"bridge_booted\" }, \"*\");",
    "})();",
    "<" + "/script>"
  ].join("\\n");
  const withoutRefresh = String(html).replace(/<meta\\b(?=[^>]*\\bhttp-equiv\\s*=\\s*[\"']?refresh[\"']?)[^>]*>/gi, "");
  if (/<head\\b[^>]*>/i.test(withoutRefresh)) {
    return withoutRefresh.replace(/<head\\b[^>]*>/i, match => match + csp + bridge);
  }
  const head = "<head>" + csp + bridge + "</head>";
  if (/<html\\b[^>]*>/i.test(withoutRefresh)) return withoutRefresh.replace(/<html\\b[^>]*>/i, match => match + head);
  const doctype = (withoutRefresh.match(/^\\s*<!doctype[^>]*>/i) || [""])[0];
  return doctype + "<html>" + head + withoutRefresh.slice(doctype.length) + "</html>";
}

export function extractRunnableHtml(source) {
  return extractHtmlDocument(String(source || ""));
}

export function runHtmlInSandbox(source, timeoutMs = SANDBOX_TIMEOUT_MS) {
  const html = extractHtmlDocument(String(source || ""));
  if (!html) {
    return Promise.resolve({ status: "skipped", reason: "No complete HTML document was found.", errors: [] });
  }
  if (typeof MessageChannel !== "function") {
    return Promise.resolve({ status: "skipped", reason: "This browser does not support private sandbox messaging.", errors: [] });
  }

  return new Promise(resolve => {
    const iframe = document.createElement("iframe");
    const channel = new MessageChannel();
    const parentPort = channel.port1;
    let settled = false;
    let portTransferred = false;
    let lastStage = "created";
    const milestones = ["created"];
    let timer = null;
    const errors = [];
    const markStage = stage => {
      lastStage = stage;
      if (milestones.at(-1) !== stage) milestones.push(stage);
    };

    const removeListeners = () => {
      window.removeEventListener("message", onBridgeBooted, true);
      iframe.removeEventListener("load", onFrameLoad);
    };
    const finish = result => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      removeListeners();
      parentPort.onmessage = null;
      parentPort.close();
      if (!portTransferred) channel.port2.close();
      iframe.remove();
      resolve({ ...result, lastStage, milestones: [...milestones], errors: [...errors] });
    };
    const onBridgeBooted = event => {
      if (event.source !== iframe.contentWindow ||
          event.data?.channel !== SANDBOX_INIT_CHANNEL ||
          event.data?.type !== "bridge_booted" ||
          portTransferred) return;
      markStage("bridge_booted");
      try {
        iframe.contentWindow.postMessage({ channel: SANDBOX_INIT_CHANNEL }, "*", [channel.port2]);
        portTransferred = true;
        markStage("port_transferred");
      } catch {
        finish({ status: "failed", reason: "The sandbox could not establish a private message channel.", errorCategory: "message_channel_transfer" });
      }
    };
    const onFrameLoad = () => markStage("iframe_loaded");

    parentPort.onmessage = event => {
      if (event.data?.type === "ready") { markStage("bridge_ready"); return; }
      if (event.data?.type === "document_loaded") { markStage("document_loaded"); return; }
      if (event.data?.type !== "complete") return;
      markStage("completion_received");
      const reportedErrors = Array.isArray(event.data.errors) ? event.data.errors : [];
      for (const item of reportedErrors) {
        if (!item || typeof item.message !== "string") continue;
        errors.push({
          message: item.message.slice(0, 2000),
          line: Number.isFinite(item.line) ? item.line : null
        });
      }
      finish({ status: errors.length ? "failed" : "passed" });
    };
    parentPort.start();
    window.addEventListener("message", onBridgeBooted, true);
    iframe.addEventListener("load", onFrameLoad);

    timer = setTimeout(() => {
      const errorCategory = !milestones.includes("bridge_booted")
        ? "bridge_startup_timeout"
        : !milestones.includes("bridge_ready")
          ? "port_handshake_timeout"
          : "document_completion_timeout";
      finish({
        status: "timeout",
        errorCategory,
        reason: "The sandbox did not complete its startup and page-load checks within the 15-second window. Last successful stage: " + lastStage + ". This watchdog cannot interrupt synchronous JavaScript that blocks the browser thread."
      });
    }, Math.max(1000, timeoutMs));

    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.referrerPolicy = "no-referrer";
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.cssText = "position:fixed;width:1px;height:1px;left:-10000px;top:0;border:0";
    iframe.srcdoc = buildSandboxDocument(html);
    document.body.append(iframe);
  });
}
