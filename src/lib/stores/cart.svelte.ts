import { alertWarning } from "$lib/swal";
export interface CartItem {
  id: number;
  name: string;
  price: number;
  cost_price: number;
  stock: number;
  stock_mode: "tracked" | "unlimited";
  quantity: number;
  subtotal: number;
  profit: number;
}

class CartStore {
  items = $state<CartItem[]>([]);
  total = $derived(this.items.reduce((sum, item) => sum + item.subtotal, 0));
  totalProfit = $derived(this.items.reduce((sum, item) => sum + item.profit, 0));
  totalCount = $derived(this.items.reduce((sum, item) => sum + item.quantity, 0));

  addItem(product: any, quantity: number = 1) {
    const existingIndex = this.items.findIndex((i) => i.id === product.id);
    const cost = Number(product.cost_price) || 0;
    const price = Number(product.price) || 0;
    const stockMode: "tracked" | "unlimited" =
      product.stock_mode === "unlimited" || product.is_unlimited ? "unlimited" : "tracked";
    const isUnlimited = stockMode === "unlimited";

    if (existingIndex > -1) {
      const item = this.items[existingIndex];
      const newQty = item.quantity + quantity;
      if (!isUnlimited && newQty > product.stock) {
        alertWarning("Stok Tidak Cukup", "Stok " + product.name + " tersisa " + product.stock);
        return;
      }
      item.quantity = newQty;
      item.stock_mode = stockMode;
      item.subtotal = item.quantity * price;
      item.profit = (price - cost) * item.quantity;
    } else {
      if (!isUnlimited && quantity > product.stock) {
        alertWarning("Stok Tidak Cukup", "Stok " + product.name + " tersisa " + product.stock);
        return;
      }
      this.items.push({
        id: product.id,
        name: product.name,
        price,
        cost_price: cost,
        stock: Number(product.stock) || 0,
        stock_mode: stockMode,
        quantity,
        subtotal: quantity * price,
        profit: (price - cost) * quantity,
      });
    }
  }

  updateQuantity(productId: number, quantity: number) {
    const item = this.items.find((i) => i.id === productId);
    if (!item) return;

    if (quantity <= 0) {
      this.removeItem(productId);
      return;
    }

    if (item.stock_mode !== "unlimited" && quantity > item.stock) {
      alertWarning("Batas Stok Tercapai", "Maksimal stok tersisa " + item.stock);
      return;
    }

    item.quantity = quantity;
    item.subtotal = quantity * item.price;
    item.profit = (item.price - item.cost_price) * quantity;
  }

  removeItem(productId: number) {
    this.items = this.items.filter((i) => i.id !== productId);
  }

  clear() {
    this.items = [];
  }
}

export const cart = new CartStore();
