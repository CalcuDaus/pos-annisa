<script lang="ts">
  import { onMount } from "svelte";
  import { Send, ArrowRight } from "lucide-svelte";
  import { api } from "$lib/api";
  import { alertSuccess, alertError, alertWarning } from "$lib/swal";
  import { ui } from "$lib/stores/ui.svelte";

  let accounts = $state<any[]>([]);
  let fromAccountId = $state<number>(1);
  let toAccountId = $state<number>(2);
  let amount = $state<number>(100000);
  let transferFee = $state<number>(0);
  let note = $state("");
  let isSubmitting = $state(false);

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  async function loadAccounts() {
    try {
      const res = await api.api.v1.accounts.get();
      if (res.data?.success && res.data.data) {
        accounts = res.data.data;
        if (accounts.length >= 2) {
          fromAccountId = accounts[0].id;
          toAccountId = accounts[1].id;
        }
      }
    } catch (e) {
      console.error(e);
    }
  }

  async function handleTransfer(e: Event) {
    e.preventDefault();
    if (fromAccountId === toAccountId) {
      alertWarning("Rekening Sama", "Rekening pengirim dan penerima tidak boleh sama!");
      return;
    }

    isSubmitting = true;
    try {
      const res = await api.api.v1.accounts.transfer.post({
        fromAccountId,
        toAccountId,
        amount: Number(amount),
        transferFee: Number(transferFee),
        note,
      });

      if (res.data?.success) {
        alertSuccess("Transfer Berhasil!", "Mutasi likuiditas sukses dengan Ref: " + res.data.data?.referenceNo);
        note = "";
        ui.notifyDataChanged();
        loadAccounts();
      } else {
        alertError("Gagal Transfer", res.data?.error?.message || "Kesalahan server");
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    } finally {
      isSubmitting = false;
    }
  }

  onMount(() => {
    loadAccounts();
  });
</script>

<div style="display: flex; flex-direction: column; gap: 1.5rem; max-width: 650px; margin: 0 auto;">
  <div>
    <h1 style="font-size: 1.75rem; font-weight: 800;">Transfer Likuiditas Antar Rekening</h1>
    <p style="color: var(--text-muted); font-size: 0.875rem;">
      Pindahkan dana antara laci kasir dan rekening bank/e-wallet operasional dengan pencatatan biaya admin otomatis.
    </p>
  </div>

  <div class="card">
    <form onsubmit={handleTransfer} style="display: flex; flex-direction: column; gap: 1.25rem;">
      <div class="transfer-accounts-grid">
        <div class="form-group" style="margin-bottom: 0;">
          <label class="form-label">Rekening Sumber (Pengirim)</label>
          <select bind:value={fromAccountId} class="select">
            {#each accounts as a}
              <option value={a.id}>{a.account_name} ({formatRp(a.balance)})</option>
            {/each}
          </select>
        </div>

        <div class="transfer-arrow-icon">
          <ArrowRight size={20} class="text-primary" />
        </div>

        <div class="form-group" style="margin-bottom: 0;">
          <label class="form-label">Rekening Tujuan (Penerima)</label>
          <select bind:value={toAccountId} class="select">
            {#each accounts as a}
              <option value={a.id}>{a.account_name} ({formatRp(a.balance)})</option>
            {/each}
          </select>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Nominal Transfer (Rp)</label>
        <input 
          type="number" 
          bind:value={amount} 
          class="input input-lg font-mono" 
          min="1000" 
          step="1000" 
          required 
        />
      </div>

      <div class="form-group">
        <label class="form-label">Biaya Admin Antar Bank (Rp)</label>
        <input 
          type="number" 
          bind:value={transferFee} 
          class="input font-mono" 
          min="0" 
          placeholder="0 jika gratis" 
        />
        <span class="text-xs text-muted">Biaya admin transfer akan otomatis dibukukan ke tabel pengeluaran operasional.</span>
      </div>

      <div class="form-group">
        <label class="form-label">Catatan</label>
        <input bind:value={note} class="input text-sm" placeholder="Contoh: Setoran uang tunai kasir ke SeaBank..." />
      </div>

      <div style="background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.25); border-radius: var(--radius-md); padding: 1rem; display: flex; justify-content: space-between; align-items: center;">
        <span class="text-sm text-muted">Total Saldo Pengirim Dipotong:</span>
        <strong class="font-mono text-xl text-primary">{formatRp(Number(amount) + Number(transferFee))}</strong>
      </div>

      <button type="submit" class="btn btn-primary btn-lg" disabled={isSubmitting}>
        <Send size={18} /> {isSubmitting ? 'Memproses Transfer...' : 'Eksekusi Transfer Likuiditas'}
      </button>
    </form>
  </div>
</div>

<style>
  .transfer-accounts-grid {
    display: grid;
    grid-template-columns: 1fr 40px 1fr;
    gap: 0.75rem;
    align-items: flex-end;
  }

  .transfer-arrow-icon {
    display: flex;
    justify-content: center;
    padding-bottom: 0.65rem;
    transition: transform 0.2s ease;
  }

  @media (max-width: 580px) {
    .transfer-accounts-grid {
      grid-template-columns: 1fr;
      align-items: stretch;
      gap: 0.5rem;
    }

    .transfer-arrow-icon {
      padding: 0.25rem 0;
      transform: rotate(90deg);
    }
  }
</style>
