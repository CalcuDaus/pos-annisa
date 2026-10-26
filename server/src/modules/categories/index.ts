import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";

export const categoriesModule = new Elysia({ prefix: "/categories" })
  .get("/", async () => {
    if (!isSupabaseConfigured()) {
      return {
        success: true,
        data: [
          { id: 1, name: "Alat Tulis", created_at: new Date().toISOString(), product_count: 2 },
          { id: 2, name: "Buku & Kertas", created_at: new Date().toISOString(), product_count: 1 },
          { id: 3, name: "Voucher & Pulsa", created_at: new Date().toISOString(), product_count: 2 },
        ],
      };
    }

    const { data: categories, error } = await supabase
      .from("categories")
      .select("*, products(id)")
      .order("name", { ascending: true });

    if (error) {
      return { success: false, error: { code: error.code, message: error.message } };
    }

    const formatted = (categories || []).map((c: any) => ({
      id: c.id,
      name: c.name,
      created_at: c.created_at,
      product_count: c.products ? c.products.length : 0,
    }));

    return { success: true, data: formatted };
  })
  .post("/", async ({ body }) => {
    if (!isSupabaseConfigured()) {
      return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    }

    const { data, error } = await supabase
      .from("categories")
      .insert({ name: body.name.trim() })
      .select()
      .single();

    if (error) {
      return { success: false, error: { code: error.code, message: error.message } };
    }

    return { success: true, data };
  }, {
    body: t.Object({
      name: t.String(),
    }),
  })
  .put("/:id", async ({ params, body }) => {
    if (!isSupabaseConfigured()) {
      return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    }

    const { data, error } = await supabase
      .from("categories")
      .update({ name: body.name.trim() })
      .eq("id", params.id)
      .select()
      .single();

    if (error) {
      return { success: false, error: { code: error.code, message: error.message } };
    }

    return { success: true, data };
  }, {
    body: t.Object({
      name: t.String(),
    }),
  })
  .delete("/:id", async ({ params }) => {
    if (!isSupabaseConfigured()) {
      return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    }

    // Check if products exist in category
    const { count } = await supabase
      .from("products")
      .select("*", { count: "exact", head: true })
      .eq("category_id", params.id);

    if (count && count > 0) {
      return {
        success: false,
        error: {
          code: "HAS_PRODUCTS",
          message: `Kategori tidak dapat dihapus karena masih digunakan oleh ${count} produk.`,
        },
      };
    }

    const { error } = await supabase
      .from("categories")
      .delete()
      .eq("id", params.id);

    if (error) {
      return { success: false, error: { code: error.code, message: error.message } };
    }

    return { success: true, message: "Kategori berhasil dihapus" };
  });
