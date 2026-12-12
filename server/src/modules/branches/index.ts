import { Elysia, t } from "elysia";
import {
  getDb,
  isDbConfigured,
  toBool,
  toNum,
  toStr,
  toNullableStr,
  formatDbError,
} from "../../config/db";
import type { BranchRecord } from "../../types/models";

function mapBranchRow(row: Record<string, unknown>): BranchRecord {
  return {
    id: toStr(row.id),
    name: toStr(row.name),
    code: toStr(row.code),
    address: toStr(row.address),
    phone: toStr(row.phone),
    is_active: toBool(row.is_active),
    created_at: toStr(row.created_at),
    updated_at: toStr(row.updated_at),
  };
}

export async function getBranches(): Promise<BranchRecord[]> {
  const db = await getDb();
  const res = await db.execute("SELECT * FROM branches ORDER BY id ASC");
  return res.rows.map((r) => mapBranchRow(r as Record<string, unknown>));
}

export async function getAccountBranches(): Promise<Record<string, string>> {
  const db = await getDb();
  const res = await db.execute("SELECT id, branch_id FROM accounts");
  const map: Record<string, string> = {};
  for (const row of res.rows) {
    map[String(toNum(row.id))] = toStr(row.branch_id, "all");
  }
  return map;
}

export async function getBranchStocks(): Promise<Record<string, Record<string, number>>> {
  const db = await getDb();
  const res = await db.execute("SELECT product_id, branch_id, stock FROM branch_stocks");
  const map: Record<string, Record<string, number>> = {};
  for (const row of res.rows) {
    const prodKey = String(toNum(row.product_id));
    const branchId = toStr(row.branch_id);
    if (!map[prodKey]) {
      map[prodKey] = {};
    }
    map[prodKey][branchId] = toNum(row.stock);
  }
  return map;
}

export async function upsertBranchStock(
  productId: number,
  branchId: string,
  stock: number
): Promise<Record<string, number>> {
  const db = await getDb();
  const safeStock = Math.max(0, Math.floor(stock));
  const now = new Date().toISOString();

  await db.execute({
    sql: `INSERT INTO branch_stocks (product_id, branch_id, stock, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT (product_id, branch_id)
          DO UPDATE SET stock = excluded.stock, updated_at = excluded.updated_at`,
    args: [productId, branchId, safeStock, now],
  });

  const rows = await db.execute({
    sql: "SELECT branch_id, stock FROM branch_stocks WHERE product_id = ?",
    args: [productId],
  });

  const result: Record<string, number> = {};
  let totalStock = 0;
  for (const row of rows.rows) {
    const s = toNum(row.stock);
    result[toStr(row.branch_id)] = s;
    totalStock += s;
  }

  await db.execute({
    sql: "UPDATE products SET stock = ?, updated_at = ? WHERE id = ?",
    args: [totalStock, now, productId],
  });

  return result;
}

