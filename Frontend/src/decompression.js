export async function decompressBytes(bytes, format, maxOutputBytes) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("This browser does not support the decompression API required to read this document.");
  }
  const limit = Number.isFinite(maxOutputBytes) && maxOutputBytes >= 0
    ? maxOutputBytes
    : Number.MAX_SAFE_INTEGER;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  const reader = stream.getReader();
  let output = new Uint8Array(Math.min(64 * 1024, limit));
  let total = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      const chunk = result.value;
      if (total + chunk.byteLength > limit) {
        await reader.cancel();
        throw new Error("Document expansion exceeded the safe decompression budget. The original file was not changed.");
      }
      const required = total + chunk.byteLength;
      if (required > output.byteLength) {
        const capacity = Math.min(limit, Math.max(required, output.byteLength ? output.byteLength * 2 : 1024));
        const expanded = new Uint8Array(capacity);
        expanded.set(output.subarray(0, total));
        output = expanded;
      }
      output.set(chunk, total);
      total = required;
    }
  } finally {
    reader.releaseLock?.();
  }
  return output.subarray(0, total);
}
