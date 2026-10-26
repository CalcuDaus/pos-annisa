import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";

export const depositsModule = new Elysia({ prefix: "/deposits" })
  .get("/", async () => {
    if (!isSupabaseConfigured()) return { success: false, data: [] };
    const { data, error } = await supabase.from("deposits").select("*, customer:customers(*)").order("created_at", { ascending: false });
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  })
  .post("/", async ({ body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data, error } = await supabase.from("deposits").insert(body).select().single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  }, {
    body: t.Object({
      customer_id: t.Numeric(),
      amount: t.Numeric(),
      note: t.Optional(t.String()),
    })
  })
  .post("/:id/withdraw", async ({ params, body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data: dep } = await supabase.from("deposits").select("*").eq("id", params.id).single();
    if (!dep) return { success: false, error: { code: "NOT_FOUND", message: "Titipan tidak ditemukan" } };

    if (Number(dep.amount) < Number(body.amount)) {
      return { success: false, error: { code: "INSUFFICIENT_FUNDS", message: "Jumlah penarikan melebihi saldo titipan" } };
    }

    const newAmount = Number(dep.amount) - Number(body.amount);
    const { data, error } = await supabase.from("deposits").update({ amount: newAmount, updated_at: new Date().toISOString() }).eq("id", params.id).select().single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  }, {
    body: t.Object({ amount: t.Numeric() })
  })
  .post("/:id/payoff", async ({ params }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data, error } = await supabase.from("deposits").update({ amount: 0, updated_at: new Date().toISOString() }).eq("id", params.id).select().single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  });
