import { Elysia, t } from "elysia";
import {
  getDb,
  isDbConfigured,
  toBool,
  toNum,
  toNullableNum,
  toStr,
  toNullableStr,
  formatDbError,
} from "../../config/db";
import {
  checkIdempotency,
  getWibDateString,
  isCashAccountName,
  isVoidedNote,
  saveIdempotency,
} from "../../config/accounting";
import type { AccountRecord, BranchRecord, MutationType } from "../../types/models";
import {
  AccountTransferSchema,
  AccountCreateSchema,
  AccountUpdateSchema,
} from "../../types/schema";
import { getBranches } from "../branches";

export function detectBankIconUrl(accountName: string): string | null {
  const lower = (accountName || "").toLowerCase();
  if (lower.includes("dana bisnis")) return "/bank-icons/dana-bisnis.svg";
  if (lower.includes("dana")) return "/bank-icons/dana.svg";
  if (lower.includes("gopay") || lower.includes("go-pay")) return "/bank-icons/gopay.svg";
  if (lower.includes("ovo")) return "/bank-icons/ovo.svg";
  if (lower.includes("seabank") || lower.includes("sea bank")) return "/bank-icons/seabank.svg";
  if (lower.includes("superbank") || lower.includes("super bank")) return "/bank-icons/superbank.svg";
  if (/\bbni\b/.test(lower)) return "/bank-icons/bni.svg";
  if (/\bbri\b/.test(lower) || lower.includes("brilink")) return "/bank-icons/bri.svg";
  if (/\bbca\b/.test(lower)) return "/bank-icons/bca.svg";
  if (lower.includes("mandiri") || lower.includes("livin")) return "/bank-icons/mandiri.svg";
  if (isCashAccountName(accountName)) return "/bank-icons/kas.svg";
  return null;
}

function resolveBranchName(branchId: string, branches: BranchRecord[]): string {
  if (branchId === "all") return "Tergabung (Semua Cabang)";
  const found = branches.find((b) => b.id === branchId);
  return found ? found.name : "Tergabung (Semua Cabang)";
}

export function mapAccountRow(row: Record<string, unknown>, branches?: BranchRecord[]): AccountRecord {
  const bId = toStr(row.branch_id, "all");
  return {
    id: toNum(row.id),
    account_name: toStr(row.account_name),
    balance: toNum(row.balance),
    image_url: toNullableStr(row.image_url),
    is_active: toBool(row.is_active),
    branch_id: bId,
    ...(branches ? { branch_name: resolveBranchName(bId, branches) } : {}),
    created_at: toStr(row.created_at),
    updated_at: toStr(row.updated_at),
  };
}

export interface ExecuteTransferInput {
  fromAccountId: number;
  toAccountId: number;
  amount: number;
  transferFee?: number;
  note?: string;
  clientTxId?: string;
}

export interface ExecuteTransferResult {
  success: boolean;
  data?: {
    id: number;
    referenceNo: string;
    amount: number;
    transferFee: number;
    fromAccount: { id: number; name: string; before: number; after: number };
    toAccount: { id: number; name: string; before: number; after: number };
    idempotentReplay?: boolean;
  };
  error?: { code: string; message: string };
}

