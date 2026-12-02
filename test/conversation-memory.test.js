const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getConversationHistory,
  rememberConversationMessage,
} = require("../src/services/conversation-memory");

test("keeps an isolated sliding window of six messages per chat", () => {
  for (let index = 0; index < 7; index += 1) {
    rememberConversationMessage("memory-window-test", "user", `pesan ${index}`, index);
  }
  rememberConversationMessage("memory-other-chat", "user", "pesan lain", 6);

  assert.deepEqual(
    getConversationHistory("memory-window-test", 7).map(({ content }) => content),
    ["pesan 1", "pesan 2", "pesan 3", "pesan 4", "pesan 5", "pesan 6"],
  );
  assert.deepEqual(
    getConversationHistory("memory-other-chat", 7).map(({ content }) => content),
    ["pesan lain"],
  );
});

test("expires messages after five minutes", () => {
  rememberConversationMessage("memory-expiry-test", "user", "sudah kedaluwarsa", 0);

  assert.deepEqual(getConversationHistory("memory-expiry-test", 5 * 60 * 1000), []);
});
