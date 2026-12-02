const MAX_MESSAGES = 6;
const TTL_MS = 5 * 60 * 1000;
const conversations = new Map();

function getConversationHistory(chatId, now = Date.now()) {
  const conversation = conversations.get(chatId);
  if (!conversation) return [];

  conversation.messages = conversation.messages.filter((message) => now - message.createdAt < TTL_MS);
  if (conversation.messages.length === 0) {
    conversations.delete(chatId);
    return [];
  }

  return conversation.messages.map(({ role, content }) => ({ role, content }));
}

function rememberConversationMessage(chatId, role, content, now = Date.now()) {
  if (!chatId || !["user", "assistant"].includes(role) || !String(content || "").trim()) return;

  for (const [id, conversation] of conversations) {
    if (now - conversation.updatedAt >= TTL_MS) conversations.delete(id);
  }

  const existing = conversations.get(chatId);
  const messages = existing
    ? existing.messages.filter((message) => now - message.createdAt < TTL_MS)
    : [];
  messages.push({ role, content: String(content), createdAt: now });
  conversations.set(chatId, {
    messages: messages.slice(-MAX_MESSAGES),
    updatedAt: now,
  });
}

module.exports = { getConversationHistory, rememberConversationMessage };
