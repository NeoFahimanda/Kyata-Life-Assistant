const fs = require("fs");
const path = require("path");

const BRIDGE_PORT = process.env.HERMES_WHATSAPP_PORT || 3001;
const BRIDGE_URL = `http://127.0.0.1:${BRIDGE_PORT}`;

function getBridgeToken() {
  const tokenPath = "/mnt/microsd/.hermes/platforms/whatsapp/session/bridge.token";
  try {
    if (fs.existsSync(tokenPath)) {
      return fs.readFileSync(tokenPath, "utf-8").trim();
    }
  } catch (err) {}
  return process.env.HERMES_WHATSAPP_BRIDGE_TOKEN || "";
}

async function sendWhatsAppMessage(chatId, message, mentions = []) {
  try {
    const token = getBridgeToken();
    const res = await fetch(`${BRIDGE_URL}/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ chatId, message, mentions })
    });
    if (!res.ok) {
      const errText = await res.text();
      console.warn(`[WHATSAPP BRIDGE] Gagal kirim pesan ke ${chatId}: HTTP ${res.status} - ${errText}`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(`[WHATSAPP BRIDGE] Gagal terhubung ke Hermes WhatsApp bridge (${BRIDGE_URL}): ${error.message}`);
    return false;
  }
}

module.exports = { sendWhatsAppMessage };
