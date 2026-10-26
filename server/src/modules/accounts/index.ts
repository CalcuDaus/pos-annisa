import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";
import { 
  AccountTransferSchema, 
  AccountCreateSchema, 
  AccountUpdateSchema 
} from "../../types/schema";

const getAccountsHandler = async ({ query }: any) => {
  if (!isSupabaseConfigured()) return { success: false, data: [] };
  let queryBuilder = supabase
    .from("accounts")
    .select("*")
    .order("id", { ascending: true });

  if (query?.all !== "true") {
    queryBuilder = queryBuilder.eq("is_active", true);
  }

  const { data, error } = await queryBuilder;
  if (error) return { success: false, error: { code: error.code, message: error.message } };
  return { success: true, data };
};

const createAccountHandler = async ({ body }: any) => {
  if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
  const { account_name, balance = 0, image_url, is_active = true } = body;

  const { data: newAccount, error } = await supabase
    .from("accounts")
    .insert({
      account_name,
      balance: Number(balance) || 0,
      image_url: image_url || null,
      is_active: is_active ?? true,
    })
    .select()
    .single();

  if (error) return { success: false, error: { code: error.code, message: error.message } };

  // Record initial balance mutation if balance > 0
  if (Number(balance) > 0) {
    await supabase.from("account_mutations").insert({
      account_id: newAccount.id,
      mutation_type: "in",
      amount: Number(balance),
      balance_after: Number(balance),
      reference_type: "initial",
      reference_id: newAccount.id,
      note: `Saldo Awal Pendaftaran Rekening: ${account_name}`,
    });
  }

  return { success: true, data: newAccount };
};

export const accountsModule = new Elysia({ prefix: "/accounts" })
  .get("/", getAccountsHandler)
  .get("/index", getAccountsHandler)
  .post("/", createAccountHandler, { body: AccountCreateSchema })
  .post("/index", createAccountHandler, { body: AccountCreateSchema })
  .get("/mutations", async ({ query }) => {
    if (!isSupabaseConfigured()) return { success: false, data: [] };
    const limit = query?.limit ? Number(query.limit) : 50;
    const { data, error } = await supabase
      .from("account_mutations")
      .select("*, account:accounts(*)")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  })
  .get("/:id", async ({ params }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const id = Number(params.id);
    const { data: account, error } = await supabase.from("accounts").select("*").eq("id", id).single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };

    const { data: mutations } = await supabase
      .from("account_mutations")
      .select("*")
      .eq("account_id", id)
      .order("created_at", { ascending: false })
      .limit(20);

    return { success: true, data: { ...account, recent_mutations: mutations || [] } };
  })
  .put("/:id", async ({ params, body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const id = Number(params.id);
    const updateData: any = { updated_at: new Date().toISOString() };
    if (body.account_name !== undefined) updateData.account_name = body.account_name;
    if (body.image_url !== undefined) updateData.image_url = body.image_url;
    if (body.is_active !== undefined) updateData.is_active = body.is_active;

    const { data, error } = await supabase
      .from("accounts")
      .update(updateData)
      .eq("id", id)
      .select()
      .single();

    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  }, {
    body: AccountUpdateSchema
  })
  .delete("/:id", async ({ params }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const id = Number(params.id);

    const { count } = await supabase
      .from("account_mutations")
      .select("*", { count: "exact", head: true })
      .eq("account_id", id);

    if (count && count > 0) {
      const { data, error } = await supabase
        .from("accounts")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("id", id)
        .select()
        .single();
      if (error) return { success: false, error: { code: error.code, message: error.message } };
      return { success: true, message: "Rekening dinonaktifkan (karena memiliki riwayat mutasi)" };
    } else {
      const { error } = await supabase.from("accounts").delete().eq("id", id);
      if (error) return { success: false, error: { code: error.code, message: error.message } };
      return { success: true, message: "Rekening berhasil dihapus permanen" };
    }
  })
  .post("/transfer", async ({ body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { fromAccountId, toAccountId, amount, transferFee = 0, note } = body;
    if (fromAccountId === toAccountId) {
      return { success: false, error: { code: "BAD_REQUEST", message: "Rekening asal dan tujuan tidak boleh sama" } };
    }

    const { data: sender } = await supabase.from("accounts").select("*").eq("id", fromAccountId).single();
    if (!sender) return { success: false, error: { code: "NOT_FOUND", message: "Rekening pengirim tidak ditemukan" } };

    const totalDeducted = Number(amount) + Number(transferFee);
    if (Number(sender.balance) < totalDeducted) {
      return { success: false, error: { code: "INSUFFICIENT_FUNDS", message: `Saldo ${sender.account_name} tidak mencukupi` } };
    }

    const { data: receiver } = await supabase.from("accounts").select("*").eq("id", toAccountId).single();
    if (!receiver) return { success: false, error: { code: "NOT_FOUND", message: "Rekening tujuan tidak ditemukan" } };

    const refNo = `TF-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

    const { data: transferRecord, error: txError } = await supabase
      .from("account_transfers")
      .insert({
        reference_no: refNo,
        from_account_id: fromAccountId,
        to_account_id: toAccountId,
        amount,
        transfer_fee: transferFee,
        total_deducted: totalDeducted,
        note,
      })
      .select()
      .single();

    if (txError) return { success: false, error: { code: txError.code, message: txError.message } };

    const newSenderBalance = Number(sender.balance) - totalDeducted;
    await supabase.from("accounts").update({ balance: newSenderBalance }).eq("id", fromAccountId);
    await supabase.from("account_mutations").insert({
      account_id: fromAccountId,
      mutation_type: "out",
      amount: totalDeducted,
      balance_after: newSenderBalance,
      reference_type: "transfer",
      reference_id: transferRecord.id,
      note: `Transfer Keluar ke ${receiver.account_name} (${refNo})`,
    });

    const newReceiverBalance = Number(receiver.balance) + Number(amount);
    await supabase.from("accounts").update({ balance: newReceiverBalance }).eq("id", toAccountId);
    await supabase.from("account_mutations").insert({
      account_id: toAccountId,
      mutation_type: "in",
      amount: Number(amount),
      balance_after: newReceiverBalance,
      reference_type: "transfer",
      reference_id: transferRecord.id,
      note: `Transfer Masuk dari ${sender.account_name} (${refNo})`,
    });

    if (transferFee > 0) {
      await supabase.from("expenses").insert({
        date: new Date().toISOString().split("T")[0],
        amount: transferFee,
        category: "Biaya Transfer Antar Bank",
        description: `Biaya admin transfer ${refNo}`,
      });
    }

    return { success: true, data: { referenceNo: refNo } };
  }, {
    body: AccountTransferSchema
  });