export const branchesModule = new Elysia({ prefix: "/branches" })
  .get("/", async () => {
    try {
      if (!isDbConfigured()) return { success: false, data: [] };
      const branches = await getBranches();
      return { success: true, data: branches };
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
        const existing = await getBranches();
        let idx = existing.length + 1;
        let newId = `cabang-${idx}`;
        const existingIds = new Set(existing.map((b) => b.id));
        while (existingIds.has(newId)) {
          idx += 1;
          newId = `cabang-${idx}`;
        }

        const now = new Date().toISOString();
        const code = body.code || `TKO-0${idx}`;
        const address = body.address || "";
        const phone = body.phone || "";

        await db.execute({
          sql: `INSERT INTO branches (id, name, code, address, phone, is_active, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
          args: [newId, body.name, code, address, phone, now, now],
        });

        const newBranch: BranchRecord = {
          id: newId,
          name: body.name,
          code,
          address,
          phone,
          is_active: true,
          created_at: now,
          updated_at: now,
        };

        return { success: true, data: newBranch, message: "Cabang baru berhasil ditambahkan" };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        name: t.String(),
        code: t.Optional(t.String()),
        address: t.Optional(t.String()),
        phone: t.Optional(t.String()),
      }),
    }
  )
  .get("/account-mappings", async () => {
    try {
      if (!isDbConfigured()) {
        return { success: true, data: [], meta: { mappings: {}, branches: [] } };
      }
      const db = await getDb();
      const [branches, accRes] = await Promise.all([
        getBranches(),
        db.execute("SELECT * FROM accounts ORDER BY id ASC"),
      ]);

      const mappings: Record<string, string> = {};
      const accounts = accRes.rows.map((row) => {
        const id = toNum(row.id);
        const accountName = toStr(row.account_name);
        const bId = toStr(row.branch_id, "all");
        mappings[String(id)] = bId;

        let bName = "Tergabung (Semua Cabang)";
        if (bId !== "all") {
          const bObj = branches.find((b) => b.id === bId);
          if (bObj) bName = bObj.name;
        }

        return {
          id,
          account_name: accountName,
          name: accountName,
          balance: toNum(row.balance),
          image_url: toNullableStr(row.image_url),
          is_active: toBool(row.is_active),
          created_at: toStr(row.created_at),
          updated_at: toStr(row.updated_at),
          type: accountName.toLowerCase().includes("kas") ? "cash" : "bank",
          branch_id: bId,
          branch_name: bName,
        };
      });

      return { success: true, data: accounts, meta: { mappings, branches } };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .put(
    "/account-mappings/:id",
    async ({ params, body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
        }
        const db = await getDb();
        const accountId = Number(params.id);
        await db.execute({
          sql: "UPDATE accounts SET branch_id = ?, updated_at = ? WHERE id = ?",
          args: [body.branch_id, new Date().toISOString(), accountId],
        });

        const map = await getAccountBranches();
        return { success: true, data: map, message: "Pengaturan cabang rekening diperbarui" };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        branch_id: t.String(),
      }),
    }
  )
  .get("/stocks", async () => {
    try {
      if (!isDbConfigured()) return { success: true, data: {} };
      const stocks = await getBranchStocks();
      return { success: true, data: stocks };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .put(
    "/stocks/:productId",
    async ({ params, body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
        }
        const productId = Number(params.productId);
        const updated = await upsertBranchStock(productId, body.branch_id, Number(body.stock));
        return { success: true, data: updated, message: "Stok cabang diperbarui" };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        branch_id: t.String(),
        stock: t.Numeric(),
      }),
    }
  )
  .get("/:id", async ({ params }) => {
    try {
      const db = await getDb();
      const res = await db.execute({
        sql: "SELECT * FROM branches WHERE id = ? LIMIT 1",
        args: [params.id],
      });
      if (!res.rows[0]) {
        return { success: false, error: { code: "NOT_FOUND", message: "Cabang tidak ditemukan" } };
      }
      return { success: true, data: mapBranchRow(res.rows[0] as Record<string, unknown>) };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .put(
    "/:id",
    async ({ params, body }) => {
      try {
        const db = await getDb();
        const existingRes = await db.execute({
          sql: "SELECT * FROM branches WHERE id = ? LIMIT 1",
          args: [params.id],
        });
        if (!existingRes.rows[0]) {
          return { success: false, error: { code: "NOT_FOUND", message: "Cabang tidak ditemukan" } };
        }

        const current = mapBranchRow(existingRes.rows[0] as Record<string, unknown>);
        const now = new Date().toISOString();
        const nextName = body.name ?? current.name;
        const nextCode = body.code ?? current.code;
        const nextAddress = body.address ?? current.address;
        const nextPhone = body.phone ?? current.phone;
        const nextActive = body.is_active !== undefined ? body.is_active : current.is_active;

        await db.execute({
          sql: `UPDATE branches
                SET name = ?, code = ?, address = ?, phone = ?, is_active = ?, updated_at = ?
                WHERE id = ?`,
          args: [nextName, nextCode, nextAddress, nextPhone, nextActive ? 1 : 0, now, params.id],
        });

        return {
          success: true,
          data: {
            ...current,
            name: nextName,
            code: nextCode,
            address: nextAddress,
            phone: nextPhone,
            is_active: nextActive,
            updated_at: now,
          },
          message: "Data cabang berhasil diperbarui",
        };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        name: t.Optional(t.String()),
        code: t.Optional(t.String()),
        address: t.Optional(t.String()),
        phone: t.Optional(t.String()),
        is_active: t.Optional(t.Boolean()),
      }),
    }
  );
