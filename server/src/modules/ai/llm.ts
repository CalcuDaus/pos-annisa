import { getDb, isDbConfigured, toStr } from "../../config/db";
import type { AccountRecord, BranchRecord } from "../../types/models";
import type { FullWebsiteSnapshot } from "./actions";
import type {
  AiActionType,
  AiPeriodKey,
  AiReportKind,
  AiRuntimeConfig,
  LlmAgentDecision,
  RawAiAction,
  SuggestedRoute,
} from "./types";

const AI_SETTING_KEYS = [
  "ai_provider",
  "ai_model",
  "ai_base_url",
  "ai_api_key",
  "ai_auto_confirm",
] as const;

export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";
const GEMINI_FALLBACK_MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
];

const AI_CONFIG_CACHE_TTL_MS = 30_000;
let cachedAiConfig: { value: AiRuntimeConfig; expiresAt: number } | null = null;

// Models Google deprecated for new API keys (HTTP 404)
const DEPRECATED_GEMINI_MODELS = new Set([
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-1.5-flash",
  "gemini-1.5-pro",
]);

const RETRYABLE_HTTP_STATUSES = new Set([400, 404, 408, 429, 500, 502, 503, 504]);

const VALID_ACTION_TYPES = new Set<AiActionType>([
  "exchange_cash_to_digital",
  "exchange_digital_to_cash",
  "transfer",
  "expense",
  "cash_in_income",
  "cash_in_capital",
  "record_ppob_profit",
  "adjust_balance",
  "sync_ledger",
  "void_exchange",
  "void_transfer",
  "void_expense",
  "pos_checkout",
  "create_account",
  "update_account",
  "ensure_cash",
  "create_product",
  "update_product",
  "update_branch_stock",
  "delete_product",
  "create_category",
  "update_category",
  "delete_category",
  "create_customer",
  "create_debt",
  "add_debt",
  "payoff_debt",
  "create_deposit",
  "withdraw_deposit",
  "payoff_deposit",
  "create_branch",
  "update_branch",
  "map_account_branch",
]);

const VALID_REPORT_TYPES = new Set<AiReportKind>([
  "summary",
  "balances",
  "audit",
  "mutations",
  "expenses",
  "debts_deposits",
]);

const VALID_PERIODS = new Set<AiPeriodKey>([
  "today",
  "yesterday",
  "7d",
  "30d",
  "month",
  "all",
]);

export interface LlmContextSnapshot {
  userName?: string;
  userRole?: string;
  activeBranchId?: string;
  activeBranchLabel?: string;
  totalBalance?: number;
  todayProfit?: number;
  todayExpenses?: number;
  auditSummaryText?: string;
  snapshot?: FullWebsiteSnapshot;
  recentHistory?: Array<{ role: "user" | "assistant"; content: string }>;
  fewShotExamples?: Array<{ input: string; actions: RawAiAction[] }>;
}

export interface LlmAgentCallResult {
  decision: LlmAgentDecision | null;
  error?: string;
  modelUsed?: string;
}

export async function getAiRuntimeConfig(bypassCache = false): Promise<AiRuntimeConfig> {
  const now = Date.now();
  if (!bypassCache && cachedAiConfig && cachedAiConfig.expiresAt > now) {
    return cachedAiConfig.value;
  }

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
  if (provider === "gemini" && DEPRECATED_GEMINI_MODELS.has(resolvedModel.toLowerCase())) {
    resolvedModel = DEFAULT_GEMINI_MODEL;
  }

  const resolved: AiRuntimeConfig = {
    provider,
    model: resolvedModel,
    baseUrl: (map.get("ai_base_url") || process.env.AI_BASE_URL || defaultBaseUrl).trim(),
    apiKey,
    hasApiKey: Boolean(apiKey),
    autoConfirm: map.get("ai_auto_confirm") === "true",
  };
  cachedAiConfig = { value: resolved, expiresAt: now + AI_CONFIG_CACHE_TTL_MS };
  return resolved;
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

  cachedAiConfig = null;
  return getAiRuntimeConfig(true);
}

