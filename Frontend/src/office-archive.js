import { decompressBytes } from "./decompression.js";

const UTF8 = new TextEncoder();
const DECODER = new TextDecoder("utf-8");
const MAX_EXPANDED_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_EXPANDED_ARCHIVE_BYTES = 128 * 1024 * 1024;
const MAX_XLSX_ROWS = 100_000;
const MAX_XLSX_COLUMNS = 16_384;
const MAX_XLSX_CELLS = 250_000;

function xmlDecode(value) {
  return String(value || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&#([0-9]+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function xmlEscape(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function attr(tag, name) {
  const match = String(tag).match(new RegExp(name + "=[\\\"']([^\\\"']*)[\\\"']", "i"));
  return match ? xmlDecode(match[1]) : "";
}

async function inflateRaw(bytes, maxOutputBytes = MAX_EXPANDED_ENTRY_BYTES) {
  return decompressBytes(bytes, "deflate-raw", maxOutputBytes);
}

function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("The Office file is not a valid ZIP package.");
  const count = view.getUint16(end + 10, true);
  if (count === 0xffff) throw new Error("This Office file uses ZIP64, which is not supported by the current document reader.");
  let cursor = view.getUint32(end + 16, true);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("Invalid Office package directory.");
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const directoryEnd = cursor + 46 + nameLength + extraLength + commentLength;
    if (directoryEnd > end || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error("The Office package contains unsupported ZIP64 or invalid directory data.");
    }
    if (flags & 1) throw new Error("Encrypted Office files are not supported.");
    const name = DECODER.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor = directoryEnd;
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error("Invalid Office package entry header.");
    }
    const localName = view.getUint16(localOffset + 26, true);
    const localExtra = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localName + localExtra;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) throw new Error("An Office package entry is truncated.");
    entries.set(name, {
      name,
      method,
      flags,
      crc,
      compressedSize,
      uncompressedSize,
      compressed: bytes.subarray(dataStart, dataEnd),
      data: null,
      loaded: false,
      changed: false
    });
  }
  return entries;
}

async function loadZipEntry(entries, name, budget = { total: 0 }) {
  const entry = entries.get(name);
  if (!entry) return null;
  if (entry.loaded) return entry.data;
  const remaining = MAX_EXPANDED_ARCHIVE_BYTES - budget.total;
  const limit = Math.min(MAX_EXPANDED_ENTRY_BYTES, remaining);
  if (entry.uncompressedSize > limit) {
    throw new Error("The requested Office document content exceeds the safe decompression budget. The original file was not changed.");
  }
  let data;
  if (entry.method === 0) data = entry.compressed;
  else if (entry.method === 8) data = await inflateRaw(entry.compressed, limit);
  else throw new Error("This Office file uses an unsupported compression method.");
  if (data.byteLength !== entry.uncompressedSize) {
    throw new Error("An Office package entry did not decompress to its declared size.");
  }
  budget.total += data.byteLength;
  entry.data = data;
  entry.loaded = true;
  return data;
}

