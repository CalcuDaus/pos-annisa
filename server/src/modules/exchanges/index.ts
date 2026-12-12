import { Elysia, t } from "elysia";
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
import type { AccountRecord, ExchangeTransactionRecord, ExchangeType, FeeTierRecord } from "../../types/models";
import { ExchangeRequestSchema } from "../../types/schema";

function mapExchangeRow(row: Record<string, unknown>): ExchangeTransactionRecord {
  const typeVal: ExchangeType = toStr(row.type) === "digital_to_cash" ? "digital_to_cash" : "cash_to_digital";
  const digitalAccount: AccountRecord | null = row.da_id
    ? {
        id: toNum(row.da_id),
        account_name: toStr(row.da_name),
        balance: toNum(row.da_balance),
        image_url: toNullableStr(row.da_image_url),
        is_active: toBool(row.da_is_active),
        branch_id: toStr(row.da_branch_id, "all"),
        created_at: toStr(row.da_created_at),
        updated_at: toStr(row.da_updated_at),
      }
    : null;

  const cashAccount: AccountRecord | null = row.ca_id
    ? {
        id: toNum(row.ca_id),
        account_name: toStr(row.ca_name),
        balance: toNum(row.ca_balance),
        image_url: toNullableStr(row.ca_image_url),
        is_active: toBool(row.ca_is_active),
        branch_id: toStr(row.ca_branch_id, "all"),
        created_at: toStr(row.ca_created_at),
        updated_at: toStr(row.ca_updated_at),
      }
    : null;

  return {
    id: toNum(row.id),
    reference_no: toStr(row.reference_no),
    user_id: toNullableStr(row.user_id),
    customer_id: toNullableNum(row.customer_id),
    type: typeVal,
    digital_account_id: toNum(row.digital_account_id),
    cash_account_id: toNum(row.cash_account_id),
    principal_amount: toNum(row.principal_amount),
    admin_fee: toNum(row.admin_fee),
    total_received: toNum(row.total_received),
    note: toNullableStr(row.note),
    created_at: toStr(row.created_at),
    digital_account: digitalAccount,
    cash_account: cashAccount,
  };
}

function mapFeeTierRow(row: Record<string, unknown>): FeeTierRecord {
  return {
    id: toNum(row.id),
    fee_type: toStr(row.fee_type),
    min_amount: toNum(row.min_amount),
    max_amount: toNullableNum(row.max_amount),
    fee_amount: toNum(row.fee_amount),
    is_active: toBool(row.is_active),
    created_at: toStr(row.created_at),
  };
}

