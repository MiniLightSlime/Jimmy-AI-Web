import { decompressBytes } from "./decompression.js";

const WINDOWS_1252 = new TextDecoder("windows-1252");
const MAX_PDF_STREAM_BYTES = 64 * 1024 * 1024;
const MAX_PDF_EXPANDED_BYTES = 128 * 1024 * 1024;
const PDF_SCAN_CHUNK_BYTES = 256 * 1024;
const MAX_PDF_OBJECTS = 200_000;
const MAX_PDF_OBJECT_HEADER_BYTES = 4 * 1024 * 1024;

function latin1(bytes) {
  let value = "";
  for (let i = 0; i < bytes.length; i += 0x8000) value += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 0x8000)));
  return value;
}
async function findPdfMarker(file, start, markers) {
  const longestMarker = Math.max(...markers.map(marker => marker.length));
  let offset = start;
  let carry = "";
  while (offset < file.size) {
    const end = Math.min(file.size, offset + PDF_SCAN_CHUNK_BYTES);
    const bytes = new Uint8Array(await file.slice(offset, end).arrayBuffer());
    const combined = carry + latin1(bytes);
    let found = null;
    for (const marker of markers) {
      const index = combined.indexOf(marker);
      if (index >= 0 && (!found || index < found.index)) found = { index, marker };
    }
    if (found) return { index: offset - carry.length + found.index, marker: found.marker };
    carry = combined.slice(-(longestMarker - 1));
    offset = end;
  }
  return null;
}
async function findPdfObject(file, start) {
  const pattern = /(?:^|[\s])(\d+)\s+\d+\s+obj\b/g;
  let offset = start;
  let carry = "";
  while (offset < file.size) {
    const end = Math.min(file.size, offset + PDF_SCAN_CHUNK_BYTES);
    const bytes = new Uint8Array(await file.slice(offset, end).arrayBuffer());
    const combined = carry + latin1(bytes);
    pattern.lastIndex = 0;
    const match = pattern.exec(combined);
    if (match) {
      return {
        objectId: Number(match[1]),
        bodyStart: offset - carry.length + match.index + match[0].length
      };
    }
    carry = combined.slice(-64);
    offset = end;
  }
  return null;
}
async function readPdfRangeText(file, start, end, maxBytes = MAX_PDF_OBJECT_HEADER_BYTES) {
  const length = end - start;
  if (length < 0 || length > maxBytes) {
    throw new Error("PDF object metadata exceeded the safe structural scan budget.");
  }
  return latin1(new Uint8Array(await file.slice(start, end).arrayBuffer()));
}
async function readPdfRangeBytes(file, start, end) {
  const length = end - start;
  if (length < 0 || length > MAX_PDF_STREAM_BYTES) {
    throw new Error("PDF stream input exceeded the safe decompression budget.");
  }
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}
function collectPdfReferences(header, cmapReferences, contentReferences) {
  for (const match of header.matchAll(/\/ToUnicode\s+(\d+)\s+\d+\s+R/g)) {
    cmapReferences.add(Number(match[1]));
  }
  for (const match of header.matchAll(/\/Contents\s*(?:\[\s*([\s\S]*?)\s*\]|(\d+\s+\d+\s+R))/g)) {
    const value = match[1] || match[2] || "";
    for (const reference of value.matchAll(/(\d+)\s+\d+\s+R/g)) {
      contentReferences.add(Number(reference[1]));
    }
  }
}
async function scanPdfObjects(file) {
  const streams = new Map();
  const cmapReferences = new Set();
  const contentReferences = new Set();
  let cursor = 0;
  let objectCount = 0;
  while (cursor < file.size) {
    const object = await findPdfObject(file, cursor);
    if (!object) break;
    objectCount += 1;
    if (objectCount > MAX_PDF_OBJECTS) {
      throw new Error("PDF contains more objects than the safe structural scan budget.");
    }
    const marker = await findPdfMarker(file, object.bodyStart, ["stream\r\n", "stream\n", "endobj"]);
    if (!marker) break;
    const header = await readPdfRangeText(file, object.bodyStart, marker.index);
    collectPdfReferences(header, cmapReferences, contentReferences);
    if (marker.marker === "endobj") {
      cursor = marker.index + 6;
      continue;
    }
    const streamStart = marker.index + marker.marker.length;
    const lengthMatch = header.match(/\/Length\s+(\d+)\b(?!\s+\d+\s+R)/);
    const declaredLength = lengthMatch ? Number(lengthMatch[1]) : Number.NaN;
    let streamEnd;
    let nextObject;
    if (Number.isSafeInteger(declaredLength) && declaredLength >= 0 && streamStart + declaredLength <= file.size) {
      streamEnd = streamStart + declaredLength;
      nextObject = await findPdfMarker(file, streamEnd, ["endobj"]);
    } else {
      const endStream = await findPdfMarker(file, streamStart, ["endstream"]);
      if (!endStream) break;
      streamEnd = endStream.index;
      const trailing = new Uint8Array(await file.slice(Math.max(streamStart, streamEnd - 2), streamEnd).arrayBuffer());
      if (trailing.at(-1) === 10) {
        streamEnd -= 1;
        if (trailing.length > 1 && trailing.at(-2) === 13) streamEnd -= 1;
      } else if (trailing.at(-1) === 13) {
        streamEnd -= 1;
      }
      nextObject = await findPdfMarker(file, endStream.index + 9, ["endobj"]);
    }
    if (!nextObject) break;
    streams.set(object.objectId, { objectId: object.objectId, header, start: streamStart, end: streamEnd });
    cursor = nextObject.index + 6;
  }
  return { streams, cmapReferences, contentReferences };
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

export async function extractPdfText(file) {
  const { streams, cmapReferences, contentReferences } = await scanPdfObjects(file);
  const budget = { total: 0 };
  const cmaps = [];
  let expansionLimitError = null;

  async function decodeObject(objectId, remaining) {
    const stream = streams.get(objectId);
    if (!stream) return null;
    const bytes = await readPdfRangeBytes(file, stream.start, stream.end);
    return decodePdfStream({ ...stream, bytes }, Math.min(MAX_PDF_STREAM_BYTES, remaining));
  }

  if (cmapReferences.size) {
    for (const objectId of cmapReferences) {
      const remaining = MAX_PDF_EXPANDED_BYTES - budget.total;
      let data;
      try {
        data = await decodeObject(objectId, remaining);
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
  const contentObjectIds = contentReferences.size ? contentReferences : streams.keys();
  for (const objectId of contentObjectIds) {
    if (cmapReferences.has(objectId)) continue;
    const remaining = MAX_PDF_EXPANDED_BYTES - budget.total;
    let data;
    try {
      data = await decodeObject(objectId, remaining);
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
