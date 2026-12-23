import { Elysia, t } from "elysia";
import { getDb, isDbConfigured, toNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import { isCashAccountName } from "../../config/accounting";
import { getBranches } from "../branches";
import {
  ensureCashAccountForBranch,
  executeAccountTransfer,
  executeCashInTransaction,
  mapAccountRow,
  voidAccountTransfer,
} from "../accounts";
import { executeExchangeTransaction, voidExchangeTransaction, voidPpobProfitRecord } from "../exchanges";
import { executeExpenseTransaction, voidExpenseTransaction } from "../expenses";
import { parseBuiltinMultiActions, parseIndonesianPosIntent } from "./parser";
import { getAiRuntimeConfig, planWithExternalLlm, saveAiRuntimeConfig, testExternalLlmConnection } from "./llm";
import { buildDraftFromParsedIntent, buildVerifiedTransactionDraft } from "./drafts";
import {
  buildVerifiedActionPlan,
  executeActionPlan,
  inferSnapshotScope,
  loadFullWebsiteSnapshot,
  sanitizeAiCancelText,
} from "./actions";
import { generateFinancialReport } from "./reports";
import {
  exportTrainingDatasetJsonl,
  extractRawActionsFromLegacyDraft,
  extractRawActionsFromPlan,
  findPrecedingUserMessage,
  getFewShotTrainingExamples,
  getTrainingStats,
  markTrainingExampleVoided,
  matchLearnedLocalPlan,
  recordVerifiedTrainingExample,
  syncTrainingFromChatHistory,
} from "./training";
import type {
  ActionPlanDraft,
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
  { label: "Multi-Transaksi (2 Item)", prompt: "catat 2 transaksi: beli dana 50rb untung 3rb dana julia, dan pengeluaran makan kasir 20rb" },
  { label: "Penyesuaian Saldo", prompt: "cek saldo semua rekening dan bantu sesuaikan jika ada selisih" },
  { label: "Laporan Hari Ini", prompt: "laporan keuangan hari ini" },
  { label: "Cek Produk & Hutang", prompt: "tampilkan ringkasan stok produk dan daftar hutang aktif saat ini" },
];

async function resolveRequestUser(headers: Record<string, string | undefined>): Promise<SafeUser | null> {
  const authHeader = headers["authorization"] || headers["Authorization"];
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const db = await getDb();
  const now = Date.now();
  const res = await db.execute({
    sql: `SELECT s.expires_at, s.last_active_at,
                 u.id, u.name, u.email, u.username, u.role, u.branch_id, u.avatar_url, u.created_at, u.updated_at
          FROM sessions s
          INNER JOIN users u ON u.id = s.user_id
          WHERE s.token = ?
          LIMIT 1`,
    args: [token],
  });
  const row = res.rows[0];
  if (!row) return null;

  if (now > toNum(row.expires_at)) {
    void db.execute({ sql: "DELETE FROM sessions WHERE token = ?", args: [token] }).catch(() => {});
    return null;
  }

  // Non-blocking activity timestamp touch (at most every 5 mins)
  if (now - toNum(row.last_active_at) > 5 * 60 * 1000) {
    void db.execute({ sql: "UPDATE sessions SET last_active_at = ? WHERE token = ?", args: [now, token] }).catch(() => {});
  }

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
  let merged = payload;
  try {
    const existing = await db.execute({
      sql: "SELECT payload_json FROM ai_chat_messages WHERE id = ? LIMIT 1",
      args: [messageId],
    });
    const raw = toNullableStr(existing.rows[0]?.payload_json);
    if (raw) {
      const prev = JSON.parse(raw) as AiMessagePayload;
      merged = {
        ...prev,
        ...payload,
        engine: payload.engine ?? prev.engine,
        modelUsed: payload.modelUsed ?? prev.modelUsed,
      };
    }
  } catch {
    // ignore merge error
  }
  await db.execute({
    sql: "UPDATE ai_chat_messages SET payload_json = ? WHERE id = ?",
    args: [JSON.stringify(merged), messageId],
  });
}

/** Cancels a committed exchange, expense, or PPOB record from AI chat and sanitizes the response label. */
async function executeAiRecordCancellation(params: {
  recordType: string;
  recordId: number;
  reason: string;
  voidedBy: string;
  unsupportedMessage: string;
}): Promise<{ success: boolean; message?: string; error?: { code: string; message: string } }> {
  let res: { success: boolean; message?: string; error?: { code: string; message: string } };
  if (params.recordType === "exchange") {
    res = await voidExchangeTransaction(params.recordId, params.reason, params.voidedBy);
  } else if (params.recordType === "transfer") {
    res = await voidAccountTransfer(params.recordId, params.reason, params.voidedBy);
  } else if (params.recordType === "expense") {
    res = await voidExpenseTransaction(params.recordId, params.reason);
  } else if (params.recordType === "ppob") {
    res = await voidPpobProfitRecord(params.recordId, params.reason);
  } else {
    return {
      success: false,
      error: {
        code: "UNSUPPORTED_VOID",
        message: params.unsupportedMessage,
      },
    };
  }

  return {
    ...res,
    message: res.message ? sanitizeAiCancelText(res.message) : res.message,
    error: res.error ? { ...res.error, message: sanitizeAiCancelText(res.error.message) } : res.error,
  };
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
        { label: `Catat 2 Transaksi Sekaligus`, prompt: `catat 2 transaksi: beli saldo 50rb untung 3rb ${digName.toLowerCase()}, dan pengeluaran makan kasir 20rb` },
        { label: `Opname Saldo ${digName}`, prompt: `cek saldo ${digName} saat ini dan bantu penyesuaian saldo` },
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

        const messageText = (body.message || "").trim();
        if (!messageText) {
          return { success: false, error: { code: "VALIDATION_ERROR", message: "Pesan tidak boleh kosong" } };
        }

        const pendingSlot = body.pendingSlot || null;
        const legacyPendingIntent =
          pendingSlot && typeof pendingSlot === "object" && "intent" in (pendingSlot as Record<string, unknown>)
            ? (pendingSlot as ParsedIntentResult)
            : null;

        const preSessionId = (body.sessionId || "").trim();
        const snapshotScope = inferSnapshotScope(messageText, pendingSlot);
        const db = await getDb();

        // Single parallel batch: auth + cached AI config + smart-scoped DB snapshot + recent 6 chat turns!
        const [user, config, fullSnapshot, preHistRes] = await Promise.all([
          resolveRequestUser(headers),
          getAiRuntimeConfig(),
          loadFullWebsiteSnapshot(snapshotScope),
          preSessionId
            ? db.execute({
                sql: `SELECT role, content FROM ai_chat_messages
                      WHERE session_id = ?
                      ORDER BY id DESC LIMIT 6`,
                args: [preSessionId],
              })
            : Promise.resolve(null),
        ]);

        const sessionId = (preSessionId || (user ? `user-${user.id}` : "guest-session")).trim();
        const { accounts, branches } = fullSnapshot;

        // Enforce branch scope for non-owner roles
        const requestedBranch = body.branchId || "all";
        const effectiveBranchId = user && user.role !== "owner" ? user.branch_id : requestedBranch;

        // Persist user message (unless it's an internal quick-action directive, show friendly label)
        const displayUserMsg =
          messageText === "__use_fee_as_principal__"
            ? "Maksud saya nominal beli Rp " + Number(legacyPendingIntent?.adminFee || 10000).toLocaleString("id-ID") + " (+ admin otomatis)"
            : messageText;

        // Fire user message persist concurrently (do NOT block the LLM call waiting for this INSERT!)
        const userMsgPromise = persistChatMessage({
          sessionId,
          userId: user?.id ?? null,
          branchId: effectiveBranchId,
          role: "user",
          content: displayUserMsg,
          payload: null,
        });

        let llmError: string | undefined;

        // =====================================================================
        // PATH 1: EXTERNAL AGENTIC LLM (Gemini Flash / Groq / OpenAI)
        // Full-website control: multi-item batch plans, balance opname, products,
        // stocks, categories, customers, debts, deposits, branches, reports, & smart clarification!
        // =====================================================================
        if (config.provider !== "builtin" && config.hasApiKey && messageText !== "__use_fee_as_principal__") {
          const [recentHistRes, fewShotExamples] = await Promise.all([
            preHistRes
              ? Promise.resolve(preHistRes)
              : db.execute({
                  sql: `SELECT role, content FROM ai_chat_messages
                        WHERE session_id = ?
                        ORDER BY id DESC LIMIT 6`,
                  args: [sessionId],
                }),
            getFewShotTrainingExamples(messageText, accounts, 3).catch(() => []),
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

          let auditSummaryText: string | undefined;
          if (snapshotScope.audit) {
            const mismatched = scopedActiveAccounts.filter((a) => Math.abs(a.discrepancy) > 0.01);
            auditSummaryText =
              mismatched.length === 0
                ? "Selisih Rp 0 (Seimbang)"
                : `${mismatched.length} rekening berselisih historis`;
          }

          const llmRes = await planWithExternalLlm(
            messageText,
            accounts,
            branches,
            config,
            pendingSlot,
            {
              userName: user?.name || "Pengguna",
              userRole: user?.role || "kasir",
              activeBranchId: effectiveBranchId,
              activeBranchLabel: activeBranchObj ? activeBranchObj.name : "Semua Cabang (Konsolidasi)",
              totalBalance: liveTotalBalance,
              auditSummaryText,
              snapshot: fullSnapshot,
              recentHistory,
              fewShotExamples,
            }
          );

          if (llmRes.decision) {
            const dec = llmRes.decision;
            const userMsgRow = await userMsgPromise;

            // 1A. ACTION PLAN (1 to 25 actions across the ENTIRE website!)
            if (dec.mode === "action_plan" && dec.actions && dec.actions.length > 0) {
              let plan = await buildVerifiedActionPlan(
                dec.actions,
                fullSnapshot,
                user,
                effectiveBranchId,
                undefined,
                dec.suggestedRoute
              );

              let assistantContent =
                dec.reply ||
                (plan.items.length === 1
                  ? plan.hasErrors
                    ? `Saya sudah menyiapkan aksi ini, namun ada yang perlu diperhatikan: **${plan.items[0].errors[0]}**`
                    : `Siap dijalankan! Periksa detail perubahan di bawah lalu klik **Konfirmasi & Jalankan**.`
                  : `Siap! Saya sudah menyusun **${plan.items.length} aksi sekaligus** dengan simulasi saldo berurutan (Selisih Rp 0). Cek daftar di bawah — Anda bisa centang/hapus item tertentu lalu klik **Konfirmasi & Jalankan**.`);

              const shouldAutoCommit =
                Boolean(body.autoConfirm || config.autoConfirm) &&
                !plan.requiresConfirmation &&
                !plan.hasErrors &&
                plan.executableCount === plan.totalEnabled &&
                plan.totalEnabled > 0;

              if (shouldAutoCommit) {
                const execRes = await executeActionPlan(plan, user);
                plan = execRes.plan;
                if (execRes.success && execRes.failedCount === 0) {
                  assistantContent = `✅ **Otomatis Tereksekusi!** ${execRes.message} Saldo & data website sudah terbarui real-time (Selisih Rp 0).`;
                }
              }

              const payload: AiMessagePayload = {
                kind: "plan",
                engine: "llm",
                modelUsed: dec.modelUsed,
                plan,
                suggestedRoute: plan.suggestedRoute,
              };
              const assistantMsgRow = await persistChatMessage({
                sessionId,
                userId: user?.id ?? null,
                branchId: effectiveBranchId,
                role: "assistant",
                content: assistantContent,
                payload,
              });

              // Self-learning: record verified Gemini auto-committed action into Local AI memory!
              if (plan.status === "committed") {
                const committedActions = extractRawActionsFromPlan(plan);
                if (committedActions.length > 0) {
                  void recordVerifiedTrainingExample({
                    rawText: messageText,
                    actions: committedActions,
                    accounts,
                    source: "gemini_auto",
                    modelUsed: dec.modelUsed || config.model,
                    sourceMessageId: assistantMsgRow.id,
                  });
                }
              }

              return { success: true, data: { userMessage: userMsgRow, assistantMessage: assistantMsgRow } };
            }

            // 1B. SMART CLARIFICATION (Gemini asks & confirms when anything is ambiguous!)
            if (dec.mode === "clarify" && dec.clarify) {
              const clarifyPayload: ClarificationPayload = {
                missingField: "details",
                question: dec.clarify.question,
                missingDetails: dec.clarify.missingDetails || [],
                partialActions: dec.clarify.partialActions || [],
                originalMessage: messageText,
                quickReplies:
                  dec.clarify.quickReplies && dec.clarify.quickReplies.length > 0
                    ? dec.clarify.quickReplies
                    : [{ label: "Batalkan", value: "batal" }],
              };

              const assistantContent = dec.reply || dec.clarify.question;
              const payload: AiMessagePayload = {
                kind: "clarify",
                engine: "llm",
                modelUsed: dec.modelUsed,
                clarify: clarifyPayload,
                suggestedRoute: dec.suggestedRoute,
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

            // 1C. STRUCTURED FINANCIAL REPORT
            if (dec.mode === "report" && dec.report) {
              const reportBranch =
                user && user.role !== "owner"
                  ? user.branch_id
                  : dec.report.branchHint || effectiveBranchId;

              const report = await generateFinancialReport({
                reportType: dec.report.reportType || "summary",
                period: dec.report.period || "today",
                branchId: reportBranch,
                accountHint: dec.report.accountHint,
              });

              const assistantContent = dec.reply
                ? `${dec.reply}\n\n${report.auditStatus.isBalanced ? "✅ Status audit: **Selisih Rp 0**." : "⚠️ " + report.auditStatus.message}`
                : `Berikut **${report.title}** untuk **${report.branchLabel}** (${report.periodLabel}). ${report.auditStatus.isBalanced ? "✅ Status audit: **Selisih Rp 0**." : "⚠️ " + report.auditStatus.message}`;

              const payload: AiMessagePayload = {
                kind: "report",
                engine: "llm",
                modelUsed: dec.modelUsed,
                report,
                suggestedRoute: dec.suggestedRoute,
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

            // 1D. HELP OR FREE-FORM CONVERSATIONAL CHAT (with full live website awareness)
            const isHelp = dec.mode === "help";
            const assistantContent =
              dec.reply ||
              "Halo! Saya **Copilot AI POS-Annisa** yang dapat mengendalikan seluruh isi website (transaksi tunggal/batch, penyesuaian saldo, produk, stok, hutang, titipan, cabang, hingga laporan audit).";

            const payload: AiMessagePayload = {
              kind: isHelp ? "help" : "chat",
              engine: "llm",
              modelUsed: dec.modelUsed,
              suggestedRoute: dec.suggestedRoute,
              ...(isHelp ? { quickPrompts: DEFAULT_QUICK_PROMPTS } : {}),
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
          } else if (llmRes.error) {
            llmError = llmRes.error;
          }
        }

        const userMsgRow = await userMsgPromise;

        // =====================================================================
        // PATH 2: SELF-LEARNING LOCAL AI FALLBACK (Offline / API-Down Safe!)
        // Tier 1: Learned Pattern Memory (trained from past confirmed chats!)
        // Tier 2: Typo-tolerant Multi-Clause Built-in Parser (with konter shorthand!)
        // SAFETY RULE: NEVER auto-commit when falling back from a failed LLM or shorthand!
        // =====================================================================
        if (messageText !== "__use_fee_as_principal__") {
          const learnedMatch = await matchLearnedLocalPlan(messageText, accounts);
          if (learnedMatch && learnedMatch.actions.length > 0) {
            const plan = await buildVerifiedActionPlan(
              learnedMatch.actions,
              fullSnapshot,
              user,
              effectiveBranchId
            );
            const shorthandNote =
              learnedMatch.shorthandNotes.length > 0
                ? `\n\nℹ️ Catatan singkatan: ${learnedMatch.shorthandNotes.join(", ")}.`
                : "";
            const assistantContent = `🧠 **AI Lokal Terlatih** (dipelajari dari riwayat chat Anda) menyiapkan **${plan.items.length} aksi** dengan validasi Selisih Rp 0. Periksa detailnya lalu klik **Konfirmasi & Jalankan**.${shorthandNote}`;

            const payload: AiMessagePayload = {
              kind: "plan",
              engine: "builtin",
              modelUsed: "local-trained-memory",
              llmWarning: llmError,
              plan: { ...plan, requiresConfirmation: true },
              suggestedRoute: plan.suggestedRoute,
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

          const builtinMulti = parseBuiltinMultiActions(messageText, accounts, branches);
          const hasSpecialOrBatch =
            builtinMulti.actions.length >= 2 ||
            builtinMulti.shorthandNotes.length > 0 ||
            Boolean(llmError && builtinMulti.actions.length > 0) ||
            builtinMulti.actions.some(
              (a) => a.type === "adjust_balance" || a.type === "sync_ledger" || a.type === "record_ppob_profit"
            );

          if (hasSpecialOrBatch) {
            const plan = await buildVerifiedActionPlan(
              builtinMulti.actions,
              fullSnapshot,
              user,
              effectiveBranchId
            );
            const shorthandNote =
              builtinMulti.shorthandNotes.length > 0
                ? `\n\nℹ️ Angka singkat otomatis dibaca: **${builtinMulti.shorthandNotes.join(", ")}** — pastikan sudah benar sebelum konfirmasi.`
                : "";
            const assistantContent =
              plan.items.length === 1
                ? plan.hasErrors
                  ? `Saya sudah menyiapkan aksi ini, namun ada kendala: **${plan.items[0].errors[0]}**`
                  : `Siap dijalankan! Cek rincian di bawah lalu klik **Konfirmasi & Jalankan**.${shorthandNote}`
                : `Siap! AI Lokal mendeteksi **${plan.items.length} transaksi/aksi sekaligus** dengan simulasi saldo berurutan (Selisih Rp 0). Cek daftar di bawah lalu klik **Konfirmasi & Jalankan**.${shorthandNote}`;

            const payload: AiMessagePayload = {
              kind: "plan",
              engine: "builtin",
              modelUsed: "pos-annisa-local-v3",
              llmWarning: llmError,
              plan: { ...plan, requiresConfirmation: true },
              suggestedRoute: plan.suggestedRoute,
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
        }

        const parsed = parseIndonesianPosIntent(messageText, accounts, branches, legacyPendingIntent);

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

        // SAFETY GUARD: NEVER auto-commit when falling back from a failed LLM!
        const shouldAutoCommit =
          !llmError &&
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
          const prevUser = await findPrecedingUserMessage(Number(body.messageId));
          if (prevUser) {
            const { accounts } = await loadAccountsAndBranches();
            void recordVerifiedTrainingExample({
              rawText: prevUser.content,
              actions: extractRawActionsFromLegacyDraft(execRes.draft),
              accounts,
              source: "builtin_confirmed",
              sourceMessageId: Number(body.messageId),
            });
          }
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
    "/commit-plan",
    async ({ body, headers }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
        }
        const user = await resolveRequestUser(headers);
        const incomingPlan = body.plan as ActionPlanDraft;
        if (!incomingPlan || !Array.isArray(incomingPlan.items)) {
          return { success: false, error: { code: "VALIDATION_ERROR", message: "Rencana aksi tidak valid." } };
        }

        const execRes = await executeActionPlan(incomingPlan, user);

        if (body.messageId) {
          await updatePersistedMessagePayload(Number(body.messageId), {
            kind: "plan",
            plan: execRes.plan,
            suggestedRoute: execRes.plan.suggestedRoute,
          });
          if (execRes.committedCount > 0) {
            const prevUser = await findPrecedingUserMessage(Number(body.messageId));
            const committedActions = extractRawActionsFromPlan(execRes.plan);
            if (prevUser && committedActions.length > 0) {
              const { accounts } = await loadAccountsAndBranches();
              void recordVerifiedTrainingExample({
                rawText: prevUser.content,
                actions: committedActions,
                accounts,
                source: "gemini_confirmed",
                sourceMessageId: Number(body.messageId),
              });
            }
          }
        }

        return {
          success: execRes.success,
          message: execRes.message,
          data: {
            plan: execRes.plan,
            committedCount: execRes.committedCount,
            failedCount: execRes.failedCount,
          },
          ...(execRes.committedCount === 0 && execRes.failedCount > 0
            ? {
                error: {
                  code: "PLAN_EXEC_FAILED",
                  message:
                    execRes.plan.items.find((x) => x.status === "failed")?.result?.error ||
                    "Semua aksi gagal dijalankan.",
                },
              }
            : {}),
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        plan: t.Any(),
        messageId: t.Optional(t.Numeric()),
      }),
    }
  )
  .post(
    "/void-plan-item",
    async ({ body, headers }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
        }
        const user = await resolveRequestUser(headers);
        const voidedBy = user ? `${user.name} (${user.role.toUpperCase()})` : "Kasir AI";
        const reason = (body.reason || "Dibatalkan via Asisten AI").trim();
        const voidRes = await executeAiRecordCancellation({
          recordType: body.recordType,
          recordId: Number(body.recordId),
          reason,
          voidedBy,
          unsupportedMessage: "Item ini hanya bisa dibalikkan melalui penyesuaian saldo atau edit data terkait.",
        });

        if (!voidRes.success) return voidRes;

        let nextPlan: ActionPlanDraft | undefined;
        if (body.plan) {
          const curPlan = body.plan as ActionPlanDraft;
          nextPlan = {
            ...curPlan,
            items: curPlan.items.map((it) =>
              it.itemId === body.itemId ? { ...it, status: "voided" } : it
            ),
          };
          if (body.messageId) {
            await updatePersistedMessagePayload(Number(body.messageId), {
              kind: "plan",
              plan: nextPlan,
              suggestedRoute: nextPlan.suggestedRoute,
            });
            void markTrainingExampleVoided({ sourceMessageId: Number(body.messageId) });
          }
        }

        return { success: true, message: voidRes.message, data: { plan: nextPlan } };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        recordType: t.Union([t.Literal("exchange"), t.Literal("transfer"), t.Literal("expense"), t.Literal("ppob")]),
        recordId: t.Numeric(),
        itemId: t.String(),
        reason: t.Optional(t.String()),
        messageId: t.Optional(t.Numeric()),
        plan: t.Optional(t.Any()),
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
        const voidRes = await executeAiRecordCancellation({
          recordType: body.recordType,
          recordId: Number(body.recordId),
          reason,
          voidedBy,
          unsupportedMessage: "Tipe transaksi ini hanya bisa dibalikkan melalui transfer balik / penyesuaian rekening.",
        });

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
          void markTrainingExampleVoided({ sourceMessageId: Number(body.messageId) });
        }

        return { success: true, message: voidRes.message };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        recordType: t.Union([t.Literal("exchange"), t.Literal("expense"), t.Literal("transfer"), t.Literal("cash_in"), t.Literal("ppob")]),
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
  )
  .get("/training/stats", async ({ headers }) => {
    try {
      const user = await resolveRequestUser(headers);
      if (user && user.role !== "owner") {
        return { success: false, error: { code: "FORBIDDEN", message: "Hanya Owner yang dapat melihat data latihan AI lokal." } };
      }
      const stats = await getTrainingStats();
      return { success: true, data: stats };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .post("/training/sync", async ({ headers }) => {
    try {
      const user = await resolveRequestUser(headers);
      if (!user || user.role !== "owner") {
        return { success: false, error: { code: "FORBIDDEN", message: "Hanya Owner yang dapat melatih ulang memori AI lokal." } };
      }
      const { accounts } = await loadAccountsAndBranches();
      const res = await syncTrainingFromChatHistory(accounts);
      const stats = await getTrainingStats();
      return {
        success: true,
        message: `AI Lokal selesai belajar dari ${res.synced} transaksi terverifikasi (total ${res.totalVerified} pola aktif).`,
        data: { ...res, stats },
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .get("/training/export", async ({ headers }) => {
    try {
      const user = await resolveRequestUser(headers);
      if (!user || user.role !== "owner") {
        return { success: false, error: { code: "FORBIDDEN", message: "Hanya Owner yang dapat mengekspor dataset latih AI." } };
      }
      const exported = await exportTrainingDatasetJsonl();
      return { success: true, data: exported };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  });
