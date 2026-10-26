<script lang="ts">
  import { onMount } from "svelte";
  import { Banknote, Wallet, ArrowDownLeft, ArrowUpRight } from "lucide-svelte";
  import { api } from "$lib/api";
  import { alertSuccess, alertError } from "$lib/swal";

  let accounts = $state<any[]>([]);
  let mutations = $state<any[]>([]);
  let selectedAccountId = $state<number>(1);
  let amount = $state<number>(50000);
  let typeTransaction = $state<"in" | "out">("in");
  let isProfit = $state<"profit" | "not_profit" | "manual">("profit");
  let note = $state("");
  let isSubmitting = $state(false);

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  async function loadData() {
    try {
      const [aRes, mRes] = await Promise.all([
        api.api.v1.accounts.get(),
        api.api.v1.accounts.mutations.get({ query: { limit: 20 } }),
      ]);
      if (aRes.data?.success && aRes.data.data) {
        accounts = aRes.data.data;
        if (accounts.length > 0) selectedAccountId = accounts[0].id;
      }
      if (mRes.data?.success && mRes.data.data) {
        mutations = mRes.data.data;
      }
    } catch (e) {
      console.error(e);
    }
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    isSubmitting = true;
    try {
      const res = await api.api.v1["sales-money"].post({
        accountId: selectedAccountId,
        amount: Number(amount),
        typeTransaction,
        isProfit,
        note,
      });

      if (res.data?.success) {
        alertSuccess("Berhasil!", "Transaksi jasa keuangan berhasil dicatat.");
        note = "";
        loadData();
      } else {
        alertError("Gagal", res.data?.error?.message || "Kesalahan transaksi");
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    } finally {
      isSubmitting = false;
    }
  }

  onMount(() => {
    loadData();
  });
</script>

<div style="display: flex; flex-direction: column; gap: 1.5rem;">
  <div>
    <h1 style="font-size: 1.75rem; font-weight: 800;">Jasa Transaksi Keuangan (Sales-Money)</h1>
    <p style="color: var(--text-muted); font-size: 0.875rem;">
      Pencatatan jasa tarik tunai, setor tunai, top-up e-wallet, dan mutasi saldo operasional kasir.
    </p>
  </div>

  <!-- Accounts Cards -->
  <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 0.75rem;">
    {#each accounts as acc}
      <button 
        type="button"
        class="card"
        style="padding: 1rem; text-align: left; cursor: pointer; border-color: {selectedAccountId === acc.id ? 'var(--primary)' : 'var(--border-subtle)'}; background: {selectedAccountId === acc.id ? 'rgba(59, 130, 246, 0.1)' : 'var(--bg-card)'};"
        onclick={() => selectedAccountId = acc.id}
      >
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
          <Wallet size={18} class="text-primary" />
          {#if selectedAccountId === acc.id}
            <span class="badge badge-primary text-xs">Dipilih</span>
          {/if}
        </div>
        <div style="font-weight: 700; font-size: 0.95rem;">{acc.account_name}</div>
        <div class="font-mono font-bold text-success" style="font-size: 1.1rem; margin-top: 0.25rem;">{formatRp(acc.balance)}</div>
      </button>
    {/each}
  </div>

  <div style="display: grid; grid-template-columns: 460px 1fr; gap: 1.5rem;">
    <!-- Form -->
    <div class="card">
      <h3 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 1.25rem;">Form Mutasi Keuangan</h3>
      <form onsubmit={handleSubmit} style="display: flex; flex-direction: column; gap: 1rem;">
        <div class="form-group">
          <label class="form-label">Tipe Transaksi</label>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem;">
            <button 
              type="button" 
              class="btn {typeTransaction === 'in' ? 'btn-success' : 'btn-outline'}"
              onclick={() => typeTransaction = 'in'}
            >
              <ArrowDownLeft size={16} /> Uang Masuk
            </button>
            <button 
              type="button" 
              class="btn {typeTransaction === 'out' ? 'btn-danger' : 'btn-outline'}"
              onclick={() => typeTransaction = 'out'}
            >
              <ArrowUpRight size={16} /> Uang Keluar
            </button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Nominal Uang (Rp)</label>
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
          <label class="form-label">Kategori Keuntungan / Beban</label>
          <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 0.4rem;">
            <button 
              type="button" 
              class="btn {isProfit === 'profit' ? 'btn-primary' : 'btn-outline'} text-xs"
              onclick={() => isProfit = 'profit'}
            >
              Untung (Jasa)
            </button>
            <button 
              type="button" 
              class="btn {isProfit === 'not_profit' ? 'btn-danger' : 'btn-outline'} text-xs"
              onclick={() => isProfit = 'not_profit'}
            >
              Beban Toko
            </button>
            <button 
              type="button" 
              class="btn {isProfit === 'manual' ? 'btn-warning' : 'btn-outline'} text-xs"
              onclick={() => isProfit = 'manual'}
            >
              Pribadi
            </button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Keterangan / Catatan</label>
          <input bind:value={note} class="input text-sm" placeholder="Contoh: Tarik tunai nasabah BCA..." />
        </div>

        <button type="submit" class="btn btn-success btn-lg" disabled={isSubmitting}>
          {isSubmitting ? 'Menyimpan...' : 'Simpan Transaksi Keuangan'}
        </button>
      </form>
    </div>

    <!-- Mutations History -->
    <div class="card">
      <h3 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 1.25rem;">Mutasi Rekening Terkini</h3>
      <div class="table-container">
        <table class="table">
          <thead>
            <tr>
              <th>Rekening</th>
              <th>Tipe</th>
              <th class="text-right">Nominal</th>
              <th class="text-right">Saldo Akhir</th>
              <th>Keterangan</th>
              <th>Waktu</th>
            </tr>
          </thead>
          <tbody>
            {#if mutations.length === 0}
              <tr>
                <td colspan="6" class="text-center text-muted" style="padding: 2rem;">Belum ada mutasi hari ini.</td>
              </tr>
            {:else}
              {#each mutations as m}
                <tr>
                  <td><strong>{m.account?.account_name}</strong></td>
                  <td>
                    <span class="badge {m.mutation_type === 'in' ? 'badge-success' : 'badge-danger'}">
                      {m.mutation_type === 'in' ? 'Masuk' : 'Keluar'}
                    </span>
                  </td>
                  <td class="text-right font-mono {m.mutation_type === 'in' ? 'text-success' : 'text-danger'} font-bold">
                    {m.mutation_type === 'in' ? '+' : '-'}{formatRp(m.amount)}
                  </td>
                  <td class="text-right font-mono text-muted">{formatRp(m.balance_after)}</td>
                  <td class="text-xs text-muted">{m.note || '-'}</td>
                  <td class="text-xs text-muted">{new Date(m.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</td>
                </tr>
              {/each}
            {/if}
          </tbody>
        </table>
      </div>
    </div>
  </div>
</div>
