import { Elysia, t } from "elysia";
import type { InStatement } from "@libsql/client/http";
import {
  getDb,
  isDbConfigured,
  toNum,
  toNullableNum,
  toStr,
  toNullableStr,
  formatDbError,
} from "../../config/db";
import type { ProductRecord } from "../../types/models";
import { getBranchStocks } from "../branches";

function mapProductRow(row: Record<string, unknown>): ProductRecord {
  return {
    id: toNum(row.id),
    category_id: toNullableNum(row.category_id),
    name: toStr(row.name),
    product_code: toStr(row.product_code),
    barcode: toStr(row.barcode),
    cost_price: toNum(row.cost_price),
    price: toNum(row.price),
    stock: toNum(row.stock),
    image_url: toNullableStr(row.image_url),
    description: toNullableStr(row.description),
    created_at: toStr(row.created_at),
    updated_at: toStr(row.updated_at),
    category: row.cat_id
      ? {
          id: toNum(row.cat_id),
          name: toStr(row.cat_name),
          created_at: toStr(row.cat_created_at),
        }
      : null,
  };
}

export const productsModule = new Elysia({ prefix: "/products" })
  .get("/", async ({ query }) => {
    try {
      if (!isDbConfigured()) {
        return {
          success: false,
          error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" },
        };
      }

      const db = await getDb();
      const [prodRes, branchStocks] = await Promise.all([
        db.execute(
          `SELECT p.*, c.id AS cat_id, c.name AS cat_name, c.created_at AS cat_created_at
           FROM products p
           LEFT JOIN categories c ON c.id = p.category_id
           ORDER BY p.name ASC`
        ),
        getBranchStocks(),
      ]);

      const initStatements: InStatement[] = [];
      const now = new Date().toISOString();
      const requestedBranchId = typeof query.branchId === "string" ? query.branchId : undefined;

      const enriched = prodRes.rows.map((raw) => {
        const p = mapProductRow(raw as Record<string, unknown>);
        let bStocks = branchStocks[String(p.id)];
        if (!bStocks || Object.keys(bStocks).length === 0) {
          const s1 = Math.ceil(p.stock * 0.6);
          const s2 = Math.max(0, p.stock - s1);
          bStocks = { "cabang-1": s1, "cabang-2": s2 };
          branchStocks[String(p.id)] = bStocks;
          initStatements.push(
            {
              sql: `INSERT OR IGNORE INTO branch_stocks (product_id, branch_id, stock, updated_at)
                    VALUES (?, 'cabang-1', ?, ?)`,
              args: [p.id, s1, now],
            },
            {
              sql: `INSERT OR IGNORE INTO branch_stocks (product_id, branch_id, stock, updated_at)
                    VALUES (?, 'cabang-2', ?, ?)`,
              args: [p.id, s2, now],
            }
          );
        }

        const stockBranch1 = bStocks["cabang-1"] ?? 0;
        const stockBranch2 = bStocks["cabang-2"] ?? 0;
        const totalBranchStock = Object.values(bStocks).reduce((acc, v) => acc + v, 0);

        let displayStock = totalBranchStock;
        if (requestedBranchId && requestedBranchId !== "all") {
          displayStock = bStocks[requestedBranchId] ?? 0;
        }

        return {
          ...p,
          stock: displayStock,
          total_stock: totalBranchStock,
          stock_branch_1: stockBranch1,
          stock_branch_2: stockBranch2,
          branch_stocks: bStocks,
        };
      });

      if (initStatements.length > 0) {
        await db.batch(initStatements, "write").catch(() => {
          // Ignore if cabang-1/cabang-2 was renamed or deleted
        });
      }

      return { success: true, data: enriched };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .get("/categories", async () => {
    try {
      if (!isDbConfigured()) return { success: false, data: [] };
      const db = await getDb();
      const res = await db.execute("SELECT * FROM categories ORDER BY name ASC");
      return {
        success: true,
        data: res.rows.map((r) => ({
          id: toNum(r.id),
          name: toStr(r.name),
          created_at: toStr(r.created_at),
        })),
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .get(
    "/lookup",
    async ({ query }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "NOT_FOUND", message: "Database unconfigured" } };
        }
        const barcode = query.barcode;
        if (!barcode) {
          return { success: false, error: { code: "BAD_REQUEST", message: "Barcode diperlukan" } };
        }

        const db = await getDb();
        const res = await db.execute({
          sql: `SELECT p.*, c.id AS cat_id, c.name AS cat_name, c.created_at AS cat_created_at
                FROM products p
                LEFT JOIN categories c ON c.id = p.category_id
                WHERE p.barcode = ? OR p.product_code = ?
                LIMIT 1`,
          args: [barcode, barcode],
        });

        if (!res.rows[0]) {
          return { success: false, error: { code: "NOT_FOUND", message: "Produk tidak ditemukan" } };
        }
        return { success: true, data: mapProductRow(res.rows[0] as Record<string, unknown>) };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      query: t.Object({
        barcode: t.String(),
      }),
    }
  )
  .post(
    "/",
    async ({ body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
        }
        const db = await getDb();
        const now = new Date().toISOString();
        const stock = Number(body.stock);

        const insertRes = await db.execute({
          sql: `INSERT INTO products
                (name, product_code, barcode, category_id, cost_price, price, stock, description, image_url, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            body.name.trim(),
            body.product_code.trim(),
            body.barcode.trim(),
            Number(body.category_id),
            Number(body.cost_price),
            Number(body.price),
            stock,
            body.description ?? null,
            body.image_url ?? null,
            now,
            now,
          ],
        });

        const newId = Number(insertRes.lastInsertRowid);

        if (stock > 0) {
          await db.execute({
            sql: "INSERT INTO inventory_logs (product_id, change_type, quantity, note) VALUES (?, 'add', ?, ?)",
            args: [newId, stock, "Stok awal produk baru"],
          });
        }

        const created = await db.execute({
          sql: "SELECT * FROM products WHERE id = ? LIMIT 1",
          args: [newId],
        });
        return {
          success: true,
          data: created.rows[0] ? mapProductRow(created.rows[0] as Record<string, unknown>) : { id: newId, ...body },
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        name: t.String(),
        product_code: t.String(),
        barcode: t.String(),
        category_id: t.Numeric(),
        cost_price: t.Numeric(),
        price: t.Numeric(),
        stock: t.Numeric(),
        description: t.Optional(t.String()),
        image_url: t.Optional(t.String()),
      }),
    }
  )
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
          sql: "SELECT * FROM products WHERE id = ? LIMIT 1",
          args: [id],
        });
        if (!existingRes.rows[0]) {
          return { success: false, error: { code: "NOT_FOUND", message: "Produk tidak ditemukan" } };
        }

        const current = mapProductRow(existingRes.rows[0] as Record<string, unknown>);
        const now = new Date().toISOString();

        await db.execute({
          sql: `UPDATE products
                SET name = ?, product_code = ?, barcode = ?, category_id = ?,
                    cost_price = ?, price = ?, stock = ?, description = ?, image_url = ?, updated_at = ?
                WHERE id = ?`,
          args: [
            body.name !== undefined ? body.name.trim() : current.name,
            body.product_code !== undefined ? body.product_code.trim() : current.product_code,
            body.barcode !== undefined ? body.barcode.trim() : current.barcode,
            body.category_id !== undefined ? Number(body.category_id) : current.category_id,
            body.cost_price !== undefined ? Number(body.cost_price) : current.cost_price,
            body.price !== undefined ? Number(body.price) : current.price,
            body.stock !== undefined ? Number(body.stock) : current.stock,
            body.description !== undefined ? body.description : current.description,
            body.image_url !== undefined ? body.image_url : current.image_url,
            now,
            id,
          ],
        });

        const updated = await db.execute({
          sql: "SELECT * FROM products WHERE id = ? LIMIT 1",
          args: [id],
        });
        return {
          success: true,
          data: updated.rows[0] ? mapProductRow(updated.rows[0] as Record<string, unknown>) : null,
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        name: t.Optional(t.String()),
        product_code: t.Optional(t.String()),
        barcode: t.Optional(t.String()),
        category_id: t.Optional(t.Numeric()),
        cost_price: t.Optional(t.Numeric()),
        price: t.Optional(t.Numeric()),
        stock: t.Optional(t.Numeric()),
        description: t.Optional(t.String()),
        image_url: t.Optional(t.String()),
      }),
    }
  )
  .delete("/:id", async ({ params }) => {
    try {
      if (!isDbConfigured()) {
        return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
      }
      const db = await getDb();
      await db.execute({
        sql: "DELETE FROM products WHERE id = ?",
        args: [Number(params.id)],
      });
      return { success: true, message: "Produk berhasil dihapus" };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  });
