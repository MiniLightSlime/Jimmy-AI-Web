// Keep the two workspaces' conversation context and visible transcripts independent.
export function createWorkspaceState(chatSystemPrompt, codingSystemPrompt) {
  const conversations = {
    chat: [chatSystemPrompt],
    coding: [codingSystemPrompt]
  };
  const transcripts = {
    chat: [],
    coding: []
  };

  function normalizeWorkspace(mode) {
    return mode === "coding" ? "coding" : "chat";
  }

  return {
    getConversation(mode) {
      return conversations[normalizeWorkspace(mode)];
    },
    setConversation(mode, messages) {
      conversations[normalizeWorkspace(mode)] = messages;
    },
    getTranscript(mode) {
      return transcripts[normalizeWorkspace(mode)];
    },
    setTranscript(mode, messages) {
      transcripts[normalizeWorkspace(mode)] = messages;
    }
  };
}
