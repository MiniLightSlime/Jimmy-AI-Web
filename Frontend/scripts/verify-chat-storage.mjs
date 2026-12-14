import assert from "node:assert/strict";
import {
  CHAT_STORAGE_KEY,
  createChatId,
  createEmptyChatStore,
  getChatTitle,
  loadChatStore,
  normalizeChatStore,
  saveChatStore
} from "../src/chat-storage.js";

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}

const storage = new MemoryStorage();
assert.deepEqual(loadChatStore(storage), createEmptyChatStore(), "A first visit should start with an empty chat store.");

const messages = [
  { role: "system", content: "Do not persist system instructions." },
  { role: "user", content: "  Make a small\n  platform game  " },
  { role: "assistant", content: "Here is the implementation." }
];
const store = {
  version: 1,
  chats: [{
    id: "chat-1",
    mode: "chat",
    title: "A title",
    createdAt: 100,
    updatedAt: 200,
    messages
  }, {
    id: "coding-1",
    mode: "coding",
    title: "Coding task",
    createdAt: 110,
    updatedAt: 210,
    messages: [{ role: "user", content: "Review this function." }]
  }],
  activeChatIds: { chat: "chat-1", coding: "coding-1" }
};
assert.equal(saveChatStore(store, storage), true, "A valid chat store should save.");
assert.ok(storage.getItem(CHAT_STORAGE_KEY), "Chat data should be written under the stable storage key.");

const restored = loadChatStore(storage);
assert.equal(restored.chats.length, 2, "Chat and Coding histories should both be restored.");
assert.deepEqual(restored.activeChatIds, { chat: "chat-1", coding: "coding-1" });
assert.deepEqual(restored.chats[0].messages, [
  { role: "user", content: "  Make a small\n  platform game  " },
  { role: "assistant", content: "Here is the implementation." }
], "Only visible user and assistant messages should be persisted.");
assert.equal(getChatTitle(messages), "Make a small platform game");
assert.equal(getChatTitle([{ role: "assistant", content: "No user prompt" }]), "New chat");
assert.equal(getChatTitle([{ role: "user", content: "x".repeat(60) }]).length, 46,
  "Long chat titles should be shortened for the history list.");
assert.match(createChatId(123, 0.5), /^3f-zik0zk$/);

const malformed = normalizeChatStore({
  chats: [
    { id: "valid", mode: "chat", messages: [{ role: "user", content: "hello" }] },
    { id: "wrong-mode", mode: "idle-game", messages: [{ role: "user", content: "hello" }] },
    { id: "bad-role", mode: "chat", messages: [{ role: "system", content: "hidden" }] },
    { id: "valid", mode: "coding", messages: [{ role: "user", content: "duplicate" }] }
  ],
  activeChatIds: { chat: "wrong-mode", coding: "valid" }
});
assert.deepEqual(malformed.chats.map(chat => chat.id), ["valid"]);
assert.deepEqual(malformed.activeChatIds, { chat: null, coding: null },
  "Active chat references must match a valid saved chat in the same workspace.");

assert.equal(loadChatStore({
  getItem() { throw new Error("Storage unavailable"); }
}).chats.length, 0, "Unavailable storage should not prevent the app from starting.");
assert.equal(saveChatStore(store, {
  setItem() { throw new Error("Quota exceeded"); }
}), false, "A storage quota error should be reported to the caller.");

const largeChatList = Array.from({ length: 5000 }, (_, index) => ({
  id: "history-" + index,
  mode: index % 2 ? "coding" : "chat",
  messages: [{ role: "user", content: "Conversation " + index }]
}));
const largeStore = normalizeChatStore({
  chats: largeChatList,
  activeChatIds: { chat: "history-4998", coding: "history-4999" }
});
assert.equal(largeStore.chats.length, 5000, "Large saved histories should retain all valid conversations.");
assert.deepEqual(largeStore.activeChatIds, { chat: "history-4998", coding: "history-4999" },
  "Active chat lookup should remain correct with a large saved history.");

console.log("Chat storage tests passed.");
