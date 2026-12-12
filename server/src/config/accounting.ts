import type { Client, Transaction } from "@libsql/client/http";
import { toNum, toStr } from "./db";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function getWibNow(): Date {
  return new Date(Date.now() + WIB_OFFSET_MS);
}

export function getWibDateString(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  return shifted.toISOString().slice(0, 10);
}

export function getWibRange(period: "today" | "yesterday" | "7d" | "30d" | "month" | "all"): {
  startIso: string;
  endIso: string;
  startDate: string;
  endDate: string;
  label: string;
} {
  const nowUtc = new Date();
  const wibNow = new Date(nowUtc.getTime() + WIB_OFFSET_MS);
  const year = wibNow.getUTCFullYear();
  const month = wibNow.getUTCMonth();
  const day = wibNow.getUTCDate();

  const startOfTodayUtcMs = Date.UTC(year, month, day, 0, 0, 0, 0) - WIB_OFFSET_MS;
  const endOfTodayUtcMs = Date.UTC(year, month, day, 23, 59, 59, 999) - WIB_OFFSET_MS;

  if (period === "today") {
    const start = new Date(startOfTodayUtcMs);
    const end = new Date(endOfTodayUtcMs);
    const d = getWibDateString(nowUtc);
    return { startIso: start.toISOString(), endIso: end.toISOString(), startDate: d, endDate: d, label: "Hari Ini" };
  }

  if (period === "yesterday") {
    const start = new Date(startOfTodayUtcMs - 24 * 60 * 60 * 1000);
    const end = new Date(startOfTodayUtcMs - 1);
    const d = getWibDateString(start);
    return { startIso: start.toISOString(), endIso: end.toISOString(), startDate: d, endDate: d, label: "Kemarin" };
  }

  if (period === "7d") {
    const start = new Date(startOfTodayUtcMs - 6 * 24 * 60 * 60 * 1000);
    const end = new Date(endOfTodayUtcMs);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      startDate: getWibDateString(start),
      endDate: getWibDateString(nowUtc),
      label: "7 Hari Terakhir",
    };
  }

  if (period === "month") {
    const start = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0) - WIB_OFFSET_MS);
    const end = new Date(endOfTodayUtcMs);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      startDate: getWibDateString(start),
      endDate: getWibDateString(nowUtc),
      label: "Bulan Ini",
    };
  }

  if (period === "all") {
    const start = new Date("2020-01-01T00:00:00.000Z");
    const end = new Date(endOfTodayUtcMs);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      startDate: "2020-01-01",
      endDate: getWibDateString(nowUtc),
      label: "Semua Waktu",
    };
  }

  // default 30d
  const start = new Date(startOfTodayUtcMs - 29 * 24 * 60 * 60 * 1000);
  const end = new Date(endOfTodayUtcMs);
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    startDate: getWibDateString(start),
    endDate: getWibDateString(nowUtc),
    label: "30 Hari Terakhir",
  };
}

export function isCashAccountName(name: string): boolean {
  const lower = (name || "").toLowerCase();
  return (
    lower.includes("kas") ||
    lower.includes("tunai") ||
    lower.includes("laci") ||
    lower.includes("cash") ||
    lower.includes("dompet fisik")
  );
}

export function isVoidedNote(note: string | null | undefined): boolean {
  const upper = (note || "").toUpperCase();
  return upper.includes("[VOID") || upper.includes("[BATAL");
}

export type FeeSettlementMode = "add_cash" | "deduct_cash" | "add_digital";

export interface ExchangeSettlementComputation {
  cashDelta: number; // positive = inflow to cash account, negative = outflow from cash account
  digitalDelta: number; // positive = inflow to digital account, negative = outflow from digital account
  totalReceived: number;
  feeSettlement: FeeSettlementMode;
  netAssetDelta: number; // MUST ALWAYS EQUAL adminFee (Zero-Selisih invariant)
  isBalanced: boolean;
}

/**
 * Deterministic double-entry calculator for agency exchange transactions.
 * Guarantees invariant: cashDelta + digitalDelta === adminFee (Selisih = Rp 0).
 */
