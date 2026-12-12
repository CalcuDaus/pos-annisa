import { Elysia, t } from "elysia";
import { getDb, isDbConfigured, toNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import { isCashAccountName } from "../../config/accounting";
import { getSession } from "../auth/sessions";
import { getBranches } from "../branches";
import {
  ensureCashAccountForBranch,
  executeAccountTransfer,
  executeCashInTransaction,
  mapAccountRow,
} from "../accounts";
import { executeExchangeTransaction, voidExchangeTransaction } from "../exchanges";
import { executeExpenseTransaction, voidExpenseTransaction } from "../expenses";
import { parseIndonesianPosIntent } from "./parser";
import { getAiRuntimeConfig, parseWithExternalLlm, saveAiRuntimeConfig, testExternalLlmConnection } from "./llm";
import { buildDraftFromParsedIntent, buildVerifiedTransactionDraft } from "./drafts";
import { generateFinancialReport } from "./reports";
import type {
  AiChatMessageRecord,
  AiMessagePayload,
  AiTransactionKind,
  ClarificationPayload,
  ParsedIntentResult,
  TransactionDraft,
} from "./types";
import type { AccountRecord, BranchRecord, SafeUser } from "../../types/models";

const DEFAULT_QUICK_PROMPTS = [
  { label: "Beli DANA 100rb untung 5rb", prompt: "orang beli dana 100rb untung 5rb, dana julia" },
  { label: "Tarik tunai 200rb admin 5rb", prompt: "tarik tunai 200rb admin 5rb dana julia" },
  { label: "Pengeluaran 25rb", prompt: "pengeluaran beli makan kasir 25rb" },
  { label: "Laporan Hari Ini", prompt: "laporan keuangan hari ini" },
  { label: "Cek Saldo & Selisih", prompt: "cek selisih dan saldo semua rekening" },
];

async function resolveRequestUser(headers: Record<string, string | undefined>): Promise<SafeUser | null> {
  const authHeader = headers["authorization"] || headers["Authorization"];
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const session = await getSession(token);
  if (!session) return null;

  const db = await getDb();
  const res = await db.execute({
    sql: "SELECT id, name, email, username, role, branch_id, avatar_url, created_at, updated_at FROM users WHERE id = ? LIMIT 1",
    args: [session.userId],
  });
  const row = res.rows[0];
  if (!row) return null;

  return {
    id: toStr(row.id),
    name: toStr(row.name),
    email: toStr(row.email),
    username: toStr(row.username),
    role: toStr(row.role) as SafeUser["role"],
    branch_id: toStr(row.branch_id, "cabang-1"),
    branch_name: toStr(row.branch_id, "cabang-1"),
    avatar_url: toNullableStr(row.avatar_url),
    created_at: toStr(row.created_at),
    updated_at: toStr(row.updated_at),
  };
}

async function loadAccountsAndBranches(): Promise<{ accounts: AccountRecord[]; branches: BranchRecord[] }> {
  const db = await getDb();
  const [accRes, branches] = await Promise.all([
    db.execute("SELECT * FROM accounts ORDER BY id ASC"),
    getBranches(),
  ]);
  const accounts = accRes.rows.map((r) => mapAccountRow(r as Record<string, unknown>, branches));
  return { accounts, branches };
}

async function persistChatMessage(params: {
  sessionId: string;
  userId: string | null;
  branchId: string;
  role: "user" | "assistant";
  content: string;
  payload: AiMessagePayload | null;
}): Promise<AiChatMessageRecord> {
  const db = await getDb();
  const now = new Date().toISOString();
  const res = await db.execute({
    sql: `INSERT INTO ai_chat_messages (session_id, user_id, branch_id, role, content, payload_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [
      params.sessionId,
      params.userId,
      params.branchId,
      params.role,
      params.content,
      params.payload ? JSON.stringify(params.payload) : null,
      now,
    ],
  });
  return {
    id: Number(res.lastInsertRowid),
    session_id: params.sessionId,
    user_id: params.userId,
    branch_id: params.branchId,
    role: params.role,
    content: params.content,
    payload: params.payload,
    created_at: now,
  };
}

async function updatePersistedMessagePayload(messageId: number, payload: AiMessagePayload): Promise<void> {
  const db = await getDb();
  await db.execute({
    sql: "UPDATE ai_chat_messages SET payload_json = ? WHERE id = ?",
    args: [JSON.stringify(payload), messageId],
  });
}

async function executeDraftAtomically(
  draft: TransactionDraft,
  user: SafeUser | null
): Promise<{
  success: boolean;
  draft?: TransactionDraft;
  message?: string;
  error?: { code: string; message: string };
}> {
  const { accounts, branches } = await loadAccountsAndBranches();

  // Re-validate draft against fresh live balances (anti race-condition / anti-selisih!)
  const freshDraft = await buildVerifiedTransactionDraft(
    {
      draftId: draft.draftId,
      kind: draft.kind,
      principalAmount: draft.principalAmount,
      adminFee: draft.adminFee,
      feeExplicit: true,
      feeSettlement: draft.feeSettlement,
      digitalAccountId: draft.digitalAccountId,
      cashAccountId: draft.cashAccountId,
      fromAccountId: draft.fromAccountId,
      toAccountId: draft.toAccountId,
      accountId: draft.accountId,
      category: draft.category,
      customerName: draft.customerName,
      note: draft.note,
      branchId: draft.branchId,
    },
    accounts,
    branches
  );

  if (!freshDraft.canCommit) {
    return {
      success: false,
      draft: freshDraft,
      error: {
        code: "VALIDATION_ERROR",
        message: freshDraft.errors[0] || "Draft transaksi belum valid atau saldo tidak cukup.",
      },
    };
  }

  // 1. Exchange transactions (Cash <-> Digital)
  if (freshDraft.kind === "exchange_cash_to_digital" || freshDraft.kind === "exchange_digital_to_cash") {
    let resolvedCashId = freshDraft.cashAccountId;
    if (!resolvedCashId || freshDraft.autoCreateCashAccount) {
      const ensured = await ensureCashAccountForBranch(freshDraft.branchId);
      resolvedCashId = ensured.account.id;
    }

    if (!freshDraft.digitalAccountId || !resolvedCashId) {
      return {
        success: false,
        error: { code: "ACCOUNT_MISSING", message: "Rekening digital atau kas tunai belum lengkap." },
      };
    }

    const res = await executeExchangeTransaction({
      type: freshDraft.kind === "exchange_cash_to_digital" ? "cash_to_digital" : "digital_to_cash",
      cashAccountId: resolvedCashId,
      digitalAccountId: freshDraft.digitalAccountId,
      principalAmount: freshDraft.principalAmount,
      adminFee: freshDraft.adminFee,
      feeSettlement: freshDraft.feeSettlement,
      customerName: freshDraft.customerName,
      note: freshDraft.note || "[AI Kasir]",
      userId: user?.id ?? null,
      clientTxId: freshDraft.draftId,
    });

    if (!res.success || !res.data) {
      return { success: false, error: res.error || { code: "EXEC_FAILED", message: "Gagal menyimpan transaksi" } };
    }

    const committedDraft: TransactionDraft = {
      ...freshDraft,
      cashAccountId: res.data.cashAccount.id,
      digitalAccountId: res.data.digitalAccount.id,
      autoCreateCashAccount: false,
      impacts: [
        {
          accountId: res.data.digitalAccount.id,
          accountName: res.data.digitalAccount.name,
          role: "digital",
          before: res.data.digitalAccount.before,
          delta: res.data.digitalAccount.delta,
          after: res.data.digitalAccount.after,
        },
        {
          accountId: res.data.cashAccount.id,
          accountName: res.data.cashAccount.name,
          role: "cash",
          before: res.data.cashAccount.before,
          delta: res.data.cashAccount.delta,
          after: res.data.cashAccount.after,
        },
      ],
      status: "committed",
      committedResult: {
        referenceNo: res.data.referenceNo,
        recordId: res.data.id,
        recordType: "exchange",
        message: `Tercatat ${res.data.referenceNo} • Selisih Rp 0`,
        committedAt: new Date().toISOString(),
      },
    };

    return {
      success: true,
      draft: committedDraft,
      message: `Transaksi ${res.data.referenceNo} berhasil disimpan dengan selisih Rp 0!`,
    };
  }

  // 2. Internal transfer
  if (freshDraft.kind === "transfer") {
    if (!freshDraft.fromAccountId || !freshDraft.toAccountId) {
      return { success: false, error: { code: "ACCOUNT_MISSING", message: "Rekening asal atau tujuan belum dipilih." } };
    }

    const res = await executeAccountTransfer({
      fromAccountId: freshDraft.fromAccountId,
      toAccountId: freshDraft.toAccountId,
      amount: freshDraft.principalAmount,
      transferFee: freshDraft.adminFee,
      note: freshDraft.note || "[AI Kasir]",
      clientTxId: freshDraft.draftId,
    });

    if (!res.success || !res.data) {
      return { success: false, error: res.error || { code: "EXEC_FAILED", message: "Gagal mengeksekusi transfer" } };
    }

    const committedDraft: TransactionDraft = {
      ...freshDraft,
      impacts: [
        {
          accountId: res.data.fromAccount.id,
          accountName: res.data.fromAccount.name,
          role: "source",
          before: res.data.fromAccount.before,
          delta: -(res.data.amount + res.data.transferFee),
          after: res.data.fromAccount.after,
        },
        {
          accountId: res.data.toAccount.id,
          accountName: res.data.toAccount.name,
          role: "target",
          before: res.data.toAccount.before,
          delta: res.data.amount,
          after: res.data.toAccount.after,
        },
      ],
      status: "committed",
      committedResult: {
        referenceNo: res.data.referenceNo,
        recordId: res.data.id,
        recordType: "transfer",
        message: `Transfer ${res.data.referenceNo} berhasil dicatat`,
        committedAt: new Date().toISOString(),
      },
    };

    return { success: true, draft: committedDraft, message: `Transfer ${res.data.referenceNo} berhasil disimpan!` };
  }

  // 3. Expense
  if (freshDraft.kind === "expense") {
    const res = await executeExpenseTransaction({
      amount: freshDraft.principalAmount,
      category: freshDraft.category || "Operasional Toko",
      description: freshDraft.note || "[AI Kasir]",
      accountId: freshDraft.accountId,
      branchId: freshDraft.branchId,
      clientTxId: freshDraft.draftId,
    });

    if (!res.success || !res.data) {
      return { success: false, error: res.error || { code: "EXEC_FAILED", message: "Gagal menyimpan pengeluaran" } };
    }

    const committedDraft: TransactionDraft = {
      ...freshDraft,
      status: "committed",
      committedResult: {
        referenceNo: `EXP-${res.data.id}`,
        recordId: res.data.id,
        recordType: "expense",
        message: `Pengeluaran #${res.data.id} dicatat & saldo rekening terpotong otomatis`,
        committedAt: new Date().toISOString(),
      },
    };

    return { success: true, draft: committedDraft, message: `Pengeluaran berhasil disimpan!` };
  }

  // 4. Cash-in (Income / Capital)
  if (!freshDraft.accountId) {
    return { success: false, error: { code: "ACCOUNT_MISSING", message: "Rekening tujuan belum dipilih." } };
  }
  const res = await executeCashInTransaction({
    accountId: freshDraft.accountId,
    amount: freshDraft.principalAmount,
    mode: freshDraft.kind === "cash_in_capital" ? "capital" : "income",
    description: freshDraft.note || "[AI Kasir]",
    clientTxId: freshDraft.draftId,
  });

  if (!res.success || !res.data) {
    return { success: false, error: res.error || { code: "EXEC_FAILED", message: "Gagal menyimpan pemasukan" } };
  }

  const committedDraft: TransactionDraft = {
    ...freshDraft,
    impacts: [
      {
        accountId: res.data.account.id,
        accountName: res.data.account.name,
        role: "target",
        before: res.data.account.before,
        delta: res.data.amount,
        after: res.data.account.after,
      },
    ],
    status: "committed",
    committedResult: {
      referenceNo: res.data.mode === "capital" ? `CAP-${res.data.mutationId}` : `INC-${res.data.incomeId || res.data.mutationId}`,
      recordId: res.data.mutationId,
      recordType: "cash_in",
      message: res.data.mode === "capital" ? "Tambahan modal tercatat rapi" : "Pemasukan berhasil dicatat",
      committedAt: new Date().toISOString(),
    },
  };

  return { success: true, draft: committedDraft, message: `Transaksi berhasil disimpan!` };
}

