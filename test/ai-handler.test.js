const test = require("node:test");
const assert = require("node:assert/strict");
const {
  commandForAction,
  interpretMessage,
  parseAiResponse,
  AI_UNAVAILABLE_MESSAGE,
} = require("../src/services/ai-handler");

test("maps supported finance and task actions to existing commands", () => {
  assert.equal(
    commandForAction({ action: "finance_expense", amount: 12500, description: "makan siang" }),
    "!duid minus 12500 makan siang",
  );
  assert.equal(commandForAction({ action: "task_done", task_id: 7 }), "!task done 7");
});

test("rejects malformed or destructive AI actions", () => {
  assert.equal(commandForAction({ action: "finance_expense", amount: -1, description: "makan" }), null);
  assert.equal(commandForAction({ action: "finance_reset" }), null);
  assert.deepEqual(parseAiResponse("not json"), { reply: AI_UNAVAILABLE_MESSAGE });
});

test("parses structured clarification and task creation responses", () => {
  assert.deepEqual(
    parseAiResponse('{"action":"clarify","reply":"Berapa nominalnya?"}'),
    { reply: "Berapa nominalnya?" },
  );
  assert.equal(
    commandForAction({ action: "task_add", title: "Kirim laporan. Final", deadline: "besok 17:00" }),
    "!task add Kirim laporan Final | besok 17:00",
  );
});

test("falls back to OpenRouter when Gemini is rate limited", async () => {
  const originalEnvironment = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  };
  process.env.GEMINI_API_KEY = "gemini-test-key";
  process.env.OPENROUTER_API_KEY = "openrouter-test-key";
  const responses = [
    { ok: false, status: 429 },
    {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"action":"finance_balance"}' } }],
      }),
    },
  ];

  try {
    const result = await interpretMessage("berapa saldo saya?", async () => responses.shift());
    assert.deepEqual(result, { command: "!duid saldo" });
    assert.equal(responses.length, 0);
  } finally {
    if (originalEnvironment.GEMINI_API_KEY === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalEnvironment.GEMINI_API_KEY;
    if (originalEnvironment.OPENROUTER_API_KEY === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalEnvironment.OPENROUTER_API_KEY;
  }
});

test("disables Gemini thinking and returns its structured command", async () => {
  const originalEnvironment = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  };
  process.env.GEMINI_API_KEY = "gemini-test-key";
  delete process.env.OPENROUTER_API_KEY;
  let request;

  try {
    const result = await interpretMessage("berapa saldo saya?", async (url, options) => {
      request = { url, options };
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"action":"finance_balance"}' }] } }],
        }),
      };
    });
    assert.deepEqual(result, { command: "!duid saldo" });
    assert.match(request.url, /models\/gemini-2\.5-flash/);
    assert.equal(JSON.parse(request.options.body).generationConfig.thinkingConfig.thinkingBudget, 0);
  } finally {
    if (originalEnvironment.GEMINI_API_KEY === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalEnvironment.GEMINI_API_KEY;
    if (originalEnvironment.OPENROUTER_API_KEY === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalEnvironment.OPENROUTER_API_KEY;
  }
});

test("returns the !help fallback when all configured AI providers fail", async () => {
  const originalEnvironment = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  };
  process.env.GEMINI_API_KEY = "gemini-test-key";
  process.env.OPENROUTER_API_KEY = "openrouter-test-key";
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    const result = await interpretMessage("catat pengeluaran", async () => ({
      ok: false,
      status: 503,
    }));
    assert.deepEqual(result, { reply: AI_UNAVAILABLE_MESSAGE });
  } finally {
    console.warn = originalWarn;
    if (originalEnvironment.GEMINI_API_KEY === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalEnvironment.GEMINI_API_KEY;
    if (originalEnvironment.OPENROUTER_API_KEY === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalEnvironment.OPENROUTER_API_KEY;
  }
});
