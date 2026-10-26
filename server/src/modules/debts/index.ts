import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";

export const debtsModule = new Elysia({ prefix: "/debts" })
  .get("/", async () => {
    if (!isSupabaseConfigured()) return { success: false, data: [] };
    const { data, error } = await supabase.from("debts").select("*, customer:customers(*)").order("created_at", { ascending: false });
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  })
  .post("/", async ({ body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data, error } = await supabase.from("debts").insert(body).select().single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  }, {
    body: t.Object({
      customer_id: t.Numeric(),
      amount: t.Numeric(),
      note: t.Optional(t.String()),
    })
  })
  .post("/:id/add-amount", async ({ params, body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data: debt } = await supabase.from("debts").select("*").eq("id", params.id).single();
    if (!debt) return { success: false, error: { code: "NOT_FOUND", message: "Data hutang tidak ditemukan" } };

    const newAmount = Number(debt.amount) + Number(body.amount);
    const { data, error } = await supabase.from("debts").update({ amount: newAmount, updated_at: new Date().toISOString() }).eq("id", params.id).select().single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  }, {
    body: t.Object({ amount: t.Numeric() })
  })
  .post("/:id/payoff", async ({ params }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data, error } = await supabase.from("debts").update({ amount: 0, updated_at: new Date().toISOString() }).eq("id", params.id).select().single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  });
