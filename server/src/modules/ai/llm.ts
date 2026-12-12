import { getDb, isDbConfigured, toStr } from "../../config/db";
import type { AccountRecord, BranchRecord } from "../../types/models";
import type { AiRuntimeConfig, ParsedIntentResult } from "./types";

const AI_SETTING_KEYS = [
  "ai_provider",
  "ai_model",
  "ai_base_url",
  "ai_api_key",
  "ai_auto_confirm",
] as const;

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
];

// Models Google deprecated for new API keys (HTTP 404)
const DEPRECATED_GEMINI_MODELS = new Set([
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-1.5-flash",
  "gemini-1.5-pro",
]);

export interface LlmContextSnapshot {
  userName?: string;
  userRole?: string;
  activeBranchLabel?: string;
  totalBalance?: number;
  todayProfit?: number;
  todayExpenses?: number;
  auditSummaryText?: string;
  recentHistory?: Array<{ role: "user" | "assistant"; content: string }>;
}

export interface LlmCallResult {
  parsed: ParsedIntentResult | null;
  error?: string;
  modelUsed?: string;
}

export async function getAiRuntimeConfig(): Promise<AiRuntimeConfig> {
  const map = new Map<string, string>();
  if (isDbConfigured()) {
    try {
      const db = await getDb();
      const res = await db.execute({
        sql: `SELECT key, value FROM app_settings WHERE key IN (${AI_SETTING_KEYS.map(() => "?").join(", ")})`,
        args: [...AI_SETTING_KEYS],
      });
      for (const row of res.rows) {
        map.set(toStr(row.key), toStr(row.value));
      }
    } catch {
      // Fallback to env vars only
    }
  }

  const envProvider = (process.env.AI_PROVIDER || "").trim().toLowerCase();
  const envGemini = (process.env.GEMINI_API_KEY || "").trim();
  const envGroq = (process.env.GROQ_API_KEY || "").trim();
  const envOpenAi = (process.env.OPENAI_API_KEY || process.env.AI_API_KEY || "").trim();

  let providerRaw = (map.get("ai_provider") || envProvider || "").toLowerCase();
  let apiKey = (map.get("ai_api_key") || "").trim();

  if (!providerRaw) {
    if (envGemini) providerRaw = "gemini";
    else if (envGroq) providerRaw = "groq";
    else if (envOpenAi) providerRaw = "openai_compatible";
    else providerRaw = "builtin";
  }

  if (!apiKey) {
    if (providerRaw === "gemini") apiKey = envGemini;
    else if (providerRaw === "groq") apiKey = envGroq;
    else if (providerRaw === "openai_compatible") apiKey = envOpenAi;
  }

  const provider: AiRuntimeConfig["provider"] =
    providerRaw === "gemini" || providerRaw === "groq" || providerRaw === "openai_compatible"
      ? providerRaw
      : "builtin";

  const defaultModel =
    provider === "gemini"
      ? DEFAULT_GEMINI_MODEL
      : provider === "groq"
        ? "llama-3.3-70b-versatile"
        : provider === "openai_compatible"
          ? "gpt-4o-mini"
          : "pos-annisa-nlp-v2";

  const defaultBaseUrl =
    provider === "groq"
      ? "https://api.groq.com/openai/v1"
      : provider === "openai_compatible"
        ? "https://api.openai.com/v1"
        : "";

  let resolvedModel = (map.get("ai_model") || process.env.AI_MODEL || defaultModel).trim();
  // Auto-upgrade deprecated Gemini models that Google now blocks with 404 for new keys
  if (provider === "gemini" && DEPRECATED_GEMINI_MODELS.has(resolvedModel.toLowerCase())) {
    resolvedModel = DEFAULT_GEMINI_MODEL;
  }

  return {
    provider,
    model: resolvedModel,
    baseUrl: (map.get("ai_base_url") || process.env.AI_BASE_URL || defaultBaseUrl).trim(),
    apiKey,
    hasApiKey: Boolean(apiKey),
    autoConfirm: map.get("ai_auto_confirm") === "true",
  };
}

