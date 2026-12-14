import { decompressBytes } from "./decompression.js";

const WINDOWS_1252 = new TextDecoder("windows-1252");
const MAX_PDF_STREAM_BYTES = 64 * 1024 * 1024;
const MAX_PDF_EXPANDED_BYTES = 128 * 1024 * 1024;

function latin1(bytes) {
  let value = "";
  for (let i = 0; i < bytes.length; i += 0x8000) value += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 0x8000)));
  return value;
}
function bytesFromLatin1(value) {
  return Uint8Array.from(value, character => character.charCodeAt(0) & 255);
}
async function readPdfBinary(file) {
  if (typeof file.stream !== "function") {
    return latin1(new Uint8Array(await file.arrayBuffer()));
  }
  const reader = file.stream().getReader();
  let binary = "";
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      binary += latin1(result.value);
    }
  } finally {
    reader.releaseLock?.();
  }
  return binary;
}
function parsePdfCMap(source) {
  const map = new Map();
  let codeLength = 2;
  for (const block of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) {
      codeLength = Math.max(codeLength, pair[1].length / 2);
      const target = Uint8Array.from({ length: pair[2].length / 2 }, (_, index) => parseInt(pair[2].slice(index * 2, index * 2 + 2), 16));
      let value = "";
      for (let index = 0; index + 1 < target.length; index += 2) value += String.fromCharCode((target[index] << 8) | target[index + 1]);
      map.set(pair[1].toUpperCase(), value);
    }
  }
  for (const block of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const range of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
      const start = parseInt(range[1], 16), end = parseInt(range[2], 16);
      codeLength = Math.max(codeLength, range[1].length / 2);
      if (range[4]) {
        const values = [...range[4].matchAll(/<([0-9a-f]+)>/gi)];
        for (let offset = 0; offset <= end - start && offset < values.length; offset += 1) {
          const key = (start + offset).toString(16).toUpperCase().padStart(range[1].length, "0");
          const target = Uint8Array.from({ length: values[offset][1].length / 2 }, (_, index) => parseInt(values[offset][1].slice(index * 2, index * 2 + 2), 16));
          let value = "";
          for (let index = 0; index + 1 < target.length; index += 2) value += String.fromCharCode((target[index] << 8) | target[index + 1]);
          map.set(key, value);
        }
      } else if (range[3]) {
        const first = parseInt(range[3], 16);
        for (let value = start; value <= end && value - start < 4096; value += 1) {
          const key = value.toString(16).toUpperCase().padStart(range[1].length, "0");
          const target = (first + value - start).toString(16).toUpperCase().padStart(range[3].length, "0");
          const bytes = Uint8Array.from({ length: target.length / 2 }, (_, index) => parseInt(target.slice(index * 2, index * 2 + 2), 16));
          let decoded = "";
          for (let index = 0; index + 1 < bytes.length; index += 2) decoded += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
          map.set(key, decoded);
        }
      }
    }
  }
  return map.size ? { map, codeLength } : null;
}
function decodePdfBytes(bytes, cmaps) {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let value = "";
    for (let index = 2; index + 1 < bytes.length; index += 2) value += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
    return value;
  }
  let best = "";
  for (const cmap of cmaps) {
    if (!cmap.codeLength || bytes.length % cmap.codeLength !== 0) continue;
    let value = "";
    for (let offset = 0; offset < bytes.length; offset += cmap.codeLength) {
      const key = [...bytes.subarray(offset, offset + cmap.codeLength)].map(byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
      value += cmap.map.get(key) || "";
    }
    if (value.length > best.length) best = value;
  }
  return best || new TextDecoder("windows-1252").decode(bytes);
}
function pdfString(token, cmaps) {
  if (token[0] === "<") {
    const hex = token.slice(1, -1).replace(/\s/g, ""), bytes = Uint8Array.from({ length: Math.ceil(hex.length / 2) }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
    return decodePdfBytes(bytes, cmaps);
  }
  const body = token.slice(1, -1);
  const bytes = [];
  for (let index = 0; index < body.length; index += 1) {
    let character = body[index];
    if (character === "\\" && index + 1 < body.length) {
      const next = body[++index];
      if (next === "n") character = "\n";
      else if (next === "r") character = "\r";
      else if (next === "t") character = "\t";
      else if (next === "b") character = "\b";
      else if (next === "f") character = "\f";
      else if (/[0-7]/.test(next)) {
        let octal = next;
        for (let count = 0; count < 2 && /[0-7]/.test(body[index + 1] || ""); count += 1) octal += body[++index];
        bytes.push(parseInt(octal, 8) & 255);
        continue;
      } else character = next;
    }
    bytes.push(character.charCodeAt(0) & 255);
  }
  return decodePdfBytes(new Uint8Array(bytes), cmaps);
}
function* readPdfStreams(binary, objectIds = null) {
  const objects = /(\d+)\s+\d+\s+obj\b/g;
  let match;
  while ((match = objects.exec(binary)) !== null) {
    const objectId = Number(match[1]);
    const bodyStart = objects.lastIndex;
    const nextEndObject = binary.indexOf("endobj", bodyStart);
    if (objectIds && !objectIds.has(objectId)) {
      if (nextEndObject >= 0) objects.lastIndex = nextEndObject + 6;
      continue;
    }
    const marker = /stream\r?\n/.exec(binary.slice(bodyStart, nextEndObject < 0 ? binary.length : nextEndObject));
    if (!marker) {
      if (nextEndObject >= 0) objects.lastIndex = nextEndObject + 6;
      continue;
    }
    const markerStart = bodyStart + marker.index;
    const dataStart = markerStart + marker[0].length;
    const header = binary.slice(bodyStart, markerStart);
    const declaredLength = Number((header.match(/\/Length\s+(\d+)\b/) || [])[1]);
    const streamEnd = binary.indexOf("endstream", dataStart);
    const hasLength = Number.isFinite(declaredLength) && declaredLength >= 0 && dataStart + declaredLength <= binary.length;
    if (!hasLength && streamEnd < 0) {
      if (nextEndObject >= 0) objects.lastIndex = nextEndObject + 6;
      continue;
    }
    let dataEnd = hasLength ? dataStart + declaredLength : streamEnd;
    if (!hasLength) while (dataEnd > dataStart && /[\r\n]/.test(binary[dataEnd - 1])) dataEnd -= 1;
    yield { objectId, header, bytes: bytesFromLatin1(binary.slice(dataStart, dataEnd)) };
    const endObject = binary.indexOf("endobj", dataEnd);
    objects.lastIndex = endObject >= 0 ? endObject + 6 : dataEnd;
  }
}
async function decodePdfStream(stream, maxOutputBytes) {
  let data = stream.bytes;
  if (/\/FlateDecode\b/.test(stream.header)) {
    data = await decompressBytes(data, "deflate", maxOutputBytes);
  } else if (/\/ASCIIHexDecode\b/.test(stream.header)) {
    const hex = latin1(data).replace(/[\s>]/g, "");
    if (Math.ceil(hex.length / 2) > maxOutputBytes) {
      throw new Error("PDF stream expansion exceeded the safe decompression budget.");
    }
    data = Uint8Array.from({ length: Math.floor(hex.length / 2) }, (_, index) => parseInt(hex.slice(index * 2, index * 2 + 2), 16));
  } else if (/\/ASCII85Decode\b/.test(stream.header)) {
    return null;
  }
  if (data.byteLength > maxOutputBytes) {
    throw new Error("PDF stream expansion exceeded the safe decompression budget.");
  }
  return data;
}
function pdfObjectReferences(source) {
  const references = new Set();
  for (const match of source.matchAll(/\/(?:Contents)\s*(?:\[\s*([\s\S]*?)\s*\]|(\d+\s+\d+\s+R))/g)) {
    const value = match[1] || match[2] || "";
    for (const reference of value.matchAll(/(\d+)\s+\d+\s+R/g)) references.add(Number(reference[1]));
  }
  return references;
}
export async function extractPdfText(file) {
  const binary = await readPdfBinary(file);
  const cmapReferences = new Set(
    [...binary.matchAll(/\/ToUnicode\s+(\d+)\s+\d+\s+R/g)].map(match => Number(match[1]))
  );
  const contentReferences = pdfObjectReferences(binary);
  const budget = { total: 0 };
  const cmaps = [];
  let expansionLimitError = null;

  if (cmapReferences.size) {
    for (const stream of readPdfStreams(binary, cmapReferences)) {
      const remaining = MAX_PDF_EXPANDED_BYTES - budget.total;
      let data;
      try {
        data = await decodePdfStream(stream, Math.min(MAX_PDF_STREAM_BYTES, remaining));
      } catch (error) {
        if (/safe decompression budget/i.test(String(error?.message || error))) expansionLimitError = error;
        continue;
      }
      if (!data) continue;
      budget.total += data.byteLength;
      const cmap = parsePdfCMap(latin1(data));
      if (cmap) cmaps.push(cmap);
    }
  }

  const pieces = [];
  const selectedContent = contentReferences.size ? contentReferences : null;
  for (const stream of readPdfStreams(binary, selectedContent)) {
    if (cmapReferences.has(stream.objectId)) continue;
    const remaining = MAX_PDF_EXPANDED_BYTES - budget.total;
    let data;
    try {
      data = await decodePdfStream(stream, Math.min(MAX_PDF_STREAM_BYTES, remaining));
    } catch (error) {
      if (/safe decompression budget/i.test(String(error?.message || error))) expansionLimitError = error;
      continue;
    }
    if (!data) continue;
    budget.total += data.byteLength;
    const streamText = latin1(data);
    for (const block of streamText.matchAll(/BT([\s\S]*?)ET/g)) {
      const operations = /(<[\da-f\s]+>|\((?:\\.|[^\\)])*\))\s*Tj|\[((?:.|\r|\n)*?)\]\s*TJ|[-+\d.]+\s+[-+\d.]+\s+Td|\bT\*/gi;
      let operation;
      while ((operation = operations.exec(block[1])) !== null) {
        if (operation[1]) pieces.push(pdfString(operation[1], cmaps));
        else if (operation[2] !== undefined) {
          for (const token of operation[2].matchAll(/<[\da-f\s]+>|\((?:\\.|[^\\)])*\)/gi)) {
            pieces.push(pdfString(token[0], cmaps));
          }
        } else pieces.push("\n");
      }
    }
  }

  const result = pieces.join("").replace(/[ \t]+\n/g, "\n").trim();
  if (!result) {
    if (expansionLimitError) throw expansionLimitError;
    throw new Error("No selectable text could be extracted. This PDF may be scanned, encrypted, or use an unsupported font encoding; image OCR is not available.");
  }
  return result;
}
