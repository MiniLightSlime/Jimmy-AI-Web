import assert from "node:assert/strict";
import { createWorkspaceState } from "../src/workspace-state.js";

const chatSystem = { role: "system", content: "chat rules" };
const codingSystem = { role: "system", content: "coding rules" };
const state = createWorkspaceState(chatSystem, codingSystem);

assert.deepEqual(state.getConversation("chat"), [chatSystem]);
assert.deepEqual(state.getConversation("coding"), [codingSystem]);
assert.deepEqual(state.getTranscript("chat"), []);
assert.deepEqual(state.getTranscript("coding"), []);

const chatMessages = [{ role: "user", content: "hello" }];
const codingMessages = [{ role: "user", content: "write code" }];
state.setTranscript("chat", chatMessages);
state.setTranscript("coding", codingMessages);
assert.equal(state.getTranscript("chat"), chatMessages);
assert.equal(state.getTranscript("coding"), codingMessages);

const updatedChatContext = [chatSystem, ...chatMessages];
state.setConversation("chat", updatedChatContext);
assert.equal(state.getConversation("chat"), updatedChatContext);
assert.deepEqual(state.getConversation("coding"), [codingSystem]);

// Unknown workspace names safely resolve to the standard chat workspace.
state.setTranscript("unknown", []);
assert.deepEqual(state.getTranscript("chat"), []);
assert.deepEqual(state.getTranscript("coding"), codingMessages);

console.log("Workspace state verification passed.");
