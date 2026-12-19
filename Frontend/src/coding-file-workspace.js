const MAX_FILE_CONTENT_LENGTH = 120000;
const ALLOWED_EXTENSIONS = new Set([
  "txt", "md", "csv", "tsv", "json", "xml", "html", "htm", "css",
  "js", "mjs", "ts", "tsx", "jsx", "py", "java", "c", "cpp", "h",
  "rs", "go", "sh", "sql", "yaml", "yml", "toml", "ini", "log",
  "svg", "srt", "vtt", "tex"
]);

function validateFilename(value) {
  const filename = typeof value === "string" ? value.trim() : "";
  if (!filename || filename.includes("/") || filename.includes(String.fromCharCode(92)) || filename.includes("..") || !/^[a-z0-9 _().-]+$/i.test(filename) || !filename.includes(".")) {
    throw new Error("Use a simple filename with a supported extension; directories and path traversal are not allowed.");
  }
  const extension = filename.split(".").pop().toLowerCase();
  return { filename, extension };
}

export function createCodingFileWorkspace(attachments = []) {
  const files = Array.isArray(attachments) ? attachments : [];

  async function execute(name, args) {
    if (name === "list_files") {
      return {
        ok: true,
        files: files.map(file => ({
          filename: file.name,
          extension: file.extension || "",
          characters: String(file.generatedContent ?? file.content ?? "").length,
          source: file.isNew ? "created_this_task" : "user_attachment",
          modified: typeof file.generatedContent === "string"
        }))
      };
    }

    if (name === "read_file") {
      const filename = typeof args.filename === "string" ? args.filename : "";
      const file = files.find(item => item.name === filename);
      if (!file) throw new Error("No attached file has that exact filename. Use list_files first.");
      const content = String(file.generatedContent ?? file.content ?? "");
      return {
        ok: true,
        filename,
        content: content.slice(0, MAX_FILE_CONTENT_LENGTH),
        truncated: content.length > MAX_FILE_CONTENT_LENGTH
      };
    }

    if (name !== "write_file" && name !== "create_file") return null;

    const { filename, extension } = validateFilename(args.filename);
    if (typeof args.content !== "string" || !args.content.trim()) throw new Error("File content must be a non-empty string.");
    if (args.content.length > MAX_FILE_CONTENT_LENGTH) throw new Error("File content exceeds the 120,000-character task limit.");
    const existing = files.find(item => item.name === filename);

    if (name === "write_file") {
      if (!existing) throw new Error("The file does not exist in this task workspace. Use create_file for a new file.");
      existing.generatedContent = args.content;
    } else {
      if (existing) throw new Error("A file with that exact filename already exists. Use write_file to replace it.");
      if (!ALLOWED_EXTENSIONS.has(extension)) throw new Error("This file type is not supported for task-scoped file creation.");
      files.push({
        id: "created-" + files.length,
        name: filename,
        extension,
        kind: "text",
        isNew: true,
        file: new Blob([], { type: "text/plain;charset=utf-8" }),
        content: "",
        generatedContent: args.content
      });
    }

    return {
      ok: true,
      filename,
      charactersWritten: args.content.length,
      status: "staged_for_download",
      originalPreserved: true
    };
  }

  return {
    execute,
    getChangedFiles() {
      return files.filter(file => typeof file.generatedContent === "string");
    }
  };
}