export async function executeAccountTransfer(input: ExecuteTransferInput): Promise<ExecuteTransferResult> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
  }
  const fromAccountId = Number(input.fromAccountId);
  const toAccountId = Number(input.toAccountId);
  const amount = Math.round(Number(input.amount));
  const transferFee = Math.max(0, Math.round(Number(input.transferFee ?? 0)));
  const note = (input.note || "").trim() || null;

  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false, error: { code: "BAD_REQUEST", message: "Nominal transfer harus lebih dari Rp 0" } };
  }
  if (fromAccountId === toAccountId) {
    return {
      success: false,
      error: { code: "BAD_REQUEST", message: "Rekening asal dan tujuan tidak boleh sama" },
    };
  }

  const db = await getDb();
  const tx = await db.transaction("write");
  try {
    const cached = await checkIdempotency<ExecuteTransferResult>(tx, input.clientTxId);
    if (cached && cached.success && cached.data) {
      await tx.rollback();
      return { ...cached, data: { ...cached.data, idempotentReplay: true } };
    }

    const [senderRes, receiverRes] = await Promise.all([
      tx.execute({ sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1", args: [fromAccountId] }),
      tx.execute({ sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1", args: [toAccountId] }),
    ]);

    if (!senderRes.rows[0]) {
      await tx.rollback();
      return { success: false, error: { code: "NOT_FOUND", message: "Rekening pengirim tidak ditemukan" } };
    }
    if (!receiverRes.rows[0]) {
      await tx.rollback();
      return { success: false, error: { code: "NOT_FOUND", message: "Rekening tujuan tidak ditemukan" } };
    }

    const sender = mapAccountRow(senderRes.rows[0] as Record<string, unknown>);
    const receiver = mapAccountRow(receiverRes.rows[0] as Record<string, unknown>);
    const totalDeducted = amount + transferFee;

    if (sender.balance < totalDeducted) {
      await tx.rollback();
      return {
        success: false,
        error: {
          code: "INSUFFICIENT_FUNDS",
          message: `Saldo ${sender.account_name} tidak mencukupi (tersedia Rp ${sender.balance.toLocaleString("id-ID")}, butuh Rp ${totalDeducted.toLocaleString("id-ID")})`,
        },
      };
    }

    const refNo = `TF-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const now = new Date().toISOString();
    const wibToday = getWibDateString();

    const transferInsert = await tx.execute({
      sql: `INSERT INTO account_transfers
            (reference_no, from_account_id, to_account_id, amount, transfer_fee, total_deducted, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [refNo, fromAccountId, toAccountId, amount, transferFee, totalDeducted, note, now],
    });
    const transferId = Number(transferInsert.lastInsertRowid);

    const newSenderBalance = sender.balance - totalDeducted;
    await tx.execute({
      sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
      args: [newSenderBalance, now, fromAccountId],
    });
    await tx.execute({
      sql: `INSERT INTO account_mutations
            (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
            VALUES (?, 'out', ?, ?, 'transfer', ?, ?, ?)`,
      args: [
        fromAccountId,
        totalDeducted,
        newSenderBalance,
        transferId,
        `Transfer Keluar ke ${receiver.account_name} (${refNo})${note ? ` - ${note}` : ""}`,
        now,
      ],
    });

    const newReceiverBalance = receiver.balance + amount;
    await tx.execute({
      sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
      args: [newReceiverBalance, now, toAccountId],
    });
    await tx.execute({
      sql: `INSERT INTO account_mutations
            (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
            VALUES (?, 'in', ?, ?, 'transfer', ?, ?, ?)`,
      args: [
        toAccountId,
        amount,
        newReceiverBalance,
        transferId,
        `Transfer Masuk dari ${sender.account_name} (${refNo})${note ? ` - ${note}` : ""}`,
        now,
      ],
    });

    if (transferFee > 0) {
      await tx.execute({
        sql: "INSERT INTO expenses (date, amount, category, description, account_id, branch_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        args: [
          wibToday,
          transferFee,
          "Biaya Transfer Antar Bank",
          `Biaya admin transfer ${refNo} (${sender.account_name} -> ${receiver.account_name})`,
          fromAccountId,
          sender.branch_id,
          now,
        ],
      });
    }

    const result: ExecuteTransferResult = {
      success: true,
      data: {
        id: transferId,
        referenceNo: refNo,
        amount,
        transferFee,
        fromAccount: { id: sender.id, name: sender.account_name, before: sender.balance, after: newSenderBalance },
        toAccount: { id: receiver.id, name: receiver.account_name, before: receiver.balance, after: newReceiverBalance },
      },
    };

    await saveIdempotency(tx, input.clientTxId, result);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback();
    return { success: false, error: formatDbError(err) };
  }
}

export async function voidAccountTransfer(
  id: number,
  reason: string,
  voidedBy: string
): Promise<{
  success: boolean;
  message?: string;
  data?: { id: number; reference_no: string; note: string };
  error?: { code: string; message: string };
}> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
  }

  const trimmedReason = (reason || "").trim();
  if (!trimmedReason || trimmedReason.length < 3) {
    return {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Alasan pembatalan wajib diisi minimal 3 karakter!",
      },
    };
  }

  const db = await getDb();
  const tx = await db.transaction("write");

  try {
    const tfRes = await tx.execute({
      sql: `SELECT t.*, fa.account_name AS from_name, ta.account_name AS to_name
            FROM account_transfers t
            LEFT JOIN accounts fa ON fa.id = t.from_account_id
            LEFT JOIN accounts ta ON ta.id = t.to_account_id
            WHERE t.id = ? LIMIT 1`,
      args: [id],
    });

    if (!tfRes.rows[0]) {
      await tx.rollback();
      return { success: false, error: { code: "NOT_FOUND", message: "Transaksi transfer tidak ditemukan" } };
    }

    const row = tfRes.rows[0] as Record<string, unknown>;
    const refNo = toStr(row.reference_no, `TF-${id}`);
    const existingNote = toNullableStr(row.note);
    if (isVoidedNote(existingNote)) {
      await tx.rollback();
      return {
        success: false,
        error: {
          code: "ALREADY_VOIDED",
          message: `Transfer ${refNo} sudah pernah dibatalkan sebelumnya!`,
        },
      };
    }

    const fromAccountId = toNum(row.from_account_id);
    const toAccountId = toNum(row.to_account_id);
    const amount = toNum(row.amount);
    const transferFee = toNum(row.transfer_fee);
    const totalDeducted = toNum(row.total_deducted) || amount + transferFee;

    const [senderRes, receiverRes] = await Promise.all([
      tx.execute({ sql: "SELECT id, account_name, balance FROM accounts WHERE id = ? LIMIT 1", args: [fromAccountId] }),
      tx.execute({ sql: "SELECT id, account_name, balance FROM accounts WHERE id = ? LIMIT 1", args: [toAccountId] }),
    ]);

    if (!senderRes.rows[0] || !receiverRes.rows[0]) {
      await tx.rollback();
      return {
        success: false,
        error: {
          code: "ACCOUNT_NOT_FOUND",
          message: "Rekening terkait transaksi transfer ini sudah tidak ada atau tidak valid.",
        },
      };
    }

    const senderBal = toNum(senderRes.rows[0].balance);
    const receiverBal = toNum(receiverRes.rows[0].balance);
    const senderName = toStr(senderRes.rows[0].account_name, toStr(row.from_name, "Rekening Asal"));
    const receiverName = toStr(receiverRes.rows[0].account_name, toStr(row.to_name, "Rekening Tujuan"));

    const nextReceiverBal = receiverBal - amount;
    if (nextReceiverBal < 0) {
      await tx.rollback();
      return {
        success: false,
        error: {
          code: "INSUFFICIENT_FUNDS",
          message: `Saldo ${receiverName} tidak cukup untuk membatalkan transfer ini (tersedia Rp ${receiverBal.toLocaleString("id-ID")}, butuh Rp ${amount.toLocaleString("id-ID")}).`,
        },
      };
    }

    const nextSenderBal = senderBal + totalDeducted;
    const now = new Date().toISOString();

    // 1. Kembalikan saldo pengirim (+totalDeducted)
    await tx.execute({
      sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
      args: [nextSenderBal, now, fromAccountId],
    });
    await tx.execute({
      sql: `INSERT INTO account_mutations
            (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
            VALUES (?, 'in', ?, ?, 'transfer_void', ?, ?, ?)`,
      args: [
        fromAccountId,
        totalDeducted,
        nextSenderBal,
        id,
        `[VOID] Pengembalian Transfer ${refNo} dari ${receiverName} (${trimmedReason})`,
        now,
      ],
    });

    // 2. Tarik kembali saldo penerima (-amount)
    await tx.execute({
      sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
      args: [nextReceiverBal, now, toAccountId],
    });
    await tx.execute({
      sql: `INSERT INTO account_mutations
            (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
            VALUES (?, 'out', ?, ?, 'transfer_void', ?, ?, ?)`,
      args: [
        toAccountId,
        amount,
        nextReceiverBal,
        id,
        `[VOID] Pembatalan Transfer ${refNo} ke ${senderName} (${trimmedReason})`,
        now,
      ],
    });

    // 3. Jika ada biaya admin transfer yang dicatat di tabel expenses, tandai [VOID] juga
    if (transferFee > 0) {
      await tx.execute({
        sql: `UPDATE expenses
              SET description = '[VOID] ' || COALESCE(description, '') || ' | Batal transfer ' || ?
              WHERE description LIKE ? AND COALESCE(description, '') NOT LIKE '%[VOID]%'`,
        args: [refNo, `%Biaya admin transfer ${refNo}%`],
      });
    }

    // 4. Tandai catatan transfer sebagai [VOID]
    const voidMarker = `[VOID oleh ${voidedBy}: ${trimmedReason}]`;
    const updatedNote = existingNote ? `${existingNote} | ${voidMarker}` : voidMarker;
    await tx.execute({
      sql: "UPDATE account_transfers SET note = ? WHERE id = ?",
      args: [updatedNote, id],
    });

    await tx.commit();
    return {
      success: true,
      message: `Transfer ${refNo} (${senderName} → ${receiverName}) berhasil dibatalkan & saldo dikembalikan tepat seperti semula!`,
      data: { id, reference_no: refNo, note: updatedNote },
    };
  } catch (err) {
    await tx.rollback();
    return { success: false, error: formatDbError(err) };
  }
}