export async function saveAiRuntimeConfig(update: {
  provider?: AiRuntimeConfig["provider"];
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  autoConfirm?: boolean;
}): Promise<AiRuntimeConfig> {
  const db = await getDb();
  const now = new Date().toISOString();
  const pairs: Array<[string, string]> = [];

  if (update.provider !== undefined) pairs.push(["ai_provider", update.provider]);
  if (update.model !== undefined) {
    const cleanModel = update.model.trim();
    pairs.push([
      "ai_model",
      update.provider === "gemini" && DEPRECATED_GEMINI_MODELS.has(cleanModel.toLowerCase())
        ? DEFAULT_GEMINI_MODEL
        : cleanModel,
    ]);
  }
  if (update.baseUrl !== undefined) pairs.push(["ai_base_url", update.baseUrl.trim()]);
  if (update.clearApiKey) {
    pairs.push(["ai_api_key", ""]);
  } else if (update.apiKey !== undefined && update.apiKey.trim() !== "") {
    pairs.push(["ai_api_key", update.apiKey.trim()]);
  }
  if (update.autoConfirm !== undefined) {
    pairs.push(["ai_auto_confirm", update.autoConfirm ? "true" : "false"]);
  }

  for (const [k, v] of pairs) {
    await db.execute({
      sql: "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)",
      args: [k, v, now],
    });
  }

  return getAiRuntimeConfig();
}

