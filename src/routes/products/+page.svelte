<script lang="ts">
  import { onMount } from "svelte";
  import { Package, Plus, Search, Edit2, Trash2, ImageIcon, Store, X } from "lucide-svelte";
  import { api } from "$lib/api";
  import { alertSuccess, alertError, alertWarning, confirmDialog } from "$lib/swal";
  import WebPUploader from "$lib/components/WebPUploader.svelte";

  let products = $state<any[]>([]);
  let categories = $state<any[]>([]);
  let searchQuery = $state("");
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
    stock_branch_1: 0,
    stock_branch_2: 0,
    description: "",
    image_url: "",
  });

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
      const s1 = Number(newProduct.stock_branch_1 || 0);
      const s2 = Number(newProduct.stock_branch_2 || 0);
      const totalStock = s1 + s2 > 0 ? (s1 + s2) : Number(newProduct.stock || 0);

      const res = await api.api.v1.products.post({
        ...newProduct,
        stock: totalStock
      });

      if (res.data?.success && res.data.data) {
        const prodId = res.data.data.id;
        if (s1 > 0 || s2 > 0) {
          await Promise.all([
            (api.api.v1.branches as any).stocks({ productId: prodId }).put({ branch_id: "cabang-1", stock: s1 }),
            (api.api.v1.branches as any).stocks({ productId: prodId }).put({ branch_id: "cabang-2", stock: s2 })
          ]);
        }
        alertSuccess("Berhasil!", "Produk baru berhasil disimpan dengan alokasi stok cabang.");
        showModal = false;
        newProduct = {
          name: "",
          product_code: "",
          barcode: "",
          category_id: 1,
          cost_price: 0,
          price: 0,
          stock: 0,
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
    const s1 = p.stock_branch_1 ?? Math.ceil((p.stock || 0) * 0.6);
    const s2 = p.stock_branch_2 ?? Math.max(0, (p.stock || 0) - s1);
    editProduct = {
      id: p.id,
      name: p.name,
      product_code: p.product_code,
      barcode: p.barcode,
      category_id: p.category_id || 1,
      cost_price: p.cost_price,
      price: p.price,
      stock: s1 + s2,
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
      const s1 = Number(editProduct.stock_branch_1 || 0);
      const s2 = Number(editProduct.stock_branch_2 || 0);
      const totalStk = s1 + s2;

      const res = await api.api.v1.products({ id: editProduct.id }).put({
        name: editProduct.name,
        product_code: editProduct.product_code,
        barcode: editProduct.barcode,
        category_id: Number(editProduct.category_id),
        cost_price: Number(editProduct.cost_price),
        price: Number(editProduct.price),
        stock: totalStk,
        description: editProduct.description || undefined,
        image_url: editProduct.image_url || undefined,
      });

      if (res.data?.success) {
        // Update stocks per branch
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

        alertSuccess("Berhasil Diperbarui!", "Data dan stok per cabang produk berhasil diperbarui.");
        showEditModal = false;
        loadData();
      } else {
        alertError("Gagal", res.data?.error?.message || "Kesalahan saat menyimpan");
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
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

  let filtered = $derived(
    products.filter((p) => p.name.toLowerCase().includes(searchQuery.toLowerCase()) || p.barcode.includes(searchQuery))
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
      <span class="text-xs text-muted">Total: {filtered.length} barang</span>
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
            <tr><td colspan="11" class="text-center text-muted" style="padding: 2rem;">Tidak ada produk.</td></tr>
          {:else}
            {#each filtered as p}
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
                <td class="text-right font-mono text-muted">{formatRp(p.cost_price)}</td>
                <td class="text-right font-mono font-bold text-success">{formatRp(p.price)}</td>
                <td class="text-center font-mono">
                  <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #059669; font-weight: 700;">
                    {p.stock_branch_1 ?? 0}
                  </span>
                </td>
                <td class="text-center font-mono">
                  <span class="badge" style="background: rgba(59, 130, 246, 0.15); color: #2563eb; font-weight: 700;">
                    {p.stock_branch_2 ?? 0}
                  </span>
                </td>
                <td class="text-right font-mono font-bold">
                  <span class="badge {(p.total_stock ?? p.stock) <= 5 ? 'badge-danger' : 'badge-primary'}">
                    {p.total_stock ?? p.stock}
                  </span>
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

  @media (max-width: 640px) {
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
