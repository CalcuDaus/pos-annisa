<script lang="ts">
  import { onMount } from "svelte";
  import { 
    Barcode, 
    Search, 
    Trash2, 
    Plus, 
    Minus, 
    CreditCard, 
    RotateCcw, 
    Sparkles,
    UserCheck,
    Check,
    Store,
    X,
    Package,
    ShoppingCart,
    Zap
  } from "lucide-svelte";
  import { api } from "$lib/api";
  import { cart } from "$lib/stores/cart.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { ui } from "$lib/stores/ui.svelte";
  import ReceiptModal from "$lib/components/ReceiptModal.svelte";
  import { alertSuccess, alertError, alertWarning } from "$lib/swal";

  let activeMobileTab = $state<"catalog" | "cart">("catalog");
  let barcodeInput = $state("");
  let searchQuery = $state("");
  let products = $state<any[]>([]);
  let accounts = $state<any[]>([]);
  let selectedAccountId = $state<number>(1);
  let selectedPaymentMethod = $state<"Tunai" | "QRIS">("Tunai");

  let showPayModal = $state(false);
  let showReceiptModal = $state(false);
  let lastInvoiceData = $state<any>(null);

  let cashTender = $state(0);
  let isSubmitting = $state(false);

  let barcodeRef: HTMLInputElement;

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  async function loadInitialData() {
    try {
      const targetBranch = branch.activeBranchId === "all" ? "cabang-1" : branch.activeBranchId;
      const [pRes, aRes] = await Promise.all([
        (api.api.v1.products as any).get({ query: { branchId: targetBranch } }),
        (api.api.v1.accounts as any).get({ query: { branchId: targetBranch } }),
      ]);
      if (pRes.data?.success && pRes.data.data) {
        products = pRes.data.data;
      }
      if (aRes.data?.success && aRes.data.data) {
        accounts = aRes.data.data;
        if (accounts.length > 0) selectedAccountId = accounts[0].id;
      }
    } catch (e) {
      console.error("Failed to load products/accounts:", e);
    }
  }

  $effect(() => {
    // Re-fetch products and accounts when active branch changes
    const _ = branch.activeBranchId;
    loadInitialData();
  });

  async function handleBarcodeSubmit(e: Event) {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;

    // Search locally first
    const localMatch = products.find((p) => p.barcode === code || p.product_code === code);
    if (localMatch) {
      cart.addItem(localMatch);
      barcodeInput = "";
      return;
    }

    // Lookup to API
    try {
      const res = await api.api.v1.products.lookup.get({ query: { barcode: code } });
      if (res.data?.success && res.data.data) {
        cart.addItem(res.data.data);
        barcodeInput = "";
      } else {
        alertWarning("Produk Tidak Ditemukan", "Barcode / SKU " + code + " tidak terdaftar.");
      }
    } catch (err) {
      alertError("Gagal Scan", "Terjadi kesalahan saat memproses barcode.");
    }
  }

  function openCheckout() {
    if (cart.items.length === 0) {
      alertWarning("Keranjang Kosong", "Silakan tambahkan produk terlebih dahulu.");
      return;
    }
    cashTender = cart.total;
    showPayModal = true;
  }

  async function processPayment() {
    if (cashTender < cart.total) {
      alertWarning("Pembayaran Kurang", "Nominal uang yang diterima kurang dari total belanja.");
      return;
    }

    isSubmitting = true;
    try {
      const activeBranch = branch.activeBranchId === "all" ? "cabang-1" : branch.activeBranchId;
      const payload = {
        accountId: selectedAccountId,
        paymentMethod: selectedPaymentMethod,
        payment: Number(cashTender),
        items: cart.items.map((i) => ({ productId: i.id, quantity: i.quantity })),
        branchId: activeBranch
      };

      const res = await (api.api.v1.pos.checkout as any).post(payload);
      if (res.data?.success && res.data.data) {
        lastInvoiceData = {
          invoice: res.data.data.invoice,
          total: res.data.data.total,
          payment: res.data.data.payment,
          change: res.data.data.change,
          paymentMethod: selectedPaymentMethod,
          items: [...cart.items],
        };
        cart.clear();
        showPayModal = false;
        showReceiptModal = true;
        ui.notifyDataChanged();
        loadInitialData();
      } else {
        alertError("Gagal Checkout", res.data?.error?.message || "Kesalahan server");
      }
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message);
    } finally {
      isSubmitting = false;
      setTimeout(() => barcodeRef?.focus(), 300);
    }
  }

  // Keyboard Shortcuts (Space for Checkout, F2 for Search)
  function handleGlobalKeydown(e: KeyboardEvent) {
    if (e.key === " " && !showPayModal && !showReceiptModal && (document.activeElement?.tagName !== "INPUT")) {
      e.preventDefault();
      openCheckout();
    } else if (e.key === "Escape") {
      showPayModal = false;
      showReceiptModal = false;
      barcodeRef?.focus();
    }
  }

  onMount(() => {
    loadInitialData();
    barcodeRef?.focus();
    window.addEventListener("keydown", handleGlobalKeydown);
    return () => window.removeEventListener("keydown", handleGlobalKeydown);
  });

  let filteredProducts = $derived(
    products.filter((p) => 
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.barcode.toLowerCase().includes(searchQuery.toLowerCase())
    )
  );