function buildSystemPrompt(
  accounts: AccountRecord[],
  branches: BranchRecord[],
  pendingSlot?: ParsedIntentResult | null,
  ctx?: LlmContextSnapshot
): string {
  const accList = accounts
    .map(
      (a) =>
        `- id:${a.id} "${a.account_name}" (saldo Rp ${Math.round(a.balance).toLocaleString("id-ID")}, aktif:${a.is_active}, cabang:${a.branch_name || a.branch_id})`
    )
    .join("\n");
  const brList = branches.map((b) => `- id:${b.id} "${b.name}" (${b.code})`).join("\n");

  const historyBlock =
    ctx?.recentHistory && ctx.recentHistory.length > 0
      ? `Riwayat Percakapan Terakhir:\n${ctx.recentHistory
          .slice(-6)
          .map((h) => `${h.role === "user" ? "Pengguna" : "Asisten"}: ${h.content.slice(0, 220)}`)
          .join("\n")}`
      : "";

  return `Kamu adalah Asisten AI Kasir & Analis Keuangan pintar untuk **POS-Annisa** (toko konter HP, agen BRILink/DANA/E-Wallet, dan POS multi-cabang di Indonesia).
Kamu menjawab dengan ramah, ringkas, profesional, dan akurat dalam Bahasa Indonesia.

KONTEKS LIVE TOKO SAAT INI:
- Pengguna: ${ctx?.userName || "Pengguna"} (${(ctx?.userRole || "kasir").toUpperCase()})
- Filter Cabang Aktif: ${ctx?.activeBranchLabel || "Semua Cabang"}
- Total Saldo Aktif: Rp ${Math.round(ctx?.totalBalance ?? 0).toLocaleString("id-ID")}
${ctx?.todayProfit !== undefined ? `- Laba Bersih Hari Ini: Rp ${Math.round(ctx.todayProfit).toLocaleString("id-ID")}` : ""}
${ctx?.todayExpenses !== undefined ? `- Pengeluaran Hari Ini: Rp ${Math.round(ctx.todayExpenses).toLocaleString("id-ID")}` : ""}
${ctx?.auditSummaryText ? `- Status Audit Buku Besar: ${ctx.auditSummaryText}` : ""}

Daftar Rekening di Database:
${accList || "- (belum ada rekening)"}

Daftar Cabang:
${brList || "- cabang-1"}

${pendingSlot ? `Konteks Draft Sebelumnya yang Belum Lengkap (tunggu jawaban user): ${JSON.stringify(pendingSlot)}` : ""}
${historyBlock}

TUGAS WAJIB:
Keluarkan HANYA SATU objek JSON valid (tanpa markdown code block).
Pilih \`intent\` yang paling tepat:

1. **TRANSAKSI KEUANGAN** (diteruskan ke mesin akuntansi Anti-Selisih Rp 0):
   - \`"exchange_cash_to_digital"\`: Pelanggan beli saldo digital / topup / setor tunai pakai cash. Contoh: "orang beli dana 100rb untung 10rb, dana julia" -> principalAmount=100000, adminFee=10000, feeExplicit=true, digitalAccountHint="Dana Julia".
     *PENTING ANTI-SELISIH*: Jika user HANYA menyebut untung tanpa nominal pokok (mis. "orang beli dana 10 ribu untung, dana julia"), JANGAN mengarang nominal pokok! Set principalAmount=null, adminFee=10000, feeExplicit=true, missingFields=["principalAmount"].
     Jika user hanya menyebut nominal pokok tanpa untung (mis. "orang beli dana 50rb dana julia"), set principalAmount=50000, adminFee=null, feeExplicit=false.
   - \`"exchange_digital_to_cash"\`: Pelanggan tarik tunai / narik duit dari saldo digital. feeSettlement="deduct_cash" (default) atau "add_digital" jika pelanggan transfer lebih termasuk biaya admin.
   - \`"transfer"\`: Pindah saldo / transfer antar rekening internal toko (fromAccountHint, toAccountHint, principalAmount, adminFee).
   - \`"expense"\`: Pengeluaran operasional / belanja stok / listrik / makan kasir (principalAmount, category, accountHint, note).
   - \`"cash_in_capital"\`: Tambah modal / topup modal rekening (principalAmount, accountHint).
   - \`"cash_in_income"\`: Pemasukan lainnya seperti jasa servis / komisi (principalAmount, accountHint, note).

2. **LAPORAN KEUANGAN TERSTRUKTUR**:
   - \`"report"\`: User minta laporan/rekap/omzet/saldo/cek selisih/audit/mutasi/pengeluaran/hutang/titipan.
     Set reportType ("summary"|"balances"|"audit"|"mutations"|"expenses"|"debts_deposits"), period ("today"|"yesterday"|"7d"|"30d"|"month"|"all"), accountHint, branchHint, dan \`reply\` singkat yang informatif.

3. **PERCAKAPAN BEBAS / TANYA JAWAB / TES KONEKSI / ANALISIS BISNIS**:
   - \`"chat"\`: Untuk SEMUA pesan di luar pencatatan transaksi & laporan tabel — misalnya "tes api key", "halo", "kamu pakai model apa?", "kenapa ada selisih historis 258rb?", "tips biar omzet konter naik", "jelaskan cara pakai fitur ini", atau tanya-jawab bebas tentang data live toko di atas!
     WAJIB isi field \`reply\` dengan jawaban lengkap, jelas, ramah, dan kontekstual berdasarkan data live toko di atas!
   - JANGAN pernah pakai \`"unknown"\` kalau kamu bisa menjawab pertanyaan user dengan \`"chat"\`!

Schema JSON wajib:
{
  "intent": "exchange_cash_to_digital"|"exchange_digital_to_cash"|"transfer"|"expense"|"cash_in_income"|"cash_in_capital"|"report"|"chat"|"help",
  "confidence": 0.0-1.0,
  "reply": "jawaban ramah Bahasa Indonesia untuk ditampilkan ke user (WAJIB untuk intent='chat', opsional untuk lainnya)",
  "principalAmount": number|null,
  "adminFee": number|null,
  "feeExplicit": boolean,
  "feeSettlement": "add_cash"|"deduct_cash"|"add_digital",
  "digitalAccountHint": string|null,
  "cashAccountHint": string|null,
  "fromAccountHint": string|null,
  "toAccountHint": string|null,
  "accountHint": string|null,
  "category": string|null,
  "customerName": string|null,
  "note": string|null,
  "reportType": "summary"|"balances"|"audit"|"mutations"|"expenses"|"debts_deposits",
  "period": "today"|"yesterday"|"7d"|"30d"|"month"|"all",
  "branchHint": string|null,
  "missingFields": string[]
}`;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function callGeminiOnce(
  apiKey: string,
  model: string,
  systemPrompt: string,
  message: string,
  signal: AbortSignal
): Promise<{ ok: boolean; status: number; rawOutput?: string; errorMessage?: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: message }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string; status?: string } };
      if (errJson?.error?.message) errMsg = errJson.error.message;
    } catch {
      // ignore body parse failure
    }
    return { ok: false, status: res.status, errorMessage: errMsg };
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  };
  const parts = json.candidates?.[0]?.content?.parts || [];
  const textParts = parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text || "");
  const rawOutput = (textParts.join("\n") || parts[0]?.text || "").trim();
  return { ok: true, status: 200, rawOutput };
}