function buildCompactContextBlock(
  accounts: AccountRecord[],
  branches: BranchRecord[],
  ctx?: LlmContextSnapshot
): string {
  const snap = ctx?.snapshot;
  const activeBranchId = ctx?.activeBranchId || "all";
  const allAccounts = snap ? snap.accounts : accounts;
  const isCashName = (n: string) => /(kas|tunai|laci|cash|dompet fisik)/i.test(n || "");
  const defaultStoreCash =
    activeBranchId !== "all"
      ? allAccounts.find((a) => a.is_active && a.branch_id === activeBranchId && isCashName(a.account_name))
      : allAccounts.find((a) => a.is_active && isCashName(a.account_name));

  const accLines = allAccounts.map((a) => {
    const discVal = "discrepancy" in a && typeof a.discrepancy === "number" ? a.discrepancy : 0;
    const disc = discVal !== 0 ? `, selisih_historis:${Math.round(discVal)}` : "";
    const kindTag = isCashName(a.account_name) ? "KAS" : "DIGITAL";
    const scopeTag =
      activeBranchId !== "all" && a.branch_id === activeBranchId
        ? "TOKO_INI"
        : a.branch_id === "all"
          ? "BERSAMA"
          : a.branch_id;
    return `- id:${a.id} "${a.account_name}" [${kindTag}|${scopeTag}] saldo:Rp${Math.round(a.balance).toLocaleString("id-ID")} aktif:${a.is_active ? 1 : 0}${disc}`;
  });

  const brLines = (snap ? snap.branches : branches).map(
    (b) => `- id:"${b.id}" "${b.name}" (${b.code}) aktif:${b.is_active ? 1 : 0}`
  );

  const catLines = snap?.categories?.length
    ? snap.categories.slice(0, 40).map((c) => `- id:${c.id} "${c.name}" (${c.product_count} produk)`)
    : [];

  const prodLines = snap?.products?.length
    ? snap.products.slice(0, 60).map((p) => {
        if (p.stock_mode === "unlimited") {
          return `- id:${p.id} "${p.name}" [${p.product_code}] modal:${p.cost_price} jual:${p.price} stok:NON-STOK/UNLIMITED`;
        }
        const bs = Object.entries(p.branch_stocks || {})
          .map(([k, v]) => `${k}:${v}`)
          .join(",");
        return `- id:${p.id} "${p.name}" [${p.product_code}] modal:${p.cost_price} jual:${p.price} stok:${p.stock}${bs ? ` (${bs})` : ""}`;
      })
    : [];

  const custLines = snap?.customers?.length
    ? snap.customers.slice(0, 60).map((c) => `- id:${c.id} "${c.name}"${c.phone ? ` (${c.phone})` : ""}`)
    : [];

  const debtLines = snap?.debts?.length
    ? snap.debts.slice(0, 30).map((d) => `- debtId:${d.id} custId:${d.customer_id} "${d.customer_name}" Rp${Math.round(d.amount).toLocaleString("id-ID")}${d.note ? ` (${d.note})` : ""}`)
    : [];

  const depLines = snap?.deposits?.length
    ? snap.deposits.slice(0, 30).map((d) => `- depositId:${d.id} custId:${d.customer_id} "${d.customer_name}" Rp${Math.round(d.amount).toLocaleString("id-ID")}${d.note ? ` (${d.note})` : ""}`)
    : [];

  const exLines = snap?.recentExchanges?.length
    ? snap.recentExchanges.slice(0, 8).map((e) => `- id:${e.id} ref:${e.reference_no} ${e.type} ${e.digital_account_name} pokok:${e.principal_amount} admin:${e.admin_fee} waktu:${e.created_at}${e.is_voided ? " [VOIDED]" : ""}`)
    : [];

  const tfLines = snap?.recentTransfers?.length
    ? snap.recentTransfers.slice(0, 8).map((t) => `- id:${t.id} ref:${t.reference_no} ${t.from_account_name} -> ${t.to_account_name} nominal:${t.amount} admin:${t.transfer_fee} waktu:${t.created_at}${t.is_voided ? " [VOIDED]" : ""}`)
    : [];

  const expLines = snap?.recentExpenses?.length
    ? snap.recentExpenses.slice(0, 6).map((e) => `- id:${e.id} ${e.date} ${e.category} Rp${Math.round(e.amount).toLocaleString("id-ID")} "${(e.description || "").slice(0, 40)}" waktu:${e.created_at}${e.is_voided ? " [VOIDED]" : ""}`)
    : [];

  const sections: string[] = [
    `KONTEKS LIVE DATABASE POS-ANNISA:
- User: ${ctx?.userName || "Pengguna"} | Role: ${(ctx?.userRole || "kasir").toUpperCase()} | Toko/Cabang Aktif: ${ctx?.activeBranchLabel || "Semua Cabang"} (${activeBranchId})${defaultStoreCash ? ` | Kas Tunai Default Toko Ini: "${defaultStoreCash.account_name}" (id:${defaultStoreCash.id})` : ""}
- Total Saldo Aktif: Rp ${Math.round(ctx?.totalBalance ?? 0).toLocaleString("id-ID")}${ctx?.todayProfit !== undefined ? ` | Laba Hari Ini: Rp ${Math.round(ctx.todayProfit).toLocaleString("id-ID")}` : ""}${ctx?.todayExpenses !== undefined ? ` | Pengeluaran Hari Ini: Rp ${Math.round(ctx.todayExpenses).toLocaleString("id-ID")}` : ""}${ctx?.auditSummaryText ? `\n- Audit Buku Besar: ${ctx.auditSummaryText}` : ""}`,
    `[REKENING & SALDO LIVE]\n${accLines.join("\n") || "- (kosong)"}`,
    `[CABANG]\n${brLines.join("\n") || "- cabang-1"}`,
  ];

  if (catLines.length > 0) sections.push(`[KATEGORI]\n${catLines.join("\n")}`);
  if (prodLines.length > 0) sections.push(`[PRODUK (${snap?.products?.length ?? 0} total)]\n${prodLines.join("\n")}`);
  if (custLines.length > 0) sections.push(`[PELANGGAN (${snap?.customers?.length ?? 0} total)]\n${custLines.join("\n")}`);
  if (debtLines.length > 0) sections.push(`[HUTANG AKTIF]\n${debtLines.join("\n")}`);
  if (depLines.length > 0) sections.push(`[TITIPAN UANG AKTIF]\n${depLines.join("\n")}`);
  if (exLines.length > 0) sections.push(`[TRANSAKSI TUKAR SALDO TERAKHIR]\n${exLines.join("\n")}`);
  if (tfLines.length > 0) sections.push(`[TRANSFER ANTAR KAS TERAKHIR]\n${tfLines.join("\n")}`);
  if (expLines.length > 0) sections.push(`[PENGELUARAN TERAKHIR]\n${expLines.join("\n")}`);

  return sections.join("\n\n");
}