export interface ExecuteCashInInput {
  accountId: number;
  amount: number;
  mode: "income" | "capital";
  description?: string;
  clientTxId?: string;
}

export interface ExecuteCashInResult {
  success: boolean;
  data?: {
    mutationId: number;
    incomeId?: number;
    mode: "income" | "capital";
    amount: number;
    account: { id: number; name: string; before: number; after: number };
    idempotentReplay?: boolean;
  };
  error?: { code: string; message: string };
}

export async function executeCashInTransaction(input: ExecuteCashInInput): Promise<ExecuteCashInResult> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
  }

  const accountId = Number(input.accountId);
  const amount = Math.round(Number(input.amount));
  const mode = input.mode === "capital" ? "capital" : "income";
  const description = (input.description || "").trim();

  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false, error: { code: "VALIDATION_ERROR", message: "Nominal harus lebih dari Rp 0" } };
  }

  const db = await getDb();
  const tx = await db.transaction("write");
  try {
    const cached = await checkIdempotency<ExecuteCashInResult>(tx, input.clientTxId);
    if (cached && cached.success && cached.data) {
      await tx.rollback();
      return { ...cached, data: { ...cached.data, idempotentReplay: true } };
    }

    const accRes = await tx.execute({
      sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1",
      args: [accountId],
    });
    if (!accRes.rows[0]) {
      await tx.rollback();
      return { success: false, error: { code: "NOT_FOUND", message: "Rekening tujuan tidak ditemukan" } };
    }

    const acc = mapAccountRow(accRes.rows[0] as Record<string, unknown>);
    const nextBalance = acc.balance + amount;
    const now = new Date().toISOString();
    const wibToday = getWibDateString();

    await tx.execute({
      sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
      args: [nextBalance, now, accountId],
    });

    const refType = mode === "capital" ? "capital_in" : "other_income";
    const noteText =
      description ||
      (mode === "capital" ? `Tambah Modal / Top-up Saldo (${acc.account_name})` : `Pemasukan Lainnya (${acc.account_name})`);

    const mutInsert = await tx.execute({
      sql: `INSERT INTO account_mutations
            (account_id, mutation_type, amount, balance_after, reference_type, note, created_at)
            VALUES (?, 'in', ?, ?, ?, ?, ?)`,
      args: [accountId, amount, nextBalance, refType, noteText, now],
    });
    const mutationId = Number(mutInsert.lastInsertRowid);

    let incomeId: number | undefined;
    if (mode === "income") {
      const incInsert = await tx.execute({
        sql: "INSERT INTO incomes (date, amount, source_type, source_id, description, created_at) VALUES (?, ?, 'other_income', ?, ?, ?)",
        args: [wibToday, amount, mutationId, noteText, now],
      });
      incomeId = Number(incInsert.lastInsertRowid);
    }

    const result: ExecuteCashInResult = {
      success: true,
      data: {
        mutationId,
        incomeId,
        mode,
        amount,
        account: { id: acc.id, name: acc.account_name, before: acc.balance, after: nextBalance },
      },
    };

    await saveIdempotency(tx, input.clientTxId, result);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback();
    return { success: false, error: formatDbError(err) };
  }
}

