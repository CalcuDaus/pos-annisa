import { Elysia } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";

export const dashboardModule = new Elysia({ prefix: "/dashboard" })
  .get("/summary", async () => {
    if (!isSupabaseConfigured()) {
      return {
        success: true,
        data: {
          totalMoney: 19500000,
          totalDeposits: 500000,
          todayIncome: 145000,
          todayExpense: 25000,
          dailyAverage: 120000,
        },
      };
    }

    const today = new Date().toISOString().split("T")[0];

    const { data: accounts } = await supabase.from("accounts").select("balance").eq("is_active", true);
    const totalMoney = accounts?.reduce((sum, a) => sum + Number(a.balance), 0) || 0;

    const { data: deposits } = await supabase.from("deposits").select("amount");
    const totalDeposits = deposits?.reduce((sum, d) => sum + Number(d.amount), 0) || 0;

    const { data: incomes } = await supabase.from("incomes").select("amount").eq("date", today);
    const todayIncome = incomes?.reduce((sum, i) => sum + Number(i.amount), 0) || 0;

    const { data: expenses } = await supabase.from("expenses").select("amount").eq("date", today);
    const todayExpense = expenses?.reduce((sum, e) => sum + Number(e.amount), 0) || 0;

    return {
      success: true,
      data: {
        totalMoney,
        totalDeposits,
        todayIncome,
        todayExpense,
        dailyAverage: todayIncome,
      },
    };
  })
  .get("/reconcile", async () => {
    if (!isSupabaseConfigured()) {
      return {
        success: true,
        data: [
          { account_id: 1, account_name: "Kas Tunai (Laci)", begin_balance: 1200000, current_balance: 1500000, difference: 300000, percentage: 25 },
          { account_id: 2, account_name: "SeaBank", begin_balance: 5000000, current_balance: 5000000, difference: 0, percentage: 0 },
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

    const result = (accounts || []).map((acc) => {
      const accMuts = (mutations || []).filter((m) => m.account_id === acc.id);
      const totalIn = accMuts.filter((m) => m.mutation_type === "in").reduce((s, m) => s + Number(m.amount), 0);
      const totalOut = accMuts.filter((m) => m.mutation_type === "out").reduce((s, m) => s + Number(m.amount), 0);

      const current = Number(acc.balance);
      const begin = current - totalIn + totalOut;
      const diff = current - begin;
      const pct = begin > 0 ? (diff / begin) * 100 : 0;

      return {
        account_id: acc.id,
        account_name: acc.account_name,
        image_url: acc.image_url,
        begin_balance: begin,
        current_balance: current,
        total_in: totalIn,
        total_out: totalOut,
        difference: diff,
        percentage: Number(pct.toFixed(2)),
      };
    });

    return { success: true, data: result };
  });
