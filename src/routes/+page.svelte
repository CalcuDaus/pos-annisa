<script lang="ts">
  import { onMount } from "svelte";
  import {
    Wallet,
    PiggyBank,
    TrendingUp,
    ArrowUpRight,
    ArrowDownRight,
    RefreshCw,
    ShoppingCart,
    ArrowLeftRight,
    Coins,
    Receipt,
    ChevronRight,
    ChevronLeft,
    Coffee,
    ShoppingBag,
    CreditCard,
    Building2,
    Send,
    X,
    Landmark,
    Store,
    Globe,
    BarChart3,
    Sparkles
  } from "lucide-svelte";
  import { api } from "$lib/api";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  // State Management
  let loading = $state(true);
  let activeTab = $state<"income" | "outcome">("income");
  let selectedPeriod = $state<"today" | "7d" | "30d">("30d");
  let selectedCategoryIndex = $state(0);

  // Accounts state (2 cols x 6 rows = 12 per page for clean scanning)
  let accounts = $state<any[]>([]);
  let accountPage = $state(1);
  const accountsPerPage = 12;
  let accountFilter = $state<"all" | "active">("active");

  // Mutations modal state
  let selectedAccount = $state<any>(null);
  let accountMutations = $state<any[]>([]);
  let loadingMutations = $state(false);
  let showMutationsModal = $state(false);

  const periodOptions: Array<{ id: "today" | "7d" | "30d"; label: string }> = [
    { id: "today", label: "Hari Ini" },
    { id: "7d", label: "7 Hari" },
    { id: "30d", label: "30 Hari" },
  ];

  // Glacier cool chart palette (fallback if API returns legacy colors)
  const glacierIncomePalette = ["#38bdf8", "#2dd4bf", "#818cf8", "#64748b"];
  const glacierOutcomePalette = ["#fb7185", "#38bdf8", "#818cf8", "#64748b"];

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val || 0);
  }

  function getAccountType(name: string): { label: string; color: string; icon: any } {
    const lower = (name || "").toLowerCase();
    if (lower.includes("kas") || lower.includes("tunai") || lower.includes("laci")) {
      return { label: "Kas Tunai", color: "var(--success)", icon: Coins };
    }
    if (lower.includes("dana") || lower.includes("gopay") || lower.includes("ovo") || lower.includes("shopeepay")) {
      return { label: "E-Wallet", color: "var(--primary)", icon: Wallet };
    }
    if (lower.includes("seabank") || lower.includes("superbank") || lower.includes("jago") || lower.includes("neo") || lower.includes("blu")) {
      return { label: "Bank Digital", color: "var(--secondary)", icon: CreditCard };
    }
    return { label: "Bank", color: "var(--accent)", icon: Building2 };
  }

  let filteredAccounts = $derived(
    accounts.filter((a) => (accountFilter === "all" ? true : a.is_active))
  );
  let totalAccountPages = $derived(Math.max(1, Math.ceil(filteredAccounts.length / accountsPerPage)));
  let safeAccountPage = $derived(Math.min(accountPage, totalAccountPages));
  let paginatedAccounts = $derived(
    filteredAccounts.slice((safeAccountPage - 1) * accountsPerPage, safeAccountPage * accountsPerPage)
  );
  let totalBalance = $derived(
    accounts.filter((a) => a.is_active).reduce((sum, a) => sum + Number(a.balance || 0), 0)
  );
  let activeAccountsCount = $derived(accounts.filter((a) => a.is_active).length);

  let dashboardSummary = $state<{
    totalMoney: number;
    totalDeposits: number;
    inflow: number;
    outflow: number;
    surplus: number;
    todayIncome: number;
    todayExpense: number;
    todayProfit: number;
    totalProfit: number;
    financialServiceFee?: {
      todayFee: number;
      todayCount: number;
      todayPpobFee?: number;
      monthFee: number;
    };
    dailyAverage: number;
    breakdown: {
      income: any[];
      outcome: any[];
    };
    branchBreakdown: any[];
  }>({
    totalMoney: 0,
    totalDeposits: 0,
    inflow: 0,
    outflow: 0,
    surplus: 0,
    todayIncome: 0,
    todayExpense: 0,
    todayProfit: 0,
    totalProfit: 0,
    dailyAverage: 0,
    breakdown: {
      income: [
        { id: "inc-1", name: "Penjualan Toko (Ritel)", pct: 0, amount: 0, color: "#38bdf8" },
        { id: "inc-2", name: "Volume Tukar Saldo", pct: 0, amount: 0, color: "#2dd4bf" },
        { id: "inc-3", name: "Laba Fee Jasa & PPOB", pct: 0, amount: 0, color: "#818cf8" },
        { id: "inc-4", name: "Pemasukan Lainnya", pct: 0, amount: 0, color: "#64748b" },
      ],
      outcome: [
        { id: "out-1", name: "Belanja Stok Produk", pct: 0, amount: 0, color: "#fb7185" },
        { id: "out-2", name: "Operasional & Utilitas", pct: 0, amount: 0, color: "#38bdf8" },
        { id: "out-3", name: "Biaya Transfer & Admin", pct: 0, amount: 0, color: "#818cf8" },
        { id: "out-4", name: "Pengeluaran Kasir Lainnya", pct: 0, amount: 0, color: "#64748b" },
      ],
    },
    branchBreakdown: [],
  });

  function getCategoryIcon(name: string) {
    const lower = (name || "").toLowerCase();
    if (lower.includes("ritel") || lower.includes("produk") || lower.includes("belanja") || lower.includes("stok")) return ShoppingBag;
    if (lower.includes("tarik") || lower.includes("setor") || lower.includes("tunai") || lower.includes("volume")) return Coins;
    if (lower.includes("fee") || lower.includes("transfer") || lower.includes("saldo") || lower.includes("ppob")) return ArrowLeftRight;
    if (lower.includes("operasional") || lower.includes("utilitas")) return Receipt;
    if (lower.includes("titipan") || lower.includes("kasir")) return PiggyBank;
    return Coffee;
  }

  let currentBreakdown = $derived(
    (dashboardSummary.breakdown?.[activeTab] || []).map((item, idx) => {
      const palette = activeTab === "income" ? glacierIncomePalette : glacierOutcomePalette;
      return {
        ...item,
        color: palette[idx % palette.length],
        icon: getCategoryIcon(item.name),
      };
    })
  );

  let selectedCategory = $derived(
    currentBreakdown[selectedCategoryIndex] || currentBreakdown[0] || { name: "", pct: 0, amount: 0 }
  );
  let totalBreakdownAmount = $derived(
    currentBreakdown.reduce((s, i) => s + Number(i.amount || 0), 0)
  );

  // Minimalist thin-ring SVG Donut geometry
  const DONUT_RADIUS = 72;
  const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;
  const DONUT_GAP = 4;

  let donutSlices = $derived.by(() => {
    if (totalBreakdownAmount === 0) return [];
    let currentOffset = 0;
    return currentBreakdown
      .filter((item) => item.pct > 0)
      .map((item) => {
        const sliceLength = (item.pct / 100) * DONUT_CIRCUMFERENCE;
        const activeLength = Math.max(0, sliceLength - DONUT_GAP);
        const dashArray = `${activeLength} ${DONUT_CIRCUMFERENCE - activeLength}`;
        const dashOffset = -currentOffset;
        currentOffset += sliceLength;
        return {
          ...item,
          dashArray,
          dashOffset,
        };
      });
  });

  let activePeriodLabel = $derived(
    periodOptions.find((p) => p.id === selectedPeriod)?.label || "30 Hari"
  );

  async function loadData() {
    loading = true;
    try {
      const queryParam: any = { all: "true" };
      if (branch.activeBranchId && branch.activeBranchId !== "all") {
        queryParam.branchId = branch.activeBranchId;
      }

      const sumParam: any = { period: selectedPeriod };
      if (branch.activeBranchId && branch.activeBranchId !== "all") {
        sumParam.branchId = branch.activeBranchId;
      }

      const [accRes, sumRes] = await Promise.all([
        (api.api.v1.accounts as any).get({ query: queryParam }),
        (api.api.v1.dashboard.summary as any).get({ query: sumParam }),
      ]);

      if (accRes.data?.success && Array.isArray(accRes.data.data)) {
        accounts = accRes.data.data;
      } else {
        accounts = [];
      }

      if (sumRes.data?.success && sumRes.data.data) {
        dashboardSummary = {
          ...dashboardSummary,
          ...sumRes.data.data,
        };
      }
    } catch (e) {
      console.error("Gagal mengambil data dashboard:", e);
      accounts = [];
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    const _b = branch.activeBranchId;
    const _p = selectedPeriod;
    const _v = ui.dataVersion;
    loadData();
  });

  async function openMutations(acc: any) {
    selectedAccount = acc;
    loadingMutations = true;
    showMutationsModal = true;
    try {
      const res = await api.api.v1.accounts({ id: acc.id }).get();
      if (res.data?.success && res.data.data) {
        accountMutations = res.data.data.recent_mutations || [];
      } else {
        accountMutations = [];
      }
    } catch {
      accountMutations = [];
    } finally {
      loadingMutations = false;
    }
  }

  onMount(() => {
    loadData();
  });
