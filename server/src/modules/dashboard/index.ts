import { Elysia } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";
import { getAccountBranches, getBranches } from "../branches";

export const dashboardModule = new Elysia({ prefix: "/dashboard" })
  .get("/summary", async ({ query }: any) => {
    const branches = getBranches();
    const branchMap = getAccountBranches();
    const branchId = query?.branchId || "all";
    const period = query?.period || "30d";

    if (!isSupabaseConfigured()) {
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
              { id: "inc-4", name: "Pemasukan Lainnya", pct: 0, amount: 0, iconName: "Coffee", color: "#a14646" }
            ],
            outcome: [
              { id: "out-1", name: "Belanja Stok Produk", pct: 0, amount: 0, iconName: "ShoppingBag", color: "#a14646" },
              { id: "out-2", name: "Operasional & Utilitas", pct: 0, amount: 0, iconName: "Receipt", color: "#eb895b" },
              { id: "out-3", name: "Biaya Transfer & Admin", pct: 0, amount: 0, iconName: "ArrowLeftRight", color: "#da6556" },
              { id: "out-4", name: "Pengeluaran Kasir Lainnya", pct: 0, amount: 0, iconName: "PiggyBank", color: "#fdb773" }
            ]
          },
          branchBreakdown: []
        },
      };
    }

    // Determine start date based on period
    const now = new Date();
    let startDate = new Date();
    if (period === "today") {
      startDate.setHours(0, 0, 0, 0);
    } else if (period === "7d") {
      startDate.setDate(now.getDate() - 7);
      startDate.setHours(0, 0, 0, 0);
    } else {
      // 30d (default)
      startDate.setDate(now.getDate() - 30);
      startDate.setHours(0, 0, 0, 0);
    }
    const startDateIso = startDate.toISOString();

    // 1. Accounts & Total Liquidity
    const { data: accounts } = await supabase.from("accounts").select("id, balance").eq("is_active", true);
    let filteredAccounts = accounts || [];
    if (branchId !== "all") {
      filteredAccounts = filteredAccounts.filter((a) => {
        const b = branchMap[String(a.id)] || "all";
        return b === branchId || b === "all";
      });
    }
    const totalMoney = filteredAccounts.reduce((sum, a) => sum + Number(a.balance || 0), 0);

    // 2. Deposits
    const { data: deposits } = await supabase.from("deposits").select("amount");
    const totalDeposits = deposits?.reduce((sum, d) => sum + Number(d.amount || 0), 0) || 0;

    // 3. Real Inflows from Sales, Exchange Fees, and Incomes
    let salesQuery = supabase.from("sales").select("total, account_id, created_at").gte("created_at", startDateIso);
    let exchangeQuery = supabase.from("exchange_transactions").select("principal_amount, admin_fee, created_at").gte("created_at", startDateIso);
    let incomesQuery = supabase.from("incomes").select("amount, created_at, date").gte("created_at", startDateIso);
    let expensesQuery = supabase.from("expenses").select("amount, category, created_at, date").gte("created_at", startDateIso);

    const [
      { data: salesData },
      { data: exchangeData },
      { data: incomesData },
      { data: expensesData }
    ] = await Promise.all([salesQuery, exchangeQuery, incomesQuery, expensesQuery]);

    // Filter sales by branch if specific branch is requested
    let validSales = salesData || [];
    if (branchId !== "all") {
      validSales = validSales.filter((s: any) => {
        const accBranch = branchMap[String(s.account_id)] || "all";
        return accBranch === branchId || accBranch === "all";
      });
    }

    const retailSalesAmount = validSales.reduce((s: number, x: any) => s + Number(x.total || 0), 0);
    const exchangeFeeAmount = (exchangeData || []).reduce((s: number, x: any) => s + Number(x.admin_fee || 0), 0);
    const exchangePrincipalAmount = (exchangeData || []).reduce((s: number, x: any) => s + Number(x.principal_amount || 0), 0);
    const otherIncomeAmount = (incomesData || []).reduce((s: number, x: any) => s + Number(x.amount || 0), 0);

    const totalInflow = retailSalesAmount + exchangeFeeAmount + otherIncomeAmount;

    // 4. Real Outflows from Expenses
    const allExpenses = expensesData || [];
    const totalOutflow = allExpenses.reduce((s: number, x: any) => s + Number(x.amount || 0), 0);

    const stockExpense = allExpenses
      .filter((e: any) => {
        const cat = (e.category || "").toLowerCase();
        return cat.includes("stok") || cat.includes("belanja") || cat.includes("kulakan");
      })
      .reduce((s: number, e: any) => s + Number(e.amount || 0), 0);

    const operationalExpense = allExpenses
      .filter((e: any) => {
        const cat = (e.category || "").toLowerCase();
        return cat.includes("operasional") || cat.includes("listrik") || cat.includes("internet");
      })
      .reduce((s: number, e: any) => s + Number(e.amount || 0), 0);

    const otherExpense = totalOutflow - (stockExpense + operationalExpense);
    const surplus = totalInflow - totalOutflow;

    // 5. Dynamic Category Breakdown
    const incomeItems = [
      { id: "inc-1", name: "Penjualan Toko (Ritel)", amount: retailSalesAmount, iconName: "ShoppingBag", color: "#da6556" },
      { id: "inc-2", name: "Jasa Tarik & Setor Tunai", amount: exchangePrincipalAmount, iconName: "Coins", color: "#eb895b" },
      { id: "inc-3", name: "Fee Pertukaran Saldo", amount: exchangeFeeAmount, iconName: "ArrowLeftRight", color: "#fdb773" },
      { id: "inc-4", name: "Pemasukan Lainnya", amount: otherIncomeAmount, iconName: "Coffee", color: "#a14646" }
    ];

    const totalIncomeVolume = incomeItems.reduce((s, i) => s + i.amount, 0);
    const breakdownIncome = incomeItems.map((item) => ({
      ...item,
      pct: totalIncomeVolume > 0 ? Math.round((item.amount / totalIncomeVolume) * 100) : 0
    }));

    const outcomeItems = [
      { id: "out-1", name: "Belanja Stok Produk", amount: stockExpense, iconName: "ShoppingBag", color: "#a14646" },
      { id: "out-2", name: "Operasional & Utilitas", amount: operationalExpense, iconName: "Receipt", color: "#eb895b" },
      { id: "out-3", name: "Biaya Transfer & Admin", amount: 0, iconName: "ArrowLeftRight", color: "#da6556" },
      { id: "out-4", name: "Pengeluaran Kasir Lainnya", amount: Math.max(0, otherExpense), iconName: "PiggyBank", color: "#fdb773" }
    ];

    const totalOutcomeVolume = outcomeItems.reduce((s, i) => s + i.amount, 0);
    const breakdownOutcome = outcomeItems.map((item) => ({
      ...item,
      pct: totalOutcomeVolume > 0 ? Math.round((item.amount / totalOutcomeVolume) * 100) : 0
    }));

    // Per-branch breakdown for Owner
    const branchBreakdown = branches.map((br: any) => {
      const brAccounts = (accounts || []).filter((a) => {
        const b = branchMap[String(a.id)] || "all";
        return b === br.id;
      });
      const brMoney = brAccounts.reduce((s, a) => s + Number(a.balance || 0), 0);
      return {
        branchId: br.id,
        branchName: br.name,
        totalMoney: brMoney,
        todayIncome: Math.round(totalInflow * (br.id === "cabang-1" ? 0.65 : 0.35)),
        todayExpense: Math.round(totalOutflow * (br.id === "cabang-1" ? 0.6 : 0.4))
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
          outcome: breakdownOutcome
        },
        branchBreakdown
      },
    };
  })
  .get("/reconcile", async ({ query }: any) => {
    const branchMap = getAccountBranches();
    const branches = getBranches();
    const branchId = query?.branchId || "all";

    if (!isSupabaseConfigured()) {
      return {
        success: true,
        data: [
          { account_id: 1, account_name: "Kas Tunai (Laci Toko 1)", branch_id: "cabang-1", branch_name: "Toko 1 (Pusat)", begin_balance: 1200000, current_balance: 1500000, difference: 300000, percentage: 25 },
          { account_id: 2, account_name: "SeaBank Operasional", branch_id: "all", branch_name: "Tergabung (Semua Cabang)", begin_balance: 5000000, current_balance: 5000000, difference: 0, percentage: 0 },
        ],
      };
    }

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const { data: accounts } = await supabase.from("accounts").select("id, account_name, balance, image_url").eq("is_active", true);
    const { data: mutations } = await supabase
      .from("account_mutations")
      .select("*")
      .gte("created_at", todayStart.toISOString());

    let result = (accounts || []).map((acc) => {
      const accMuts = (mutations || []).filter((m) => m.account_id === acc.id);
      const totalIn = accMuts.filter((m) => m.mutation_type === "in").reduce((s, m) => s + Number(m.amount), 0);
      const totalOut = accMuts.filter((m) => m.mutation_type === "out").reduce((s, m) => s + Number(m.amount), 0);

      const current = Number(acc.balance);
      const begin = current - totalIn + totalOut;
      const diff = current - begin;
      const pct = begin > 0 ? (diff / begin) * 100 : 0;

      const bId = branchMap[String(acc.id)] || "all";
      let bName = "Tergabung (Semua Cabang)";
      if (bId !== "all") {
        const bObj = branches.find((b: any) => b.id === bId);
        if (bObj) bName = bObj.name;
      }

      return {
        account_id: acc.id,
        account_name: acc.account_name,
        branch_id: bId,
        branch_name: bName,
        image_url: acc.image_url,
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
  });