async function deflateRaw(bytes) {
  if (typeof CompressionStream !== "function") return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
async function writeZip(entries) {
  if (entries.size > 0xffff) throw new Error("The edited Office package contains too many ZIP entries.");
  const local = [], central = [];
  let offset = 0;
  for (const [name, raw] of entries) {
    const nameBytes = UTF8.encode(name);
    let compressed, method, uncompressedSize, crc;
    if (raw && raw.changed === true) {
      const data = raw.data instanceof Uint8Array ? raw.data : UTF8.encode(String(raw.data ?? ""));
      const packed = await deflateRaw(data);
      if (packed && packed.length < data.length) {
        compressed = packed;
        method = 8;
      } else {
        compressed = data;
        method = 0;
      }
      uncompressedSize = data.length;
      crc = crc32(data);
    } else if (raw && raw.compressed instanceof Uint8Array) {
      compressed = raw.compressed;
      method = raw.method;
      uncompressedSize = raw.uncompressedSize;
      crc = raw.crc;
    } else {
      const data = raw instanceof Uint8Array ? raw : UTF8.encode(String(raw));
      const packed = await deflateRaw(data);
      if (packed && packed.length < data.length) {
        compressed = packed;
        method = 8;
      } else {
        compressed = data;
        method = 0;
      }
      uncompressedSize = data.length;
      crc = crc32(data);
    }

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, method, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0x0021, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, compressed.length, true);
    localView.setUint32(22, uncompressedSize, true);
    localView.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);
    local.push(localHeader, compressed);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, method, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0x0021, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, compressed.length, true);
    centralView.setUint32(24, uncompressedSize, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    central.push(centralHeader);
    offset += localHeader.length + compressed.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22), endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.size, true);
  endView.setUint16(10, entries.size, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...local, ...central, end], { type: "application/zip" });
}
function zipText(entries, path) {
  const entry = entries.get(path);
  return entry?.loaded && entry.data ? DECODER.decode(entry.data) : "";
}
function extractDocx(entries) {
  const xml = zipText(entries, "word/document.xml");
  if (!xml) throw new Error("The DOCX document body could not be read.");
  return [...xml.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map(match =>
    [...match[0].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map(part => xmlDecode(part[1])).join("")
  ).join("\n");
}
function replaceDocx(original, text) {
  const source = String(original);
  const rootTag = (source.match(/<w:document\b[^>]*>/) || [])[0] ||
    "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">";
  const sections = [...source.matchAll(/<w:sectPr\b[^>]*\/>|<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/g)];
  const section = sections.at(-1)?.[0] || "";
  const paragraphs = String(text).replace(/\r\n?/g, "\n").split("\n").map(line =>
    line ? "<w:p><w:r><w:t xml:space=\"preserve\">" + xmlEscape(line) + "</w:t></w:r></w:p>" : "<w:p/>"
  ).join("");
  return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" + rootTag + "<w:body>" + paragraphs + section + "</w:body></w:document>";
}
function colIndex(reference) {
  const letters = (String(reference).match(/^[A-Z]+/i) || [""])[0].toUpperCase();
  if (!letters) throw new Error("The XLSX worksheet contains an invalid cell reference.");
  let result = 0;
  for (const char of letters) {
    result = result * 26 + char.charCodeAt(0) - 64;
    if (result > MAX_XLSX_COLUMNS) {
      throw new Error("The XLSX worksheet exceeds the safe spreadsheet structure budget.");
    }
  }
  return result - 1;
}
function colName(index) {
  let n = index + 1, out = "";
  while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}
function sharedStrings(xml) {
  return [...String(xml).matchAll(/<si\b[\s\S]*?<\/si>/g)].map(match =>
    [...match[0].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(part => xmlDecode(part[1])).join("")
  );
}
function workbookSheets(entries) {
  const workbook = zipText(entries, "xl/workbook.xml"), rels = zipText(entries, "xl/_rels/workbook.xml.rels");
  const targets = new Map();
  for (const match of rels.matchAll(/<Relationship\b[^>]*\/?\s*>/g)) {
    const id = attr(match[0], "Id"), target = attr(match[0], "Target");
    if (id && target) targets.set(id, target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, ""));
  }
  const sheets = [];
  for (const match of workbook.matchAll(/<sheet\b[^>]*\/?\s*>/g)) {
    const name = attr(match[0], "name") || "Sheet", target = targets.get(attr(match[0], "r:id"));
    if (target && entries.has(target)) sheets.push({ name, path: target });
  }
  if (!sheets.length && entries.has("xl/worksheets/sheet1.xml")) sheets.push({ name: "Sheet1", path: "xl/worksheets/sheet1.xml" });
  return sheets;
}
function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? "\"" + text.replace(/"/g, "\"\"") + "\"" : text;
}
function worksheetCsv(xml, strings) {
  const rows = [];
  let parsedCells = 0;
  for (const row of String(xml).matchAll(/<row\\b[^>]*>([\\s\\S]*?)<\\/row>/g)) {
    const rowNumberText = attr(row[0], "r");
    let rowNumber = rowNumberText ? Number(rowNumberText) : null;
    if (rowNumber !== null && (!Number.isSafeInteger(rowNumber) || rowNumber < 1 || rowNumber > MAX_XLSX_ROWS)) {
      throw new Error("The XLSX worksheet exceeds the safe spreadsheet structure budget.");
    }
    const cells = [];
    for (const cell of row[1].matchAll(/<c\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/c>)/g)) {
      const ref = attr(cell[1], "r");
      const reference = String(ref).match(/^([A-Z]+)(\\d+)$/i);
      if (!reference) throw new Error("The XLSX worksheet contains an invalid cell reference.");
      const cellRowNumber = Number(reference[2]);
      if (!Number.isSafeInteger(cellRowNumber) || cellRowNumber < 1 || cellRowNumber > MAX_XLSX_ROWS) {
        throw new Error("The XLSX worksheet exceeds the safe spreadsheet structure budget.");
      }
      if (rowNumber === null) rowNumber = cellRowNumber;
      if (cellRowNumber !== rowNumber) {
        throw new Error("The XLSX worksheet contains a cell outside its declared row.");
      }
      const index = colIndex(reference[1]);
      parsedCells += 1;
      if (parsedCells > MAX_XLSX_CELLS || rowNumber * (index + 1) > MAX_XLSX_CELLS) {
        throw new Error("The XLSX worksheet exceeds the safe spreadsheet structure budget.");
      }
      const type = attr(cell[1], "t"), body = cell[2] || "";
      let value = "";
      if (type === "s") value = strings[Number((body.match(/<v>([\\s\\S]*?)<\\/v>/) || [])[1])] || "";
      else if (type === "inlineStr") value = [...body.matchAll(/<t\\b[^>]*>([\\s\\S]*?)<\\/t>/g)].map(x => xmlDecode(x[1])).join("");
      else value = xmlDecode((body.match(/<v>([\\s\\S]*?)<\\/v>/) || [])[1] || "");
      cells[index] = value;
    }
    if (rowNumber === null) rowNumber = rows.length + 1;
    if (!Number.isSafeInteger(rowNumber) || rowNumber < 1 || rowNumber > MAX_XLSX_ROWS) {
      throw new Error("The XLSX worksheet exceeds the safe spreadsheet structure budget.");
    }
    rows[rowNumber - 1] = cells;
  }
  const normalizedRows = Array.from({ length: rows.length }, (_, index) => rows[index] || []);
  const width = normalizedRows.reduce((max, row) => Math.max(max, row.length), 0);
  if (normalizedRows.length * width > MAX_XLSX_CELLS) {
    throw new Error("The XLSX worksheet exceeds the safe spreadsheet structure budget.");
  }
  return normalizedRows.map(row => Array.from({ length: width }, (_, index) => csvEscape(row[index] || "")).join(",")).join("\\n");
}
function parseCsv(source) {
  const rows = []; let row = [], field = "", quoted = false;
  const text = String(source).replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === "\"" && text[i + 1] === "\"") { field += "\""; i += 1; }
      else if (c === "\"") quoted = false;
      else field += c;
    } else if (c === "\"" && !field) quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = []; field = "";
    } else field += c;
  }
  if (row.length || field !== "" || !rows.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
function replaceWorksheet(original, csv) {
  const rows = parseCsv(csv);
  const xmlRows = rows.map((row, rowIndex) => "<row r=\"" + (rowIndex + 1) + "\">" + row.map((value, columnIndex) => {
    const ref = colName(columnIndex) + (rowIndex + 1), trimmed = value.trim();
    const numeric = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed) && Number.isFinite(Number(trimmed));
    return numeric ? "<c r=\"" + ref + "\"><v>" + Number(trimmed) + "</v></c>" :
      "<c r=\"" + ref + "\" t=\"inlineStr\"><is><t xml:space=\"preserve\">" + xmlEscape(value) + "</t></is></c>";
  }).join("") + "</row>").join("");
  let xml = String(original);
  const pairedSheetData = /<sheetData\b([^>]*)>[\s\S]*?<\/sheetData>/;
  const emptySheetData = /<sheetData\b([^>]*)\/>/;
  if (pairedSheetData.test(xml)) {
    xml = xml.replace(pairedSheetData, "<sheetData$1>" + xmlRows + "</sheetData>");
  } else if (emptySheetData.test(xml)) {
    xml = xml.replace(emptySheetData, match => {
      const attributes = (match.match(/^<sheetData\b([^>]*)\/>$/) || [])[1] || "";
      return "<sheetData" + attributes + ">" + xmlRows + "</sheetData>";
    });
  } else {
    throw new Error("The first worksheet does not contain a readable sheetData element.");
  }
  const lastCol = Math.max(1, rows.reduce((max, row) => Math.max(max, row.length), 0));
  const dimension = "<dimension ref=\"A1:" + colName(lastCol - 1) + Math.max(1, rows.length) + "\"/>";
  if (/<dimension\b/.test(xml)) xml = xml.replace(/<dimension\b[^>]*\/?\s*>/, dimension);
  else xml = xml.replace(/<worksheet\b[^>]*>/, match => match + dimension);
  return xml;
}

