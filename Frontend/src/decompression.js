export async function decompressBytes(bytes, format, maxOutputBytes) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("This browser does not support the decompression API required to read this document.");
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.byteLength;
      if (total > maxOutputBytes) {
        await reader.cancel();
        throw new Error("Document expansion exceeded the safe decompression budget. The original file was not changed.");
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock?.();
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}
