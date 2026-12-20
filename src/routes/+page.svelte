<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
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
    Sparkles,
    Eye,
    EyeOff,
    Zap,
    Package,
    History,
    LayoutGrid,
    SlidersHorizontal
  } from "lucide-svelte";
  import { api } from "$lib/api";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  // State Management
  let loading = $state(true);
  let activeTab = $state<"income" | "outcome">("income");
  let selectedPeriod = $state<"today" | "7d" | "30d">("30d");
  let selectedCategoryIndex = $state(0);

  // Mobile fintech mode switcher (Wondr-inspired: Beranda | Rekap | Rekening)
  let mobileView = $state<"home" | "rekap" | "rekening">("home");
  let mobileSelectedSliceIdx = $state<number | null>(null);
  let hideBalances = $state(false);

  // Accounts state (2 cols x 6 rows = 12 per page)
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

  // Calm Glacier Fintech chart palette (Teal, Sky, Periwinkle, Mint/Slate)
  const glacierIncomePalette = ["#38bdf8", "#2dd4bf", "#818cf8", "#94a3b8"];
  const glacierOutcomePalette = ["#fb7185", "#2dd4bf", "#818cf8", "#94a3b8"];

  let firstName = $derived.by(() => {
    const raw = (auth.user?.name || "Kasir").trim();
    return raw.split(/\s+/)[0] || "Kasir";
  });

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
  let previewAccounts = $derived(accounts.filter((a) => a.is_active).slice(0, 6));

  function isCashAccountName(name: string): boolean {
    const lower = (name || "").toLowerCase();
    return (
      lower.includes("kas") ||
      lower.includes("tunai") ||
      lower.includes("laci") ||
      lower.includes("cash") ||
      lower.includes("dompet fisik")
    );
  }

  let activeAccounts = $derived(accounts.filter((a) => a.is_active));
  let cashAccounts = $derived(activeAccounts.filter((a) => isCashAccountName(a.account_name || "")));
  let nonCashAccounts = $derived(activeAccounts.filter((a) => !isCashAccountName(a.account_name || "")));
  let totalCashBalance = $derived(cashAccounts.reduce((sum, a) => sum + Number(a.balance || 0), 0));
  let totalNonCashBalance = $derived(nonCashAccounts.reduce((sum, a) => sum + Number(a.balance || 0), 0));
  let totalBalance = $derived(
    activeAccounts.reduce((sum, a) => sum + Number(a.balance || 0), 0)
  );
  let activeAccountsCount = $derived(activeAccounts.length);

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
      periodFee?: number;
      periodCount?: number;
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
        { id: "inc-4", name: "Pemasukan Lainnya", pct: 0, amount: 0, color: "#94a3b8" },
      ],
      outcome: [
        { id: "out-1", name: "Belanja Stok Produk", pct: 0, amount: 0, color: "#fb7185" },
        { id: "out-2", name: "Operasional & Utilitas", pct: 0, amount: 0, color: "#2dd4bf" },
        { id: "out-3", name: "Biaya Transfer & Admin", pct: 0, amount: 0, color: "#818cf8" },
        { id: "out-4", name: "Pengeluaran Kasir Lainnya", pct: 0, amount: 0, color: "#94a3b8" },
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

  // Desktop thin-ring donut geometry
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
        return { ...item, dashArray, dashOffset };
      });
  });

  // Mobile Wondr-style bold thick donut geometry
  const M_DONUT_RADIUS = 68;
  const M_DONUT_CIRC = 2 * Math.PI * M_DONUT_RADIUS;
  let mobileDonutSlices = $derived.by(() => {
    if (totalBreakdownAmount === 0) return [];
    let offset = 0;
    return currentBreakdown
      .map((item, idx) => ({ ...item, origIdx: idx }))
      .filter((item) => item.pct > 0)
      .map((item) => {
        const len = (item.pct / 100) * M_DONUT_CIRC;
        const activeLen = Math.max(0, len - 2.5);
        const dashArray = `${activeLen} ${M_DONUT_CIRC - activeLen}`;
        const dashOffset = -offset;
        offset += len;
        return { ...item, dashArray, dashOffset };
      });
  });

  let mobileActiveSlice = $derived(
    mobileSelectedSliceIdx !== null && currentBreakdown[mobileSelectedSliceIdx]
      ? currentBreakdown[mobileSelectedSliceIdx]
      : null
  );

  let activePeriodProfit = $derived(
    selectedPeriod === "today"
      ? Number(dashboardSummary.todayProfit || 0)
      : Number(dashboardSummary.totalProfit || 0)
  );

  let activePeriodFee = $derived(
    selectedPeriod === "today"
      ? Number(dashboardSummary.financialServiceFee?.todayFee || 0)
      : Number(dashboardSummary.financialServiceFee?.periodFee ?? dashboardSummary.financialServiceFee?.todayFee ?? 0)
  );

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

  // Sync ?view=rekap | ?view=rekening from URL (e.g. bottom nav Rekap for Kasir)
  $effect(() => {
    const v = page.url.searchParams.get("view");
    if (v === "rekap" || v === "rekening") {
      mobileView = v;
    } else if (v === null && page.url.pathname === "/") {
      // Allow switching back to home when tapping Beranda from /?view=rekap
      mobileView = "home";
    }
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

<!-- ========================================================================= -->
<!-- MOBILE FINTECH EXPERIENCE (<= 768px — Wondr x Bank Jago in Glacier Theme) -->
<!-- ========================================================================= -->
<div class="mobile-fintech-shell">
  <!-- Greeting Row (Wondr Style) -->
  <div class="m-greeting-row">
    <div class="m-greeting-left">
      <div class="m-user-avatar">{firstName.slice(0, 2).toUpperCase()}</div>
      <div>
        <h1 class="m-greeting-title">Hi, {firstName}!</h1>
        <span class="m-greeting-sub">
          {branch.activeBranchId === "all" ? "Semua Cabang" : branch.activeBranchName}
        </span>
      </div>
    </div>

    <div class="m-greeting-actions">
      <button
        type="button"
        class="m-circle-btn"
        onclick={() => (hideBalances = !hideBalances)}
        title={hideBalances ? "Tampilkan saldo" : "Sembunyikan saldo"}
        aria-label={hideBalances ? "Tampilkan saldo" : "Sembunyikan saldo"}
      >
        {#if hideBalances}
          <EyeOff size={16} />
        {:else}
          <Eye size={16} />
        {/if}
      </button>
      <button
        type="button"
        class="m-circle-btn"
        onclick={loadData}
        title="Segarkan data"
        aria-label="Segarkan data"
      >
        <RefreshCw size={16} class={loading ? "spin-slow" : ""} />
      </button>
    </div>
  </div>

  <!-- Wondr 3-Segment Mode Switcher: Beranda | Rekap | Rekening -->
  <div class="m-mode-pillbar" role="tablist" aria-label="Mode Tampilan Dashboard">
    <button
      type="button"
      class="m-mode-btn"
      class:is-active={mobileView === "home"}
      onclick={() => (mobileView = "home")}
    >
      Beranda
    </button>
    <button
      type="button"
      class="m-mode-btn"
      class:is-active={mobileView === "rekap"}
      onclick={() => (mobileView = "rekap")}
    >
      Rekap
    </button>
    <button
      type="button"
      class="m-mode-btn"
      class:is-active={mobileView === "rekening"}
      onclick={() => (mobileView = "rekening")}
    >
      Rekening
    </button>
  </div>

  <!-- TAB 1: BERANDA (Wondr Home + Bank Jago Shortcuts) -->
  {#if mobileView === "home"}
    <!-- Hero Balance Card (Calm Glacier Teal-Sky Gradient, Privacy Eye Toggle) -->
    <section class="m-hero-card">
      <div class="m-hero-top">
        <span class="m-hero-label">Total Saldo Aktif</span>
        <span class="m-hero-chip">{activeAccountsCount} Akun</span>
      </div>

      <div class="m-hero-balance-row">
        <strong class="m-hero-balance font-mono">{displayRp(totalBalance)}</strong>
        <button
          type="button"
          class="m-hero-eye"
          onclick={() => (hideBalances = !hideBalances)}
          aria-label="Toggle privasi saldo"
        >
          {#if hideBalances}
            <EyeOff size={17} />
          {:else}
            <Eye size={17} />
          {/if}
        </button>
      </div>

      <!-- Split Kas Tunai vs Non-Kas (Digital) -->
      <div class="m-hero-split-row">
        <div class="m-hero-split-card">
          <div class="m-hero-split-top">
            <span class="m-split-dot dot-cash"></span>
            <span class="m-split-lbl">Kas Tunai</span>
            <span class="m-split-cnt">{cashAccounts.length}</span>
          </div>
          <strong class="m-split-val font-mono">{displayRp(totalCashBalance)}</strong>
        </div>
        <div class="m-hero-split-card">
          <div class="m-hero-split-top">
            <span class="m-split-dot dot-noncash"></span>
            <span class="m-split-lbl">Non-Kas</span>
            <span class="m-split-cnt">{nonCashAccounts.length}</span>
          </div>
          <strong class="m-split-val font-mono">{displayRp(totalNonCashBalance)}</strong>
        </div>
      </div>

      <div class="m-hero-stats-row">
        <div class="m-hero-stat">
          <span>Laba Hari Ini</span>
          <strong class="font-mono">{displayRp(dashboardSummary.todayProfit || 0, true)}</strong>
        </div>
        <div class="m-hero-divider"></div>
        <div class="m-hero-stat">
          <span>Fee Agen & PPOB</span>
          <strong class="font-mono">{displayRp(dashboardSummary.financialServiceFee?.todayFee || 0, true)}</strong>
        </div>
      </div>
    </section>

    <!-- Wondr 4x2 Squircle Feature Grid ("Fitur pilihan kamu") -->
    <section class="m-section">
      <div class="m-sec-head">
        <h2>Fitur pilihan kamu</h2>
        <button type="button" class="m-sec-link" onclick={() => ui.toggleSidebar()}>
          Semua
        </button>
      </div>

      <div class="m-squircle-grid">
        <a href="/pos" class="m-squircle-item">
          <span class="m-squircle sq-sky"><ShoppingCart size={21} /></span>
          <span class="m-sq-label">Kasir POS</span>
        </a>

        <a href="/exchanges" class="m-squircle-item">
          <span class="m-squircle sq-teal"><ArrowLeftRight size={21} /></span>
          <span class="m-sq-label">Tukar Saldo</span>
        </a>

        <a href="/exchanges?tab=ppob" class="m-squircle-item">
          <span class="m-squircle sq-mint"><Zap size={21} /></span>
          <span class="m-sq-label">PPOB / PLN</span>
        </a>

        <a href="/transfers" class="m-squircle-item">
          <span class="m-squircle sq-indigo"><Send size={21} /></span>
          <span class="m-sq-label">Transfer</span>
        </a>

        <a href="/expenses" class="m-squircle-item">
          <span class="m-squircle sq-rose"><Receipt size={21} /></span>
          <span class="m-sq-label">Keluar</span>
        </a>

        <a href="/history" class="m-squircle-item">
          <span class="m-squircle sq-cyan"><History size={21} /></span>
          <span class="m-sq-label">Riwayat</span>
        </a>

        <a href="/products" class="m-squircle-item">
          <span class="m-squircle sq-slate"><Package size={21} /></span>
          <span class="m-sq-label">Produk</span>
        </a>

        <button type="button" class="m-squircle-item" onclick={() => ui.toggleSidebar()}>
          <span class="m-squircle sq-outline"><LayoutGrid size={21} /></span>
          <span class="m-sq-label">Lainnya</span>
        </button>
      </div>
    </section>

    <!-- Rekening Kamu (2-Column Preview, Tap to Mutasi) -->
    <section class="m-section">
      <div class="m-sec-head">
        <h2>Rekening transaksi kamu</h2>
        <button type="button" class="m-sec-link" onclick={() => (mobileView = "rekening")}>
          Lihat Semua
        </button>
      </div>

      {#if loading && accounts.length === 0}
        <div class="m-empty-box">Memuat daftar rekening...</div>
      {:else if previewAccounts.length === 0}
        <div class="m-empty-box">Belum ada rekening aktif.</div>
      {:else}
        <div class="m-acc-2col">
          {#each previewAccounts as acc (acc.id)}
            {@const typeInfo = getAccountType(acc.account_name)}
            <button type="button" class="m-acc-card" onclick={() => openMutations(acc)}>
              <div class="m-acc-logo">
                {#if acc.image_url}
                  <img
                    src={acc.image_url}
                    alt={acc.account_name}
                    class="acc-logo-img"
                    onerror={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = "none";
                    }}
                  />
                {:else}
                  <typeInfo.icon size={16} style="color: {typeInfo.color};" />
                {/if}
              </div>
              <div class="m-acc-info">
                <span class="m-acc-name">{acc.account_name}</span>
                <strong class="m-acc-bal font-mono">{displayRp(acc.balance)}</strong>
              </div>
            </button>
          {/each}
        </div>
      {/if}
    </section>

    <!-- Bank Jago-style Clean 2-Col Shortcut Cards -->
    <section class="m-section">
      <div class="m-sec-head">
        <h2>Pintasan cepat</h2>
      </div>
      <div class="m-jago-grid">
        <a href="/ai-assistant" class="m-jago-card">
          <div class="m-jago-top">
            <span class="m-jago-icon sq-sky"><Sparkles size={17} /></span>
            <span class="m-jago-tag">AI</span>
          </div>
          <strong>Catat via Chat AI</strong>
          <small>Input banyak transaksi sekaligus</small>
        </a>

        <button type="button" class="m-jago-card" onclick={() => (mobileView = "rekap")}>
          <div class="m-jago-top">
            <span class="m-jago-icon sq-teal"><BarChart3 size={17} /></span>
            <span class="m-jago-tag">REKAP</span>
          </div>
          <strong>Rekap Keuanganmu</strong>
          <small>Cek surplus & proporsi kas</small>
        </button>
      </div>
    </section>

  <!-- TAB 2: REKAP KEUANGANMU (Wondr Style 80563 & 80564!) -->
  {:else if mobileView === "rekap"}
    <section class="m-rekap-wrap">
      <!-- Teal-Glacier Hero Header -->
      <div class="m-rekap-banner">
        <div class="m-rekap-banner-top">
          <div>
            <h2>Rekap keuanganmu</h2>
            <span class="m-rekap-banner-sub">Ringkasan arus kas & laba</span>
          </div>
          {#if auth.isOwner || auth.isAdmin}
            <a href="/reports" class="m-rekap-gear" aria-label="Buka Audit Lengkap" title="Audit Lengkap">
              <SlidersHorizontal size={16} />
            </a>
          {/if}
        </div>

        <div class="m-rekap-period-row">
          {#each periodOptions as opt}
            <button
              type="button"
              class="m-rekap-period-pill"
              class:is-active={selectedPeriod === opt.id}
              onclick={() => {
                selectedPeriod = opt.id;
                mobileSelectedSliceIdx = null;
              }}
            >
              {opt.label}
            </button>
          {/each}
        </div>

        <button
          type="button"
          class="m-rekap-scope-chip"
          onclick={() => (mobileView = "rekening")}
        >
          <span>{branch.activeBranchId === "all" ? "Semua Cabang" : branch.activeBranchName} • {activeAccountsCount} rekening</span>
          <ChevronRight size={15} />
        </button>
      </div>

      <!-- Floating Solid Surface Pemasukan / Pengeluaran / Selisih Summary Card -->
      <div class="m-rekap-float-card">
        <div class="m-rekap-two-col">
          <div class="m-rekap-metric">
            <span class="m-metric-lbl"><span class="m-dot dot-in"></span> Pemasukan</span>
            <strong class="font-mono">{displayRp(dashboardSummary.inflow)}</strong>
          </div>
          <div class="m-rekap-vdiv"></div>
          <div class="m-rekap-metric">
            <span class="m-metric-lbl"><span class="m-dot dot-out"></span> Pengeluaran</span>
            <strong class="font-mono">{displayRp(dashboardSummary.outflow)}</strong>
          </div>
        </div>

        <div class="m-rekap-selisih">
          <span>Surplus / Selisih ({activePeriodLabel})</span>
          <strong class="font-mono {dashboardSummary.surplus >= 0 ? 'text-success' : 'text-danger'}">
            {displayRp(dashboardSummary.surplus, true)}
          </strong>
        </div>
      </div>

      <!-- Compact 2-Col Profit Strip: Laba Bersih & Fee Layanan -->
      <div class="m-rekap-profit-grid">
        <div class="m-rekap-profit-card">
          <span class="m-rp-lbl">Laba Bersih</span>
          <strong class="m-rp-val font-mono text-success">{displayRp(activePeriodProfit, true)}</strong>
          <small>POS + Fee + PPOB</small>
        </div>
        <div class="m-rekap-profit-card">
          <span class="m-rp-lbl">Fee & PPOB</span>
          <strong class="m-rp-val font-mono text-primary">{displayRp(activePeriodFee, true)}</strong>
          <small>Bln: {displayRp(dashboardSummary.financialServiceFee?.monthFee || 0, true)}</small>
        </div>
      </div>

      <!-- Full-Width Pemasukan / Pengeluaran Pill Switcher -->
      <div class="m-rekap-toggle">
        <button
          type="button"
          class="m-rekap-toggle-btn"
          class:is-active={activeTab === "income"}
          onclick={() => {
            activeTab = "income";
            selectedCategoryIndex = 0;
            mobileSelectedSliceIdx = null;
          }}
        >
          Pemasukan
        </button>
        <button
          type="button"
          class="m-rekap-toggle-btn"
          class:is-active={activeTab === "outcome"}
          onclick={() => {
            activeTab = "outcome";
            selectedCategoryIndex = 0;
            mobileSelectedSliceIdx = null;
          }}
        >
          Pengeluaran
        </button>
      </div>

      <!-- Rincian Kategori: Bold Wondr Donut + Interactive Clean Divider List -->
      <div class="m-rekap-body">
        <div class="m-rekap-body-head">
          <h3 class="m-rekap-sec-title">Rincian kategori</h3>
          <span class="m-rekap-period-tag">{activePeriodLabel}</span>
        </div>

        <div class="m-wondr-donut-box">
          <svg class="m-wondr-donut-svg" viewBox="0 0 184 184" aria-label="Grafik kategori keuangan">
            <circle
              cx="92"
              cy="92"
              r={M_DONUT_RADIUS}
              fill="none"
              stroke="var(--border-subtle)"
              stroke-width="26"
            />
            <g transform="rotate(-90 92 92)">
              {#each mobileDonutSlices as slice}
                <circle
                  cx="92"
                  cy="92"
                  r={M_DONUT_RADIUS}
                  fill="none"
                  stroke={slice.color}
                  stroke-width={mobileSelectedSliceIdx === slice.origIdx ? "31" : "26"}
                  stroke-dasharray={slice.dashArray}
                  stroke-dashoffset={slice.dashOffset}
                  class="m-donut-arc"
                />
              {/each}
            </g>
          </svg>
          <div class="m-wondr-donut-center">
            <span>
              {mobileActiveSlice ? `${mobileActiveSlice.pct}%` : activeTab === "income" ? "Total Masuk" : "Total Keluar"}
            </span>
            <strong class="font-mono">
              {displayRp(mobileActiveSlice ? mobileActiveSlice.amount : totalBreakdownAmount)}
            </strong>
          </div>
        </div>

        <div class="m-cat-list">
          {#if totalBreakdownAmount === 0}
            <div class="m-empty-box">
              Belum ada mutasi {activeTab === "income" ? "pemasukan" : "pengeluaran"} pada periode ini.
            </div>
          {:else}
            {#each currentBreakdown as item, idx}
              <button
                type="button"
                class="m-cat-row"
                class:is-selected={mobileSelectedSliceIdx === idx}
                onclick={() => (mobileSelectedSliceIdx = mobileSelectedSliceIdx === idx ? null : idx)}
              >
                <span class="m-cat-icon" style="background: {item.color}22; color: {item.color};">
                  <item.icon size={18} />
                </span>
                <div class="m-cat-info">
                  <span class="m-cat-name">{item.name}</span>
                  <strong class="m-cat-amt font-mono">{displayRp(item.amount)}</strong>
                </div>
                <span class="m-cat-right font-mono">{item.pct}%</span>
              </button>
            {/each}
          {/if}
        </div>
      </div>

      {#if auth.isOwner || auth.isAdmin}
        <a href="/reports" class="m-rekap-audit-cta">
          <span>Buka Audit & Rekonsiliasi Lengkap</span>
          <ChevronRight size={16} />
        </a>
      {/if}
    </section>

  <!-- TAB 3: REKENING (Full 2-Column All-Accounts Grid) -->
  {:else}
    <section class="m-section">
      <div class="m-rekening-top">
        <div>
          <h2>Semua Rekening</h2>
          <span class="m-greeting-sub">Total: <strong class="font-mono">{displayRp(totalBalance)}</strong></span>
        </div>

        <a href="/accounts" class="m-sec-link">Kelola</a>
      </div>

      <div class="m-rekening-controls">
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
            Semua ({accounts.length})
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

      {#if loading && accounts.length === 0}
        <div class="m-empty-box">Memuat daftar rekening...</div>
      {:else if filteredAccounts.length === 0}
        <div class="m-empty-box">Belum ada rekening terdaftar.</div>
      {:else}
        <div class="m-acc-2col">
          {#each paginatedAccounts as acc (acc.id)}
            {@const typeInfo = getAccountType(acc.account_name)}
            <button type="button" class="m-acc-card" onclick={() => openMutations(acc)}>
              <div class="m-acc-logo">
                {#if acc.image_url}
                  <img
                    src={acc.image_url}
                    alt={acc.account_name}
                    class="acc-logo-img"
                    onerror={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = "none";
                    }}
                  />
                {:else}
                  <typeInfo.icon size={16} style="color: {typeInfo.color};" />
                {/if}
              </div>
              <div class="m-acc-info">
                <span class="m-acc-name">{acc.account_name}</span>
                <strong class="m-acc-bal font-mono">{displayRp(acc.balance)}</strong>
              </div>
            </button>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
</div>

<!-- ========================================================================= -->
<!-- DESKTOP GLACIER GLASSMORPHISM DASHBOARD (> 768px)                         -->
<!-- ========================================================================= -->
<div class="glacier-dashboard desktop-dashboard">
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

      <button
        type="button"
        class="btn btn-outline btn-sm glacier-icon-btn"
        onclick={() => (hideBalances = !hideBalances)}
        title={hideBalances ? "Tampilkan saldo" : "Sembunyikan saldo"}
      >
        {#if hideBalances}
          <EyeOff size={15} />
        {:else}
          <Eye size={15} />
        {/if}
      </button>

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
    <div class="glass-panel kpi-tile">
      <div class="kpi-head">
        <span class="kpi-label">Total Likuiditas</span>
        <span class="kpi-dot-icon icon-sky"><Wallet size={15} /></span>
      </div>
      <div class="kpi-number font-mono">{displayRp(totalBalance)}</div>
      <div class="kpi-liquidity-split">
        <div class="kpi-liq-row">
          <span class="kpi-liq-left">
            <span class="kpi-liq-dot dot-cash"></span>
            <span>Kas ({cashAccounts.length})</span>
          </span>
          <strong class="kpi-liq-val font-mono">{displayRp(totalCashBalance)}</strong>
        </div>
        <div class="kpi-liq-row">
          <span class="kpi-liq-left">
            <span class="kpi-liq-dot dot-noncash"></span>
            <span>Non-Kas ({nonCashAccounts.length})</span>
          </span>
          <strong class="kpi-liq-val font-mono">{displayRp(totalNonCashBalance)}</strong>
        </div>
      </div>
    </div>

    <div class="glass-panel kpi-tile">
      <div class="kpi-head">
        <span class="kpi-label">Laba Hari Ini</span>
        <span class="kpi-dot-icon icon-mint"><TrendingUp size={15} /></span>
      </div>
      <div class="kpi-number font-mono text-success">{displayRp(dashboardSummary.todayProfit || 0, true)}</div>
      <div class="kpi-foot">
        Fee Agen & PPOB {displayRp(dashboardSummary.financialServiceFee?.todayFee || 0)}
      </div>
    </div>

    <div class="glass-panel kpi-tile">
      <div class="kpi-head">
        <span class="kpi-label">Arus Masuk ({activePeriodLabel})</span>
        <span class="kpi-dot-icon icon-teal"><ArrowUpRight size={15} /></span>
      </div>
      <div class="kpi-number font-mono">{displayRp(dashboardSummary.inflow, true)}</div>
      <div class="kpi-foot">Penjualan ritel, jasa agen & PPOB</div>
    </div>

    <div class="glass-panel kpi-tile">
      <div class="kpi-head">
        <span class="kpi-label">Arus Keluar ({activePeriodLabel})</span>
        <span class="kpi-dot-icon icon-rose"><ArrowDownRight size={15} /></span>
      </div>
      <div class="kpi-number font-mono {dashboardSummary.outflow > 0 ? 'text-danger' : ''}">
        {dashboardSummary.outflow > 0 ? displayRp(-dashboardSummary.outflow) : displayRp(0)}
      </div>
      <div class="kpi-foot">
        Surplus:
        <span class="font-mono {dashboardSummary.surplus >= 0 ? 'text-success' : 'text-danger'}">
          {displayRp(dashboardSummary.surplus, true)}
        </span>
      </div>
    </div>
  </section>

  <!-- ROW 2: MAIN 2-COLUMN FROSTED GLASS WORKSPACE -->
  <section class="dash-main-grid">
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
                <span class="acc-balance font-mono">{displayRp(acc.balance)}</span>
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
              {displayRp(totalBreakdownAmount)}
            </strong>
            {#if totalBreakdownAmount > 0 && selectedCategory?.name}
              <span class="donut-center-sub">{selectedCategory.pct}% terpilih</span>
            {/if}
          </div>
        </div>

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
                  <strong class="prop-amt">{displayRp(item.amount)}</strong>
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

  <!-- ROW 3: CLEAN QUICK ACCESS STRIP -->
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
</div>

<!-- SHARED MODAL: MUTASI REKENING CEPAT (Desktop Modal & Mobile Bottom Sheet) -->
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

<style>
  /* Visibility split: Native Mobile Fintech (<= 768px) vs Desktop Glacier (> 768px) */
  .mobile-fintech-shell {
    display: none;
  }

  .desktop-dashboard {
    display: flex;
  }

  @media (max-width: 768px) {
    .mobile-fintech-shell {
      display: flex;
      flex-direction: column;
      gap: 1.05rem;
      padding: 0.25rem 0.25rem 1.25rem 0.25rem;
      width: 100%;
      max-width: 100%;
    }

    .desktop-dashboard {
      display: none !important;
    }
  }

  /* ========================================================================= */
  /* MOBILE FINTECH STYLES (Wondr by BNI x Bank Jago — Glacier Calm Edition)   */
  /* ========================================================================= */
  .m-greeting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
  }

  .m-greeting-left {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }

  .m-user-avatar {
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background: rgba(56, 189, 248, 0.14);
    border: 1.5px solid rgba(56, 189, 248, 0.32);
    color: var(--primary);
    font-size: 0.82rem;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .m-greeting-title {
    font-size: 1.08rem;
    font-weight: 800;
    line-height: 1.15;
    color: var(--text-main);
  }

  .m-greeting-sub {
    font-size: 0.72rem;
    color: var(--text-muted);
    display: block;
    margin-top: 0.08rem;
  }

  .m-greeting-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-shrink: 0;
  }

  .m-circle-btn {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    color: var(--text-main);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .m-circle-btn:active {
    transform: scale(0.93);
  }

  /* Wondr 3-tab Pill Bar */
  .m-mode-pillbar {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    padding: 0.25rem;
    border-radius: 999px;
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
  }

  .m-mode-btn {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-sans);
    font-size: 0.82rem;
    font-weight: 700;
    padding: 0.56rem 0.5rem;
    border-radius: 999px;
    cursor: pointer;
    transition: all 0.18s ease;
  }

  .m-mode-btn.is-active {
    background: var(--primary-gradient);
    color: #ffffff;
    box-shadow: 0 4px 12px rgba(14, 165, 233, 0.28);
  }

  /* Hero Balance Card (Calm Glacier Teal-Sky Gradient) */
  .m-hero-card {
    border-radius: 22px;
    padding: 1.15rem 1.2rem;
    background: linear-gradient(135deg, #0d9488 0%, #0284c7 65%, #38bdf8 100%);
    color: #ffffff;
    box-shadow: 0 12px 28px -8px rgba(2, 132, 199, 0.36);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    position: relative;
    overflow: hidden;
  }

  .m-hero-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .m-hero-label {
    font-size: 0.78rem;
    font-weight: 600;
    opacity: 0.92;
  }

  .m-hero-chip {
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.22);
    backdrop-filter: blur(8px);
    color: #ffffff;
  }

  .m-hero-balance-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .m-hero-balance {
    font-size: 1.55rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #ffffff;
    line-height: 1.15;
  }

  .m-hero-eye {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    border: none;
    background: rgba(255, 255, 255, 0.18);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
  }

  .m-hero-split-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem;
    margin-bottom: 0.65rem;
  }

  .m-hero-split-card {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    padding: 0.58rem 0.72rem;
    border-radius: 13px;
    background: rgba(255, 255, 255, 0.16);
    border: 1px solid rgba(255, 255, 255, 0.22);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    min-width: 0;
  }

  .m-hero-split-top {
    display: flex;
    align-items: center;
    gap: 0.34rem;
    min-width: 0;
  }

  .m-split-dot,
  .kpi-liq-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .dot-cash {
    background: #6ee7b7;
    box-shadow: 0 0 6px rgba(110, 231, 183, 0.65);
  }

  .dot-noncash {
    background: #bae6fd;
    box-shadow: 0 0 6px rgba(186, 230, 253, 0.65);
  }

  .m-split-lbl {
    font-size: 0.66rem;
    font-weight: 700;
    opacity: 0.92;
    white-space: nowrap;
  }

  .m-split-cnt {
    margin-left: auto;
    font-size: 0.62rem;
    font-weight: 800;
    padding: 0.06rem 0.36rem;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.18);
  }

  .m-split-val {
    font-size: clamp(0.82rem, 3.6vw, 0.96rem);
    font-weight: 800;
    letter-spacing: -0.02em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-hero-stats-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.65rem 0.85rem;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(10px);
  }

  .m-hero-stat {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .m-hero-stat span {
    font-size: 0.66rem;
    opacity: 0.88;
  }

  .m-hero-stat strong {
    font-size: 0.86rem;
    font-weight: 800;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-hero-divider {
    width: 1px;
    height: 26px;
    background: rgba(255, 255, 255, 0.28);
    flex-shrink: 0;
  }

  /* Mobile Section Headings */
  .m-section {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
  }

  .m-sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .m-sec-head h2,
  .m-rekening-top h2 {
    font-size: 0.98rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .m-sec-link {
    border: none;
    background: transparent;
    color: var(--primary);
    font-family: var(--font-sans);
    font-size: 0.78rem;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
    padding: 0;
  }

  /* Wondr 4x2 Squircle Grid */
  .m-squircle-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.85rem 0.45rem;
  }

  .m-squircle-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.42rem;
    text-decoration: none;
    border: none;
    background: transparent;
    cursor: pointer;
    padding: 0;
    font-family: var(--font-sans);
  }

  .m-squircle-item:active .m-squircle {
    transform: scale(0.92);
  }

  .m-squircle {
    width: 54px;
    height: 54px;
    border-radius: 17px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.15s ease;
  }

  .sq-sky {
    background: rgba(56, 189, 248, 0.16);
    color: var(--primary);
  }

  .sq-teal {
    background: rgba(45, 212, 191, 0.18);
    color: var(--secondary);
  }

  .sq-mint {
    background: rgba(52, 211, 153, 0.17);
    color: var(--success);
  }

  .sq-indigo {
    background: rgba(129, 140, 248, 0.17);
    color: var(--accent);
  }

  .sq-rose {
    background: rgba(251, 113, 133, 0.16);
    color: var(--danger);
  }

  .sq-cyan {
    background: rgba(6, 182, 212, 0.16);
    color: #0891b2;
  }

  .sq-slate {
    background: rgba(148, 163, 184, 0.18);
    color: var(--text-main);
  }

  .sq-outline {
    background: var(--bg-card);
    border: 1.5px solid var(--border-subtle);
    color: var(--text-main);
  }

  .m-sq-label {
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--text-main);
    text-align: center;
    line-height: 1.2;
  }

  /* Mobile 2-Column Clean Account Cards */
  .m-acc-2col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.6rem;
  }

  .m-acc-card {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.7rem 0.72rem;
    border-radius: 15px;
    background: var(--bg-card);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    text-align: left;
    cursor: pointer;
    min-width: 0;
    width: 100%;
    transition: transform 0.15s ease, border-color 0.15s ease;
  }

  .m-acc-card:active {
    transform: scale(0.97);
  }

  .m-acc-logo {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 3px;
    overflow: hidden;
    flex-shrink: 0;
  }

  .m-acc-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .m-acc-name {
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-acc-bal {
    font-size: 0.82rem;
    font-weight: 800;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Bank Jago 2-Col Shortcut Cards */
  .m-jago-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
  }

  .m-jago-card {
    display: flex;
    flex-direction: column;
    gap: 0.32rem;
    padding: 0.9rem;
    border-radius: 18px;
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    text-decoration: none;
    text-align: left;
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .m-jago-card:active {
    transform: scale(0.97);
  }

  .m-jago-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.25rem;
  }

  .m-jago-icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .m-jago-tag {
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    color: var(--primary);
  }

  .m-jago-card strong {
    font-size: 0.84rem;
    font-weight: 800;
    color: var(--text-main);
    line-height: 1.25;
  }

  .m-jago-card small {
    font-size: 0.69rem;
    color: var(--text-muted);
    line-height: 1.3;
  }

  /* Mobile TAB 2: Wondr Rekap Keuanganmu */
  .m-rekap-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }

  .m-rekap-banner {
    border-radius: 22px;
    padding: 1.05rem 1.05rem 2.6rem 1.05rem;
    background: linear-gradient(135deg, #0d9488 0%, #0284c7 65%, #38bdf8 100%);
    color: #ffffff;
    display: flex;
    flex-direction: column;
    gap: 0.78rem;
    box-shadow: 0 12px 26px -10px rgba(2, 132, 199, 0.35);
  }

  .m-rekap-banner-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .m-rekap-banner-top h2 {
    font-size: 1.1rem;
    font-weight: 800;
    color: #ffffff;
    line-height: 1.2;
  }

  .m-rekap-banner-sub {
    font-size: 0.7rem;
    color: rgba(255, 255, 255, 0.84);
    font-weight: 500;
  }

  .m-rekap-gear {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.18);
    border: 1px solid rgba(255, 255, 255, 0.24);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
    flex-shrink: 0;
  }

  .m-rekap-period-row {
    display: flex;
    justify-content: center;
    gap: 0.38rem;
  }

  .m-rekap-period-pill {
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

  .m-rekap-period-pill.is-active {
    background: #ffffff;
    color: #0f172a;
    border-color: #ffffff;
    box-shadow: 0 3px 10px rgba(15, 23, 42, 0.14);
  }

  .m-rekap-scope-chip {
    width: 100%;
    border: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.65rem 0.9rem;
    border-radius: 13px;
    background: rgba(255, 255, 255, 0.95);
    color: #0f172a;
    font-family: var(--font-sans);
    font-size: 0.8rem;
    font-weight: 700;
    cursor: pointer;
    text-align: left;
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.08);
  }

  .m-rekap-float-card {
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

  .m-rekap-two-col {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .m-rekap-metric {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 0.22rem;
  }

  .m-metric-lbl {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .m-dot {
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

  .m-rekap-metric strong {
    font-size: clamp(0.82rem, 3.8vw, 0.98rem);
    font-weight: 800;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .m-rekap-vdiv {
    width: 1px;
    height: 36px;
    background: var(--border-subtle);
    flex-shrink: 0;
  }

  .m-rekap-selisih {
    border-top: 1px solid var(--border-subtle);
    padding-top: 0.72rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.14rem;
  }

  .m-rekap-selisih span {
    font-size: 0.73rem;
    color: var(--text-muted);
    font-weight: 600;
  }

  .m-rekap-selisih strong {
    font-size: clamp(1.05rem, 4.6vw, 1.24rem);
    font-weight: 800;
    letter-spacing: -0.015em;
  }

  .m-rekap-profit-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
  }

  .m-rekap-profit-card {
    padding: 0.8rem 0.85rem;
    border-radius: 16px;
    background: var(--bg-card);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    display: flex;
    flex-direction: column;
    gap: 0.18rem;
    min-width: 0;
  }

  .m-rp-lbl {
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--text-muted);
  }

  .m-rp-val {
    font-size: clamp(0.86rem, 3.9vw, 1.02rem);
    font-weight: 800;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-rekap-profit-card small {
    font-size: 0.65rem;
    color: var(--text-subtle);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-rekap-toggle {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: 0.24rem;
    border-radius: 999px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
  }

  .m-rekap-toggle-btn {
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

  .m-rekap-toggle-btn.is-active {
    background: var(--bg-surface);
    color: var(--primary);
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.1);
  }

  .m-rekap-body {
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

  .m-rekap-body-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .m-rekap-sec-title {
    font-size: 0.96rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .m-rekap-period-tag {
    font-size: 0.7rem;
    font-weight: 700;
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    background: rgba(56, 189, 248, 0.12);
    color: var(--primary);
  }

  .m-wondr-donut-box {
    position: relative;
    width: 184px;
    height: 184px;
    margin: 0.15rem auto;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .m-wondr-donut-svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .m-donut-arc {
    transition: stroke-width 0.18s ease;
  }

  .m-wondr-donut-center {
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

  .m-wondr-donut-center span {
    font-size: 0.66rem;
    color: var(--text-muted);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .m-wondr-donut-center strong {
    font-size: 0.82rem;
    font-weight: 800;
    color: var(--text-main);
    margin-top: 0.12rem;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-cat-list {
    display: flex;
    flex-direction: column;
  }

  .m-cat-row {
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

  .m-cat-row:last-child {
    border-bottom: none;
  }

  .m-cat-row.is-selected {
    background: rgba(56, 189, 248, 0.1);
  }

  .m-cat-icon {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .m-cat-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .m-cat-name {
    font-size: 0.78rem;
    color: var(--text-muted);
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-cat-amt {
    font-size: 0.92rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .m-cat-right {
    font-size: 0.84rem;
    font-weight: 800;
    color: var(--primary);
    flex-shrink: 0;
  }

  .m-rekap-audit-cta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.85rem 1rem;
    border-radius: 16px;
    background: rgba(56, 189, 248, 0.12);
    border: 1px solid rgba(56, 189, 248, 0.28);
    color: var(--primary);
    font-size: 0.82rem;
    font-weight: 800;
    text-decoration: none;
  }

  .m-rekening-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .m-rekening-controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .m-empty-box {
    padding: 1.5rem 1rem;
    text-align: center;
    border-radius: 14px;
    background: var(--bg-input);
    border: 1px dashed var(--border-subtle);
    color: var(--text-muted);
    font-size: 0.8rem;
  }

  /* ========================================================================= */
  /* DESKTOP GLACIER GLASSMORPHISM DASHBOARD (> 768px)                         */
  /* ========================================================================= */
  .glacier-dashboard {
    flex-direction: column;
    gap: 1.25rem;
    padding-bottom: 2.25rem;
    max-width: 1440px;
    margin: 0 auto;
    width: 100%;
  }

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

  .kpi-liquidity-split {
    display: flex;
    flex-direction: column;
    gap: 0.24rem;
    margin-top: 0.15rem;
    padding-top: 0.42rem;
    border-top: 1px solid var(--border-subtle);
  }

  .kpi-liq-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.72rem;
    color: var(--text-muted);
  }

  .kpi-liq-left {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    white-space: nowrap;
  }

  .kpi-liq-val {
    font-size: 0.76rem;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
  }

  :global([data-theme="light"]) .kpi-liq-dot.dot-cash {
    background: #10b981;
    box-shadow: none;
  }

  :global([data-theme="light"]) .kpi-liq-dot.dot-noncash {
    background: #0284c7;
    box-shadow: none;
  }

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
  }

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
    transition: stroke-width 0.2s ease;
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

  .prop-row:hover,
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

  .quick-tile > div {
    min-width: 0;
    flex: 1;
  }

  .quick-tile strong {
    display: block;
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-main);
    line-height: 1.25;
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
</style>
