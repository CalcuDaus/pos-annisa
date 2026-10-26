<script lang="ts">
  import { onMount } from "svelte";
  import { ArrowLeftRight, Check, Sparkles } from "lucide-svelte";
  import { api } from "$lib/api";
  import { alertSuccess, alertError } from "$lib/swal";

  let type = $state<"cash_to_digital" | "digital_to_cash">("cash_to_digital");
  let principalAmount = $state<number>(100000);
  let cashAccountId = $state<number>(1);
  let digitalAccountId = $state<number>(2);
  let note = $state("");

  let feeInfo = $state({ fee: 3000, total: 103000 });
  let accounts = $state<any[]>([]);
  let history = $state<any[]>([]);
  let isSubmitting = $state(false);

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  async function calculateFee() {
    if (!principalAmount || principalAmount <= 0) return;
    try {
      const res = await api.api.v1.exchanges["calculate-fee"].get({ query: { amount: principalAmount } });
      if (res.data?.success && res.data.data) {
        feeInfo = res.data.data;
      }
    } catch (e) {
      console.error(e);
    }
  }

  async function loadData() {
    try {
      const [accRes, exRes] = await Promise.all([
        api.api.v1.accounts.get(),
        api.api.v1.exchanges.get(),
      ]);
      if (accRes.data?.success && accRes.data.data) {
        accounts = accRes.data.data;
        if (accounts.length >= 2) {
          cashAccountId = accounts[0].id;
          digitalAccountId = accounts[1].id;
        }
      }
      if (exRes.data?.success && exRes.data.data) {
        history = exRes.data.data;
      }
    } catch (e) {
      console.error(e);
    }
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    isSubmitting = true;
    try {
      const res = await api.api.v1.exchanges.post({
        type,
        cashAccountId,
        digitalAccountId,
        principalAmount: Number(principalAmount),
        note,
      });

      if (res.data?.success) {
        alertSuccess("Tukar Saldo Sukses!", "Transaksi berhasil dengan Ref: " + res.data.data?.referenceNo);
        note = "";
        loadData();
      } else {
        alertError("Gagal Transaksi", res.data?.error?.message || "Kesalahan transaksi");
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    } finally {
      isSubmitting = false;
    }
  }

  onMount(() => {
    loadData();
    calculateFee();
  });
</script>

<div style="display: flex; flex-direction: column; gap: 1.5rem;">
  <div>
    <h1 style="font-size: 1.75rem; font-weight: 800;">Tukar Saldo (Exchange Counter)</h1>
    <p style="color: var(--text-muted); font-size: 0.875rem;">
      Pertukaran uang tunai ke saldo digital (SeaBank/DANA/BCA) atau sebaliknya dengan kalkulasi otomatis biaya admin.
    </p>
  </div>

  <div style="display: grid; grid-template-columns: 480px 1fr; gap: 1.5rem;">
    <!-- Form Card -->
    <div class="card">
      <h3 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 1.25rem;">Form Transaksi Tukar Saldo</h3>
      
      <form onsubmit={handleSubmit} style="display: flex; flex-direction: column; gap: 1rem;">
        <div class="form-group">
          <label class="form-label">Tipe Pertukaran</label>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem;">
            <button 
              type="button" 
              class="btn {type === 'cash_to_digital' ? 'btn-primary' : 'btn-outline'} text-xs"
              onclick={() => { type = 'cash_to_digital'; calculateFee(); }}
            >
              Tunai ➔ Digital
            </button>
            <button 
              type="button" 
              class="btn {type === 'digital_to_cash' ? 'btn-primary' : 'btn-outline'} text-xs"
              onclick={() => { type = 'digital_to_cash'; calculateFee(); }}
            >
              Digital ➔ Tunai
            </button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Rekening Kas Tunai (Laci Toko)</label>
          <select bind:value={cashAccountId} class="select">
            {#each accounts as a}
              <option value={a.id}>{a.account_name} (Saldo: {formatRp(a.balance)})</option>
            {/each}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">Rekening Digital (SeaBank / DANA / BCA)</label>
          <select bind:value={digitalAccountId} class="select">
            {#each accounts as a}
              <option value={a.id}>{a.account_name} (Saldo: {formatRp(a.balance)})</option>
            {/each}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">Nominal Pertukaran (Rp)</label>
          <input 
            type="number" 
            bind:value={principalAmount} 
            oninput={calculateFee}
            class="input input-lg font-mono" 
            min="1000" 
            step="1000" 
            required 
          />
        </div>

        <!-- Live Fee Preview Box -->
        <div style="background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.25); border-radius: var(--radius-md); padding: 1rem; display: flex; flex-direction: column; gap: 0.5rem;">
          <div style="display: flex; justify-content: space-between; font-size: 0.85rem;">
            <span class="text-muted">Nominal Pokok:</span>
            <span class="font-mono">{formatRp(principalAmount || 0)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.85rem;">
            <span class="text-muted">Biaya Admin (Laba Toko):</span>
            <span class="font-mono text-success font-bold">+{formatRp(feeInfo.fee)}</span>
          </div>
          <div style="border-top: 1px dashed var(--border-subtle); padding-top: 0.5rem; display: flex; justify-content: space-between; font-weight: 700;">
            <span>{type === 'cash_to_digital' ? 'Total Cash Diterima dari Nasabah:' : 'Total Saldo Ditransfer Nasabah:'}</span>
            <span class="font-mono text-primary font-extrabold text-lg">{formatRp(feeInfo.total)}</span>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Catatan (Opsional)</label>
          <input bind:value={note} class="input text-sm" placeholder="Nama nasabah / nomor telepon..." />
        </div>

        <button type="submit" class="btn btn-success btn-lg" disabled={isSubmitting}>
          {isSubmitting ? 'Menyimpan...' : 'Simpan Transaksi Exchange'}
        </button>
      </form>
    </div>

    <!-- History Card -->
    <div class="card">
      <h3 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 1.25rem;">Riwayat Transaksi Exchange Terkini</h3>
      <div class="table-container">
        <table class="table">
          <thead>
            <tr>
              <th>Ref No</th>
              <th>Tipe</th>
              <th class="text-right">Pokok</th>
              <th class="text-right">Admin Fee</th>
              <th class="text-right">Total</th>
              <th>Waktu</th>
            </tr>
          </thead>
          <tbody>
            {#if history.length === 0}
              <tr>
                <td colspan="6" class="text-center text-muted" style="padding: 2rem;">Belum ada riwayat transaksi exchange.</td>
              </tr>
            {:else}
              {#each history as ex}
                <tr>
                  <td class="font-mono text-xs">{ex.reference_no}</td>
                  <td>
                    <span class="badge {ex.type === 'cash_to_digital' ? 'badge-primary' : 'badge-warning'}">
                      {ex.type === 'cash_to_digital' ? 'Tunai ➔ Digital' : 'Digital ➔ Tunai'}
                    </span>
                  </td>
                  <td class="text-right font-mono">{formatRp(ex.principal_amount)}</td>
                  <td class="text-right font-mono text-success font-semibold">+{formatRp(ex.admin_fee)}</td>
                  <td class="text-right font-mono font-bold">{formatRp(ex.total_received)}</td>
                  <td class="text-xs text-muted">{new Date(ex.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</td>
                </tr>
              {/each}
            {/if}
          </tbody>
        </table>
      </div>
    </div>
  </div>
</div>
