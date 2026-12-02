const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getFastPathCommand,
  isGroupAiTriggered,
  stripBotMentions,
} = require("../src/services/whatsapp-routing");

const bot = {
  id: "628123456789:7@s.whatsapp.net",
  lid: "180560811036842@lid",
};

test("triggers group AI only for bot mentions, replies, or the Kyata name", () => {
  assert.equal(
    isGroupAiTriggered("", { mentionedJid: ["180560811036842@lid"] }, bot),
    true,
  );
  assert.equal(
    isGroupAiTriggered("", { participant: "628123456789@s.whatsapp.net" }, bot),
    true,
  );
  assert.equal(isGroupAiTriggered("Hey KyAtA, cek tugas", {}, bot), true);
  assert.equal(isGroupAiTriggered("kyatanya belum selesai", {}, bot), false);
  assert.equal(isGroupAiTriggered("cek tugas dong", {}, bot), false);
});

test("removes only the bot's tag from group prompt text", () => {
  const info = {
    mentionedJid: [
      "628123456789@s.whatsapp.net",
      "628555000111@s.whatsapp.net",
    ],
  };
  assert.equal(
    stripBotMentions("@628123456789 cek @628555000111 saldo", info, bot),
    "cek @628555000111 saldo",
  );
});

test("keeps explicit commands fast, including commands after a bot mention", () => {
  assert.equal(getFastPathCommand("!task", {}, bot), "!task");
  assert.equal(getFastPathCommand("@duid saldo", {}, bot), "@duid saldo");
  assert.equal(
    getFastPathCommand("@628123456789 !task done 4", {
      mentionedJid: ["628123456789@s.whatsapp.net"],
    }, bot),
    "!task done 4",
  );
  assert.equal(getFastPathCommand("@628123456789 cek tugas", {
    mentionedJid: ["628123456789@s.whatsapp.net"],
  }, bot), null);
});
