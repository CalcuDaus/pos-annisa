import { Elysia, t } from "elysia";
import { getDb, isDbConfigured, toNum, toNullableNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import type { DebtRecord } from "../../types/models";

function mapDebtRow(row: Record<string, unknown>): DebtRecord {
  return {
    id: toNum(row.id),
    customer_id: toNum(row.customer_id),
    sale_id: toNullableNum(row.sale_id),
    amount: toNum(row.amount),
    note: toNullableStr(row.note),
    created_at: toStr(row.created_at),
    updated_at: toStr(row.updated_at),
    customer: row.cust_id
      ? {
          id: toNum(row.cust_id),
          name: toStr(row.cust_name),
          phone: toNullableStr(row.cust_phone),
          email: toNullableStr(row.cust_email),
          address: toNullableStr(row.cust_address),
          created_at: toStr(row.cust_created_at),
          updated_at: toStr(row.cust_updated_at),
        }
      : null,
  };
}

export const debtsModule = new Elysia({ prefix: "/debts" })
  .get("/", async () => {
    try {
      if (!isDbConfigured()) return { success: false, data: [] };
      const db = await getDb();
      const res = await db.execute(
        `SELECT d.*,
                c.id AS cust_id, c.name AS cust_name, c.phone AS cust_phone,
                c.email AS cust_email, c.address AS cust_address,
                c.created_at AS cust_created_at, c.updated_at AS cust_updated_at
         FROM debts d
         LEFT JOIN customers c ON c.id = d.customer_id
         ORDER BY d.created_at DESC, d.id DESC`
      );
      return {
        success: true,
        data: res.rows.map((r) => mapDebtRow(r as Record<string, unknown>)),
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
        const now = new Date().toISOString();
        const insertRes = await db.execute({
          sql: "INSERT INTO debts (customer_id, amount, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
          args: [Number(body.customer_id), Number(body.amount), body.note ?? null, now, now],
        });
        const newId = Number(insertRes.lastInsertRowid);
        const created = await db.execute({
          sql: "SELECT * FROM debts WHERE id = ? LIMIT 1",
          args: [newId],
        });
        const row = created.rows[0] as Record<string, unknown> | undefined;
        return {
          success: true,
          data: row ? mapDebtRow(row) : { id: newId, ...body, amount: Number(body.amount) },
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        customer_id: t.Numeric(),
        amount: t.Numeric(),
        note: t.Optional(t.String()),
      }),
    }
  )
  .post(
    "/:id/add-amount",
    async ({ params, body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
        }
        const db = await getDb();
        const id = Number(params.id);
        const existing = await db.execute({
          sql: "SELECT * FROM debts WHERE id = ? LIMIT 1",
          args: [id],
        });
        const debt = existing.rows[0];
        if (!debt) {
          return { success: false, error: { code: "NOT_FOUND", message: "Data hutang tidak ditemukan" } };
        }

        const newAmount = toNum(debt.amount) + Number(body.amount);
        const now = new Date().toISOString();
        await db.execute({
          sql: "UPDATE debts SET amount = ?, updated_at = ? WHERE id = ?",
          args: [newAmount, now, id],
        });

        const updated = await db.execute({
          sql: "SELECT * FROM debts WHERE id = ? LIMIT 1",
          args: [id],
        });
        return {
          success: true,
          data: updated.rows[0] ? mapDebtRow(updated.rows[0] as Record<string, unknown>) : null,
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({ amount: t.Numeric() }),
    }
  )
  .post("/:id/payoff", async ({ params }) => {
    try {
      if (!isDbConfigured()) {
        return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
      }
      const db = await getDb();
      const id = Number(params.id);
      const now = new Date().toISOString();
      await db.execute({
        sql: "UPDATE debts SET amount = 0, updated_at = ? WHERE id = ?",
        args: [now, id],
      });
      const updated = await db.execute({
        sql: "SELECT * FROM debts WHERE id = ? LIMIT 1",
        args: [id],
      });
      if (!updated.rows[0]) {
        return { success: false, error: { code: "NOT_FOUND", message: "Data hutang tidak ditemukan" } };
      }
      return {
        success: true,
        data: mapDebtRow(updated.rows[0] as Record<string, unknown>),
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  });