</script>

<!-- Mobile Tab Switcher (Visible only on mobile <= 768px) -->
<div class="pos-mobile-nav">
  <button 
    type="button" 
    class="pos-mobile-tab-btn" 
    class:is-active={activeMobileTab === 'catalog'}
    onclick={() => activeMobileTab = 'catalog'}
  >
    <Package size={16} /> Katalog ({filteredProducts.length})
  </button>
  <button 
    type="button" 
    class="pos-mobile-tab-btn" 
    class:is-active={activeMobileTab === 'cart'}
    onclick={() => activeMobileTab = 'cart'}
  >
    <ShoppingCart size={16} /> Keranjang ({cart.totalCount}) &bull; {formatRp(cart.total)}
  </button>
</div>

<div class="pos-layout">
  <!-- Left Side: Catalog & Search -->
  <div class="pos-catalog-column" class:pos-col-active={activeMobileTab === 'catalog'}>
    <!-- Scanner Bar with Store Context -->
    <div class="card" style="padding: 0.85rem 1.25rem; display: flex; flex-direction: column; gap: 0.5rem;">
      <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.78rem;">
        <span style="font-weight: 700; color: var(--text-muted);">LOKASI TRANSAKSI KASIR:</span>
        <span class="badge" style="background: rgba(218, 101, 86, 0.15); color: var(--palette-coral); font-weight: 800; border: 1px solid rgba(218, 101, 86, 0.3); display: inline-flex; align-items: center; gap: 0.35rem;">
          <Store size={13} />
          <span>{branch.activeBranchName}</span>
        </span>
      </div>
      <form onsubmit={handleBarcodeSubmit} class="pos-scanner-form">
        <div style="position: relative; flex: 1;">
          <input 
            bind:this={barcodeRef}
            bind:value={barcodeInput}
            class="input input-lg font-mono" 
            placeholder="Scan Barcode fisik atau ketik SKU lalu tekan ENTER..." 
            autocomplete="off"
          />
          <Barcode size={22} class="text-primary" style="position: absolute; right: 14px; top: 14px;" />
        </div>
        <button type="submit" class="btn btn-primary btn-lg">
          <Plus size={18} /> Tambah
        </button>
      </form>
    </div>

    <!-- Product Search & Grid -->
    <div class="card" style="flex: 1; display: flex; flex-direction: column; min-height: 0; padding: 1rem;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem; flex-wrap: wrap; gap: 0.5rem;">
        <div class="pos-search-box">
          <input 
            bind:value={searchQuery}
            class="input text-sm" 
            placeholder="Cari nama barang manual..." 
          />
          <Search size={16} class="text-muted" style="position: absolute; right: 10px; top: 10px;" />
        </div>
        <span class="text-xs text-muted">Ditemukan: {filteredProducts.length} produk</span>
      </div>

      <div style="overflow-y: auto; flex: 1; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 0.75rem; align-content: start;">
        {#each filteredProducts as p}
          <button 
            type="button"
            class="card product-card-tactile" 
            style="padding: 0.85rem; text-align: left; cursor: pointer; display: flex; flex-direction: column; justify-content: space-between; gap: 0.5rem;"
            onclick={() => cart.addItem(p)}
          >
            <div style="display: flex; gap: 0.65rem; align-items: flex-start;">
              {#if p.image_url}
                <img 
                  src={p.image_url} 
                  alt={p.name} 
                  style="width: 42px; height: 42px; object-fit: contain; border-radius: 8px; background: var(--bg-surface); padding: 2px; border: 1px solid var(--border-subtle); box-shadow: var(--shadow-raised); flex-shrink: 0;" 
                />
              {/if}
              <div style="flex: 1; min-width: 0;">
                <div class="badge badge-primary text-xs" style="margin-bottom: 0.25rem;">{p.category?.name || 'Umum'}</div>
                <h4 style="font-size: 0.9rem; line-height: 1.3; font-weight: 700; color: var(--text-main);">{p.name}</h4>
                <p class="font-mono text-xs text-muted">{p.barcode}</p>
              </div>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: flex-end; border-top: 1px solid var(--border-subtle); padding-top: 0.4rem;">
              <span class="font-mono font-bold text-success" style="font-size: 1rem;">{formatRp(p.price)}</span>
              {#if p.stock_mode === "unlimited" || p.is_unlimited}
                <span class="badge" style="background: rgba(14, 165, 233, 0.16); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35); display: inline-flex; align-items: center; gap: 0.2rem; font-weight: 800;">
                  <Zap size={10} /> Non-Stok
                </span>
              {:else if p.stock <= 0}
                <span class="badge badge-danger">Stok Habis</span>
              {:else}
                <span class="badge {p.stock <= 5 ? 'badge-danger' : 'badge-primary'}">Stok: {p.stock}</span>
              {/if}
            </div>
          </button>
        {/each}
      </div>
    </div>
  </div>

  <!-- Right Side: Cashier Cart -->
  <div class="card pos-cart-column" class:pos-col-active={activeMobileTab === 'cart'}>
    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-subtle); padding-bottom: 0.75rem;">
      <h3 style="font-size: 1.15rem; font-weight: 800;">Keranjang Kasir</h3>
      <span class="badge badge-primary">{cart.totalCount} Item</span>
    </div>

    <!-- Cart Item List -->
    <div style="flex: 1; overflow-y: auto; padding: 0.75rem 0; display: flex; flex-direction: column; gap: 0.6rem;">
      {#if cart.items.length === 0}
        <div style="text-align: center; color: var(--text-muted); margin-top: 4rem;">
          <p style="font-size: 0.9rem;">Keranjang masih kosong.</p>
          <p style="font-size: 0.75rem;">Silakan scan barcode atau klik produk di katalog.</p>
        </div>
      {:else}
        {#each cart.items as item}
          <div style="background: var(--bg-input); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 0.65rem 0.85rem;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.35rem;">
              <strong style="font-size: 0.85rem; color: var(--text-main); line-height: 1.2;">{item.name}</strong>
              <button 
                type="button"
                style="background: none; border: none; color: var(--danger); cursor: pointer;"
                onclick={() => cart.removeItem(item.id)}
              >
                <Trash2 size={15} />
              </button>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div style="display: flex; align-items: center; gap: 0.35rem;">
                <button 
                  type="button"
                  class="btn btn-outline btn-sm" 
                  style="padding: 0.15rem 0.45rem;"
                  onclick={() => cart.updateQuantity(item.id, item.quantity - 1)}
                >-</button>
                <span class="font-mono text-sm font-bold" style="width: 28px; text-align: center;">{item.quantity}</span>
                <button 
                  type="button"
                  class="btn btn-outline btn-sm" 
                  style="padding: 0.15rem 0.45rem;"
                  onclick={() => cart.updateQuantity(item.id, item.quantity + 1)}
                >+</button>
              </div>
              <span class="font-mono font-bold" style="font-size: 0.95rem;">{formatRp(item.subtotal)}</span>
            </div>
          </div>
        {/each}
      {/if}
    </div>

    <!-- Total Summary & Checkout Button -->
    <div style="border-top: 1px solid var(--border-subtle); padding-top: 1rem; display: flex; flex-direction: column; gap: 0.75rem;">
      <div style="display: flex; justify-content: space-between; align-items: baseline;">
        <span class="text-sm text-muted">Estimasi Laba Kotor:</span>
        <span class="font-mono text-xs text-success font-semibold">+{formatRp(cart.totalProfit)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; align-items: baseline;">
        <span class="font-bold text-lg">Total Bayar:</span>
        <span class="font-mono font-extrabold text-2xl text-primary">{formatRp(cart.total)}</span>
      </div>

      <div style="display: flex; gap: 0.5rem;">
        <button 
          class="btn btn-outline" 
          style="flex: 1;" 
          onclick={() => cart.clear()}
          disabled={cart.items.length === 0}
        >
          <RotateCcw size={16} /> Reset
        </button>
        <button 
          class="btn btn-success btn-lg" 
          style="flex: 2; font-size: 1.05rem;"
          onclick={openCheckout}
          disabled={cart.items.length === 0}
        >
          <CreditCard size={18} /> BAYAR (SPACE)
        </button>
      </div>
    </div>
  </div>
</div>

<!-- Modal Pembayaran Kasir -->
{#if showPayModal}
  <div class="modal-backdrop">
    <div class="modal-dialog">
      <div class="modal-header">
        <h3 style="font-size: 1.2rem; font-weight: 800;">Konfirmasi Pembayaran Kasir</h3>
        <button class="btn btn-outline btn-sm" onclick={() => showPayModal = false} style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"><X size={15} /></button>
      </div>

      <div class="modal-body" style="display: flex; flex-direction: column; gap: 1rem;">
        <div style="background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.25); border-radius: var(--radius-md); padding: 0.85rem 1.25rem; display: flex; justify-content: space-between; align-items: center;">
          <span style="font-size: 0.9rem; color: var(--text-muted);">TOTAL BELANJA:</span>
          <strong class="font-mono text-2xl text-primary">{formatRp(cart.total)}</strong>
        </div>

        <div class="form-group">
          <label class="form-label">Metode Pembayaran</label>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem;">
            <button 
              type="button" 
              class="btn {selectedPaymentMethod === 'Tunai' ? 'btn-primary' : 'btn-outline'}"
              onclick={() => selectedPaymentMethod = 'Tunai'}
            >
              Uang Tunai
            </button>
            <button 
              type="button" 
              class="btn {selectedPaymentMethod === 'QRIS' ? 'btn-primary' : 'btn-outline'}"
              onclick={() => selectedPaymentMethod = 'QRIS'}
            >
              QRIS / Transfer
            </button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Rekening Kas Penampung</label>
          <select bind:value={selectedAccountId} class="select">
            {#each accounts as acc}
              <option value={acc.id}>{acc.account_name} (Saldo: {formatRp(acc.balance)})</option>
            {/each}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">Nominal Uang Diterima (Rp)</label>
          <input 
            type="number" 
            bind:value={cashTender} 
            class="input input-lg font-mono" 
            style="font-size: 1.4rem;" 
          />
        </div>

        <!-- Quick Cash Tender Buttons -->
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.5rem;">
          <button type="button" class="btn btn-outline btn-sm font-mono" onclick={() => cashTender = cart.total}>Uang Pas</button>
          <button type="button" class="btn btn-outline btn-sm font-mono" onclick={() => cashTender = 50000}>50.000</button>
          <button type="button" class="btn btn-outline btn-sm font-mono" onclick={() => cashTender = 100000}>100.000</button>
          <button type="button" class="btn btn-outline btn-sm font-mono" onclick={() => cashTender = 200000}>200.000</button>
        </div>

        <!-- Change Amount Display -->
        <div style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: var(--radius-md); padding: 0.85rem 1.25rem; display: flex; justify-content: space-between; align-items: center;">
          <span style="font-size: 0.9rem; color: var(--text-muted);">KEMBALIAN:</span>
          <strong class="font-mono text-2xl text-success">{formatRp(Math.max(0, cashTender - cart.total))}</strong>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn btn-outline" onclick={() => showPayModal = false}>Batal</button>
        <button 
          class="btn btn-success btn-lg" 
          onclick={processPayment} 
          disabled={isSubmitting || cashTender < cart.total}
        >
          {isSubmitting ? 'Memproses...' : 'Selesaikan Transaksi & Cetak'}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- Thermal Receipt Modal -->
<ReceiptModal 
  show={showReceiptModal} 
  invoiceData={lastInvoiceData} 
  onClose={() => showReceiptModal = false} 
/>

<style>
  .pos-mobile-nav {
    display: none;
    gap: 0.5rem;
    background: var(--bg-surface);
    padding: 0.35rem;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    margin-bottom: 0.75rem;
    box-shadow: var(--shadow-raised);
  }

  .pos-mobile-tab-btn {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    padding: 0.65rem 0.5rem;
    font-size: 0.8rem;
    font-weight: 700;
    border-radius: var(--radius-sm);
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .pos-mobile-tab-btn.is-active {
    background: var(--primary-gradient);
    color: #ffffff;
    box-shadow: var(--shadow-btn);
  }

  .pos-layout {
    display: grid;
    grid-template-columns: 1fr 380px;
    gap: 1.25rem;
    height: calc(100vh - var(--navbar-height) - 3rem);
  }

  .pos-catalog-column {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-height: 0;
  }

  .pos-cart-column {
    display: flex;
    flex-direction: column;
    padding: 1.25rem;
    min-height: 0;
  }

  .pos-scanner-form {
    display: flex;
    gap: 0.75rem;
    align-items: center;
  }

  .pos-search-box {
    position: relative;
    width: 300px;
  }

  @media (max-width: 1024px) {
    .pos-layout {
      grid-template-columns: 1fr 320px;
      gap: 1rem;
      height: calc(100vh - var(--navbar-height) - 2rem);
    }
  }

  @media (max-width: 768px) {
    .pos-mobile-nav {
      display: flex;
    }

    .pos-layout {
      display: flex;
      flex-direction: column;
      height: auto;
    }

    .pos-catalog-column, .pos-cart-column {
      display: none;
    }

    .pos-catalog-column.pos-col-active,
    .pos-cart-column.pos-col-active {
      display: flex;
    }

    .pos-search-box {
      width: 100%;
    }

    .pos-scanner-form {
      flex-direction: column;
      align-items: stretch;
    }
  }
</style>
