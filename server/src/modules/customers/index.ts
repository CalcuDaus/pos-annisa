import { Elysia, t } from "elysia";
import { getDb, isDbConfigured, toNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import type { CustomerRecord } from "../../types/models";

function mapCustomerRow(row: Record<string, unknown>): CustomerRecord {
  return {
    id: toNum(row.id),
    name: toStr(row.name),
    phone: toNullableStr(row.phone),
    email: toNullableStr(row.email),
    address: toNullableStr(row.address),
    created_at: toStr(row.created_at),
    updated_at: toStr(row.updated_at),
  };
}

export const customersModule = new Elysia({ prefix: "/customers" })
  .get("/", async () => {
    try {
      if (!isDbConfigured()) return { success: false, data: [] };
      const db = await getDb();
      const res = await db.execute("SELECT * FROM customers ORDER BY name ASC");
      return {
        success: true,
        data: res.rows.map((r) => mapCustomerRow(r as Record<string, unknown>)),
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
          sql: `INSERT INTO customers (name, phone, email, address, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)`,
          args: [
            body.name.trim(),
            body.phone ?? null,
            body.email ?? null,
            body.address ?? null,
            now,
            now,
          ],
        });
        const newId = Number(insertRes.lastInsertRowid);
        const created = await db.execute({
          sql: "SELECT * FROM customers WHERE id = ? LIMIT 1",
          args: [newId],
        });
        return {
          success: true,
          data: created.rows[0]
            ? mapCustomerRow(created.rows[0] as Record<string, unknown>)
            : { id: newId, ...body, created_at: now, updated_at: now },
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        name: t.String(),
        phone: t.Optional(t.String()),
        email: t.Optional(t.String()),
        address: t.Optional(t.String()),
      }),
    }
  );
