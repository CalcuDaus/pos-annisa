<script lang="ts">
  import { onMount } from "svelte";
  import { BarChart3, RefreshCw } from "lucide-svelte";
  import { api } from "$lib/api";

  let reconcile = $state<any[]>([]);
  let mutations = $state<any[]>([]);

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  async function loadData() {
    try {
      const [rRes, mRes] = await Promise.all([
        api.api.v1.dashboard.reconcile.get(),
        api.api.v1.accounts.mutations.get({ query: { limit: 50 } }),
      ]);
      if (rRes.data?.success && rRes.data.data) reconcile = rRes.data.data;
      if (mRes.data?.success && mRes.data.data) mutations = mRes.data.data;
    } catch (e) {
      console.error(e);
    }
  }

  onMount(() => {
    loadData();
  });
</script>

<div style="display: flex; flex-direction: column; gap: 1.5rem;">
  <div style="display: flex; justify-content: space-between; align-items: center;">
    <div>
      <h1 style="font-size: 1.75rem; font-weight: 800;">Laporan & Audit Mutasi</h1>
      <p style="color: var(--text-muted); font-size: 0.875rem;">Laporan rekonsiliasi saldo kasir dan jejak audit mutasi general ledger.</p>
    </div>
    <button class="btn btn-outline" onclick={loadData}><RefreshCw size={16} /> Segarkan Laporan</button>
  </div>

  <div class="card">
    <h3 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 1rem;">Rekonsiliasi Saldo Kasir Harian</h3>
    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th>Akun</th>
            <th class="text-right">Saldo Awal</th>
            <th class="text-right">Total Masuk</th>
            <th class="text-right">Total Keluar</th>
            <th class="text-right">Saldo Akhir</th>
            <th class="text-right">Selisih</th>
            <th class="text-right">%</th>
          </tr>
        </thead>
        <tbody>
          {#each reconcile as r}
            <tr>
              <td><strong>{r.account_name}</strong></td>
              <td class="text-right font-mono">{formatRp(r.begin_balance)}</td>
              <td class="text-right font-mono text-success font-semibold">+{formatRp(r.total_in || 0)}</td>
              <td class="text-right font-mono text-danger font-semibold">-{formatRp(r.total_out || 0)}</td>
              <td class="text-right font-mono font-bold">{formatRp(r.current_balance)}</td>
              <td class="text-right font-mono {r.difference >= 0 ? 'text-success' : 'text-danger'}">
                {r.difference >= 0 ? '+' : ''}{formatRp(r.difference)}
              </td>
              <td class="text-right">
                <span class="badge {r.percentage >= 0 ? 'badge-success' : 'badge-danger'}">
                  {r.percentage >= 0 ? '+' : ''}{r.percentage}%
                </span>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>

  <div class="card">
    <h3 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 1rem;">Log Audit Mutasi General Ledger (50 Terakhir)</h3>
    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th>Waktu</th>
            <th>Akun</th>
            <th>Tipe</th>
            <th class="text-right">Nominal</th>
            <th class="text-right">Saldo Setelahnya</th>
            <th>Referensi</th>
            <th>Catatan</th>
          </tr>
        </thead>
        <tbody>
          {#each mutations as m}
            <tr>
              <td class="font-mono text-xs text-muted">{new Date(m.created_at).toLocaleString('id-ID')}</td>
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
              <td><span class="badge badge-primary">{m.reference_type || '-'}</span></td>
              <td class="text-xs text-muted">{m.note || '-'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
</div>
