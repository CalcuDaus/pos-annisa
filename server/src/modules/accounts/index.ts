import { Elysia } from "elysia";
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
import type { AccountRecord, BranchRecord, MutationType } from "../../types/models";
import {
  AccountTransferSchema,
  AccountCreateSchema,
  AccountUpdateSchema,
} from "../../types/schema";
import { getBranches } from "../branches";

function resolveBranchName(branchId: string, branches: BranchRecord[]): string {
  if (branchId === "all") return "Tergabung (Semua Cabang)";
  const found = branches.find((b) => b.id === branchId);
  return found ? found.name : "Tergabung (Semua Cabang)";
}

function mapAccountRow(row: Record<string, unknown>, branches?: BranchRecord[]): AccountRecord {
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
  try {
    if (!isDbConfigured()) {
      return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
    }

    const db = await getDb();
    const tx = await db.transaction("write");
    try {
      const accountName = body.account_name.trim();
      const balance = Number(body.balance) || 0;
      const imageUrl = body.image_url || null;
      const isActive = body.is_active ?? true;
      const branchId = body.branch_id || "all";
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
                (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                VALUES (?, 'in', ?, ?, 'initial', ?, ?)`,
          args: [newId, balance, balance, newId, `Saldo Awal Pendaftaran Rekening: ${accountName}`],
        });
      }

      await tx.commit();

      const newAccount: AccountRecord = {
        id: newId,
        account_name: accountName,
        balance,
        image_url: imageUrl,
        is_active: isActive,
        branch_id: branchId,
        created_at: now,
        updated_at: now,
      };

      return { success: true, data: newAccount };
    } catch (err) {
      await tx.rollback();
      throw err;
    }
  } catch (err) {
    return { success: false, error: formatDbError(err) };
  }
};

export const accountsModule = new Elysia({ prefix: "/accounts" })
  .get("/", getAccountsHandler)
  .get("/index", getAccountsHandler)
  .post("/", createAccountHandler, { body: AccountCreateSchema })
  .post("/index", createAccountHandler, { body: AccountCreateSchema })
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
    "/transfer",
    async ({ body }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
        }
        const fromAccountId = Number(body.fromAccountId);
        const toAccountId = Number(body.toAccountId);
        const amount = Number(body.amount);
        const transferFee = Number(body.transferFee ?? 0);
        const note = body.note ?? null;

        if (fromAccountId === toAccountId) {
          return {
            success: false,
            error: { code: "BAD_REQUEST", message: "Rekening asal dan tujuan tidak boleh sama" },
          };
        }

        const db = await getDb();
        const tx = await db.transaction("write");
        try {
          const senderRes = await tx.execute({
            sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1",
            args: [fromAccountId],
          });
          if (!senderRes.rows[0]) {
            await tx.rollback();
            return { success: false, error: { code: "NOT_FOUND", message: "Rekening pengirim tidak ditemukan" } };
          }

          const sender = mapAccountRow(senderRes.rows[0] as Record<string, unknown>);
          const totalDeducted = amount + transferFee;
          if (sender.balance < totalDeducted) {
            await tx.rollback();
            return {
              success: false,
              error: { code: "INSUFFICIENT_FUNDS", message: `Saldo ${sender.account_name} tidak mencukupi` },
            };
          }

          const receiverRes = await tx.execute({
            sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1",
            args: [toAccountId],
          });
          if (!receiverRes.rows[0]) {
            await tx.rollback();
            return { success: false, error: { code: "NOT_FOUND", message: "Rekening tujuan tidak ditemukan" } };
          }
          const receiver = mapAccountRow(receiverRes.rows[0] as Record<string, unknown>);

          const refNo = `TF-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
          const now = new Date().toISOString();

          const transferInsert = await tx.execute({
            sql: `INSERT INTO account_transfers
                  (reference_no, from_account_id, to_account_id, amount, transfer_fee, total_deducted, note)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`,
            args: [refNo, fromAccountId, toAccountId, amount, transferFee, totalDeducted, note],
          });
          const transferId = Number(transferInsert.lastInsertRowid);

          const newSenderBalance = sender.balance - totalDeducted;
          await tx.execute({
            sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
            args: [newSenderBalance, now, fromAccountId],
          });
          await tx.execute({
            sql: `INSERT INTO account_mutations
                  (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                  VALUES (?, 'out', ?, ?, 'transfer', ?, ?)`,
            args: [
              fromAccountId,
              totalDeducted,
              newSenderBalance,
              transferId,
              `Transfer Keluar ke ${receiver.account_name} (${refNo})`,
            ],
          });

          const newReceiverBalance = receiver.balance + amount;
          await tx.execute({
            sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
            args: [newReceiverBalance, now, toAccountId],
          });
          await tx.execute({
            sql: `INSERT INTO account_mutations
                  (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                  VALUES (?, 'in', ?, ?, 'transfer', ?, ?)`,
            args: [
              toAccountId,
              amount,
              newReceiverBalance,
              transferId,
              `Transfer Masuk dari ${sender.account_name} (${refNo})`,
            ],
          });

          if (transferFee > 0) {
            await tx.execute({
              sql: "INSERT INTO expenses (date, amount, category, description) VALUES (?, ?, ?, ?)",
              args: [now.split("T")[0], transferFee, "Biaya Transfer Antar Bank", `Biaya admin transfer ${refNo}`],
            });
          }

          await tx.commit();
          return { success: true, data: { referenceNo: refNo } };
        } catch (err) {
          await tx.rollback();
          throw err;
        }
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: AccountTransferSchema,
    }
  );
