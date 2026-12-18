import { getChatTitle } from "./chat-storage.js";

export function createSavedChatController(dependencies) {
  const {
    store,
    savedChatList,
    savedChatSearch = null,
    chatSaveStatus,
    saveChatStore,
    createChatId,
    getWorkspaceUI,
    getWorkspaceWelcome,
    getWorkspaceTranscript,
    setWorkspaceTranscript,
    setWorkspaceConversation,
    updateWorkspaceModelContext,
    pendingAttachments,
    renderPendingAttachments,
    renderAssistantMarkdown,
    addMessage,
    getIsGenerating,
    getEngine,
    setActiveWorkspace,
    setSettingsOpen,
    confirmDeleteChat
  } = dependencies;

  function persistSavedChatStore({
    changedChatId = null,
    changedMessageIndex = null,
    removedChatIds = [],
    renderList = true
  } = {}) {
    const saved = saveChatStore(store, null, {
      normalized: true,
      writeAll: false,
      changedChatId,
      changedMessageIndex,
      removedChatIds
    });
    chatSaveStatus.textContent = saved
      ? "Chats stay on this device. Attachments aren't saved."
      : "Could not save chats. Browser storage may be unavailable or full.";
    chatSaveStatus.dataset.saveState = saved ? "saved" : "error";
    if (renderList) renderSavedChatList();
    else if (changedChatId) {
      const changedChat = store.chats.find(chat => chat.id === changedChatId);
      if (changedChat) upsertSavedChatListItem(changedChat);
    }
    return saved;
  }

  function matchesSearch(chat) {
    const query = String(savedChatSearch?.value || "").trim().toLowerCase();
    if (!query) return true;
    return [chat.title, chat.mode, ...chat.messages.map(message => message.content)]
      .some(value => String(value || "").toLowerCase().includes(query));
  }

  function createSavedChatListItem(chat) {
    const item = document.createElement("li");
    item.className = "saved-chat-item";
    item.dataset.chatId = chat.id;
    item.dataset.updatedAt = String(chat.updatedAt || 0);
    const open = document.createElement("button");
    open.type = "button";
    open.className = "saved-chat-open";
    open.dataset.active = String(store.activeChatIds[chat.mode] === chat.id);
    const title = document.createElement("span");
    title.className = "saved-chat-name";
    title.textContent = chat.title;
    const details = document.createElement("span");
    details.className = "saved-chat-details";
    const date = Number.isFinite(chat.updatedAt) && chat.updatedAt > 0
      ? new Date(chat.updatedAt).toLocaleDateString()
      : "";
    details.textContent = (chat.mode === "coding" ? "Coding" : "Chat") + (date ? " · " + date : "");
    open.append(title, details);
    open.addEventListener("click", () => openSavedChat(chat.id));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "saved-chat-delete";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Delete " + chat.title);
    remove.addEventListener("click", () => deleteSavedChat(chat.id));
    item.append(open, remove);
    return item;
  }

  function upsertSavedChatListItem(chat) {
    const existing = [...savedChatList.children].find(item => item.dataset.chatId === chat.id);
    existing?.remove();
    savedChatList.querySelector(".saved-chat-empty")?.remove();
    const item = createSavedChatListItem(chat);
    const nextOlder = [...savedChatList.children].find(child =>
      child.classList.contains("saved-chat-item") &&
      Number(child.dataset.updatedAt || 0) < Number(chat.updatedAt || 0)
    );
    item.hidden = !matchesSearch(chat);
    savedChatList.insertBefore(item, nextOlder || null);
  }

  function renderSavedChatList() {
    savedChatList.replaceChildren();
    const chats = [...store.chats].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!chats.length) {
      const empty = document.createElement("li");
      empty.className = "saved-chat-empty";
      empty.textContent = "No saved conversations yet.";
      savedChatList.append(empty);
      return;
    }
    const filtered = chats.filter(matchesSearch);
    if (!filtered.length) {
      const empty = document.createElement("li");
      empty.className = "saved-chat-empty";
      empty.textContent = "No matching conversations.";
      savedChatList.append(empty);
      return;
    }
    for (const chat of filtered) savedChatList.append(createSavedChatListItem(chat));
  }

  function saveWorkspaceTranscript(mode) {
    const messages = getWorkspaceTranscript(mode);
    if (!messages.length) return true;
    const activeId = store.activeChatIds[mode];
    let chat = store.chats.find(item => item.id === activeId && item.mode === mode);
    const now = Date.now();
    if (!chat) {
      chat = {
        id: createChatId(now),
        mode,
        title: "New chat",
        createdAt: now,
        updatedAt: now,
        messages: []
      };
      store.chats.push(chat);
      store.activeChatIds[mode] = chat.id;
    }

    const latest = messages[messages.length - 1];
    let changedMessageIndex = null;
    if (messages.length === chat.messages.length + 1) {
      chat.messages.push({ role: latest.role, content: latest.content });
      changedMessageIndex = chat.messages.length - 1;
    } else if (messages.length === chat.messages.length && messages.length > 0) {
      const lastIndex = messages.length - 1;
      const previous = chat.messages[lastIndex];
      if (previous?.role !== latest.role || previous?.content !== latest.content) {
        chat.messages[lastIndex] = { role: latest.role, content: latest.content };
        changedMessageIndex = lastIndex;
      }
    } else {
      chat.messages = messages.map(message => ({ role: message.role, content: message.content }));
    }
    if (chat.title === "New chat") chat.title = getChatTitle(chat.messages);
    chat.updatedAt = now;
    return persistSavedChatStore({
      changedChatId: chat.id,
      changedMessageIndex,
      renderList: false
    });
  }

  function renderWorkspaceTranscript(mode) {
    const ui = getWorkspaceUI(mode);
    const transcript = getWorkspaceTranscript(mode);
    ui.messages.replaceChildren();
    const workspaceWelcome = getWorkspaceWelcome(mode);
    workspaceWelcome.hidden = transcript.length > 0 && Boolean(getEngine());
    for (const message of transcript) {
      const element = addMessage(message.content, message.role, ui.messages, ui.scroll, false);
      if (message.role === "assistant") renderAssistantMarkdown(element, message.content);
    }
    ui.scroll.scrollToBottom("auto");
  }

  function startNewChat(mode) {
    if (getIsGenerating()) return;
    const ui = getWorkspaceUI(mode);
    store.activeChatIds[mode] = null;
    setWorkspaceTranscript(mode, []);
    setWorkspaceConversation(mode, [ui.systemPrompt]);
    pendingAttachments[mode] = [];
    renderPendingAttachments(mode);
    renderWorkspaceTranscript(mode);
    persistSavedChatStore();
    ui.input.focus();
  }

  function openSavedChat(id) {
    if (getIsGenerating()) return;
    const chat = store.chats.find(item => item.id === id);
    if (!chat) return;
    store.activeChatIds[chat.mode] = chat.id;
    setWorkspaceTranscript(chat.mode, chat.messages.map(message => ({ ...message })));
    updateWorkspaceModelContext(chat.mode);
    pendingAttachments[chat.mode] = [];
    renderPendingAttachments(chat.mode);
    renderWorkspaceTranscript(chat.mode);
    setActiveWorkspace(chat.mode);
    persistSavedChatStore();
    setSettingsOpen(false);
    getWorkspaceUI(chat.mode).input.focus();
  }

  function deleteSavedChat(id) {
    if (getIsGenerating()) return;
    const chat = store.chats.find(item => item.id === id);
    if (!chat || !confirmDeleteChat("Delete this saved chat?")) return;
    store.chats = store.chats.filter(item => item.id !== id);
    if (store.activeChatIds[chat.mode] === id) {
      store.activeChatIds[chat.mode] = null;
      setWorkspaceTranscript(chat.mode, []);
      setWorkspaceConversation(chat.mode, [getWorkspaceUI(chat.mode).systemPrompt]);
      pendingAttachments[chat.mode] = [];
      renderPendingAttachments(chat.mode);
      renderWorkspaceTranscript(chat.mode);
    }
    persistSavedChatStore({ removedChatIds: [id] });
  }

  function restoreSavedChatWorkspaces() {
    for (const mode of ["chat", "coding"]) {
      const id = store.activeChatIds[mode];
      const chat = store.chats.find(item => item.id === id && item.mode === mode);
      if (chat) {
        setWorkspaceTranscript(mode, chat.messages.map(message => ({ ...message })));
        updateWorkspaceModelContext(mode);
        renderWorkspaceTranscript(mode);
      } else {
        store.activeChatIds[mode] = null;
      }
    }
  }

  return {
    persistSavedChatStore,
    renderSavedChatList,
    saveWorkspaceTranscript,
    renderWorkspaceTranscript,
    startNewChat,
    openSavedChat,
    deleteSavedChat,
    restoreSavedChatWorkspaces
  };
}
