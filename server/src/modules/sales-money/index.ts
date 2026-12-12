import { Elysia } from "elysia";
import { getDb, isDbConfigured, toNum, formatDbError } from "../../config/db";
import { SalesMoneySchema } from "../../types/schema";

export const salesMoneyModule = new Elysia({ prefix: "/sales-money" }).post(
  "/",
  async ({ body }) => {
    try {
      if (!isDbConfigured()) {
        return { success: false, error: { code: "CONFIG_ERROR", message: "Database unconfigured" } };
      }

      const accountId = Number(body.accountId);
      const numAmount = Number(body.amount);
      const { typeTransaction, isProfit, note } = body;

      const db = await getDb();
      const tx = await db.transaction("write");

      try {
        const accRes = await tx.execute({
          sql: "SELECT id, balance FROM accounts WHERE id = ? LIMIT 1",
          args: [accountId],
        });
        if (!accRes.rows[0]) {
          await tx.rollback();
          return { success: false, error: { code: "NOT_FOUND", message: "Rekening tidak ditemukan" } };
        }

        const currentBalance = toNum(accRes.rows[0].balance);
        if (typeTransaction === "out" && currentBalance < numAmount) {
          await tx.rollback();
          return { success: false, error: { code: "INSUFFICIENT_FUNDS", message: "Saldo rekening tidak mencukupi" } };
        }

        const now = new Date().toISOString();
        const newBalance = typeTransaction === "in" ? currentBalance + numAmount : currentBalance - numAmount;

        await tx.execute({
          sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
          args: [newBalance, now, accountId],
        });

        let fee = 2000;
        if (numAmount >= 100000 && numAmount < 500000) fee = 3000;
        else if (numAmount >= 500000 && numAmount < 3000000) fee = 5000;
        else if (numAmount >= 3000000) fee = 10000;

        const mutInsert = await tx.execute({
          sql: `INSERT INTO account_mutations
                (account_id, mutation_type, amount, balance_after, reference_type, note)
                VALUES (?, ?, ?, ?, 'money_tx', ?)`,
          args: [
            accountId,
            typeTransaction,
            numAmount,
            newBalance,
            note || (typeTransaction === "in" ? "Setor Uang Kasir" : "Tarik Uang Kasir"),
          ],
        });
        const mutationId = Number(mutInsert.lastInsertRowid);

        const today = now.split("T")[0];
        if (isProfit === "profit") {
          await tx.execute({
            sql: "INSERT INTO incomes (date, amount, source_type, source_id, description) VALUES (?, ?, 'money_profit', ?, ?)",
            args: [today, fee, mutationId, "Laba jasa transaksi keuangan"],
          });
        } else if (isProfit === "not_profit") {
          await tx.execute({
            sql: "INSERT INTO expenses (date, amount, category, description) VALUES (?, ?, ?, ?)",
            args: [today, fee, "Transaksi Keuangan", "Beban transaksi keuangan operasional"],
          });
        } else if (isProfit === "manual") {
          await tx.execute({
            sql: "INSERT INTO expenses (date, amount, category, description) VALUES (?, 0, ?, ?)",
            args: [today, "Tf Pribadi", "Transaksi pribadi"],
          });
        }

        await tx.commit();
        return { success: true, data: { balanceAfter: newBalance, fee } };
      } catch (err) {
        await tx.rollback();
        throw err;
      }
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  },
  {
    body: SalesMoneySchema,
  }
);
