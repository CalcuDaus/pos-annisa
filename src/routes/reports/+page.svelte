<script lang="ts">
  import { onMount } from "svelte";
  import { 
    BarChart3, 
    RefreshCw, 
    Store, 
    Building2, 
    Layers, 
    ShieldAlert, 
    ArrowUpRight, 
    ArrowDownRight, 
    Wallet,
    Calendar,
    Filter,
    Globe,
    ShieldCheck,
    AlertTriangle,
    Sparkles,
    Coins
  } from "lucide-svelte";
  import { api } from "$lib/api";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  let reconcile = $state<any[]>([]);
  let auditSummary = $state<any>(null);
  let mutations = $state<any[]>([]);
  let summaryData = $state<any>(null);
  let isLoading = $state(true);

  // Active filter for Owner (defaults to branch.selectedBranchId or "all")
  let currentFilter = $state<string>("all");

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val || 0);
  }

  async function loadData() {
    isLoading = true;
    try {
      const activeBranch = auth.isOwner ? currentFilter : (auth.user?.branch_id || "cabang-1");
      const [rRes, mRes, sRes] = await Promise.all([
        (api.api.v1.dashboard.reconcile as any).get({ query: { branchId: activeBranch } }),
        (api.api.v1.accounts.mutations as any).get({ query: { limit: 50, branchId: activeBranch } }),
        (api.api.v1.dashboard.summary as any).get({ query: { branchId: activeBranch } })
      ]);

      if (rRes.data?.success && rRes.data.data) {
        reconcile = rRes.data.data;
        auditSummary = (rRes.data as any).auditSummary || null;
      }
      if (mRes.data?.success && mRes.data.data) mutations = mRes.data.data;
      if (sRes.data?.success && sRes.data.data) summaryData = sRes.data.data;
    } catch (e) {
      console.error("Gagal muat laporan:", e);
    } finally {
      isLoading = false;
    }
  }

  function handleFilterChange(bId: string) {
    currentFilter = bId;
    loadData();
  }

  $effect(() => {
    const _v = ui.dataVersion;
    if (!isLoading) {
      loadData();
    }
  });

  onMount(() => {
    currentFilter = auth.isOwner ? branch.selectedBranchId : (auth.user?.branch_id || "cabang-1");
    loadData();
  });
</script>

