import { Elysia, t } from "elysia";
import { getDb, isDbConfigured, toNum, toNullableNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import { checkIdempotency, getWibDateString, saveIdempotency } from "../../config/accounting";
import type { ExpenseRecord } from "../../types/models";

function mapExpenseRow(row: Record<string, unknown>): ExpenseRecord {
  return {
    id: toNum(row.id),
    date: toStr(row.date),
    amount: toNum(row.amount),
    category: toStr(row.category),
    description: toNullableStr(row.description),
    account_id: toNullableNum(row.account_id),
    account_name: toNullableStr(row.account_name),
    branch_id: toStr(row.branch_id, "all"),
    created_at: toStr(row.created_at),
  };
}

export interface ExecuteExpenseInput {
  date?: string;
  amount: number;
  category: string;
  description?: string;
  accountId?: number | null;
  branchId?: string;
  clientTxId?: string;
}

export interface ExecuteExpenseResult {
  success: boolean;
  data?: ExpenseRecord & {
    accountBefore?: number;
    accountAfter?: number;
    idempotentReplay?: boolean;
  };
  error?: { code: string; message: string };
}

export async function executeExpenseTransaction(input: ExecuteExpenseInput): Promise<ExecuteExpenseResult> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
  }

  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false, error: { code: "VALIDATION_ERROR", message: "Nominal pengeluaran harus lebih dari Rp 0" } };
  }

  const category = (input.category || "Operasional Toko").trim();
  const description = (input.description || "").trim() || null;
  const dateStr = (input.date || "").trim() || getWibDateString();
  const accountId = input.accountId ? Number(input.accountId) : null;
  let branchId = input.branchId || "all";

  const db = await getDb();
  const tx = await db.transaction("write");

  try {
    const cached = await checkIdempotency<ExecuteExpenseResult>(tx, input.clientTxId);
    if (cached && cached.success && cached.data) {
      await tx.rollback();
      return { ...cached, data: { ...cached.data, idempotentReplay: true } };
    }

    let accountName: string | null = null;
    let accountBefore: number | undefined;
    let accountAfter: number | undefined;

    if (accountId) {
      const accRes = await tx.execute({
        sql: "SELECT id, account_name, balance, branch_id FROM accounts WHERE id = ? LIMIT 1",
        args: [accountId],
      });
      const accRow = accRes.rows[0];
      if (!accRow) {
        await tx.rollback();
        return { success: false, error: { code: "NOT_FOUND", message: "Rekening sumber pengeluaran tidak ditemukan" } };
      }

      accountName = toStr(accRow.account_name);
      accountBefore = toNum(accRow.balance);
      if (branchId === "all") {
        branchId = toStr(accRow.branch_id, "all");
      }
      if (accountBefore < amount) {
        await tx.rollback();
        return {
          success: false,
          error: {
            code: "INSUFFICIENT_FUNDS",
            message: `Saldo ${accountName} tidak cukup untuk pengeluaran ini (tersedia Rp ${accountBefore.toLocaleString("id-ID")}, butuh Rp ${amount.toLocaleString("id-ID")})`,
          },
        };
      }
      accountAfter = accountBefore - amount;
    }

    const now = new Date().toISOString();
    const insertRes = await tx.execute({
      sql: "INSERT INTO expenses (date, amount, category, description, account_id, branch_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      args: [dateStr, amount, category, description, accountId, branchId, now],
    });
    const newId = Number(insertRes.lastInsertRowid);

    if (accountId && accountAfter !== undefined) {
      await tx.execute({
        sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
        args: [accountAfter, now, accountId],
      });
      await tx.execute({
        sql: `INSERT INTO account_mutations
              (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
              VALUES (?, 'out', ?, ?, 'expense', ?, ?, ?)`,
        args: [
          accountId,
          amount,
          accountAfter,
          newId,
          `Pengeluaran [${category}]${description ? `: ${description}` : ""}`,
          now,
        ],
      });
    }

    const result: ExecuteExpenseResult = {
      success: true,
      data: {
        id: newId,
        date: dateStr,
        amount,
        category,
        description,
        account_id: accountId,
        account_name: accountName,
        branch_id: branchId,
        created_at: now,
        accountBefore,
        accountAfter,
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

export async function voidExpenseTransaction(
  id: number,
  reason = "Dibatalkan melalui kasir"
): Promise<{ success: boolean; message?: string; error?: { code: string; message: string } }> {
  if (!isDbConfigured()) {
    return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
  }

  const db = await getDb();
  const tx = await db.transaction("write");
  try {
    const expRes = await tx.execute({
      sql: "SELECT * FROM expenses WHERE id = ? LIMIT 1",
      args: [id],
    });
    const exp = expRes.rows[0];
    if (!exp) {
      await tx.rollback();
      return { success: false, error: { code: "NOT_FOUND", message: "Data pengeluaran tidak ditemukan" } };
    }

    const accountId = toNullableNum(exp.account_id);
    const amount = toNum(exp.amount);
    const now = new Date().toISOString();

    if (accountId && amount > 0) {
      const accRes = await tx.execute({
        sql: "SELECT id, balance FROM accounts WHERE id = ? LIMIT 1",
        args: [accountId],
      });
      if (accRes.rows[0]) {
        const nextBal = toNum(accRes.rows[0].balance) + amount;
        await tx.execute({
          sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
          args: [nextBal, now, accountId],
        });
        await tx.execute({
          sql: `INSERT INTO account_mutations
                (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at)
                VALUES (?, 'in', ?, ?, 'expense_void', ?, ?, ?)`,
          args: [accountId, amount, nextBal, id, `[VOID] Pengembalian Pengeluaran #${id} (${reason})`, now],
        });
      }
    }

    await tx.execute({ sql: "DELETE FROM expenses WHERE id = ?", args: [id] });
    await tx.commit();
    return {
      success: true,
      message: accountId
        ? "Pengeluaran dibatalkan dan saldo rekening telah dikembalikan."
        : "Pengeluaran berhasil dihapus.",
    };
  } catch (err) {
    await tx.rollback();
    return { success: false, error: formatDbError(err) };
  }
}

export const expensesModule = new Elysia({ prefix: "/expenses" })
  .get("/", async ({ query }) => {
    try {
      if (!isDbConfigured()) return { success: false, data: [] };
      const db = await getDb();
      const branchId = query.branchId || "all";
      const res = await db.execute(
        `SELECT e.*, a.account_name AS account_name
         FROM expenses e
         LEFT JOIN accounts a ON a.id = e.account_id
         ORDER BY e.date DESC, e.id DESC`
      );
      let rows = res.rows.map((r) => mapExpenseRow(r as Record<string, unknown>));
      if (branchId !== "all") {
        rows = rows.filter((r) => !r.branch_id || r.branch_id === "all" || r.branch_id === branchId);
      }
      return { success: true, data: rows };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .post(
    "/",
    async ({ body }) => {
      return executeExpenseTransaction({
        date: body.date,
        amount: Number(body.amount),
        category: body.category,
        description: body.description,
        accountId: body.accountId ? Number(body.accountId) : null,
        branchId: body.branchId,
        clientTxId: body.clientTxId,
      });
    },
    {
      body: t.Object({
        date: t.Optional(t.String()),
        amount: t.Numeric(),
        category: t.String(),
        description: t.Optional(t.String()),
        accountId: t.Optional(t.Numeric()),
        branchId: t.Optional(t.String()),
        clientTxId: t.Optional(t.String()),
      }),
    }
  )
  .post(
    "/:id/void",
    async ({ params, body }) => {
      return voidExpenseTransaction(Number(params.id), body?.reason || "Dibatalkan oleh pengguna");
    },
    {
      body: t.Optional(t.Object({ reason: t.Optional(t.String()) })),
    }
  );
