<script lang="ts">
  import { onMount } from "svelte";
  import { ReceiptText, Plus, X } from "lucide-svelte";
  import { api } from "$lib/api";
  import { alertSuccess, alertError } from "$lib/swal";

  let expenses = $state<any[]>([]);
  let showModal = $state(false);
  let amount = $state(20000);
  let category = $state("Operasional Toko");
  let description = $state("");

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  async function loadData() {
    try {
      const res = await api.api.v1.expenses.get();
      if (res.data?.success && res.data.data) expenses = res.data.data;
    } catch (e) {
      console.error(e);
    }
  }

  async function handleAddExpense(e: Event) {
    e.preventDefault();
    try {
      await api.api.v1.expenses.post({
        date: new Date().toISOString().split("T")[0],
        amount: Number(amount),
        category,
        description,
      });
      showModal = false;
      description = "";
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
      <h1 style="font-size: 1.75rem; font-weight: 800;">Pengeluaran Operasional</h1>
      <p style="color: var(--text-muted); font-size: 0.875rem;">Catat beban biaya operasional, sewa, listrik, makan kasir, dan biaya transfer.</p>
    </div>
    <button class="btn btn-danger" onclick={() => showModal = true}><Plus size={18} /> Catat Pengeluaran</button>
  </div>

  <div class="card">
    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Kategori</th>
            <th class="text-right">Jumlah</th>
            <th>Keterangan</th>
          </tr>
        </thead>
        <tbody>
          {#if expenses.length === 0}
            <tr><td colspan="4" class="text-center text-muted" style="padding: 2rem;">Belum ada pengeluaran dicatat.</td></tr>
          {:else}
            {#each expenses as exp}
              <tr>
                <td class="font-mono text-xs">{exp.date}</td>
                <td><span class="badge badge-warning">{exp.category}</span></td>
                <td class="text-right font-mono font-bold text-danger">-{formatRp(exp.amount)}</td>
                <td class="text-muted text-sm">{exp.description || '-'}</td>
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
        <h3 style="font-size: 1.15rem; font-weight: 700;">Catat Pengeluaran Toko</h3>
        <button class="btn btn-outline btn-sm" onclick={() => showModal = false} style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"><X size={15} /></button>
      </div>
      <form onsubmit={handleAddExpense}>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 0.75rem;">
          <div class="form-group">
            <label class="form-label">Kategori Pengeluaran</label>
            <select bind:value={category} class="select">
              <option value="Operasional Toko">Operasional Toko</option>
              <option value="Listrik & Internet">Listrik & Internet</option>
              <option value="Makan Kasir">Makan Kasir</option>
              <option value="Sewa Tempat">Sewa Tempat</option>
              <option value="Biaya Transfer Antar Bank">Biaya Transfer Antar Bank</option>
              <option value="Lainnya">Lainnya</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Nominal Pengeluaran (Rp)</label>
            <input type="number" bind:value={amount} class="input input-lg font-mono" required />
          </div>
          <div class="form-group">
            <label class="form-label">Keterangan / Rincian</label>
            <input bind:value={description} class="input text-sm" placeholder="Rincian pengeluaran..." />
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick={() => showModal = false}>Batal</button>
          <button type="submit" class="btn btn-danger">Simpan Pengeluaran</button>
        </div>
      </form>
    </div>
  </div>
{/if}
