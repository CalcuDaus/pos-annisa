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
    ArrowDownLeft,
    Wallet,
    Globe,
    ShieldCheck,
    AlertTriangle,
    Sparkles,
    Coins,
    TrendingUp,
    Eye,
    EyeOff,
    ChevronDown,
    ShoppingBag,
    ArrowLeftRight,
    Receipt,
    PiggyBank,
    Coffee,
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
  let mounted = $state(false);

  // Filters & view state
  let currentFilter = $state<string>("all");
  let selectedPeriod = $state<"today" | "7d" | "30d">("30d");
  let mobileSection = $state<"summary" | "reconcile" | "mutations">("summary");
  let chartTab = $state<"income" | "outcome">("income");
  let selectedSliceIdx = $state<number | null>(null);
  let hideBalances = $state(false);
  let mutationFilter = $state<"all" | "in" | "out">("all");
  let visibleMutationCount = $state(15);

  const periodOptions: Array<{ id: "today" | "7d" | "30d"; label: string }> = [
    { id: "today", label: "Hari Ini" },
    { id: "7d", label: "7 Hari" },
    { id: "30d", label: "30 Hari" },
  ];

  // Calm Glacier Fintech chart palette
  const glacierIncomePalette = ["#38bdf8", "#2dd4bf", "#818cf8", "#94a3b8"];
  const glacierOutcomePalette = ["#fb7185", "#2dd4bf", "#818cf8", "#94a3b8"];

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val || 0);
  }

  function displayRp(val: number, signed = false): string {
    if (hideBalances) return "Rp •••••••";
    const formatted = formatRp(Math.abs(val || 0));
    if (!signed) return val < 0 ? `-${formatted}` : formatted;
    if ((val || 0) > 0) return `+${formatted}`;
    if ((val || 0) < 0) return `-${formatted}`;
    return formatted;
  }

  function getCategoryIcon(name: string) {
    const lower = (name || "").toLowerCase();
    if (lower.includes("ritel") || lower.includes("produk") || lower.includes("belanja") || lower.includes("stok")) return ShoppingBag;
    if (lower.includes("tarik") || lower.includes("setor") || lower.includes("tunai") || lower.includes("volume")) return Coins;
    if (lower.includes("fee") || lower.includes("transfer") || lower.includes("saldo") || lower.includes("ppob")) return ArrowLeftRight;
    if (lower.includes("operasional") || lower.includes("utilitas")) return Receipt;
    if (lower.includes("titipan") || lower.includes("kasir")) return PiggyBank;
    return Coffee;
  }

  function formatCompactTime(iso: string): string {
    if (!iso) return "-";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  let activePeriodLabel = $derived(
    periodOptions.find((p) => p.id === selectedPeriod)?.label || "30 Hari"
  );

  let currentBreakdown = $derived(
    ((summaryData?.breakdown?.[chartTab] as any[]) || []).map((item, idx) => {
      const palette = chartTab === "income" ? glacierIncomePalette : glacierOutcomePalette;
      return {
        ...item,
        color: palette[idx % palette.length],
        icon: getCategoryIcon(item.name),
      };
    })
  );

  let totalBreakdownAmount = $derived(
    currentBreakdown.reduce((sum, item) => sum + Number(item.amount || 0), 0)
  );

  let activeSliceItem = $derived(
    selectedSliceIdx !== null && currentBreakdown[selectedSliceIdx]
      ? currentBreakdown[selectedSliceIdx]
      : null
  );

  // Mobile Wondr-style bold thick donut geometry
  const DONUT_RADIUS = 68;
  const DONUT_CIRC = 2 * Math.PI * DONUT_RADIUS;
  let mobileDonutSlices = $derived.by(() => {
    if (totalBreakdownAmount === 0) return [];
    let offset = 0;
    return currentBreakdown
      .map((item, idx) => ({ ...item, origIdx: idx }))
      .filter((item) => item.pct > 0)
      .map((item) => {
        const len = (item.pct / 100) * DONUT_CIRC;
        const activeLen = Math.max(0, len - 2.5);
        const dashArray = `${activeLen} ${DONUT_CIRC - activeLen}`;
        const dashOffset = -offset;
        offset += len;
        return { ...item, dashArray, dashOffset };
      });
  });

  let filteredMutations = $derived(
    mutationFilter === "all"
      ? mutations
      : mutations.filter((m) => m.mutation_type === mutationFilter)
  );

  let displayedMobileMutations = $derived(
    filteredMutations.slice(0, visibleMutationCount)
  );

  let activePeriodFee = $derived(
    selectedPeriod === "today"
      ? Number(summaryData?.financialServiceFee?.todayFee || 0)
      : Number(summaryData?.financialServiceFee?.periodFee ?? summaryData?.financialServiceFee?.todayFee ?? 0)
  );

  let activePeriodFeeCount = $derived(
    selectedPeriod === "today"
      ? Number(summaryData?.financialServiceFee?.todayCount || 0)
      : Number(summaryData?.financialServiceFee?.periodCount ?? summaryData?.financialServiceFee?.todayCount ?? 0)
  );

  let activeNetProfit = $derived(
    selectedPeriod === "today"
      ? Number(summaryData?.todayProfit || 0)
      : Number(summaryData?.totalProfit || 0)
  );

  async function loadData() {
    isLoading = true;
    try {
      const activeBranch = auth.isOwner ? currentFilter : (auth.user?.branch_id || "cabang-1");
      const [rRes, mRes, sRes] = await Promise.all([
        (api.api.v1.dashboard.reconcile as any).get({ query: { branchId: activeBranch } }),
        (api.api.v1.accounts.mutations as any).get({ query: { limit: 60, branchId: activeBranch } }),
        (api.api.v1.dashboard.summary as any).get({ query: { branchId: activeBranch, period: selectedPeriod } }),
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
    visibleMutationCount = 15;
  }

  $effect(() => {
    const _f = currentFilter;
    const _p = selectedPeriod;
    const _v = ui.dataVersion;
    if (mounted) {
      loadData();
    }
  });

  // Keep synced if owner switches global branch selector in top Navbar
  $effect(() => {
    const globalBranch = branch.selectedBranchId;
    if (mounted && auth.isOwner && globalBranch) {
      currentFilter = globalBranch;
    }
  });

  onMount(() => {
    currentFilter = auth.isOwner ? branch.selectedBranchId : (auth.user?.branch_id || "cabang-1");
    mounted = true;
  });
</script>

<div class="reports-root">
  {#if auth.isKasir}
    <!-- Access Denied for Kasir -->
    <div class="card access-card">
      <div class="icon-wrap-warning">
        <ShieldAlert size={44} style="color: var(--primary);" />
      </div>
      <h2 style="font-size: 1.25rem; font-weight: 800; margin-bottom: 0.5rem;">Akses Terbatas: Laporan Audit</h2>
      <p style="color: var(--text-muted); max-width: 460px; margin: 0 auto 1.4rem auto; font-size: 0.88rem; line-height: 1.5;">
        Halaman Audit Konsolidasi ini dikhususkan untuk <strong>Owner</strong> dan <strong>Admin</strong>.
        Akun <strong>Kasir</strong> dapat melihat ringkasan di Dashboard Rekap atau Riwayat Transaksi.
      </p>
      <div style="display: flex; gap: 0.6rem; justify-content: center; flex-wrap: wrap;">
        <a href="/?view=rekap" class="btn btn-primary">Buka Rekap Kasir</a>
        <a href="/history" class="btn btn-outline">Riwayat Transaksi</a>
      </div>
    </div>
  {:else}
    <!-- ======================================================================= -->
    <!-- MOBILE REKAP & AUDIT EXPERIENCE (<= 768px — Wondr x Jago Glacier Style) -->
    <!-- ======================================================================= -->
    <div class="mobile-rekap-page">
      <!-- Wondr-Style Teal-Sky Hero Banner -->
      <section class="mr-banner">
        <div class="mr-banner-top">
          <div>
            <h1 class="mr-title">Rekap keuanganmu</h1>
            <span class="mr-subtitle">Audit & arus kas real-time</span>
          </div>
          <div class="mr-banner-actions">
            <button
              type="button"
              class="mr-icon-btn"
              onclick={() => (hideBalances = !hideBalances)}
              aria-label={hideBalances ? "Tampilkan nominal" : "Sembunyikan nominal"}
            >
              {#if hideBalances}
                <EyeOff size={16} />
              {:else}
                <Eye size={16} />
              {/if}
            </button>
            <button
              type="button"
              class="mr-icon-btn"
              onclick={() => ui.openAiDrawer()}
              aria-label="Tanya Laporan ke AI"
              title="Tanya AI"
            >
              <Sparkles size={16} />
            </button>
            <button
              type="button"
              class="mr-icon-btn"
              onclick={loadData}
              disabled={isLoading}
              aria-label="Segarkan laporan"
            >
              <RefreshCw size={16} class={isLoading ? "spin-slow" : ""} />
            </button>
          </div>
        </div>

        <!-- Centered Period Pills -->
        <div class="mr-period-row" role="tablist" aria-label="Pilih periode laporan">
          {#each periodOptions as opt}
            <button
              type="button"
              class="mr-period-pill"
              class:is-active={selectedPeriod === opt.id}
              onclick={() => {
                selectedPeriod = opt.id;
                selectedSliceIdx = null;
              }}
            >
              {opt.label}
            </button>
          {/each}
        </div>

        <!-- Scope Selector Pill (Wondr white rounded dropdown bar) -->
        {#if auth.isOwner}
          <label class="mr-scope-bar">
            <Store size={15} class="mr-scope-icon" />
            <select
              class="mr-scope-select"
              value={currentFilter}
              onchange={(e) => handleFilterChange((e.target as HTMLSelectElement).value)}
              aria-label="Filter cabang laporan"
            >
              <option value="all">Semua Cabang ({reconcile.length} rekening)</option>
              {#each branch.branches as b}
                <option value={b.id}>{b.name}</option>
              {/each}
            </select>
            <ChevronDown size={15} class="mr-scope-chev" />
          </label>
        {:else}
          <div class="mr-scope-bar is-static">
            <Store size={15} class="mr-scope-icon" />
            <span class="mr-scope-text">{branch.activeBranchName} • {reconcile.length} rekening</span>
          </div>
        {/if}
      </section>

      <!-- Floating Solid Surface Summary Card (No translucent bleed!) -->
      <section class="mr-float-card">
        <div class="mr-flow-grid">
          <div class="mr-flow-col">
            <span class="mr-flow-lbl"><span class="mr-dot dot-in"></span> Pemasukan</span>
            <strong class="mr-flow-val font-mono">{displayRp(summaryData?.inflow || 0)}</strong>
          </div>
          <div class="mr-flow-div"></div>
          <div class="mr-flow-col">
            <span class="mr-flow-lbl"><span class="mr-dot dot-out"></span> Pengeluaran</span>
            <strong class="mr-flow-val font-mono">{displayRp(summaryData?.outflow || 0)}</strong>
          </div>
        </div>

        <div class="mr-surplus-box">
          <span class="mr-surplus-lbl">Surplus / Selisih ({activePeriodLabel})</span>
          <strong
            class="mr-surplus-val font-mono {(summaryData?.surplus || 0) >= 0 ? 'text-success' : 'text-danger'}"
          >
            {displayRp(summaryData?.surplus || 0, true)}
          </strong>
        </div>
      </section>

      <!-- Compact 2-Column Profit Cards (Laba Bersih + Fee Layanan) -->
      <section class="mr-profit-grid">
        <div class="mr-mini-card">
          <div class="mr-mini-head">
            <span>Laba Bersih</span>
            <span class="mr-mini-icon ic-mint"><TrendingUp size={14} /></span>
          </div>
          <strong class="mr-mini-val font-mono text-success">
            {displayRp(activeNetProfit, true)}
          </strong>
          <small>
            {#if selectedPeriod === "today"}
              POS + Fee + PPOB hari ini
            {:else}
              Hari ini: {displayRp(summaryData?.todayProfit || 0, true)}
            {/if}
          </small>
        </div>

        <div class="mr-mini-card">
          <div class="mr-mini-head">
            <span>Fee & PPOB</span>
            <span class="mr-mini-icon ic-sky"><Coins size={14} /></span>
          </div>
          <strong class="mr-mini-val font-mono text-primary">
            {displayRp(activePeriodFee, true)}
          </strong>
          <small>
            {activePeriodFeeCount} trx • Bln: {displayRp(summaryData?.financialServiceFee?.monthFee || 0, true)}
          </small>
        </div>
      </section>

      <!-- Compact 1-Line Audit Integrity Chip -->
      {#if auditSummary}
        <div class="mr-audit-chip" class:is-warn={auditSummary.status !== "OK"}>
          {#if auditSummary.status === "OK"}
            <ShieldCheck size={16} class="mr-audit-ico" />
            <span>
              <strong>Selisih Rp 0</strong> · {auditSummary.balancedAccounts}/{auditSummary.totalAccounts} rekening cocok
            </span>
          {:else}
            <AlertTriangle size={16} class="mr-audit-ico" />
            <span>
              <strong>Selisih historis {formatRp(auditSummary.totalDiscrepancy)}</strong> · {auditSummary.balancedAccounts}/{auditSummary.totalAccounts} cocok
            </span>
          {/if}
        </div>
      {/if}

      <!-- 3-Segment Mobile Section Switcher: Ringkasan | Rekonsiliasi | Mutasi -->
      <div class="mr-sec-tabs" role="tablist" aria-label="Bagian laporan">
        <button
          type="button"
          class="mr-sec-tab"
          class:is-active={mobileSection === "summary"}
          onclick={() => (mobileSection = "summary")}
        >
          Ringkasan
        </button>
        <button
          type="button"
          class="mr-sec-tab"
          class:is-active={mobileSection === "reconcile"}
          onclick={() => (mobileSection = "reconcile")}
        >
          Rekonsiliasi
        </button>
        <button
          type="button"
          class="mr-sec-tab"
          class:is-active={mobileSection === "mutations"}
          onclick={() => (mobileSection = "mutations")}
        >
          Mutasi
        </button>
      </div>

      <!-- SUB-TAB 1: RINGKASAN (Wondr Rincian Kategori + Donut + Branch Breakdown) -->
      {#if mobileSection === "summary"}
        <!-- Pemasukan / Pengeluaran Pill Toggle -->
        <div class="mr-io-toggle">
          <button
            type="button"
            class="mr-io-btn"
            class:is-active={chartTab === "income"}
            onclick={() => {
              chartTab = "income";
              selectedSliceIdx = null;
            }}
          >
            Pemasukan
          </button>
          <button
            type="button"
            class="mr-io-btn"
            class:is-active={chartTab === "outcome"}
            onclick={() => {
              chartTab = "outcome";
              selectedSliceIdx = null;
            }}
          >
            Pengeluaran
          </button>
        </div>

        <section class="mr-panel">
          <div class="mr-panel-head">
            <h2>Rincian kategori</h2>
            <span class="mr-panel-badge">{activePeriodLabel}</span>
          </div>

          <div class="mr-donut-wrap">
            <svg class="mr-donut-svg" viewBox="0 0 184 184" aria-label="Grafik proporsi kategori">
              <circle
                cx="92"
                cy="92"
                r={DONUT_RADIUS}
                fill="none"
                stroke="var(--border-subtle)"
                stroke-width="26"
              />
              <g transform="rotate(-90 92 92)">
                {#each mobileDonutSlices as slice}
                  <circle
                    cx="92"
                    cy="92"
                    r={DONUT_RADIUS}
                    fill="none"
                    stroke={slice.color}
                    stroke-width={selectedSliceIdx === slice.origIdx ? "31" : "26"}
                    stroke-dasharray={slice.dashArray}
                    stroke-dashoffset={slice.dashOffset}
                    class="mr-donut-arc"
                  />
                {/each}
              </g>
            </svg>
            <div class="mr-donut-center">
              <span class="mr-dc-lbl">
                {activeSliceItem ? `${activeSliceItem.pct}%` : chartTab === "income" ? "Total Masuk" : "Total Keluar"}
              </span>
              <strong class="mr-dc-val font-mono">
                {displayRp(activeSliceItem ? activeSliceItem.amount : totalBreakdownAmount)}
              </strong>
            </div>
          </div>

          <div class="mr-cat-list">
            {#if totalBreakdownAmount === 0}
              <div class="mr-empty">
                Belum ada mutasi {chartTab === "income" ? "pemasukan" : "pengeluaran"} pada periode ini.
              </div>
            {:else}
              {#each currentBreakdown as item, idx}
                <button
                  type="button"
                  class="mr-cat-row"
                  class:is-selected={selectedSliceIdx === idx}
                  onclick={() => (selectedSliceIdx = selectedSliceIdx === idx ? null : idx)}
                >
                  <span class="mr-cat-icon" style="background: {item.color}22; color: {item.color};">
                    <item.icon size={18} />
                  </span>
                  <div class="mr-cat-meta">
                    <span class="mr-cat-name">{item.name}</span>
                    <strong class="mr-cat-amt font-mono">{displayRp(item.amount)}</strong>
                  </div>
                  <span class="mr-cat-pct font-mono">{item.pct}%</span>
                </button>
              {/each}
            {/if}
          </div>
        </section>

        <!-- Komparasi Cabang (Owner & All) -->
        {#if auth.isOwner && currentFilter === "all" && summaryData?.branchBreakdown?.length > 0}
          <section class="mr-panel">
            <div class="mr-panel-head">
              <h2>Total saldo per cabang</h2>
              <span class="mr-panel-badge font-mono">{displayRp(summaryData?.totalMoney || 0)}</span>
            </div>
            <div class="mr-branch-list">
              {#each summaryData.branchBreakdown as bb}
                <div class="mr-branch-row">
                  <div class="mr-branch-left">
                    <span class="mr-branch-ico"><Store size={15} /></span>
                    <div>
                      <strong>{bb.branchName}</strong>
                      <small>Masuk hari ini: {displayRp(bb.todayIncome || 0, true)}</small>
                    </div>
                  </div>
                  <strong class="mr-branch-val font-mono">{displayRp(bb.totalMoney)}</strong>
                </div>
              {/each}
            </div>
          </section>
        {/if}

      <!-- SUB-TAB 2: REKONSILIASI HARIAN (Mobile Cards — Zero Table Overflow!) -->
      {:else if mobileSection === "reconcile"}
        <section class="mr-reconcile-list">
          <div class="mr-total-strip">
            <span class="mr-ts-lbl">Total Saldo Kas & Bank</span>
            <strong class="mr-ts-val font-mono">{displayRp(summaryData?.totalMoney || 0)}</strong>
          </div>

          {#if reconcile.length === 0}
            <div class="mr-empty">Belum ada data rekonsiliasi untuk cabang ini.</div>
          {:else}
            {#each reconcile as r}
              <article class="mr-rec-card">
                <div class="mr-rec-top">
                  <div class="mr-rec-title-wrap">
                    <strong>{r.account_name}</strong>
                    <span class="mr-rec-branch">
                      {#if r.branch_id === "all"}
                        Terkonsolidasi
                      {:else if r.branch_id === "cabang-1"}
                        Toko 1
                      {:else if r.branch_id === "cabang-2"}
                        Toko 2
                      {:else}
                        {r.branch_name || "Cabang"}
                      {/if}
                    </span>
                  </div>
                  {#if r.is_balanced}
                    <span class="mr-rec-badge is-ok">Rp 0 ✓</span>
                  {:else}
                    <span class="mr-rec-badge is-warn">
                      {r.audit_discrepancy >= 0 ? "+" : ""}{formatRp(r.audit_discrepancy)}
                    </span>
                  {/if}
                </div>

                <div class="mr-rec-bal-row">
                  <div>
                    <span class="mr-rec-kicker">Saldo Akhir</span>
                    <strong class="mr-rec-bal font-mono">{displayRp(r.current_balance)}</strong>
                  </div>
                  <div class="mr-rec-diff-box">
                    <span class="mr-rec-kicker">Hari Ini</span>
                    <strong class="mr-rec-diff font-mono {r.difference >= 0 ? 'text-success' : 'text-danger'}">
                      {displayRp(r.difference || 0, true)}
                    </strong>
                  </div>
                </div>

                <div class="mr-rec-3col">
                  <div class="mr-rec-stat">
                    <span>Awal</span>
                    <strong class="font-mono">{displayRp(r.begin_balance)}</strong>
                  </div>
                  <div class="mr-rec-stat">
                    <span>Masuk</span>
                    <strong class="font-mono text-success">{displayRp(r.total_in || 0, true)}</strong>
                  </div>
                  <div class="mr-rec-stat">
                    <span>Keluar</span>
                    <strong class="font-mono text-danger">-{hideBalances ? "••••" : formatRp(r.total_out || 0)}</strong>
                  </div>
                </div>
              </article>
            {/each}
          {/if}
        </section>

      <!-- SUB-TAB 3: MUTASI GENERAL LEDGER (Clean Fintech Feed!) -->
      {:else}
        <section class="mr-panel">
          <div class="mr-mut-head">
            <h2>Log mutasi ({filteredMutations.length})</h2>
            <div class="mr-mut-filters">
              <button
                type="button"
                class="mr-mf-pill"
                class:is-active={mutationFilter === "all"}
                onclick={() => {
                  mutationFilter = "all";
                  visibleMutationCount = 15;
                }}
              >
                Semua
              </button>
              <button
                type="button"
                class="mr-mf-pill"
                class:is-active={mutationFilter === "in"}
                onclick={() => {
                  mutationFilter = "in";
                  visibleMutationCount = 15;
                }}
              >
                Masuk
              </button>
              <button
                type="button"
                class="mr-mf-pill"
                class:is-active={mutationFilter === "out"}
                onclick={() => {
                  mutationFilter = "out";
                  visibleMutationCount = 15;
                }}
              >
                Keluar
              </button>
            </div>
          </div>

          {#if displayedMobileMutations.length === 0}
            <div class="mr-empty">Belum ada log mutasi pada filter ini.</div>
          {:else}
            <div class="mr-mut-list">
              {#each displayedMobileMutations as m}
                <div class="mr-mut-row">
                  <span class="mr-mut-ico {m.mutation_type === 'in' ? 'ic-in' : 'ic-out'}">
                    {#if m.mutation_type === "in"}
                      <ArrowDownLeft size={16} />
                    {:else}
                      <ArrowUpRight size={16} />
                    {/if}
                  </span>
                  <div class="mr-mut-info">
                    <div class="mr-mut-top">
                      <strong class="mr-mut-acc">{m.account?.account_name || "Rekening"}</strong>
                      {#if m.reference_type}
                        <span class="mr-mut-ref">{m.reference_type}</span>
                      {/if}
                    </div>
                    {#if m.note}
                      <span class="mr-mut-note">{m.note}</span>
                    {/if}
                    <small class="mr-mut-time">{formatCompactTime(m.created_at)}</small>
                  </div>
                  <div class="mr-mut-right">
                    <strong class="mr-mut-amt font-mono {m.mutation_type === 'in' ? 'text-success' : 'text-danger'}">
                      {m.mutation_type === "in" ? "+" : "-"}{hideBalances ? "••••" : formatRp(m.amount)}
                    </strong>
                    <small class="font-mono">Saldo {displayRp(m.balance_after)}</small>
                  </div>
                </div>
              {/each}
            </div>

            {#if filteredMutations.length > visibleMutationCount}
              <button
                type="button"
                class="mr-load-more"
                onclick={() => (visibleMutationCount += 15)}
              >
                Tampilkan lebih banyak ({filteredMutations.length - visibleMutationCount} lagi)
              </button>
            {/if}
          {/if}
        </section>
      {/if}
    </div>

    <!-- ======================================================================= -->
    <!-- DESKTOP LAPORAN & AUDIT KONSOLIDASI (> 768px — Glacier Glassmorphism)   -->
    <!-- ======================================================================= -->
    <div class="reports-page desktop-reports-page">
      <!-- Header -->
      <div class="header-bar">
        <div>
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <BarChart3 size={24} style="color: var(--primary);" />
            <h1 class="page-title">Laporan & Audit Konsolidasi</h1>
          </div>
          <p class="page-subtitle">
            Pantau rekonsiliasi kas harian, laba bersih, fee layanan keuangan, dan jejak mutasi lintas cabang secara akurat.
          </p>
        </div>

        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;">
          <div class="glacier-period-seg" role="tablist" aria-label="Periode Laporan">
            {#each periodOptions as opt}
              <button
                type="button"
                class="g-seg-btn"
                class:is-active={selectedPeriod === opt.id}
                onclick={() => (selectedPeriod = opt.id)}
              >
                {opt.label}
              </button>
            {/each}
          </div>
          <button type="button" class="btn btn-primary" onclick={() => ui.openAiDrawer()}>
            <Sparkles size={15} /> Tanya Laporan ke AI
          </button>
          <button class="btn btn-outline" onclick={loadData} disabled={isLoading}>
            <RefreshCw size={16} class={isLoading ? "spin-slow" : ""} />
            Segarkan
          </button>
        </div>
      </div>

      <!-- Anti-Selisih Integrity Audit Banner -->
      {#if auditSummary}
        <div
          class="card"
          style="padding: 0.9rem 1.15rem; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; border-color: {auditSummary.status === 'OK' ? 'rgba(52, 211, 153, 0.4)' : 'rgba(251, 191, 36, 0.45)'}; background: {auditSummary.status === 'OK' ? 'rgba(52, 211, 153, 0.08)' : 'rgba(251, 191, 36, 0.09)'};"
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
              <AlertTriangle size={22} style="color: var(--warning); flex-shrink: 0;" />
              <div>
                <strong style="color: var(--warning); font-size: 0.92rem;">Terdeteksi Selisih Historis: {formatRp(auditSummary.totalDiscrepancy)}</strong>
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
            onclick={() => handleFilterChange("all")}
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
        <div class="admin-notice">
          <Store size={16} style="color: var(--primary);" />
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
            {#if currentFilter === "all"}
              Terkonsolidasi {branch.branches.length || 2} Cabang Toko
            {:else}
              Khusus {branch.branches.find((b) => b.id === currentFilter)?.name || currentFilter}
            {/if}
          </span>
        </div>

        <!-- Laba Bersih -->
        <div class="card kpi-card profit-summary-card">
          <div class="kpi-top">
            <span class="kpi-title">LABA BERSIH ({activePeriodLabel.toUpperCase()})</span>
            <div class="kpi-icon-wrap profit-icon-wrap">
              <TrendingUp size={18} />
            </div>
          </div>
          <div class="kpi-value text-success">+{formatRp(activeNetProfit)}</div>
          <span class="kpi-sub">
            Gabungan untung penjualan POS + fee tukar saldo + untung PPOB
          </span>
          <div class="fee-month-row">
            <span>Laba Bersih Hari Ini</span>
            <strong class="font-mono">+{formatRp(summaryData?.todayProfit || 0)}</strong>
          </div>
        </div>

        <!-- Financial Service Fee Profit -->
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

        <!-- Period Income -->
        <div class="card kpi-card">
          <div class="kpi-top">
            <span class="kpi-title">PEMASUKAN ({activePeriodLabel.toUpperCase()})</span>
            <div class="kpi-icon-wrap" style="color: var(--success); background: rgba(52, 211, 153, 0.14);">
              <ArrowUpRight size={18} />
            </div>
          </div>
          <div class="kpi-value text-success">+{formatRp(summaryData?.inflow || 0)}</div>
          <span class="kpi-sub">Hari ini: +{formatRp(summaryData?.todayIncome || 0)}</span>
        </div>

        <!-- Period Expense -->
        <div class="card kpi-card">
          <div class="kpi-top">
            <span class="kpi-title">PENGELUARAN ({activePeriodLabel.toUpperCase()})</span>
            <div class="kpi-icon-wrap" style="color: var(--danger); background: rgba(251, 113, 133, 0.14);">
              <ArrowDownRight size={18} />
            </div>
          </div>
          <div class="kpi-value text-danger">-{formatRp(summaryData?.outflow || 0)}</div>
          <span class="kpi-sub">Hari ini: -{formatRp(summaryData?.todayExpense || 0)}</span>
        </div>

        <!-- Branch Comparison if Owner & All -->
        {#if auth.isOwner && currentFilter === "all" && summaryData?.branchBreakdown}
          <div class="card kpi-card breakdown-card">
            <span class="kpi-title">KOMPARASI CABANG</span>
            <div class="breakdown-list">
              {#each summaryData.branchBreakdown as bb}
                <div class="breakdown-row">
                  <span class="bb-name" style="display: flex; align-items: center; gap: 0.35rem;">
                    <Store size={14} style="color: var(--primary);" />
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
                      {#if r.branch_id === "all"}
                        <span class="badge badge-all" style="display: inline-flex; align-items: center; gap: 0.3rem;">
                          <Globe size={12} />
                          <span>Terkonsolidasi</span>
                        </span>
                      {:else if r.branch_id === "cabang-1"}
                        <span class="badge badge-c1" style="display: inline-flex; align-items: center; gap: 0.3rem;">
                          <Building2 size={12} />
                          <span>Toko 1 (Pusat)</span>
                        </span>
                      {:else if r.branch_id === "cabang-2"}
                        <span class="badge badge-c2" style="display: inline-flex; align-items: center; gap: 0.3rem;">
                          <Store size={12} />
                          <span>Toko 2 (Cabang)</span>
                        </span>
                      {:else}
                        <span class="badge">{r.branch_name || "-"}</span>
                      {/if}
                    </td>
                    <td class="text-right font-mono">{formatRp(r.begin_balance)}</td>
                    <td class="text-right font-mono text-success font-semibold">+{formatRp(r.total_in || 0)}</td>
                    <td class="text-right font-mono text-danger font-semibold">-{formatRp(r.total_out || 0)}</td>
                    <td class="text-right font-mono font-bold">{formatRp(r.current_balance)}</td>
                    <td class="text-right font-mono {r.difference >= 0 ? 'text-success' : 'text-danger'}">
                      {r.difference >= 0 ? "+" : ""}{formatRp(r.difference)}
                    </td>
                    <td class="text-right font-mono">
                      {#if r.is_balanced}
                        <span class="badge badge-success">✓ Selisih Rp 0</span>
                      {:else}
                        <span class="badge badge-danger" title="Saldo Buku Mutasi: {formatRp(r.ledger_balance)}">
                          ⚠ {r.audit_discrepancy >= 0 ? "+" : ""}{formatRp(r.audit_discrepancy)}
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
            <h3 class="card-title">Log Audit Mutasi General Ledger (60 Terakhir)</h3>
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
                      {new Date(m.created_at).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td>
                      {#if m.branch_id === "cabang-1"}
                        <span class="badge badge-c1-sm">Toko 1</span>
                      {:else if m.branch_id === "cabang-2"}
                        <span class="badge badge-c2-sm">Toko 2</span>
                      {:else}
                        <span class="badge badge-all-sm">Bersama</span>
                      {/if}
                    </td>
                    <td>
                      <strong>{m.account?.account_name || "Rekening"}</strong>
                    </td>
                    <td>
                      <span class="badge {m.mutation_type === 'in' ? 'badge-success' : 'badge-danger'}">
                        {m.mutation_type === "in" ? "Masuk" : "Keluar"}
                      </span>
                    </td>
                    <td class="text-right font-mono {m.mutation_type === 'in' ? 'text-success' : 'text-danger'} font-bold">
                      {m.mutation_type === "in" ? "+" : "-"}{formatRp(m.amount)}
                    </td>
                    <td class="text-right font-mono text-muted">{formatRp(m.balance_after)}</td>
                    <td><span class="badge badge-primary">{m.reference_type || "-"}</span></td>
                    <td class="text-xs text-muted">{m.note || "-"}</td>
                  </tr>
                {/each}
              {/if}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .reports-root {
    width: 100%;
  }

  /* Visibility Split: Mobile Wondr Fintech vs Desktop Audit */
  .mobile-rekap-page {
    display: none;
  }

  .desktop-reports-page {
    display: flex;
  }

  @media (max-width: 768px) {
    .mobile-rekap-page {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
      padding: 0.2rem 0.2rem 1.25rem 0.2rem;
      width: 100%;
      max-width: 100%;
    }

    .desktop-reports-page {
      display: none !important;
    }
  }

  :global(.spin-slow) {
    animation: rekap-spin 0.9s linear infinite;
  }

  @keyframes rekap-spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* ========================================================================= */
  /* MOBILE REKAP & AUDIT STYLES (Wondr x Bank Jago in Glacier Theme)          */
  /* ========================================================================= */
  .mr-banner {
    border-radius: 22px;
    padding: 1.05rem 1.05rem 2.65rem 1.05rem;
    background: linear-gradient(135deg, #0d9488 0%, #0284c7 65%, #38bdf8 100%);
    color: #ffffff;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    box-shadow: 0 12px 26px -10px rgba(2, 132, 199, 0.35);
  }

  .mr-banner-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .mr-title {
    font-size: 1.15rem;
    font-weight: 800;
    color: #ffffff;
    line-height: 1.2;
    letter-spacing: -0.015em;
  }

  .mr-subtitle {
    font-size: 0.72rem;
    color: rgba(255, 255, 255, 0.84);
    font-weight: 500;
  }

  .mr-banner-actions {
    display: flex;
    align-items: center;
    gap: 0.38rem;
    flex-shrink: 0;
  }

  .mr-icon-btn {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.24);
    background: rgba(255, 255, 255, 0.16);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform 0.15s ease, background 0.15s ease;
  }

  .mr-icon-btn:active {
    transform: scale(0.92);
  }

  .mr-period-row {
    display: flex;
    justify-content: center;
    gap: 0.38rem;
  }

  .mr-period-pill {
    border: 1px solid rgba(255, 255, 255, 0.32);
    background: rgba(255, 255, 255, 0.14);
    color: rgba(255, 255, 255, 0.94);
    font-family: var(--font-sans);
    font-size: 0.74rem;
    font-weight: 700;
    padding: 0.34rem 0.85rem;
    border-radius: 999px;
    cursor: pointer;
    transition: all 0.16s ease;
  }

  .mr-period-pill.is-active {
    background: #ffffff;
    color: #0f172a;
    border-color: #ffffff;
    box-shadow: 0 3px 10px rgba(15, 23, 42, 0.14);
  }

  .mr-scope-bar {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.62rem 0.85rem;
    border-radius: 13px;
    background: rgba(255, 255, 255, 0.95);
    color: #0f172a;
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.08);
  }

  :global(.mr-scope-icon) {
    color: #0284c7;
    flex-shrink: 0;
  }

  .mr-scope-select {
    flex: 1;
    min-width: 0;
    appearance: none;
    -webkit-appearance: none;
    border: none;
    background: transparent;
    color: #0f172a;
    font-family: var(--font-sans);
    font-size: 0.8rem;
    font-weight: 700;
    outline: none;
    padding-right: 0.4rem;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
  }

  .mr-scope-text {
    flex: 1;
    min-width: 0;
    font-size: 0.8rem;
    font-weight: 700;
    color: #0f172a;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :global(.mr-scope-chev) {
    color: #475569;
    flex-shrink: 0;
    pointer-events: none;
  }

  /* Solid-surface Floating Summary Card (Zero background color bleed!) */
  .mr-float-card {
    margin: -2.4rem 0.4rem 0 0.4rem;
    padding: 1rem 0.95rem;
    border-radius: 18px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    box-shadow: 0 10px 26px -8px rgba(15, 23, 42, 0.14);
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    position: relative;
    z-index: 2;
  }

  .mr-flow-grid {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .mr-flow-col {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 0.22rem;
  }

  .mr-flow-lbl {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .mr-dot {
    width: 8px;
    height: 8px;
    border-radius: 3px;
    flex-shrink: 0;
  }

  .dot-in {
    background: var(--success);
  }

  .dot-out {
    background: var(--danger);
  }

  .mr-flow-val {
    font-size: clamp(0.82rem, 3.8vw, 0.98rem);
    font-weight: 800;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .mr-flow-div {
    width: 1px;
    height: 36px;
    background: var(--border-subtle);
    flex-shrink: 0;
  }

  .mr-surplus-box {
    border-top: 1px solid var(--border-subtle);
    padding-top: 0.72rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.14rem;
  }

  .mr-surplus-lbl {
    font-size: 0.73rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .mr-surplus-val {
    font-size: clamp(1.05rem, 4.6vw, 1.24rem);
    font-weight: 800;
    letter-spacing: -0.015em;
  }

  /* 2-Column Compact Profit Highlight Grid */
  .mr-profit-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
  }

  .mr-mini-card {
    padding: 0.82rem 0.85rem;
    border-radius: 16px;
    background: var(--bg-card);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .mr-mini-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
    font-size: 0.71rem;
    font-weight: 700;
    color: var(--text-muted);
  }

  .mr-mini-icon {
    width: 24px;
    height: 24px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .ic-mint {
    background: rgba(52, 211, 153, 0.16);
    color: var(--success);
  }

  .ic-sky {
    background: rgba(56, 189, 248, 0.16);
    color: var(--primary);
  }

  .mr-mini-val {
    font-size: clamp(0.86rem, 3.9vw, 1.02rem);
    font-weight: 800;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mr-mini-card small {
    font-size: 0.66rem;
    color: var(--text-subtle);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Compact 1-Line Audit Chip */
  .mr-audit-chip {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.58rem 0.82rem;
    border-radius: 12px;
    background: rgba(52, 211, 153, 0.1);
    border: 1px solid rgba(52, 211, 153, 0.28);
    color: var(--success);
    font-size: 0.74rem;
    line-height: 1.3;
  }

  .mr-audit-chip.is-warn {
    background: rgba(251, 191, 36, 0.12);
    border-color: rgba(251, 191, 36, 0.35);
    color: var(--warning);
  }

  :global(.mr-audit-ico) {
    flex-shrink: 0;
  }

  /* 3-Segment Section Switcher */
  .mr-sec-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    padding: 0.24rem;
    border-radius: 999px;
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
  }

  .mr-sec-tab {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-sans);
    font-size: 0.79rem;
    font-weight: 700;
    padding: 0.54rem 0.4rem;
    border-radius: 999px;
    cursor: pointer;
    transition: all 0.18s ease;
    white-space: nowrap;
  }

  .mr-sec-tab.is-active {
    background: var(--primary-gradient);
    color: #ffffff;
    box-shadow: 0 3px 10px rgba(14, 165, 233, 0.26);
  }

  /* Pemasukan / Pengeluaran Pill Toggle */
  .mr-io-toggle {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: 0.24rem;
    border-radius: 999px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
  }

  .mr-io-btn {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-sans);
    font-size: 0.82rem;
    font-weight: 700;
    padding: 0.54rem;
    border-radius: 999px;
    cursor: pointer;
    transition: all 0.18s ease;
  }

  .mr-io-btn.is-active {
    background: var(--bg-surface);
    color: var(--primary);
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.1);
  }

  /* Main Mobile Panel */
  .mr-panel {
    padding: 1rem;
    border-radius: 20px;
    background: var(--bg-card);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
  }

  .mr-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .mr-panel-head h2,
  .mr-mut-head h2 {
    font-size: 0.96rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .mr-panel-badge {
    font-size: 0.7rem;
    font-weight: 700;
    padding: 0.22rem 0.6rem;
    border-radius: 999px;
    background: rgba(56, 189, 248, 0.12);
    color: var(--primary);
  }

  /* Bold Clean Wondr Donut */
  .mr-donut-wrap {
    position: relative;
    width: 184px;
    height: 184px;
    margin: 0.15rem auto;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .mr-donut-svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .mr-donut-arc {
    transition: stroke-width 0.18s ease;
  }

  .mr-donut-center {
    position: absolute;
    inset: 34px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    pointer-events: none;
    padding: 0 0.2rem;
  }

  .mr-dc-lbl {
    font-size: 0.66rem;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .mr-dc-val {
    font-size: 0.82rem;
    font-weight: 800;
    color: var(--text-main);
    margin-top: 0.12rem;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Category List */
  .mr-cat-list {
    display: flex;
    flex-direction: column;
  }

  .mr-cat-row {
    width: 100%;
    border: none;
    background: transparent;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.78rem 0.35rem;
    border-bottom: 1px solid var(--border-subtle);
    border-radius: 12px;
    cursor: pointer;
    text-align: left;
    font-family: var(--font-sans);
    transition: background-color 0.15s ease;
  }

  .mr-cat-row:last-child {
    border-bottom: none;
  }

  .mr-cat-row.is-selected {
    background: rgba(56, 189, 248, 0.1);
  }

  .mr-cat-icon {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .mr-cat-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .mr-cat-name {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mr-cat-amt {
    font-size: 0.92rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .mr-cat-pct {
    font-size: 0.84rem;
    font-weight: 800;
    color: var(--primary);
    flex-shrink: 0;
  }

  /* Branch Comparison Mobile List */
  .mr-branch-list {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .mr-branch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0.65rem 0.75rem;
    border-radius: 14px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
  }

  .mr-branch-left {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .mr-branch-ico {
    width: 32px;
    height: 32px;
    border-radius: 10px;
    background: rgba(56, 189, 248, 0.14);
    color: var(--primary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .mr-branch-left strong {
    display: block;
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-main);
  }

  .mr-branch-left small {
    display: block;
    font-size: 0.68rem;
    color: var(--text-muted);
  }

  .mr-branch-val {
    font-size: 0.86rem;
    font-weight: 800;
    color: var(--text-main);
    white-space: nowrap;
  }

  /* Mobile Reconcile Cards */
  .mr-reconcile-list {
    display: flex;
    flex-direction: column;
    gap: 0.68rem;
  }

  .mr-total-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.78rem 0.95rem;
    border-radius: 15px;
    background: rgba(56, 189, 248, 0.11);
    border: 1px solid rgba(56, 189, 248, 0.26);
  }

  .mr-ts-lbl {
    font-size: 0.76rem;
    font-weight: 700;
    color: var(--text-muted);
  }

  .mr-ts-val {
    font-size: 0.96rem;
    font-weight: 800;
    color: var(--primary);
  }

  .mr-rec-card {
    padding: 0.88rem 0.92rem;
    border-radius: 17px;
    background: var(--bg-card);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    display: flex;
    flex-direction: column;
    gap: 0.68rem;
  }

  .mr-rec-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .mr-rec-title-wrap {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .mr-rec-title-wrap strong {
    font-size: 0.88rem;
    font-weight: 800;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mr-rec-branch {
    font-size: 0.64rem;
    font-weight: 700;
    padding: 0.15rem 0.48rem;
    border-radius: 999px;
    background: var(--bg-input);
    color: var(--text-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .mr-rec-badge {
    font-size: 0.68rem;
    font-weight: 800;
    padding: 0.18rem 0.55rem;
    border-radius: 999px;
    white-space: nowrap;
    flex-shrink: 0;
    font-family: var(--font-mono);
  }

  .mr-rec-badge.is-ok {
    background: rgba(52, 211, 153, 0.15);
    color: var(--success);
  }

  .mr-rec-badge.is-warn {
    background: rgba(251, 113, 133, 0.15);
    color: var(--danger);
  }

  .mr-rec-bal-row {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .mr-rec-kicker {
    display: block;
    font-size: 0.65rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .mr-rec-bal {
    font-size: 1rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .mr-rec-diff-box {
    text-align: right;
  }

  .mr-rec-diff {
    font-size: 0.84rem;
    font-weight: 800;
  }

  .mr-rec-3col {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.4rem;
    padding: 0.58rem 0.65rem;
    border-radius: 12px;
    background: var(--bg-input);
  }

  .mr-rec-stat {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.12rem;
  }

  .mr-rec-stat span {
    font-size: 0.64rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .mr-rec-stat strong {
    font-size: 0.72rem;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Mobile Mutations Feed */
  .mr-mut-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .mr-mut-filters {
    display: inline-flex;
    gap: 0.28rem;
  }

  .mr-mf-pill {
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    font-family: var(--font-sans);
    font-size: 0.7rem;
    font-weight: 700;
    padding: 0.28rem 0.62rem;
    border-radius: 999px;
    cursor: pointer;
  }

  .mr-mf-pill.is-active {
    background: var(--primary);
    border-color: var(--primary);
    color: #ffffff;
  }

  .mr-mut-list {
    display: flex;
    flex-direction: column;
  }

  .mr-mut-row {
    display: flex;
    align-items: center;
    gap: 0.68rem;
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--border-subtle);
  }

  .mr-mut-row:last-child {
    border-bottom: none;
    padding-bottom: 0.15rem;
  }

  .mr-mut-ico {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .ic-in {
    background: rgba(52, 211, 153, 0.15);
    color: var(--success);
  }

  .ic-out {
    background: rgba(251, 113, 133, 0.15);
    color: var(--danger);
  }

  .mr-mut-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .mr-mut-top {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .mr-mut-acc {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mr-mut-ref {
    font-size: 0.6rem;
    font-weight: 700;
    text-transform: uppercase;
    padding: 0.1rem 0.38rem;
    border-radius: 5px;
    background: rgba(56, 189, 248, 0.13);
    color: var(--primary);
    flex-shrink: 0;
  }

  .mr-mut-note {
    font-size: 0.71rem;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mr-mut-time {
    font-size: 0.65rem;
    color: var(--text-subtle);
  }

  .mr-mut-right {
    text-align: right;
    display: flex;
    flex-direction: column;
    gap: 0.12rem;
    flex-shrink: 0;
  }

  .mr-mut-amt {
    font-size: 0.84rem;
    font-weight: 800;
    white-space: nowrap;
  }

  .mr-mut-right small {
    font-size: 0.64rem;
    color: var(--text-subtle);
    white-space: nowrap;
  }

  .mr-load-more {
    width: 100%;
    padding: 0.65rem;
    border-radius: 12px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--primary);
    font-family: var(--font-sans);
    font-size: 0.78rem;
    font-weight: 700;
    cursor: pointer;
  }

  .mr-empty {
    padding: 1.4rem 1rem;
    text-align: center;
    border-radius: 14px;
    background: var(--bg-input);
    border: 1px dashed var(--border-subtle);
    color: var(--text-muted);
    font-size: 0.8rem;
  }

  /* ========================================================================= */
  /* DESKTOP REPORTS STYLES (> 768px — Glacier Glassmorphism)                  */
  /* ========================================================================= */
  .reports-page {
    flex-direction: column;
    gap: 1.4rem;
    max-width: 1240px;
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
    font-size: 1.58rem;
    font-weight: 800;
    color: var(--text-main);
    letter-spacing: -0.02em;
  }

  .page-subtitle {
    font-size: 0.85rem;
    color: var(--text-muted);
    margin-top: 0.25rem;
  }

  .glacier-period-seg {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    padding: 0.2rem;
    border-radius: 10px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
  }

  .g-seg-btn {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-sans);
    font-size: 0.76rem;
    font-weight: 600;
    padding: 0.38rem 0.72rem;
    border-radius: 7px;
    cursor: pointer;
    transition: all 0.15s ease;
    white-space: nowrap;
  }

  .g-seg-btn.is-active {
    background: var(--bg-surface);
    color: var(--primary);
    font-weight: 700;
    box-shadow: 0 1px 4px rgba(15, 23, 42, 0.1);
  }

  .branch-filter-tabs {
    display: flex;
    gap: 0.55rem;
    background: var(--bg-card);
    backdrop-filter: var(--glass-blur);
    padding: 0.42rem;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    overflow-x: auto;
  }

  .tab-btn {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.52rem 1rem;
    border-radius: var(--radius-md);
    background: transparent;
    border: 1px solid transparent;
    font-size: 0.84rem;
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
    background: rgba(56, 189, 248, 0.14) !important;
    color: var(--primary) !important;
    border-color: rgba(56, 189, 248, 0.32);
  }

  .admin-notice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: var(--bg-card);
    padding: 0.6rem 1rem;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
    font-size: 0.85rem;
    color: var(--text-main);
  }

  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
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
    margin-bottom: 0.72rem;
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
    border-radius: 9px;
    background: rgba(56, 189, 248, 0.14);
    color: var(--primary);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .kpi-value {
    font-size: 1.45rem;
    font-weight: 800;
    font-family: var(--font-mono);
    color: var(--text-main);
    line-height: 1.15;
  }

  .kpi-sub {
    font-size: 0.72rem;
    color: var(--text-muted);
    margin-top: 0.4rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .profit-summary-card {
    background: linear-gradient(135deg, rgba(52, 211, 153, 0.09), rgba(45, 212, 191, 0.04));
    border-color: rgba(52, 211, 153, 0.3);
  }

  .profit-icon-wrap {
    color: var(--success);
    background: rgba(52, 211, 153, 0.15);
  }

  .fee-summary-card {
    background: linear-gradient(135deg, rgba(56, 189, 248, 0.09), rgba(129, 140, 248, 0.05));
    border-color: rgba(56, 189, 248, 0.3);
  }

  .fee-icon-wrap {
    color: var(--primary);
    background: rgba(56, 189, 248, 0.16);
  }

  .fee-value {
    color: var(--primary);
  }

  .fee-month-row {
    margin-top: 0.65rem;
    padding-top: 0.5rem;
    border-top: 1px dashed var(--border-subtle);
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
    background: linear-gradient(135deg, rgba(56, 189, 248, 0.07), rgba(45, 212, 191, 0.04));
    border: 1px solid rgba(56, 189, 248, 0.24);
  }

  .breakdown-list {
    display: flex;
    flex-direction: column;
    gap: 0.42rem;
    margin-top: 0.55rem;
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
    color: var(--primary);
    font-weight: 700;
  }

  .card-header-flex {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 1.15rem;
  }

  .card-title {
    font-size: 1.12rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .card-subtitle {
    font-size: 0.8rem;
    color: var(--text-muted);
    margin-top: 0.2rem;
  }

  .badge-all {
    background: rgba(56, 189, 248, 0.14);
    color: var(--primary);
    border: 1px solid rgba(56, 189, 248, 0.3);
    font-weight: 700;
  }

  .badge-c1 {
    background: rgba(52, 211, 153, 0.14);
    color: var(--success);
    border: 1px solid rgba(52, 211, 153, 0.3);
    font-weight: 700;
  }

  .badge-c2 {
    background: rgba(129, 140, 248, 0.14);
    color: var(--accent);
    border: 1px solid rgba(129, 140, 248, 0.3);
    font-weight: 700;
  }

  .badge-c1-sm {
    background: rgba(52, 211, 153, 0.14);
    color: var(--success);
    font-size: 0.65rem;
    padding: 0.1rem 0.35rem;
  }

  .badge-c2-sm {
    background: rgba(129, 140, 248, 0.14);
    color: var(--accent);
    font-size: 0.65rem;
    padding: 0.1rem 0.35rem;
  }

  .badge-all-sm {
    background: rgba(56, 189, 248, 0.14);
    color: var(--primary);
    font-size: 0.65rem;
    padding: 0.1rem 0.35rem;
  }

  .access-card {
    text-align: center;
    padding: 3rem 1.5rem;
    margin-top: 1.5rem;
  }

  .icon-wrap-warning {
    margin-bottom: 0.9rem;
  }
</style>