</script>

<div class="glacier-dashboard">
  <!-- TOP HEADER: CLEAN, CALM & UNCLUTTERED -->
  <header class="dash-header">
    <div class="dash-title-group">
      <div class="dash-title-row">
        <h1 class="dash-title">Dashboard</h1>
        <span class="glacier-branch-pill">
          {#if branch.activeBranchId === "all"}
            <Globe size={13} />
            <span>Semua Cabang</span>
          {:else}
            <Store size={13} />
            <span>{branch.activeBranchName}</span>
          {/if}
        </span>
      </div>
      <p class="dash-subtitle">Ringkasan saldo kas, laba bersih, dan arus transaksi secara real-time.</p>
    </div>

    <div class="dash-controls">
      <!-- Period Segmented Control -->
      <div class="glacier-segmented" role="tablist" aria-label="Periode Statistik">
        {#each periodOptions as opt}
          <button
            type="button"
            class="seg-btn"
            class:is-active={selectedPeriod === opt.id}
            onclick={() => (selectedPeriod = opt.id)}
          >
            {opt.label}
          </button>
        {/each}
      </div>

      <button type="button" class="btn btn-outline btn-sm glacier-icon-btn" onclick={loadData} title="Segarkan Data">
        <RefreshCw size={15} class={loading ? "spin-slow" : ""} />
      </button>

      <a href="/pos" class="btn btn-primary btn-sm">
        <ShoppingCart size={15} />
        <span>Kasir POS</span>
      </a>
    </div>
  </header>

  <!-- ROW 1: 4 CLEAN GLASS KPI CARDS -->
  <section class="kpi-strip">
    <!-- 1. Total Saldo Aktif -->
    <div class="glass-panel kpi-tile">
      <div class="kpi-head">
        <span class="kpi-label">Total Likuiditas</span>
        <span class="kpi-dot-icon icon-sky">
          <Wallet size={15} />
        </span>
      </div>
      <div class="kpi-number font-mono">{formatRp(totalBalance)}</div>
      <div class="kpi-foot">{activeAccountsCount} rekening aktif siap transaksi</div>
    </div>

    <!-- 2. Laba Bersih Hari Ini -->
    <div class="glass-panel kpi-tile">
      <div class="kpi-head">
        <span class="kpi-label">Laba Hari Ini</span>
        <span class="kpi-dot-icon icon-mint">
          <TrendingUp size={15} />
        </span>
      </div>
      <div class="kpi-number font-mono text-success">+{formatRp(dashboardSummary.todayProfit || 0)}</div>
      <div class="kpi-foot">
        Fee Agen & PPOB {formatRp(dashboardSummary.financialServiceFee?.todayFee || 0)}
      </div>
    </div>

    <!-- 3. Arus Masuk -->
    <div class="glass-panel kpi-tile">
      <div class="kpi-head">
        <span class="kpi-label">Arus Masuk ({activePeriodLabel})</span>
        <span class="kpi-dot-icon icon-teal">
          <ArrowUpRight size={15} />
        </span>
      </div>
      <div class="kpi-number font-mono">+{formatRp(dashboardSummary.inflow)}</div>
      <div class="kpi-foot">Penjualan ritel, jasa agen & PPOB</div>
    </div>

    <!-- 4. Arus Keluar & Surplus -->
    <div class="glass-panel kpi-tile">
      <div class="kpi-head">
        <span class="kpi-label">Arus Keluar ({activePeriodLabel})</span>
        <span class="kpi-dot-icon icon-rose">
          <ArrowDownRight size={15} />
        </span>
      </div>
      <div class="kpi-number font-mono {dashboardSummary.outflow > 0 ? 'text-danger' : ''}">
        {dashboardSummary.outflow > 0 ? "-" : ""}{formatRp(dashboardSummary.outflow)}
      </div>
      <div class="kpi-foot">
        Surplus:
        <span class="font-mono {dashboardSummary.surplus >= 0 ? 'text-success' : 'text-danger'}">
          {dashboardSummary.surplus >= 0 ? "+" : ""}{formatRp(dashboardSummary.surplus)}
        </span>
      </div>
    </div>
  </section>

  <!-- ROW 2: MAIN 2-COLUMN FROSTED GLASS WORKSPACE -->
  <section class="dash-main-grid">
    <!-- LEFT: REKENING & LIKUIDITAS -->
    <div class="glass-panel main-card">
      <div class="panel-top">
        <div>
          <h2 class="panel-title">Rekening & Saldo</h2>
          <p class="panel-desc">Klik rekening untuk melihat riwayat mutasi terakhir</p>
        </div>

        <div class="panel-actions">
          <div class="glacier-segmented compact">
            <button
              type="button"
              class="seg-btn"
              class:is-active={accountFilter === "active"}
              onclick={() => {
                accountFilter = "active";
                accountPage = 1;
              }}
            >
              Aktif ({activeAccountsCount})
            </button>
            <button
              type="button"
              class="seg-btn"
              class:is-active={accountFilter === "all"}
              onclick={() => {
                accountFilter = "all";
                accountPage = 1;
              }}
            >
              Semua
            </button>
          </div>

          {#if totalAccountPages > 1}
            <div class="pager-pill">
              <button
                type="button"
                class="pager-btn"
                onclick={() => (accountPage = Math.max(1, safeAccountPage - 1))}
                disabled={safeAccountPage <= 1}
                aria-label="Halaman sebelumnya"
              >
                <ChevronLeft size={14} />
              </button>
              <span class="pager-text font-mono">{safeAccountPage}/{totalAccountPages}</span>
              <button
                type="button"
                class="pager-btn"
                onclick={() => (accountPage = Math.min(totalAccountPages, safeAccountPage + 1))}
                disabled={safeAccountPage >= totalAccountPages}
                aria-label="Halaman berikutnya"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          {/if}
        </div>
      </div>

      {#if loading && accounts.length === 0}
        <div class="empty-glass-state">Memuat daftar rekening...</div>
      {:else if filteredAccounts.length === 0}
        <div class="empty-glass-state">Belum ada rekening terdaftar.</div>
      {:else}
        <div class="accounts-glass-grid">
          {#each paginatedAccounts as acc (acc.id)}
            {@const typeInfo = getAccountType(acc.account_name)}
            <button
              type="button"
              class="account-glass-card"
              onclick={() => openMutations(acc)}
              title="Lihat mutasi {acc.account_name}"
            >
              <div class="acc-logo-box">
                {#if acc.image_url}
                  <img
                    src={acc.image_url}
                    alt={acc.account_name}
                    class="acc-logo-img"
                    onerror={(e) => {
                      const img = e.currentTarget as HTMLImageElement;
                      img.style.display = "none";
                    }}
                  />
                {:else}
                  <typeInfo.icon size={17} style="color: {typeInfo.color};" />
                {/if}
              </div>

              <div class="acc-meta">
                <span class="acc-name" title={acc.account_name}>{acc.account_name}</span>
                <span class="acc-balance font-mono">{formatRp(acc.balance)}</span>
              </div>

              <ChevronRight size={14} class="acc-arrow" />
            </button>
          {/each}
        </div>
      {/if}

      <div class="panel-footer-bar">
        {#if totalAccountPages > 1}
          <div class="dot-indicators">
            {#each Array(totalAccountPages) as _, idx}
              <button
                type="button"
                class="dot-btn"
                class:is-active={safeAccountPage === idx + 1}
                onclick={() => (accountPage = idx + 1)}
                aria-label="Halaman {idx + 1}"
              ></button>
            {/each}
          </div>
        {:else}
          <span class="text-xs text-muted">{filteredAccounts.length} rekening ditampilkan</span>
        {/if}

        <a href="/accounts" class="subtle-link">
          Kelola Rekening <ChevronRight size={13} />
        </a>
      </div>
    </div>

    <!-- RIGHT: PROPORSI ARUS KAS (MINIMALIST GLACIER DONUT) -->
    <div class="glass-panel main-card">
      <div class="panel-top">
        <div>
          <h2 class="panel-title">Proporsi Arus Kas</h2>
          <p class="panel-desc">Distribusi periode {activePeriodLabel.toLowerCase()}</p>
        </div>

        <div class="glacier-segmented compact">
          <button
            type="button"
            class="seg-btn"
            class:is-active={activeTab === "income"}
            onclick={() => {
              activeTab = "income";
              selectedCategoryIndex = 0;
            }}
          >
            Masuk
          </button>
          <button
            type="button"
            class="seg-btn"
            class:is-active={activeTab === "outcome"}
            onclick={() => {
              activeTab = "outcome";
              selectedCategoryIndex = 0;
            }}
          >
            Keluar
          </button>
        </div>
      </div>

      <!-- Minimalist Thin-Ring Donut -->
      <div class="donut-layout">
        <div class="donut-ring-box">
          <svg class="donut-svg" viewBox="0 0 180 180" aria-label="Diagram proporsi arus kas">
            <circle
              cx="90"
              cy="90"
              r={DONUT_RADIUS}
              fill="none"
              stroke="var(--border-subtle)"
              stroke-width="12"
            />
            <g transform="rotate(-90 90 90)">
              {#each donutSlices as slice, idx}
                <circle
                  cx="90"
                  cy="90"
                  r={DONUT_RADIUS}
                  fill="none"
                  stroke={slice.color}
                  stroke-width={selectedCategoryIndex === idx ? "15" : "12"}
                  stroke-dasharray={slice.dashArray}
                  stroke-dashoffset={slice.dashOffset}
                  stroke-linecap="round"
                  class="donut-arc"
                />
              {/each}
            </g>
          </svg>

          <div class="donut-center">
            <span class="donut-center-kicker">
              {activeTab === "income" ? "Total Masuk" : "Total Keluar"}
            </span>
            <strong class="donut-center-val font-mono">
              {formatRp(totalBreakdownAmount)}
            </strong>
            {#if totalBreakdownAmount > 0 && selectedCategory?.name}
              <span class="donut-center-sub">{selectedCategory.pct}% terpilih</span>
            {/if}
          </div>
        </div>

        <!-- Clean Proportional List -->
        <div class="prop-list">
          {#if totalBreakdownAmount === 0}
            <div class="empty-prop-note">
              Belum ada mutasi {activeTab === "income" ? "masuk" : "keluar"} pada periode ini.
            </div>
          {/if}

          {#each currentBreakdown as item, idx}
            <button
              type="button"
              class="prop-row"
              class:is-selected={selectedCategoryIndex === idx}
              onclick={() => (selectedCategoryIndex = idx)}
            >
              <div class="prop-row-head">
                <div class="prop-name-wrap">
                  <span class="prop-color-dot" style="background: {item.color};"></span>
                  <span class="prop-name">{item.name}</span>
                </div>
                <div class="prop-nums font-mono">
                  <span class="prop-pct">{item.pct}%</span>
                  <strong class="prop-amt">{formatRp(item.amount)}</strong>
                </div>
              </div>
              <div class="prop-bar-track">
                <div
                  class="prop-bar-fill"
                  style="width: {Math.max(item.pct, item.amount > 0 ? 4 : 0)}%; background: {item.color};"
                ></div>
              </div>
            </button>
          {/each}
        </div>
      </div>
    </div>
  </section>

  <!-- ROW 3: CLEAN QUICK ACCESS STRIP (NO VISUAL CLUTTER) -->
  <section class="quick-strip">
    <a href="/pos" class="glass-panel quick-tile">
      <span class="quick-icon icon-sky"><ShoppingCart size={18} /></span>
      <div>
        <strong>Kasir POS</strong>
        <span>Penjualan barang & produk digital</span>
      </div>
    </a>

    <a href="/exchanges" class="glass-panel quick-tile">
      <span class="quick-icon icon-teal"><ArrowLeftRight size={18} /></span>
      <div>
        <strong>Tukar Saldo & PPOB</strong>
        <span>Top-up, tarik tunai & untung tagihan</span>
      </div>
    </a>

    <a href="/transfers" class="glass-panel quick-tile">
      <span class="quick-icon icon-indigo"><Send size={18} /></span>
      <div>
        <strong>Transfer Kas</strong>
        <span>Pindah saldo antar bank & laci</span>
      </div>
    </a>

    <a href="/reports" class="glass-panel quick-tile">
      <span class="quick-icon icon-mint"><BarChart3 size={18} /></span>
      <div>
        <strong>Laporan & Audit</strong>
        <span>Rekonsiliasi harian & fee layanan</span>
      </div>
    </a>

    <button type="button" class="glass-panel quick-tile" onclick={() => ui.openAiDrawer()}>
      <span class="quick-icon icon-sky"><Sparkles size={18} /></span>
      <div>
        <strong>Asisten AI Kasir</strong>
        <span>Catat transaksi cepat via chat</span>
      </div>
    </button>
  </section>

  <!-- MODAL: MUTASI REKENING CEPAT -->
  {#if showMutationsModal && selectedAccount}
    <div
      class="modal-backdrop"
      role="presentation"
      onclick={() => (showMutationsModal = false)}
    >
      <div
        class="modal-dialog"
        style="max-width: 650px;"
        role="dialog"
        aria-modal="true"
        aria-label="Mutasi Rekening"
        tabindex="-1"
        onclick={(e) => e.stopPropagation()}
        onkeydown={(e) => e.key === "Escape" && (showMutationsModal = false)}
      >
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.65rem;">
            <div class="modal-logo-frame">
              {#if selectedAccount.image_url}
                <img src={selectedAccount.image_url} alt="" style="width: 100%; height: 100%; object-fit: contain;" />
              {:else}
                <Landmark size={18} style="color: var(--primary);" />
              {/if}
            </div>
            <div>
              <h3 style="font-size: 1.05rem; font-weight: 700;">Mutasi: {selectedAccount.account_name}</h3>
              <p class="text-xs text-muted">
                Saldo Saat Ini: <strong class="font-mono text-primary">{formatRp(selectedAccount.balance)}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            onclick={() => (showMutationsModal = false)}
            style="padding: 0.3rem 0.5rem;"
            aria-label="Tutup"
          >
            <X size={15} />
          </button>
        </div>

        <div class="modal-body" style="padding: 1rem;">
          {#if loadingMutations}
            <p class="text-center text-muted" style="padding: 2.5rem;">Memuat daftar mutasi...</p>
          {:else if accountMutations.length === 0}
            <div style="text-align: center; padding: 2.5rem; color: var(--text-muted);">
              <p>Belum ada riwayat mutasi untuk rekening ini.</p>
            </div>
          {:else}
            <div class="table-container">
              <table class="table">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Tipe</th>
                    <th class="text-right">Nominal</th>
                    <th class="text-right">Saldo Akhir</th>
                    <th>Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {#each accountMutations as mut}
                    <tr>
                      <td class="font-mono text-xs text-muted">
                        {new Date(mut.created_at).toLocaleDateString("id-ID", { hour: "2-digit", minute: "2-digit" })}
                      </td>
                      <td>
                        <span class="badge {mut.mutation_type === 'in' ? 'badge-success' : 'badge-danger'}">
                          {mut.mutation_type === "in" ? "+ Masuk" : "- Keluar"}
                        </span>
                      </td>
                      <td class="text-right font-mono font-bold {mut.mutation_type === 'in' ? 'text-success' : 'text-danger'}">
                        {mut.mutation_type === "in" ? "+" : "-"}{formatRp(mut.amount)}
                      </td>
                      <td class="text-right font-mono text-muted text-xs">
                        {formatRp(mut.balance_after)}
                      </td>
                      <td class="text-xs" style="max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                        {mut.note || "-"}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>

        <div class="modal-footer" style="display: flex; justify-content: space-between;">
          <a href="/transfers" class="btn btn-primary btn-sm">
            <Send size={14} /> Transfer Dari Akun Ini
          </a>
          <button type="button" class="btn btn-outline btn-sm" onclick={() => (showMutationsModal = false)}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .glacier-dashboard {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    padding-bottom: 2.25rem;
    max-width: 1440px;
    margin: 0 auto;
    width: 100%;
  }

  /* Reusable Frosted Glacier Glass Surface */
  .glass-panel {
    background: var(--bg-card);
    backdrop-filter: var(--glass-blur);
    -webkit-backdrop-filter: var(--glass-blur);
    border: 1px solid var(--border-subtle);
    border-radius: 18px;
    box-shadow: var(--shadow-raised);
    transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
    min-width: 0;
  }

  /* HEADER */
  .dash-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .dash-title-group {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .dash-title-row {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    flex-wrap: wrap;
  }

  .dash-title {
    font-size: 1.55rem;
    font-weight: 800;
    letter-spacing: -0.025em;
    color: var(--text-main);
  }

  .dash-subtitle {
    font-size: 0.84rem;
    color: var(--text-muted);
  }

  .glacier-branch-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.22rem 0.65rem;
    border-radius: 999px;
    background: rgba(56, 189, 248, 0.12);
    border: 1px solid rgba(56, 189, 248, 0.24);
    color: var(--primary);
    font-size: 0.72rem;
    font-weight: 700;
  }

  .dash-controls {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    flex-wrap: wrap;
  }

  /* Clean Segmented Control */
  .glacier-segmented {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    padding: 0.2rem;
    border-radius: 10px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
  }

  .glacier-segmented.compact {
    border-radius: 9px;
    padding: 0.18rem;
  }

  .seg-btn {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-sans);
    font-size: 0.74rem;
    font-weight: 600;
    padding: 0.34rem 0.68rem;
    border-radius: 7px;
    cursor: pointer;
    transition: all 0.15s ease;
    white-space: nowrap;
  }

  .glacier-segmented.compact .seg-btn {
    padding: 0.26rem 0.58rem;
    font-size: 0.72rem;
  }

  .seg-btn:hover {
    color: var(--text-main);
  }

  .seg-btn.is-active {
    background: var(--bg-card-hover);
    color: var(--primary);
    font-weight: 700;
    box-shadow: 0 1px 4px rgba(2, 6, 23, 0.14);
  }

  .glacier-icon-btn {
    padding: 0.46rem 0.58rem;
  }

  :global(.spin-slow) {
    animation: glacier-spin 0.9s linear infinite;
  }

  @keyframes glacier-spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* ROW 1: 4 CLEAN KPI CARDS */
  .kpi-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.9rem;
  }

  .kpi-tile {
    padding: 1.05rem 1.15rem;
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .kpi-tile:hover {
    border-color: rgba(56, 189, 248, 0.28);
  }

  .kpi-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .kpi-label {
    font-size: 0.74rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .kpi-dot-icon {
    width: 30px;
    height: 30px;
    border-radius: 9px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .icon-sky {
    background: rgba(56, 189, 248, 0.13);
    color: var(--primary);
  }

  .icon-mint {
    background: rgba(52, 211, 153, 0.13);
    color: var(--success);
  }

  .icon-teal {
    background: rgba(45, 212, 191, 0.13);
    color: var(--secondary);
  }

  .icon-indigo {
    background: rgba(129, 140, 248, 0.13);
    color: var(--accent);
  }

  .icon-rose {
    background: rgba(251, 113, 133, 0.13);
    color: var(--danger);
  }

  .kpi-number {
    font-size: 1.3rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-main);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .kpi-foot {
    font-size: 0.72rem;
    color: var(--text-subtle);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* ROW 2: 2-COLUMN WORKSPACE */
  .dash-main-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    gap: 1rem;
    align-items: stretch;
  }

  .main-card {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 1rem;
  }

  .panel-top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .panel-title {
    font-size: 1.02rem;
    font-weight: 700;
    color: var(--text-main);
    line-height: 1.25;
  }

  .panel-desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin-top: 0.15rem;
  }

  .panel-actions {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  .pager-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.18rem 0.35rem;
    border-radius: 9px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
  }

  .pager-btn {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .pager-btn:hover:not(:disabled) {
    background: var(--bg-card-hover);
    color: var(--primary);
  }

  .pager-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .pager-text {
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--text-muted);
    padding: 0 0.2rem;
  }

  /* ACCOUNTS GRID */
  .accounts-glass-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
    flex: 1;
    align-content: start;
  }

  .account-glass-card {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: 0.72rem 0.85rem;
    border-radius: 13px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    cursor: pointer;
    text-align: left;
    min-width: 0;
    width: 100%;
    transition: all 0.18s ease;
  }

  .account-glass-card:hover {
    background: var(--bg-card-hover);
    border-color: rgba(56, 189, 248, 0.32);
    transform: translateY(-1px);
  }

  .acc-logo-box {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    padding: 4px;
    flex-shrink: 0;
  }

  .acc-logo-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: 4px;
  }

  .acc-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.12rem;
  }

  .acc-name {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .acc-balance {
    font-size: 0.9rem;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :global(.acc-arrow) {
    color: var(--text-subtle);
    flex-shrink: 0;
    opacity: 0.6;
    transition: transform 0.15s ease, color 0.15s ease;
  }

  .account-glass-card:hover :global(.acc-arrow) {
    color: var(--primary);
    transform: translateX(2px);
    opacity: 1;
  }

  .empty-glass-state {
    padding: 2.5rem 1rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.82rem;
  }

  .panel-footer-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-top: 0.75rem;
    border-top: 1px solid var(--border-subtle);
  }

  .dot-indicators {
    display: flex;
    gap: 0.3rem;
  }

  .dot-btn {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    border: none;
    background: var(--border-subtle);
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .dot-btn.is-active {
    width: 20px;
    background: var(--primary);
  }

  .subtle-link {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    font-size: 0.76rem;
    font-weight: 600;
    color: var(--primary);
    text-decoration: none;
    transition: opacity 0.15s ease;
  }

  .subtle-link:hover {
    opacity: 0.8;
  }

  /* MINIMALIST DONUT & PROPORTION LIST */
  .donut-layout {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    flex: 1;
  }

  .donut-ring-box {
    position: relative;
    width: 174px;
    height: 174px;
    margin: 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .donut-svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .donut-arc {
    transition: stroke-width 0.2s ease, opacity 0.2s ease;
  }

  .donut-center {
    position: absolute;
    inset: 22px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    pointer-events: none;
  }

  .donut-center-kicker {
    font-size: 0.64rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .donut-center-val {
    font-size: 0.92rem;
    font-weight: 800;
    color: var(--text-main);
    margin-top: 0.15rem;
    max-width: 118px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .donut-center-sub {
    font-size: 0.65rem;
    color: var(--primary);
    font-weight: 600;
    margin-top: 0.1rem;
  }

  .prop-list {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .empty-prop-note {
    text-align: center;
    padding: 0.65rem;
    border-radius: 10px;
    background: var(--bg-input);
    border: 1px dashed var(--border-subtle);
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .prop-row {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.55rem 0.7rem;
    border-radius: 11px;
    border: 1px solid transparent;
    background: var(--bg-input);
    cursor: pointer;
    text-align: left;
    transition: all 0.15s ease;
  }

  .prop-row:hover {
    background: var(--bg-card-hover);
  }

  .prop-row.is-selected {
    border-color: rgba(56, 189, 248, 0.3);
    background: var(--bg-card-hover);
  }

  .prop-row-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }

  .prop-name-wrap {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .prop-color-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .prop-name {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .prop-nums {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-shrink: 0;
  }

  .prop-pct {
    font-size: 0.7rem;
    color: var(--text-muted);
  }

  .prop-amt {
    font-size: 0.78rem;
    font-weight: 700;
    color: var(--text-main);
  }

  .prop-bar-track {
    width: 100%;
    height: 4px;
    border-radius: 999px;
    background: var(--border-subtle);
    overflow: hidden;
  }

  .prop-bar-fill {
    height: 100%;
    border-radius: 999px;
    transition: width 0.35s ease;
  }

  /* ROW 3: QUICK ACCESS STRIP */
  .quick-strip {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .quick-tile {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: 0.85rem 0.95rem;
    text-decoration: none;
    text-align: left;
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .quick-tile:hover {
    border-color: rgba(56, 189, 248, 0.32);
    transform: translateY(-2px);
    background: var(--bg-card-hover);
  }

  .quick-tile strong {
    display: block;
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-main);
    line-height: 1.25;
  }

  .quick-tile > div {
    min-width: 0;
    flex: 1;
  }

  .quick-tile > div > span {
    display: block;
    font-size: 0.7rem;
    color: var(--text-muted);
    margin-top: 0.1rem;
    line-height: 1.25;
  }

  .quick-icon {
    width: 38px;
    height: 38px;
    border-radius: 11px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .quick-icon :global(svg) {
    display: block;
    flex-shrink: 0;
  }

  .modal-logo-frame {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    padding: 4px;
  }

  /* RESPONSIVE BREAKPOINTS */
  @media (max-width: 1180px) {
    .kpi-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .quick-strip {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 960px) {
    .dash-main-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 640px) {
    .glacier-dashboard {
      padding-bottom: 4.75rem;
    }
    .dash-header {
      flex-direction: column;
      align-items: stretch;
    }
    .dash-controls {
      justify-content: space-between;
    }
    .kpi-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.65rem;
    }
    .kpi-tile {
      padding: 0.85rem;
    }
    .kpi-number {
      font-size: 1.05rem;
    }
    .accounts-glass-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.5rem;
    }
    .account-glass-card {
      padding: 0.58rem 0.6rem;
      gap: 0.48rem;
      border-radius: 12px;
    }
    .acc-logo-box {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      padding: 3px;
    }
    .acc-name {
      font-size: 0.72rem;
    }
    .acc-balance {
      font-size: 0.78rem;
    }
    .account-glass-card :global(.acc-arrow) {
      display: none;
    }
    .quick-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.6rem;
    }
    .quick-tile {
      padding: 0.72rem 0.75rem;
      gap: 0.6rem;
    }
    .quick-tile:last-child:nth-child(odd) {
      grid-column: 1 / -1;
    }
    .quick-icon {
      width: 34px;
      height: 34px;
      border-radius: 10px;
    }
    .quick-tile strong {
      font-size: 0.78rem;
    }
    .quick-tile > div > span {
      font-size: 0.66rem;
    }
    .main-card {
      padding: 0.95rem;
    }
  }
</style>
