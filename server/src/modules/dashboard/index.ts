import { Elysia } from "elysia";
import { getDb, isDbConfigured, toNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import { computeAccountLedgerAudit, getWibRange, isVoidedNote } from "../../config/accounting";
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
      const periodParam = (query.period || "30d") as "today" | "yesterday" | "7d" | "30d" | "month" | "all";

      if (!isDbConfigured()) {
        return {
          success: true,
          data: {
            totalMoney: 0,
            totalDeposits: 0,
            inflow: 0,
            outflow: 0,
            surplus: 0,
            todayIncome: 0,
            todayExpense: 0,
            todayProfit: 0,
            totalProfit: 0,
            financialServiceFee: {
              todayFee: 0,
              todayCount: 0,
              todayVolume: 0,
              todayCashToDigitalFee: 0,
              todayCashToDigitalCount: 0,
              todayDigitalToCashFee: 0,
              todayDigitalToCashCount: 0,
              todayPpobFee: 0,
              todayPpobCount: 0,
              monthFee: 0,
              monthCount: 0,
              monthPpobFee: 0,
              monthPpobCount: 0,
              periodFee: 0,
              periodCount: 0,
            },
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

      const range = getWibRange(periodParam);
      const todayRange = getWibRange("today");
      const monthRange = getWibRange("month");
      const exchangeFetchStartIso =
        monthRange.startIso < range.startIso ? monthRange.startIso : range.startIso;

      const db = await getDb();
      const [branches, accountsRes, depositsRes, salesRes, exchangeRes, incomesRes, expensesRes] = await Promise.all([
        getBranches(),
        db.execute("SELECT id, account_name, balance, image_url, branch_id FROM accounts WHERE is_active = 1"),
        db.execute("SELECT amount FROM deposits"),
        db.execute({
          sql: "SELECT id, total, account_id, created_at FROM sales WHERE created_at >= ? AND created_at <= ?",
          args: [range.startIso, range.endIso],
        }),
        db.execute({
          sql: "SELECT type, principal_amount, admin_fee, digital_account_id, cash_account_id, note, created_at FROM exchange_transactions WHERE created_at >= ? AND created_at <= ?",
          args: [exchangeFetchStartIso, range.endIso],
        }),
        db.execute({
          sql: "SELECT amount, source_type, source_id, branch_id, description, created_at, date FROM incomes WHERE created_at >= ? AND created_at <= ?",
          args: [exchangeFetchStartIso, range.endIso],
        }),
        db.execute({
          sql: "SELECT amount, category, account_id, branch_id, description, created_at, date FROM expenses WHERE created_at >= ? AND created_at <= ?",
          args: [range.startIso, range.endIso],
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

      const matchesBranch = (accBranchId: string, targetBranch: string): boolean => {
        if (targetBranch === "all") return true;
        return accBranchId === targetBranch || accBranchId === "all";
      };

      const filteredAccounts = accounts.filter((a) => matchesBranch(a.branch_id, branchId));
      const totalMoney = filteredAccounts.reduce((sum, a) => sum + a.balance, 0);
      const totalDeposits = depositsRes.rows.reduce((sum, d) => sum + toNum(d.amount), 0);

      // Filter sales by branch
      const saleBranchMap = new Map<number, string>();
      const allSales = salesRes.rows.map((s) => {
        const sBranch = accountBranchMap.get(toNum(s.account_id)) || "all";
        saleBranchMap.set(toNum(s.id), sBranch);
        return {
          id: toNum(s.id),
          total: toNum(s.total),
          account_id: toNum(s.account_id),
          branch_id: sBranch,
          created_at: toStr(s.created_at),
        };
      });
      const validSales = allSales.filter((s) => matchesBranch(s.branch_id, branchId));

      // Filter active (non-voided) exchanges by branch
      const allFetchedExchanges = exchangeRes.rows
        .filter((r) => !isVoidedNote(toNullableStr(r.note)))
        .map((r) => {
          const digBranch = accountBranchMap.get(toNum(r.digital_account_id)) || "all";
          const cashBranch = accountBranchMap.get(toNum(r.cash_account_id)) || "all";
          const resolvedBranch = digBranch !== "all" ? digBranch : cashBranch;
          return {
            type: toStr(r.type) === "digital_to_cash" ? "digital_to_cash" : "cash_to_digital",
            principal: toNum(r.principal_amount),
            fee: toNum(r.admin_fee),
            branch_id: resolvedBranch,
            created_at: toStr(r.created_at),
          };
        });
      const allActiveExchanges = allFetchedExchanges.filter(
        (e) => e.created_at >= range.startIso && e.created_at <= range.endIso
      );
      const validExchanges = allActiveExchanges.filter((e) => matchesBranch(e.branch_id, branchId));
      const monthExchanges = allFetchedExchanges.filter(
        (e) =>
          e.created_at >= monthRange.startIso &&
          e.created_at <= monthRange.endIso &&
          matchesBranch(e.branch_id, branchId)
      );

      // Filter incomes cleanly (avoid double-counting exchange_admin & retail_sale, exclude voided,
      // and strictly attribute retail_sale POS profit per branch!)
      const allFetchedIncomes = incomesRes.rows
        .filter((r) => !isVoidedNote(toNullableStr(r.description)))
        .map((r) => {
          const sourceType = toStr(r.source_type);
          const rawBranch = toStr(r.branch_id, "all");
          const resolvedBranch =
            sourceType === "retail_sale" && rawBranch === "all"
              ? saleBranchMap.get(toNum(r.source_id)) || "all"
              : rawBranch;
          return {
            amount: toNum(r.amount),
            source_type: sourceType,
            branch_id: resolvedBranch,
            created_at: toStr(r.created_at),
          };
        })
        .filter((i) => {
          if (i.source_type === "retail_sale" && branchId !== "all") {
            return i.branch_id === branchId;
          }
          return matchesBranch(i.branch_id, branchId);
        });

      const allIncomes = allFetchedIncomes.filter(
        (i) => i.created_at >= range.startIso && i.created_at <= range.endIso
      );
      const retailProfitAmount = allIncomes
        .filter((i) => i.source_type === "retail_sale")
        .reduce((s, i) => s + i.amount, 0);
      const ppobProfitItems = allIncomes.filter((i) => i.source_type === "ppob_profit");
      const ppobProfitAmount = ppobProfitItems.reduce((s, i) => s + i.amount, 0);
      const monthPpobItems = allFetchedIncomes.filter(
        (i) =>
          i.source_type === "ppob_profit" &&
          i.created_at >= monthRange.startIso &&
          i.created_at <= monthRange.endIso
      );
      const otherIncomeItems = allIncomes.filter(
        (i) => i.source_type !== "exchange_admin" && i.source_type !== "retail_sale" && i.source_type !== "ppob_profit"
      );
      const otherIncomeAmount = otherIncomeItems.reduce((s, i) => s + i.amount, 0);

      const retailSalesAmount = validSales.reduce((s, x) => s + x.total, 0);
      const exchangeFeeAmount = validExchanges.reduce((s, x) => s + x.fee, 0);
      const exchangePrincipalAmount = validExchanges.reduce((s, x) => s + x.principal, 0);

      // Total inflow = Retail revenue + Agency exchange admin profit + PPOB profit + Other non-duplicate incomes (zero double-counting!)
      const totalInflow = retailSalesAmount + exchangeFeeAmount + ppobProfitAmount + otherIncomeAmount;
      const totalProfit = retailProfitAmount + exchangeFeeAmount + ppobProfitAmount + otherIncomeAmount;

      // Filter active (non-voided) expenses by branch
      const allExpenses = expensesRes.rows
        .filter((e) => !isVoidedNote(toNullableStr(e.description)))
        .map((e) => {
          const explicitBranch = toStr(e.branch_id, "all");
          const accBranch = e.account_id ? accountBranchMap.get(toNum(e.account_id)) || "all" : "all";
          return {
            amount: toNum(e.amount),
            category: toStr(e.category).toLowerCase(),
            branch_id: explicitBranch !== "all" ? explicitBranch : accBranch,
            created_at: toStr(e.created_at),
          };
        });
      const validExpenses = allExpenses.filter((e) => matchesBranch(e.branch_id, branchId));
      const totalOutflow = validExpenses.reduce((s, x) => s + x.amount, 0);

      const stockExpense = validExpenses
        .filter((e) => e.category.includes("stok") || e.category.includes("belanja") || e.category.includes("kulakan"))
        .reduce((s, e) => s + e.amount, 0);

      const operationalExpense = validExpenses
        .filter(
          (e) =>
            e.category.includes("operasional") ||
            e.category.includes("listrik") ||
            e.category.includes("internet") ||
            e.category.includes("sewa")
        )
        .reduce((s, e) => s + e.amount, 0);

      const transferExpense = validExpenses
        .filter((e) => e.category.includes("transfer") || e.category.includes("admin"))
        .reduce((s, e) => s + e.amount, 0);

      const otherExpense = Math.max(0, totalOutflow - (stockExpense + operationalExpense + transferExpense));
      const surplus = totalInflow - totalOutflow;

      // Accurate TODAY metrics (WIB)
      const isToday = (iso: string) => iso >= todayRange.startIso && iso <= todayRange.endIso;
      const todaySales = validSales.filter((s) => isToday(s.created_at)).reduce((s, x) => s + x.total, 0);
      const todayExList = allFetchedExchanges.filter(
        (e) => isToday(e.created_at) && matchesBranch(e.branch_id, branchId)
      );
      const todayExFees = todayExList.reduce((s, x) => s + x.fee, 0);
      const todayExVolume = todayExList.reduce((s, x) => s + x.principal, 0);
      const todayC2D = todayExList.filter((e) => e.type === "cash_to_digital");
      const todayD2C = todayExList.filter((e) => e.type === "digital_to_cash");
      const todayPpobList = allFetchedIncomes.filter(
        (i) => i.source_type === "ppob_profit" && isToday(i.created_at)
      );
      const todayPpobFee = todayPpobList.reduce((s, x) => s + x.amount, 0);
      const monthPpobFee = monthPpobItems.reduce((s, x) => s + x.amount, 0);
      const financialServiceFee = {
        todayFee: todayExFees + todayPpobFee,
        todayCount: todayExList.length + todayPpobList.length,
        todayVolume: todayExVolume,
        todayCashToDigitalFee: todayC2D.reduce((s, x) => s + x.fee, 0),
        todayCashToDigitalCount: todayC2D.length,
        todayDigitalToCashFee: todayD2C.reduce((s, x) => s + x.fee, 0),
        todayDigitalToCashCount: todayD2C.length,
        todayPpobFee,
        todayPpobCount: todayPpobList.length,
        monthFee: monthExchanges.reduce((s, x) => s + x.fee, 0) + monthPpobFee,
        monthCount: monthExchanges.length + monthPpobItems.length,
        monthPpobFee,
        monthPpobCount: monthPpobItems.length,
        periodFee: exchangeFeeAmount + ppobProfitAmount,
        periodCount: validExchanges.length + ppobProfitItems.length,
      };
      const todayOtherInc = otherIncomeItems.filter((i) => isToday(i.created_at)).reduce((s, x) => s + x.amount, 0);
      const todayRetailProfit = allIncomes
        .filter((i) => i.source_type === "retail_sale" && isToday(i.created_at))
        .reduce((s, x) => s + x.amount, 0);

      const todayIncome = todaySales + todayExFees + todayPpobFee + todayOtherInc;
      const todayProfit = todayRetailProfit + todayExFees + todayPpobFee + todayOtherInc;
      const todayExpense = validExpenses.filter((e) => isToday(e.created_at)).reduce((s, x) => s + x.amount, 0);

      const incomeItems = [
        { id: "inc-1", name: "Penjualan Toko (Ritel)", amount: retailSalesAmount, iconName: "ShoppingBag", color: "#38bdf8" },
        { id: "inc-2", name: "Volume Tukar Saldo", amount: exchangePrincipalAmount, iconName: "Coins", color: "#2dd4bf" },
        { id: "inc-3", name: "Laba Fee Jasa & PPOB", amount: exchangeFeeAmount + ppobProfitAmount, iconName: "ArrowLeftRight", color: "#818cf8" },
        { id: "inc-4", name: "Pemasukan Lainnya", amount: otherIncomeAmount, iconName: "Coffee", color: "#64748b" },
      ];
      const totalIncomeVolume = incomeItems.reduce((s, i) => s + i.amount, 0);
      const breakdownIncome = incomeItems.map((item) => ({
        ...item,
        pct: totalIncomeVolume > 0 ? Math.round((item.amount / totalIncomeVolume) * 100) : 0,
      }));

      const outcomeItems = [
        { id: "out-1", name: "Belanja Stok Produk", amount: stockExpense, iconName: "ShoppingBag", color: "#fb7185" },
        { id: "out-2", name: "Operasional & Utilitas", amount: operationalExpense, iconName: "Receipt", color: "#38bdf8" },
        { id: "out-3", name: "Biaya Transfer & Admin", amount: transferExpense, iconName: "ArrowLeftRight", color: "#818cf8" },
        { id: "out-4", name: "Pengeluaran Kasir Lainnya", amount: otherExpense, iconName: "PiggyBank", color: "#64748b" },
      ];
      const totalOutcomeVolume = outcomeItems.reduce((s, i) => s + i.amount, 0);
      const breakdownOutcome = outcomeItems.map((item) => ({
        ...item,
        pct: totalOutcomeVolume > 0 ? Math.round((item.amount / totalOutcomeVolume) * 100) : 0,
      }));

      // Real per-branch metrics (zero fake ratios!)
      const branchBreakdown = branches.map((br) => {
        const brAccounts = accounts.filter((a) => a.branch_id === br.id);
        const brMoney = brAccounts.reduce((s, a) => s + a.balance, 0);
        const brTodaySales = allSales
          .filter((s) => s.branch_id === br.id && isToday(s.created_at))
          .reduce((sum, x) => sum + x.total, 0);
        const brTodayFees = allActiveExchanges
          .filter((e) => e.branch_id === br.id && isToday(e.created_at))
          .reduce((sum, x) => sum + x.fee, 0);
        const brTodayExp = allExpenses
          .filter((e) => e.branch_id === br.id && isToday(e.created_at))
          .reduce((sum, x) => sum + x.amount, 0);

        return {
          branchId: br.id,
          branchName: br.name,
          totalMoney: brMoney,
          todayIncome: brTodaySales + brTodayFees,
          todayExpense: brTodayExp,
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
          todayIncome,
          todayExpense,
          todayProfit,
          totalProfit,
          financialServiceFee,
          dailyAverage: totalInflow,
          periodLabel: range.label,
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
        return { success: true, data: [], auditSummary: { status: "OK", totalDiscrepancy: 0, balancedAccounts: 0, totalAccounts: 0 } };
      }

      const todayRange = getWibRange("today");

      const db = await getDb();
      const [branches, accountsRes, mutationsRes, ledgerAuditMap] = await Promise.all([
        getBranches(),
        db.execute("SELECT id, account_name, balance, image_url, branch_id FROM accounts WHERE is_active = 1 ORDER BY id ASC"),
        db.execute({
          sql: "SELECT account_id, mutation_type, amount FROM account_mutations WHERE created_at >= ?",
          args: [todayRange.startIso],
        }),
        computeAccountLedgerAudit(db),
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

        const audit = ledgerAuditMap.get(accId);
        const ledgerBalance = audit ? audit.ledgerBalance : current;
        const auditDiscrepancy = Math.round(current - ledgerBalance);
        const isBalanced = Math.abs(auditDiscrepancy) < 1;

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
          ledger_balance: ledgerBalance,
          audit_discrepancy: auditDiscrepancy,
          is_balanced: isBalanced,
        };
      });

      if (branchId !== "all") {
        result = result.filter((r) => r.branch_id === branchId || r.branch_id === "all");
      }

      const totalDiscrepancy = result.reduce((s, r) => s + Math.abs(r.audit_discrepancy), 0);
      const balancedAccounts = result.filter((r) => r.is_balanced).length;

      return {
        success: true,
        data: result,
        auditSummary: {
          status: totalDiscrepancy === 0 ? "OK" : "WARNING",
          totalDiscrepancy,
          balancedAccounts,
          totalAccounts: result.length,
        },
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  });
