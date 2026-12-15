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
  computeExchangeSettlement,
  getWibDateString,
  isVoidedNote,
  saveIdempotency,
  type FeeSettlementMode,
} from "../../config/accounting";
import type { AccountRecord, ExchangeTransactionRecord, ExchangeType, FeeTierRecord } from "../../types/models";
import { ExchangeRequestSchema } from "../../types/schema";

function mapExchangeRow(row: Record<string, unknown>): ExchangeTransactionRecord {
  const typeVal: ExchangeType = toStr(row.type) === "digital_to_cash" ? "digital_to_cash" : "cash_to_digital";
  const feeSettlementRaw = toStr(row.fee_settlement, typeVal === "cash_to_digital" ? "add_cash" : "deduct_cash");
  const feeSettlement: FeeSettlementMode =
    feeSettlementRaw === "add_digital"
      ? "add_digital"
      : feeSettlementRaw === "deduct_cash"
        ? "deduct_cash"
        : "add_cash";

  const digitalAccount: AccountRecord | null = row.da_id
    ? {
        id: toNum(row.da_id),
        account_name: toStr(row.da_name),
        balance: toNum(row.da_balance),
        image_url: toNullableStr(row.da_image_url),
        is_active: toBool(row.da_is_active),
        branch_id: toStr(row.da_branch_id, "all"),
        created_at: toStr(row.da_created_at),
        updated_at: toStr(row.da_updated_at),
      }
    : null;

  const cashAccount: AccountRecord | null = row.ca_id
    ? {
        id: toNum(row.ca_id),
        account_name: toStr(row.ca_name),
        balance: toNum(row.ca_balance),
        image_url: toNullableStr(row.ca_image_url),
        is_active: toBool(row.ca_is_active),
        branch_id: toStr(row.ca_branch_id, "all"),
        created_at: toStr(row.ca_created_at),
        updated_at: toStr(row.ca_updated_at),
      }
    : null;

  return {
    id: toNum(row.id),
    reference_no: toStr(row.reference_no),
    user_id: toNullableStr(row.user_id),
    customer_id: toNullableNum(row.customer_id),
    type: typeVal,
    digital_account_id: toNum(row.digital_account_id),
    cash_account_id: toNum(row.cash_account_id),
    principal_amount: toNum(row.principal_amount),
    admin_fee: toNum(row.admin_fee),
    total_received: toNum(row.total_received),
    fee_settlement: feeSettlement,
    note: toNullableStr(row.note),
    created_at: toStr(row.created_at),
    digital_account: digitalAccount,
    cash_account: cashAccount,
  };
}

function mapFeeTierRow(row: Record<string, unknown>): FeeTierRecord {
  return {
    id: toNum(row.id),
    fee_type: toStr(row.fee_type),
    min_amount: toNum(row.min_amount),
    max_amount: toNullableNum(row.max_amount),
    fee_amount: toNum(row.fee_amount),
    is_active: toBool(row.is_active),
    created_at: toStr(row.created_at),
  };
}

