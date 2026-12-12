import { Elysia, t } from "elysia";
import { getDb, isDbConfigured, toNum, toStr, formatDbError } from "../../config/db";

export const categoriesModule = new Elysia({ prefix: "/categories" })
  .get("/", async () => {
    try {
      if (!isDbConfigured()) {
        return { success: false, data: [] };
      }

      const db = await getDb();
      const res = await db.execute(
        `SELECT c.id, c.name, c.created_at, COUNT(p.id) AS product_count
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id
         GROUP BY c.id
         ORDER BY c.name ASC`
      );

      const formatted = res.rows.map((row) => ({
        id: toNum(row.id),
        name: toStr(row.name),
        created_at: toStr(row.created_at),
        product_count: toNum(row.product_count),
      }));

      return { success: true, data: formatted };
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
        const name = body.name.trim();
        const insertRes = await db.execute({
          sql: "INSERT INTO categories (name) VALUES (?)",
          args: [name],
        });
        const newId = Number(insertRes.lastInsertRowid);
        const created = await db.execute({
          sql: "SELECT * FROM categories WHERE id = ? LIMIT 1",
          args: [newId],
        });
        const row = created.rows[0];
        return {
          success: true,
          data: row
            ? {
                id: toNum(row.id),
                name: toStr(row.name),
                created_at: toStr(row.created_at),
              }
            : { id: newId, name, created_at: new Date().toISOString() },
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        name: t.String(),
      }),
    }
  )
  .put(
    "/:id",
    async ({ params, body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
        }

        const db = await getDb();
        const id = Number(params.id);
        const name = body.name.trim();
        await db.execute({
          sql: "UPDATE categories SET name = ? WHERE id = ?",
          args: [name, id],
        });

        const updated = await db.execute({
          sql: "SELECT * FROM categories WHERE id = ? LIMIT 1",
          args: [id],
        });
        const row = updated.rows[0];
        if (!row) {
          return { success: false, error: { code: "NOT_FOUND", message: "Kategori tidak ditemukan" } };
        }
        return {
          success: true,
          data: {
            id: toNum(row.id),
            name: toStr(row.name),
            created_at: toStr(row.created_at),
          },
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        name: t.String(),
      }),
    }
  )
  .delete("/:id", async ({ params }) => {
    try {
      if (!isDbConfigured()) {
        return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
      }

      const db = await getDb();
      const id = Number(params.id);

      const countRes = await db.execute({
        sql: "SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?",
        args: [id],
      });
      const count = toNum(countRes.rows[0]?.cnt);

      if (count > 0) {
        return {
          success: false,
          error: {
            code: "HAS_PRODUCTS",
            message: `Kategori tidak dapat dihapus karena masih digunakan oleh ${count} produk.`,
          },
        };
      }

      await db.execute({
        sql: "DELETE FROM categories WHERE id = ?",
        args: [id],
      });

      return { success: true, message: "Kategori berhasil dihapus" };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  });
