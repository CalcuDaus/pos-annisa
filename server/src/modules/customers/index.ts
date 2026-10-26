import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";

export const customersModule = new Elysia({ prefix: "/customers" })
  .get("/", async () => {
    if (!isSupabaseConfigured()) return { success: false, data: [] };
    const { data, error } = await supabase.from("customers").select("*").order("name");
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  })
  .post("/", async ({ body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data, error } = await supabase.from("customers").insert(body).select().single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  }, {
    body: t.Object({
      name: t.String(),
      phone: t.Optional(t.String()),
      email: t.Optional(t.String()),
      address: t.Optional(t.String()),
    })
  });
