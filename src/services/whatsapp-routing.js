function normalizeJid(value) {
  let jid = String(value || "").trim();
  if (/^\d+$/.test(jid)) jid = `${jid}@s.whatsapp.net`;
  if (jid.endsWith("@c.us")) jid = jid.replace(/@c\.us$/, "@s.whatsapp.net");
  return jid.replace(/:\d+@/, "@");
}

function getBotJids(user) {
  return new Set(
    [user?.id, user?.lid, user?.phoneNumber]
      .filter(Boolean)
      .map(normalizeJid),
  );
}

function jidUser(jid) {
  return normalizeJid(jid).split("@")[0];
}

function isBotMentioned(info, botJids) {
  return (info?.mentionedJid || []).some((jid) => botJids.has(normalizeJid(jid)));
}

function isGroupAiTriggered(text, info, user) {
  const botJids = getBotJids(user);
  return (
    isBotMentioned(info, botJids) ||
    (info?.participant && botJids.has(normalizeJid(info.participant))) ||
    /\bkyata\b/i.test(text)
  );
}

function stripBotMentions(text, info, user) {
  const botJids = getBotJids(user);
  const botMentionUsers = new Set(
    (info?.mentionedJid || [])
      .filter((jid) => botJids.has(normalizeJid(jid)))
      .map(jidUser),
  );

  if (botMentionUsers.size === 0) return text.trim();
  return text
    .replace(/@(\d+)/g, (mention, number) => botMentionUsers.has(number) ? " " : mention)
    .replace(/\s+/g, " ")
    .trim();
}

function getFastPathCommand(text, info, user) {
  const command = text.trim();
  if (/^[!@](?!\d)/.test(command)) return command;

  const withoutBotMention = stripBotMentions(command, info, user);
  return /^[!@](?!\d)/.test(withoutBotMention) ? withoutBotMention : null;
}

module.exports = {
  getFastPathCommand,
  isGroupAiTriggered,
  normalizeJid,
  stripBotMentions,
};