export async function readDocxText(file) {
  const entries = readZip(new Uint8Array(await file.arrayBuffer()));
  await loadZipEntry(entries, "word/document.xml");
  return extractDocx(entries);
}

export async function readXlsxText(file) {
  const entries = readZip(new Uint8Array(await file.arrayBuffer()));
  const budget = { total: 0 };
  for (const path of ["xl/sharedStrings.xml", "xl/workbook.xml", "xl/_rels/workbook.xml.rels"]) {
    await loadZipEntry(entries, path, budget);
  }
  const strings = sharedStrings(zipText(entries, "xl/sharedStrings.xml"));
  const sheets = workbookSheets(entries);
  if (!sheets.length) throw new Error("No readable worksheet was found in this XLSX file.");
  const sections = [];
  for (const sheet of sheets) {
    await loadZipEntry(entries, sheet.path, budget);
    sections.push("Worksheet: " + sheet.name + "\nCSV:\n" + worksheetCsv(zipText(entries, sheet.path), strings));
  }
  return sections.join("\n\n");
}

export async function createEditedDocx(file, text) {
  const entries = readZip(new Uint8Array(await file.arrayBuffer()));
  await loadZipEntry(entries, "word/document.xml");
  const original = zipText(entries, "word/document.xml");
  if (!original) throw new Error("The original DOCX document could not be reopened.");
  entries.set("word/document.xml", {
    name: "word/document.xml",
    data: UTF8.encode(replaceDocx(original, text)),
    changed: true
  });
  return writeZip(entries);
}

export async function createEditedXlsx(file, text) {
  const entries = readZip(new Uint8Array(await file.arrayBuffer()));
  const budget = { total: 0 };
  for (const path of ["xl/workbook.xml", "xl/_rels/workbook.xml.rels"]) {
    await loadZipEntry(entries, path, budget);
  }
  const sheets = workbookSheets(entries);
  if (!sheets.length) throw new Error("The original XLSX workbook could not be reopened.");
  await loadZipEntry(entries, sheets[0].path, budget);
  entries.set(sheets[0].path, {
    name: sheets[0].path,
    data: UTF8.encode(replaceWorksheet(zipText(entries, sheets[0].path), text)),
    changed: true
  });
  return writeZip(entries);
}
