<script lang="ts">
  import { onMount } from "svelte";
  import { Tags, Plus, Search, Edit2, Trash2, FolderPlus, X } from "lucide-svelte";
  import { api } from "$lib/api";
  import { alertSuccess, alertError, alertWarning, confirmDialog } from "$lib/swal";

  let categories = $state<any[]>([]);
  let searchQuery = $state("");
  let showModal = $state(false);
  let isEditing = $state(false);
  let editId = $state<number | null>(null);
  let categoryName = $state("");
  let isSubmitting = $state(false);

  async function loadCategories() {
    try {
      const res = await api.api.v1.categories.get();
      if (res.data?.success && res.data.data) {
        categories = res.data.data;
      }
    } catch (e) {
      console.error(e);
    }
  }

  function openCreateModal() {
    isEditing = false;
    editId = null;
    categoryName = "";
    showModal = true;
  }

  function openEditModal(c: any) {
    isEditing = true;
    editId = c.id;
    categoryName = c.name;
    showModal = true;
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    if (!categoryName.trim()) return;

    isSubmitting = true;
    try {
      if (isEditing && editId) {
        const res = await api.api.v1.categories({ id: editId }).put({ name: categoryName });
        if (res.data?.success) {
          alertSuccess("Berhasil!", "Kategori berhasil diperbarui.");
          showModal = false;
          loadCategories();
        } else {
          alertError("Gagal", res.data?.error?.message || "Terjadi kesalahan");
        }
      } else {
        const res = await api.api.v1.categories.post({ name: categoryName });
        if (res.data?.success) {
          alertSuccess("Berhasil!", "Kategori baru berhasil ditambahkan.");
          showModal = false;
          categoryName = "";
          loadCategories();
        } else {
          alertError("Gagal", res.data?.error?.message || "Terjadi kesalahan");
        }
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleDelete(id: number, name: string) {
    const confirmed = await confirmDialog({ title: "Hapus Kategori?", text: `Hapus kategori "${name}"?`, isDanger: true });
    if (!confirmed) return;
    try {
      const res = await api.api.v1.categories({ id }).delete();
      if (res.data?.success) {
        alertSuccess("Berhasil!", "Kategori berhasil dihapus.");
        loadCategories();
      } else {
        alertError("Gagal Menghapus", res.data?.error?.message || "Kategori masih digunakan produk");
      }
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message);
    }
  }

  onMount(() => {
    loadCategories();
  });

  let filtered = $derived(
    categories.filter((c) => c.name.toLowerCase().includes(searchQuery.toLowerCase()))
  );
</script>

<div style="display: flex; flex-direction: column; gap: 1.5rem;">
  <div class="page-header">
    <div>
      <h1 style="font-size: 1.75rem; font-weight: 800;">Master Kategori Produk</h1>
      <p style="color: var(--text-muted); font-size: 0.875rem;">
        Kelola pengelompokan produk toko (Alat Tulis, Pulsa, Buku, Elektronik, dll) untuk mempermudah navigasi kasir.
      </p>
    </div>
    <button class="btn btn-primary" onclick={openCreateModal}>
      <Plus size={18} /> Tambah Kategori Baru
    </button>
  </div>

  <div class="card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; flex-wrap: wrap; gap: 0.75rem;">
      <div style="position: relative; flex: 1; max-width: 320px;">
        <input 
          bind:value={searchQuery} 
          class="input text-sm" 
          placeholder="Cari nama kategori..." 
        />
        <Search size={16} class="text-muted" style="position: absolute; right: 10px; top: 10px;" />
      </div>
      <span class="text-xs text-muted">Total: {filtered.length} kategori</span>
    </div>

    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th style="width: 80px;">ID</th>
            <th>Nama Kategori</th>
            <th class="text-center" style="width: 180px;">Jumlah Produk</th>
            <th style="width: 200px;">Dibuat Pada</th>
            <th class="text-center" style="width: 140px;">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {#if filtered.length === 0}
            <tr>
              <td colspan="5" class="text-center text-muted" style="padding: 2.5rem;">
                Tidak ada kategori ditemukan.
              </td>
            </tr>
          {:else}
            {#each filtered as c}
              <tr>
                <td class="font-mono text-xs text-muted">#{c.id}</td>
                <td>
                  <div style="display: flex; align-items: center; gap: 0.5rem;">
                    <Tags size={16} class="text-primary" />
                    <strong style="color: var(--text-main); font-size: 0.95rem;">{c.name}</strong>
                  </div>
                </td>
                <td class="text-center">
                  <span class="badge {c.product_count > 0 ? 'badge-primary' : 'badge-warning'}">
                    {c.product_count} Produk
                  </span>
                </td>
                <td class="text-xs text-muted">
                  {c.created_at ? new Date(c.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'}
                </td>
                <td class="text-center">
                  <div style="display: inline-flex; gap: 0.4rem;">
                    <button 
                      class="btn btn-outline btn-sm" 
                      title="Edit Kategori"
                      onclick={() => openEditModal(c)}
                    >
                      <Edit2 size={13} />
                    </button>
                    <button 
                      class="btn btn-danger btn-sm" 
                      title="Hapus Kategori"
                      onclick={() => handleDelete(c.id, c.name)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </td>
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
    </div>
  </div>
</div>

<!-- Modal Form Kategori -->
{#if showModal}
  <div class="modal-backdrop">
    <div class="modal-dialog" style="max-width: 440px;">
      <div class="modal-header">
        <h3 style="font-size: 1.15rem; font-weight: 700; display: flex; align-items: center; gap: 0.5rem;">
          <FolderPlus size={18} class="text-primary" />
          {isEditing ? 'Edit Kategori' : 'Tambah Kategori Baru'}
        </h3>
        <button class="btn btn-outline btn-sm" onclick={() => showModal = false} style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"><X size={15} /></button>
      </div>
      <form onsubmit={handleSubmit}>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label" for="category-name-input">Nama Kategori</label>
            <input 
              id="category-name-input"
              bind:value={categoryName} 
              class="input input-lg" 
              placeholder="Contoh: Alat Tulis Kantor, Pulsa & Paket..." 
              required 
              autofocus
            />
            <span class="text-xs text-muted" style="margin-top: 0.35rem; display: block;">
              Nama kategori harus unik dan mendeskripsikan kelompok barang.
            </span>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick={() => showModal = false}>Batal</button>
          <button type="submit" class="btn btn-primary" disabled={isSubmitting}>
            {isSubmitting ? 'Menyimpan...' : (isEditing ? 'Simpan Perubahan' : 'Tambah Kategori')}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}
