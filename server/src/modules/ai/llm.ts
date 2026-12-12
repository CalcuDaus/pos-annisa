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
      ? "gemini-2.5-flash"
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

  return {
    provider,
    model: (map.get("ai_model") || process.env.AI_MODEL || defaultModel).trim(),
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
  if (update.model !== undefined) pairs.push(["ai_model", update.model.trim()]);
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
  pendingSlot?: ParsedIntentResult | null
): string {
  const accList = accounts
    .map((a) => `- id:${a.id} "${a.account_name}" (saldo Rp ${a.balance}, aktif:${a.is_active}, cabang:${a.branch_id})`)
    .join("\n");
  const brList = branches.map((b) => `- id:${b.id} "${b.name}" (${b.code})`).join("\n");

  return `Kamu adalah parser transaksi & laporan keuangan untuk POS-Annisa (toko konter HP & agen keuangan Indonesia).
TUGAS: Ubah pesan kasir/owner menjadi SATU objek JSON valid saja (tanpa markdown fence, tanpa teks lain).

Daftar Rekening di Database:
${accList || "- (belum ada rekening)"}

Daftar Cabang:
${brList || "- cabang-1"}

${pendingSlot ? `Konteks Pertanyaan Sebelumnya (belum lengkap): ${JSON.stringify(pendingSlot)}` : ""}

Aturan PENTING Anti-Selisih:
1. "orang beli dana 100rb untung 10rb, dana julia" -> intent="exchange_cash_to_digital", principalAmount=100000, adminFee=10000, feeExplicit=true, digitalAccountHint="Dana Julia".
2. JIKA pesan hanya menyebut untung tanpa nominal pokok (misal "orang beli dana 10 ribu untung, dana julia"), JANGAN mengarang nominal pokok! Set principalAmount=null, adminFee=10000, feeExplicit=true, missingFields=["principalAmount"].
3. Jika pesan menyebut nominal beli tanpa menyebut untung (misal "orang beli dana 50rb dana julia"), set principalAmount=50000, adminFee=null, feeExplicit=false.
4. "tarik tunai / narik duit" -> intent="exchange_digital_to_cash". feeSettlement="deduct_cash" (default) atau "add_digital" jika pelanggan transfer lebih termasuk admin.
5. "transfer / pindah saldo antar rekening" -> intent="transfer", fromAccountHint, toAccountHint, principalAmount, adminFee (default 0).
6. "pengeluaran / bayar listrik / beli makan / beli stok" -> intent="expense", principalAmount, category, accountHint, note.
7. "tambah modal / topup modal" -> intent="cash_in_capital", principalAmount, accountHint.
8. "pemasukan lain / jasa servis / komisi" -> intent="cash_in_income", principalAmount, accountHint, note.
9. "laporan / rekap / omzet / saldo / cek selisih / audit / mutasi / pengeluaran / hutang / titipan" -> intent="report", reportType ("summary"|"balances"|"audit"|"mutations"|"expenses"|"debts_deposits"), period ("today"|"yesterday"|"7d"|"30d"|"month"|"all"), accountHint, branchHint.

Schema JSON wajib:
{
  "intent": "exchange_cash_to_digital"|"exchange_digital_to_cash"|"transfer"|"expense"|"cash_in_income"|"cash_in_capital"|"report"|"help"|"unknown",
  "confidence": 0.0-1.0,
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

export async function parseWithExternalLlm(
  message: string,
  accounts: AccountRecord[],
  branches: BranchRecord[],
  config: AiRuntimeConfig,
  pendingSlot?: ParsedIntentResult | null
): Promise<ParsedIntentResult | null> {
  if (config.provider === "builtin" || !config.apiKey) {
    return null;
  }

  const systemPrompt = buildSystemPrompt(accounts, branches, pendingSlot);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    let rawOutput = "";

    if (config.provider === "gemini") {
      const model = config.model || "gemini-2.5-flash";
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: message }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawOutput = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
    } else {
      const base = (config.baseUrl || "https://api.groq.com/openai/v1").replace(/\/$/, "");
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: config.model || "llama-3.3-70b-versatile",
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: message },
          ],
        }),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawOutput = json.choices?.[0]?.message?.content || "";
    }

    const parsed = extractJsonObject(rawOutput);
    if (!parsed || typeof parsed.intent !== "string") return null;

    const validIntents = new Set([
      "exchange_cash_to_digital",
      "exchange_digital_to_cash",
      "transfer",
      "expense",
      "cash_in_income",
      "cash_in_capital",
      "report",
      "help",
      "unknown",
    ]);
    if (!validIntents.has(parsed.intent)) return null;

    return {
      intent: parsed.intent as ParsedIntentResult["intent"],
      confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.9,
      engine: "llm",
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
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
