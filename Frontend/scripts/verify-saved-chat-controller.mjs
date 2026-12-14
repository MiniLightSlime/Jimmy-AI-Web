import assert from "node:assert/strict";
import { createSavedChatController } from "../src/saved-chat-controller.js";
import {
  createEmptyChatStore,
  createChatId,
  getChatTitle,
  saveChatStore,
  loadChatStore
} from "../src/chat-storage.js";

class FakeElement {
  constructor(tagName = "div") {
    this.tagName = tagName;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.className = "";
    this.textContent = "";
    this.hidden = false;
    this.value = "";
    this.parentNode = null;
    this.classList = {
      contains: name => this.className.split(/\s+/).includes(name)
    };
  }
  append(...nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  insertBefore(node, before) {
    node.parentNode = this;
    const index = before ? this.children.indexOf(before) : -1;
    if (index < 0) this.children.push(node);
    else this.children.splice(index, 0, node);
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(child => child !== this);
    this.parentNode = null;
  }
  querySelector(selector) {
    if (selector === ".saved-chat-empty") {
      return this.children.find(child => child.classList.contains("saved-chat-empty")) || null;
    }
    return null;
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener() {}
  focus() { this.focused = true; }
}

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

globalThis.document = { createElement: tag => new FakeElement(tag) };
const storage = new MemoryStorage();
globalThis.localStorage = storage;
const store = createEmptyChatStore();
const savedChatList = new FakeElement("ul");
const chatSaveStatus = new FakeElement("p");
const transcripts = { chat: [], coding: [] };
const conversations = { chat: [], coding: [] };
const pendingAttachments = { chat: [], coding: [] };
const scrolls = { chat: 0, coding: 0 };
const ui = Object.fromEntries(["chat", "coding"].map(mode => [mode, {
  input: new FakeElement("input"),
  messages: new FakeElement("div"),
  scroll: { scrollToBottom: () => { scrolls[mode] += 1; } },
  systemPrompt: { role: "system", content: mode + " system" }
}]));
let activeWorkspace = "chat";
let settingsOpen = true;
let confirmDelete = true;
let addMessageCalls = 0;

const controller = createSavedChatController({
  store,
  savedChatList,
  chatSaveStatus,
  saveChatStore,
  createChatId: () => createChatId(100, 0.5),
  getWorkspaceUI: mode => ui[mode],
  getWorkspaceWelcome: () => new FakeElement("div"),
  getWorkspaceTranscript: mode => transcripts[mode],
  setWorkspaceTranscript: (mode, messages) => { transcripts[mode] = messages; },
  setWorkspaceConversation: (mode, messages) => { conversations[mode] = messages; },
  updateWorkspaceModelContext: () => {},
  pendingAttachments,
  renderPendingAttachments: () => {},
  renderAssistantMarkdown: () => {},
  addMessage: (text, role) => {
    addMessageCalls += 1;
    const element = new FakeElement("div");
    element.textContent = text;
    element.role = role;
    return element;
  },
  getIsGenerating: () => false,
  getEngine: () => ({}),
  setActiveWorkspace: mode => { activeWorkspace = mode; },
  setSettingsOpen: value => { settingsOpen = value; },
  confirmDeleteChat: () => confirmDelete
});

transcripts.chat.push({ role: "user", content: "First message" });
assert.equal(controller.saveWorkspaceTranscript("chat"), true);
assert.equal(store.chats.length, 1);
assert.equal(store.chats[0].messages.length, 1);
assert.equal(store.chats[0].title, "First message");
assert.equal(storage.getItem("jimmySavedChatV2:" + store.chats[0].id + ":0") !== null, true);

transcripts.chat.push({ role: "assistant", content: "A reply" });
assert.equal(controller.saveWorkspaceTranscript("chat"), true);
assert.equal(store.chats[0].messages.length, 2);
assert.equal(storage.getItem("jimmySavedChatV2:" + store.chats[0].id + ":1") !== null, true);
assert.equal(savedChatList.children.length, 1, "Incremental saves should update the active list item without rebuilding the list.");
assert.equal(chatSaveStatus.dataset.saveState, "saved");

controller.renderWorkspaceTranscript("chat");
assert.equal(addMessageCalls, 2);
assert.equal(scrolls.chat, 1, "Transcript restoration should append without per-message scrolling, then scroll once.");

controller.openSavedChat(store.chats[0].id);
assert.equal(activeWorkspace, "chat");
assert.equal(settingsOpen, false);
assert.equal(transcripts.chat.length, 2);
assert.equal(ui.chat.input.focused, true);

controller.startNewChat("chat");
assert.equal(transcripts.chat.length, 0);
assert.equal(conversations.chat[0].content, "chat system");
assert.equal(store.activeChatIds.chat, null);

controller.deleteSavedChat(store.chats[0].id);
assert.equal(store.chats.length, 0);
assert.equal(savedChatList.children[0].className, "saved-chat-empty");
assert.equal(loadChatStore(storage).chats.length, 0, "Deleting a chat should remove its per-message records and index entry.");

console.log("Saved chat controller and incremental rendering tests passed.");
