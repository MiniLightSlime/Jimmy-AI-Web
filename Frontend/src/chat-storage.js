export const CHAT_STORAGE_KEY = "jimmySavedChatsV2";
const LEGACY_CHAT_STORAGE_KEY = "jimmySavedChatsV1";
const CHAT_MESSAGE_PREFIX = "jimmySavedChatV2:";

export function createEmptyChatStore() {
  return { version: 2, chats: [], activeChatIds: { chat: null, coding: null } };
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

function messageKey(chatId, index) {
  return CHAT_MESSAGE_PREFIX + chatId + ":" + index;
}

export function getChatTitle(messages) {
  const firstUserMessage = Array.isArray(messages)
    ? messages.find(message =>
      message && message.role === "user" && typeof message.content === "string"
    )
    : null;
  const title = (firstUserMessage?.content || "")
    .replace(/\s+/g, " ")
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

  const validChatModes = new Map(chats.map(chat => [chat.id, chat.mode]));
  const activeChatIds = { chat: null, coding: null };
  for (const mode of ["chat", "coding"]) {
    const id = value.activeChatIds?.[mode];
    if (typeof id === "string" && validChatModes.get(id) === mode) {
      activeChatIds[mode] = id;
    }
  }

  return { version: 2, chats, activeChatIds };
}

function readIndex(storage) {
  try {
    const raw = storage?.getItem(CHAT_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value?.version === 2 && Array.isArray(value.chats) ? value : null;
  } catch {
    return null;
  }
}

export function loadChatStore(storage = null) {
  try {
    const targetStorage = storage ?? globalThis.localStorage;
    if (!targetStorage || typeof targetStorage.getItem !== "function") return createEmptyChatStore();

    const index = readIndex(targetStorage);
    if (index) {
      const chats = [];
      for (const metadata of index.chats) {
        if (!metadata || typeof metadata.id !== "string" || !Number.isInteger(metadata.messageCount)) continue;
        const count = Math.max(0, Math.min(metadata.messageCount, 100000));
        const messages = [];
        for (let i = 0; i < count; i += 1) {
          const raw = targetStorage.getItem(messageKey(metadata.id, i));
          if (!raw) continue;
          try {
            const message = JSON.parse(raw);
            if (message && (message.role === "user" || message.role === "assistant") &&
                typeof message.content === "string") {
              messages.push({ role: message.role, content: message.content });
            }
          } catch {
            // Ignore an individual damaged message while preserving the rest of the chat.
          }
        }
        chats.push({ ...metadata, messages });
      }
      return normalizeChatStore({ version: 2, chats, activeChatIds: index.activeChatIds });
    }

    const legacyRaw = targetStorage.getItem(LEGACY_CHAT_STORAGE_KEY);
    if (!legacyRaw) return createEmptyChatStore();
    const migrated = normalizeChatStore(JSON.parse(legacyRaw));
    if (saveChatStore(migrated, targetStorage, { normalized: true, writeAll: true })) {
      try { targetStorage.removeItem?.(LEGACY_CHAT_STORAGE_KEY); } catch {}
    }
    return migrated;
  } catch {
    return createEmptyChatStore();
  }
}

export function saveChatStore(store, storage = null, options = {}) {
  try {
    const targetStorage = storage ?? globalThis.localStorage;
    if (!targetStorage || typeof targetStorage.setItem !== "function") return false;
    const normalized = options.normalized === true ? store : normalizeChatStore(store);
    const previousIndex = readIndex(targetStorage);
    const previousCounts = new Map((previousIndex?.chats || []).map(chat => [chat.id, chat.messageCount]));
    const legacyPending = !previousIndex && Boolean(targetStorage.getItem(LEGACY_CHAT_STORAGE_KEY));
    const removedIds = Array.isArray(options.removedChatIds) ? options.removedChatIds : [];
    const changedChat = options.changedChatId
      ? normalized.chats.find(chat => chat.id === options.changedChatId)
      : null;
    const writeAll = legacyPending || (options.writeAll !== false && !options.changedChatId);

    if (options.changedChatId && !changedChat) return false;
    if (writeAll) {
      for (const chat of normalized.chats) {
        for (let i = 0; i < chat.messages.length; i += 1) {
          targetStorage.setItem(messageKey(chat.id, i), JSON.stringify(chat.messages[i]));
        }
      }
    } else if (changedChat) {
      if (Number.isInteger(options.changedMessageIndex)) {
        const index = options.changedMessageIndex;
        const message = changedChat.messages[index];
        if (!message) return false;
        targetStorage.setItem(messageKey(changedChat.id, index), JSON.stringify(message));
      } else {
        for (let i = 0; i < changedChat.messages.length; i += 1) {
          targetStorage.setItem(messageKey(changedChat.id, i), JSON.stringify(changedChat.messages[i]));
        }
      }
    }

    const index = {
      version: 2,
      chats: normalized.chats.map(chat => ({
        id: chat.id,
        mode: chat.mode,
        title: chat.title,
        createdAt: chat.createdAt,
        updatedAt: chat.updatedAt,
        messageCount: chat.messages.length
      })),
      activeChatIds: { ...normalized.activeChatIds }
    };
    targetStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(index));
    if (legacyPending) {
      try { targetStorage.removeItem?.(LEGACY_CHAT_STORAGE_KEY); } catch {}
    }

    const nextCounts = new Map(index.chats.map(chat => [chat.id, chat.messageCount]));
    for (const [chatId, oldCount] of previousCounts) {
      const nextCount = nextCounts.get(chatId) ?? 0;
      for (let i = nextCount; i < oldCount; i += 1) {
        try { targetStorage.removeItem?.(messageKey(chatId, i)); } catch {}
      }
    }
    for (const chatId of removedIds) {
      const oldCount = previousCounts.get(chatId) || 0;
      for (let i = 0; i < oldCount; i += 1) {
        try { targetStorage.removeItem?.(messageKey(chatId, i)); } catch {}
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function createChatId(now = Date.now(), random = Math.random()) {
  return now.toString(36) + "-" + Math.floor(random * 0x100000000).toString(36);
}