export const aiModule = new Elysia({ prefix: "/ai" })
  .get("/status", async ({ query }) => {
    try {
      if (!isDbConfigured()) {
        return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
      }
      const [config, { accounts, branches }] = await Promise.all([
        getAiRuntimeConfig(),
        loadAccountsAndBranches(),
      ]);

      const branchId = query.branchId || "all";
      const activeAccounts = accounts.filter((a) => a.is_active);
      const hasCashAccount = activeAccounts.some(
        (a) => isCashAccountName(a.account_name) && (branchId === "all" || a.branch_id === branchId || a.branch_id === "all")
      );

      // Build dynamic quick prompts referencing the store's real first digital account name!
      const primaryDigital = activeAccounts.find((a) => !isCashAccountName(a.account_name));
      const digName = primaryDigital ? primaryDigital.account_name : "DANA";

      const quickPrompts = [
        { label: `Beli ${digName} 100rb untung 5rb`, prompt: `orang beli dana 100rb untung 5rb, ${digName.toLowerCase()}` },
        { label: `Tarik tunai 200rb admin 5rb`, prompt: `tarik tunai 200rb admin 5rb ${digName.toLowerCase()}` },
        { label: `Pengeluaran 25rb`, prompt: `pengeluaran beli makan kasir 25rb` },
        { label: `Laporan Hari Ini`, prompt: `laporan keuangan hari ini` },
        { label: `Cek Saldo & Selisih`, prompt: `cek selisih dan saldo semua rekening` },
      ];

      return {
        success: true,
        data: {
          provider: config.provider,
          model: config.model,
          llmActive: config.provider !== "builtin" && config.hasApiKey,
          autoConfirm: config.autoConfirm,
          hasCashAccount,
          accounts: activeAccounts,
          allAccounts: accounts,
          branches,
          quickPrompts,
        },
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .get("/history", async ({ query }) => {
    try {
      if (!isDbConfigured()) return { success: true, data: [] };
      const sessionId = (query.sessionId || "default").trim();
      const limit = Math.min(100, Math.max(10, Number(query.limit) || 50));
      const db = await getDb();
      const res = await db.execute({
        sql: `SELECT * FROM (
                SELECT * FROM ai_chat_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?
              ) sub ORDER BY id ASC`,
        args: [sessionId, limit],
      });

      const messages: AiChatMessageRecord[] = res.rows.map((r) => {
        let payload: AiMessagePayload | null = null;
        const raw = toNullableStr(r.payload_json);
        if (raw) {
          try {
            payload = JSON.parse(raw) as AiMessagePayload;
          } catch {
            payload = null;
          }
        }
        return {
          id: toNum(r.id),
          session_id: toStr(r.session_id),
          user_id: toNullableStr(r.user_id),
          branch_id: toStr(r.branch_id, "all"),
          role: toStr(r.role) === "user" ? "user" : "assistant",
          content: toStr(r.content),
          payload,
          created_at: toStr(r.created_at),
        };
      });

      return { success: true, data: messages };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .delete("/history", async ({ query }) => {
    try {
      if (!isDbConfigured()) return { success: true };
      const sessionId = (query.sessionId || "default").trim();
      const db = await getDb();
      await db.execute({
        sql: "DELETE FROM ai_chat_messages WHERE session_id = ?",
        args: [sessionId],
      });
      return { success: true, message: "Riwayat chat AI berhasil dibersihkan" };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .post(
    "/chat",
    async ({ body, headers }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
        }

        const user = await resolveRequestUser(headers);
        const sessionId = (body.sessionId || (user ? `user-${user.id}` : "guest-session")).trim();
        const messageText = (body.message || "").trim();
        if (!messageText) {
          return { success: false, error: { code: "VALIDATION_ERROR", message: "Pesan tidak boleh kosong" } };
        }

        // Enforce branch scope for non-owner roles
        const requestedBranch = body.branchId || "all";
        const effectiveBranchId = user && user.role !== "owner" ? user.branch_id : requestedBranch;

        const [config, { accounts, branches }] = await Promise.all([
          getAiRuntimeConfig(),
          loadAccountsAndBranches(),
        ]);

        const pendingSlot = (body.pendingSlot as ParsedIntentResult | undefined) || null;

        // Persist user message (unless it's an internal quick-action directive, show friendly label)
        const displayUserMsg =
          messageText === "__use_fee_as_principal__"
            ? "Maksud saya nominal beli Rp " + Number(pendingSlot?.adminFee || 10000).toLocaleString("id-ID") + " (+ admin otomatis)"
            : messageText;

        const userMsgRow = await persistChatMessage({
          sessionId,
          userId: user?.id ?? null,
          branchId: effectiveBranchId,
          role: "user",
          content: displayUserMsg,
          payload: null,
        });

        // Deterministic built-in parse (fast, always available as fallback)
        const builtinParsed = parseIndonesianPosIntent(messageText, accounts, branches, pendingSlot);
        let parsed = builtinParsed;
        let llmError: string | undefined;

        // When external LLM (Gemini / Groq / OpenAI) IS configured, let it act as the full AI Brain!
        if (config.provider !== "builtin" && config.hasApiKey && messageText !== "__use_fee_as_principal__") {
          const db = await getDb();
          const [recentHistRes, todayRpt] = await Promise.all([
            db.execute({
              sql: `SELECT role, content FROM ai_chat_messages
                    WHERE session_id = ? AND id < ?
                    ORDER BY id DESC LIMIT 6`,
              args: [sessionId, userMsgRow.id],
            }),
            generateFinancialReport({ reportType: "summary", period: "today", branchId: effectiveBranchId }).catch(
              () => null
            ),
          ]);

          const recentHistory = recentHistRes.rows
            .slice()
            .reverse()
            .map((r) => ({
              role: (toStr(r.role) === "user" ? "user" : "assistant") as "user" | "assistant",
              content: toStr(r.content),
            }));

          const activeBranchObj = branches.find((b) => b.id === effectiveBranchId);
          const scopedActiveAccounts = accounts.filter(
            (a) =>
              a.is_active &&
              (effectiveBranchId === "all" || a.branch_id === effectiveBranchId || a.branch_id === "all")
          );
          const liveTotalBalance = scopedActiveAccounts.reduce((s, a) => s + a.balance, 0);

          const llmRes = await parseWithExternalLlm(
            messageText,
            accounts,
            branches,
            config,
            pendingSlot,
            {
              userName: user?.name || "Pengguna",
              userRole: user?.role || "kasir",
              activeBranchLabel: activeBranchObj ? activeBranchObj.name : "Semua Cabang (Konsolidasi)",
              totalBalance: liveTotalBalance,
              todayProfit: todayRpt?.kpis.find((k) => k.label === "Laba Bersih")?.value,
              todayExpenses: todayRpt?.kpis.find((k) => k.label === "Total Pengeluaran")?.value,
              auditSummaryText: todayRpt?.auditStatus?.message,
              recentHistory,
            }
          );

          if (llmRes.parsed) {
            parsed = llmRes.parsed;
          } else if (llmRes.error) {
            llmError = llmRes.error;
          }
        }

        // CASE 0: Free-form Conversational Reply from Gemini / External LLM!
        if (parsed.intent === "chat") {
          const assistantContent =
            parsed.reply ||
            "Halo! Koneksi AI aktif. Anda bisa langsung ketik transaksi, tanya laporan keuangan, atau berdiskusi tentang bisnis toko di sini.";
          const payload: AiMessagePayload = {
            kind: "chat",
            engine: parsed.engine,
            modelUsed: parsed.modelUsed,
          };
          const assistantMsgRow = await persistChatMessage({
            sessionId,
            userId: user?.id ?? null,
            branchId: effectiveBranchId,
            role: "assistant",
            content: assistantContent,
            payload,
          });
          return { success: true, data: { userMessage: userMsgRow, assistantMessage: assistantMsgRow } };
        }

        // CASE A: Help / Greeting / Cancelled
        if (parsed.intent === "help") {
          const isCancelled = parsed.note === "CANCELLED";
          const assistantContent = isCancelled
            ? "Oke, pencatatan sebelumnya dibatalkan. Silakan ketik transaksi atau laporan baru kapan saja!"
            : parsed.reply ||
              "Halo! Saya **Asisten AI Kasir POS-Annisa**. Ketik transaksi dengan bahasa sehari-hari atau minta laporan keuangan langsung di sini — semua mutasi dihitung **otomatis double-entry (Selisih Rp 0)**.";

          const payload: AiMessagePayload = {
            kind: "help",
            engine: parsed.engine,
            modelUsed: parsed.modelUsed,
            llmWarning: llmError,
            quickPrompts: DEFAULT_QUICK_PROMPTS,
          };
          const assistantMsgRow = await persistChatMessage({
            sessionId,
            userId: user?.id ?? null,
            branchId: effectiveBranchId,
            role: "assistant",
            content: assistantContent,
            payload,
          });
          return { success: true, data: { userMessage: userMsgRow, assistantMessage: assistantMsgRow } };
        }

        // CASE B: Financial Report
        if (parsed.intent === "report") {
          const reportBranch =
            user && user.role !== "owner"
              ? user.branch_id
              : parsed.branchHint || effectiveBranchId;

          const report = await generateFinancialReport({
            reportType: parsed.reportType || "summary",
            period: parsed.period || "today",
            branchId: reportBranch,
            accountHint: parsed.accountHint,
          });

          const assistantContent = parsed.reply
            ? `${parsed.reply}\n\n${report.auditStatus.isBalanced ? "✅ Status audit: **Selisih Rp 0**." : "⚠️ " + report.auditStatus.message}`
            : `Berikut **${report.title}** untuk **${report.branchLabel}** (${report.periodLabel}). ${report.auditStatus.isBalanced ? "✅ Status audit: **Selisih Rp 0**." : "⚠️ " + report.auditStatus.message}`;
          const payload: AiMessagePayload = {
            kind: "report",
            engine: parsed.engine,
            modelUsed: parsed.modelUsed,
            llmWarning: llmError,
            report,
          };
          const assistantMsgRow = await persistChatMessage({
            sessionId,
            userId: user?.id ?? null,
            branchId: effectiveBranchId,
            role: "assistant",
            content: assistantContent,
            payload,
          });
          return { success: true, data: { userMessage: userMsgRow, assistantMessage: assistantMsgRow } };
        }

        // CASE C: Unknown intent (surface actual LLM error if Gemini/Groq failed!)
        if (parsed.intent === "unknown") {
          const assistantContent = llmError
            ? `⚠️ **Koneksi ${config.provider.toUpperCase()} terkendala:** ${llmError}\n\nPeriksa API Key / Model di menu **Pengaturan → Asisten AI** atau gunakan perintah transaksi cepat di bawah:`
            : "Maaf, saya belum yakin dengan maksud perintah tersebut agar tidak salah catat atau menimbulkan selisih. Coba ketik seperti contoh berikut:";
          const payload: AiMessagePayload = {
            kind: llmError ? "error" : "help",
            engine: parsed.engine,
            llmWarning: llmError,
            quickPrompts: DEFAULT_QUICK_PROMPTS,
          };
          const assistantMsgRow = await persistChatMessage({
            sessionId,
            userId: user?.id ?? null,
            branchId: effectiveBranchId,
            role: "assistant",
            content: assistantContent,
            payload,
          });
          return { success: true, data: { userMessage: userMsgRow, assistantMessage: assistantMsgRow } };
        }

        // CASE D: Transaction intent with missing required field (e.g. "orang beli dana 10 ribu untung, dana julia")
        if (parsed.missingFields && parsed.missingFields.includes("principalAmount")) {
          const accLabel = parsed.digitalAccountHint || parsed.accountHint || "rekening digital";
          const feeVal = parsed.adminFee || 0;
          const isExchange =
            parsed.intent === "exchange_cash_to_digital" || parsed.intent === "exchange_digital_to_cash";

          const quickReplies: Array<{ label: string; value: string }> = [
            { label: "Rp 50.000", value: "50rb" },
            { label: "Rp 100.000", value: "100rb" },
            { label: "Rp 200.000", value: "200rb" },
            { label: "Rp 500.000", value: "500rb" },
            { label: "Rp 1.000.000", value: "1jt" },
          ];

          if (isExchange && feeVal > 0 && parsed.feeExplicit) {
            quickReplies.unshift({
              label: `Nominal beli Rp ${feeVal.toLocaleString("id-ID")} (admin otomatis)`,
              value: "__use_fee_as_principal__",
            });
          }

          const clarify: ClarificationPayload = {
            missingField: "principalAmount",
            partialIntent: parsed,
            quickReplies,
          };

          const assistantContent =
            isExchange && feeVal > 0 && parsed.feeExplicit
              ? `Siap! Saya catat transaksi **${parsed.intent === "exchange_cash_to_digital" ? "Beli Saldo (Bayar Cash)" : "Tarik Tunai"}** pada rekening **${accLabel}** dengan untung **Rp ${feeVal.toLocaleString("id-ID")}**.\n\nSupaya saldo **${accLabel}** dan **Kas Tunai** tidak selisih, berapa **nominal saldo pokok** yang dikirim ke pelanggan? (Atau klik tombol cepat di bawah)`
              : `Nominal transaksinya belum disebutkan. Ketik nominalnya (misal \`50rb\` atau \`100rb\`) atau pilih cepat di bawah:`;

          const payload: AiMessagePayload = {
            kind: "clarify",
            engine: parsed.engine,
            clarify,
          };
          const assistantMsgRow = await persistChatMessage({
            sessionId,
            userId: user?.id ?? null,
            branchId: effectiveBranchId,
            role: "assistant",
            content: assistantContent,
            payload,
          });
          return { success: true, data: { userMessage: userMsgRow, assistantMessage: assistantMsgRow } };
        }

        // CASE E: Complete Transaction Draft -> Verify Zero-Selisih
        let draft = await buildDraftFromParsedIntent(parsed, accounts, branches, effectiveBranchId);
        let assistantContent = draft.canCommit
          ? `Siap dicatat! Cek rincian perubahan saldo di bawah — **validasi anti-selisih lulus (Selisih Rp 0)**. Klik **Konfirmasi & Simpan** (atau ubah angka langsung jika perlu).`
          : `Saya sudah membaca transaksinya, namun ada hal yang perlu diperbaiki sebelum disimpan agar tidak selisih: **${draft.errors[0]}**`;

        // Optional Auto-Confirm mode (only if explicitly enabled, zero errors, and doesn't need new cash drawer creation)
        const shouldAutoCommit =
          Boolean(body.autoConfirm || config.autoConfirm) &&
          draft.canCommit &&
          !draft.autoCreateCashAccount;

        if (shouldAutoCommit) {
          const execRes = await executeDraftAtomically(draft, user);
          if (execRes.success && execRes.draft) {
            draft = execRes.draft;
            assistantContent = `✅ **Otomatis Tercatat!** ${execRes.message} Saldo & laporan sudah terbarui real-time (Selisih Rp 0).`;
          }
        }

        const payload: AiMessagePayload = {
          kind: "draft",
          engine: parsed.engine,
          modelUsed: parsed.modelUsed,
          llmWarning: llmError,
          draft,
        };
        const assistantMsgRow = await persistChatMessage({
          sessionId,
          userId: user?.id ?? null,
          branchId: effectiveBranchId,
          role: "assistant",
          content: assistantContent,
          payload,
        });

        return { success: true, data: { userMessage: userMsgRow, assistantMessage: assistantMsgRow } };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        message: t.String(),
        sessionId: t.Optional(t.String()),
        branchId: t.Optional(t.String()),
        pendingSlot: t.Optional(t.Any()),
        autoConfirm: t.Optional(t.Boolean()),
      }),
    }
  )
  .post(
    "/preview",
    async ({ body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
        }
        const { accounts, branches } = await loadAccountsAndBranches();
        const draft = await buildVerifiedTransactionDraft(
          {
            draftId: body.draftId,
            kind: body.kind as AiTransactionKind,
            principalAmount: Number(body.principalAmount),
            adminFee: body.adminFee !== undefined ? Number(body.adminFee) : undefined,
            feeExplicit: body.feeExplicit ?? true,
            feeSettlement: body.feeSettlement,
            digitalAccountId: body.digitalAccountId ? Number(body.digitalAccountId) : null,
            cashAccountId: body.cashAccountId ? Number(body.cashAccountId) : null,
            fromAccountId: body.fromAccountId ? Number(body.fromAccountId) : null,
            toAccountId: body.toAccountId ? Number(body.toAccountId) : null,
            accountId: body.accountId ? Number(body.accountId) : null,
            category: body.category,
            customerName: body.customerName,
            note: body.note,
            branchId: body.branchId || "all",
          },
          accounts,
          branches
        );
        return { success: true, data: draft };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        draftId: t.Optional(t.String()),
        kind: t.String(),
        principalAmount: t.Numeric(),
        adminFee: t.Optional(t.Numeric()),
        feeExplicit: t.Optional(t.Boolean()),
        feeSettlement: t.Optional(
          t.Union([t.Literal("add_cash"), t.Literal("deduct_cash"), t.Literal("add_digital")])
        ),
        digitalAccountId: t.Optional(t.Nullable(t.Numeric())),
        cashAccountId: t.Optional(t.Nullable(t.Numeric())),
        fromAccountId: t.Optional(t.Nullable(t.Numeric())),
        toAccountId: t.Optional(t.Nullable(t.Numeric())),
        accountId: t.Optional(t.Nullable(t.Numeric())),
        category: t.Optional(t.String()),
        customerName: t.Optional(t.String()),
        note: t.Optional(t.String()),
        branchId: t.Optional(t.String()),
      }),
    }
  )
  .post(
    "/commit",
    async ({ body, headers }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
        }
        const user = await resolveRequestUser(headers);
        const execRes = await executeDraftAtomically(body.draft as TransactionDraft, user);
        if (!execRes.success || !execRes.draft) {
          return {
            success: false,
            data: execRes.draft ? { draft: execRes.draft } : undefined,
            error: execRes.error || { code: "COMMIT_FAILED", message: "Gagal menyimpan transaksi" },
          };
        }

        if (body.messageId) {
          await updatePersistedMessagePayload(Number(body.messageId), {
            kind: "draft",
            draft: execRes.draft,
          });
        }

        return {
          success: true,
          message: execRes.message,
          data: { draft: execRes.draft },
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        draft: t.Any(),
        messageId: t.Optional(t.Numeric()),
      }),
    }
  )
  .post(
    "/void",
    async ({ body, headers }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
        }
        const user = await resolveRequestUser(headers);
        const voidedBy = user ? `${user.name} (${user.role.toUpperCase()})` : "Kasir AI";
        const reason = (body.reason || "Dibatalkan via Asisten AI").trim();
        const recordType = body.recordType;
        const recordId = Number(body.recordId);

        let voidRes: { success: boolean; message?: string; error?: { code: string; message: string } };
        if (recordType === "exchange") {
          voidRes = await voidExchangeTransaction(recordId, reason, voidedBy);
        } else if (recordType === "expense") {
          voidRes = await voidExpenseTransaction(recordId, reason);
        } else {
          return {
            success: false,
            error: {
              code: "UNSUPPORTED_VOID",
              message: "Tipe transaksi ini hanya bisa dibalikkan melalui transfer balik / penyesuaian rekening.",
            },
          };
        }

        if (!voidRes.success) {
          return voidRes;
        }

        if (body.messageId && body.draft) {
          const nextDraft: TransactionDraft = {
            ...(body.draft as TransactionDraft),
            status: "voided",
          };
          await updatePersistedMessagePayload(Number(body.messageId), {
            kind: "draft",
            draft: nextDraft,
          });
        }

        return { success: true, message: voidRes.message };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        recordType: t.Union([t.Literal("exchange"), t.Literal("expense"), t.Literal("transfer"), t.Literal("cash_in")]),
        recordId: t.Numeric(),
        reason: t.Optional(t.String()),
        messageId: t.Optional(t.Numeric()),
        draft: t.Optional(t.Any()),
      }),
    }
  )
  .get("/settings", async ({ headers }) => {
    try {
      const user = await resolveRequestUser(headers);
      if (user && user.role !== "owner") {
        return { success: false, error: { code: "FORBIDDEN", message: "Hanya Owner yang dapat melihat pengaturan AI." } };
      }
      const cfg = await getAiRuntimeConfig();
      const maskedKey = cfg.apiKey
        ? `${cfg.apiKey.slice(0, 4)}••••••••${cfg.apiKey.slice(-4)}`
        : "";
      return {
        success: true,
        data: {
          provider: cfg.provider,
          model: cfg.model,
          baseUrl: cfg.baseUrl,
          hasApiKey: cfg.hasApiKey,
          maskedApiKey: maskedKey,
          autoConfirm: cfg.autoConfirm,
        },
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .put(
    "/settings",
    async ({ body, headers }) => {
      try {
        const user = await resolveRequestUser(headers);
        if (!user || user.role !== "owner") {
          return {
            success: false,
            error: { code: "FORBIDDEN", message: "Hanya akun Owner yang dapat mengubah konfigurasi AI." },
          };
        }

        const updated = await saveAiRuntimeConfig({
          provider: body.provider,
          model: body.model,
          baseUrl: body.baseUrl,
          apiKey: body.apiKey,
          clearApiKey: body.clearApiKey,
          autoConfirm: body.autoConfirm,
        });

        const maskedKey = updated.apiKey
          ? `${updated.apiKey.slice(0, 4)}••••••••${updated.apiKey.slice(-4)}`
          : "";

        return {
          success: true,
          message: "Pengaturan Asisten AI berhasil disimpan!",
          data: {
            provider: updated.provider,
            model: updated.model,
            baseUrl: updated.baseUrl,
            hasApiKey: updated.hasApiKey,
            maskedApiKey: maskedKey,
            autoConfirm: updated.autoConfirm,
          },
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        provider: t.Optional(
          t.Union([
            t.Literal("builtin"),
            t.Literal("gemini"),
            t.Literal("groq"),
            t.Literal("openai_compatible"),
          ])
        ),
        model: t.Optional(t.String()),
        baseUrl: t.Optional(t.String()),
        apiKey: t.Optional(t.String()),
        clearApiKey: t.Optional(t.Boolean()),
        autoConfirm: t.Optional(t.Boolean()),
      }),
    }
  )
  .post(
    "/test",
    async ({ body, headers }) => {
      try {
        const user = await resolveRequestUser(headers);
        if (!user || user.role !== "owner") {
          return {
            success: false,
            error: { code: "FORBIDDEN", message: "Hanya akun Owner yang dapat menguji koneksi API AI." },
          };
        }
        const testRes = await testExternalLlmConnection({
          provider: body?.provider,
          model: body?.model,
          baseUrl: body?.baseUrl,
          apiKey: body?.apiKey,
        });
        return { success: testRes.success, data: testRes, error: testRes.error ? { code: "LLM_ERROR", message: testRes.error } : undefined };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Optional(
        t.Object({
          provider: t.Optional(
            t.Union([
              t.Literal("builtin"),
              t.Literal("gemini"),
              t.Literal("groq"),
              t.Literal("openai_compatible"),
            ])
          ),
          model: t.Optional(t.String()),
          baseUrl: t.Optional(t.String()),
          apiKey: t.Optional(t.String()),
        })
      ),
    }
  );
