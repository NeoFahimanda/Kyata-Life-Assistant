Kyata is an assistant bot living on WhatsApp that helps you ease your daily life!
It can help you manage your expenses as your Expense Tracker
It also helps you remind you of your tasks as your Tasks Tracker and Reminder

Easily launch on your PC by running
"node index.js"
inside the directory on your CLI

Requirements:

- Node.js 20+
- SQLite3

Web app:

- Open the web app at `http://localhost:3000` while Kyata is running.
- Sign in with a WhatsApp number that can receive messages from the bot, then enter the one-time code sent by WhatsApp.
- Tasks are shared between WhatsApp direct chats and the web app using the verified phone number. Group tasks remain scoped to their WhatsApp group.
- The Tasks tab lists active-task groups that the signed-in WhatsApp number belongs to; selecting a group shows its active tasks. Group task creators' WhatsApp identities are linked to their verified number.
- Finance data uses the same SQLite database in WhatsApp and the web app. The web app refreshes finance and task data every 15 seconds while open, and has a manual refresh button.
- Use the Profile tab to set your account name, enable proactive task reminders, and choose 1–5 daily reminder times (WIB). Personal task reminders use these times; group reminders keep the default 07:00, 13:00, and 19:00 schedule. Finance reminders remain separately configurable.
- Use HTTPS when exposing the web app beyond localhost; the login session cookie is marked secure when served over HTTPS.

WhatsApp runs directly through Baileys (no Chromium or Puppeteer). Start Kyata with `node index.js` and scan the terminal QR code on first launch. To manage WhatsApp, cron jobs, and the web API in one process, use `pm2 start index.js --name kyata-bot`. The session is stored in `auth_info_baileys/`; set `BAILEYS_AUTH_DIR` to use another location and keep that directory private.

AI interpretation is optional. Set `GEMINI_API_KEY` (optionally `GEMINI_MODEL`) or `OPENROUTER_API_KEY` (optionally `OPENROUTER_MODEL`) in `.env` to enable it. Gemini defaults to `gemini-2.5-flash` with thinking disabled. If both providers are configured, OpenRouter is used when Gemini fails. AI unavailability does not affect `!` or `@` commands, which continue to run directly against `database/kyata.db`.

In WhatsApp groups, `!`/`@` commands remain available, while natural-language AI replies only to a bot mention, a reply to the bot, or a message containing “Kyata”. Group replies quote the triggering message; unrelated group messages are ignored.
