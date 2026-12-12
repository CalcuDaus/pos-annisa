<script lang="ts">
  import { onMount } from "svelte";
  import { 
    Wallet, 
    PiggyBank, 
    TrendingUp, 
    TrendingDown, 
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
    Layers,
    Home,
    Plus,
    Settings,
    CreditCard,
    Building2,
    CheckCircle2,
    History,
    Send,
    X,
    Filter,
    ExternalLink,
    Landmark,
    Store,
    Globe
  } from "lucide-svelte";
  import { api } from "$lib/api";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";

  // State Management
  let loading = $state(true);
  let activeTab = $state<"income" | "outcome">("income");
  let selectedPeriod = $state<"today" | "7d" | "30d">("30d");
  let selectedCategoryIndex = $state(0);

  // Accounts state from Database (2 columns x 2 rows = 4 per page)
  let accounts = $state<any[]>([]);
  let accountPage = $state(1);
  const accountsPerPage = 4; // 2x2 grid
  let accountFilter = $state<"all" | "active">("all");

  // Mutations modal state for quick inspection
  let selectedAccount = $state<any>(null);
  let accountMutations = $state<any[]>([]);
  let loadingMutations = $state(false);
  let showMutationsModal = $state(false);

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  function getAccountType(name: string): { label: string; color: string; icon: any } {
    const lower = (name || "").toLowerCase();
    if (lower.includes("kas") || lower.includes("tunai") || lower.includes("laci")) {
      return { label: "Kas Tunai", color: "var(--palette-coral)", icon: Coins };
    }
    if (lower.includes("dana") || lower.includes("gopay") || lower.includes("ovo") || lower.includes("shopeepay")) {
      return { label: "E-Wallet", color: "var(--palette-peach)", icon: Wallet };
    }
    if (lower.includes("seabank") || lower.includes("jago") || lower.includes("neo") || lower.includes("blu")) {
      return { label: "Bank Digital", color: "var(--palette-apricot)", icon: CreditCard };
    }
    return { label: "Bank Konvensional", color: "var(--palette-rust)", icon: Building2 };
  }

  // Filtered & Paginated Accounts (2x2 = 4 per page)
  let filteredAccounts = $derived(
    accounts.filter((a) => accountFilter === "all" ? true : a.is_active)
  );
  let totalAccountPages = $derived(Math.max(1, Math.ceil(filteredAccounts.length / accountsPerPage)));
  let paginatedAccounts = $derived(
    filteredAccounts.slice((accountPage - 1) * accountsPerPage, accountPage * accountsPerPage)
  );
  let totalBalance = $derived(
    accounts.filter((a) => a.is_active).reduce((sum, a) => sum + Number(a.balance || 0), 0)
  );
  let activeAccountsCount = $derived(accounts.filter((a) => a.is_active).length);

  // Dynamic Summary & Statistics State from API
  let dashboardSummary = $state<{
    totalMoney: number;
    totalDeposits: number;
    inflow: number;
    outflow: number;
    surplus: number;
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
    dailyAverage: 0,
    breakdown: {
      income: [
        { id: "inc-1", name: "Penjualan Toko (Ritel)", pct: 0, amount: 0, color: "#da6556" },
        { id: "inc-2", name: "Jasa Tarik & Setor Tunai", pct: 0, amount: 0, color: "#eb895b" },
        { id: "inc-3", name: "Fee Pertukaran Saldo", pct: 0, amount: 0, color: "#fdb773" },
        { id: "inc-4", name: "Pemasukan Lainnya", pct: 0, amount: 0, color: "#a14646" }
      ],
      outcome: [
        { id: "out-1", name: "Belanja Stok Produk", pct: 0, amount: 0, color: "#a14646" },
        { id: "out-2", name: "Operasional & Utilitas", pct: 0, amount: 0, color: "#eb895b" },
        { id: "out-3", name: "Biaya Transfer & Admin", pct: 0, amount: 0, color: "#da6556" },
        { id: "out-4", name: "Pengeluaran Kasir Lainnya", pct: 0, amount: 0, color: "#fdb773" }
      ]
    },
    branchBreakdown: []
  });

  function getCategoryIcon(name: string) {
    const lower = (name || "").toLowerCase();
    if (lower.includes("ritel") || lower.includes("produk") || lower.includes("belanja") || lower.includes("stok")) return ShoppingBag;
    if (lower.includes("tarik") || lower.includes("setor") || lower.includes("tunai")) return Coins;
    if (lower.includes("fee") || lower.includes("transfer") || lower.includes("saldo")) return ArrowLeftRight;
    if (lower.includes("operasional") || lower.includes("utilitas")) return Receipt;
    if (lower.includes("titipan") || lower.includes("kasir")) return PiggyBank;
    return Coffee;
  }

  let currentBreakdown = $derived(
    (dashboardSummary.breakdown?.[activeTab] || []).map((item) => ({
      ...item,
      icon: getCategoryIcon(item.name)
    }))
  );
  let selectedCategory = $derived(currentBreakdown[selectedCategoryIndex] || currentBreakdown[0] || { name: "", pct: 0, amount: 0 });
  let totalBreakdownAmount = $derived(currentBreakdown.reduce((s, i) => s + Number(i.amount || 0), 0));

  // Donut geometry constants:
  const DONUT_RADIUS = 88;
  const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;
  const DONUT_GAP = 5;

  let donutSlices = $derived.by(() => {
    if (totalBreakdownAmount === 0) return [];
    let currentOffset = 0;
    return currentBreakdown.filter(item => item.pct > 0).map((item, idx) => {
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

  // Weekly Cash Flow Bar Chart Data (Sen - Min)
  const defaultDays = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
  let weeklyData = $derived.by(() => {
    return defaultDays.map((day) => ({
      day,
      in: 0,
      out: 0,
      heightIn: 0,
      heightOut: 0
    }));
  });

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
        (api.api.v1.dashboard.summary as any).get({ query: sumParam })
      ]);

      if (accRes.data?.success && Array.isArray(accRes.data.data)) {
        accounts = accRes.data.data;
      } else {
        accounts = [];
      }

      if (sumRes.data?.success && sumRes.data.data) {
        dashboardSummary = sumRes.data.data;
      }
    } catch (e) {
      console.error("Gagal mengambil data dashboard:", e);
      accounts = [];
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    // Automatically re-fetch accounts and dashboard statistics when branch or period changes
    const _b = branch.activeBranchId;
    const _p = selectedPeriod;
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
    } catch (e) {
      accountMutations = [];
    } finally {
      loadingMutations = false;
    }
  }

  function toggleIncomeOutcome() {
    activeTab = activeTab === "income" ? "outcome" : "income";
    selectedCategoryIndex = 0;
  }

  function nextPage() {
    if (accountPage < totalAccountPages) {
      accountPage++;
    }
  }

  function prevPage() {
    if (accountPage > 1) {
      accountPage--;
    }
  }

  onMount(() => {
    loadData();
  });
