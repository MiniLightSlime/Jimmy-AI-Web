import assert from "node:assert/strict";
import { CODING_TOOL_DEFINITIONS, createCodingToolExecutor } from "../src/coding-tools.js";

assert.deepEqual(CODING_TOOL_DEFINITIONS.map(tool => tool.function.name), ["inspect_code", "run_html"]);
let sandboxCalls = 0;
const execute = createCodingToolExecutor({
  originalRequest: "Create a web app with a button.",
  runHtmlInSandbox: async html => {
    sandboxCalls += 1;
    assert.match(html, /<html/i);
    return { status: "passed", interactions: { tested: 1, responded: 1, unresponsive: [] }, errors: [] };
  }
});
const audit = await execute("inspect_code", { code: `<html><body><button onclick='this.textContent="Done"'>Go</button></body></html>` });
assert.equal(audit.requirementCount, 1);
assert.equal(audit.findingCount, 0);
const run = await execute("run_html", { html: "<html><body>Safe</body></html>" });
assert.equal(run.status, "passed");
assert.equal(run.interactions.responded, 1);
assert.equal(sandboxCalls, 1);
await assert.rejects(() => execute("run_html", { html: "<body>Not a complete document</body>" }), /complete HTML document/);
await execute("run_html", { html: "<html><body>Second run</body></html>" });
assert.equal(sandboxCalls, 2);
await assert.rejects(() => execute("run_html", { html: "<html><body>Third run</body></html>" }), /execution budget/);
await assert.rejects(() => execute("unknown_tool", {}), /Unknown or unavailable/);
await assert.rejects(() => execute("inspect_code", { code: "" }), /non-empty/);
console.log("Coding tool executor checks passed.");
