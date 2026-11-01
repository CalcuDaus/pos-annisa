import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";
import { 
  AccountTransferSchema, 
  AccountCreateSchema, 
  AccountUpdateSchema 
} from "../../types/schema";
import { getAccountBranches, getBranches, saveAccountBranches } from "../branches";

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

  const branchMap = getAccountBranches();
  const branches = getBranches();

  let enriched = (data || []).map((acc: any) => {
    const bId = branchMap[String(acc.id)] || "all";
    let bName = "Tergabung (Semua Cabang)";
    if (bId !== "all") {
      const bObj = branches.find((b: any) => b.id === bId);
      if (bObj) bName = bObj.name;
    }
    return {
      ...acc,
      branch_id: bId,
      branch_name: bName
    };
  });

  if (query?.branchId && query.branchId !== "all") {
    enriched = enriched.filter((acc: any) => acc.branch_id === query.branchId || acc.branch_id === "all");
  }

  return { success: true, data: enriched };
};

const createAccountHandler = async ({ body }: any) => {
  if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
  const { account_name, balance = 0, image_url, is_active = true, branch_id = "all" } = body;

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

  // Save branch mapping
  if (newAccount) {
    const map = getAccountBranches();
    map[String(newAccount.id)] = branch_id;
    saveAccountBranches(map);
  }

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
  .get("/mutations", async ({ query }: any) => {
    if (!isSupabaseConfigured()) return { success: false, data: [] };
    const limit = query?.limit ? Number(query.limit) : 50;
    const branchId = query?.branchId || "all";
    const branchMap = getAccountBranches();
    const branches = getBranches();

    const { data, error } = await supabase
      .from("account_mutations")
      .select("*, account:accounts(*)")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) return { success: false, error: { code: error.code, message: error.message } };

    let enriched = (data || []).map((m: any) => {
      const bId = branchMap[String(m.account_id)] || "all";
      let bName = "Tergabung (Semua Cabang)";
      if (bId !== "all") {
        const bObj = branches.find((b: any) => b.id === bId);
        if (bObj) bName = bObj.name;
      }
      return {
        ...m,
        branch_id: bId,
        branch_name: bName
      };
    });

    if (branchId !== "all") {
      enriched = enriched.filter((m: any) => m.branch_id === branchId || m.branch_id === "all");
    }

    return { success: true, data: enriched };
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

    if (body.branch_id !== undefined) {
      const map = getAccountBranches();
      map[String(id)] = body.branch_id;
      saveAccountBranches(map);
    }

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
  .delete("/:id", async ({ params, query, headers }: any) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const id = Number(params.id);
    const isForce = query?.force === "true" || query?.force === true;
    const role = (headers?.["x-user-role"] || query?.role || "").toLowerCase();

    // Fitur Force Delete khusus untuk role Owner: hapus rekening dan seluruh mutasinya
    if (isForce) {
      if (role && role !== "owner") {
        return { 
          success: false, 
          error: { code: "FORBIDDEN", message: "Akses ditolak: Hanya akun dengan peran Owner yang berhak menghapus paksa rekening beserta mutasinya!" } 
        };
      }

      // 1. Hapus seluruh mutasi rekening ini terlebih dahulu
      const { error: mutError } = await supabase
        .from("account_mutations")
        .delete()
        .eq("account_id", id);

      if (mutError) {
        console.error("Gagal menghapus mutasi rekening:", mutError);
      }

      // 2. Hapus riwayat transfer antar rekening yang melibatkan akun ini jika ada
      await supabase
        .from("account_transfers")
        .delete()
        .or(`from_account_id.eq.${id},to_account_id.eq.${id}`);

      // 3. Hapus pemetaan cabang di file sistem
      const branchMap = getAccountBranches();
      if (branchMap[String(id)]) {
        delete branchMap[String(id)];
        saveAccountBranches(branchMap);
      }

      // 4. Hapus rekening dari tabel accounts Supabase
      const { error: delError } = await supabase.from("accounts").delete().eq("id", id);
      if (delError) {
        return { success: false, error: { code: delError.code, message: delError.message } };
      }

      return { 
        success: true, 
        message: "Rekening dan SELURUH riwayat mutasinya berhasil dihapus paksa secara permanen!" 
      };
    }

    // Normal non-force delete:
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
      return { 
        success: true, 
        isDeactivated: true,
        message: "Rekening dinonaktifkan (karena memiliki riwayat mutasi). Khusus Owner dapat menggunakan Hapus Paksa untuk menghapus permanen beserta mutasinya." 
      };
    } else {
      const branchMap = getAccountBranches();
      if (branchMap[String(id)]) {
        delete branchMap[String(id)];
        saveAccountBranches(branchMap);
      }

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