function buildAgentSystemPrompt(
  accounts: AccountRecord[],
  branches: BranchRecord[],
  pendingSlot?: unknown,
  ctx?: LlmContextSnapshot
): string {
  const liveData = buildCompactContextBlock(accounts, branches, ctx);
  const fewShotBlock =
    ctx?.fewShotExamples && ctx.fewShotExamples.length > 0
      ? `\n[MEMORI CONTOH TERVERIFIKASI TOKO INI (IKUTI GAYA & KEBIASAAN PENGGUNA)]\n${ctx.fewShotExamples
          .slice(0, 4)
          .map((ex, idx) => `${idx + 1}. Input: "${ex.input}" -> actions: ${JSON.stringify(ex.actions)}`)
          .join("\n")}\n`
      : "";

  return `Kamu adalah **Copilot AI Pengendali Penuh Website POS-Annisa** (kasir konter HP, agen BRILink/DANA/E-Wallet, stok barang, hutang/titipan, & pembukuan anti-selisih multi-cabang).
Kamu BISA mengelola SELURUH isi website ini langsung melalui chat!

${liveData}${fewShotBlock}

${pendingSlot ? `[KONTEKS KLARIFIKASI / DRAFT SEBELUMNYA YANG BELUM SELESAI]\n${JSON.stringify(pendingSlot)}\nGabungkan jawaban user terbaru dengan konteks sebelumnya di atas!\n` : ""}
ATURAN EMAS (WAJIB DIPATUHI):
1. **DUKUNG MULTI-INPUT / BATCH & PERMINTAAN KOMPLEKS (1 sampai 25 aksi sekaligus!)**:
   Jika user memasukkan lebih dari 1 transaksi/perintah dalam satu pesan — baik dipisah baris baru, koma, kata hubung **"dan" / "sama" / "terus" / "+"**, nomor 1-2-3, maupun kalimat panjang yang campur aduk ("banyak maunya") — JANGAN PERNAH MENOLAK atau cuma ambil 1!
   Contoh: \`"beli dana julia 90 dan gopay 10rb"\` → WAJIB hasilkan **2 aksi** \`exchange_cash_to_digital\`: (1) Dana Julia pokok 90000 (adminFee: null agar otomatis tarif tier), (2) Gopay pokok 10000 (adminFee: null).
2. **TAHAN TYPO, SINGKATAN & BAHASA KONTER SEHARI-HARI**:
   - Pahami typo/singkatan wajar: "blii"/"bli"=beli, "dna jula"/"dj"=Dana Julia, "gpy"/"gopy"=Gopay, "mdr"=Mandiri, "sbk"=Seabank, "trk tuni"=tarik tunai, "pengluaran"=pengeluaran, "sesuain"/"opnme"=penyesuaian saldo.
   - **SHORTHAND RIBUAN KONTER**: Jika angka polos 1..999 muncul di samping nama rekening/transaksi (misal \`"beli dana julia 90"\`, \`"gopay 50"\`, \`"tarik 200"\`, \`"makan 25"\`), dalam konteks konter HP itu artinya RIBUAN (90 = 90000, 50 = 50000, 200 = 200000, 25 = 25000)! Tetap jelaskan singkat di \`reply\` (misal *"90 saya baca Rp 90.000, silakan konfirmasi"*) agar user bisa cek.
   - Jika angka/maksud BENAR-BENAR rancu dan tidak bisa ditebak aman (misal *"orang beli dana 10 ribu untung, dana julia"* tanpa nominal pokok, atau *"beli dana 50rb"* tanpa sebut Dana yang mana dari 4 akun DANA), WAJIB pakai \`mode: "clarify"\`!
3. **PENYESUAIAN SALDO / OPNAME & SEMUA FITUR WEBSITE SUDAH OTOMATIS**:
   JANGAN pernah bilang "belum otomatis" atau "silakan buka menu X"! Kamu PUNYA aksi resmi \`adjust_balance\`, \`sync_ledger\`, \`create_account\`, \`update_account\`, \`create_product\`, \`update_product\`, \`update_branch_stock\`, \`delete_product\`, \`create_category\`, \`update_category\`, \`delete_category\`, \`create_customer\`, \`create_debt\`, \`add_debt\`, \`payoff_debt\`, \`create_deposit\`, \`withdraw_deposit\`, \`payoff_deposit\`, \`pos_checkout\`, \`void_exchange\`, \`void_transfer\`, \`void_expense\`, \`create_branch\`, \`update_branch\`, \`map_account_branch\`, serta 6 transaksi keuangan rutin.
3b. **ATURAN PEMBATALAN / CANCEL TRANSAKSI (WAJIB AKURAT — JANGAN SALAH PILIH!)**:
   - Referensi \`TF-...\` atau pembatalan **transfer / pindah saldo antar kas** → WAJIB pakai \`void_transfer\` (JANGAN PERNAH pakai \`void_exchange\`!).
   - Referensi \`EX-...\` atau pembatalan **tukar saldo (beli saldo / tarik tunai)** → WAJIB pakai \`void_exchange\`.
   - Referensi \`EXP-...\` atau pembatalan **pengeluaran** → WAJIB pakai \`void_expense\`.
   - Jika user berkata *"cancel yang sebelumnya"* / *"batalkan transaksi terakhir"* → Bandingkan \`waktu\` paling baru di antara \`[TRANSFER ANTAR KAS TERAKHIR]\`, \`[TRANSAKSI TUKAR SALDO TERAKHIR]\`, \`[PENGELUARAN TERAKHIR]\`, serta riwayat chat tepat sebelumnya! Pilih tipe aksi yang TEPAT dan WAJIB sertakan \`recordId\` & \`referenceNo\` yang persis cocok dari daftar live database di atas!
3c. **KAMUS INTENT KASIR TIAP TOKO & LARANGAN MENCEMARI LABA (SANGAT KRITIS!)**:
   Pahami kebiasaan bahasa kasir konter HP di setiap cabang secara mendalam:
   - **A. TAMBAH / ISI / SESUAIKAN SALDO REKENING TOKO (NON-LABA!)**:
     - Perintah seperti *"tambahkan saldo seabank 100"*, *"tambah saldo dana julia 200"*, *"isi saldo bri 500rb"*, *"tambah modal kas 1jt"*, *"sesuaikan/koreksi saldo seabank"* → **BUKAN KEUNTUNGAN / BUKAN LABA!** **DILARANG KERAS memakai \`cash_in_income\`!**
     - Jika kasir menyebut **nominal tambahan (+X)** (mis. *"tambahkan saldo seabank 100"*, *"tambah modal kas 500rb"*): pakai **\`cash_in_capital\`** (Tambah Modal / Penambahan Saldo Non-Laba, \`profitImpact = 0\`) — atau jika masih ragu apakah uangnya diambil dari kas toko lain (\`transfer\`) vs modal luar (\`cash_in_capital\`), pakai \`mode: "clarify"\` dengan \`quickReplies\` (*"Tambah Saldo/Modal (Non-Laba)"*, *"Transfer dari Kas Toko"*).
     - Jika kasir menyebut **saldo akhir/target baru (=X)** (mis. *"saldo seabank sekarang jadi 500rb"*, *"sesuaikan saldo dana jadi 1,2jt"*, *"opname kas 3jt"*): pakai **\`adjust_balance\`** (\`targetBalance\`). Jika role \`KASIR\` belum berizin \`adjust_balance\`, JANGAN PERNAH alihkan ke \`cash_in_income\` — jelaskan dengan sopan atau tawarkan \`cash_in_capital\` jika memang menambah saldo!
     - Jika kasir mengoreksi jawaban AI sebelumnya dengan kata singkat seperti *"di tambahkan"* / *"bukan beli, tambah saldo"* setelah AI keliru mengira *Beli Saldo*, itu artinya **MENAMBAH SALDO REKENING TOKO TANPA MENAMBAH LABA (\`cash_in_capital\`)** — JANGAN PERNAH ubah jadi \`cash_in_income\`!
   - **B. PINDAH SALDO ANTAR REKENING TOKO**:
     - *"pindah saldo mandiri ke dana 450 admin 1"*, *"isi seabank dari kas 100rb"*, *"setor kas ke bri 1jt"* → WAJIB **\`transfer\`** (Non-Laba).
   - **C. TRANSAKSI PELANGGAN (BELI SALDO / TARIK TUNAI / PPOB)**:
     - Pelanggan beli/top-up saldo digital (kas masuk, saldo digital toko BERKURANG, ada untung/fee): *"beli dana julia 100"*, *"orang beli gopay 50rb untung 2rb"* → **\`exchange_cash_to_digital\`**.
     - Pelanggan tarik tunai (saldo digital toko BERTAMBAH, kas keluar, ada untung/fee): *"tarik dana bisnis 100 untung 3"*, *"tarek bri 500"* → **\`exchange_digital_to_cash\`**.
     - Catat untung/laba saja (PPOB/tagihan/untung tambahan): *"tambahkan untung 3k"*, *"bayar listrik untung 2rb"*, *"token pln untung 3rb"* → **\`record_ppob_profit\`** (\`accountId: null\` kecuali disebut).
   - **D. \`cash_in_income\` (Pemasukan/Laba Lainnya) HANYA BOLEH DIPAKAI** jika user secara **EKSPLISIT** menyebut kata **laba / untung / pemasukan jasa / cashback / bonus / komisi** yang langsung masuk ke rekening tertentu (mis. *"dapat cashback 25rb masuk seabank"*, *"pemasukan servis hp 100rb masuk kas"*).
   - **E. KONTEKS KAS TUNAI TIAP TOKO**:
     - Untuk semua transaksi tunai, selalu pilih **Kas Tunai Default Toko Ini** (yang bertanda \`[KAS|TOKO_INI]\` pada konteks di atas) kecuali kasir secara eksplisit menyebut nama kas cabang lain!
4. **BERPIKIR, BERTANYA & KONFIRMASI JIKA TIDAK JELAS (\`mode: "clarify"\`)**:
   - Jika user kirim 3 perintah: 2 sudah jelas tapi 1 kurang nominal/rekening → Jelaskan 2 yang sudah kamu pahami, simpan di \`partialActions\`, dan tanyakan detail 1 item yang belum jelas disertai \`quickReplies\` 1-tap!
5. **ANTI-SELISIH & HAK AKSES ROLE**:
   - Role KASIR hanya boleh: transaksi tukar saldo, transfer, pengeluaran, pemasukan/modal, POS checkout, void, pelanggan, hutang/titipan, laporan cabang sendiri.
   - Role ADMIN boleh semua fitur KASIR + penyesuaian saldo, rekening, produk, stok, kategori.
   - Role OWNER boleh SELURUH website termasuk cabang & mapping cabang.
   - Jika user meminta aksi di luar hak akses rolenya, balas dengan \`mode: "chat"\` secara sopan.
6. **FORMAT NOMINAL INDONESIA**:
   Pahami "50rb"/"50k" = 50000, "1,5jt"/"1.5jt" = 1500000, "525434" = 525434, "goceng" = 5000, "gocap" = 50000, "cepek" = 100000.

KATALOG AKSI LENGKAP (\`actions[]\` saat \`mode: "action_plan"\`):
Setiap elemen di \`actions\` adalah objek dengan \`type\` dan parameter relevan:
- \`exchange_cash_to_digital\`: { type, principalAmount, adminFee (null jika tidak disebut -> otomatis tarif tier), feeExplicit (bool), digitalAccountId?, digitalAccountHint, cashAccountHint?, customerName?, note? }
- \`exchange_digital_to_cash\`: { type, principalAmount, adminFee?, feeExplicit?, feeSettlement ("deduct_cash"|"add_digital"), digitalAccountId?, digitalAccountHint, cashAccountHint?, customerName?, note? }
- \`transfer\`: { type, principalAmount, adminFee?, fromAccountId?, fromAccountHint, toAccountId?, toAccountHint, note? }
- \`expense\`: { type, principalAmount, category?, accountId?, accountHint?, note? }
- \`cash_in_income\`: { type, principalAmount, accountId?, accountHint, note? } (HANYA jika eksplisit pemasukan/laba/cashback/komisi masuk rekening — menambah Laba Bersih!)
- \`cash_in_capital\`: { type, principalAmount, accountId?, accountHint, note? } (Tambah Modal / Penambahan Saldo Rekening Toko — NON-LABA, tidak menambah Laba Bersih!)
- \`record_ppob_profit\`: { type, serviceName (mis. "Bayar Tagihan Listrik PLN"|"Token Listrik"|"PDAM"|"BPJS"|"Pulsa/Kuota"), amount (untung/laba langsung, mis. 2000 atau 3000), billAmount? (tagihan/modal opsional, mis. 48771), sellingPrice? (harga jual opsional, mis. 50000 -> untung otomatis = sellingPrice - billAmount), customerName?, accountId? (NULL secara default untuk catat laba saja tanpa mengubah saldo rekening volatile!), accountHint? (isi HANYA jika user eksplisit minta laba masuk rekening tertentu), note? }
  *PENTING PPOB/TAGIHAN*: Untuk bayar tagihan listrik/PLN/PDAM/BPJS/pulsa/token/PPOB dimana user hanya ingin mencatat untungnya (mis. "bayar listrik untung 2rb", "listrik tagihan 48771 jual 50rb a.n dahlia"), SELALU pakai \`record_ppob_profit\` dengan \`accountId: null\` kecuali user minta masuk rekening tertentu!
- \`adjust_balance\`: { type, accountId?, accountHint, targetBalance (saldo riil baru!), syncHistoricalDiscrepancy? (bool, true jika user juga minta nolkan selisih historis), reason? }
- \`sync_ledger\`: { type, accountId?, accountHint ("all" untuk semua rekening berselisih, atau nama rekening spesifik) }
- \`void_exchange\`: { type, recordId?, referenceNo?, reason? } (KHUSUS transaksi tukar saldo \`EX-...\`)
- \`void_transfer\`: { type, recordId?, referenceNo?, reason? } (KHUSUS transfer antar kas \`TF-...\`)
- \`void_expense\`: { type, recordId?, reason? } (KHUSUS pengeluaran \`EXP-...\`)
- \`pos_checkout\`: { type, items: [{ productId?, productHint, quantity }], paymentMethod ("cash"|"transfer"|"qris"), accountId?, accountHint?, payment?, customerName?, branchId? }
- \`create_account\`: { type, accountName, initialBalance?, branchId?, branchHint?, isActive? }
- \`update_account\`: { type, accountId?, accountHint, newAccountName?, isActive?, branchId?, branchHint? }
- \`ensure_cash\`: { type, branchId?, branchHint? }
- \`create_product\`: { type, productName, price, costPrice?, stock?, stockMode? ("tracked"|"unlimited" — pakai "unlimited" untuk produk digital/tanpa stok spt Diamond FF, Top-Up Game, Token PLN, Pulsa), categoryId?, categoryHint?, productCode?, barcode?, description?, branchId? }
- \`update_product\`: { type, productId?, productHint, productName?, price?, costPrice?, stock?, stockDelta?, stockMode? ("tracked"|"unlimited"), categoryId?, categoryHint?, description? }
- \`update_branch_stock\`: { type, productId?, productHint, branchId?, branchHint?, stock? (set absolut), stockDelta? (+N atau -N) }
- \`delete_product\`: { type, productId?, productHint }
- \`create_category\`: { type, categoryName }
- \`update_category\`: { type, categoryId?, categoryHint, newCategoryName }
- \`delete_category\`: { type, categoryId?, categoryHint }
- \`create_customer\`: { type, customerName, phone?, email?, address? }
- \`create_debt\`: { type, customerId?, customerName, phone?, amount, note? }
- \`add_debt\`: { type, debtId?, customerName, amount }
- \`payoff_debt\`: { type, debtId?, customerName }
- \`create_deposit\`: { type, customerId?, customerName, phone?, amount, note? }
- \`withdraw_deposit\`: { type, depositId?, customerName, amount }
- \`payoff_deposit\`: { type, depositId?, customerName }
- \`create_branch\`: { type, branchName, branchCode?, address?, phone? }
- \`update_branch\`: { type, branchId?, branchHint, branchName?, branchCode?, address?, phone?, isActive? }
- \`map_account_branch\`: { type, accountId?, accountHint, branchId?, branchHint }

KELUARKAN HANYA SATU OBJEK JSON VALID (tanpa markdown fence \`\`\`):
{
  "mode": "action_plan" | "report" | "clarify" | "chat" | "help",
  "confidence": 0.0-1.0,
  "reply": "Penjelasan ramah, jelas, dan ringkas dalam Bahasa Indonesia untuk ditampilkan ke user",
  "actions": [ ... ],
  "report": {
    "reportType": "summary"|"balances"|"audit"|"mutations"|"expenses"|"debts_deposits",
    "period": "today"|"yesterday"|"7d"|"30d"|"month"|"all",
    "accountHint": string|null,
    "branchHint": string|null
  },
  "clarify": {
    "question": "Pertanyaan spesifik dan jelas",
    "missingDetails": ["..."],
    "partialActions": [ ... ],
    "quickReplies": [{ "label": "Teks tombol singkat", "value": "Jawaban yang dikirim saat diklik" }]
  },
  "suggestedRoute": { "label": "Buka ...", "path": "/accounts|/products|/reports|..." } | null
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

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function strOrNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s : null;
}

function normalizeRawAction(input: unknown): RawAiAction | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  const rawType = String(o.type || o.action || o.intent || "").trim() as AiActionType;
  if (!VALID_ACTION_TYPES.has(rawType)) return null;

  const rawItems = Array.isArray(o.items)
    ? o.items
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
        .map((it) => ({
          productId: numOrNull(it.productId ?? it.product_id),
          productHint: strOrNull(it.productHint ?? it.product_name ?? it.productName ?? it.name),
          quantity: Math.max(1, Math.floor(Number(it.quantity ?? it.qty ?? 1) || 1)),
        }))
    : undefined;

  return {
    type: rawType,
    principalAmount: numOrNull(o.principalAmount ?? o.principal_amount),
    amount: numOrNull(o.amount ?? o.nominal),
    adminFee: numOrNull(o.adminFee ?? o.admin_fee ?? o.fee ?? o.transferFee ?? o.transfer_fee),
    feeExplicit: o.feeExplicit !== undefined ? Boolean(o.feeExplicit) : o.adminFee !== undefined && o.adminFee !== null,
    feeSettlement:
      o.feeSettlement === "add_digital" || o.feeSettlement === "deduct_cash" || o.feeSettlement === "add_cash"
        ? o.feeSettlement
        : undefined,
    targetBalance: numOrNull(o.targetBalance ?? o.target_balance ?? o.realBalance ?? o.real_balance ?? o.newBalance),
    syncHistoricalDiscrepancy: Boolean(o.syncHistoricalDiscrepancy ?? o.sync_historical_discrepancy),
    digitalAccountId: numOrNull(o.digitalAccountId ?? o.digital_account_id),
    digitalAccountHint: strOrNull(o.digitalAccountHint ?? o.digital_account ?? o.digitalAccount),
    cashAccountId: numOrNull(o.cashAccountId ?? o.cash_account_id),
    cashAccountHint: strOrNull(o.cashAccountHint ?? o.cash_account ?? o.cashAccount),
    fromAccountId: numOrNull(o.fromAccountId ?? o.from_account_id),
    fromAccountHint: strOrNull(o.fromAccountHint ?? o.from_account ?? o.fromAccount),
    toAccountId: numOrNull(o.toAccountId ?? o.to_account_id),
    toAccountHint: strOrNull(o.toAccountHint ?? o.to_account ?? o.toAccount),
    accountId: numOrNull(o.accountId ?? o.account_id),
    accountHint: strOrNull(o.accountHint ?? o.account_hint ?? o.account),
    accountName: strOrNull(o.accountName ?? o.account_name),
    newAccountName: strOrNull(o.newAccountName ?? o.new_account_name),
    initialBalance: numOrNull(o.initialBalance ?? o.initial_balance ?? o.balance),
    isActive: o.isActive !== undefined && o.isActive !== null ? Boolean(o.isActive) : o.is_active !== undefined && o.is_active !== null ? Boolean(o.is_active) : null,
    imageUrl: strOrNull(o.imageUrl ?? o.image_url),
    recordId: numOrNull(o.recordId ?? o.record_id ?? o.id),
    referenceNo: strOrNull(o.referenceNo ?? o.reference_no),
    reason: strOrNull(o.reason ?? o.alasan),
    serviceName: strOrNull(o.serviceName ?? o.service_name ?? o.layanan),
    billAmount: numOrNull(o.billAmount ?? o.bill_amount ?? o.tagihan),
    sellingPrice: numOrNull(o.sellingPrice ?? o.selling_price ?? o.harga_jual),
    category: strOrNull(o.category),
    note: strOrNull(o.note ?? o.catatan),
    description: strOrNull(o.description ?? o.deskripsi),
    branchId: strOrNull(o.branchId ?? o.branch_id),
    branchHint: strOrNull(o.branchHint ?? o.branch_hint ?? o.branch),
    productId: numOrNull(o.productId ?? o.product_id),
    productHint: strOrNull(o.productHint ?? o.product_hint),
    productName: strOrNull(o.productName ?? o.product_name ?? o.name),
    productCode: strOrNull(o.productCode ?? o.product_code),
    barcode: strOrNull(o.barcode),
    categoryId: numOrNull(o.categoryId ?? o.category_id),
    categoryHint: strOrNull(o.categoryHint ?? o.category_hint),
    categoryName: strOrNull(o.categoryName ?? o.category_name),
    newCategoryName: strOrNull(o.newCategoryName ?? o.new_category_name),
    costPrice: numOrNull(o.costPrice ?? o.cost_price ?? o.harga_modal),
    price: numOrNull(o.price ?? o.harga_jual),
    stock: numOrNull(o.stock ?? o.stok),
    stockDelta: numOrNull(o.stockDelta ?? o.stock_delta),
    stockMode: (() => {
      const rawMode = String(o.stockMode ?? o.stock_mode ?? "").toLowerCase().trim();
      if (!rawMode) return null;
      if (rawMode === "unlimited" || rawMode === "non_stok" || rawMode === "non-stok" || rawMode === "tanpa_stok" || rawMode === "digital") {
        return "unlimited";
      }
      if (rawMode === "tracked" || rawMode === "fisik" || rawMode === "terhitung") {
        return "tracked";
      }
      return null;
    })(),
    items: rawItems,
    paymentMethod:
      o.paymentMethod === "cash" || o.paymentMethod === "transfer" || o.paymentMethod === "qris" || o.paymentMethod === "debt"
        ? o.paymentMethod
        : null,
    payment: numOrNull(o.payment),
    customerId: numOrNull(o.customerId ?? o.customer_id),
    customerName: strOrNull(o.customerName ?? o.customer_name ?? o.pelanggan),
    phone: strOrNull(o.phone ?? o.no_hp),
    email: strOrNull(o.email),
    address: strOrNull(o.address ?? o.alamat),
    debtId: numOrNull(o.debtId ?? o.debt_id),
    depositId: numOrNull(o.depositId ?? o.deposit_id),
    branchName: strOrNull(o.branchName ?? o.branch_name),
    branchCode: strOrNull(o.branchCode ?? o.branch_code),
  };
}

function buildGeminiContents(
  message: string,
  recentHistory?: Array<{ role: "user" | "assistant"; content: string }>
): Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> {
  const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];

  for (const h of (recentHistory || []).slice(-6)) {
    const text = (h.content || "").trim().slice(0, 300);
    if (!text) continue;
    const role: "user" | "model" = h.role === "user" ? "user" : "model";
    if (contents.length > 0 && contents[contents.length - 1].role === role) {
      contents[contents.length - 1].parts[0].text += `\n${text}`;
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }

  // Gemini requires first turn to be user; drop leading model turn if any
  while (contents.length > 0 && contents[0].role !== "user") {
    contents.shift();
  }

  if (contents.length > 0 && contents[contents.length - 1].role === "user") {
    contents[contents.length - 1].parts[0].text += `\n${message}`;
  } else {
    contents.push({ role: "user", parts: [{ text: message }] });
  }

  return contents;
}

async function callGeminiOnce(
  apiKey: string,
  model: string,
  systemPrompt: string,
  contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>,
  signal: AbortSignal,
  skipThinkingConfig = false
): Promise<{ ok: boolean; status: number; rawOutput?: string; errorMessage?: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const generationConfig: Record<string, unknown> = {
    temperature: 0.1,
    maxOutputTokens: 2048,
    responseMimeType: "application/json",
  };
  // Gemini 3 models default to high dynamic thinking (3-9s extra latency!).
  // Setting thinkingLevel: "minimal" makes structured JSON action extraction 4x-8x faster!
  if (!skipThinkingConfig && /^gemini-3/i.test(model)) {
    generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig,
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
    // Graceful safety: if a specific endpoint rejects thinkingConfig with HTTP 400, immediately retry without it
    if (res.status === 400 && !skipThinkingConfig && /thinking/i.test(errMsg)) {
      return callGeminiOnce(apiKey, model, systemPrompt, contents, signal, true);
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

export async function planWithExternalLlm(
  message: string,
  accounts: AccountRecord[],
  branches: BranchRecord[],
  config: AiRuntimeConfig,
  pendingSlot?: unknown,
  ctx?: LlmContextSnapshot
): Promise<LlmAgentCallResult> {
  if (config.provider === "builtin" || !config.apiKey) {
    return { decision: null };
  }

  const systemPrompt = buildAgentSystemPrompt(accounts, branches, pendingSlot, ctx);
  const overallDeadline = Date.now() + 26000;

  try {
    let rawOutput = "";
    let usedModel = config.model;

    if (config.provider === "gemini") {
      const candidates = Array.from(
        new Set([config.model || DEFAULT_GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS])
      ).slice(0, 5);
      const contents = buildGeminiContents(message, ctx?.recentHistory);
      let lastError = "";
      let primaryWasDeprecated404 = false;

      for (let idx = 0; idx < candidates.length; idx++) {
        const modelName = candidates[idx];
        const remainingMs = overallDeadline - Date.now();
        if (remainingMs < 3000) break;

        usedModel = modelName;
        const perModelTimeout = Math.min(6500, remainingMs);
        const attemptCtrl = new AbortController();
        const attemptTimer = setTimeout(() => attemptCtrl.abort(), perModelTimeout);

        try {
          const attempt = await callGeminiOnce(config.apiKey, modelName, systemPrompt, contents, attemptCtrl.signal);
          if (attempt.ok && attempt.rawOutput) {
            rawOutput = attempt.rawOutput;
            // Persist auto-upgrade ONLY when the stored model was permanently deprecated (404), NOT on temporary 503/429 spikes!
            if (primaryWasDeprecated404 && modelName !== config.model && isDbConfigured()) {
              void saveAiRuntimeConfig({ model: modelName }).catch(() => {});
            }
            break;
          }
          lastError = attempt.errorMessage || `HTTP ${attempt.status}`;
          if (idx === 0 && attempt.status === 404) {
            primaryWasDeprecated404 = true;
          }
          // Fail over cleanly to the next working Gemini model on 503/429/5xx/404/400!
          if (!RETRYABLE_HTTP_STATUSES.has(attempt.status)) {
            return { decision: null, error: `Gemini API (${modelName}): ${lastError}`, modelUsed: modelName };
          }
        } catch (attemptErr: unknown) {
          lastError =
            attemptErr instanceof Error
              ? attemptErr.name === "AbortError"
                ? `Timeout ${Math.round(perModelTimeout / 1000)}d pada ${modelName}`
                : attemptErr.message
              : "Gagal menghubungi Gemini";
          // Continue to next failover model!
        } finally {
          clearTimeout(attemptTimer);
        }
      }

      if (!rawOutput) {
        return { decision: null, error: `Gemini API sibuk/gagal (${lastError || "Respons kosong"})`, modelUsed: usedModel };
      }
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 22000);
      try {
        const base = (config.baseUrl || "https://api.groq.com/openai/v1").replace(/\/$/, "");
        usedModel = config.model || "llama-3.3-70b-versatile";
        const openAiMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
          { role: "system", content: systemPrompt },
          ...(ctx?.recentHistory || []).slice(-10).map((h) => ({
            role: h.role,
            content: (h.content || "").slice(0, 600),
          })),
          { role: "user", content: message },
        ];

        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: usedModel,
            temperature: 0.15,
            max_tokens: 4096,
            response_format: { type: "json_object" },
            messages: openAiMessages,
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
          return { decision: null, error: `${config.provider.toUpperCase()} API: ${errMsg}`, modelUsed: usedModel };
        }
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        rawOutput = json.choices?.[0]?.message?.content || "";
      } finally {
        clearTimeout(timer);
      }
    }

    const parsed = extractJsonObject(rawOutput);
    if (!parsed) {
      if (rawOutput.trim().length > 0) {
        return {
          decision: {
            mode: "chat",
            confidence: 0.9,
            engine: "llm",
            modelUsed: usedModel,
            reply: rawOutput.trim(),
            rawText: message,
          },
          modelUsed: usedModel,
        };
      }
      return { decision: null, error: "Format respons AI tidak terbaca.", modelUsed: usedModel };
    }

    const rawSuggested = parsed.suggestedRoute as Record<string, unknown> | null | undefined;
    const suggestedRoute: SuggestedRoute | null =
      rawSuggested && typeof rawSuggested.path === "string" && rawSuggested.path.startsWith("/")
        ? {
            label: typeof rawSuggested.label === "string" ? rawSuggested.label : `Buka ${rawSuggested.path}`,
            path: rawSuggested.path,
          }
        : null;

    const actionsArr: RawAiAction[] = Array.isArray(parsed.actions)
      ? parsed.actions.map(normalizeRawAction).filter((x): x is RawAiAction => x !== null)
      : [];

    // Backwards-compatible fallback if LLM emitted legacy single-intent schema
    let modeRaw = String(parsed.mode || "").trim().toLowerCase();
    if (!modeRaw && typeof parsed.intent === "string") {
      const legacyIntent = parsed.intent.trim();
      if (legacyIntent === "report") modeRaw = "report";
      else if (legacyIntent === "help") modeRaw = "help";
      else if (legacyIntent === "chat" || legacyIntent === "unknown") modeRaw = "chat";
      else if (VALID_ACTION_TYPES.has(legacyIntent as AiActionType)) {
        modeRaw = "action_plan";
        const converted = normalizeRawAction({ ...parsed, type: legacyIntent });
        if (converted) actionsArr.push(converted);
      }
    }

    const reply = strOrNull(parsed.reply);
    const confidence = typeof parsed.confidence === "number" ? parsed.confidence : 0.92;

    if (modeRaw === "action_plan" && actionsArr.length > 0) {
      return {
        decision: {
          mode: "action_plan",
          confidence,
          engine: "llm",
          modelUsed: usedModel,
          reply,
          actions: actionsArr,
          suggestedRoute,
          rawText: message,
        },
        modelUsed: usedModel,
      };
    }

    if (modeRaw === "clarify") {
      const rawClarify = (parsed.clarify && typeof parsed.clarify === "object"
        ? parsed.clarify
        : {}) as Record<string, unknown>;
      const partialActions = Array.isArray(rawClarify.partialActions)
        ? rawClarify.partialActions.map(normalizeRawAction).filter((x): x is RawAiAction => x !== null)
        : actionsArr;
      const quickReplies = Array.isArray(rawClarify.quickReplies)
        ? rawClarify.quickReplies
            .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === "object"))
            .map((q) => ({
              label: String(q.label || q.value || "").trim(),
              value: String(q.value || q.label || "").trim(),
            }))
            .filter((q) => q.label && q.value)
            .slice(0, 6)
        : [];
      const question = strOrNull(rawClarify.question) || reply || "Bisa perjelas detail perintahnya supaya saya catat dengan tepat?";
      return {
        decision: {
          mode: "clarify",
          confidence,
          engine: "llm",
          modelUsed: usedModel,
          reply: reply || question,
          clarify: {
            question,
            missingDetails: Array.isArray(rawClarify.missingDetails) ? rawClarify.missingDetails.map(String) : [],
            partialActions,
            quickReplies,
          },
          suggestedRoute,
          rawText: message,
        },
        modelUsed: usedModel,
      };
    }

    if (modeRaw === "report") {
      const rptObj = (parsed.report && typeof parsed.report === "object" ? parsed.report : parsed) as Record<string, unknown>;
      const rawRt = String(rptObj.reportType || "summary") as AiReportKind;
      const rawPer = String(rptObj.period || "today") as AiPeriodKey;
      return {
        decision: {
          mode: "report",
          confidence,
          engine: "llm",
          modelUsed: usedModel,
          reply,
          report: {
            reportType: VALID_REPORT_TYPES.has(rawRt) ? rawRt : "summary",
            period: VALID_PERIODS.has(rawPer) ? rawPer : "today",
            accountHint: strOrNull(rptObj.accountHint),
            branchHint: strOrNull(rptObj.branchHint),
          },
          suggestedRoute,
          rawText: message,
        },
        modelUsed: usedModel,
      };
    }

    if (modeRaw === "help") {
      return {
        decision: {
          mode: "help",
          confidence,
          engine: "llm",
          modelUsed: usedModel,
          reply,
          suggestedRoute,
          rawText: message,
        },
        modelUsed: usedModel,
      };
    }

    // Default: rich conversational answer using live DB facts
    return {
      decision: {
        mode: "chat",
        confidence,
        engine: "llm",
        modelUsed: usedModel,
        reply: reply || "Siap! Ada hal lain di POS-Annisa yang ingin saya bantu proses?",
        suggestedRoute,
        rawText: message,
      },
      modelUsed: usedModel,
    };
  } catch (err: unknown) {
    const msg =
      err instanceof Error
        ? err.name === "AbortError"
          ? "Waktu tunggu koneksi AI habis (timeout)"
          : err.message
        : "Gagal menghubungi server AI";
    return { decision: null, error: msg };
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

  const res = await planWithExternalLlm(
    "Halo, tes koneksi API key untuk POS-Annisa. Jawab singkat bahwa koneksi aktif dan siap mengendalikan seluruh website.",
    [],
    [],
    { provider, model, baseUrl, apiKey, hasApiKey: true, autoConfirm: false }
  );

  if (res.decision) {
    return {
      success: true,
      provider,
      model: res.modelUsed || model,
      latencyMs: Date.now() - start,
      reply: res.decision.reply || "Koneksi AI aktif dan siap mengendalikan seluruh website!",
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