export interface ExecuteBalanceAdjustmentInput {
  accountId: number;
  targetBalance: number;
  reason?: string;
  syncHistoricalDiscrepancy?: boolean;
  clientTxId?: string;
}

export interface ExecuteBalanceAdjustmentResult {
  success: boolean;
  data?: {
    mutationId?: number;
    syncMutationId?: number;
    referenceNo: string;
    account: { id: number; name: string; before: number; delta: number; after: number };
    historicalSynced: number;
    discrepancyAfter: number;
    idempotentReplay?: boolean;
  };
  error?: { code: string; message: string };
}

export async function executeBalanceAdjustment(
  input: ExecuteBalanceAdjustmentInput
): Promise<ExecuteBalanceAdjustmentResult> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
  }

  const accountId = Number(input.accountId);
  const targetBalance = Math.round(Number(input.targetBalance));
  const reason = (input.reason || "").trim();

  if (!Number.isFinite(targetBalance) || targetBalance < 0) {
    return {
      success: false,
      error: { code: "VALIDATION_ERROR", message: "Saldo tujuan penyesuaian harus angka >= Rp 0." },
    };
  }

  const db = await getDb();
  const tx = await db.transaction("write");
  try {
    const cached = await checkIdempotency<ExecuteBalanceAdjustmentResult>(tx, input.clientTxId);
    if (cached && cached.success && cached.data) {
      await tx.rollback();
      return { ...cached, data: { ...cached.data, idempotentReplay: true } };
    }

    const accRes = await tx.execute({
      sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1",
      args: [accountId],
    });
    if (!accRes.rows[0]) {
      await tx.rollback();
      return { success: false, error: { code: "NOT_FOUND", message: "Rekening tidak ditemukan" } };
    }

    const acc = mapAccountRow(accRes.rows[0] as Record<string, unknown>);
    const ledgerRes = await tx.execute({
      sql: `SELECT COALESCE(SUM(CASE WHEN mutation_type = 'in' THEN amount ELSE -amount END), 0) AS ledger_balance
            FROM account_mutations
            WHERE account_id = ?`,
      args: [accountId],
    });
    const currentLedger = toNum(ledgerRes.rows[0]?.ledger_balance);
    const historicalDiscrepancy = acc.balance - currentLedger;
    const now = new Date().toISOString();

    let syncMutationId: number | undefined;
    let historicalSynced = 0;

    if (input.syncHistoricalDiscrepancy && historicalDiscrepancy !== 0) {
      const syncType = historicalDiscrepancy > 0 ? "in" : "out";
      const syncAbs = Math.abs(historicalDiscrepancy);
      const syncInsert = await tx.execute({
        sql: `INSERT INTO account_mutations
              (account_id, mutation_type, amount, balance_after, reference_type, note, created_at)
              VALUES (?, ?, ?, ?, 'ledger_sync', ?, ?)`,
        args: [
          accountId,
          syncType,
          syncAbs,
          acc.balance,
          `Sinkronisasi selisih historis buku mutasi (${acc.account_name})`,
          now,
        ],
      });
      syncMutationId = Number(syncInsert.lastInsertRowid);
      historicalSynced = historicalDiscrepancy;
    }

    const delta = targetBalance - acc.balance;
    let mutationId: number | undefined;

    if (delta !== 0) {
      await tx.execute({
        sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
        args: [targetBalance, now, accountId],
      });

      const mutType = delta > 0 ? "in" : "out";
      const absDelta = Math.abs(delta);
      const noteText =
        reason ||
        `Penyesuaian / Opname Saldo (${acc.account_name}: Rp ${acc.balance.toLocaleString("id-ID")} → Rp ${targetBalance.toLocaleString("id-ID")})`;

      const mutInsert = await tx.execute({
        sql: `INSERT INTO account_mutations
              (account_id, mutation_type, amount, balance_after, reference_type, note, created_at)
              VALUES (?, ?, ?, ?, 'adjustment', ?, ?)`,
        args: [accountId, mutType, absDelta, targetBalance, noteText, now],
      });
      mutationId = Number(mutInsert.lastInsertRowid);
    }

    const afterLedgerRes = await tx.execute({
      sql: `SELECT COALESCE(SUM(CASE WHEN mutation_type = 'in' THEN amount ELSE -amount END), 0) AS ledger_balance
            FROM account_mutations
            WHERE account_id = ?`,
      args: [accountId],
    });
    const ledgerAfter = toNum(afterLedgerRes.rows[0]?.ledger_balance);
    const discrepancyAfter = targetBalance - ledgerAfter;
    const refNo = mutationId
      ? `ADJ-${mutationId}`
      : syncMutationId
        ? `SYNC-${syncMutationId}`
        : `ADJ-NOOP-${accountId}`;

    const result: ExecuteBalanceAdjustmentResult = {
      success: true,
      data: {
        mutationId,
        syncMutationId,
        referenceNo: refNo,
        account: {
          id: acc.id,
          name: acc.account_name,
          before: acc.balance,
          delta,
          after: targetBalance,
        },
        historicalSynced,
        discrepancyAfter,
      },
    };

    await saveIdempotency(tx, input.clientTxId, result);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback();
    return { success: false, error: formatDbError(err) };
  }
}

