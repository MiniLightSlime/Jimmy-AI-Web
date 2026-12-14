const MAX_METADATA_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 100_000;
const decoder = new TextDecoder();

function requireBytes(view, offset, length, message = "GGUF truncated") {
  if (offset + length > view.byteLength) throw new Error(message);
}

function readU64(view, state) {
  requireBytes(view, state.offset, 8);
  const value = view.getBigUint64(state.offset, true);
  state.offset += 8;
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("GGUF length too large");
  return Number(value);
}

function readU32(view, state) {
  requireBytes(view, state.offset, 4);
  const value = view.getUint32(state.offset, true);
  state.offset += 4;
  return value;
}

function readString(bytes, view, state) {
  const length = readU64(view, state);
  const end = state.offset + length;
  if (end > bytes.length) throw new Error("GGUF string truncated");
  const value = decoder.decode(bytes.subarray(state.offset, end));
  state.offset = end;
  return value;
}

function skipValue(bytes, view, state, type, depth = 0) {
  if (depth > 4) throw new Error("GGUF array nesting limit exceeded");

  const fixedSizes = {
    0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1,
    10: 8, 11: 8, 12: 8
  };

  if (type === 8) {
    readString(bytes, view, state);
    return;
  }

  if (type === 9) {
    const elementType = readU32(view, state);
    const count = readU64(view, state);
    if (count > MAX_ENTRIES) throw new Error("GGUF array too large");
    for (let index = 0; index < count; index += 1) {
      skipValue(bytes, view, state, elementType, depth + 1);
    }
    return;
  }

  const size = fixedSizes[type];
  if (!size) throw new Error("Unsupported GGUF value type");
  requireBytes(view, state.offset, size, "GGUF value truncated");
  state.offset += size;
}

function readValue(bytes, view, state, type) {
  if (type === 8) return readString(bytes, view, state);
  if (type === 4) return readU32(view, state);

  if (type === 5) {
    requireBytes(view, state.offset, 4);
    const value = view.getInt32(state.offset, true);
    state.offset += 4;
    return value;
  }

  if (type === 10 || type === 11) {
    requireBytes(view, state.offset, 8);
    const value = type === 10
      ? view.getBigUint64(state.offset, true)
      : view.getBigInt64(state.offset, true);
    state.offset += 8;
    return Number(value);
  }

  skipValue(bytes, view, state, type);
  return null;
}

export async function inspectGgufMetadata(file) {
  const output = {
    identity: "",
    architecture: "",
    contextLength: null,
    hasIdentityMetadata: false,
    truncated: false
  };

  if (!file || typeof file.slice !== "function" || !Number.isFinite(Number(file.size))) {
    return output;
  }

  const bytes = new Uint8Array(await file.slice(
    0,
    Math.min(Number(file.size), MAX_METADATA_BYTES)
  ).arrayBuffer());

  if (bytes.length < 24 || String.fromCharCode(...bytes.subarray(0, 4)) !== "GGUF") {
    output.truncated = true;
    return output;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const state = { offset: 4 };
  const metadata = new Map();

  try {
    const version = readU32(view, state);
    if (version < 2 || version > 3) throw new Error("Unsupported GGUF version");

    readU64(view, state); // Tensor count.
    const entryCount = readU64(view, state);
    if (entryCount > MAX_ENTRIES) throw new Error("Too many GGUF entries");

    const wantedKey = /^(general\\.(?:name|basename|finetune|organization|architecture|source\\.url|source\\.repo_url)|[a-z0-9_-]+\\.context_length)$/i;
    for (let index = 0; index < entryCount; index += 1) {
      const key = readString(bytes, view, state);
      const type = readU32(view, state);
      if (wantedKey.test(key)) metadata.set(key, readValue(bytes, view, state, type));
      else skipValue(bytes, view, state, type);
    }

    output.architecture = String(metadata.get("general.architecture") || "");
    output.identity = [
      "general.name",
      "general.basename",
      "general.finetune",
      "general.organization",
      "general.source.url",
      "general.source.repo_url"
    ].map(key => metadata.get(key))
      .filter(value => typeof value === "string" && value.trim())
      .join(" ");
    output.hasIdentityMetadata = Boolean(output.identity);

    const architectureKey = output.architecture
      ? output.architecture + ".context_length"
      : "";
    const fallbackContext = [...metadata.entries()]
      .find(([key]) => key.endsWith(".context_length"))?.[1];
    const rawContext = metadata.has(architectureKey)
      ? metadata.get(architectureKey)
      : fallbackContext;
    const contextLength = Number(rawContext);
    if (Number.isFinite(contextLength) && contextLength > 0) {
      output.contextLength = contextLength;
    }
  } catch {
    output.truncated = true;
  }

  return output;
}
