import { createCodingFileWorkspace } from "./coding-file-workspace.js";
import { inspectCodingImplementation } from "./coding-pipeline.js";

export const CODING_TOOL_DEFINITIONS = Object.freeze([
  { type: "function", function: { name: "list_files", description: "List task-scoped attached and newly created files. This is not filesystem access.", parameters: { type: "object", properties: {}, additionalProperties: false } } },
  { type: "function", function: { name: "read_file", description: "Read an exact filename from the task-scoped file workspace.", parameters: { type: "object", properties: { filename: { type: "string" } }, required: ["filename"], additionalProperties: false } } },
  { type: "function", function: { name: "write_file", description: "Stage complete replacement contents for an existing attached file. The original is preserved and a downloadable copy is offered.", parameters: { type: "object", properties: { filename: { type: "string" }, content: { type: "string" } }, required: ["filename", "content"], additionalProperties: false } } },
  { type: "function", function: { name: "create_file", description: "Create a task-scoped text/code file that Jimmy offers as a download. No device filesystem is modified.", parameters: { type: "object", properties: { filename: { type: "string" }, content: { type: "string" } }, required: ["filename", "content"], additionalProperties: false } } },
  {
    type: "function",
    function: {
      name: "inspect_code",
      description: "Run Jimmy's static implementation checks against the user's coding request. Use this to check whether required behavior is visibly implemented before or after execution.",
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "The complete implementation to inspect." }
        },
        required: ["code"],
        additionalProperties: false
      }
    }
  },
  {
    type: "function",
    function: {
      name: "run_html",
      description: "Run an HTML document in Jimmy's restricted local browser sandbox. Returns load status, runtime errors, and safe interaction smoke-test results. Use this to verify browser behavior; it cannot run Python or arbitrary system commands.",
      parameters: {
        type: "object",
        properties: {
          html: { type: "string", description: "A complete HTML document to run." }
        },
        required: ["html"],
        additionalProperties: false
      }
    }
  }
]);

const MAX_CODE_LENGTH = 120000;

function validateText(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(label + " must be a non-empty string.");
  }
  if (value.length > MAX_CODE_LENGTH) {
    throw new Error(label + " exceeds Jimmy's " + MAX_CODE_LENGTH.toLocaleString() + "-character tool limit.");
  }
  return value;
}

function summarizeSandbox(result) {
  return {
    status: result?.status || "unavailable",
    reason: result?.reason || null,
    errorCategory: result?.errorCategory || null,
    errors: (Array.isArray(result?.errors) ? result.errors : []).slice(0, 8).map(error => ({
      message: String(error?.message || "Unknown runtime error").slice(0, 500),
      line: Number.isFinite(error?.line) ? error.line : null
    })),
    interactions: result?.interactions ? {
      tested: Number(result.interactions.tested) || 0,
      responded: Number(result.interactions.responded) || 0,
      unresponsive: (Array.isArray(result.interactions.unresponsive) ? result.interactions.unresponsive : []).slice(0, 8)
    } : null,
    lastStage: result?.lastStage || null
  };
}

export function createCodingToolExecutor({ originalRequest, runHtmlInSandbox, maxSandboxRuns = 2, attachments = [] }) {
  if (typeof runHtmlInSandbox !== "function") throw new TypeError("A sandbox runner is required.");

  const fileWorkspace = createCodingFileWorkspace(attachments);
  let sandboxRuns = 0;
  const sandboxRunLimit = Number.isFinite(Number(maxSandboxRuns))
    ? Math.max(0, Math.min(4, Math.floor(Number(maxSandboxRuns))))
    : 2;

  const executeCodingTool = async function executeCodingTool(name, args, signal) {
    if (signal?.aborted) throw new DOMException("The coding task was stopped.", "AbortError");
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      throw new Error("Tool arguments must be a JSON object.");
    }

    const fileResult = await fileWorkspace.execute(name, args);
    if (fileResult) return fileResult;

    if (name === "inspect_code") {
      const code = validateText(args.code, "code");
      const audit = inspectCodingImplementation(originalRequest, code);
      return {
        passed: audit.passed,
        requirementCount: audit.requirementCount,
        findingCount: audit.findings.length,
        findings: audit.findings.slice(0, 16).map(finding => ({
          category: finding.category,
          detail: String(finding.detail).slice(0, 500)
        }))
      };
    }

    if (name === "run_html") {
      const html = validateText(args.html, "html");
      if (!/<(?:!doctype\s+html|html\b)/i.test(html)) {
        throw new Error("run_html requires a complete HTML document.");
      }
      if (sandboxRuns >= sandboxRunLimit) {
        throw new Error("The sandbox execution budget for this workflow has been reached.");
      }
      sandboxRuns += 1;
      const result = await runHtmlInSandbox(html);
      if (signal?.aborted) throw new DOMException("The coding task was stopped.", "AbortError");
      return summarizeSandbox(result);
    }

    throw new Error("Unknown or unavailable Coding tool: " + String(name || "unnamed"));
  };
  executeCodingTool.getChangedFiles = fileWorkspace.getChangedFiles;
  return executeCodingTool;
}
