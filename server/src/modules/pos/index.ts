import { Elysia } from "elysia";
import { getDb, isDbConfigured, toNum, toStr, formatDbError } from "../../config/db";
import { CheckoutRequestSchema } from "../../types/schema";

interface ProductRow {
  id: number;
  name: string;
  price: number;
  cost_price: number;
  stock: number;
}

export const posModule = new Elysia({ prefix: "/pos" }).post(
  "/checkout",
  async ({ body }) => {
    try {
      if (!isDbConfigured()) {
        return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
      }

      const { customerId, accountId, paymentMethod, payment, items, branchId = "cabang-1" } = body;
      if (!items || items.length === 0) {
        return { success: false, error: { code: "EMPTY_CART", message: "Keranjang belanja kosong" } };
      }

      const db = await getDb();
      const tx = await db.transaction("write");

      try {
        const productIds = Array.from(new Set(items.map((i) => Number(i.productId))));
        const placeholders = productIds.map(() => "?").join(", ");

        const [productsRes, branchStocksRes] = await Promise.all([
          tx.execute({
            sql: `SELECT id, name, price, cost_price, stock FROM products WHERE id IN (${placeholders})`,
            args: productIds,
          }),
          tx.execute({
            sql: `SELECT product_id, branch_id, stock FROM branch_stocks WHERE product_id IN (${placeholders})`,
            args: productIds,
          }),
        ]);

        const productMap = new Map<number, ProductRow>();
        for (const row of productsRes.rows) {
          const p: ProductRow = {
            id: toNum(row.id),
            name: toStr(row.name),
            price: toNum(row.price),
            cost_price: toNum(row.cost_price),
            stock: toNum(row.stock),
          };
          productMap.set(p.id, p);
        }

        const branchStockMap = new Map<string, number>();
        const hasBranchStockRow = new Set<number>();
        for (const row of branchStocksRes.rows) {
          const pid = toNum(row.product_id);
          const bid = toStr(row.branch_id);
          hasBranchStockRow.add(pid);
          branchStockMap.set(`${pid}:${bid}`, toNum(row.stock));
        }

        let totalAmount = 0;
        let totalProfit = 0;
        const saleItemsData: Array<{
          product_id: number;
          quantity: number;
          cost_price: number;
          price: number;
          profit: number;
          subtotal: number;
        }> = [];
        const stockUpdates: Array<{
          productId: number;
          newProductStock: number;
          newBranchStock: number;
        }> = [];

        for (const item of items) {
          const pid = Number(item.productId);
          const qty = Number(item.quantity);
          const prod = productMap.get(pid);
          if (!prod) {
            await tx.rollback();
            return {
              success: false,
              error: { code: "NOT_FOUND", message: `Produk ID ${pid} tidak ditemukan` },
            };
          }

          const curBranchStock = hasBranchStockRow.has(pid)
            ? (branchStockMap.get(`${pid}:${branchId}`) ?? 0)
            : prod.stock;

          if (curBranchStock < qty) {
            await tx.rollback();
            return {
              success: false,
              error: {
                code: "OUT_OF_STOCK",
                message: `Stok ${prod.name} di cabang ini tidak mencukupi (sisa: ${curBranchStock})`,
              },
            };
          }

          const subtotal = prod.price * qty;
          const profit = (prod.price - prod.cost_price) * qty;
          totalAmount += subtotal;
          totalProfit += profit;

          saleItemsData.push({
            product_id: prod.id,
            quantity: qty,
            cost_price: prod.cost_price,
            price: prod.price,
            profit,
            subtotal,
          });

          const nextBranchStock = Math.max(0, curBranchStock - qty);
          const nextProductStock = Math.max(0, prod.stock - qty);
          branchStockMap.set(`${pid}:${branchId}`, nextBranchStock);
          prod.stock = nextProductStock;

          stockUpdates.push({
            productId: prod.id,
            newProductStock: nextProductStock,
            newBranchStock: nextBranchStock,
          });
        }

        const numPayment = Number(payment);
        if (numPayment < totalAmount) {
          await tx.rollback();
          return {
            success: false,
            error: { code: "INSUFFICIENT_PAYMENT", message: "Jumlah bayar kurang dari total belanja" },
          };
        }

        const change = numPayment - totalAmount;
        const invoice = `INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
        const now = new Date().toISOString();

        const saleInsert = await tx.execute({
          sql: `INSERT INTO sales (invoice, customer_id, account_id, total, payment, change, payment_method, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            invoice,
            customerId ? Number(customerId) : null,
            Number(accountId),
            totalAmount,
            numPayment,
            change,
            paymentMethod,
            now,
          ],
        });
        const saleId = Number(saleInsert.lastInsertRowid);

        for (const item of saleItemsData) {
          await tx.execute({
            sql: `INSERT INTO sale_items (sale_id, product_id, quantity, cost_price, price, profit, subtotal)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`,
            args: [saleId, item.product_id, item.quantity, item.cost_price, item.price, item.profit, item.subtotal],
          });
        }

        for (const upd of stockUpdates) {
          await tx.execute({
            sql: "UPDATE products SET stock = ?, updated_at = ? WHERE id = ?",
            args: [upd.newProductStock, now, upd.productId],
          });
          if (branchId && branchId !== "all") {
            await tx.execute({
              sql: `INSERT INTO branch_stocks (product_id, branch_id, stock, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT (product_id, branch_id)
                    DO UPDATE SET stock = excluded.stock, updated_at = excluded.updated_at`,
              args: [upd.productId, branchId, upd.newBranchStock, now],
            });
          }
          await tx.execute({
            sql: "INSERT INTO inventory_logs (product_id, change_type, quantity, note) VALUES (?, 'sale', ?, ?)",
            args: [upd.productId, upd.newProductStock, `Penjualan kasir invoice ${invoice}`],
          });
        }

        const accRes = await tx.execute({
          sql: "SELECT id, balance FROM accounts WHERE id = ? LIMIT 1",
          args: [Number(accountId)],
        });
        if (accRes.rows[0]) {
          const newBal = toNum(accRes.rows[0].balance) + totalAmount;
          await tx.execute({
            sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
            args: [newBal, now, Number(accountId)],
          });
          await tx.execute({
            sql: `INSERT INTO account_mutations
                  (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                  VALUES (?, 'in', ?, ?, 'retail_sale', ?, ?)`,
            args: [Number(accountId), totalAmount, newBal, saleId, `Penjualan Ritel POS ${invoice}`],
          });
        }

        if (totalProfit > 0) {
          await tx.execute({
            sql: "INSERT INTO incomes (date, amount, source_type, source_id, description) VALUES (?, ?, 'retail_sale', ?, ?)",
            args: [now.split("T")[0], totalProfit, saleId, `Laba kotor penjualan ${invoice}`],
          });
        }

        await tx.commit();

        return {
          success: true,
          data: {
            invoice,
            total: totalAmount,
            payment: numPayment,
            change,
            itemsCount: items.length,
            saleId,
          },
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
    body: CheckoutRequestSchema,
  }
);
