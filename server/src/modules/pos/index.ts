import { Elysia, t } from "elysia";
import { supabase, isSupabaseConfigured } from "../../config/supabase";
import { CheckoutRequestSchema } from "../../types/schema";
import { getBranchStocks, saveBranchStocks } from "../branches";

export const posModule = new Elysia({ prefix: "/pos" })
  .post("/checkout", async ({ body }: any) => {
    if (!isSupabaseConfigured()) {
      return { success: false, error: { code: "CONFIG_ERROR", message: "Supabase belum dikonfigurasi di .env" } };
    }

    const { customerId, accountId, paymentMethod, payment, items, branchId = "cabang-1" } = body;
    if (!items || items.length === 0) {
      return { success: false, error: { code: "EMPTY_CART", message: "Keranjang belanja kosong" } };
    }

    // 1. Verify products & stock
    const productIds = items.map((i: any) => i.productId);
    const { data: products, error: pError } = await supabase
      .from("products")
      .select("*")
      .in("id", productIds);

    if (pError || !products) {
      return { success: false, error: { code: "PRODUCT_ERROR", message: "Gagal memverifikasi produk" } };
    }

    const productMap = new Map((products as any[]).map((p: any) => [p.id, p]));
    const branchStocks = getBranchStocks();
    let totalAmount = 0;
    let totalProfit = 0;
    const saleItemsData: any[] = [];
    const stockUpdates: any[] = [];

    for (const item of items) {
      const prod: any = productMap.get(item.productId);
      if (!prod) {
        return { success: false, error: { code: "NOT_FOUND", message: `Produk ID ${item.productId} tidak ditemukan` } };
      }
      
      // Check branch-specific stock
      const curBranchStock = branchStocks[String(prod.id)]?.[branchId] ?? prod.stock;
      if (curBranchStock < item.quantity) {
        return { success: false, error: { code: "OUT_OF_STOCK", message: `Stok ${prod.name} di cabang ini tidak mencukupi (sisa: ${curBranchStock})` } };
      }

      const subtotal = Number(prod.price) * Number(item.quantity);
      const profit = (Number(prod.price) - Number(prod.cost_price)) * Number(item.quantity);

      totalAmount += subtotal;
      totalProfit += profit;

      saleItemsData.push({
        product_id: prod.id,
        quantity: item.quantity,
        cost_price: prod.cost_price,
        price: prod.price,
        profit,
        subtotal,
      });

      stockUpdates.push({
        id: prod.id,
        newStock: Math.max(0, prod.stock - item.quantity),
      });

      // Deduct branch stock
      if (!branchStocks[String(prod.id)]) {
        branchStocks[String(prod.id)] = { "cabang-1": prod.stock, "cabang-2": 0 };
      }
      branchStocks[String(prod.id)][branchId] = Math.max(0, curBranchStock - item.quantity);
    }

    if (Number(payment) < totalAmount) {
      return { success: false, error: { code: "INSUFFICIENT_PAYMENT", message: "Jumlah bayar kurang dari total belanja" } };
    }

    // Save deducted branch stocks
    saveBranchStocks(branchStocks);

    const change = Number(payment) - totalAmount;
    const invoice = `INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

    // 2. Create Sale Master
    const { data: sale, error: saleErr } = await supabase
      .from("sales")
      .insert({
        invoice,
        customer_id: customerId || null,
        account_id: accountId,
        total: totalAmount,
        payment,
        change,
        payment_method: paymentMethod,
      })
      .select()
      .single();

    if (saleErr || !sale) {
      return { success: false, error: { code: "SALE_ERROR", message: saleErr?.message || "Gagal menyimpan invoice" } };
    }

    // 3. Insert Sale Items
    const itemsToInsert = saleItemsData.map((d) => ({ ...d, sale_id: sale.id }));
    await supabase.from("sale_items").insert(itemsToInsert);

    // 4. Update Stock & Log
    for (const update of stockUpdates) {
      await supabase.from("products").update({ stock: update.newStock }).eq("id", update.id);
      await supabase.from("inventory_logs").insert({
        product_id: update.id,
        change_type: "sale",
        quantity: update.newStock,
        note: `Penjualan kasir invoice ${invoice}`,
      });
    }

    // 5. Credit Account Balance
    const { data: acc } = await supabase.from("accounts").select("*").eq("id", accountId).single();
    if (acc) {
      const newBal = Number(acc.balance) + totalAmount;
      await supabase.from("accounts").update({ balance: newBal }).eq("id", accountId);
      await supabase.from("account_mutations").insert({
        account_id: accountId,
        mutation_type: "in",
        amount: totalAmount,
        balance_after: newBal,
        reference_type: "retail_sale",
        reference_id: sale.id,
        note: `Penjualan Ritel POS ${invoice}`,
      });
    }

    // 6. Record Profit to Incomes
    if (totalProfit > 0) {
      await supabase.from("incomes").insert({
        date: new Date().toISOString().split("T")[0],
        amount: totalProfit,
        source_type: "retail_sale",
        source_id: sale.id,
        description: `Laba kotor penjualan ${invoice}`,
      });
    }

    return {
      success: true,
      data: {
        invoice,
        total: totalAmount,
        payment,
        change,
        itemsCount: items.length,
        saleId: sale.id,
      },
    };
  }, {
    body: CheckoutRequestSchema
  });
