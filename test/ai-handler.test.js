const test = require("node:test");
const assert = require("node:assert/strict");
const {
  commandForAction,
  interpretMessage,
  parseAiResponse,
  buildSystemPrompt,
  inferTaskCommand,
  AI_UNAVAILABLE_MESSAGE,
} = require("../src/services/ai-handler");

test("maps supported finance and task actions to existing commands", () => {
  assert.equal(
    commandForAction({ action: "finance_expense", amount: 12500, description: "makan siang" }),
    "!duid minus 12500 makan siang",
  );
  assert.equal(commandForAction({ action: "task_done", task_id: 7 }), "!task done 7");
});

test("resolves active task titles and maps delete/edit actions", () => {
  const activeTasks = [
    { id: 46, title: "Prak OPP", category: "Personal", status: "pending" },
  ];
  assert.equal(
    commandForAction({ action: "task_done", task_title: "Prakt OPP" }, { activeTasks }),
    "!task done 46",
  );
  assert.equal(
    commandForAction({ action: "task_delete", title: "Prakt OPP" }, { activeTasks }),
    "!task delete 46",
  );
  assert.equal(
    commandForAction(
      { action: "task_edit", task_title: "Prakt OPP", field: "deadline", value: "besok 17:00" },
      { activeTasks },
    ),
    "!task edit deadline 46. besok 17:00",
  );
  assert.equal(
    commandForAction({ action: "task_done", task_id: 47 }, { activeTasks }),
    null,
  );
});

test("infers unambiguous Indonesian task actions without calling the AI provider", async () => {
  const activeTasks = [
    { id: 46, title: "Prak OPP", category: "Personal", status: "pending" },
  ];
  let fetchCalls = 0;
  const result = await interpretMessage(
    "Prakt OPP nya udah selesai yaa",
    { activeTasks },
    async () => {
      fetchCalls += 1;
      throw new Error("AI should not be called");
    },
  );

  assert.deepEqual(result, { command: "!task done 46" });
  assert.equal(fetchCalls, 0);
  assert.equal(inferTaskCommand("belum selesai Prakt OPP", activeTasks), null);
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

test("sends conversation history and live context to Gemini", async () => {
  const originalEnvironment = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  };
  process.env.GEMINI_API_KEY = "gemini-test-key";
  delete process.env.OPENROUTER_API_KEY;
  const task = { id: 46, title: "Prak OPP", category: "Personal", status: "pending" };
  const options = {
    history: [
      { role: "user", content: "hapus Prakt OPP" },
      { role: "assistant", content: "Tugas Prak OPP masih aktif." },
    ],
    userContext: {
      activeTasks: [task],
      financeSummary: {
        namaBulan: "Juni",
        pemasukan: 100000,
        pengeluaran: 25000,
        hutang: 0,
        piutang: 5000,
        total: 80000,
      },
    },
  };
  let requestBody;

  try {
    const result = await interpretMessage("mark it as done", options, async (url, request) => {
      requestBody = JSON.parse(request.body);
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"action":"task_done","task_title":"Prak OPP"}' }] } }],
        }),
      };
    });

    assert.deepEqual(result, { command: "!task done 46" });
    assert.deepEqual(
      requestBody.contents.slice(0, 2),
      [
        { role: "user", parts: [{ text: "hapus Prakt OPP" }] },
        { role: "model", parts: [{ text: "Tugas Prak OPP masih aktif." }] },
      ],
    );
    const prompt = requestBody.systemInstruction.parts[0].text;
    assert.match(prompt, /\[ID: 46\] Prak OPP \(Personal, pending\)/);
    assert.match(prompt, /Pemasukan bulan ini: Rp 100\.000/);
    assert.match(prompt, /selalu menjawab secara natural dalam Bahasa Indonesia/);
    assert.match(buildSystemPrompt(), /Jangan mengulang atau menyalin pesan mentah/);
  } finally {
    if (originalEnvironment.GEMINI_API_KEY === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalEnvironment.GEMINI_API_KEY;
    if (originalEnvironment.OPENROUTER_API_KEY === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalEnvironment.OPENROUTER_API_KEY;
  }
});

test("retries Gemini with gemini-2.0-flash after a model 404", async () => {
  const originalEnvironment = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
  };
  process.env.GEMINI_API_KEY = "gemini-test-key";
  process.env.GEMINI_MODEL = "missing-model";
  delete process.env.OPENROUTER_API_KEY;
  const originalWarn = console.warn;
  console.warn = () => {};
  const urls = [];

  try {
    const result = await interpretMessage("berapa saldo saya?", async (url) => {
      urls.push(url);
      if (urls.length === 1) return { ok: false, status: 404 };
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"action":"finance_balance"}' }] } }],
        }),
      };
    });
    assert.deepEqual(result, { command: "!duid saldo" });
    assert.match(urls[0], /models\/missing-model/);
    assert.match(urls[1], /models\/gemini-2\.0-flash/);
  } finally {
    console.warn = originalWarn;
    if (originalEnvironment.GEMINI_API_KEY === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalEnvironment.GEMINI_API_KEY;
    if (originalEnvironment.OPENROUTER_API_KEY === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalEnvironment.OPENROUTER_API_KEY;
    if (originalEnvironment.GEMINI_MODEL === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalEnvironment.GEMINI_MODEL;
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
