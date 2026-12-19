import assert from "node:assert/strict";
import { CODING_TOOL_DEFINITIONS, createCodingToolExecutor } from "../src/coding-tools.js";

assert.deepEqual(CODING_TOOL_DEFINITIONS.map(tool => tool.function.name), ["list_files", "read_file", "write_file", "create_file", "inspect_code", "run_html"]);
let sandboxCalls = 0;
const attachments = [{
  name: "index.html", extension: "html", kind: "text",
  content: "<html><body>Original</body></html>",
  file: new Blob(["<html><body>Original</body></html>"], { type: "text/html" })
}];
const execute = createCodingToolExecutor({
  originalRequest: "Create a web app with a button.",
  attachments,
  runHtmlInSandbox: async html => {
    sandboxCalls += 1;
    assert.match(html, /<html/i);
    return { status: "passed", interactions: { tested: 1, responded: 1, unresponsive: [] }, errors: [] };
  }
});
const listed = await execute("list_files", {});
assert.equal(listed.files.length, 1);
assert.equal(listed.files[0].filename, "index.html");
const read = await execute("read_file", { filename: "index.html" });
assert.match(read.content, /Original/);
await assert.rejects(() => execute("read_file", { filename: "../private.txt" }), /exact filename/);
const written = await execute("write_file", { filename: "index.html", content: "<html><body>Updated</body></html>" });
assert.equal(written.status, "staged_for_download");
assert.equal(attachments[0].content.includes("Original"), true, "The user's original attachment content must remain unchanged.");
assert.equal(attachments[0].generatedContent.includes("Updated"), true);
const created = await execute("create_file", { filename: "app.js", content: "console.log('hello');" });
assert.equal(created.status, "staged_for_download");
assert.equal(attachments.length, 2);
assert.equal(execute.getChangedFiles().length, 2);
await assert.rejects(() => execute("create_file", { filename: "../escape.js", content: "bad" }), /path traversal/);
await assert.rejects(() => execute("create_file", { filename: "app.js", content: "duplicate" }), /already exists/);
await assert.rejects(() => execute("create_file", { filename: "app.exe", content: "bad" }), /not supported/);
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
