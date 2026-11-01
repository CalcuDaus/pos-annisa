import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";
import { getBranchStocks, saveBranchStocks } from "../branches";

export const productsModule = new Elysia({ prefix: "/products" })
  .get("/", async ({ query }: any) => {
    if (!isSupabaseConfigured()) {
      return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase belum dikonfigurasi di .env" } };
    }
    const { data, error } = await supabase
      .from("products")
      .select("*, category:categories(*)")
      .order("name", { ascending: true });

    if (error) return { success: false, error: { code: error.code, message: error.message } };

    const branchStocks = getBranchStocks();
    let hasChanges = false;

    const enriched = (data || []).map((p: any) => {
      let bStocks = branchStocks[String(p.id)];
      if (!bStocks) {
        const s1 = Math.ceil(Number(p.stock) * 0.6);
        const s2 = Math.max(0, Number(p.stock) - s1);
        bStocks = { "cabang-1": s1, "cabang-2": s2 };
        branchStocks[String(p.id)] = bStocks;
        hasChanges = true;
      }

      const stockBranch1 = bStocks["cabang-1"] ?? 0;
      const stockBranch2 = bStocks["cabang-2"] ?? 0;
      const totalBranchStock = stockBranch1 + stockBranch2;

      let displayStock = totalBranchStock;
      if (query?.branchId && query.branchId !== "all") {
        displayStock = bStocks[query.branchId] ?? 0;
      }

      return {
        ...p,
        stock: displayStock,
        total_stock: totalBranchStock,
        stock_branch_1: stockBranch1,
        stock_branch_2: stockBranch2,
        branch_stocks: bStocks
      };
    });

    if (hasChanges) {
      saveBranchStocks(branchStocks);
    }

    return { success: true, data: enriched };
  })
  .get("/categories", async () => {
    if (!isSupabaseConfigured()) return { success: false, data: [] };
    const { data, error } = await supabase.from("categories").select("*").order("name");
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  })
  .get("/lookup", async ({ query }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "NOT_FOUND", message: "Supabase unconfigured" } };
    const barcode = query.barcode;
    if (!barcode) return { success: false, error: { code: "BAD_REQUEST", message: "Barcode diperlukan" } };

    const { data, error } = await supabase
      .from("products")
      .select("*, category:categories(*)")
      .or(`barcode.eq.${barcode},product_code.eq.${barcode}`)
      .single();

    if (error || !data) return { success: false, error: { code: "NOT_FOUND", message: "Produk tidak ditemukan" } };
    return { success: true, data };
  }, {
    query: t.Object({
      barcode: t.String()
    })
  })
  .post("/", async ({ body }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data, error } = await supabase.from("products").insert(body).select().single();
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    
    // Log stock
    if (data && data.stock > 0) {
      await supabase.from("inventory_logs").insert({
        product_id: data.id,
        change_type: "add",
        quantity: data.stock,
        note: "Stok awal produk baru",
      });
    }
    return { success: true, data };
  }, {
    body: t.Object({
      name: t.String(),
      product_code: t.String(),
      barcode: t.String(),
      category_id: t.Numeric(),
      cost_price: t.Numeric(),
      price: t.Numeric(),
      stock: t.Numeric(),
      description: t.Optional(t.String()),
      image_url: t.Optional(t.String()),
    })
  })
  .put("/:id", async ({ params, body }: any) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { data, error } = await supabase
      .from("products")
      .update({ ...(body as any), updated_at: new Date().toISOString() })
      .eq("id", params.id)
      .select()
      .single();

    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, data };
  })
  .delete("/:id", async ({ params }) => {
    if (!isSupabaseConfigured()) return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase unconfigured" } };
    const { error } = await supabase.from("products").delete().eq("id", params.id);
    if (error) return { success: false, error: { code: error.code, message: error.message } };
    return { success: true, message: "Produk berhasil dihapus" };
  });