export async function executeCreateAccount(input: {
  account_name: string;
  balance?: number;
  image_url?: string | null;
  is_active?: boolean;
  branch_id?: string;
}): Promise<{ success: boolean; data?: AccountRecord; error?: { code: string; message: string } }> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
  }
  const accountName = (input.account_name || "").trim();
  if (!accountName) {
    return { success: false, error: { code: "VALIDATION_ERROR", message: "Nama rekening wajib diisi" } };
  }

  const db = await getDb();
  const tx = await db.transaction("write");
  try {
    const balance = Math.max(0, Math.round(Number(input.balance) || 0));
    const imageUrl = input.image_url !== undefined ? input.image_url : detectBankIconUrl(accountName);
    const isActive = input.is_active ?? true;
    const branchId = input.branch_id || "all";
    const now = new Date().toISOString();

    const insertRes = await tx.execute({
      sql: `INSERT INTO accounts (account_name, balance, image_url, is_active, branch_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [accountName, balance, imageUrl, isActive ? 1 : 0, branchId, now, now],
    });

    const newId = Number(insertRes.lastInsertRowid);

    if (balance > 0) {
      await tx.execute({
        sql: `INSERT INTO account_mutations
              (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
              VALUES (?, 'in', ?, ?, 'initial', ?, ?, ?)`,
        args: [newId, balance, balance, newId, `Saldo Awal Pendaftaran Rekening: ${accountName}`, now],
      });
    }

    await tx.commit();

    return {
      success: true,
      data: {
        id: newId,
        account_name: accountName,
        balance,
        image_url: imageUrl,
        is_active: isActive,
        branch_id: branchId,
        created_at: now,
        updated_at: now,
      },
    };
  } catch (err) {
    await tx.rollback();
    return { success: false, error: formatDbError(err) };
  }
}

export async function ensureCashAccountForBranch(branchId = "all"): Promise<{
  account: AccountRecord;
  created: boolean;
  reactivated: boolean;
}> {
  const db = await getDb();
  const [accRes, branches] = await Promise.all([
    db.execute("SELECT * FROM accounts ORDER BY id ASC"),
    getBranches(),
  ]);
  const allAccounts = accRes.rows.map((r) => mapAccountRow(r as Record<string, unknown>, branches));

  // 1. Prefer an active cash account matching branchId (or 'all')
  const activeMatch =
    allAccounts.find(
      (a) =>
        a.is_active &&
        isCashAccountName(a.account_name) &&
        (branchId === "all" || a.branch_id === branchId || a.branch_id === "all")
    ) || allAccounts.find((a) => a.is_active && isCashAccountName(a.account_name));

  if (activeMatch) {
    return { account: activeMatch, created: false, reactivated: false };
  }

  // 2. Reactivate an existing inactive cash account matching branchId if present
  const inactiveMatch =
    allAccounts.find(
      (a) =>
        !a.is_active &&
        isCashAccountName(a.account_name) &&
        (branchId === "all" || a.branch_id === branchId || a.branch_id === "all")
    );

  if (inactiveMatch) {
    const now = new Date().toISOString();
    await db.execute({
      sql: "UPDATE accounts SET is_active = 1, updated_at = ? WHERE id = ?",
      args: [now, inactiveMatch.id],
    });
    return {
      account: { ...inactiveMatch, is_active: true, updated_at: now },
      created: false,
      reactivated: true,
    };
  }

  // 3. Create a fresh active Kas Tunai account for the branch
  const targetBranch = branches.find((b) => b.id === branchId);
  const accName = targetBranch ? `Kas Tunai - ${targetBranch.name}` : "Kas Tunai (Laci Utama)";
  const now = new Date().toISOString();
  const insertRes = await db.execute({
    sql: `INSERT INTO accounts (account_name, balance, image_url, is_active, branch_id, created_at, updated_at)
          VALUES (?, 0, NULL, 1, ?, ?, ?)`,
    args: [accName, targetBranch ? targetBranch.id : "all", now, now],
  });
  const newId = Number(insertRes.lastInsertRowid);
  return {
    account: {
      id: newId,
      account_name: accName,
      balance: 0,
      image_url: null,
      is_active: true,
      branch_id: targetBranch ? targetBranch.id : "all",
      branch_name: targetBranch ? targetBranch.name : "Tergabung (Semua Cabang)",
      created_at: now,
      updated_at: now,
    },
    created: true,
    reactivated: false,
  };
}

const getAccountsHandler = async ({ query }: { query: Record<string, string | undefined> }) => {
  try {
    if (!isDbConfigured()) return { success: false, data: [] };

    const db = await getDb();
    const sql =
      query.all === "true"
        ? "SELECT * FROM accounts ORDER BY id ASC"
        : "SELECT * FROM accounts WHERE is_active = 1 ORDER BY id ASC";

    const [res, branches] = await Promise.all([db.execute(sql), getBranches()]);

    let enriched = res.rows.map((r) => mapAccountRow(r as Record<string, unknown>, branches));

    if (query.branchId && query.branchId !== "all") {
      enriched = enriched.filter((acc) => acc.branch_id === query.branchId || acc.branch_id === "all");
    }

    return { success: true, data: enriched };
  } catch (err) {
    return { success: false, error: formatDbError(err) };
  }
};

const createAccountHandler = async ({
  body,
}: {
  body: {
    account_name: string;
    balance?: number;
    image_url?: string;
    is_active?: boolean;
    branch_id?: string;
  };
}) => {
  return executeCreateAccount(body);
};

export const accountsModule = new Elysia({ prefix: "/accounts" })
  .get("/", getAccountsHandler)
  .get("/index", getAccountsHandler)
  .post("/", createAccountHandler, { body: AccountCreateSchema })
  .post("/index", createAccountHandler, { body: AccountCreateSchema })
  .post(
    "/ensure-cash",
    async ({ body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
        }
        const res = await ensureCashAccountForBranch(body?.branchId || "all");
        return { success: true, data: res };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Optional(t.Object({ branchId: t.Optional(t.String()) })),
    }
  )
  .post(
    "/cash-in",
    async ({ body }) => {
      return executeCashInTransaction({
        accountId: Number(body.accountId),
        amount: Number(body.amount),
        mode: body.mode,
        description: body.description,
        clientTxId: body.clientTxId,
      });
    },
    {
      body: t.Object({
        accountId: t.Numeric(),
        amount: t.Numeric(),
        mode: t.Union([t.Literal("income"), t.Literal("capital")]),
        description: t.Optional(t.String()),
        clientTxId: t.Optional(t.String()),
      }),
    }
  )
  .get("/mutations", async ({ query }) => {
    try {
      if (!isDbConfigured()) return { success: false, data: [] };
      const limit = query.limit ? Math.max(1, Math.min(500, Number(query.limit))) : 50;
      const branchId = query.branchId || "all";

      const db = await getDb();
      const [res, branches] = await Promise.all([
        db.execute({
          sql: `SELECT m.*,
                       a.id AS acc_id, a.account_name AS acc_name, a.balance AS acc_balance,
                       a.image_url AS acc_image_url, a.is_active AS acc_is_active,
                       a.branch_id AS acc_branch_id, a.created_at AS acc_created_at, a.updated_at AS acc_updated_at
                FROM account_mutations m
                LEFT JOIN accounts a ON a.id = m.account_id
                ORDER BY m.created_at DESC, m.id DESC
                LIMIT ?`,
          args: [limit],
        }),
        getBranches(),
      ]);

      let enriched = res.rows.map((row) => {
        const bId = toStr(row.acc_branch_id, "all");
        const mutationType: MutationType = toStr(row.mutation_type) === "out" ? "out" : "in";
        return {
          id: toNum(row.id),
          account_id: toNum(row.account_id),
          mutation_type: mutationType,
          amount: toNum(row.amount),
          balance_after: toNum(row.balance_after),
          reference_type: toStr(row.reference_type),
          reference_id: toNullableNum(row.reference_id),
          note: toNullableStr(row.note),
          created_at: toStr(row.created_at),
          branch_id: bId,
          branch_name: resolveBranchName(bId, branches),
          account: row.acc_id
            ? {
                id: toNum(row.acc_id),
                account_name: toStr(row.acc_name),
                balance: toNum(row.acc_balance),
                image_url: toNullableStr(row.acc_image_url),
                is_active: toBool(row.acc_is_active),
                branch_id: bId,
                created_at: toStr(row.acc_created_at),
                updated_at: toStr(row.acc_updated_at),
              }
            : null,
        };
      });

      if (branchId !== "all") {
        enriched = enriched.filter((m) => m.branch_id === branchId || m.branch_id === "all");
      }

      return { success: true, data: enriched };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .get("/:id", async ({ params }) => {
    try {
      if (!isDbConfigured()) {
        return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
      }
      const db = await getDb();
      const id = Number(params.id);

      const [accRes, mutRes, branches] = await Promise.all([
        db.execute({ sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1", args: [id] }),
        db.execute({
          sql: "SELECT * FROM account_mutations WHERE account_id = ? ORDER BY created_at DESC, id DESC LIMIT 20",
          args: [id],
        }),
        getBranches(),
      ]);

      if (!accRes.rows[0]) {
        return { success: false, error: { code: "NOT_FOUND", message: "Rekening tidak ditemukan" } };
      }

      const account = mapAccountRow(accRes.rows[0] as Record<string, unknown>, branches);
      const recentMutations = mutRes.rows.map((m) => ({
        id: toNum(m.id),
        account_id: toNum(m.account_id),
        mutation_type: toStr(m.mutation_type) === "out" ? "out" : "in",
        amount: toNum(m.amount),
        balance_after: toNum(m.balance_after),
        reference_type: toStr(m.reference_type),
        reference_id: toNullableNum(m.reference_id),
        note: toNullableStr(m.note),
        created_at: toStr(m.created_at),
      }));

      return { success: true, data: { ...account, recent_mutations: recentMutations } };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .put(
    "/:id",
    async ({ params, body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
        }
        const db = await getDb();
        const id = Number(params.id);
        const existingRes = await db.execute({
          sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1",
          args: [id],
        });
        if (!existingRes.rows[0]) {
          return { success: false, error: { code: "NOT_FOUND", message: "Rekening tidak ditemukan" } };
        }

        const current = mapAccountRow(existingRes.rows[0] as Record<string, unknown>);
        const now = new Date().toISOString();
        const nextName = body.account_name !== undefined ? body.account_name.trim() : current.account_name;
        const nextImage = body.image_url !== undefined ? body.image_url : current.image_url;
        const nextActive = body.is_active !== undefined ? body.is_active : current.is_active;
        const nextBranch = body.branch_id !== undefined ? body.branch_id : current.branch_id;

        await db.execute({
          sql: `UPDATE accounts
                SET account_name = ?, image_url = ?, is_active = ?, branch_id = ?, updated_at = ?
                WHERE id = ?`,
          args: [nextName, nextImage, nextActive ? 1 : 0, nextBranch, now, id],
        });

        const updated = await db.execute({
          sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1",
          args: [id],
        });
        return {
          success: true,
          data: updated.rows[0] ? mapAccountRow(updated.rows[0] as Record<string, unknown>) : null,
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: AccountUpdateSchema,
    }
  )
  .delete("/:id", async ({ params, query, headers }) => {
    try {
      if (!isDbConfigured()) {
        return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
      }
      const db = await getDb();
      const id = Number(params.id);
      const isForce = query.force === "true";
      const role = (headers["x-user-role"] || query.role || "").toLowerCase();

      if (isForce) {
        if (role && role !== "owner") {
          return {
            success: false,
            error: {
              code: "FORBIDDEN",
              message: "Akses ditolak: Hanya akun dengan peran Owner yang berhak menghapus paksa rekening beserta mutasinya!",
            },
          };
        }

        const tx = await db.transaction("write");
        try {
          await tx.execute({ sql: "DELETE FROM account_mutations WHERE account_id = ?", args: [id] });
          await tx.execute({
            sql: "DELETE FROM account_transfers WHERE from_account_id = ? OR to_account_id = ?",
            args: [id, id],
          });
          await tx.execute({ sql: "DELETE FROM accounts WHERE id = ?", args: [id] });
          await tx.commit();
        } catch (err) {
          await tx.rollback();
          throw err;
        }

        return {
          success: true,
          message: "Rekening dan SELURUH riwayat mutasinya berhasil dihapus paksa secara permanen!",
        };
      }

      const countRes = await db.execute({
        sql: "SELECT COUNT(*) AS cnt FROM account_mutations WHERE account_id = ?",
        args: [id],
      });
      const count = toNum(countRes.rows[0]?.cnt);

      if (count > 0) {
        await db.execute({
          sql: "UPDATE accounts SET is_active = 0, updated_at = ? WHERE id = ?",
          args: [new Date().toISOString(), id],
        });
        return {
          success: true,
          isDeactivated: true,
          message:
            "Rekening dinonaktifkan (karena memiliki riwayat mutasi). Khusus Owner dapat menggunakan Hapus Paksa untuk menghapus permanen beserta mutasinya.",
        };
      }

      await db.execute({ sql: "DELETE FROM accounts WHERE id = ?", args: [id] });
      return { success: true, message: "Rekening berhasil dihapus permanen" };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .post(
    "/:id/adjust-balance",
    async ({ params, body }) => {
      return executeBalanceAdjustment({
        accountId: Number(params.id),
        targetBalance: Number(body.targetBalance),
        reason: body.reason,
        syncHistoricalDiscrepancy: body.syncHistoricalDiscrepancy,
        clientTxId: body.clientTxId,
      });
    },
    {
      body: t.Object({
        targetBalance: t.Numeric(),
        reason: t.Optional(t.String()),
        syncHistoricalDiscrepancy: t.Optional(t.Boolean()),
        clientTxId: t.Optional(t.String()),
      }),
    }
  )
  .post(
    "/transfer",
    async ({ body }) => {
      return executeAccountTransfer({
        fromAccountId: Number(body.fromAccountId),
        toAccountId: Number(body.toAccountId),
        amount: Number(body.amount),
        transferFee: Number(body.transferFee ?? 0),
        note: body.note,
        clientTxId: body.clientTxId,
      });
    },
    {
      body: AccountTransferSchema,
    }
  );
