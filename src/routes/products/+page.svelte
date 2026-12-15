<script lang="ts">
  import { onMount } from "svelte";
  import { Package, Plus, Search, Edit2, Trash2, ImageIcon, Store, X, Zap, Boxes } from "lucide-svelte";
  import { api, API_URL, getStoredToken } from "$lib/api";
  import { alertSuccess, alertError, alertWarning, confirmDialog } from "$lib/swal";
  import WebPUploader from "$lib/components/WebPUploader.svelte";

  let products = $state<any[]>([]);
  let categories = $state<any[]>([]);
  let searchQuery = $state("");
  let statusFilter = $state<"all" | "tracked" | "unlimited" | "low">("all");
  let togglingModeId = $state<number | null>(null);
  let showModal = $state(false);
  let showEditModal = $state(false);

  let newProduct = $state({
    name: "",
    product_code: "",
    barcode: "",
    category_id: 1,
    cost_price: 0,
    price: 0,
    stock: 0,
    stock_mode: "tracked" as "tracked" | "unlimited",
    stock_branch_1: 0,
    stock_branch_2: 0,
    description: "",
    image_url: "",
  });

  let editProduct = $state({
    id: 0,
    name: "",
    product_code: "",
    barcode: "",
    category_id: 1,
    cost_price: 0,
    price: 0,
    stock: 0,
    stock_mode: "tracked" as "tracked" | "unlimited",
    stock_branch_1: 0,
    stock_branch_2: 0,
    description: "",
    image_url: "",
  });

  function isDigitalKeyword(name: string): boolean {
    return /\b(?:diamond|free\s*fire|ff|mlbb|mobile\s*legend|token|pln|pulsa|top\s*up|topup|pubg|roblox|genshin|bpjs|pdam|jasa)\b/i.test(
      name || ""
    );
  }

  let newLooksDigital = $derived(
    newProduct.stock_mode === "tracked" && isDigitalKeyword(newProduct.name)
  );

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  async function loadData() {
    try {
      const [pRes, cRes] = await Promise.all([
        api.api.v1.products.get(),
        api.api.v1.products.categories.get(),
      ]);
      if (pRes.data?.success && pRes.data.data) products = pRes.data.data;
      if (cRes.data?.success && cRes.data.data) categories = cRes.data.data;
    } catch (e) {
      console.error(e);
    }
  }

  async function handleCreateProduct(e: Event) {
    e.preventDefault();
    try {
      const isUnlimited = newProduct.stock_mode === "unlimited";
      const s1 = isUnlimited ? 0 : Number(newProduct.stock_branch_1 || 0);
      const s2 = isUnlimited ? 0 : Number(newProduct.stock_branch_2 || 0);
      const totalStock = isUnlimited ? 0 : (s1 + s2 > 0 ? (s1 + s2) : Number(newProduct.stock || 0));

      const res = await (api.api.v1.products as any).post({
        ...newProduct,
        stock: totalStock,
        stock_mode: newProduct.stock_mode,
      });

      if (res.data?.success && res.data.data) {
        const prodId = res.data.data.id;
        if (!isUnlimited && (s1 > 0 || s2 > 0)) {
          await Promise.all([
            (api.api.v1.branches as any).stocks({ productId: prodId }).put({ branch_id: "cabang-1", stock: s1 }),
            (api.api.v1.branches as any).stocks({ productId: prodId }).put({ branch_id: "cabang-2", stock: s2 })
          ]);
        }
        alertSuccess(
          "Berhasil!",
          isUnlimited
            ? "Produk Non-Stok (Digital/Unlimited) berhasil disimpan dan siap dijual tanpa batas stok."
            : "Produk baru berhasil disimpan dengan alokasi stok cabang."
        );
        showModal = false;
        newProduct = {
          name: "",
          product_code: "",
          barcode: "",
          category_id: 1,
          cost_price: 0,
          price: 0,
          stock: 0,
          stock_mode: "tracked",
          stock_branch_1: 0,
          stock_branch_2: 0,
          description: "",
          image_url: "",
        };
        loadData();
      } else {
        alertError("Gagal", res.data?.error?.message || "Kesalahan saat menyimpan");
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    }
  }

  function openEditProduct(p: any) {
    const mode: "tracked" | "unlimited" =
      p.stock_mode === "unlimited" || p.is_unlimited ? "unlimited" : "tracked";
    const s1 = mode === "unlimited" ? 0 : (p.stock_branch_1 ?? Math.ceil((p.stock || 0) * 0.6));
    const s2 = mode === "unlimited" ? 0 : (p.stock_branch_2 ?? Math.max(0, (p.stock || 0) - s1));
    editProduct = {
      id: p.id,
      name: p.name,
      product_code: p.product_code,
      barcode: p.barcode,
      category_id: p.category_id || 1,
      cost_price: p.cost_price,
      price: p.price,
      stock: s1 + s2,
      stock_mode: mode,
      stock_branch_1: s1,
      stock_branch_2: s2,
      description: p.description || "",
      image_url: p.image_url || "",
    };
    showEditModal = true;
  }

  async function handleUpdateProduct(e: Event) {
    e.preventDefault();
    if (!editProduct.id) return;
    try {
      const isUnlimited = editProduct.stock_mode === "unlimited";
      const s1 = isUnlimited ? 0 : Number(editProduct.stock_branch_1 || 0);
      const s2 = isUnlimited ? 0 : Number(editProduct.stock_branch_2 || 0);
      const totalStk = isUnlimited ? 0 : s1 + s2;

      const res = await (api.api.v1.products({ id: editProduct.id }) as any).put({
        name: editProduct.name,
        product_code: editProduct.product_code,
        barcode: editProduct.barcode,
        category_id: Number(editProduct.category_id),
        cost_price: Number(editProduct.cost_price),
        price: Number(editProduct.price),
        stock: totalStk,
        stock_mode: editProduct.stock_mode,
        description: editProduct.description || undefined,
        image_url: editProduct.image_url || undefined,
      });

      if (res.data?.success) {
        if (!isUnlimited) {
          await Promise.all([
            (api.api.v1.branches as any).stocks({ productId: editProduct.id }).put({
              branch_id: "cabang-1",
              stock: s1
            }),
            (api.api.v1.branches as any).stocks({ productId: editProduct.id }).put({
              branch_id: "cabang-2",
              stock: s2
            })
          ]);
        }

        alertSuccess(
          "Berhasil Diperbarui!",
          isUnlimited
            ? "Produk diubah ke status Non-Stok (Digital/Unlimited)."
            : "Data dan stok per cabang produk berhasil diperbarui."
        );
        showEditModal = false;
        loadData();
      } else {
        alertError("Gagal", res.data?.error?.message || "Kesalahan saat menyimpan");
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    }
  }

  async function handleQuickToggleStockMode(p: any) {
    if (togglingModeId) return;
    const isCurrentlyUnlimited = p.stock_mode === "unlimited" || p.is_unlimited;
    const nextMode: "tracked" | "unlimited" = isCurrentlyUnlimited ? "tracked" : "unlimited";
    togglingModeId = p.id;
    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["authorization"] = `Bearer ${token}`;
      const res = await fetch(`${API_URL}/api/v1/products/${p.id}/stock-mode`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ stock_mode: nextMode }),
      });
      const json = await res.json();
      if (json?.success) {
        await loadData();
      } else {
        alertError("Gagal", json?.error?.message || "Tidak dapat mengubah status stok produk.");
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    } finally {
      togglingModeId = null;
    }
  }

  async function handleDelete(id: number) {
    const confirmed = await confirmDialog({ title: "Hapus Produk?", text: "Apakah Anda yakin ingin menghapus produk ini?", isDanger: true });
    if (!confirmed) return;
    try {
      await api.api.v1.products({ id }).delete();
      loadData();
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message);
    }
  }

  onMount(() => {
    loadData();
  });

  let unlimitedCount = $derived(
    products.filter((p) => p.stock_mode === "unlimited" || p.is_unlimited).length
  );
  let trackedCount = $derived(products.length - unlimitedCount);
  let lowStockCount = $derived(
    products.filter((p) => !(p.stock_mode === "unlimited" || p.is_unlimited) && (p.total_stock ?? p.stock) <= 5).length
  );

  let filtered = $derived(
    products.filter((p) => {
      const isUnlimited = p.stock_mode === "unlimited" || p.is_unlimited;
      if (statusFilter === "unlimited" && !isUnlimited) return false;
      if (statusFilter === "tracked" && isUnlimited) return false;
      if (statusFilter === "low" && (isUnlimited || (p.total_stock ?? p.stock) > 5)) return false;
      const q = searchQuery.toLowerCase();
      return p.name.toLowerCase().includes(q) || (p.barcode || "").toLowerCase().includes(q) || (p.product_code || "").toLowerCase().includes(q);
    })
  );