</script>

<div class="dashboard-wrapper">
  <!-- TOP HEADER & CONTROLS -->
  <div class="header-bar">
    <div>
      <div style="display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap;">
        <h1 class="page-title">Dashboard & Statistik Finansial</h1>
        {#if branch.activeBranchId === 'all'}
          <span class="badge" style="background: rgba(235, 137, 91, 0.2); color: #d97706; font-size: 0.72rem; font-weight: 800; border: 1px solid rgba(235, 137, 91, 0.4); padding: 0.2rem 0.6rem; display: inline-flex; align-items: center; gap: 0.35rem;">
            <Globe size={13} />
            <span>Semua Cabang (Konsolidasi)</span>
          </span>
        {:else}
          <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #059669; font-size: 0.72rem; font-weight: 800; border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.2rem 0.6rem; display: inline-flex; align-items: center; gap: 0.35rem;">
            <Store size={13} />
            <span>{branch.activeBranchName}</span>
          </span>
        {/if}
      </div>
      <p class="page-subtitle">Pantauan likuiditas kas, analisis arus kas interaktif, dan mutasi akun.</p>
    </div>
    
    <div style="display: flex; gap: 0.85rem; align-items: center;">
      <button class="btn btn-outline" onclick={loadData} title="Muat ulang data terbaru">
        <RefreshCw size={15} /> Refresh
      </button>
      <a href="/pos" class="btn btn-primary">
        <ShoppingCart size={17} /> Buka Kasir POS
      </a>
    </div>
  </div>

  <!-- ============================================== -->
  <!-- MAIN 2-COLUMN GRID (KIRI: REKENING, KANAN: STATISTIK) -->
  <!-- ============================================== -->
  <div class="neo-main-grid">
    <!-- ============================================== -->
    <!-- LEFT PANEL: REKENING & KAS (2x2 GRID COMPACT)   -->
    <!-- ============================================== -->
    <div class="card neo-card-panel">
      <!-- Panel Header -->
      <div class="panel-header">
        <div>
          <div style="display: flex; align-items: center; gap: 0.45rem; margin-bottom: 0.2rem;">
            <span class="panel-eyebrow">AKUN & LIKUIDITAS</span>
          </div>
          <p class="text-xs text-muted">
            Total Kas: <strong class="font-mono text-primary">{formatRp(totalBalance)}</strong>
          </p>
        </div>

        <!-- Controls: Filter & Pagination -->
        <div style="display: flex; align-items: center; gap: 0.5rem;">
          <!-- Filter All / Active -->
          <div class="compact-filter-group">
            <button 
              type="button" 
              class="compact-filter-btn" 
              class:active={accountFilter === 'all'}
              onclick={() => { accountFilter = 'all'; accountPage = 1; }}
            >
              Semua
            </button>
            <button 
              type="button" 
              class="compact-filter-btn" 
              class:active={accountFilter === 'active'}
              onclick={() => { accountFilter = 'active'; accountPage = 1; }}
            >
              Aktif ({activeAccountsCount})
            </button>
          </div>

          <!-- Pagination Arrows -->
          {#if totalAccountPages > 1}
            <div class="compact-pagination-box">
              <button 
                type="button" 
                class="compact-arrow-btn" 
                onclick={prevPage} 
                disabled={accountPage === 1}
                aria-label="Sebelumnya"
              >
                <ChevronLeft size={14} />
              </button>
              <span class="compact-page-text font-mono">
                {accountPage}/{totalAccountPages}
              </span>
              <button 
                type="button" 
                class="compact-arrow-btn" 
                onclick={nextPage} 
                disabled={accountPage === totalAccountPages}
                aria-label="Berikutnya"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          {/if}
        </div>
      </div>

      <!-- 2 KOLOM x 2 BARIS COMPACT CARDS: HANYA LOGO, NAMA REKENING & SALDO -->
      {#if loading}
        <div class="loading-state-box">
          <p class="text-muted text-xs">Memuat data rekening...</p>
        </div>
      {:else if filteredAccounts.length === 0}
        <div class="loading-state-box">
          <p class="text-muted text-xs">Tidak ada rekening yang sesuai.</p>
        </div>
      {:else}
        <div class="accounts-2x2-grid">
          {#each paginatedAccounts as acc (acc.id)}
            {@const typeInfo = getAccountType(acc.account_name)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div 
              class="compact-acc-card" 
              onclick={() => openMutations(acc)}
              title="Klik untuk mutasi {acc.account_name}"
            >
              <!-- Logo Rekening -->
              <div class="compact-acc-logo">
                {#if acc.image_url}
                  <img 
                    src={acc.image_url} 
                    alt={acc.account_name} 
                    class="compact-acc-img"
                    onerror={(e) => {
                      const img = e.currentTarget as HTMLImageElement;
                      img.style.display = 'none';
                      img.parentElement?.classList.add('fallback-frame');
                    }}
                  />
                {:else}
                  <typeInfo.icon size={18} style="color: {typeInfo.color};" />
                {/if}
              </div>

              <!-- Nama Rekening & Saldo -->
              <div class="compact-acc-details">
                <h4 class="compact-acc-name" title={acc.account_name}>{acc.account_name}</h4>
                <div class="compact-acc-balance font-mono">
                  {formatRp(acc.balance)}
                </div>
              </div>
            </div>
          {/each}
        </div>
      {/if}

      <!-- Slider Dots & Link to Accounts Master -->
      <div class="accounts-slider-bar">
        {#if totalAccountPages > 1}
          <div class="slider-dots-row">
            {#each Array(totalAccountPages) as _, idx}
              <button 
                type="button" 
                class="slider-dot-btn" 
                class:active={accountPage === idx + 1}
                onclick={() => accountPage = idx + 1}
                aria-label="Pindah halaman {idx + 1}"
              ></button>
            {/each}
          </div>
        {:else}
          <span class="text-xs text-muted font-mono">{filteredAccounts.length} Rekening Terdaftar</span>
        {/if}

        <a href="/accounts" class="btn btn-outline btn-sm" style="font-size: 0.72rem; padding: 0.2rem 0.55rem;">
          Master Rekening &rarr;
        </a>
      </div>

      <!-- SISA AREA: CARD STATISTIK RINGKASAN LIKUIDITAS -->
      <div class="left-panel-stat-section">
        <div class="stat-section-header">
          <span class="panel-eyebrow">STATISTIK KAS & LIKUIDITAS</span>
          <span class="text-xs text-muted font-mono">Bulan Berjalan</span>
        </div>

        <div class="stat-metric-grid">
          <!-- Metric 1: Total Likuiditas Aktif -->
          <div class="stat-metric-card">
            <div class="stat-metric-top">
              <span class="stat-metric-label">Total Likuiditas</span>
              <div class="stat-metric-icon" style="color: var(--palette-coral); background: rgba(218, 101, 86, 0.12);">
                <Wallet size={14} />
              </div>
            </div>
            <div class="stat-metric-val font-mono">{formatRp(totalBalance)}</div>
            <div class="stat-metric-sub text-success">
              <CheckCircle2 size={11} /> {activeAccountsCount} Akun Siap Pakai
            </div>
          </div>

          <!-- Metric 2: Estimasi Pemasukan -->
          <div class="stat-metric-card">
            <div class="stat-metric-top">
              <span class="stat-metric-label">Arus Masuk</span>
              <div class="stat-metric-icon text-success" style="background: rgba(34, 197, 94, 0.12);">
                <ArrowUpRight size={14} />
              </div>
            </div>
            <div class="stat-metric-val font-mono text-success">
              +{formatRp(dashboardSummary.inflow)}
            </div>
            <div class="stat-metric-sub text-muted">
              {dashboardSummary.inflow > 0 ? 'Penjualan & fee kasir' : '0 transaksi masuk'}
            </div>
          </div>

          <!-- Metric 3: Estimasi Pengeluaran -->
          <div class="stat-metric-card">
            <div class="stat-metric-top">
              <span class="stat-metric-label">Arus Keluar</span>
              <div class="stat-metric-icon text-danger" style="background: rgba(239, 68, 68, 0.12);">
                <ArrowDownRight size={14} />
              </div>
            </div>
            <div class="stat-metric-val font-mono text-danger">
              -{formatRp(dashboardSummary.outflow)}
            </div>
            <div class="stat-metric-sub text-muted">
              {dashboardSummary.outflow > 0 ? 'Stok & operasional' : '0 pengeluaran toko'}
            </div>
          </div>

          <!-- Metric 4: Net Surplus / Cashflow -->
          <div class="stat-metric-card">
            <div class="stat-metric-top">
              <span class="stat-metric-label">Surplus Kas</span>
              <div class="stat-metric-icon" style="color: var(--palette-peach); background: rgba(235, 137, 91, 0.12);">
                <TrendingUp size={14} />
              </div>
            </div>
            <div class="stat-metric-val font-mono" style="color: var(--palette-coral);">
              {dashboardSummary.surplus >= 0 ? '+' : ''}{formatRp(dashboardSummary.surplus)}
            </div>
            <div class="stat-metric-sub {dashboardSummary.surplus >= 0 ? 'text-success' : 'text-danger'}">
              {dashboardSummary.surplus === 0 ? 'Arus kas seimbang' : (dashboardSummary.surplus > 0 ? 'Margin likuiditas positif' : 'Defisit operasional')}
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ============================================== -->
    <!-- RIGHT PANEL: STATISTIK & DONUT CHART           -->
    <!-- ============================================== -->
    <div class="card neo-card-panel" style="justify-content: space-between;">
      <div>
        <!-- Header bar with "Statistic" & Period pill -->
        <div class="stat-header">
          <div class="title-with-pill">
            <button class="icon-toggle-pill" aria-label="Toggle Navigation">
              <span class="pill-dot"></span>
              <Layers size={15} />
            </button>
            <div>
              <h2 class="stat-title">Statistic</h2>
              <span class="text-xs text-muted">Diagram proporsi keuangan toko</span>
            </div>
          </div>

          <!-- Period Pill Filter -->
          <div class="period-pill">
            <span class="period-label">Period:</span>
            <select bind:value={selectedPeriod} class="period-select">
              <option value="today">Today (Hari Ini)</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>
            <ChevronRight size={14} class="period-chevron" />
          </div>
        </div>

        <!-- MATHEMATICALLY ACCURATE SVG DONUT CHART -->
        <div class="wheel-chart-wrapper">
          <div class="wheel-container">
            <svg class="wheel-svg" viewBox="0 0 280 280">
              <defs>
                <filter id="donutShadow" x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="rgba(0, 0, 0, 0.35)" />
                </filter>
              </defs>

              <!-- Background Track Groove -->
              <circle 
                cx="140" 
                cy="140" 
                r={DONUT_RADIUS} 
                fill="none" 
                stroke="var(--bg-input)" 
                stroke-width="22" 
                opacity="0.8"
              />

              <!-- Synchronized Slices -->
              <g transform="rotate(-90 140 140)" filter="url(#donutShadow)">
                {#each donutSlices as slice, idx}
                  <circle 
                    cx="140" 
                    cy="140" 
                    r={DONUT_RADIUS} 
                    fill="none" 
                    stroke={slice.color} 
                    stroke-width={selectedCategoryIndex === idx ? "28" : "20"} 
                    stroke-dasharray={slice.dashArray} 
                    stroke-dashoffset={slice.dashOffset} 
                    stroke-linecap="round"
                    class="donut-segment" 
                    class:is-active={selectedCategoryIndex === idx}
                    onclick={() => selectedCategoryIndex = idx}
                  />
                {/each}
              </g>

              <!-- Center Recessed Well -->
              <circle cx="140" cy="140" r="60" class="center-well" />
            </svg>

            <!-- INTERACTIVE 3D CENTER KNOB BUTTON -->
            <button 
              type="button" 
              class="center-knob-btn" 
              onclick={toggleIncomeOutcome}
              title="Klik untuk ganti Pemasukan / Pengeluaran"
              aria-label="Ganti Pemasukan atau Pengeluaran"
            >
              <span class="circular-label">
                {activeTab === 'income' ? 'INCOME • MASUK' : 'OUTCOME • KELUAR'}
              </span>

              <div class="inner-knob">
                {#if activeTab === 'income'}
                  <ArrowUpRight size={20} class="knob-arrow text-success" />
                {:else}
                  <ArrowDownRight size={20} class="knob-arrow text-danger" />
                {/if}
              </div>

              <div class="knob-detail font-mono">
                <span class="knob-pct">{totalBreakdownAmount > 0 ? `${selectedCategory.pct}%` : '0%'}</span>
              </div>
            </button>
          </div>
        </div>

        <!-- BREAKDOWN CARDS LIST UNDER DONUT -->
        <div class="breakdown-list">
          {#if totalBreakdownAmount === 0}
            <div style="text-align: center; padding: 0.85rem 1rem; background: var(--bg-input); border-radius: var(--radius-md); margin-bottom: 0.75rem; border: 1px dashed var(--border-color);">
              <span class="text-xs text-muted" style="display: block;">
                Belum ada transaksi arus {activeTab === 'income' ? 'masuk' : 'keluar'} pada periode ini.
              </span>
            </div>
          {/if}
          {#each currentBreakdown as item, idx}
            <button 
              type="button"
              class="stat-breakdown-card" 
              class:is-selected={selectedCategoryIndex === idx}
              onclick={() => selectedCategoryIndex = idx}
            >
              <div class="breakdown-icon-wrap" style="color: {item.color}; background: {item.color}18;">
                <item.icon size={16} />
              </div>

              <div class="breakdown-info">
                <strong class="category-name">{item.name}</strong>
                <span class="category-sub">Kontribusi Arus {activeTab === 'income' ? 'Masuk' : 'Keluar'}</span>
              </div>

              <div class="breakdown-val">
                <span class="pct-badge" style="background: {item.color}20; color: {item.color};">
                  {item.pct}%
                </span>
                <span class="amount-val font-mono">{formatRp(item.amount)}</span>
              </div>
            </button>
          {/each}
        </div>
      </div>
    </div>
  </div>

  <!-- ============================================== -->
  <!-- SECTION 3: WEEKLY CASH FLOW & QUICK ACTIONS    -->
  <!-- ============================================== -->
  <div class="grid grid-cols-2 gap-4">
    <!-- Weekly Cash Flow Bar Chart -->
    <div class="card" style="padding: 1.5rem;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.25rem;">
        <div>
          <h3 style="font-size: 1.15rem; font-weight: 700;">Tren Arus Kas Mingguan</h3>
          <p class="text-xs text-muted">Perbandingan mutasi masuk vs keluar 7 hari terakhir.</p>
        </div>
        <div style="display: flex; gap: 1rem; align-items: center;">
          <div style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.75rem;">
            <span style="width: 10px; height: 10px; border-radius: 2px; background: var(--palette-coral);"></span> Masuk
          </div>
          <div style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.75rem;">
            <span style="width: 10px; height: 10px; border-radius: 2px; background: var(--palette-rust);"></span> Keluar
          </div>
        </div>
      </div>

      <!-- Neumorphic Bar Chart Columns -->
      <div class="bar-chart-container">
        {#each weeklyData as bar}
          <div class="bar-col">
            <div class="track-sunken">
              <div 
                class="bar-pill bar-out" 
                style="height: {bar.heightOut}%;"
                title="Keluar: {formatRp(bar.out)}"
              ></div>
              <div 
                class="bar-pill bar-in" 
                style="height: {bar.heightIn}%;"
                title="Masuk: {formatRp(bar.in)}"
              ></div>
            </div>
            <span class="day-label font-mono">{bar.day}</span>
          </div>
        {/each}
      </div>
    </div>

    <!-- Quick Operations Summary -->
    <div class="card" style="padding: 1.5rem; display: flex; flex-direction: column; justify-content: space-between;">
      <div>
        <h3 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 0.25rem;">Aksi Cepat Likuiditas</h3>
        <p class="text-xs text-muted" style="margin-bottom: 1.25rem;">Akses instan fitur operasional kasir & pembukuan.</p>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
          <a href="/pos" class="btn btn-outline" style="padding: 0.85rem; flex-direction: column; gap: 0.35rem; text-align: center;">
            <ShoppingCart size={20} style="color: var(--palette-coral);" />
            <strong style="font-size: 0.82rem;">Kasir POS</strong>
            <span class="text-xs text-muted">Penjualan Toko</span>
          </a>

          <a href="/exchanges" class="btn btn-outline" style="padding: 0.85rem; flex-direction: column; gap: 0.35rem; text-align: center;">
            <ArrowLeftRight size={20} style="color: var(--palette-peach);" />
            <strong style="font-size: 0.82rem;">Tukar Saldo & Agen</strong>
            <span class="text-xs text-muted">Tarik / Setor Tunai</span>
          </a>

          <a href="/transfers" class="btn btn-outline" style="padding: 0.85rem; flex-direction: column; gap: 0.35rem; text-align: center;">
            <CreditCard size={20} style="color: var(--palette-rust);" />
            <strong style="font-size: 0.82rem;">Transfer Bank</strong>
            <span class="text-xs text-muted">Relokasi Likuiditas</span>
          </a>

          <a href="/expenses" class="btn btn-outline" style="padding: 0.85rem; flex-direction: column; gap: 0.35rem; text-align: center;">
            <Receipt size={20} style="color: #ef4444;" />
            <strong style="font-size: 0.82rem;">Catat Pengeluaran</strong>
            <span class="text-xs text-muted">Operasional Toko</span>
          </a>
        </div>
      </div>

      <div style="margin-top: 1rem; padding-top: 0.85rem; border-top: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center;">
        <span class="text-xs text-muted">Butuh rekonsiliasi kas harian lengkap?</span>
        <a href="/reports" class="btn btn-outline btn-sm">Buka Laporan Rekonsiliasi &rarr;</a>
      </div>
    </div>
  </div>

  <!-- MODAL: MUTASI REKENING CEPAT -->
  {#if showMutationsModal && selectedAccount}
    <div class="modal-backdrop" onclick={() => showMutationsModal = false}>
      <div class="modal-dialog" style="max-width: 650px;" onclick={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <div class="modal-logo-frame">
              {#if selectedAccount.image_url}
                <img src={selectedAccount.image_url} alt="" style="width: 100%; height: 100%; object-fit: contain;" />
              {:else}
                <Landmark size={20} style="color: var(--palette-coral);" />
              {/if}
            </div>
            <div>
              <h3 style="font-size: 1.15rem; font-weight: 800;">Mutasi: {selectedAccount.account_name}</h3>
              <p class="text-xs text-muted">Saldo Saat Ini: <strong class="font-mono text-primary">{formatRp(selectedAccount.balance)}</strong></p>
            </div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" onclick={() => showMutationsModal = false} style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"><X size={15} /></button>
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
                        {new Date(mut.created_at).toLocaleDateString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td>
                        <span class="badge {mut.mutation_type === 'in' ? 'badge-success' : 'badge-danger'}">
                          {mut.mutation_type === 'in' ? '+ Masuk' : '- Keluar'}
                        </span>
                      </td>
                      <td class="text-right font-mono font-bold {mut.mutation_type === 'in' ? 'text-success' : 'text-danger'}">
                        {mut.mutation_type === 'in' ? '+' : '-'}{formatRp(mut.amount)}
                      </td>
                      <td class="text-right font-mono text-muted text-xs">
                        {formatRp(mut.balance_after)}
                      </td>
                      <td class="text-xs" style="max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                        {mut.note || '-'}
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
          <button type="button" class="btn btn-outline btn-sm" onclick={() => showMutationsModal = false}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .dashboard-wrapper {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding-bottom: 2.5rem;
  }

  .header-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  @media (max-width: 640px) {
    .header-bar {
      flex-direction: column;
      align-items: stretch;
    }
  }

  .page-title {
    font-size: 1.75rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .page-subtitle {
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  /* --- 2-COLUMN MAIN NEUMORPHIC GRID --- */
  .neo-main-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.5rem;
    width: 100%;
  }

  @media (max-width: 1024px) {
    .neo-main-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .neo-card-panel {
    display: flex;
    flex-direction: column;
    padding: 1.35rem;
    border-radius: 24px;
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    min-width: 0;
    max-width: 100%;
  }

  @media (max-width: 640px) {
    .neo-card-panel {
      padding: 1rem;
      border-radius: 18px;
    }
  }

  .panel-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 1.15rem;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .panel-eyebrow {
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--text-muted);
  }

  .compact-filter-group {
    display: flex;
    gap: 0.2rem;
    background: var(--bg-input);
    padding: 0.2rem;
    border-radius: 999px;
    border: 1px solid var(--border-subtle);
  }

  .compact-filter-btn {
    background: transparent;
    border: none;
    border-radius: 999px;
    padding: 0.25rem 0.55rem;
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .compact-filter-btn.active {
    background: var(--bg-surface);
    color: var(--palette-coral);
    box-shadow: var(--shadow-raised);
  }

  .compact-pagination-box {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    background: var(--bg-input);
    padding: 0.2rem 0.4rem;
    border-radius: 999px;
    border: 1px solid var(--border-subtle);
  }

  .compact-arrow-btn {
    background: transparent;
    border: none;
    color: var(--text-muted);
    width: 20px;
    height: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .compact-arrow-btn:hover:not(:disabled) {
    background: var(--bg-surface);
    color: var(--palette-coral);
  }

  .compact-arrow-btn:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }

  .compact-page-text {
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--text-main);
    padding: 0 0.2rem;
  }

  /* --- 2X2 COMPACT ACCOUNTS GRID (2 COLUMNS x 2 ROWS) --- */
  .accounts-2x2-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
  }

  @media (max-width: 540px) {
    .accounts-2x2-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .compact-acc-card {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.65rem 0.85rem;
    border-radius: 12px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    cursor: pointer;
    transition: transform 0.2s cubic-bezier(0.34, 1.25, 0.64, 1), box-shadow 0.2s ease, border-color 0.2s ease;
    min-width: 0;
  }

  .compact-acc-card:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-raised-hover);
    border-color: var(--palette-coral);
  }

  .compact-acc-logo {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-sunken);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    padding: 3px;
    flex-shrink: 0;
  }

  .compact-acc-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: 4px;
  }

  .compact-acc-details {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .compact-acc-name {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-main);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .compact-acc-balance {
    font-size: 0.88rem;
    font-weight: 800;
    color: var(--palette-coral);
    letter-spacing: -0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .accounts-slider-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 0.85rem;
  }

  .slider-dots-row {
    display: flex;
    gap: 0.35rem;
  }

  .slider-dot-btn {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--border-subtle);
    border: none;
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .slider-dot-btn.active {
    background: var(--palette-coral);
    width: 20px;
    box-shadow: 0 0 6px var(--primary-glow);
  }

  /* --- LEFT PANEL: CARD STATISTIK SISA AREA --- */
  .left-panel-stat-section {
    margin-top: 1.15rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border-subtle);
  }

  .stat-section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.65rem;
  }

  .stat-metric-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.65rem;
  }

  @media (max-width: 540px) {
    .stat-metric-grid {
      grid-template-columns: 1fr;
    }
  }

  .stat-metric-card {
    display: flex;
    flex-direction: column;
    padding: 0.75rem 0.85rem;
    border-radius: 12px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    transition: transform 0.2s ease, box-shadow 0.2s ease;
  }

  .stat-metric-card:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-raised-hover);
    border-color: rgba(218, 101, 86, 0.35);
  }

  .stat-metric-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.25rem;
  }

  .stat-metric-label {
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .stat-metric-icon {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .stat-metric-val {
    font-size: 0.95rem;
    font-weight: 800;
    color: var(--text-main);
    line-height: 1.2;
    margin-bottom: 0.2rem;
  }

  .stat-metric-sub {
    font-size: 0.65rem;
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .loading-state-box {
    text-align: center;
    padding: 2.5rem 1rem;
  }

  /* --- STATISTIC PANEL --- */
  .stat-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1rem;
  }

  .title-with-pill {
    display: flex;
    align-items: center;
    gap: 0.65rem;
  }

  .icon-toggle-pill {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    padding: 0.3rem 0.6rem;
    border-radius: 999px;
    color: var(--palette-coral);
    box-shadow: var(--shadow-raised);
    cursor: pointer;
  }

  .pill-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--palette-coral);
  }

  .stat-title {
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1.1;
  }

  .period-pill {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    padding: 0.25rem 0.65rem;
    border-radius: 999px;
    font-size: 0.72rem;
    box-shadow: var(--shadow-sunken);
  }

  .period-label {
    color: var(--text-muted);
  }

  .period-select {
    background: transparent;
    border: none;
    color: var(--text-main);
    font-weight: 700;
    font-size: 0.72rem;
    cursor: pointer;
    outline: none;
  }

  .period-chevron {
    color: var(--text-muted);
  }

  /* --- MATHEMATICALLY ACCURATE DONUT CHART --- */
  .wheel-chart-wrapper {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 0.5rem 0;
  }

  .wheel-container {
    position: relative;
    width: 250px;
    height: 250px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .wheel-svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .donut-segment {
    cursor: pointer;
    transition: stroke-width 0.25s cubic-bezier(0.34, 1.25, 0.64, 1), opacity 0.2s ease, filter 0.2s ease;
  }

  .donut-segment:hover {
    opacity: 1;
    filter: brightness(1.15) drop-shadow(0 0 6px var(--primary-glow));
    stroke-width: 26;
  }

  .donut-segment.is-active {
    stroke-width: 26;
    filter: drop-shadow(0 0 8px rgba(218, 101, 86, 0.45));
  }

  .center-well {
    fill: var(--bg-surface);
    stroke: var(--border-subtle);
    stroke-width: 1.5;
  }

  .center-knob-btn {
    position: absolute;
    width: 114px;
    height: 114px;
    border-radius: 50%;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    gap: 0.1rem;
    transition: transform 0.2s ease, box-shadow 0.2s ease;
    user-select: none;
  }

  .center-knob-btn:hover {
    transform: scale(1.04);
    box-shadow: var(--shadow-raised-hover);
  }

  .circular-label {
    font-size: 0.55rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--text-muted);
  }

  .inner-knob {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-sunken);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .knob-arrow {
    transition: transform 0.25s ease;
  }

  .knob-detail {
    font-size: 0.8rem;
    font-weight: 800;
    color: var(--palette-coral);
    margin-top: 0.05rem;
  }

  /* --- BREAKDOWN CARDS LIST --- */
  .breakdown-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 0.85rem;
  }

  .stat-breakdown-card {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.65rem 0.85rem;
    border-radius: 12px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    cursor: pointer;
    transition: all 0.2s cubic-bezier(0.34, 1.25, 0.64, 1);
    text-align: left;
    width: 100%;
  }

  .stat-breakdown-card:hover {
    background: var(--bg-card-hover);
    border-color: rgba(218, 101, 86, 0.35);
    transform: translateX(2px);
  }

  .stat-breakdown-card.is-selected {
    background: var(--bg-surface);
    border-color: var(--palette-coral);
    box-shadow: var(--shadow-raised);
    transform: translateX(4px);
  }

  .breakdown-icon-wrap {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .breakdown-info {
    flex: 1;
    min-width: 0;
  }

  .category-name {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-main);
    display: block;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .category-sub {
    font-size: 0.68rem;
    color: var(--text-muted);
  }

  .breakdown-val {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.1rem;
  }

  .pct-badge {
    font-size: 0.65rem;
    font-weight: 800;
    padding: 0.1rem 0.35rem;
    border-radius: 999px;
  }

  .amount-val {
    font-size: 0.82rem;
    font-weight: 800;
    color: var(--text-main);
  }

  /* --- WEEKLY BAR CHART --- */
  .bar-chart-container {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    height: 140px;
    padding-top: 0.75rem;
    gap: 0.5rem;
  }

  .bar-col {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    height: 100%;
    gap: 0.4rem;
  }

  .track-sunken {
    width: 22px;
    height: 100%;
    background: var(--bg-input);
    border-radius: 999px;
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-sunken);
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    overflow: hidden;
  }

  .bar-pill {
    width: 100%;
    border-radius: 999px;
    position: absolute;
    bottom: 0;
    transition: height 0.5s ease;
  }

  .bar-out {
    background: var(--palette-rust);
    z-index: 1;
  }

  .bar-in {
    background: var(--primary-gradient);
    z-index: 2;
    opacity: 0.9;
  }

  .day-label {
    font-size: 0.68rem;
    color: var(--text-muted);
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
    padding: 3px;
  }
</style>
