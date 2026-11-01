<script lang="ts">
  import { onMount } from "svelte";
  import { Users, Plus, X } from "lucide-svelte";
  import { api } from "$lib/api";
  import { alertSuccess, alertError } from "$lib/swal";

  let customers = $state<any[]>([]);
  let showModal = $state(false);
  let name = $state("");
  let phone = $state("");
  let address = $state("");

  async function loadData() {
    try {
      const res = await api.api.v1.customers.get();
      if (res.data?.success && res.data.data) customers = res.data.data;
    } catch (e) {
      console.error(e);
    }
  }

  async function handleAddCustomer(e: Event) {
    e.preventDefault();
    try {
      await api.api.v1.customers.post({ name, phone, address });
      showModal = false;
      name = "";
      phone = "";
      address = "";
      loadData();
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message);
    }
  }

  onMount(() => {
    loadData();
  });
</script>

<div style="display: flex; flex-direction: column; gap: 1.5rem;">
  <div class="page-header">
    <div>
      <h1 style="font-size: 1.75rem; font-weight: 800;">Data Pelanggan & Nasabah</h1>
      <p style="color: var(--text-muted); font-size: 0.875rem;">Manajemen data kontak pelanggan untuk piutang dan titipan dana.</p>
    </div>
    <button class="btn btn-primary" onclick={() => showModal = true}><Plus size={18} /> Tambah Pelanggan</button>
  </div>

  <div class="card">
    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Nama Lengkap</th>
            <th>No Telepon</th>
            <th>Alamat</th>
          </tr>
        </thead>
        <tbody>
          {#each customers as c}
            <tr>
              <td class="font-mono text-xs">{c.id}</td>
              <td><strong>{c.name}</strong></td>
              <td class="text-muted font-mono text-xs">{c.phone || '-'}</td>
              <td class="text-muted text-sm">{c.address || '-'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
</div>

{#if showModal}
  <div class="modal-backdrop">
    <div class="modal-dialog">
      <div class="modal-header">
        <h3 style="font-size: 1.15rem; font-weight: 700;">Tambah Pelanggan Baru</h3>
        <button class="btn btn-outline btn-sm" onclick={() => showModal = false} style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"><X size={15} /></button>
      </div>
      <form onsubmit={handleAddCustomer}>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 0.75rem;">
          <div class="form-group">
            <label class="form-label">Nama Pelanggan</label>
            <input bind:value={name} class="input" required placeholder="Nama lengkap..." />
          </div>
          <div class="form-group">
            <label class="form-label">No Telepon / WhatsApp</label>
            <input bind:value={phone} class="input font-mono" placeholder="08..." />
          </div>
          <div class="form-group">
            <label class="form-label">Alamat</label>
            <input bind:value={address} class="input text-sm" placeholder="Alamat..." />
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick={() => showModal = false}>Batal</button>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </div>
      </form>
    </div>
  </div>
{/if}
