export const CHAT_STORAGE_KEY = "jimmySavedChatsV1";

export function createEmptyChatStore() {
  return { version: 1, chats: [], activeChatIds: { chat: null, coding: null } };
}

function isValidMode(mode) {
  return mode === "chat" || mode === "coding";
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(message =>
      message && (message.role === "user" || message.role === "assistant") &&
      typeof message.content === "string"
    )
    .map(message => ({ role: message.role, content: message.content }));
}

export function getChatTitle(messages) {
  const firstUserMessage = Array.isArray(messages)
    ? messages.find(message =>
      message && message.role === "user" && typeof message.content === "string"
    )
    : null;
  const title = (firstUserMessage?.content || "")
    .replace(/\\s+/g, " ")
    .trim();
  if (!title) return "New chat";
  return title.length > 48 ? title.slice(0, 45).trimEnd() + "…" : title;
}

export function normalizeChatStore(value) {
  if (!value || typeof value !== "object" || !Array.isArray(value.chats)) {
    return createEmptyChatStore();
  }

  const seen = new Set();
  const chats = [];
  for (const candidate of value.chats) {
    if (!candidate || typeof candidate.id !== "string" || !candidate.id ||
        !isValidMode(candidate.mode) || seen.has(candidate.id)) continue;
    const messages = normalizeMessages(candidate.messages);
    if (!messages.length) continue;
    seen.add(candidate.id);
    const createdAt = Number(candidate.createdAt);
    const updatedAt = Number(candidate.updatedAt);
    chats.push({
      id: candidate.id,
      mode: candidate.mode,
      title: typeof candidate.title === "string" && candidate.title.trim()
        ? candidate.title.trim().slice(0, 80)
        : getChatTitle(messages),
      createdAt: Number.isFinite(createdAt) && createdAt > 0 ? createdAt : 0,
      updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : 0,
      messages
    });
  }

  // Build this once rather than scanning the entire chat list for each
  // active-workspace reference. This keeps restoration linear as history grows.
  const validChatModes = new Map(chats.map(chat => [chat.id, chat.mode]));
  const activeChatIds = { chat: null, coding: null };
  for (const mode of ["chat", "coding"]) {
    const id = value.activeChatIds?.[mode];
    if (typeof id === "string" && validChatModes.get(id) === mode) {
      activeChatIds[mode] = id;
    }
  }

  return { version: 1, chats, activeChatIds };
}

export function loadChatStore(storage = null) {
  try {
    const targetStorage = storage ?? globalThis.localStorage;
    const raw = targetStorage?.getItem(CHAT_STORAGE_KEY);
    return raw ? normalizeChatStore(JSON.parse(raw)) : createEmptyChatStore();
  } catch {
    return createEmptyChatStore();
  }
}

export function saveChatStore(store, storage = null) {
  try {
    const targetStorage = storage ?? globalThis.localStorage;
    if (!targetStorage || typeof targetStorage.setItem !== "function") return false;
    targetStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(normalizeChatStore(store)));
    return true;
  } catch {
    return false;
  }
}

export function createChatId(now = Date.now(), random = Math.random()) {
  return now.toString(36) + "-" + Math.floor(random * 0x100000000).toString(36);
}
