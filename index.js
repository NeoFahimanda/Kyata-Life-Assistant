process.env.TZ = "Asia/Jakarta";

// 1. Inisialisasi Database SQLite Kyata
require("./src/services/database");

// 2. Start Headless Web Server (Express di PORT 3000)
const { startWebServer } = require("./src/web/server");
startWebServer();

// 3. Inisialisasi Sistem Penjadwalan Otomatis (Cron)
const { initAllCrons } = require("./src/services/cron");
initAllCrons();

console.log("🚀 Kyata Core: Headless API & Web Server aktif dan siap melayani!");
