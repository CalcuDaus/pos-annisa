import { Elysia, t } from "elysia";
import { getDb, isDbConfigured, toNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import type { ExpenseRecord } from "../../types/models";

function mapExpenseRow(row: Record<string, unknown>): ExpenseRecord {
  return {
    id: toNum(row.id),
    date: toStr(row.date),
    amount: toNum(row.amount),
    category: toStr(row.category),
    description: toNullableStr(row.description),
    created_at: toStr(row.created_at),
  };
}

export const expensesModule = new Elysia({ prefix: "/expenses" })
  .get("/", async () => {
    try {
      if (!isDbConfigured()) return { success: false, data: [] };
      const db = await getDb();
      const res = await db.execute("SELECT * FROM expenses ORDER BY date DESC, id DESC");
      return {
        success: true,
        data: res.rows.map((r) => mapExpenseRow(r as Record<string, unknown>)),
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .post(
    "/",
    async ({ body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
        }
        const db = await getDb();
        const insertRes = await db.execute({
          sql: "INSERT INTO expenses (date, amount, category, description) VALUES (?, ?, ?, ?)",
          args: [body.date, Number(body.amount), body.category.trim(), body.description ?? null],
        });
        const newId = Number(insertRes.lastInsertRowid);
        const created = await db.execute({
          sql: "SELECT * FROM expenses WHERE id = ? LIMIT 1",
          args: [newId],
        });
        return {
          success: true,
          data: created.rows[0]
            ? mapExpenseRow(created.rows[0] as Record<string, unknown>)
            : { id: newId, ...body, amount: Number(body.amount) },
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        date: t.String(),
        amount: t.Numeric(),
        category: t.String(),
        description: t.Optional(t.String()),
      }),
    }
  );