async function computeExchangeFee(amount: number): Promise<number> {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT * FROM fee_tiers
          WHERE fee_type = 'exchange_admin' AND is_active = 1 AND min_amount <= ?
          ORDER BY min_amount DESC`,
    args: [amount],
  });
  const tiers = res.rows.map((r) => mapFeeTierRow(r as Record<string, unknown>));
  const match = tiers.find((tier) => tier.max_amount === null || tier.max_amount >= amount);
  return match ? match.fee_amount : 0;
}

const EXCHANGE_JOIN_SELECT = `
  SELECT e.*,
         da.id AS da_id, da.account_name AS da_name, da.balance AS da_balance,
         da.image_url AS da_image_url, da.is_active AS da_is_active, da.branch_id AS da_branch_id,
         da.created_at AS da_created_at, da.updated_at AS da_updated_at,
         ca.id AS ca_id, ca.account_name AS ca_name, ca.balance AS ca_balance,
         ca.image_url AS ca_image_url, ca.is_active AS ca_is_active, ca.branch_id AS ca_branch_id,
         ca.created_at AS ca_created_at, ca.updated_at AS ca_updated_at
  FROM exchange_transactions e
  LEFT JOIN accounts da ON da.id = e.digital_account_id
  LEFT JOIN accounts ca ON ca.id = e.cash_account_id
`;

export const exchangesModule = new Elysia({ prefix: "/exchanges" })
  .get("/", async () => {
    try {
      if (!isDbConfigured()) return { success: false, data: [] };
      const db = await getDb();
      const res = await db.execute(`${EXCHANGE_JOIN_SELECT} ORDER BY e.created_at DESC, e.id DESC`);
      return {
        success: true,
        data: res.rows.map((r) => mapExchangeRow(r as Record<string, unknown>)),
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .get(
    "/calculate-fee",
    async ({ query }) => {
      try {
        const amount = Number(query.amount);
        if (!amount || amount <= 0) return { success: true, data: { fee: 0, total: 0 } };

        if (!isDbConfigured()) {
          let fee = 2000;
          if (amount >= 100000 && amount < 500000) fee = 3000;
          else if (amount >= 500000 && amount < 3000000) fee = 5000;
          else if (amount >= 3000000) fee = 10000;
          return { success: true, data: { fee, total: amount + fee } };
        }

        const fee = await computeExchangeFee(amount);
        return { success: true, data: { fee, total: amount + fee } };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      query: t.Object({
        amount: t.Numeric(),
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

        const {
          type,
          cashAccountId,
          digitalAccountId,
          principalAmount,
          adminFee: customFee,
          customerName,
          customerPhone,
          note,
        } = body;
        const principal = Number(principalAmount);

        let adminFee = 0;
        if (customFee !== undefined && customFee !== null && !Number.isNaN(Number(customFee))) {
          adminFee = Number(customFee);
        } else {
          adminFee = await computeExchangeFee(principal);
        }

        const totalReceived = principal + adminFee;
        const refNo = `EX-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

        const db = await getDb();
        const tx = await db.transaction("write");

        try {
          const [cashRes, digitalRes] = await Promise.all([
            tx.execute({ sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1", args: [Number(cashAccountId)] }),
            tx.execute({ sql: "SELECT * FROM accounts WHERE id = ? LIMIT 1", args: [Number(digitalAccountId)] }),
          ]);

          const cashRow = cashRes.rows[0];
          const digitalRow = digitalRes.rows[0];
          if (!cashRow || !digitalRow) {
            await tx.rollback();
            return { success: false, error: { code: "NOT_FOUND", message: "Rekening tidak valid" } };
          }

          const cashBal = toNum(cashRow.balance);
          const digitalBal = toNum(digitalRow.balance);
          const cashName = toStr(cashRow.account_name);
          const digitalName = toStr(digitalRow.account_name);

          if (type === "cash_to_digital" && digitalBal < principal) {
            await tx.rollback();
            return {
              success: false,
              error: {
                code: "INSUFFICIENT_FUNDS",
                message: `Saldo digital (${digitalName}) tidak cukup untuk ditransfer!`,
              },
            };
          }
          if (type === "digital_to_cash" && cashBal < principal) {
            await tx.rollback();
            return {
              success: false,
              error: {
                code: "INSUFFICIENT_FUNDS",
                message: `Uang tunai di laci (${cashName}) tidak cukup!`,
              },
            };
          }

          let finalNote = note || "";
          if (customerName || customerPhone) {
            const custInfo = [customerName, customerPhone].filter(Boolean).join(" - ");
            finalNote = finalNote ? `[${custInfo}] ${finalNote}` : `[${custInfo}]`;
          }

          const now = new Date().toISOString();
          const exInsert = await tx.execute({
            sql: `INSERT INTO exchange_transactions
                  (reference_no, type, cash_account_id, digital_account_id, principal_amount, admin_fee, total_received, note, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              refNo,
              type,
              Number(cashAccountId),
              Number(digitalAccountId),
              principal,
              adminFee,
              totalReceived,
              finalNote,
              now,
            ],
          });
          const exId = Number(exInsert.lastInsertRowid);

          if (type === "cash_to_digital") {
            const newCashBal = cashBal + totalReceived;
            await tx.execute({
              sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
              args: [newCashBal, now, Number(cashAccountId)],
            });
            await tx.execute({
              sql: `INSERT INTO account_mutations
                    (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                    VALUES (?, 'in', ?, ?, 'exchange', ?, ?)`,
              args: [Number(cashAccountId), totalReceived, newCashBal, exId, `Terima Tunai Exchange (${refNo})`],
            });

            const newDigitalBal = digitalBal - principal;
            await tx.execute({
              sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
              args: [newDigitalBal, now, Number(digitalAccountId)],
            });
            await tx.execute({
              sql: `INSERT INTO account_mutations
                    (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                    VALUES (?, 'out', ?, ?, 'exchange', ?, ?)`,
              args: [Number(digitalAccountId), principal, newDigitalBal, exId, `Transfer Digital Exchange (${refNo})`],
            });
          } else {
            const newDigitalBal = digitalBal + principal;
            await tx.execute({
              sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
              args: [newDigitalBal, now, Number(digitalAccountId)],
            });
            await tx.execute({
              sql: `INSERT INTO account_mutations
                    (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                    VALUES (?, 'in', ?, ?, 'exchange', ?, ?)`,
              args: [Number(digitalAccountId), principal, newDigitalBal, exId, `Terima Saldo Digital Exchange (${refNo})`],
            });

            const newCashBal = cashBal - principal;
            await tx.execute({
              sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
              args: [newCashBal, now, Number(cashAccountId)],
            });
            await tx.execute({
              sql: `INSERT INTO account_mutations
                    (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                    VALUES (?, 'out', ?, ?, 'exchange', ?, ?)`,
              args: [Number(cashAccountId), principal, newCashBal, exId, `Penyerahan Tunai Exchange (${refNo})`],
            });
          }

          if (adminFee > 0) {
            await tx.execute({
              sql: "INSERT INTO incomes (date, amount, source_type, source_id, description) VALUES (?, ?, 'exchange_admin', ?, ?)",
              args: [now.split("T")[0], adminFee, exId, `Laba admin tukar saldo ${refNo}`],
            });
          }

          await tx.commit();
          return { success: true, data: { referenceNo: refNo, fee: adminFee, total: totalReceived } };
        } catch (err) {
          await tx.rollback();
          throw err;
        }
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: ExchangeRequestSchema,
    }
  )
  .post(
    "/:id/void",
    async ({ params, body, headers }) => {
      try {
        if (!isDbConfigured()) {
          return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum terkonfigurasi" } };
        }

        const id = Number(params.id);
        const reason = (body.reason || "").trim();
        const voidedBy = body.voidedBy || headers["x-user-name"] || "Kasir";

        if (!reason || reason.length < 3) {
          return {
            success: false,
            error: {
              code: "VALIDATION_ERROR",
              message: "Alasan pembatalan (VOID) wajib diisi minimal 3 karakter!",
            },
          };
        }

        const db = await getDb();
        const tx = await db.transaction("write");

        try {
          const exRes = await tx.execute({
            sql: `${EXCHANGE_JOIN_SELECT} WHERE e.id = ? LIMIT 1`,
            args: [id],
          });

          if (!exRes.rows[0]) {
            await tx.rollback();
            return { success: false, error: { code: "NOT_FOUND", message: "Transaksi tidak ditemukan" } };
          }

          const ex = mapExchangeRow(exRes.rows[0] as Record<string, unknown>);
          const noteUpper = (ex.note || "").toUpperCase();
          if (noteUpper.includes("[VOID") || noteUpper.includes("[BATAL")) {
            await tx.rollback();
            return {
              success: false,
              error: {
                code: "ALREADY_VOIDED",
                message: "Transaksi ini sudah pernah dibatalkan (VOID) sebelumnya!",
              },
            };
          }

          if (!ex.cash_account || !ex.digital_account) {
            await tx.rollback();
            return {
              success: false,
              error: {
                code: "ACCOUNT_NOT_FOUND",
                message: "Rekening terkait transaksi ini sudah tidak ada atau tidak valid.",
              },
            };
          }

          const now = new Date().toISOString();
          const principal = ex.principal_amount;
          const totalReceived = ex.total_received;

          if (ex.type === "cash_to_digital") {
            const newCashBal = ex.cash_account.balance - totalReceived;
            const newDigitalBal = ex.digital_account.balance + principal;
            if (newCashBal < 0) {
              await tx.rollback();
              return {
                success: false,
                error: {
                  code: "INSUFFICIENT_FUNDS",
                  message: `Saldo laci kas (${ex.cash_account.account_name}) tidak cukup untuk membatalkan transaksi ini.`,
                },
              };
            }

            await tx.execute({
              sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
              args: [newCashBal, now, ex.cash_account_id],
            });
            await tx.execute({
              sql: `INSERT INTO account_mutations
                    (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                    VALUES (?, 'out', ?, ?, 'exchange_void', ?, ?)`,
              args: [
                ex.cash_account_id,
                totalReceived,
                newCashBal,
                ex.id,
                `[VOID] Pengembalian Tunai (${ex.reference_no}) - Alasan: ${reason}`,
              ],
            });

            await tx.execute({
              sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
              args: [newDigitalBal, now, ex.digital_account_id],
            });
            await tx.execute({
              sql: `INSERT INTO account_mutations
                    (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                    VALUES (?, 'in', ?, ?, 'exchange_void', ?, ?)`,
              args: [
                ex.digital_account_id,
                principal,
                newDigitalBal,
                ex.id,
                `[VOID] Pengembalian Saldo Digital (${ex.reference_no}) - Alasan: ${reason}`,
              ],
            });
          } else {
            const newDigitalBal = ex.digital_account.balance - principal;
            const newCashBal = ex.cash_account.balance + principal;
            if (newDigitalBal < 0) {
              await tx.rollback();
              return {
                success: false,
                error: {
                  code: "INSUFFICIENT_FUNDS",
                  message: `Saldo digital (${ex.digital_account.account_name}) tidak cukup untuk membatalkan transaksi ini.`,
                },
              };
            }

            await tx.execute({
              sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
              args: [newDigitalBal, now, ex.digital_account_id],
            });
            await tx.execute({
              sql: `INSERT INTO account_mutations
                    (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                    VALUES (?, 'out', ?, ?, 'exchange_void', ?, ?)`,
              args: [
                ex.digital_account_id,
                principal,
                newDigitalBal,
                ex.id,
                `[VOID] Pengembalian Saldo Digital (${ex.reference_no}) - Alasan: ${reason}`,
              ],
            });

            await tx.execute({
              sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
              args: [newCashBal, now, ex.cash_account_id],
            });
            await tx.execute({
              sql: `INSERT INTO account_mutations
                    (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                    VALUES (?, 'in', ?, ?, 'exchange_void', ?, ?)`,
              args: [
                ex.cash_account_id,
                principal,
                newCashBal,
                ex.id,
                `[VOID] Pengembalian Uang Tunai ke Laci (${ex.reference_no}) - Alasan: ${reason}`,
              ],
            });
          }

          await tx.execute({
            sql: "DELETE FROM incomes WHERE source_type = 'exchange_admin' AND source_id = ?",
            args: [ex.id],
          });

          const voidTag = `[VOID: "${reason}" oleh ${voidedBy}]`;
          const finalNote = ex.note ? `${voidTag} ${ex.note}` : voidTag;

          await tx.execute({
            sql: "UPDATE exchange_transactions SET note = ? WHERE id = ?",
            args: [finalNote, ex.id],
          });

          await tx.commit();

          return {
            success: true,
            message: `Transaksi ${ex.reference_no} berhasil dibatalkan (VOID). Saldo kas dan digital telah dikembalikan ke kondisi semula.`,
            data: { id: ex.id, reference_no: ex.reference_no, note: finalNote },
          };
        } catch (err) {
          await tx.rollback();
          throw err;
        }
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        reason: t.String(),
        voidedBy: t.Optional(t.String()),
        role: t.Optional(t.String()),
      }),
    }
  );
