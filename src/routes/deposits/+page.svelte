<script lang="ts">
  import { onMount } from "svelte";
  import { PiggyBank, Plus, ArrowDownLeft, X } from "lucide-svelte";
  import { api } from "$lib/api";
  import { alertSuccess, alertError } from "$lib/swal";

  let deposits = $state<any[]>([]);
  let customers = $state<any[]>([]);
  let showModal = $state(false);
  let customerId = $state(1);
  let amount = $state(100000);
  let note = $state("");

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  async function loadData() {
    try {
      const [dRes, cRes] = await Promise.all([
        api.api.v1.deposits.get(),
        api.api.v1.customers.get(),
      ]);
      if (dRes.data?.success && dRes.data.data) deposits = dRes.data.data;
      if (cRes.data?.success && cRes.data.data) {
        customers = cRes.data.data;
        if (customers.length > 0) customerId = customers[0].id;
      }
    } catch (e) {
      console.error(e);
    }
  }

  async function handleAddDeposit(e: Event) {
    e.preventDefault();
    try {
      await api.api.v1.deposits.post({ customer_id: customerId, amount: Number(amount), note });
      showModal = false;
      loadData();
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message);
    }
  }

  async function handleWithdraw(id: number) {
    const val = prompt("Masukkan jumlah penarikan (Rp):");
    if (!val || isNaN(Number(val))) return;
    try {
      const res = await api.api.v1.deposits({ id }).withdraw.post({ amount: Number(val) });
      if (res.data?.success) {
        alertSuccess("Berhasil!", "Penarikan titipan uang berhasil dicatat.");
        loadData();
      } else {
        alertError("Gagal", res.data?.error?.message || "Kesalahan saat memproses");
      }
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
      <h1 style="font-size: 1.75rem; font-weight: 800;">Titipan Uang & Tabungan Pelanggan</h1>
      <p style="color: var(--text-muted); font-size: 0.875rem;">Pencatatan dana titipan nasabah yang disimpan pada kasir toko.</p>
    </div>
    <button class="btn btn-primary" onclick={() => showModal = true}><Plus size={18} /> Tambah Titipan</button>
  </div>

  <div class="card">
    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th>Pelanggan</th>
            <th>No Telepon</th>
            <th class="text-right">Saldo Titipan</th>
            <th>Keterangan</th>
            <th>Tanggal</th>
            <th class="text-center">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {#if deposits.length === 0}
            <tr><td colspan="6" class="text-center text-muted" style="padding: 2rem;">Tidak ada dana titipan aktif.</td></tr>
          {:else}
            {#each deposits as d}
              <tr>
                <td><strong>{d.customer?.name || 'Pelanggan'}</strong></td>
                <td class="text-muted text-xs">{d.customer?.phone || '-'}</td>
                <td class="text-right font-mono font-bold text-success" style="font-size: 1rem;">{formatRp(d.amount)}</td>
                <td class="text-xs text-muted">{d.note || '-'}</td>
                <td class="text-xs text-muted">{new Date(d.created_at).toLocaleDateString('id-ID')}</td>
                <td class="text-center">
                  {#if d.amount > 0}
                    <button class="btn btn-outline btn-sm" onclick={() => handleWithdraw(d.id)}>
                      <ArrowDownLeft size={14} /> Tarik Uang
                    </button>
                  {:else}
                    <span class="badge badge-primary">Selesai</span>
                  {/if}
                </td>
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
    </div>
  </div>
</div>

{#if showModal}
  <div class="modal-backdrop">
    <div class="modal-dialog">
      <div class="modal-header">
        <h3 style="font-size: 1.15rem; font-weight: 700;">Tambah Titipan Uang Pelanggan</h3>
        <button class="btn btn-outline btn-sm" onclick={() => showModal = false} style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"><X size={15} /></button>
      </div>
      <form onsubmit={handleAddDeposit}>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 0.75rem;">
          <div class="form-group">
            <label class="form-label">Pelanggan</label>
            <select bind:value={customerId} class="select">
              {#each customers as c}
                <option value={c.id}>{c.name} ({c.phone || '-'})</option>
              {/each}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Nominal Titipan (Rp)</label>
            <input type="number" bind:value={amount} class="input input-lg font-mono" required />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan</label>
            <input bind:value={note} class="input text-sm" placeholder="Keterangan titipan..." />
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick={() => showModal = false}>Batal</button>
          <button type="submit" class="btn btn-primary">Simpan Titipan</button>
        </div>
      </form>
    </div>
  </div>
{/if}