<div class="reports-page">
  {#if auth.isKasir}
    <!-- Access Denied for Kasir -->
    <div class="card access-card">
      <div class="icon-wrap-warning">
        <ShieldAlert size={44} style="color: var(--palette-coral);" />
      </div>
      <h2 style="font-size: 1.35rem; font-weight: 800; margin-bottom: 0.5rem;">Akses Terbatas: Laporan Keuangan</h2>
      <p style="color: var(--text-muted); max-width: 500px; margin: 0 auto 1.5rem auto; font-size: 0.9rem;">
        Halaman Laporan dan Audit finansial ini dikhususkan bagi <strong>Owner</strong> dan <strong>Admin</strong>.
        Akun <strong>Kasir</strong> dapat menggunakan menu Operasional Kasir & Tukar Saldo.
      </p>
      <a href="/pos" class="btn btn-primary" style="padding: 0.65rem 1.75rem; border-radius: var(--radius-md);">
        Buka Kasir POS
      </a>
    </div>
  {:else}
    <!-- Header -->
    <div class="header-bar">
      <div>
        <div style="display: flex; align-items: center; gap: 0.5rem;">
          <BarChart3 size={24} style="color: var(--palette-coral);" />
          <h1 class="page-title">Laporan & Audit Konsolidasi</h1>
        </div>
        <p class="page-subtitle">
          Pantau rekonsiliasi kas harian, selisih kasir, dan jejak transaksi mutasi lintas cabang secara akurat.
        </p>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
        <button type="button" class="btn btn-primary" onclick={() => ui.openAiDrawer()}>
          <Sparkles size={15} /> Tanya Laporan ke AI
        </button>
        <button class="btn btn-outline" onclick={loadData} disabled={isLoading}>
          <RefreshCw size={16} class={isLoading ? 'animate-spin' : ''} />
          Segarkan Laporan
        </button>
      </div>
    </div>

    <!-- Anti-Selisih Integrity Audit Banner -->
    {#if auditSummary}
      <div
        class="card"
        style="padding: 0.9rem 1.15rem; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; border-color: {auditSummary.status === 'OK' ? 'rgba(16, 185, 129, 0.4)' : 'rgba(245, 158, 11, 0.45)'}; background: {auditSummary.status === 'OK' ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.1)'};"
      >
        <div style="display: flex; align-items: center; gap: 0.65rem;">
          {#if auditSummary.status === "OK"}
            <ShieldCheck size={22} style="color: var(--success); flex-shrink: 0;" />
            <div>
              <strong style="color: var(--success); font-size: 0.92rem;">Audit Integritas Buku Besar: Selisih Rp 0 (Seimbang)</strong>
              <p class="text-xs text-muted" style="margin: 0.1rem 0 0 0;">
                Semua {auditSummary.balancedAccounts} dari {auditSummary.totalAccounts} rekening aktif cocok 100% dengan riwayat mutasi.
              </p>
            </div>
          {:else}
            <AlertTriangle size={22} style="color: #d97706; flex-shrink: 0;" />
            <div>
              <strong style="color: #d97706; font-size: 0.92rem;">Terdeteksi Selisih Historis: {formatRp(auditSummary.totalDiscrepancy)}</strong>
              <p class="text-xs text-muted" style="margin: 0.1rem 0 0 0;">
                {auditSummary.balancedAccounts} dari {auditSummary.totalAccounts} rekening cocok. Selisih berasal dari transaksi sebelum upgrade double-entry; transaksi baru dijamin selisih Rp 0.
              </p>
            </div>
          {/if}
        </div>
      </div>
    {/if}

    <!-- Branch Selector Tabs (Khusus Owner) -->
    {#if auth.isOwner}
      <div class="branch-filter-tabs">
        <button 
          type="button"
          class="tab-btn {currentFilter === 'all' ? 'tab-active' : ''}"
          onclick={() => handleFilterChange('all')}
        >
          <Layers size={16} />
          <span>Semua Cabang (Konsolidasi Total)</span>
        </button>

        {#each branch.branches as b}
          <button 
            type="button"
            class="tab-btn {currentFilter === b.id ? 'tab-active' : ''}"
            onclick={() => handleFilterChange(b.id)}
          >
            <Store size={16} />
            <span>{b.name}</span>
          </button>
        {/each}
      </div>
    {:else}
      <!-- Admin Branch Notice -->
      <div class="admin-notice">
        <Store size={16} style="color: var(--palette-coral);" />
        <span>Menampilkan Laporan Khusus Cabang: <strong>{branch.activeBranchName}</strong></span>
      </div>
    {/if}

    <!-- Summary KPI Cards -->
    <div class="kpi-grid">
      <!-- Total Money -->
      <div class="card kpi-card">
        <div class="kpi-top">
          <span class="kpi-title">TOTAL SALDO (KAS & BANK)</span>
          <div class="kpi-icon-wrap">
            <Wallet size={18} />
          </div>
        </div>
        <div class="kpi-value">{formatRp(summaryData?.totalMoney || 0)}</div>
        <span class="kpi-sub">
          {#if currentFilter === 'all'}
            Terkonsolidasi {branch.branches.length || 2} Cabang Toko
          {:else}
            Khusus {branch.branches.find((b) => b.id === currentFilter)?.name || currentFilter}
          {/if}
        </span>
      </div>

      <!-- Financial Service Fee Profit (Layanan Keuangan / Jasa Agen) -->
      <div class="card kpi-card fee-summary-card">
        <div class="kpi-top">
          <span class="kpi-title">FEE UNTUNG LAYANAN KEUANGAN</span>
          <div class="kpi-icon-wrap fee-icon-wrap">
            <Coins size={18} />
          </div>
        </div>
        <div class="kpi-value fee-value">
          +{formatRp(summaryData?.financialServiceFee?.todayFee || 0)}
        </div>
        <span class="kpi-sub">
          {#if (summaryData?.financialServiceFee?.todayCount || 0) > 0}
            Hari ini ({summaryData.financialServiceFee.todayCount} trx) • Beli {formatRp(summaryData.financialServiceFee.todayCashToDigitalFee || 0)} · Tarik {formatRp(summaryData.financialServiceFee.todayDigitalToCashFee || 0)}{#if (summaryData?.financialServiceFee?.todayPpobFee || 0) > 0} · PPOB {formatRp(summaryData.financialServiceFee.todayPpobFee)}{/if}
          {:else}
            Hari ini (0 transaksi jasa agen / tukar saldo / PPOB)
          {/if}
        </span>
        <div class="fee-month-row">
          <span>Akumulasi Bulan Ini ({summaryData?.financialServiceFee?.monthCount || 0} trx)</span>
          <strong class="font-mono">+{formatRp(summaryData?.financialServiceFee?.monthFee || 0)}</strong>
        </div>
      </div>

      <!-- Today Income -->
      <div class="card kpi-card">
        <div class="kpi-top">
          <span class="kpi-title">PEMASUKAN HARI INI</span>
          <div class="kpi-icon-wrap" style="color: var(--success); background: rgba(16, 185, 129, 0.15);">
            <ArrowUpRight size={18} />
          </div>
        </div>
        <div class="kpi-value text-success">+{formatRp(summaryData?.todayIncome || 0)}</div>
        <span class="kpi-sub">Transaksi penjualan & jasa keuangan</span>
      </div>

      <!-- Today Expense -->
      <div class="card kpi-card">
        <div class="kpi-top">
          <span class="kpi-title">PENGELUARAN HARI INI</span>
          <div class="kpi-icon-wrap" style="color: var(--danger); background: rgba(239, 68, 68, 0.15);">
            <ArrowDownRight size={18} />
          </div>
        </div>
        <div class="kpi-value text-danger">-{formatRp(summaryData?.todayExpense || 0)}</div>
        <span class="kpi-sub">Biaya operasional & transfer</span>
      </div>

      <!-- Branch Comparison if Owner & All -->
      {#if auth.isOwner && currentFilter === 'all' && summaryData?.branchBreakdown}
        <div class="card kpi-card breakdown-card">
          <span class="kpi-title">KOMPARASI CABANG</span>
          <div class="breakdown-list">
            {#each summaryData.branchBreakdown as bb}
              <div class="breakdown-row">
                <span class="bb-name" style="display: flex; align-items: center; gap: 0.35rem;">
                  <Store size={14} style="color: var(--palette-coral);" />
                  <span>{bb.branchName}</span>
                </span>
                <strong class="bb-amount font-mono">{formatRp(bb.totalMoney)}</strong>
              </div>
            {/each}
          </div>
        </div>
      {/if}
    </div>

    <!-- Rekonsiliasi Saldo Kasir -->
    <div class="card">
      <div class="card-header-flex">
        <div>
          <h3 class="card-title">Rekonsiliasi Saldo Kasir Harian</h3>
          <p class="card-subtitle">Perhitungan otomatis Saldo Awal, Total Masuk, Total Keluar, dan Selisih Buku Kasir.</p>
        </div>
      </div>

      <div class="table-container">
        <table class="table">
          <thead>
            <tr>
              <th>Akun / Rekening</th>
              <th>Cabang Penugasan</th>
              <th class="text-right">Saldo Awal</th>
              <th class="text-right">Total Masuk</th>
              <th class="text-right">Total Keluar</th>
              <th class="text-right">Saldo Akhir</th>
              <th class="text-right">Perubahan Hari Ini</th>
              <th class="text-right">Audit Buku</th>
            </tr>
          </thead>
          <tbody>
            {#if reconcile.length === 0}
              <tr>
                <td colspan="8" style="text-align: center; padding: 2rem; color: var(--text-muted);">
                  Belum ada data rekonsiliasi untuk cabang ini.
                </td>
              </tr>
            {:else}
              {#each reconcile as r}
                <tr>
                  <td>
                    <strong>{r.account_name}</strong>
                  </td>
                  <td>
                    {#if r.branch_id === 'all'}
                      <span class="badge badge-all" style="display: inline-flex; align-items: center; gap: 0.3rem;">
                        <Globe size={12} />
                        <span>Terkonsolidasi</span>
                      </span>
                    {:else if r.branch_id === 'cabang-1'}
                      <span class="badge badge-c1" style="display: inline-flex; align-items: center; gap: 0.3rem;">
                        <Building2 size={12} />
                        <span>Toko 1 (Pusat)</span>
                      </span>
                    {:else if r.branch_id === 'cabang-2'}
                      <span class="badge badge-c2" style="display: inline-flex; align-items: center; gap: 0.3rem;">
                        <Store size={12} />
                        <span>Toko 2 (Cabang)</span>
                      </span>
                    {:else}
                      <span class="badge">{r.branch_name || '-'}</span>
                    {/if}
                  </td>
                  <td class="text-right font-mono">{formatRp(r.begin_balance)}</td>
                  <td class="text-right font-mono text-success font-semibold">+{formatRp(r.total_in || 0)}</td>
                  <td class="text-right font-mono text-danger font-semibold">-{formatRp(r.total_out || 0)}</td>
                  <td class="text-right font-mono font-bold">{formatRp(r.current_balance)}</td>
                  <td class="text-right font-mono {r.difference >= 0 ? 'text-success' : 'text-danger'}">
                    {r.difference >= 0 ? '+' : ''}{formatRp(r.difference)}
                  </td>
                  <td class="text-right font-mono">
                    {#if r.is_balanced}
                      <span class="badge badge-success">✅ Selisih Rp 0</span>
                    {:else}
                      <span class="badge badge-danger" title="Saldo Buku Mutasi: {formatRp(r.ledger_balance)}">
                        ⚠️ {r.audit_discrepancy >= 0 ? '+' : ''}{formatRp(r.audit_discrepancy)}
                      </span>
                    {/if}
                  </td>
                </tr>
              {/each}
            {/if}
          </tbody>
        </table>
      </div>
    </div>

    <!-- Mutasi General Ledger -->
    <div class="card">
      <div class="card-header-flex">
        <div>
          <h3 class="card-title">Log Audit Mutasi General Ledger (50 Terakhir)</h3>
          <p class="card-subtitle">Pencatatan real-time debit / kredit per rekening beserta sumber referensinya.</p>
        </div>
      </div>

      <div class="table-container">
        <table class="table">
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Cabang</th>
              <th>Akun</th>
              <th>Tipe</th>
              <th class="text-right">Nominal</th>
              <th class="text-right">Saldo Sesudah</th>
              <th>Referensi</th>
              <th>Catatan</th>
            </tr>
          </thead>
          <tbody>
            {#if mutations.length === 0}
              <tr>
                <td colspan="8" style="text-align: center; padding: 2rem; color: var(--text-muted);">
                  Belum ada log mutasi tercatat.
                </td>
              </tr>
            {:else}
              {#each mutations as m}
                <tr>
                  <td class="font-mono text-xs text-muted">
                    {new Date(m.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}
                  </td>
                  <td>
                    {#if m.branch_id === 'cabang-1'}
                      <span class="badge badge-c1-sm">Toko 1</span>
                    {:else if m.branch_id === 'cabang-2'}
                      <span class="badge badge-c2-sm">Toko 2</span>
                    {:else}
                      <span class="badge badge-all-sm">Bersama</span>
                    {/if}
                  </td>
                  <td>
                    <strong>{m.account?.account_name || 'Rekening'}</strong>
                  </td>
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
            {/if}
          </tbody>
        </table>
      </div>
    </div>
  {/if}
</div>

<style>
  .reports-page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    max-width: 1200px;
    margin: 0 auto;
    padding-bottom: 3rem;
  }

  .header-bar {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .page-title {
    font-size: 1.65rem;
    font-weight: 800;
    color: var(--text-main);
    letter-spacing: -0.02em;
  }

  .page-subtitle {
    font-size: 0.86rem;
    color: var(--text-muted);
    margin-top: 0.25rem;
  }

  /* Branch Filter Tabs for Owner */
  .branch-filter-tabs {
    display: flex;
    gap: 0.65rem;
    background: var(--bg-surface);
    padding: 0.45rem;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    overflow-x: auto;
  }

  .tab-btn {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.55rem 1rem;
    border-radius: var(--radius-md);
    background: transparent;
    border: none;
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--text-muted);
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.2s ease;
  }

  .tab-btn:hover {
    color: var(--text-main);
    background: var(--bg-card-hover);
  }

  .tab-active {
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.2), rgba(235, 137, 91, 0.15)) !important;
    color: var(--palette-coral) !important;
    border: 1px solid rgba(218, 101, 86, 0.35);
    box-shadow: var(--shadow-raised);
  }

  .admin-notice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: var(--bg-surface);
    padding: 0.6rem 1rem;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    font-size: 0.85rem;
    color: var(--text-main);
  }

  /* KPI Cards */
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    gap: 1rem;
  }

  .kpi-card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 1.15rem;
    min-width: 0;
  }

  .kpi-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.75rem;
  }

  .kpi-title {
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }

  .kpi-icon-wrap {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: rgba(218, 101, 86, 0.15);
    color: var(--palette-coral);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .kpi-value {
    font-size: 1.5rem;
    font-weight: 800;
    font-family: var(--font-mono);
    color: var(--text-main);
    line-height: 1.1;
  }

  .kpi-sub {
    font-size: 0.72rem;
    color: var(--text-muted);
    margin-top: 0.4rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .fee-summary-card {
    background: linear-gradient(135deg, rgba(245, 158, 11, 0.08), rgba(235, 137, 91, 0.05));
    border-color: rgba(245, 158, 11, 0.3);
  }

  .fee-icon-wrap {
    color: #d97706;
    background: rgba(245, 158, 11, 0.16);
  }

  .fee-value {
    color: #d97706;
  }

  .fee-month-row {
    margin-top: 0.65rem;
    padding-top: 0.5rem;
    border-top: 1px dashed rgba(245, 158, 11, 0.32);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    font-size: 0.73rem;
    color: var(--text-muted);
  }

  .fee-month-row strong {
    color: var(--success);
    font-weight: 800;
  }

  .breakdown-card {
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.08), rgba(235, 137, 91, 0.05));
    border: 1px solid rgba(218, 101, 86, 0.25);
  }

  .breakdown-list {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    margin-top: 0.5rem;
  }

  .breakdown-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.8rem;
  }

  .bb-name {
    color: var(--text-muted);
    font-weight: 600;
  }

  .bb-amount {
    color: var(--palette-coral);
    font-weight: 700;
  }

  .card-header-flex {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 1.25rem;
  }

  .card-title {
    font-size: 1.15rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .card-subtitle {
    font-size: 0.8rem;
    color: var(--text-muted);
    margin-top: 0.2rem;
  }

  /* Branch Badges in Tables */
  .badge-all {
    background: rgba(235, 137, 91, 0.2);
    color: #d97706;
    border: 1px solid rgba(235, 137, 91, 0.4);
    font-weight: 700;
  }

  .badge-c1 {
    background: rgba(16, 185, 129, 0.15);
    color: #059669;
    border: 1px solid rgba(16, 185, 129, 0.3);
    font-weight: 700;
  }

  .badge-c2 {
    background: rgba(59, 130, 246, 0.15);
    color: #2563eb;
    border: 1px solid rgba(59, 130, 246, 0.3);
    font-weight: 700;
  }

  .badge-c1-sm {
    background: rgba(16, 185, 129, 0.15);
    color: #059669;
    font-size: 0.65rem;
    padding: 0.1rem 0.35rem;
  }

  .badge-c2-sm {
    background: rgba(59, 130, 246, 0.15);
    color: #2563eb;
    font-size: 0.65rem;
    padding: 0.1rem 0.35rem;
  }

  .badge-all-sm {
    background: rgba(235, 137, 91, 0.15);
    color: #d97706;
    font-size: 0.65rem;
    padding: 0.1rem 0.35rem;
  }

  .access-card {
    text-align: center;
    padding: 3.5rem 1.5rem;
    margin-top: 2rem;
  }

  .icon-wrap-warning {
    margin-bottom: 1rem;
  }
</style>
