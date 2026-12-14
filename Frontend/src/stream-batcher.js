export function createStreamBatcher({
  onBatch,
  delayMs = 70,
  characterLimit = 14,
  schedule = setTimeout,
  cancel = clearTimeout
} = {}) {
  if (typeof onBatch !== "function") {
    throw new Error("A stream batch callback is required.");
  }

  let pending = "";
  let timer = null;

  function flush() {
    if (timer !== null) {
      cancel(timer);
      timer = null;
    }

    if (!pending) return;

    const batch = pending;
    pending = "";
    onBatch(batch);
  }

  function push(text) {
    if (typeof text !== "string" || !text) return;

    pending += text;

    if (pending.length >= characterLimit) {
      flush();
    } else if (timer === null) {
      timer = schedule(flush, delayMs);
    }
  }

  function clear() {
    if (timer !== null) cancel(timer);
    timer = null;
    pending = "";
  }

  return { push, flush, clear };
}
