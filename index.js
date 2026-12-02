require("dotenv").config();

process.env.TZ = "Asia/Jakarta";

const path = require("path");
const qrcode = require("qrcode-terminal");
const pino = require("pino");
const { Boom } = require("@hapi/boom");
const { handleFinance } = require("./src/features/finance/handler");
const { handleTasks } = require("./src/features/tasks/handler");
const { handleGeneral } = require("./src/services/handler-general");
const { interpretMessage } = require("./src/services/ai-handler");

require("./src/services/database");

let socket;
let connected = false;
let reconnectTimer;
const contacts = new Map();
const AUTH_DIR = path.resolve(__dirname, process.env.BAILEYS_AUTH_DIR || "auth_info_baileys");

function toJid(value) {
  const id = String(value || "").trim();
  if (!id) return id;
  if (id.endsWith("@c.us")) return id.replace(/@c\.us$/, "@s.whatsapp.net");
  if (/^\d+$/.test(id)) return `${id}@s.whatsapp.net`;
  return id;
}

function normalizeJid(value) {
  return toJid(value).replace(/:\d+@/, "@");
}

function phoneFromJid(value) {
  if (/^\d+$/.test(String(value || ""))) return String(value);
  const [user, server] = String(value || "").split("@");
  if (!["s.whatsapp.net", "c.us"].includes(server)) return "";
  return user.split(":")[0].replace(/\D/g, "");
}

function contactFor(jid, fallbackName = "", alternateJid = "") {
  const record =
    contacts.get(normalizeJid(jid)) ||
    contacts.get(jid) ||
    contacts.get(normalizeJid(alternateJid)) ||
    {};
  const number =
    phoneFromJid(record.phoneNumber) ||
    phoneFromJid(alternateJid) ||
    phoneFromJid(jid);

  return {
    number,
    pushname: record.notify || record.name || fallbackName || number,
    id: { _serialized: jid },
  };
}

function createClient() {
  return {
    async sendMessage(targetId, text, options = {}) {
      if (!socket || !connected) throw new Error("WhatsApp is not connected");
      const target = toJid(targetId);
      const sendOptions = { ...options };
      if (Array.isArray(sendOptions.mentions)) {
        sendOptions.mentions = sendOptions.mentions.map(toJid);
      }
      return socket.sendMessage(target, { text: String(text) }, sendOptions);
    },
    async getNumberId(phone) {
      if (!socket || !connected) throw new Error("WhatsApp is not connected");
      const results = await socket.onWhatsApp(String(phone || "").replace(/\D/g, ""));
      const result = results?.[0];
      return result?.exists ? { _serialized: result.jid } : null;
    },
    async getContactById(id) {
      const jid = toJid(id);
      return contactFor(jid);
    },
    async getChatById(id) {
      if (!socket || !connected) throw new Error("WhatsApp is not connected");
      const jid = toJid(id);
      const metadata = await socket.groupMetadata(jid);
      return {
        id: { _serialized: jid },
        name: metadata.subject,
        isGroup: true,
        participants: metadata.participants.map((participant) => ({
          id: { _serialized: participant.id },
          number: phoneFromJid(participant.phoneNumber || participant.id),
        })),
      };
    },
  };
}

function unwrapMessage(message) {
  let content = message;
  while (content?.ephemeralMessage || content?.viewOnceMessage || content?.viewOnceMessageV2) {
    content =
      content.ephemeralMessage?.message ||
      content.viewOnceMessage?.message ||
      content.viewOnceMessageV2?.message;
  }
  return content || {};
}

function extractText(message) {
  const content = unwrapMessage(message);
  return (
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    content.documentMessage?.caption ||
    content.buttonsResponseMessage?.selectedDisplayText ||
    content.templateButtonReplyMessage?.selectedDisplayText ||
    content.listResponseMessage?.title ||
    ""
  ).trim();
}

function contextInfo(message) {
  const content = unwrapMessage(message);
  return (
    content.extendedTextMessage?.contextInfo ||
    content.imageMessage?.contextInfo ||
    content.videoMessage?.contextInfo ||
    content.documentMessage?.contextInfo ||
    {}
  );
}

