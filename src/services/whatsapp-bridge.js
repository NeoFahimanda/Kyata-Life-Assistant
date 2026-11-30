const fs = require("fs");

const BRIDGE_PORT = process.env.HERMES_WHATSAPP_PORT || 3001;
const BRIDGE_URL = `http://127.0.0.1:${BRIDGE_PORT}`;

function getBridgeToken() {
  const candidates = [
    "/mnt/microsd/.hermes/whatsapp/session/.bridge-token",
    "/root/.hermes/whatsapp/session/.bridge-token",
    "/mnt/microsd/.hermes/platforms/whatsapp/session/.bridge-token",
  ];
  for (const tokenPath of candidates) {
    try {
      if (fs.existsSync(tokenPath)) {
        const val = fs.readFileSync(tokenPath, "utf-8").trim();
        if (val) return val;
      }
    } catch (err) {}
  }
  return process.env.HERMES_WHATSAPP_BRIDGE_TOKEN || "";
}

function toBaileysJid(rawId) {
  const id = String(rawId || "").trim();
  if (!id) return id;
  if (id.endsWith("@c.us")) return id.replace(/@c\.us$/, "@s.whatsapp.net");
  if (/^\d+$/.test(id)) return `${id}@s.whatsapp.net`;
  return id;
}

async function sendWhatsAppMessage(chatId, message, mentions = []) {
  try {
    const token = getBridgeToken();
    const targetJid = toBaileysJid(chatId);
    const baileysMentions = Array.isArray(mentions)
      ? mentions.map(toBaileysJid).filter(Boolean)
      : [];

    const res = await fetch(`${BRIDGE_URL}/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        chatId: targetJid,
        message,
        ...(baileysMentions.length > 0 ? { mentions: baileysMentions } : {}),
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.warn(`[WHATSAPP BRIDGE] Gagal kirim pesan ke ${targetJid}: HTTP ${res.status} - ${errText}`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(`[WHATSAPP BRIDGE] Gagal terhubung ke Hermes WhatsApp bridge (${BRIDGE_URL}): ${error.message}`);
    return false;
  }
}

module.exports = { sendWhatsAppMessage, toBaileysJid };
