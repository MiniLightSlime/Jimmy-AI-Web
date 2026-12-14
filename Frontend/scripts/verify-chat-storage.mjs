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
  removeItem(key) { this.values.delete(key); }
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
assert.ok(storage.getItem(CHAT_STORAGE_KEY), "Chat metadata should be written under the versioned index key.");
assert.ok(storage.getItem("jimmySavedChatV2:chat-1:0"), "Messages should be stored as independent records.");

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

const incrementalStorage = new MemoryStorage();
const incremental = normalizeChatStore({
  chats: [{
    id: "incremental",
    mode: "chat",
    title: "Incremental",
    createdAt: 1,
    updatedAt: 1,
    messages: [{ role: "user", content: "First message" }]
  }],
  activeChatIds: { chat: "incremental", coding: null }
});
assert.equal(saveChatStore(incremental, incrementalStorage), true);
incremental.chats[0].messages.push({ role: "assistant", content: "Second message" });
incremental.chats[0].updatedAt = 2;
assert.equal(saveChatStore(incremental, incrementalStorage, {
  normalized: true,
  writeAll: false,
  changedChatId: "incremental",
  changedMessageIndex: 1
}), true, "Appending one message should persist only that message and the small index.");
assert.deepEqual(loadChatStore(incrementalStorage).chats[0].messages, incremental.chats[0].messages);

const legacyStorage = new MemoryStorage();
legacyStorage.setItem("jimmySavedChatsV1", JSON.stringify(store));
const migrated = loadChatStore(legacyStorage);
assert.equal(migrated.chats.length, 2, "Legacy saved chats should migrate without data loss.");
assert.ok(legacyStorage.getItem(CHAT_STORAGE_KEY), "Migration should write the new index.");
assert.equal(legacyStorage.getItem("jimmySavedChatsV1"), null, "The legacy record should be removed after successful migration.");

class TemporarilyFailingStorage extends MemoryStorage {
  failWrites = false;
  setItem(key, value) {
    if (this.failWrites) throw new Error("Storage is temporarily full");
    super.setItem(key, value);
  }
}
const interruptedStorage = new TemporarilyFailingStorage();
interruptedStorage.setItem("jimmySavedChatsV1", JSON.stringify(store));
interruptedStorage.failWrites = true;
const interruptedMigration = loadChatStore(interruptedStorage);
assert.equal(interruptedStorage.getItem("jimmySavedChatsV1") !== null, true,
  "A failed migration must retain the original saved-chat record.");
interruptedStorage.failWrites = false;
assert.equal(saveChatStore(interruptedMigration, interruptedStorage, {
  normalized: true,
  writeAll: false,
  changedChatId: "chat-1",
  changedMessageIndex: 0
}), true, "A later incremental save should finish a previously interrupted migration.");
assert.equal(interruptedStorage.getItem("jimmySavedChatsV1"), null);
assert.equal(loadChatStore(interruptedStorage).chats.length, 2,
  "Finishing a migration must write every legacy message before publishing the new index.");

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