function isAddressedToBot(message) {
  if (!socket?.user?.id) return false;
  const botJid = normalizeJid(socket.user.id);
  const info = contextInfo(message);
  const addressedJids = [
    ...(info.mentionedJid || []),
    info.participant,
  ].filter(Boolean);

  if (addressedJids.some((jid) => normalizeJid(jid) === botJid)) return true;

  const botNumber = phoneFromJid(botJid);
  return Boolean(botNumber && (extractText(message).match(new RegExp(`@${botNumber}(?!\\d)`))));
}

async function dispatchCommand(msg) {
  await handleGeneral(msg);
  await handleFinance(msg);
  await handleTasks(msg);
}

async function handleIncomingMessage(message, client) {
  const key = message.key || {};
  const chatId = key.remoteJid;
  if (!chatId || chatId === "status@broadcast" || key.fromMe) return;

  const body = extractText(message.message);
  if (!body) return;

  const authorId = key.participant || key.remoteJid;
  const alternateId = key.participantAlt || key.remoteJidAlt || "";
  const contact = contactFor(authorId, message.pushName, alternateId);
  const msg = {
    body,
    from: chatId,
    author: key.participant || null,
    getContact: async () => contact,
    reply: (text) =>
      client.sendMessage(chatId, text).catch((error) => {
        console.error("[WHATSAPP] Failed to send reply:", error.message || error);
      }),
  };

  if (/^[!@]/.test(body)) {
    await dispatchCommand(msg);
    return;
  }

  const isGroup = chatId.endsWith("@g.us");
  if (isGroup && !isAddressedToBot(message.message)) return;

  const addressedText = isGroup ? body.replace(/@\d+/g, " ").trim() : body;
  const result = await interpretMessage(addressedText);
  if (result.command) {
    await dispatchCommand({ ...msg, body: result.command });
  } else if (result.reply) {
    msg.reply(result.reply);
  }
}

function scheduleReconnect(client, delay = 3000) {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWhatsApp(client).catch((error) => {
      console.error("[WHATSAPP] Failed to initialize Baileys:", error);
      scheduleReconnect(client);
    });
  }, delay);
}

async function connectWhatsApp(client) {
  const baileys = await import("@whiskeysockets/baileys");
  const exports = baileys.default && typeof baileys.default === "object"
    ? { ...baileys.default, ...baileys }
    : baileys;
  const makeWASocket = exports.default || exports.makeWASocket;
  const { DisconnectReason, useMultiFileAuthState } = exports;
  if (typeof makeWASocket !== "function" || !useMultiFileAuthState) {
    throw new Error("Baileys exports are unavailable");
  }

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const currentSocket = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
    browser: ["Kyata", "Chrome", "1.0.0"],
    markOnlineOnConnect: false,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
  });
  socket = currentSocket;
  connected = false;

  currentSocket.ev.on("creds.update", () => {
    saveCreds().catch((error) => console.error("[WHATSAPP] Failed to save auth state:", error));
  });
  currentSocket.ev.on("contacts.upsert", (items) => {
    for (const item of items) contacts.set(normalizeJid(item.id), item);
  });
  currentSocket.ev.on("contacts.update", (items) => {
    for (const item of items) {
      const id = normalizeJid(item.id);
      contacts.set(id, { ...contacts.get(id), ...item });
    }
  });
  currentSocket.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log("[WHATSAPP] Scan QR code untuk menghubungkan Kyata:");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "open") {
      connected = true;
      console.log("[WHATSAPP] Baileys connected.");
    }
    if (connection === "close") {
      connected = false;
      const statusCode = lastDisconnect?.error
        ? new Boom(lastDisconnect.error).output.statusCode
        : undefined;
      if (statusCode === DisconnectReason.loggedOut) {
        console.error("[WHATSAPP] Session logged out. Remove auth data and restart to pair again.");
        return;
      }
      console.warn(`[WHATSAPP] Connection closed (${statusCode || "unknown"}); reconnecting.`);
      scheduleReconnect(client);
    }
  });
  currentSocket.ev.on("messages.upsert", ({ messages, type }) => {
    if (type !== "notify") return;
    for (const message of messages) {
      handleIncomingMessage(message, client).catch((error) => {
        console.error("[WHATSAPP] Failed to handle incoming message:", error);
      });
    }
  });
}

const client = createClient();
require("./src/web/server").startWebServer(client);
require("./src/services/cron").initAllCrons(client);
console.log("🚀 Kyata Core: Web API, SQLite, and cron services started.");

connectWhatsApp(client).catch((error) => {
  console.error("[WHATSAPP] Failed to initialize Baileys:", error);
  scheduleReconnect(client);
});