export async function computeExchangeFee(amount: number): Promise<number> {
  if (!amount || amount <= 0) return 0;
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT * FROM fee_tiers
          WHERE fee_type = 'exchange_admin' AND is_active = 1 AND min_amount <= ?
          ORDER BY min_amount DESC`,
    args: [amount],
  });
  const tiers = res.rows.map((r) => mapFeeTierRow(r as Record<string, unknown>));
  const match = tiers.find((tier) => tier.max_amount === null || tier.max_amount >= amount);
  return match ? match.fee_amount : 0;
}

export interface ExecuteExchangeInput {
  type: ExchangeType;
  cashAccountId: number;
  digitalAccountId: number;
  principalAmount: number;
  adminFee?: number;
  feeSettlement?: FeeSettlementMode;
  customerName?: string;
  customerPhone?: string;
  note?: string;
  userId?: string | null;
  clientTxId?: string;
}

export interface ExecuteExchangeResult {
  success: boolean;
  data?: {
    id: number;
    referenceNo: string;
    type: ExchangeType;
    principalAmount: number;
    fee: number;
    total: number;
    feeSettlement: FeeSettlementMode;
    cashAccount: { id: number; name: string; before: number; delta: number; after: number };
    digitalAccount: { id: number; name: string; before: number; delta: number; after: number };
    netAssetDelta: number;
    isBalanced: boolean;
    idempotentReplay?: boolean;
  };
  error?: { code: string; message: string };
}

export async function executeExchangeTransaction(input: ExecuteExchangeInput): Promise<ExecuteExchangeResult> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
  }

  const cashAccountId = Number(input.cashAccountId);
  const digitalAccountId = Number(input.digitalAccountId);
  const principal = Math.round(Number(input.principalAmount));

  if (!Number.isFinite(principal) || principal <= 0) {
    return {
      success: false,
      error: { code: "VALIDATION_ERROR", message: "Nominal transaksi harus lebih dari Rp 0" },
    };
  }

  if (cashAccountId === digitalAccountId) {
    return {
      success: false,
      error: {
        code: "SAME_ACCOUNT",
        message:
          "Rekening Kas Tunai dan Rekening Digital tidak boleh sama! Pilih atau buat rekening Kas Tunai tersendiri agar saldo tidak selisih.",
      },
    };
  }

  let adminFee = 0;
  if (input.adminFee !== undefined && input.adminFee !== null && !Number.isNaN(Number(input.adminFee))) {
    adminFee = Math.max(0, Math.round(Number(input.adminFee)));
  } else {
    adminFee = await computeExchangeFee(principal);
  }

  const settlement = computeExchangeSettlement(input.type, principal, adminFee, input.feeSettlement);

  if (input.type === "digital_to_cash" && settlement.feeSettlement === "deduct_cash" && principal <= adminFee) {
    return {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message:
          "Untuk Tarik Tunai metode potong kas, nominal pokok harus lebih besar dari biaya admin (atau pilih metode Admin Ditambah ke Transfer Digital).",
      },
    };
  }

  const db = await getDb();
  const tx = await db.transaction("write");

  try {
    const cached = await checkIdempotency<ExecuteExchangeResult>(tx, input.clientTxId);
    if (cached && cached.success && cached.data) {
      await tx.rollback();
      return { ...cached, data: { ...cached.data, idempotentReplay: true } };
    }

    const [cashRes, digitalRes] = await Promise.all([
      tx.execute({ sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1", args: [cashAccountId] }),
      tx.execute({ sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1", args: [digitalAccountId] }),
    ]);

    const cashRow = cashRes.rows[0];
    const digitalRow = digitalRes.rows[0];
    if (!cashRow || !digitalRow) {
      await tx.rollback();
      return { success: false, error: { code: "NOT_FOUND", message: "Rekening kas atau digital tidak ditemukan" } };
    }

    const cashBal = toNum(cashRow.balance);
    const digitalBal = toNum(digitalRow.balance);
    const cashName = toStr(cashRow.account_name);
    const digitalName = toStr(digitalRow.account_name);

    const newCashBal = cashBal + settlement.cashDelta;
    const newDigitalBal = digitalBal + settlement.digitalDelta;

    if (newDigitalBal < 0) {
      await tx.rollback();
      return {
        success: false,
        error: {
          code: "INSUFFICIENT_FUNDS",
          message: `Saldo digital ${digitalName} tidak cukup! (Tersedia Rp ${digitalBal.toLocaleString("id-ID")}, butuh Rp ${Math.abs(settlement.digitalDelta).toLocaleString("id-ID")})`,
        },
      };
    }

    if (newCashBal < 0) {
      await tx.rollback();
      return {
        success: false,
        error: {
          code: "INSUFFICIENT_FUNDS",
          message: `Saldo laci kas ${cashName} tidak cukup! (Tersedia Rp ${cashBal.toLocaleString("id-ID")}, butuh Rp ${Math.abs(settlement.cashDelta).toLocaleString("id-ID")})`,
        },
      };
    }

    let finalNote = (input.note || "").trim();
    if (input.customerName || input.customerPhone) {
      const custInfo = [input.customerName?.trim(), input.customerPhone?.trim()].filter(Boolean).join(" - ");
      finalNote = finalNote ? `[${custInfo}] ${finalNote}` : `[${custInfo}]`;
    }

    const refNo = `EX-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const now = new Date().toISOString();
    const wibToday = getWibDateString();

    const exInsert = await tx.execute({
      sql: `INSERT INTO exchange_transactions
            (reference_no, user_id, type, cash_account_id, digital_account_id, principal_amount, admin_fee, total_received, fee_settlement, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        refNo,
        input.userId ?? null,
        input.type,
        cashAccountId,
        digitalAccountId,
        principal,
        adminFee,
        settlement.totalReceived,
        settlement.feeSettlement,
        finalNote,
        now,
      ],
    });
    const exId = Number(exInsert.lastInsertRowid);

    // Update Cash Account & record mutation
    await tx.execute({
      sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
      args: [newCashBal, now, cashAccountId],
    });
    if (settlement.cashDelta !== 0) {
      await tx.execute({
        sql: `INSERT INTO account_mutations
              (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
              VALUES (?, ?, ?, ?, 'exchange', ?, ?, ?)`,
        args: [
          cashAccountId,
          settlement.cashDelta > 0 ? "in" : "out",
          Math.abs(settlement.cashDelta),
          newCashBal,
          exId,
          settlement.cashDelta > 0
            ? `Terima Tunai Beli ${digitalName} (${refNo})${adminFee > 0 ? ` +Untung Rp ${adminFee.toLocaleString("id-ID")}` : ""}`
            : `Penyerahan Tunai Tarik ${digitalName} (${refNo})${settlement.feeSettlement === "deduct_cash" && adminFee > 0 ? ` (Potong Admin Rp ${adminFee.toLocaleString("id-ID")})` : ""}`,
          now,
        ],
      });
    }

    // Update Digital Account & record mutation
    await tx.execute({
      sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
      args: [newDigitalBal, now, digitalAccountId],
    });
    if (settlement.digitalDelta !== 0) {
      await tx.execute({
        sql: `INSERT INTO account_mutations
              (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
              VALUES (?, ?, ?, ?, 'exchange', ?, ?, ?)`,
        args: [
          digitalAccountId,
          settlement.digitalDelta > 0 ? "in" : "out",
          Math.abs(settlement.digitalDelta),
          newDigitalBal,
          exId,
          settlement.digitalDelta > 0
            ? `Terima Saldo Digital Tarik Tunai (${refNo})`
            : `Transfer Saldo Digital ke Pelanggan (${refNo})`,
          now,
        ],
      });
    }

    // Record exact profit in incomes (WIB date)
    if (adminFee > 0) {
      await tx.execute({
        sql: "INSERT INTO incomes (date, amount, source_type, source_id, description, created_at) VALUES (?, ?, 'exchange_admin', ?, ?, ?)",
        args: [wibToday, adminFee, exId, `Laba admin ${input.type === "cash_to_digital" ? "beli saldo" : "tarik tunai"} ${digitalName} (${refNo})`, now],
      });
    }

    const result: ExecuteExchangeResult = {
      success: true,
      data: {
        id: exId,
        referenceNo: refNo,
        type: input.type,
        principalAmount: principal,
        fee: adminFee,
        total: settlement.totalReceived,
        feeSettlement: settlement.feeSettlement,
        cashAccount: {
          id: cashAccountId,
          name: cashName,
          before: cashBal,
          delta: settlement.cashDelta,
          after: newCashBal,
        },
        digitalAccount: {
          id: digitalAccountId,
          name: digitalName,
          before: digitalBal,
          delta: settlement.digitalDelta,
          after: newDigitalBal,
        },
        netAssetDelta: settlement.netAssetDelta,
        isBalanced: settlement.isBalanced,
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

export async function voidExchangeTransaction(
  id: number,
  reason: string,
  voidedBy: string
): Promise<{ success: boolean; message?: string; data?: { id: number; reference_no: string; note: string }; error?: { code: string; message: string } }> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
  }

  const trimmedReason = (reason || "").trim();
  if (!trimmedReason || trimmedReason.length < 3) {
    return {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Alasan pembatalan (VOID) wajib diisi minimal 3 karakter!",
      },
    };
  }

  const db = await getDb();
  const tx = await db.transaction("write");

  try {
    const exRes = await tx.execute({
      sql: `${EXCHANGE_JOIN_SELECT} WHERE e.id = ? LIMIT 1`,
      args: [id],
    });

    if (!exRes.rows[0]) {
      await tx.rollback();
      return { success: false, error: { code: "NOT_FOUND", message: "Transaksi tidak ditemukan" } };
    }

    const ex = mapExchangeRow(exRes.rows[0] as Record<string, unknown>);
    if (isVoidedNote(ex.note)) {
      await tx.rollback();
      return {
        success: false,
        error: {
          code: "ALREADY_VOIDED",
          message: "Transaksi ini sudah pernah dibatalkan (VOID) sebelumnya!",
        },
      };
    }

    if (!ex.cash_account || !ex.digital_account) {
      await tx.rollback();
      return {
        success: false,
        error: {
          code: "ACCOUNT_NOT_FOUND",
          message: "Rekening terkait transaksi ini sudah tidak ada atau tidak valid.",
        },
      };
    }

    // Reverse the EXACT mutations recorded for this exchange (guaranteed penny-accurate even for legacy rows!)
    const origMutsRes = await tx.execute({
      sql: "SELECT account_id, mutation_type, amount FROM account_mutations WHERE reference_type = 'exchange' AND reference_id = ? ORDER BY id ASC",
      args: [ex.id],
    });

    // Compute per-account net reversal delta
    const reversalByAccount = new Map<number, number>();
    if (origMutsRes.rows.length > 0 && ex.cash_account_id !== ex.digital_account_id) {
      for (const m of origMutsRes.rows) {
        const accId = toNum(m.account_id);
        const amt = toNum(m.amount);
        const isOrigIn = toStr(m.mutation_type) === "in";
        // Reversing an 'in' subtracts; reversing an 'out' adds
        reversalByAccount.set(accId, (reversalByAccount.get(accId) || 0) + (isOrigIn ? -amt : amt));
      }
    } else {
      const settlement = computeExchangeSettlement(ex.type, ex.principal_amount, ex.admin_fee, ex.fee_settlement);
      reversalByAccount.set(ex.cash_account_id, (reversalByAccount.get(ex.cash_account_id) || 0) - settlement.cashDelta);
      reversalByAccount.set(
        ex.digital_account_id,
        (reversalByAccount.get(ex.digital_account_id) || 0) - settlement.digitalDelta
      );
    }

    const now = new Date().toISOString();

    for (const [accId, delta] of reversalByAccount.entries()) {
      if (delta === 0) continue;
      const accRes = await tx.execute({
        sql: "SELECT id, account_name, balance FROM accounts WHERE id = ? LIMIT 1",
        args: [accId],
      });
      const accRow = accRes.rows[0];
      if (!accRow) continue;

      const curBal = toNum(accRow.balance);
      const nextBal = curBal + delta;
      if (nextBal < 0) {
        await tx.rollback();
        return {
          success: false,
          error: {
            code: "INSUFFICIENT_FUNDS",
            message: `Saldo ${toStr(accRow.account_name)} tidak cukup untuk membatalkan transaksi ini.`,
          },
        };
      }

      await tx.execute({
        sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
        args: [nextBal, now, accId],
      });
      await tx.execute({
        sql: `INSERT INTO account_mutations
              (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
              VALUES (?, ?, ?, ?, 'exchange_void', ?, ?, ?)`,
        args: [
          accId,
          delta > 0 ? "in" : "out",
          Math.abs(delta),
          nextBal,
          ex.id,
          `[VOID] Pembalikan Mutasi (${ex.reference_no}) - Alasan: ${trimmedReason}`,
          now,
        ],
      });
    }

    await tx.execute({
      sql: "DELETE FROM incomes WHERE source_type = 'exchange_admin' AND source_id = ?",
      args: [ex.id],
    });

    const voidTag = `[VOID: "${trimmedReason}" oleh ${voidedBy}]`;
    const finalNote = ex.note ? `${voidTag} ${ex.note}` : voidTag;

    await tx.execute({
      sql: "UPDATE exchange_transactions SET note = ? WHERE id = ?",
      args: [finalNote, ex.id],
    });

    await tx.commit();

    return {
      success: true,
      message: `Transaksi ${ex.reference_no} berhasil dibatalkan (VOID). Saldo kas, digital, dan laba telah dikembalikan persis seperti semula.`,
      data: { id: ex.id, reference_no: ex.reference_no, note: finalNote },
    };
  } catch (err) {
    await tx.rollback();
    return { success: false, error: formatDbError(err) };
  }
}

export interface ExecutePpobProfitInput {
  serviceName: string;
  profitAmount?: number | null;
  billAmount?: number | null;
  sellingPrice?: number | null;
  customerName?: string | null;
  accountId?: number | null; // Optional: null = Catat Laba Saja (tanpa ubah saldo rekening volatile!)
  branchId?: string;
  note?: string | null;
  clientTxId?: string;
}

export interface ExecutePpobProfitResult {
  success: boolean;
  data?: {
    id: number;
    referenceNo: string;
    serviceName: string;
    profitAmount: number;
    billAmount: number | null;
    sellingPrice: number | null;
    account?: { id: number; name: string; before: number; delta: number; after: number } | null;
    description: string;
    branchId: string;
    createdAt: string;
    idempotentReplay?: boolean;
  };
  error?: { code: string; message: string };
}

export async function executePpobProfitRecord(
  input: ExecutePpobProfitInput
): Promise<ExecutePpobProfitResult> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
  }

  const serviceName = (input.serviceName || "Bayar Tagihan / PPOB").trim();
  const billAmount =
    input.billAmount !== undefined && input.billAmount !== null && Number(input.billAmount) > 0
      ? Math.round(Number(input.billAmount))
      : null;
  const sellingPrice =
    input.sellingPrice !== undefined && input.sellingPrice !== null && Number(input.sellingPrice) > 0
      ? Math.round(Number(input.sellingPrice))
      : null;

  let profitAmount =
    input.profitAmount !== undefined && input.profitAmount !== null && Number.isFinite(Number(input.profitAmount))
      ? Math.round(Number(input.profitAmount))
      : 0;

  if (profitAmount <= 0 && billAmount !== null && sellingPrice !== null && sellingPrice > billAmount) {
    profitAmount = sellingPrice - billAmount;
  }

  if (!Number.isFinite(profitAmount) || profitAmount <= 0) {
    return {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Nominal untung PPOB/Tagihan harus lebih dari Rp 0 (atau pastikan Harga Jual > Nominal Tagihan).",
      },
    };
  }

  const branchId = (input.branchId || "all").trim() || "all";
  const accountId =
    input.accountId !== undefined && input.accountId !== null && Number(input.accountId) > 0
      ? Number(input.accountId)
      : null;

  const descParts = [`[PPOB] ${serviceName}`];
  if (input.customerName && input.customerName.trim()) {
    descParts.push(`a.n. ${input.customerName.trim()}`);
  }
  if (billAmount !== null && sellingPrice !== null) {
    descParts.push(`Tagihan Rp ${billAmount.toLocaleString("id-ID")} → Jual Rp ${sellingPrice.toLocaleString("id-ID")}`);
  } else if (billAmount !== null) {
    descParts.push(`Tagihan Rp ${billAmount.toLocaleString("id-ID")}`);
  }
  if (input.note && input.note.trim()) {
    descParts.push(input.note.trim());
  }
  const description = descParts.join(" • ");

  const db = await getDb();
  const tx = await db.transaction("write");
  try {
    const cached = await checkIdempotency<ExecutePpobProfitResult>(tx, input.clientTxId);
    if (cached && cached.success && cached.data) {
      await tx.rollback();
      return { ...cached, data: { ...cached.data, idempotentReplay: true } };
    }

    const now = new Date().toISOString();
    const wibToday = getWibDateString();

    let accountSummary: { id: number; name: string; before: number; delta: number; after: number } | null = null;
    let resolvedBranchId = branchId;

    const incInsert = await tx.execute({
      sql: `INSERT INTO incomes (date, amount, source_type, source_id, description, branch_id, created_at)
            VALUES (?, ?, 'ppob_profit', ?, ?, ?, ?)`,
      args: [wibToday, profitAmount, accountId, description, resolvedBranchId, now],
    });
    const incomeId = Number(incInsert.lastInsertRowid);

    if (accountId !== null) {
      const accRes = await tx.execute({
        sql: "SELECT id, account_name, balance, branch_id FROM accounts WHERE id = ? LIMIT 1",
        args: [accountId],
      });
      const accRow = accRes.rows[0];
      if (!accRow) {
        await tx.rollback();
        return { success: false, error: { code: "NOT_FOUND", message: "Rekening tujuan untung tidak ditemukan." } };
      }
      const before = toNum(accRow.balance);
      const after = before + profitAmount;
      const accName = toStr(accRow.account_name);
      const accBranch = toStr(accRow.branch_id, "all");
      if (resolvedBranchId === "all" && accBranch !== "all") {
        resolvedBranchId = accBranch;
        await tx.execute({ sql: "UPDATE incomes SET branch_id = ? WHERE id = ?", args: [resolvedBranchId, incomeId] });
      }

      await tx.execute({
        sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
        args: [after, now, accountId],
      });
      await tx.execute({
        sql: `INSERT INTO account_mutations
              (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
              VALUES (?, 'in', ?, ?, 'ppob_profit', ?, ?, ?)`,
        args: [accountId, profitAmount, after, incomeId, description, now],
      });

      accountSummary = { id: accountId, name: accName, before, delta: profitAmount, after };
    }

    const result: ExecutePpobProfitResult = {
      success: true,
      data: {
        id: incomeId,
        referenceNo: `PPOB-${incomeId}`,
        serviceName,
        profitAmount,
        billAmount,
        sellingPrice,
        account: accountSummary,
        description,
        branchId: resolvedBranchId,
        createdAt: now,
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

export async function voidPpobProfitRecord(
  incomeId: number,
  reason: string
): Promise<{ success: boolean; message?: string; error?: { code: string; message: string } }> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
  }
  const db = await getDb();
  const tx = await db.transaction("write");
  try {
    const res = await tx.execute({
      sql: "SELECT * FROM incomes WHERE id = ? AND source_type = 'ppob_profit' LIMIT 1",
      args: [incomeId],
    });
    const row = res.rows[0];
    if (!row) {
      await tx.rollback();
      return { success: false, error: { code: "NOT_FOUND", message: "Catatan untung PPOB tidak ditemukan atau sudah dibatalkan." } };
    }

    const amount = toNum(row.amount);
    const linkedAccountId = toNullableNum(row.source_id);
    const now = new Date().toISOString();

    if (linkedAccountId && linkedAccountId > 0) {
      const accRes = await tx.execute({
        sql: "SELECT id, balance FROM accounts WHERE id = ? LIMIT 1",
        args: [linkedAccountId],
      });
      if (accRes.rows[0]) {
        const curBal = toNum(accRes.rows[0].balance);
        if (curBal < amount) {
          await tx.rollback();
          return {
            success: false,
            error: { code: "INSUFFICIENT_FUNDS", message: "Saldo rekening tidak cukup untuk membalikkan untung PPOB ini." },
          };
        }
        const nextBal = curBal - amount;
        await tx.execute({
          sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
          args: [nextBal, now, linkedAccountId],
        });
        await tx.execute({
          sql: `INSERT INTO account_mutations
                (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
                VALUES (?, 'out', ?, ?, 'ppob_profit_void', ?, ?, ?)`,
          args: [linkedAccountId, amount, nextBal, incomeId, `[VOID PPOB-${incomeId}] ${reason}`, now],
        });
      }
    }

    await tx.execute({ sql: "DELETE FROM incomes WHERE id = ?", args: [incomeId] });
    await tx.commit();
    return { success: true, message: `Catatan untung PPOB-${incomeId} (Rp ${amount.toLocaleString("id-ID")}) berhasil dibatalkan.` };
  } catch (err) {
    await tx.rollback();
    return { success: false, error: formatDbError(err) };
  }
}

const EXCHANGE_JOIN_SELECT = `
  SELECT e.*,
         da.id AS da_id, da.account_name AS da_name, da.balance AS da_balance,
         da.image_url AS da_image_url, da.is_active AS da_is_active, da.branch_id AS da_branch_id,
         da.created_at AS da_created_at, da.updated_at AS da_updated_at,
         ca.id AS ca_id, ca.account_name AS ca_name, ca.balance AS ca_balance,
         ca.image_url AS ca_image_url, ca.is_active AS ca_is_active, ca.branch_id AS ca_branch_id,
         ca.created_at AS ca_created_at, ca.updated_at AS ca_updated_at
  FROM exchange_transactions e
  LEFT JOIN accounts da ON da.id = e.digital_account_id
  LEFT JOIN accounts ca ON ca.id = e.cash_account_id
`;

export const exchangesModule = new Elysia({ prefix: "/exchanges" })
  .get("/", async () => {
    try {
      if (!isDbConfigured()) return { success: false, data: [] };
      const db = await getDb();
      const res = await db.execute(`${EXCHANGE_JOIN_SELECT} ORDER BY e.created_at DESC, e.id DESC`);
      return {
        success: true,
        data: res.rows.map((r) => mapExchangeRow(r as Record<string, unknown>)),
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .get(
    "/calculate-fee",
    async ({ query }) => {
      try {
        const amount = Number(query.amount);
        if (!amount || amount <= 0) return { success: true, data: { fee: 0, total: 0 } };

        if (!isDbConfigured()) {
          let fee = 2000;
          if (amount >= 100000 && amount < 500000) fee = 3000;
          else if (amount >= 500000 && amount < 3000000) fee = 5000;
          else if (amount >= 3000000) fee = 10000;
          return { success: true, data: { fee, total: amount + fee } };
        }

        const fee = await computeExchangeFee(amount);
        return { success: true, data: { fee, total: amount + fee } };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      query: t.Object({
        amount: t.Numeric(),
      }),
    }
  )
  .post(
    "/",
    async ({ body }) => {
      return executeExchangeTransaction({
        type: body.type,
        cashAccountId: Number(body.cashAccountId),
        digitalAccountId: Number(body.digitalAccountId),
        principalAmount: Number(body.principalAmount),
        adminFee: body.adminFee !== undefined ? Number(body.adminFee) : undefined,
        feeSettlement: body.feeSettlement,
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        note: body.note,
        clientTxId: body.clientTxId,
      });
    },
    {
      body: ExchangeRequestSchema,
    }
  )
  .post(
    "/:id/void",
    async ({ params, body, headers }) => {
      const id = Number(params.id);
      const voidedBy = body.voidedBy || headers["x-user-name"] || "Kasir";
      return voidExchangeTransaction(id, body.reason, voidedBy);
    },
    {
      body: t.Object({
        reason: t.String(),
        voidedBy: t.Optional(t.String()),
        role: t.Optional(t.String()),
      }),
    }
  )
  .get("/ppob-profit", async ({ query }) => {
    try {
      if (!isDbConfigured()) return { success: true, data: [] };
      const branchId = String(query.branchId || "all");
      const limit = Math.min(Math.max(Number(query.limit) || 30, 5), 100);
      const db = await getDb();
      const res = await db.execute({
        sql: `SELECT i.*, a.account_name
              FROM incomes i
              LEFT JOIN accounts a ON a.id = i.source_id
              WHERE i.source_type = 'ppob_profit'
              ORDER BY i.created_at DESC, i.id DESC
              LIMIT ?`,
        args: [limit],
      });
      const rows = res.rows
        .map((r) => ({
          id: toNum(r.id),
          reference_no: `PPOB-${toNum(r.id)}`,
          date: toStr(r.date),
          amount: toNum(r.amount),
          description: toStr(r.description),
          branch_id: toStr(r.branch_id, "all"),
          account_id: toNullableNum(r.source_id),
          account_name: toNullableStr(r.account_name),
          created_at: toStr(r.created_at),
        }))
        .filter((r) => branchId === "all" || r.branch_id === branchId || r.branch_id === "all");

      return { success: true, data: rows };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .post(
    "/ppob-profit",
    async ({ body }) => {
      return executePpobProfitRecord({
        serviceName: body.serviceName,
        profitAmount: body.profitAmount,
        billAmount: body.billAmount,
        sellingPrice: body.sellingPrice,
        customerName: body.customerName,
        accountId: body.accountId ?? null,
        branchId: body.branchId,
        note: body.note,
        clientTxId: body.clientTxId,
      });
    },
    {
      body: t.Object({
        serviceName: t.String(),
        profitAmount: t.Optional(t.Nullable(t.Numeric())),
        billAmount: t.Optional(t.Nullable(t.Numeric())),
        sellingPrice: t.Optional(t.Nullable(t.Numeric())),
        customerName: t.Optional(t.Nullable(t.String())),
        accountId: t.Optional(t.Nullable(t.Numeric())),
        branchId: t.Optional(t.String()),
        note: t.Optional(t.Nullable(t.String())),
        clientTxId: t.Optional(t.String()),
      }),
    }
  )
  .post(
    "/ppob-profit/:id/void",
    async ({ params, body }) => {
      return voidPpobProfitRecord(Number(params.id), body.reason || "Dibatalkan kasir");
    },
    {
      body: t.Object({
        reason: t.Optional(t.String()),
      }),
    }
  );
