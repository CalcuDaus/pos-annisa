import { Elysia } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";
import { SalesMoneySchema } from "../../types/schema";

export const salesMoneyModule = new Elysia({ prefix: "/sales-money" })
  .post("/", async ({ body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };

    const { accountId, amount, typeTransaction, isProfit, note } = body;
    const numAmount = Number(amount);

    const { data: account } = await supabase.from("accounts").select("*").eq("id", accountId).single();
    if (!account) return { success: false, error: { code: "NOT_FOUND", message: "Rekening tidak ditemukan" } };

    if (typeTransaction === "out" && Number(account.balance) < numAmount) {
      return { success: false, error: { code: "INSUFFICIENT_FUNDS", message: "Saldo rekening tidak mencukupi" } };
    }

    const newBalance = typeTransaction === "in" ? Number(account.balance) + numAmount : Number(account.balance) - numAmount;
    await supabase.from("accounts").update({ balance: newBalance }).eq("id", accountId);

    // Calculate dynamic fee
    let fee = 2000;
    if (numAmount >= 100000 && numAmount < 500000) fee = 3000;
    else if (numAmount >= 500000 && numAmount < 3000000) fee = 5000;
    else if (numAmount >= 3000000) fee = 10000;

    const { data: mutation, error: mutErr } = await supabase
      .from("account_mutations")
      .insert({
        account_id: accountId,
        mutation_type: typeTransaction,
        amount: numAmount,
        balance_after: newBalance,
        reference_type: "money_tx",
        note: note || (typeTransaction === "in" ? "Setor Uang Kasir" : "Tarik Uang Kasir"),
      })
      .select()
      .single();

    if (mutErr) return { success: false, error: { code: mutErr.code, message: mutErr.message } };

    const today = new Date().toISOString().split("T")[0];
    if (isProfit === "profit") {
      await supabase.from("incomes").insert({
        date: today,
        amount: fee,
        source_type: "money_profit",
        source_id: mutation.id,
        description: "Laba jasa transaksi keuangan",
      });
    } else if (isProfit === "not_profit") {
      await supabase.from("expenses").insert({
        date: today,
        amount: fee,
        category: "Transaksi Keuangan",
        description: "Beban transaksi keuangan operasional",
      });
    } else if (isProfit === "manual") {
      await supabase.from("expenses").insert({
        date: today,
        amount: 0,
        category: "Tf Pribadi",
        description: "Transaksi pribadi",
      });
    }

    return { success: true, data: { balanceAfter: newBalance, fee } };
  }, {
    body: SalesMoneySchema
  });
