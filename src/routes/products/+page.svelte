<script lang="ts">
  import { onMount } from "svelte";
  import { Package, Plus, Search, Edit2, Trash2 } from "lucide-svelte";
  import { api } from "$lib/api";
  import { alertSuccess, alertError, alertWarning, confirmDialog } from "$lib/swal";

  let products = $state<any[]>([]);
  let categories = $state<any[]>([]);
  let searchQuery = $state("");
  let showModal = $state(false);

  let newProduct = $state({
    name: "",
    product_code: "",
    barcode: "",
    category_id: 1,
    cost_price: 0,
    price: 0,
    stock: 0,
    description: "",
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
      const res = await api.api.v1.products.post(newProduct);
      if (res.data?.success) {
        alertSuccess("Berhasil!", "Produk baru berhasil disimpan.");
        showModal = false;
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
  <div style="display: flex; justify-content: space-between; align-items: center;">
    <div>
      <h1 style="font-size: 1.75rem; font-weight: 800;">Manajemen Produk & Inventaris</h1>
      <p style="color: var(--text-muted); font-size: 0.875rem;">Kelola master barang, harga modal HPP, harga jual kasir, barcode, dan stok.</p>
    </div>
    <button class="btn btn-primary" onclick={() => showModal = true}>
      <Plus size={18} /> Tambah Produk Baru
    </button>
  </div>

  <div class="card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
      <div style="position: relative; width: 320px;">
        <input bind:value={searchQuery} class="input text-sm" placeholder="Cari barcode / nama barang..." />
        <Search size={16} class="text-muted" style="position: absolute; right: 10px; top: 10px;" />
      </div>
      <span class="text-xs text-muted">Total: {filtered.length} barang</span>
    </div>

    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th>Kode / SKU</th>
            <th>Barcode</th>
            <th>Nama Produk</th>
            <th>Kategori</th>
            <th class="text-right">HPP (Modal)</th>
            <th class="text-right">Harga Jual</th>
            <th class="text-right">Stok</th>
            <th class="text-center">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {#if filtered.length === 0}
            <tr><td colspan="8" class="text-center text-muted" style="padding: 2rem;">Tidak ada produk.</td></tr>
          {:else}
            {#each filtered as p}
              <tr>
                <td class="font-mono text-xs text-primary">{p.product_code}</td>
                <td class="font-mono text-xs">{p.barcode}</td>
                <td><strong style="color: var(--text-main);">{p.name}</strong></td>
                <td><span class="badge badge-primary">{p.category?.name || '-'}</span></td>
                <td class="text-right font-mono text-muted">{formatRp(p.cost_price)}</td>
                <td class="text-right font-mono font-bold text-success">{formatRp(p.price)}</td>
                <td class="text-right font-mono">
                  <span class="badge {p.stock <= 5 ? 'badge-danger' : 'badge-primary'}">{p.stock}</span>
                </td>
                <td class="text-center">
                  <button class="btn btn-danger btn-sm" onclick={() => handleDelete(p.id)}>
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
    <div class="modal-dialog">
      <div class="modal-header">
        <h3 style="font-size: 1.15rem; font-weight: 700;">Tambah Produk Baru</h3>
        <button class="btn btn-outline btn-sm" onclick={() => showModal = false}>✕</button>
      </div>
      <form onsubmit={handleCreateProduct}>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 0.75rem;">
          <div class="form-group">
            <label class="form-label">Nama Barang</label>
            <input bind:value={newProduct.name} class="input" required placeholder="Contoh: Pulpen Pilot G2 0.5" />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div class="form-group">
              <label class="form-label">Kode SKU</label>
              <input bind:value={newProduct.product_code} class="input font-mono" required placeholder="PRD-0001" />
            </div>
            <div class="form-group">
              <label class="form-label">Barcode Fisik</label>
              <input bind:value={newProduct.barcode} class="input font-mono" required placeholder="899..." />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Kategori</label>
            <select bind:value={newProduct.category_id} class="select">
              {#each categories as c}
                <option value={c.id}>{c.name}</option>
              {/each}
            </select>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <div class="form-group">
              <label class="form-label">HPP (Modal)</label>
              <input type="number" bind:value={newProduct.cost_price} class="input font-mono" required />
            </div>
            <div class="form-group">
              <label class="form-label">Harga Jual</label>
              <input type="number" bind:value={newProduct.price} class="input font-mono" required />
            </div>
            <div class="form-group">
              <label class="form-label">Stok Awal</label>
              <input type="number" bind:value={newProduct.stock} class="input font-mono" required />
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
