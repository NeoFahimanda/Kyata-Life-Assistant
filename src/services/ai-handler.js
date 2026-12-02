const AI_UNAVAILABLE_MESSAGE = "Maaf, AI sedang tidak tersedia. Coba perintah `!help` ya.";
const SYSTEM_PROMPT = `Convert the user's Indonesian or English message into exactly one JSON object.
Allowed actions:
- finance_expense, finance_income, finance_debt, finance_receivable, finance_pay, finance_claim: { "amount": positive integer in IDR, "description": short string }
- finance_balance
- task_add: { "title": string, "deadline": optional string, "category": optional string }
- task_list
- task_done or task_progress: { "task_id": positive integer }
- clarify: { "reply": short question or answer }
Do not invent amounts, task IDs, or deadlines. Ask for clarification if required details are missing.
Never choose reset, delete, undo, or any action not listed. Return JSON only, with an "action" field.`;

const FINANCE_COMMANDS = {
  finance_expense: "minus",
  finance_income: "add",
  finance_debt: "hutang",
  finance_receivable: "piutang",
  finance_pay: "pay",
  finance_claim: "claim",
};

function commandForAction(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;

  if (result.action === "finance_balance") return "!duid saldo";
  if (result.action === "task_list") return "!task list";
  if (result.action === "task_done" || result.action === "task_progress") {
    if (!Number.isSafeInteger(result.task_id) || result.task_id <= 0) return null;
    return `!task ${result.action === "task_done" ? "done" : "progress"} ${result.task_id}`;
  }
  if (Object.prototype.hasOwnProperty.call(FINANCE_COMMANDS, result.action)) {
    if (!Number.isSafeInteger(result.amount) || result.amount <= 0) return null;
    const description = String(result.description || "").trim();
    if (!description || description.length > 200) return null;
    return `!duid ${FINANCE_COMMANDS[result.action]} ${result.amount} ${description}`;
  }
  if (result.action === "task_add") {
    const title = String(result.title || "").replace(/[|.]/g, " ").replace(/\s+/g, " ").trim();
    const deadline = String(result.deadline || "").replace(/[|\r\n]/g, " ").replace(/\s+/g, " ").trim();
    const category = String(result.category || "").replace(/[|.]/g, " ").replace(/\s+/g, " ").trim();
    if (!title || title.length > 200 || deadline.length > 80 || category.length > 60) return null;
    return `!task add ${title}${deadline ? ` | ${deadline}` : ""}${category ? ` | ${category}` : ""}`;
  }

  return null;
}

function parseAiResponse(text) {
  const json = String(text || "").trim().replace(/^```(?:json)?\s*|\s*```$/gi, "");
  let result;
  try {
    result = JSON.parse(json);
  } catch {
    return { reply: AI_UNAVAILABLE_MESSAGE };
  }

  const command = commandForAction(result);
  if (command) return { command };
  if (result.action === "clarify" && typeof result.reply === "string" && result.reply.trim()) {
    return { reply: result.reply.trim().slice(0, 500) };
  }
  return { reply: "Aku belum yakin maksudnya. Bisa jelaskan lagi? Ketik `!help` untuk perintah." };
}

async function postJson(url, payload, headers = {}, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`API request failed: HTTP ${response.status}`);
  return response.json();
}

async function requestGemini(text, apiKey, model, fetchImpl) {
  const data = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingBudget: 0 },
      },
    },
    {},
    fetchImpl,
  );
  const responseText = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("");
  if (!responseText) throw new Error("Gemini returned no response text");
  return parseAiResponse(responseText);
}

async function requestOpenRouter(text, apiKey, model, fetchImpl) {
  const data = await postJson(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      model,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: text },
      ],
    },
    { Authorization: `Bearer ${apiKey}` },
    fetchImpl,
  );
  const responseText = data.choices?.[0]?.message?.content;
  if (!responseText) throw new Error("OpenRouter returned no response text");
  return parseAiResponse(responseText);
}

async function interpretMessage(text, fetchImpl = fetch) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  let lastError;

  if (geminiKey) {
    try {
      return await requestGemini(text, geminiKey, process.env.GEMINI_MODEL || "gemini-2.5-flash", fetchImpl);
    } catch (error) {
      lastError = error;
      console.warn("[AI] Gemini request failed; trying configured fallback:", error.message);
    }
  }

  if (openRouterKey) {
    try {
      return await requestOpenRouter(text, openRouterKey, process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini", fetchImpl);
    } catch (error) {
      lastError = error;
      console.warn("[AI] OpenRouter request failed:", error.message);
    }
  }

  if (lastError) console.warn("[AI] No AI provider is currently available.");
  return { reply: AI_UNAVAILABLE_MESSAGE };
}

module.exports = { interpretMessage, commandForAction, parseAiResponse, AI_UNAVAILABLE_MESSAGE };
