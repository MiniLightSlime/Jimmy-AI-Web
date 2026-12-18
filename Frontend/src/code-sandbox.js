const SANDBOX_TIMEOUT_MS = 15000;
const SANDBOX_INIT_CHANNEL = "jimmy-sandbox-init";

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
    "  let interactionStarted = false;",
    "  let acceptanceTests = [];",
    "  let testsReceived = false;",
    "  const interactions = { tested: 0, responded: 0, unresponsive: [], skipped: 0 };",
    "  const snapshot = () => document.body ? document.body.innerText + \"|\" + Array.from(document.querySelectorAll(\"input,select,textarea,button,[role=button],[onclick]\")).map(el => [el.tagName, el.textContent, el.value, el.checked, el.disabled].join(\":\")).join(\"|\") : \"\";",
    "  const runAcceptanceTests = async () => {",
    "    const suite = { passed: 0, failed: 0, total: acceptanceTests.length, stepsPassed: 0, stepsFailed: 0, tests: [] };",
    "    for (const test of acceptanceTests) {",
    "      const result = { name: test.name, passed: true, steps: [] };",
    "      const baseline = new Map();",
    "      for (const plannedStep of test.steps) { try { if (!plannedStep.selector || baseline.has(plannedStep.selector)) continue; const target = document.querySelector(plannedStep.selector); if (!target) continue; const initialText = (target.innerText || target.textContent || \"\").trim(); const initialValue = target.matches(\"input,select,textarea\") ? nativeString(target.value) : initialText; baseline.set(plannedStep.selector, { text: initialText, value: initialValue, number: Number.parseFloat(initialValue.replace(/[^0-9+-.]/g, \"\")) }); } catch {} }",
    "      for (let index = 0; index < test.steps.length; index += 1) {",
    "        const step = test.steps[index]; let passed = false; let detail = \"\";",
    "        try {",
    "          if (step.action === \"wait\") { await new Promise(resolve => nativeSetTimeout(resolve, step.ms)); passed = true; }",
    "          else {",
    "            const element = document.querySelector(step.selector);",
    "            if (!element) throw new Error(\"No element matched selector: \" + step.selector);",
    "            if (step.action === \"click\") { if (element.disabled) throw new Error(\"Element is disabled\"); element.click(); passed = true; }",
    "            else if (step.action === \"fill\") { element.value = step.value; element.dispatchEvent(new Event(\"input\", { bubbles: true })); element.dispatchEvent(new Event(\"change\", { bubbles: true })); passed = true; }",
    "            else if (step.action === \"check\") { if (element.type !== \"checkbox\" && element.type !== \"radio\") throw new Error(\"Target is not a checkbox or radio input\"); element.checked = step.value; element.dispatchEvent(new Event(\"input\", { bubbles: true })); element.dispatchEvent(new Event(\"change\", { bubbles: true })); passed = true; }",
    "            else if (step.action === \"select\") { if (element.tagName !== \"SELECT\") throw new Error(\"Target is not a select element\"); element.value = step.value; element.dispatchEvent(new Event(\"change\", { bubbles: true })); passed = element.value === step.value; if (!passed) throw new Error(\"Requested option is not available\"); }",
    "            else if (step.assert) {",
    "              const text = (element.innerText || element.textContent || \"\").trim(); const value = element.matches(\"input,select,textarea\") ? nativeString(element.value) : text;",
    "              const number = Number.parseFloat(value.replace(/[^0-9+-.]/g, \"\")); const style = getComputedStyle(element); const rect = element.getBoundingClientRect();",
    "              if (step.assert === \"text_contains\") passed = text.includes(step.value);",
    "              else if (step.assert === \"text_equals\") passed = text === step.value;",
    "              else if (step.assert === \"text_changed\") passed = text !== baseline.get(step.selector)?.text;",
    "              else if (step.assert === \"value_equals\") passed = value === step.value;",
    "              else if (step.assert === \"value_changed\") passed = value !== baseline.get(step.selector)?.value;",
    "              else if (step.assert === \"visible\") passed = rect.width > 0 && rect.height > 0 && style.display !== \"none\" && style.visibility !== \"hidden\";",
    "              else if (step.assert === \"hidden\") passed = rect.width === 0 || rect.height === 0 || style.display === \"none\" || style.visibility === \"hidden\";",
    "              else if (step.assert === \"number_equals\") passed = number === step.value;",
    "              else if (step.assert === \"number_greater_than\") passed = number > step.value;",
    "              else if (step.assert === \"number_at_least\") passed = number >= step.value;",
    "              else if (step.assert === \"number_less_than\") passed = number < step.value;",
    "              else if (step.assert === \"number_increased\") passed = number > baseline.get(step.selector)?.number;",
    "              else if (step.assert === \"number_decreased\") passed = number < baseline.get(step.selector)?.number;",
    "              else throw new Error(\"Unsupported assertion\");",
    "              detail = \"Expected \" + step.assert + \" \" + step.value + \"; observed \" + (step.assert.startsWith(\"number_\") ? value : text).slice(0, 120);",
    "              if (!passed) throw new Error(detail);",
    "            } else throw new Error(\"Unsupported test action\");",
    "          }",
    "        } catch (error) { detail = nativeString(error?.message || error); passed = false; }",
    "        result.steps.push({ index, passed, action: step.action || step.assert || \"wait\", detail: detail.slice(0, 300) });",
    "        if (!passed) result.passed = false;",
    "        if (passed) suite.stepsPassed += 1; else suite.stepsFailed += 1;",
    "      }",
    "      if (result.passed) suite.passed += 1; else suite.failed += 1;",
    "      suite.tests.push(result);",
    "    }",
    "    return suite;",
    "  };",
    "  const runInteractionChecks = async () => {",
    "    const controls = Array.from(document.querySelectorAll(\"button,[role=button],[onclick],input:not([type=hidden]),select,textarea\")).filter(el => { const rect = el.getBoundingClientRect(); const style = getComputedStyle(el); return !el.disabled && rect.width > 0 && rect.height > 0 && style.visibility !== \"hidden\" && style.display !== \"none\"; }).slice(0, 12);",
    "    for (const control of controls) {",
    "      const label = (control.innerText || control.getAttribute(\"aria-label\") || control.name || control.id || control.type || control.tagName).trim().slice(0, 80);",
    "      if (control.tagName === \"INPUT\" && (control.type === \"file\" || control.type === \"reset\")) { interactions.skipped++; continue; }",
    "      const buttonLike = control.tagName === \"BUTTON\" || control.getAttribute(\"role\") === \"button\" || control.hasAttribute(\"onclick\") || control.tagName === \"INPUT\" && [\"button\", \"submit\", \"image\"].includes(control.type);",
    "      if ((buttonLike && /\\b(delete|remove|reset|clear|erase|quit|exit)\\b/i.test(label)) || control.type === \"reset\") { interactions.skipped++; continue; }",
    "      const before = snapshot();",
    "      try {",
    "        if (buttonLike) control.click();",
    "        else if (control.type === \"checkbox\" || control.type === \"radio\") { control.checked = !control.checked; control.dispatchEvent(new Event(\"input\", { bubbles: true })); control.dispatchEvent(new Event(\"change\", { bubbles: true })); }",
    "        else if (control.tagName === \"SELECT\" && control.options.length > 1) { control.selectedIndex = control.selectedIndex === 0 ? 1 : 0; control.dispatchEvent(new Event(\"change\", { bubbles: true })); }",
    "        else if (control.tagName === \"TEXTAREA\" || control.tagName === \"INPUT\" && [\"text\", \"search\", \"email\", \"url\", \"tel\", \"number\", \"range\", \"date\", \"datetime-local\", \"month\", \"week\", \"time\", \"color\", \"password\"].includes(control.type)) { control.value = control.type === \"number\" || control.type === \"range\" ? \"1\" : \"Jimmy test\"; control.dispatchEvent(new Event(\"input\", { bubbles: true })); control.dispatchEvent(new Event(\"change\", { bubbles: true })); }",
    "        else { interactions.skipped++; continue; }",
    "        await new Promise(resolve => nativeSetTimeout(resolve, 100));",
    "        interactions.tested++;",
    "        if (snapshot() !== before) interactions.responded++; else interactions.unresponsive.push(label);",
    "      } catch (error) { reportError(\"Interaction test failed for \" + label + \": \" + nativeString(error?.message || error)); }",
    "    }",
    "  };",
    "  const completeIfReady = () => {",
    "    if (!loaded || !port || !testsReceived || completionSent || interactionStarted) return;",
    "    interactionStarted = true;",
    "    runAcceptanceTests().then(testResults => runInteractionChecks().then(() => ({ testResults }))).then(({ testResults }) => { if (completionSent) return; completionSent = true; send(\"complete\", { errors, interactions, testResults }); }).catch(error => { reportError(\"Sandbox test runner failed: \" + nativeString(error?.message || error)); completionSent = true; send(\"complete\", { errors, interactions, testResults: { passed: 0, failed: 1, total: 1, tests: [] } }); });",
    "  };",
    "  addEventListener(\"message\", event => {",
    "    if (event.data?.channel !== \"jimmy-sandbox-init\" || !event.ports?.[0]) return;",
    "    nativeApply(nativeStopImmediatePropagation, event, []);",
    "    port = event.ports[0];",
    "    nativeApply(nativePortStart, port, []);",
    "    send(\"ready\");",
    "    port.onmessage = messageEvent => { if (messageEvent.data?.type !== \"run_tests\") return; acceptanceTests = Array.isArray(messageEvent.data.tests) ? messageEvent.data.tests : []; testsReceived = true; completeIfReady(); };",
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
  ].join("\n");
  const withoutRefresh = String(html).replace(/<meta\b(?=[^>]*\bhttp-equiv\s*=\s*[\"']?refresh[\"']?)[^>]*>/gi, "");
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

export function runHtmlInSandbox(source, timeoutMs = SANDBOX_TIMEOUT_MS, testPlan = null) {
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
      resolve({ ...result, interactions: result.interactions || null, lastStage, milestones: [...milestones], errors: [...errors] });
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
      if (event.data?.type === "ready") { markStage("bridge_ready"); parentPort.postMessage({ type: "run_tests", tests: Array.isArray(testPlan?.tests) ? testPlan.tests : [] }); return; }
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
      const testResults = event.data.testResults || null;
      finish({ status: errors.length ? "failed" : testResults?.failed > 0 ? "failed" : "passed", interactions: event.data.interactions || null, testResults });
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
