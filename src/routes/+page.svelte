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
    Coffee,
    ShoppingBag,
    Layers,
    Home,
    Plus,
    Settings,
    CreditCard
  } from "lucide-svelte";
  import { api } from "$lib/api";

  // State Management
  let loading = $state(true);
  let activeTab = $state<"income" | "outcome">("income");
  let selectedPeriod = $state<"today" | "7d" | "30d">("30d");
  let activeAccountIndex = $state(0);
  let selectedCategoryIndex = $state(1); // Default to 25% category

  // Accounts Data for Card Slider
  const accounts = [
    {
      id: 1,
      name: "Kas Toko (Laci Kasir)",
      type: "CASH",
      cardNumber: "5303 6084 2402 3649",
      balance: 8450000,
      targetLimit: 10000000,
      expiry: "09/28",
      color: "linear-gradient(135deg, #a14646 0%, #da6556 100%)"
    },
    {
      id: 2,
      name: "SeaBank Bisnis",
      type: "BANK DIGITAL",
      cardNumber: "4112 8820 9104 5518",
      balance: 6200000,
      targetLimit: 10000000,
      expiry: "12/27",
      color: "linear-gradient(135deg, #da6556 0%, #eb895b 100%)"
    },
    {
      id: 3,
      name: "BCA Operasional",
      type: "BANK",
      cardNumber: "8220 4409 1193 8472",
      balance: 3500000,
      targetLimit: 5000000,
      expiry: "05/29",
      color: "linear-gradient(135deg, #eb895b 0%, #fdb773 100%)"
    },
    {
      id: 4,
      name: "DANA Merchant",
      type: "E-WALLET",
      cardNumber: "0812 8890 2314 9021",
      balance: 1350000,
      targetLimit: 2000000,
      expiry: "11/26",
      color: "linear-gradient(135deg, #a14646 0%, #eb895b 100%)"
    }
  ];

  let currentCard = $derived(accounts[activeAccountIndex]);
  let totalBalance = $derived(accounts.reduce((acc, a) => acc + a.balance, 0));

  // Category Breakdown Data (Income vs Outcome)
  const breakdownData = {
    income: [
      { name: "Penjualan Toko (Ritel)", pct: 45, amount: 11250000, icon: ShoppingBag, color: "#da6556" },
      { name: "Jasa Tarik & Setor Tunai", pct: 25, amount: 4850000, icon: Coins, color: "#eb895b" }, // Highlighted 25% like screenshot
      { name: "Fee Pertukaran Saldo", pct: 18, amount: 3200000, icon: ArrowLeftRight, color: "#fdb773" },
      { name: "Pelunasan Hutang & Kasir", pct: 12, amount: 2150000, icon: Coffee, color: "#a14646" }
    ],
    outcome: [
      { name: "Belanja Stok Produk", pct: 50, amount: 6500000, icon: ShoppingBag, color: "#a14646" },
      { name: "Biaya Transfer Antar Bank", pct: 25, amount: 2100000, icon: ArrowLeftRight, color: "#da6556" }, // Highlighted 25%
      { name: "Operasional & Utilitas", pct: 15, amount: 1250000, icon: Receipt, color: "#eb895b" },
      { name: "Penarikan Titipan Pelanggan", pct: 10, amount: 850000, icon: PiggyBank, color: "#fdb773" }
    ]
  };

  let currentBreakdown = $derived(breakdownData[activeTab]);
  let selectedCategory = $derived(currentBreakdown[selectedCategoryIndex] || currentBreakdown[0]);

  // Weekly Cash Flow Bar Chart Data
  const weeklyData = [
    { day: "Sen", in: 3400000, out: 1200000, heightIn: 68, heightOut: 24 },
    { day: "Sel", in: 4100000, out: 1800000, heightIn: 82, heightOut: 36 },
    { day: "Rab", in: 2800000, out: 950000, heightIn: 56, heightOut: 19 },
    { day: "Kam", in: 3900000, out: 1500000, heightIn: 78, heightOut: 30 },
    { day: "Jum", in: 4800000, out: 2100000, heightIn: 95, heightOut: 42 },
    { day: "Sab", in: 5200000, out: 2400000, heightIn: 100, heightOut: 48 },
    { day: "Min", in: 3100000, out: 1100000, heightIn: 62, heightOut: 22 }
  ];

  let reconcileData = $state<any[]>([]);

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val);
  }

  async function loadData() {
    loading = true;
    try {
      const recRes = await api.api.v1.dashboard.reconcile.get();
      if (recRes.data?.success && recRes.data.data) {
        reconcileData = recRes.data.data;
      }
    } catch (e) {
      console.error("Failed to load dashboard data:", e);
    } finally {
      loading = false;
    }
  }

  function toggleIncomeOutcome() {
    activeTab = activeTab === "income" ? "outcome" : "income";
    selectedCategoryIndex = 1; // Default to the 25% slice
  }

  onMount(() => {
    loadData();
  });