export function computeExchangeSettlement(
  type: "cash_to_digital" | "digital_to_cash",
  principalAmount: number,
  adminFee: number,
  requestedSettlement?: FeeSettlementMode
): ExchangeSettlementComputation {
  const principal = Math.round(Number(principalAmount) || 0);
  const fee = Math.max(0, Math.round(Number(adminFee) || 0));

  if (type === "cash_to_digital") {
    // Customer pays cash (principal + fee), store transfers digital balance (-principal)
    const cashDelta = principal + fee;
    const digitalDelta = -principal;
    const netAssetDelta = cashDelta + digitalDelta;
    return {
      cashDelta,
      digitalDelta,
      totalReceived: principal + fee,
      feeSettlement: "add_cash",
      netAssetDelta,
      isBalanced: netAssetDelta === fee,
    };
  }

  // digital_to_cash (Customer withdraws cash by transferring digital balance to store)
  const mode: FeeSettlementMode =
    requestedSettlement === "add_digital" ? "add_digital" : "deduct_cash";

  if (mode === "add_digital") {
    // Customer transfers principal + fee to store's digital account, receives full principal in cash
    const digitalDelta = principal + fee;
    const cashDelta = -principal;
    const netAssetDelta = cashDelta + digitalDelta;
    return {
      cashDelta,
      digitalDelta,
      totalReceived: principal + fee,
      feeSettlement: "add_digital",
      netAssetDelta,
      isBalanced: netAssetDelta === fee,
    };
  }

  // deduct_cash: Customer transfers principal to store's digital account; admin fee deducted from cash handed out
  // (mathematically identical to customer receiving principal and handing back fee in cash)
  const digitalDelta = principal;
  const cashDelta = -(principal - fee);
  const netAssetDelta = cashDelta + digitalDelta;
  return {
    cashDelta,
    digitalDelta,
    totalReceived: principal,
    feeSettlement: "deduct_cash",
    netAssetDelta,
    isBalanced: netAssetDelta === fee,
  };
}

export async function checkIdempotency<T>(
  tx: Transaction | Client,
  clientTxId?: string | null
): Promise<T | null> {
  const key = (clientTxId || "").trim();
  if (!key) return null;
  const res = await tx.execute({
    sql: "SELECT response_json FROM idempotency_keys WHERE key = ? LIMIT 1",
    args: [key],
  });
  const raw = res.rows[0]?.response_json;
  if (!raw) return null;
  try {
    return JSON.parse(toStr(raw)) as T;
  } catch {
    return null;
  }
}

export async function saveIdempotency(
  tx: Transaction | Client,
  clientTxId: string | null | undefined,
  payload: unknown
): Promise<void> {
  const key = (clientTxId || "").trim();
  if (!key) return;
  await tx.execute({
    sql: "INSERT OR REPLACE INTO idempotency_keys (key, response_json, created_at) VALUES (?, ?, ?)",
    args: [key, JSON.stringify(payload), new Date().toISOString()],
  });
}

export async function computeAccountLedgerAudit(
  db: Client,
  accountIds?: number[]
): Promise<Map<number, { ledgerBalance: number; mutationCount: number }>> {
  const sql =
    accountIds && accountIds.length > 0
      ? `SELECT account_id,
                COUNT(*) AS mut_count,
                COALESCE(SUM(CASE WHEN mutation_type = 'in' THEN amount ELSE -amount END), 0) AS ledger_balance
         FROM account_mutations
         WHERE account_id IN (${accountIds.map(() => "?").join(", ")})
         GROUP BY account_id`
      : `SELECT account_id,
                COUNT(*) AS mut_count,
                COALESCE(SUM(CASE WHEN mutation_type = 'in' THEN amount ELSE -amount END), 0) AS ledger_balance
         FROM account_mutations
         GROUP BY account_id`;

  const res = await db.execute({
    sql,
    args: accountIds && accountIds.length > 0 ? accountIds : [],
  });

  const map = new Map<number, { ledgerBalance: number; mutationCount: number }>();
  for (const row of res.rows) {
    map.set(toNum(row.account_id), {
      ledgerBalance: toNum(row.ledger_balance),
      mutationCount: toNum(row.mut_count),
    });
  }
  return map;
}
