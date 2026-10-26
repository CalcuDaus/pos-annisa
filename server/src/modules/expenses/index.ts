import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";

export const expensesModule = new Elysia({ prefix: "/expenses" })
  .get("/", async () => {
    if (!isSupabaseConfigured()) return { success: false, data: [] };
    const { data, error } = await supabase.from("expenses").select("*").order("date", { ascending: false });
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  })
  .post("/", async ({ body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data, error } = await supabase.from("expenses").insert(body).select().single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  }, {
    body: t.Object({
      date: t.String(),
      amount: t.Numeric(),
      category: t.String(),
      description: t.Optional(t.String()),
    })
  });
