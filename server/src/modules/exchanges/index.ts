import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";
import { ExchangeRequestSchema } from "../../types/schema";

export const exchangesModule = new Elysia({ prefix: "/exchanges" })
  .get("/", async () => {
    if (!isSupabaseConfigured()) return { success: false, data: [] };
    const { data, error } = await supabase
      .from("exchange_transactions")
      .select("*, digital_account:accounts!exchange_transactions_digital_account_id_fkey(*), cash_account:accounts!exchange_transactions_cash_account_id_fkey(*)")
      .order("created_at", { ascending: false });

    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  })
  .get("/calculate-fee", async ({ query }) => {
    const amount = Number(query.amount);
    if (!amount || amount <= 0) return { success: true, data: { fee: 0, total: 0 } };

    if (!isSupabaseConfigured()) {
      // Fallback local fee logic
      let fee = 2000;
      if (amount >= 100000 && amount < 500000) fee = 3000;
      else if (amount >= 500000 && amount < 3000000) fee = 5000;
      else if (amount >= 3000000) fee = 10000;
      return { success: true, data: { fee, total: amount + fee } };
    }

    const { data: tiers } = await supabase
      .from("fee_tiers")
      .select("*")
      .eq("fee_type", "exchange_admin")
      .eq("is_active", true)
      .lte("min_amount", amount)
      .order("min_amount", { ascending: false });

    let fee = 0;
    if (tiers && tiers.length > 0) {
      const match = tiers.find((t) => t.max_amount === null || Number(t.max_amount) >= amount);
      if (match) fee = Number(match.fee_amount);
    }

    return { success: true, data: { fee, total: amount + fee } };
  }, {
    query: t.Object({
      amount: t.Numeric()
    })
  })
  .post("/", async ({ body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };

    const { type, cashAccountId, digitalAccountId, principalAmount, adminFee: customFee, customerName, customerPhone, note } = body;
    const principal = Number(principalAmount);

    let adminFee = 0;
    if (customFee !== undefined && customFee !== null && !isNaN(Number(customFee))) {
      adminFee = Number(customFee);
    } else {
      // Calculate fee from tiers
      const { data: tiers } = await supabase
        .from("fee_tiers")
        .select("*")
        .eq("fee_type", "exchange_admin")
        .eq("is_active", true)
        .lte("min_amount", principal)
        .order("min_amount", { ascending: false });

      if (tiers && tiers.length > 0) {
        const match = tiers.find((t) => t.max_amount === null || Number(t.max_amount) >= principal);
        if (match) adminFee = Number(match.fee_amount);
      }
    }

    const totalReceived = principal + adminFee;
    const refNo = `EX-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

    const { data: cashAcc } = await supabase.from("accounts").select("*").eq("id", cashAccountId).single();
    const { data: digitalAcc } = await supabase.from("accounts").select("*").eq("id", digitalAccountId).single();

    if (!cashAcc || !digitalAcc) {
      return { success: false, error: { code: "NOT_FOUND", message: "Rekening tidak valid" } };
    }

    if (type === "cash_to_digital" && Number(digitalAcc.balance) < principal) {
      return { success: false, error: { code: "INSUFFICIENT_FUNDS", message: `Saldo digital (${digitalAcc.account_name}) tidak cukup untuk ditransfer!` } };
    }
    if (type === "digital_to_cash" && Number(cashAcc.balance) < principal) {
      return { success: false, error: { code: "INSUFFICIENT_FUNDS", message: `Uang tunai di laci (${cashAcc.account_name}) tidak cukup!` } };
    }

    // Format customer detail into note if provided
    let finalNote = note || "";
    if (customerName || customerPhone) {
      const custInfo = [customerName, customerPhone].filter(Boolean).join(" - ");
      finalNote = finalNote ? `[${custInfo}] ${finalNote}` : `[${custInfo}]`;
    }

    // 1. Create transaction
    const { data: exRecord, error: exErr } = await supabase
      .from("exchange_transactions")
      .insert({
        reference_no: refNo,
        type,
        cash_account_id: cashAccountId,
        digital_account_id: digitalAccountId,
        principal_amount: principal,
        admin_fee: adminFee,
        total_received: totalReceived,
        note: finalNote,
      })
      .select()
      .single();

    if (exErr) return { success: false, error: { code: exErr.code, message: exErr.message } };

    // 2. Ledger mutations
    if (type === "cash_to_digital") {
      // Kasir terima uang tunai fisik (pokok + fee)
      const newCashBal = Number(cashAcc.balance) + totalReceived;
      await supabase.from("accounts").update({ balance: newCashBal }).eq("id", cashAccountId);
      await supabase.from("account_mutations").insert({
        account_id: cashAccountId,
        mutation_type: "in",
        amount: totalReceived,
        balance_after: newCashBal,
        reference_type: "exchange",
        reference_id: exRecord.id,
        note: `Terima Tunai Exchange (${refNo})`,
      });

      // Kasir transfer digital ke nasabah (pokok)
      const newDigitalBal = Number(digitalAcc.balance) - principal;
      await supabase.from("accounts").update({ balance: newDigitalBal }).eq("id", digitalAccountId);
      await supabase.from("account_mutations").insert({
        account_id: digitalAccountId,
        mutation_type: "out",
        amount: principal,
        balance_after: newDigitalBal,
        reference_type: "exchange",
        reference_id: exRecord.id,
        note: `Transfer Digital Exchange (${refNo})`,
      });
    } else {
      // Nasabah transfer digital ke kasir (pokok + fee)
      const newDigitalBal = Number(digitalAcc.balance) + totalReceived;
      await supabase.from("accounts").update({ balance: newDigitalBal }).eq("id", digitalAccountId);
      await supabase.from("account_mutations").insert({
        account_id: digitalAccountId,
        mutation_type: "in",
        amount: totalReceived,
        balance_after: newDigitalBal,
        reference_type: "exchange",
        reference_id: exRecord.id,
        note: `Terima Saldo Digital Exchange (${refNo})`,
      });

      // Kasir berikan uang tunai fisik ke nasabah (pokok)
      const newCashBal = Number(cashAcc.balance) - principal;
      await supabase.from("accounts").update({ balance: newCashBal }).eq("id", cashAccountId);
      await supabase.from("account_mutations").insert({
        account_id: cashAccountId,
        mutation_type: "out",
        amount: principal,
        balance_after: newCashBal,
        reference_type: "exchange",
        reference_id: exRecord.id,
        note: `Penyerahan Tunai Exchange (${refNo})`,
      });
    }

    // 3. Profit to incomes
    if (adminFee > 0) {
      await supabase.from("incomes").insert({
        date: new Date().toISOString().split("T")[0],
        amount: adminFee,
        source_type: "exchange_admin",
        source_id: exRecord.id,
        description: `Laba admin tukar saldo ${refNo}`,
      });
    }

    return { success: true, data: { referenceNo: refNo, fee: adminFee, total: totalReceived } };
  }, {
    body: ExchangeRequestSchema
  });
