import assert from "node:assert/strict";
import { createStreamBatcher } from "../src/stream-batcher.js";

const scheduled = new Map();
const batches = [];
let nextTimerId = 0;
const batcher = createStreamBatcher({
  onBatch: value => batches.push(value),
  delayMs: 25,
  characterLimit: 5,
  schedule(callback, delay) {
    const id = ++nextTimerId;
    scheduled.set(id, { callback, delay });
    return id;
  },
  cancel(id) {
    scheduled.delete(id);
  }
});

batcher.push("ab");
assert.equal(scheduled.size, 1, "The first partial chunk should schedule a flush.");
assert.equal([...scheduled.values()][0].delay, 25);
batcher.push("cd");
assert.equal(scheduled.size, 1, "Additional chunks should reuse the pending timer.");
batcher.push("e");
assert.deepEqual(batches, ["abcde"], "Reaching the character limit should flush immediately.");
assert.equal(scheduled.size, 0, "An immediate flush should cancel its timer.");

batcher.push("later");
assert.deepEqual(batches, ["abcde", "later"], "A second batch should flush independently.");

batcher.push("pending");
const pendingTimer = [...scheduled.keys()][0];
batcher.flush();
assert.deepEqual(batches, ["abcde", "later", "pending"]);
assert.equal(scheduled.has(pendingTimer), false, "Manual flush should cancel the scheduled callback.");

batcher.push("discard");
const discardTimer = [...scheduled.keys()][0];
batcher.clear();
assert.equal(scheduled.has(discardTimer), false, "Clear should cancel a pending timer.");
batcher.flush();
assert.deepEqual(batches, ["abcde", "later", "pending"], "Clear should discard pending text.");

batcher.push(null);
batcher.push("");
batcher.push(42);
assert.equal(scheduled.size, 0, "Invalid or empty chunks should be ignored.");

assert.throws(
  () => createStreamBatcher({ onBatch: null }),
  /callback is required/,
  "A missing callback should fail early."
);

console.log("Stream batching tests passed.");
