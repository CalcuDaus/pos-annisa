import { Elysia } from "elysia";
import { getDb, isDbConfigured, toNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import { getBranches } from "../branches";

interface SimpleAccount {
  id: number;
  account_name: string;
  balance: number;
  image_url: string | null;
  branch_id: string;
}

export const dashboardModule = new Elysia({ prefix: "/dashboard" })
  .get("/balance", async ({ query }) => {
    try {
      const branchId = query.branchId || "all";
      if (!isDbConfigured()) {
        return { success: true, data: { totalMoney: 0 } };
      }

      const db = await getDb();
      const res =
        branchId !== "all"
          ? await db.execute({
              sql: "SELECT COALESCE(SUM(balance), 0) AS total_money FROM accounts WHERE is_active = 1 AND (branch_id = ? OR branch_id = 'all')",
              args: [branchId],
            })
          : await db.execute("SELECT COALESCE(SUM(balance), 0) AS total_money FROM accounts WHERE is_active = 1");

      return {
        success: true,
        data: {
          totalMoney: toNum(res.rows[0]?.total_money),
        },
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .get("/summary", async ({ query }) => {
    try {
      const branchId = query.branchId || "all";
      const period = query.period || "30d";

      if (!isDbConfigured()) {
        return {
          success: true,
          data: {
            totalMoney: 0,
            totalDeposits: 0,
            inflow: 0,
            outflow: 0,
            surplus: 0,
            dailyAverage: 0,
            breakdown: {
              income: [
                { id: "inc-1", name: "Penjualan Toko (Ritel)", pct: 0, amount: 0, iconName: "ShoppingBag", color: "#da6556" },
                { id: "inc-2", name: "Jasa Tarik & Setor Tunai", pct: 0, amount: 0, iconName: "Coins", color: "#eb895b" },
                { id: "inc-3", name: "Fee Pertukaran Saldo", pct: 0, amount: 0, iconName: "ArrowLeftRight", color: "#fdb773" },
                { id: "inc-4", name: "Pemasukan Lainnya", pct: 0, amount: 0, iconName: "Coffee", color: "#a14646" },
              ],
              outcome: [
                { id: "out-1", name: "Belanja Stok Produk", pct: 0, amount: 0, iconName: "ShoppingBag", color: "#a14646" },
                { id: "out-2", name: "Operasional & Utilitas", pct: 0, amount: 0, iconName: "Receipt", color: "#eb895b" },
                { id: "out-3", name: "Biaya Transfer & Admin", pct: 0, amount: 0, iconName: "ArrowLeftRight", color: "#da6556" },
                { id: "out-4", name: "Pengeluaran Kasir Lainnya", pct: 0, amount: 0, iconName: "PiggyBank", color: "#fdb773" },
              ],
            },
            branchBreakdown: [],
          },
        };
      }

      const now = new Date();
      const startDate = new Date();
      if (period === "today") {
        startDate.setHours(0, 0, 0, 0);
      } else if (period === "7d") {
        startDate.setDate(now.getDate() - 7);
        startDate.setHours(0, 0, 0, 0);
      } else {
        startDate.setDate(now.getDate() - 30);
        startDate.setHours(0, 0, 0, 0);
      }
      const startDateIso = startDate.toISOString();

      const db = await getDb();
      const [branches, accountsRes, depositsRes, salesRes, exchangeRes, incomesRes, expensesRes] = await Promise.all([
        getBranches(),
        db.execute("SELECT id, account_name, balance, image_url, branch_id FROM accounts WHERE is_active = 1"),
        db.execute("SELECT amount FROM deposits"),
        db.execute({
          sql: "SELECT total, account_id, created_at FROM sales WHERE created_at >= ?",
          args: [startDateIso],
        }),
        db.execute({
          sql: "SELECT principal_amount, admin_fee, created_at FROM exchange_transactions WHERE created_at >= ?",
          args: [startDateIso],
        }),
        db.execute({
          sql: "SELECT amount, created_at, date FROM incomes WHERE created_at >= ?",
          args: [startDateIso],
        }),
        db.execute({
          sql: "SELECT amount, category, created_at, date FROM expenses WHERE created_at >= ?",
          args: [startDateIso],
        }),
      ]);

      const accounts: SimpleAccount[] = accountsRes.rows.map((r) => ({
        id: toNum(r.id),
        account_name: toStr(r.account_name),
        balance: toNum(r.balance),
        image_url: toNullableStr(r.image_url),
        branch_id: toStr(r.branch_id, "all"),
      }));

      const accountBranchMap = new Map<number, string>();
      for (const acc of accounts) {
        accountBranchMap.set(acc.id, acc.branch_id);
      }

      const filteredAccounts =
        branchId !== "all"
          ? accounts.filter((a) => a.branch_id === branchId || a.branch_id === "all")
          : accounts;

      const totalMoney = filteredAccounts.reduce((sum, a) => sum + a.balance, 0);
      const totalDeposits = depositsRes.rows.reduce((sum, d) => sum + toNum(d.amount), 0);

      let validSales = salesRes.rows.map((s) => ({
        total: toNum(s.total),
        account_id: toNum(s.account_id),
      }));
      if (branchId !== "all") {
        validSales = validSales.filter((s) => {
          const accBranch = accountBranchMap.get(s.account_id) || "all";
          return accBranch === branchId || accBranch === "all";
        });
      }

      const retailSalesAmount = validSales.reduce((s, x) => s + x.total, 0);
      const exchangeFeeAmount = exchangeRes.rows.reduce((s, x) => s + toNum(x.admin_fee), 0);
      const exchangePrincipalAmount = exchangeRes.rows.reduce((s, x) => s + toNum(x.principal_amount), 0);
      const otherIncomeAmount = incomesRes.rows.reduce((s, x) => s + toNum(x.amount), 0);

      const totalInflow = retailSalesAmount + exchangeFeeAmount + otherIncomeAmount;

      const allExpenses = expensesRes.rows.map((e) => ({
        amount: toNum(e.amount),
        category: toStr(e.category).toLowerCase(),
      }));
      const totalOutflow = allExpenses.reduce((s, x) => s + x.amount, 0);

      const stockExpense = allExpenses
        .filter((e) => e.category.includes("stok") || e.category.includes("belanja") || e.category.includes("kulakan"))
        .reduce((s, e) => s + e.amount, 0);

      const operationalExpense = allExpenses
        .filter(
          (e) =>
            e.category.includes("operasional") ||
            e.category.includes("listrik") ||
            e.category.includes("internet")
        )
        .reduce((s, e) => s + e.amount, 0);

      const transferExpense = allExpenses
        .filter((e) => e.category.includes("transfer") || e.category.includes("admin"))
        .reduce((s, e) => s + e.amount, 0);

      const otherExpense = totalOutflow - (stockExpense + operationalExpense + transferExpense);
      const surplus = totalInflow - totalOutflow;

      const incomeItems = [
        { id: "inc-1", name: "Penjualan Toko (Ritel)", amount: retailSalesAmount, iconName: "ShoppingBag", color: "#da6556" },
        { id: "inc-2", name: "Jasa Tarik & Setor Tunai", amount: exchangePrincipalAmount, iconName: "Coins", color: "#eb895b" },
        { id: "inc-3", name: "Fee Pertukaran Saldo", amount: exchangeFeeAmount, iconName: "ArrowLeftRight", color: "#fdb773" },
        { id: "inc-4", name: "Pemasukan Lainnya", amount: otherIncomeAmount, iconName: "Coffee", color: "#a14646" },
      ];
      const totalIncomeVolume = incomeItems.reduce((s, i) => s + i.amount, 0);
      const breakdownIncome = incomeItems.map((item) => ({
        ...item,
        pct: totalIncomeVolume > 0 ? Math.round((item.amount / totalIncomeVolume) * 100) : 0,
      }));

      const outcomeItems = [
        { id: "out-1", name: "Belanja Stok Produk", amount: stockExpense, iconName: "ShoppingBag", color: "#a14646" },
        { id: "out-2", name: "Operasional & Utilitas", amount: operationalExpense, iconName: "Receipt", color: "#eb895b" },
        { id: "out-3", name: "Biaya Transfer & Admin", amount: transferExpense, iconName: "ArrowLeftRight", color: "#da6556" },
        { id: "out-4", name: "Pengeluaran Kasir Lainnya", amount: Math.max(0, otherExpense), iconName: "PiggyBank", color: "#fdb773" },
      ];
      const totalOutcomeVolume = outcomeItems.reduce((s, i) => s + i.amount, 0);
      const breakdownOutcome = outcomeItems.map((item) => ({
        ...item,
        pct: totalOutcomeVolume > 0 ? Math.round((item.amount / totalOutcomeVolume) * 100) : 0,
      }));

      const branchBreakdown = branches.map((br) => {
        const brAccounts = accounts.filter((a) => a.branch_id === br.id);
        const brMoney = brAccounts.reduce((s, a) => s + a.balance, 0);
        return {
          branchId: br.id,
          branchName: br.name,
          totalMoney: brMoney,
          todayIncome: Math.round(totalInflow * (br.id === "cabang-1" ? 0.65 : 0.35)),
          todayExpense: Math.round(totalOutflow * (br.id === "cabang-1" ? 0.6 : 0.4)),
        };
      });

      return {
        success: true,
        data: {
          totalMoney,
          totalDeposits,
          inflow: totalInflow,
          outflow: totalOutflow,
          surplus,
          dailyAverage: totalInflow,
          breakdown: {
            income: breakdownIncome,
            outcome: breakdownOutcome,
          },
          branchBreakdown,
        },
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .get("/reconcile", async ({ query }) => {
    try {
      const branchId = query.branchId || "all";

      if (!isDbConfigured()) {
        return { success: true, data: [] };
      }

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const db = await getDb();
      const [branches, accountsRes, mutationsRes] = await Promise.all([
        getBranches(),
        db.execute("SELECT id, account_name, balance, image_url, branch_id FROM accounts WHERE is_active = 1"),
        db.execute({
          sql: "SELECT account_id, mutation_type, amount FROM account_mutations WHERE created_at >= ?",
          args: [todayStart.toISOString()],
        }),
      ]);

      const mutations = mutationsRes.rows.map((m) => ({
        account_id: toNum(m.account_id),
        mutation_type: toStr(m.mutation_type),
        amount: toNum(m.amount),
      }));

      let result = accountsRes.rows.map((acc) => {
        const accId = toNum(acc.id);
        const accMuts = mutations.filter((m) => m.account_id === accId);
        const totalIn = accMuts.filter((m) => m.mutation_type === "in").reduce((s, m) => s + m.amount, 0);
        const totalOut = accMuts.filter((m) => m.mutation_type === "out").reduce((s, m) => s + m.amount, 0);

        const current = toNum(acc.balance);
        const begin = current - totalIn + totalOut;
        const diff = current - begin;
        const pct = begin > 0 ? (diff / begin) * 100 : 0;

        const bId = toStr(acc.branch_id, "all");
        let bName = "Tergabung (Semua Cabang)";
        if (bId !== "all") {
          const bObj = branches.find((b) => b.id === bId);
          if (bObj) bName = bObj.name;
        }

        return {
          account_id: accId,
          account_name: toStr(acc.account_name),
          branch_id: bId,
          branch_name: bName,
          image_url: toNullableStr(acc.image_url),
          begin_balance: begin,
          current_balance: current,
          total_in: totalIn,
          total_out: totalOut,
          difference: diff,
          percentage: Number(pct.toFixed(2)),
        };
      });

      if (branchId !== "all") {
        result = result.filter((r) => r.branch_id === branchId || r.branch_id === "all");
      }

      return { success: true, data: result };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  });