</script>

<div class="dashboard-wrapper">
  <!-- TOP HEADER & CONTROLS -->
  <div class="header-bar">
    <div>
      <h1 class="page-title">Dashboard & Statistik Finansial</h1>
      <p class="page-subtitle">Pantauan likuiditas kas, analisis arus kas interaktif, dan mutasi akun.</p>
    </div>
    
    <div style="display: flex; gap: 0.85rem; align-items: center;">
      <button class="btn btn-outline neo-pill" onclick={loadData}>
        <RefreshCw size={15} /> Refresh
      </button>
      <a href="/pos" class="btn btn-primary neo-btn-primary">
        <ShoppingCart size={17} /> Buka Kasir POS
      </a>
    </div>
  </div>

  <!-- MAIN NEUMORPHIC 2-COLUMN GRID -->
  <div class="neo-main-grid">
    <!-- ============================================== -->
    <!-- LEFT PANEL: NEUMORPHIC ACCOUNT CARD & BALANCE -->
    <!-- ============================================== -->
    <div class="neo-card neo-card-panel">
      <!-- Top Title inside panel -->
      <div class="panel-header">
        <span class="panel-eyebrow">AKUN & LIKUIDITAS</span>
        <span class="badge badge-primary">{currentCard.type}</span>
      </div>

      <!-- 3D NEUMORPHIC EMBOSSED CARD (HRTBT STYLE) -->
      <div class="bank-card-container">
        <div class="bank-card">
          <!-- Top Row: Brand & EMV Chip -->
          <div class="card-top">
            <span class="card-brand">ANNISA <em>PAY</em></span>
            
            <!-- Etched Metallic EMV Chip -->
            <div class="emv-chip">
              <div class="chip-line horizontal"></div>
              <div class="chip-line vertical"></div>
              <div class="chip-center"></div>
            </div>
          </div>

          <!-- Account Name -->
          <div class="card-account-name">{currentCard.name}</div>

          <!-- Card Number -->
          <div class="card-number font-mono">{currentCard.cardNumber}</div>

          <!-- Bottom Row: Holographic Wave & Expiry/Logo -->
          <div class="card-bottom">
            <!-- Holographic Iridescent Wave Accent -->
            <div class="holographic-wave">
              <svg viewBox="0 0 100 45" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="holoGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#a14646" stop-opacity="0.9" />
                    <stop offset="35%" stop-color="#da6556" stop-opacity="0.85" />
                    <stop offset="70%" stop-color="#eb895b" stop-opacity="0.85" />
                    <stop offset="100%" stop-color="#fdb773" stop-opacity="0.9" />
                  </linearGradient>
                </defs>
                <path d="M0,25 C30,10 60,35 100,15 L100,45 L0,45 Z" fill="url(#holoGradient)" />
                <path d="M0,32 C40,20 70,38 100,28" fill="none" stroke="rgba(255,255,255,0.7)" stroke-width="1.2" />
              </svg>
            </div>

            <div class="card-details">
              <span class="card-label">EXP</span>
              <span class="card-expiry font-mono">{currentCard.expiry}</span>
              <!-- Interlocking circles logo -->
              <div class="interlock-logo">
                <span class="circle c1"></span>
                <span class="circle c2"></span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- PAGINATION DOTS (ACCOUNT SWITCHER) -->
      <div class="card-pagination">
        {#each accounts as acc, i}
          <button 
            type="button"
            class="dot-indicator" 
            class:active={activeAccountIndex === i}
            onclick={() => activeAccountIndex = i}
            title={acc.name}
            aria-label="Pilih akun {acc.name}"
          ></button>
        {/each}
      </div>

      <!-- BALANCE & CREDIT/TARGET LIMIT SECTION -->
      <div class="balance-section">
        <div class="balance-header">
          <div>
            <span class="balance-label">Total Saldo Kas & Bank</span>
            <h2 class="balance-amount font-mono">{formatRp(totalBalance)}</h2>
          </div>
          <div class="account-specific-balance">
            <span class="text-xs text-muted">Saldo Akun Ini:</span>
            <strong class="font-mono text-primary" style="font-size: 1.05rem;">{formatRp(currentCard.balance)}</strong>
          </div>
        </div>

        <!-- Neumorphic Sunken Groove Progress Bar -->
        <div class="neo-progress-container">
          <div class="neo-progress-bar">
            <div 
              class="neo-progress-fill" 
              style="width: {Math.min(100, Math.round((currentCard.balance / currentCard.targetLimit) * 100))}%;"
            ></div>
          </div>
          <div class="progress-labels font-mono">
            <span>Target Likuiditas:</span>
            <span>{formatRp(currentCard.balance)} / {formatRp(currentCard.targetLimit)} ({Math.round((currentCard.balance / currentCard.targetLimit) * 100)}%)</span>
          </div>
        </div>
      </div>
    </div>

    <!-- ============================================== -->
    <!-- RIGHT PANEL: NEUMORPHIC STATISTIC & 3D CHART  -->
    <!-- ============================================== -->
    <div class="neo-card neo-card-panel">
      <!-- Header bar with "Statistic" & Period pill -->
      <div class="stat-header">
        <div class="title-with-pill">
          <button class="icon-toggle-pill" aria-label="Toggle Navigation">
            <span class="pill-dot"></span>
            <Layers size={15} />
          </button>
          <h2 class="stat-title">Statistic</h2>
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

      <!-- 3D NEUMORPHIC CIRCULAR WHEEL / DONUT CHART -->
      <div class="wheel-chart-wrapper">
        <div class="wheel-container">
          <!-- Background Neumorphic Ring with Carved Wedges -->
          <svg class="wheel-svg" viewBox="0 0 280 280">
            <defs>
              <!-- Warm Peach Slice Gradient matching screenshot -->
              <linearGradient id="activeSliceGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#eb895b" />
                <stop offset="100%" stop-color="#da6556" />
              </linearGradient>

              <!-- Center Knob Red/Coral Gradient -->
              <radialGradient id="centerKnobGradient" cx="40%" cy="40%" r="65%">
                <stop offset="0%" stop-color="#da6556" />
                <stop offset="60%" stop-color="#a14646" />
                <stop offset="100%" stop-color="#802e2e" />
              </radialGradient>

              <!-- Slice Drop Shadow Filter -->
              <filter id="sliceShadow" x="-20%" y="-20%" width="150%" height="150%">
                <feDropShadow dx="3" dy="5" stdDeviation="6" flood-color="rgba(218, 101, 86, 0.45)" />
              </filter>
            </defs>

            <!-- Base Carved Track (Wedges) -->
            <!-- Wedge 1 (Top Right) -->
            <path 
              d="M 140 30 A 110 110 0 0 1 245 120 L 205 125 A 70 70 0 0 0 140 70 Z" 
              class="carved-wedge" 
            />

            <!-- Wedge 2 (Bottom Right) -->
            <path 
              d="M 245 135 A 110 110 0 0 1 180 240 L 165 200 A 70 70 0 0 0 205 138 Z" 
              class="carved-wedge" 
            />

            <!-- Wedge 3 (Top Left) -->
            <path 
              d="M 65 85 A 110 110 0 0 1 125 32 L 130 72 A 70 70 0 0 0 90 105 Z" 
              class="carved-wedge" 
            />

            <!-- Wedge 4 / ACTIVE HIGHLIGHTED 25% SLICE (Bottom Left - EXACTLY LIKE SCREENSHOT) -->
            <g class="active-slice-group" filter="url(#sliceShadow)">
              <!-- Sliced 3D embossed path -->
              <path 
                d="M 38 155 A 110 110 0 0 0 135 248 L 137 208 A 70 70 0 0 1 75 148 Z" 
                fill="url(#activeSliceGradient)"
                class="active-slice-path"
              />
              <!-- Stamped Text "25%" rotated along the slice -->
              <text 
                x="85" 
                y="195" 
                transform="rotate(-40, 85, 195)" 
                fill="#ffffff" 
                font-family="var(--font-sans)" 
                font-weight="800" 
                font-size="14" 
                letter-spacing="0.05em"
                text-anchor="middle"
              >
                {selectedCategory.pct}%
              </text>
            </g>

            <!-- Center Recessed Well -->
            <circle cx="140" cy="140" r="48" class="center-well" />
          </svg>

          <!-- INTERACTIVE 3D CENTER KNOB BUTTON -->
          <button 
            type="button" 
            class="center-knob-btn" 
            onclick={toggleIncomeOutcome}
            title="Klik untuk ganti Pemasukan / Pengeluaran"
            aria-label="Ganti Pemasukan atau Pengeluaran"
          >
            <!-- Circular Stamped Text -->
            <span class="circular-label">
              {activeTab === 'income' ? 'INCOME • MASUK' : 'OUTCOME • KELUAR'}
            </span>

            <!-- Inner Embossed Red/Coral Center -->
            <div class="inner-knob">
              {#if activeTab === 'income'}
                <ArrowUpRight size={22} class="knob-arrow" />
              {:else}
                <ArrowDownRight size={22} class="knob-arrow" />
              {/if}
            </div>
          </button>
        </div>
      </div>

      <!-- STATISTIC BREAKDOWN ITEM (RESTAURANTS 25% $1593 STYLE) -->
      <div class="breakdown-list">
        {#each currentBreakdown as item, idx}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div 
            class="stat-breakdown-card" 
            class:is-selected={selectedCategoryIndex === idx}
            onclick={() => selectedCategoryIndex = idx}
          >
            <!-- Left Icon -->
            <div class="breakdown-icon-wrap" style="color: {item.color};">
              <item.icon size={18} />
            </div>

            <!-- Middle Info -->
            <div class="breakdown-info">
              <strong class="category-name">{item.name}</strong>
              <span class="category-sub">Kontribusi Arus {activeTab === 'income' ? 'Masuk' : 'Keluar'}</span>
            </div>

            <!-- Right Percentage & Amount -->
            <div class="breakdown-val">
              <span class="pct-badge">{item.pct}%</span>
              <span class="amount-val font-mono">{formatRp(item.amount)}</span>
            </div>
          </div>
        {/each}
      </div>

      <!-- BOTTOM ACTION DOCK (4 TACTILE BUTTONS) -->
      <div class="neo-action-dock">
        <a href="/" class="dock-btn active" title="Dashboard">
          <Home size={18} />
        </a>
        <a href="/pos" class="dock-btn highlight" title="Kasir POS Baru">
          <Plus size={20} />
        </a>
        <a href="/transfers" class="dock-btn" title="Transfer & Mutasi">
          <CreditCard size={18} />
        </a>
        <a href="/categories" class="dock-btn" title="Pengaturan & Kategori">
          <Settings size={18} />
        </a>
      </div>
    </div>
  </div>

  <!-- ============================================== -->
  <!-- BOTTOM SECTION: WEEKLY CASH FLOW & RECONCILE   -->
  <!-- ============================================== -->
  <div class="grid grid-cols-2 gap-4">
    <!-- Weekly Cash Flow Bar Chart -->
    <div class="neo-card" style="padding: 1.5rem;">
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
              <!-- Outflow Bar -->
              <div 
                class="bar-pill bar-out" 
                style="height: {bar.heightOut}%;"
                title="Keluar: {formatRp(bar.out)}"
              ></div>
              <!-- Inflow Bar -->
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
    <div class="neo-card" style="padding: 1.5rem; display: flex; flex-direction: column; justify-content: space-between;">
      <div>
        <h3 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 0.25rem;">Aksi Cepat Likuiditas</h3>
        <p class="text-xs text-muted" style="margin-bottom: 1.25rem;">Akses instan fitur operasional kasir & pembukuan.</p>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
          <a href="/sales-money" class="btn btn-outline" style="padding: 1rem; flex-direction: column; gap: 0.4rem; text-align: center;">
            <Coins size={22} style="color: var(--palette-coral);" />
            <strong style="font-size: 0.85rem;">Tarik / Setor Tunai</strong>
            <span class="text-xs text-muted">Jasa Keuangan Ritel</span>
          </a>

          <a href="/exchanges" class="btn btn-outline" style="padding: 1rem; flex-direction: column; gap: 0.4rem; text-align: center;">
            <ArrowLeftRight size={22} style="color: var(--palette-peach);" />
            <strong style="font-size: 0.85rem;">Tukar Saldo</strong>
            <span class="text-xs text-muted">Tunai ⇄ Saldo Digital</span>
          </a>

          <a href="/transfers" class="btn btn-outline" style="padding: 1rem; flex-direction: column; gap: 0.4rem; text-align: center;">
            <CreditCard size={22} style="color: var(--palette-rust);" />
            <strong style="font-size: 0.85rem;">Transfer Bank</strong>
            <span class="text-xs text-muted">Relokasi Likuiditas</span>
          </a>

          <a href="/expenses" class="btn btn-outline" style="padding: 1rem; flex-direction: column; gap: 0.4rem; text-align: center;">
            <Receipt size={22} style="color: #ef4444;" />
            <strong style="font-size: 0.85rem;">Catat Pengeluaran</strong>
            <span class="text-xs text-muted">Biaya Operasional</span>
          </a>
        </div>
      </div>

      <div style="margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center;">
        <span class="text-xs text-muted">Butuh rekonsiliasi kas harian lengkap?</span>
        <a href="/reports" class="btn btn-outline btn-sm">Buka Laporan Rekonsiliasi &rarr;</a>
      </div>
    </div>
  </div>
</div>

<style>
  .dashboard-wrapper {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding-bottom: 2rem;
  }

  .header-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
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
    grid-template-columns: 1fr 1fr;
    gap: 1.5rem;
  }

  @media (max-width: 1024px) {
    .neo-main-grid {
      grid-template-columns: 1fr;
    }
  }

  .neo-card-panel {
    display: flex;
    flex-direction: column;
    padding: 1.75rem;
    border-radius: 28px;
  }

  .panel-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1.25rem;
  }

  .panel-eyebrow {
    font-size: 0.75rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--text-muted);
  }

  /* --- 3D EMBOSSED BANK CARD (HRTBT STYLE) --- */
  .bank-card-container {
    display: flex;
    justify-content: center;
    margin: 0.5rem 0 1.25rem 0;
  }

  .bank-card {
    position: relative;
    width: 100%;
    max-width: 330px;
    height: 200px;
    border-radius: 22px;
    background: var(--bg-surface);
    box-shadow: 
      6px 8px 20px rgba(0, 0, 0, 0.35),
      -4px -4px 12px rgba(255, 255, 255, 0.04);
    border: 1px solid var(--border-subtle);
    padding: 1.25rem 1.4rem;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
    user-select: none;
    transition: transform 0.3s ease, box-shadow 0.3s ease;
  }

  :global([data-theme="light"]) .bank-card {
    background: #ffffff;
    box-shadow: 
      6px 10px 24px rgba(161, 70, 70, 0.1),
      -4px -4px 14px rgba(255, 255, 255, 0.95);
  }

  .bank-card:hover {
    transform: translateY(-3px) scale(1.01);
  }

  .card-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .card-brand {
    font-size: 1.1rem;
    font-weight: 900;
    font-style: italic;
    letter-spacing: -0.03em;
    color: var(--text-main);
  }

  .card-brand em {
    color: var(--palette-coral);
    font-style: normal;
  }

  /* Metallic Etched EMV Chip */
  .emv-chip {
    width: 38px;
    height: 30px;
    background: linear-gradient(135deg, #d4af37 0%, #f3e5ab 50%, #aa820a 100%);
    border-radius: 6px;
    position: relative;
    border: 1px solid rgba(0, 0, 0, 0.2);
    box-shadow: inset 1px 1px 2px rgba(255, 255, 255, 0.6), 1px 1px 3px rgba(0,0,0,0.2);
  }

  .chip-line {
    position: absolute;
    background: rgba(0, 0, 0, 0.35);
  }
  .chip-line.horizontal {
    top: 50%;
    left: 0;
    right: 0;
    height: 1px;
  }
  .chip-line.vertical {
    left: 50%;
    top: 0;
    bottom: 0;
    width: 1px;
  }
  .chip-center {
    position: absolute;
    top: 7px;
    left: 11px;
    width: 14px;
    height: 14px;
    border: 1px solid rgba(0, 0, 0, 0.35);
    border-radius: 3px;
  }

  .card-account-name {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--text-muted);
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .card-number {
    font-size: 1.05rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--text-main);
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.15);
  }

  .card-bottom {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    position: relative;
  }

  .holographic-wave {
    position: absolute;
    left: -1.4rem;
    bottom: -1.25rem;
    width: 120px;
    height: 50px;
    pointer-events: none;
    opacity: 0.9;
  }

  .holographic-wave svg {
    width: 100%;
    height: 100%;
  }

  .card-details {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-left: auto;
  }

  .card-label {
    font-size: 0.6rem;
    font-weight: 700;
    color: var(--text-subtle);
  }

  .card-expiry {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--text-muted);
  }

  /* Interlocking Master Circles */
  .interlock-logo {
    display: flex;
    position: relative;
    width: 32px;
    height: 20px;
  }

  .circle {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    position: absolute;
    top: 0;
  }
  .circle.c1 {
    left: 0;
    background: rgba(218, 101, 86, 0.85);
  }
  .circle.c2 {
    right: 0;
    background: rgba(235, 137, 91, 0.85);
  }

  /* --- PAGINATION DOTS --- */
  .card-pagination {
    display: flex;
    justify-content: center;
    gap: 0.6rem;
    margin-bottom: 1.5rem;
  }

  .dot-indicator {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    border: none;
    background: var(--border-subtle);
    cursor: pointer;
    transition: all 0.25s cubic-bezier(0.34, 1.25, 0.64, 1);
    padding: 0;
  }

  .dot-indicator.active {
    width: 24px;
    border-radius: 999px;
    background: var(--palette-coral);
    box-shadow: 0 2px 6px var(--primary-glow);
  }

  /* --- BALANCE & PROGRESS --- */
  .balance-section {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    margin-top: auto;
  }

  .balance-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
  }

  .balance-label {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    color: var(--text-muted);
    letter-spacing: 0.05em;
  }

  .balance-amount {
    font-size: 1.75rem;
    font-weight: 800;
    color: var(--text-main);
    line-height: 1.1;
  }

  .neo-progress-container {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .neo-progress-bar {
    height: 10px;
    border-radius: 999px;
    background: var(--bg-input);
    box-shadow: var(--shadow-sunken);
    overflow: hidden;
    padding: 2px;
  }

  .neo-progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--primary-gradient);
    box-shadow: 0 1px 4px var(--primary-glow);
    transition: width 0.4s ease;
  }

  .progress-labels {
    display: flex;
    justify-content: space-between;
    font-size: 0.72rem;
    color: var(--text-muted);
  }

  /* --- STATISTIC PANEL & WHEEL CHART --- */
  .stat-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1.25rem;
  }

  .title-with-pill {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .icon-toggle-pill {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.65rem;
    border-radius: 999px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    color: var(--text-muted);
    cursor: pointer;
  }

  .pill-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--palette-coral);
  }

  .stat-title {
    font-size: 1.4rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .period-pill {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem 0.85rem;
    border-radius: 999px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    font-size: 0.8rem;
    color: var(--text-main);
  }

  .period-label {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 600;
  }

  .period-select {
    background: transparent;
    border: none;
    outline: none;
    color: var(--text-main);
    font-family: var(--font-sans);
    font-size: 0.8rem;
    font-weight: 700;
    cursor: pointer;
  }

  .period-chevron {
    color: var(--text-muted);
  }

  /* --- 3D WHEEL GAUGE CHART --- */
  .wheel-chart-wrapper {
    display: flex;
    justify-content: center;
    align-items: center;
    margin: 0.5rem 0 1.25rem 0;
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
    transform: rotate(0deg);
  }

  .carved-wedge {
    fill: var(--bg-surface);
    stroke: var(--border-subtle);
    stroke-width: 1.5;
    transition: all 0.3s ease;
  }

  :global([data-theme="light"]) .carved-wedge {
    fill: #ffffff;
  }

  .active-slice-path {
    cursor: pointer;
    transition: all 0.3s ease;
  }
  .active-slice-path:hover {
    filter: brightness(1.08);
  }

  .center-well {
    fill: var(--bg-surface);
    stroke: var(--border-subtle);
    stroke-width: 1.5;
  }

  /* Center Embossed Knob Switch */
  .center-knob-btn {
    position: absolute;
    width: 82px;
    height: 82px;
    border-radius: 50%;
    background: var(--bg-surface);
    border: none;
    outline: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 
      inset 2px 2px 4px rgba(255, 255, 255, 0.08),
      3px 4px 10px rgba(0, 0, 0, 0.4);
    transition: transform 0.2s cubic-bezier(0.34, 1.25, 0.64, 1);
  }

  :global([data-theme="light"]) .center-knob-btn {
    background: #ffffff;
    box-shadow: 
      inset 2px 2px 4px rgba(255, 255, 255, 0.9),
      3px 4px 10px rgba(161, 70, 70, 0.15);
  }

  .center-knob-btn:active {
    transform: scale(0.94);
  }

  .circular-label {
    position: absolute;
    top: 5px;
    font-size: 6.5px;
    font-weight: 800;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    text-transform: uppercase;
    text-align: center;
  }

  .inner-knob {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 35%, #eb895b 0%, #da6556 50%, #a14646 100%);
    box-shadow: 
      0 3px 8px rgba(161, 70, 70, 0.5),
      inset 1px 1px 2px rgba(255, 255, 255, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #ffffff;
    transition: transform 0.25s ease;
  }

  .center-knob-btn:hover .inner-knob {
    transform: scale(1.06);
  }

  .knob-arrow {
    display: block;
    transition: transform 0.25s ease;
  }

  /* --- STATISTIC BREAKDOWN CARDS (RESTAURANTS STYLE) --- */
  .breakdown-list {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    margin-bottom: 1.25rem;
  }

  .stat-breakdown-card {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 0.75rem 1rem;
    border-radius: 16px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    cursor: pointer;
    transition: all 0.2s cubic-bezier(0.34, 1.25, 0.64, 1);
  }

  :global([data-theme="light"]) .stat-breakdown-card {
    background: #ffffff;
  }

  .stat-breakdown-card:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-raised-hover);
    border-color: var(--palette-coral);
  }

  .stat-breakdown-card.is-selected {
    border-color: var(--palette-coral);
    background: linear-gradient(90deg, rgba(218, 101, 86, 0.12), rgba(235, 137, 91, 0.05));
    box-shadow: var(--shadow-raised-hover);
  }

  .breakdown-icon-wrap {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: var(--bg-input);
    box-shadow: var(--shadow-sunken);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .breakdown-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .category-name {
    font-size: 0.86rem;
    color: var(--text-main);
    font-weight: 700;
  }

  .category-sub {
    font-size: 0.7rem;
    color: var(--text-muted);
  }

  .breakdown-val {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }

  .pct-badge {
    font-size: 0.75rem;
    font-weight: 800;
    color: var(--palette-coral);
  }

  .amount-val {
    font-size: 0.95rem;
    font-weight: 800;
    color: var(--text-main);
  }

  /* --- BOTTOM DOCK (4 TACTILE BUTTONS) --- */
  .neo-action-dock {
    display: flex;
    justify-content: center;
    gap: 1.25rem;
    padding-top: 0.5rem;
  }

  .dock-btn {
    width: 44px;
    height: 44px;
    border-radius: 14px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    text-decoration: none;
    transition: all 0.2s cubic-bezier(0.34, 1.25, 0.64, 1);
  }

  :global([data-theme="light"]) .dock-btn {
    background: #ffffff;
  }

  .dock-btn:hover {
    color: var(--palette-coral);
    transform: translateY(-2px);
    box-shadow: var(--shadow-raised-hover);
  }

  .dock-btn:active {
    transform: scale(0.95);
    box-shadow: var(--shadow-sunken);
  }

  .dock-btn.active {
    color: var(--palette-coral);
    border-color: rgba(218, 101, 86, 0.4);
    box-shadow: var(--shadow-raised-hover);
  }

  .dock-btn.highlight {
    background: var(--primary-gradient);
    color: #ffffff;
    box-shadow: 0 4px 12px rgba(218, 101, 86, 0.4);
    border-color: rgba(255, 255, 255, 0.2);
  }

  /* --- WEEKLY BAR CHART STYLES --- */
  .bar-chart-container {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    height: 160px;
    padding-top: 1rem;
  }

  .bar-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    flex: 1;
  }

  .track-sunken {
    position: relative;
    width: 24px;
    height: 120px;
    border-radius: 999px;
    background: var(--bg-input);
    box-shadow: var(--shadow-sunken);
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 3px;
    overflow: hidden;
  }

  .bar-pill {
    position: absolute;
    bottom: 3px;
    width: 18px;
    border-radius: 999px;
    transition: height 0.4s ease;
  }

  .bar-in {
    background: var(--primary-gradient);
    box-shadow: 0 -2px 6px rgba(218, 101, 86, 0.4);
    z-index: 2;
    opacity: 0.95;
  }

  .bar-out {
    background: var(--palette-rust);
    z-index: 1;
    opacity: 0.6;
  }

  .day-label {
    font-size: 0.72rem;
    color: var(--text-muted);
    font-weight: 700;
  }
</style>