</script>

<div style="display: flex; flex-direction: column; gap: 1.5rem;">
  <div class="products-header">
    <div>
      <h1 style="font-size: 1.75rem; font-weight: 800;">Manajemen Produk & Inventaris</h1>
      <p style="color: var(--text-muted); font-size: 0.875rem;">Kelola master barang, harga modal HPP, harga jual kasir, barcode, dan stok.</p>
    </div>
    <button class="btn btn-primary" onclick={() => showModal = true}>
      <Plus size={18} /> Tambah Produk Baru
    </button>
  </div>

  <div class="card">
    <div class="products-search-row">
      <div style="position: relative; flex: 1; max-width: 340px;">
        <input bind:value={searchQuery} class="input text-sm" placeholder="Cari barcode / nama barang..." />
        <Search size={16} class="text-muted" style="position: absolute; right: 10px; top: 10px;" />
      </div>
      <div class="stock-filter-pills">
        <button type="button" class="filter-pill" class:active={statusFilter === "all"} onclick={() => (statusFilter = "all")}>
          Semua ({products.length})
        </button>
        <button type="button" class="filter-pill" class:active={statusFilter === "tracked"} onclick={() => (statusFilter = "tracked")}>
          Stok Fisik ({trackedCount})
        </button>
        <button type="button" class="filter-pill pill-unlimited" class:active={statusFilter === "unlimited"} onclick={() => (statusFilter = "unlimited")}>
          <Zap size={12} /> Non-Stok ({unlimitedCount})
        </button>
        <button type="button" class="filter-pill" class:active={statusFilter === "low"} onclick={() => (statusFilter = "low")}>
          Stok Menipis ({lowStockCount})
        </button>
      </div>
    </div>

    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th style="width: 50px;">Foto</th>
            <th>Kode / SKU</th>
            <th>Barcode</th>
            <th>Nama Produk</th>
            <th>Kategori</th>
            <th class="text-center">Status Stok</th>
            <th class="text-right">HPP (Modal)</th>
            <th class="text-right">Harga Jual</th>
            <th class="text-center">Stok Toko 1</th>
            <th class="text-center">Stok Toko 2</th>
            <th class="text-right">Total Stok</th>
            <th class="text-center">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {#if filtered.length === 0}
            <tr><td colspan="12" class="text-center text-muted" style="padding: 2rem;">Tidak ada produk.</td></tr>
          {:else}
            {#each filtered as p}
              {@const isUnlimited = p.stock_mode === "unlimited" || p.is_unlimited}
              <tr>
                <td>
                  {#if p.image_url}
                    <img 
                      src={p.image_url} 
                      alt={p.name} 
                      style="width: 38px; height: 38px; object-fit: contain; border-radius: 8px; background: var(--bg-surface); padding: 2px; border: 1px solid var(--border-subtle); box-shadow: var(--shadow-raised);" 
                    />
                  {:else}
                    <div style="width: 38px; height: 38px; border-radius: 8px; background: var(--bg-input); display: flex; align-items: center; justify-content: center; color: var(--text-muted); opacity: 0.5;">
                      <Package size={18} />
                    </div>
                  {/if}
                </td>
                <td class="font-mono text-xs text-primary">{p.product_code}</td>
                <td class="font-mono text-xs">{p.barcode}</td>
                <td><strong style="color: var(--text-main);">{p.name}</strong></td>
                <td><span class="badge badge-primary">{p.category?.name || '-'}</span></td>
                <td class="text-center">
                  <button
                    type="button"
                    class="stock-mode-pill"
                    class:is-unlimited={isUnlimited}
                    disabled={togglingModeId === p.id}
                    onclick={() => handleQuickToggleStockMode(p)}
                    title={isUnlimited ? "Klik untuk ubah ke Stok Fisik" : "Klik untuk ubah ke Non-Stok (Digital/Unlimited)"}
                  >
                    {#if isUnlimited}
                      <Zap size={11} /> Non-Stok
                    {:else}
                      <Boxes size={11} /> Stok Fisik
                    {/if}
                  </button>
                </td>
                <td class="text-right font-mono text-muted">{formatRp(p.cost_price)}</td>
                <td class="text-right font-mono font-bold text-success">{formatRp(p.price)}</td>
                <td class="text-center font-mono">
                  {#if isUnlimited}
                    <span class="text-xs text-muted">—</span>
                  {:else}
                    <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #059669; font-weight: 700;">
                      {p.stock_branch_1 ?? 0}
                    </span>
                  {/if}
                </td>
                <td class="text-center font-mono">
                  {#if isUnlimited}
                    <span class="text-xs text-muted">—</span>
                  {:else}
                    <span class="badge" style="background: rgba(59, 130, 246, 0.15); color: #2563eb; font-weight: 700;">
                      {p.stock_branch_2 ?? 0}
                    </span>
                  {/if}
                </td>
                <td class="text-right font-mono font-bold">
                  {#if isUnlimited}
                    <span class="badge badge-unlimited">∞ Tanpa Batas</span>
                  {:else}
                    <span class="badge {(p.total_stock ?? p.stock) <= 5 ? 'badge-danger' : 'badge-primary'}">
                      {p.total_stock ?? p.stock}
                    </span>
                  {/if}
                </td>
                <td class="text-center" style="white-space: nowrap;">
                  <button class="btn btn-outline btn-sm" onclick={() => openEditProduct(p)} title="Edit Produk & Foto">
                    <Edit2 size={14} />
                  </button>
                  <button class="btn btn-danger btn-sm" onclick={() => handleDelete(p.id)} title="Hapus Produk" style="margin-left: 0.3rem;">
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
    </div>
  </div>
</div>

<!-- Modal Tambah Produk -->
{#if showModal}
  <div class="modal-backdrop">
    <div class="modal-dialog" style="max-width: 580px;">
      <div class="modal-header">
        <h3 style="font-size: 1.15rem; font-weight: 700;">Tambah Produk Baru</h3>
        <button class="btn btn-outline btn-sm" onclick={() => showModal = false} style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"><X size={15} /></button>
      </div>
      <form onsubmit={handleCreateProduct}>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 0.85rem;">
          <!-- Auto WebP Image Uploader for Product -->
          <div class="form-group">
            <WebPUploader 
              bind:value={newProduct.image_url} 
              label="Foto Produk (Auto WebP)"
              sublabel="Tarik & jatuhkan foto produk atau klik di sini"
              maxWidth={700}
              maxHeight={700}
              compact={true}
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="prod-name">Nama Barang</label>
            <input id="prod-name" bind:value={newProduct.name} class="input" required placeholder="Contoh: Pulpen Pilot G2 0.5" />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div class="form-group">
              <label class="form-label" for="prod-sku">Kode SKU</label>
              <input id="prod-sku" bind:value={newProduct.product_code} class="input font-mono" required placeholder="PRD-0001" />
            </div>
            <div class="form-group">
              <label class="form-label" for="prod-barcode">Barcode Fisik</label>
              <input id="prod-barcode" bind:value={newProduct.barcode} class="input font-mono" required placeholder="899..." />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="prod-cat">Kategori</label>
            <select id="prod-cat" bind:value={newProduct.category_id} class="select">
              {#each categories as c}
                <option value={c.id}>{c.name}</option>
              {/each}
            </select>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div class="form-group">
              <label class="form-label" for="prod-cost">HPP (Modal)</label>
              <input id="prod-cost" type="number" bind:value={newProduct.cost_price} class="input font-mono" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="prod-price">Harga Jual</label>
              <input id="prod-price" type="number" bind:value={newProduct.price} class="input font-mono" required />
            </div>
          </div>

          <!-- Status Stok (Stok Fisik vs Non-Stok / Digital) -->
          <div class="form-group">
            <span class="form-label">Status Stok Produk</span>
            <div class="stock-mode-selector">
              <button
                type="button"
                class="mode-card-btn"
                class:is-active={newProduct.stock_mode === "tracked"}
                onclick={() => (newProduct.stock_mode = "tracked")}
              >
                <Boxes size={15} />
                <div>
                  <strong>Stok Fisik</strong>
                  <span>Stok dihitung & berkurang tiap penjualan</span>
                </div>
              </button>
              <button
                type="button"
                class="mode-card-btn is-digital"
                class:is-active={newProduct.stock_mode === "unlimited"}
                onclick={() => (newProduct.stock_mode = "unlimited")}
              >
                <Zap size={15} />
                <div>
                  <strong>∞ Non-Stok / Digital</strong>
                  <span>Diamond FF, Token PLN, Pulsa, Jasa</span>
                </div>
              </button>
            </div>
            {#if newLooksDigital}
              <button
                type="button"
                class="digital-suggest-banner"
                onclick={() => (newProduct.stock_mode = "unlimited")}
              >
                <Zap size={13} /> Produk terdeteksi digital/PPOB — klik untuk ubah ke <strong>Non-Stok (Tanpa Batas)</strong>
              </button>
            {/if}
          </div>

          {#if newProduct.stock_mode === "tracked"}
            <!-- Multi-Branch Stock Allocation -->
            <div style="background: var(--bg-card); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 0.75rem;">
              <span style="font-size: 0.75rem; font-weight: 700; color: var(--palette-coral); display: flex; align-items: center; gap: 0.35rem; margin-bottom: 0.45rem;">
                <Store size={14} />
                <span>ALOKASI STOK PER CABANG</span>
              </span>
              <div class="grid grid-cols-2 gap-2">
                <div class="form-group">
                  <label class="form-label" for="prod-stock-1" style="font-size: 0.75rem;">Stok Toko 1 (Pusat)</label>
                  <input id="prod-stock-1" type="number" bind:value={newProduct.stock_branch_1} class="input font-mono" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="prod-stock-2" style="font-size: 0.75rem;">Stok Toko 2 (Cabang)</label>
                  <input id="prod-stock-2" type="number" bind:value={newProduct.stock_branch_2} class="input font-mono" />
                </div>
              </div>
            </div>
          {:else}
            <div class="unlimited-info-box">
              <Zap size={15} />
              <span>Produk <strong>Non-Stok / Digital</strong> bisa langsung dijual di Kasir POS & AI tanpa perlu mengisi stok gudang. Laba kotor tetap otomatis terhitung di laporan.</span>
            </div>
          {/if}
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick={() => showModal = false}>Batal</button>
          <button type="submit" class="btn btn-primary">Simpan Produk</button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- Modal Edit Produk -->
{#if showEditModal}
  <div class="modal-backdrop">
    <div class="modal-dialog" style="max-width: 580px;">
      <div class="modal-header">
        <h3 style="font-size: 1.15rem; font-weight: 700;">Edit Produk & Foto</h3>
        <button class="btn btn-outline btn-sm" onclick={() => showEditModal = false} style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"><X size={15} /></button>
      </div>
      <form onsubmit={handleUpdateProduct}>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 0.85rem;">
          <!-- Auto WebP Image Uploader for Edit Product -->
          <div class="form-group">
            <WebPUploader 
              bind:value={editProduct.image_url} 
              label="Ganti Foto Produk (Auto WebP)"
              sublabel="Tarik & jatuhkan foto baru atau klik di sini"
              maxWidth={700}
              maxHeight={700}
              compact={true}
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="edit-prod-name">Nama Barang</label>
            <input id="edit-prod-name" bind:value={editProduct.name} class="input" required placeholder="Contoh: Pulpen Pilot G2 0.5" />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div class="form-group">
              <label class="form-label" for="edit-prod-sku">Kode SKU</label>
              <input id="edit-prod-sku" bind:value={editProduct.product_code} class="input font-mono" required placeholder="PRD-0001" />
            </div>
            <div class="form-group">
              <label class="form-label" for="edit-prod-barcode">Barcode Fisik</label>
              <input id="edit-prod-barcode" bind:value={editProduct.barcode} class="input font-mono" required placeholder="899..." />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="edit-prod-cat">Kategori</label>
            <select id="edit-prod-cat" bind:value={editProduct.category_id} class="select">
              {#each categories as c}
                <option value={c.id}>{c.name}</option>
              {/each}
            </select>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div class="form-group">
              <label class="form-label" for="edit-prod-cost">HPP (Modal)</label>
              <input id="edit-prod-cost" type="number" bind:value={editProduct.cost_price} class="input font-mono" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="edit-prod-price">Harga Jual</label>
              <input id="edit-prod-price" type="number" bind:value={editProduct.price} class="input font-mono" required />
            </div>
          </div>

          <!-- Status Stok (Stok Fisik vs Non-Stok / Digital) -->
          <div class="form-group">
            <span class="form-label">Status Stok Produk</span>
            <div class="stock-mode-selector">
              <button
                type="button"
                class="mode-card-btn"
                class:is-active={editProduct.stock_mode === "tracked"}
                onclick={() => (editProduct.stock_mode = "tracked")}
              >
                <Boxes size={15} />
                <div>
                  <strong>Stok Fisik</strong>
                  <span>Stok dihitung & berkurang tiap penjualan</span>
                </div>
              </button>
              <button
                type="button"
                class="mode-card-btn is-digital"
                class:is-active={editProduct.stock_mode === "unlimited"}
                onclick={() => (editProduct.stock_mode = "unlimited")}
              >
                <Zap size={15} />
                <div>
                  <strong>∞ Non-Stok / Digital</strong>
                  <span>Diamond FF, Token PLN, Pulsa, Jasa</span>
                </div>
              </button>
            </div>
          </div>

          {#if editProduct.stock_mode === "tracked"}
            <!-- Multi-Branch Stock Allocation -->
            <div style="background: var(--bg-card); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 0.75rem;">
              <span style="font-size: 0.75rem; font-weight: 700; color: var(--palette-coral); display: flex; align-items: center; gap: 0.35rem; margin-bottom: 0.45rem;">
                <Store size={14} />
                <span>ALOKASI STOK PER CABANG</span>
              </span>
              <div class="grid grid-cols-2 gap-2">
                <div class="form-group">
                  <label class="form-label" for="edit-prod-stock-1" style="font-size: 0.75rem;">Stok Toko 1 (Pusat)</label>
                  <input id="edit-prod-stock-1" type="number" bind:value={editProduct.stock_branch_1} class="input font-mono" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="edit-prod-stock-2" style="font-size: 0.75rem;">Stok Toko 2 (Cabang)</label>
                  <input id="edit-prod-stock-2" type="number" bind:value={editProduct.stock_branch_2} class="input font-mono" />
                </div>
              </div>
            </div>
          {:else}
            <div class="unlimited-info-box">
              <Zap size={15} />
              <span>Produk <strong>Non-Stok / Digital</strong> bisa dijual di Kasir POS tanpa batas stok & tidak mengurangi stok cabang.</span>
            </div>
          {/if}
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick={() => showEditModal = false}>Batal</button>
          <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
        </div>
      </form>
    </div>
  </div>
{/if}

<style>
  .products-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .products-search-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1rem;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .stock-filter-pills {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
  }

  .filter-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.35rem 0.7rem;
    border-radius: 999px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    font-size: 0.74rem;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .filter-pill:hover {
    color: var(--text-main);
    border-color: rgba(218, 101, 86, 0.4);
  }

  .filter-pill.active {
    background: var(--primary-gradient);
    color: #fff;
    border-color: transparent;
  }

  .filter-pill.pill-unlimited.active {
    background: linear-gradient(135deg, #0284c7, #0ea5e9);
  }

  .stock-mode-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.22rem 0.55rem;
    border-radius: 999px;
    font-size: 0.7rem;
    font-weight: 800;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.15s ease;
  }

  .stock-mode-pill:hover {
    border-color: var(--palette-coral);
    color: var(--text-main);
  }

  .stock-mode-pill.is-unlimited {
    background: rgba(14, 165, 233, 0.16);
    color: #38bdf8;
    border-color: rgba(56, 189, 248, 0.4);
  }

  .badge-unlimited {
    background: rgba(14, 165, 233, 0.16);
    color: #38bdf8;
    border: 1px solid rgba(56, 189, 248, 0.35);
    font-weight: 800;
  }

  .stock-mode-selector {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem;
  }

  .mode-card-btn {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.65rem 0.75rem;
    border-radius: 12px;
    border: 1.5px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    text-align: left;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .mode-card-btn strong {
    display: block;
    font-size: 0.78rem;
    color: var(--text-main);
  }

  .mode-card-btn span {
    display: block;
    font-size: 0.68rem;
    color: var(--text-muted);
    margin-top: 0.1rem;
  }

  .mode-card-btn.is-active {
    border-color: var(--palette-coral);
    background: rgba(218, 101, 86, 0.1);
    color: var(--palette-coral);
  }

  .mode-card-btn.is-digital.is-active {
    border-color: #0ea5e9;
    background: rgba(14, 165, 233, 0.14);
    color: #38bdf8;
  }

  .digital-suggest-banner {
    margin-top: 0.45rem;
    width: 100%;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.45rem 0.7rem;
    border-radius: 10px;
    border: 1px dashed rgba(56, 189, 248, 0.5);
    background: rgba(14, 165, 233, 0.1);
    color: #38bdf8;
    font-size: 0.74rem;
    cursor: pointer;
    text-align: left;
  }

  .unlimited-info-box {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.7rem 0.85rem;
    border-radius: 12px;
    background: rgba(14, 165, 233, 0.1);
    border: 1px solid rgba(56, 189, 248, 0.32);
    color: var(--text-main);
    font-size: 0.76rem;
    line-height: 1.45;
  }

  .unlimited-info-box :global(svg) {
    color: #38bdf8;
    flex-shrink: 0;
    margin-top: 2px;
  }

  @media (max-width: 640px) {
    .stock-mode-selector {
      grid-template-columns: minmax(0, 1fr);
    }
    .products-header {
      flex-direction: column;
      align-items: stretch;
    }
    .products-search-row > div:first-child {
      max-width: 100% !important;
      width: 100%;
    }
  }
</style>