export async function parseWithExternalLlm(
  message: string,
  accounts: AccountRecord[],
  branches: BranchRecord[],
  config: AiRuntimeConfig,
  pendingSlot?: ParsedIntentResult | null,
  ctx?: LlmContextSnapshot
): Promise<LlmCallResult> {
  if (config.provider === "builtin" || !config.apiKey) {
    return { parsed: null };
  }

  const systemPrompt = buildSystemPrompt(accounts, branches, pendingSlot, ctx);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);

  try {
    let rawOutput = "";
    let usedModel = config.model;

    if (config.provider === "gemini") {
      const candidates = Array.from(
        new Set([config.model || DEFAULT_GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS])
      );
      let lastError = "";

      for (const modelName of candidates) {
        usedModel = modelName;
        const attempt = await callGeminiOnce(config.apiKey, modelName, systemPrompt, message, controller.signal);
        if (attempt.ok && attempt.rawOutput) {
          rawOutput = attempt.rawOutput;
          // Persist auto-upgraded working model if original model had been deprecated
          if (modelName !== config.model && isDbConfigured()) {
            void saveAiRuntimeConfig({ model: modelName }).catch(() => {});
          }
          break;
        }
        lastError = attempt.errorMessage || `HTTP ${attempt.status}`;
        // Retry next fallback model only on 404 (model unavailable) or 400 unsupported modality
        if (attempt.status !== 404 && attempt.status !== 400) {
          return { parsed: null, error: `Gemini API (${modelName}): ${lastError}`, modelUsed: modelName };
        }
      }

      if (!rawOutput) {
        return { parsed: null, error: `Gemini API gagal: ${lastError || "Respons kosong"}`, modelUsed: usedModel };
      }
    } else {
      const base = (config.baseUrl || "https://api.groq.com/openai/v1").replace(/\/$/, "");
      usedModel = config.model || "llama-3.3-70b-versatile";
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: usedModel,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: message },
          ],
        }),
      });
      if (!res.ok) {
        let errMsg = `HTTP ${res.status}`;
        try {
          const errJson = (await res.json()) as { error?: { message?: string } };
          if (errJson?.error?.message) errMsg = errJson.error.message;
        } catch {
          // ignore
        }
        return { parsed: null, error: `${config.provider.toUpperCase()} API: ${errMsg}`, modelUsed: usedModel };
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawOutput = json.choices?.[0]?.message?.content || "";
    }

    const parsed = extractJsonObject(rawOutput);
    if (!parsed || typeof parsed.intent !== "string") {
      // If LLM returned plain text instead of JSON, treat it cleanly as conversational chat!
      if (rawOutput.trim().length > 0) {
        return {
          parsed: {
            intent: "chat",
            confidence: 0.9,
            engine: "llm",
            modelUsed: usedModel,
            reply: rawOutput.trim(),
            rawText: message,
          },
          modelUsed: usedModel,
        };
      }
      return { parsed: null, error: "Format respons AI tidak terbaca.", modelUsed: usedModel };
    }

    const validIntents = new Set([
      "exchange_cash_to_digital",
      "exchange_digital_to_cash",
      "transfer",
      "expense",
      "cash_in_income",
      "cash_in_capital",
      "report",
      "chat",
      "help",
      "unknown",
    ]);

    const intentVal = validIntents.has(parsed.intent)
      ? (parsed.intent as ParsedIntentResult["intent"])
      : "chat";

    return {
      parsed: {
        intent: intentVal === "unknown" && typeof parsed.reply === "string" && parsed.reply.trim() ? "chat" : intentVal,
        confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.92,
        engine: "llm",
        modelUsed: usedModel,
        reply: typeof parsed.reply === "string" ? parsed.reply.trim() : null,
        principalAmount:
          typeof parsed.principalAmount === "number" && Number.isFinite(parsed.principalAmount)
            ? Math.round(parsed.principalAmount)
            : null,
        adminFee:
          typeof parsed.adminFee === "number" && Number.isFinite(parsed.adminFee)
            ? Math.round(parsed.adminFee)
            : null,
        feeExplicit: Boolean(parsed.feeExplicit),
        feeSettlement:
          parsed.feeSettlement === "add_digital" || parsed.feeSettlement === "deduct_cash" || parsed.feeSettlement === "add_cash"
            ? parsed.feeSettlement
            : undefined,
        digitalAccountHint: typeof parsed.digitalAccountHint === "string" ? parsed.digitalAccountHint : null,
        cashAccountHint: typeof parsed.cashAccountHint === "string" ? parsed.cashAccountHint : null,
        fromAccountHint: typeof parsed.fromAccountHint === "string" ? parsed.fromAccountHint : null,
        toAccountHint: typeof parsed.toAccountHint === "string" ? parsed.toAccountHint : null,
        accountHint: typeof parsed.accountHint === "string" ? parsed.accountHint : null,
        category: typeof parsed.category === "string" ? parsed.category : null,
        customerName: typeof parsed.customerName === "string" ? parsed.customerName : null,
        note: typeof parsed.note === "string" ? parsed.note : message,
        reportType: typeof parsed.reportType === "string" ? (parsed.reportType as ParsedIntentResult["reportType"]) : undefined,
        period: typeof parsed.period === "string" ? (parsed.period as ParsedIntentResult["period"]) : undefined,
        branchHint: typeof parsed.branchHint === "string" ? parsed.branchHint : null,
        rawText: message,
        missingFields: Array.isArray(parsed.missingFields) ? parsed.missingFields.map(String) : [],
      },
      modelUsed: usedModel,
    };
  } catch (err: unknown) {
    const msg =
      err instanceof Error
        ? err.name === "AbortError"
          ? "Waktu tunggu koneksi AI habis (timeout 18 detik)"
          : err.message
        : "Gagal menghubungi server AI";
    return { parsed: null, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

export async function testExternalLlmConnection(override?: {
  provider?: AiRuntimeConfig["provider"];
  model?: string;
  baseUrl?: string;
  apiKey?: string;
}): Promise<{
  success: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  reply?: string;
  error?: string;
}> {
  const stored = await getAiRuntimeConfig();
  const provider = override?.provider || stored.provider;
  const apiKey = (override?.apiKey || "").trim() || stored.apiKey;
  const baseUrl = (override?.baseUrl || "").trim() || stored.baseUrl;
  let model = (override?.model || "").trim() || stored.model;
  if (provider === "gemini" && (!model || DEPRECATED_GEMINI_MODELS.has(model.toLowerCase()))) {
    model = DEFAULT_GEMINI_MODEL;
  }

  const start = Date.now();
  if (provider === "builtin") {
    return {
      success: true,
      provider: "builtin",
      model: "pos-annisa-nlp-v2",
      latencyMs: 1,
      reply: "Mode Built-in POS NLP aktif (100% gratis tanpa API Key).",
    };
  }

  if (!apiKey) {
    return {
      success: false,
      provider,
      model,
      latencyMs: Date.now() - start,
      error: "API Key belum diisi.",
    };
  }

  const res = await parseWithExternalLlm(
    "Halo, tes koneksi API key untuk POS-Annisa. Jawab singkat bahwa koneksi aktif.",
    [],
    [],
    { provider, model, baseUrl, apiKey, hasApiKey: true, autoConfirm: false }
  );

  if (res.parsed) {
    return {
      success: true,
      provider,
      model: res.modelUsed || model,
      latencyMs: Date.now() - start,
      reply: res.parsed.reply || "Koneksi AI aktif dan merespons dengan normal!",
    };
  }

  return {
    success: false,
    provider,
    model: res.modelUsed || model,
    latencyMs: Date.now() - start,
    error: res.error || "Gagal terhubung ke provider AI.",
  };
}
