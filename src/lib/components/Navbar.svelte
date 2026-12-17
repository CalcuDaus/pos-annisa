<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { Wallet, Store, LogOut, ShieldCheck, Crown, CreditCard, Menu, Sparkles, RefreshCw } from "lucide-svelte";
  import { api } from "$lib/api";
  import ThemeToggle from "$lib/components/ThemeToggle.svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  let totalBalance = $state("Memuat...");
  let isAiPage = $derived(page.url.pathname === "/ai-assistant");
  let isHistoryPage = $derived(page.url.pathname === "/history");

  async function loadBalance() {
    try {
      const queryParam = branch.activeBranchId ? { branchId: branch.activeBranchId } : undefined;
      const res = await (api.api.v1.dashboard.balance as any).get({ query: queryParam });
      if (res.data && res.data.success && res.data.data) {
        totalBalance = new Intl.NumberFormat("id-ID", {
          style: "currency",
          currency: "IDR",
          maximumFractionDigits: 0
        }).format(res.data.data.totalMoney);
      }
    } catch {
      if (totalBalance === "Memuat...") {
        totalBalance = "Rp 0";
      }
    }
  }

  $effect(() => {
    // Re-fetch balance immediately when activeBranchId changes OR when any AI/manual transaction mutates data
    const _ = branch.activeBranchId;
    const _v = ui.dataVersion;
    loadBalance();
  });

  onMount(() => {
    loadBalance();
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      loadBalance();
    }, 30000);
    const onVisibility = () => {
      if (!document.hidden) loadBalance();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  });
</script>

<header class="navbar">
  <!-- Left: Hamburger Drawer Toggle + Branch Context -->
  <div class="navbar-left">
    <button 
      type="button" 
      class="sidebar-toggle-btn" 
      onclick={() => ui.toggleSidebar()}
      aria-label="Buka Menu Navigasi"
      title="Buka Menu"
    >
      <Menu size={20} />
    </button>

    {#if auth.isOwner}
      <div class="branch-card-control">
        <div class="branch-icon-box">
          <Store size={16} />
        </div>
        <div class="branch-content">
          <span class="branch-kicker">PILIH CABANG (OWNER):</span>
          <select 
            class="branch-dropdown"
            value={branch.selectedBranchId}
            onchange={(e) => branch.switchBranch((e.target as HTMLSelectElement).value)}
          >
            <option value="all">Semua Cabang (Konsolidasi)</option>
            {#each branch.branches as b}
              <option value={b.id}>{b.name}</option>
            {/each}
          </select>
        </div>
      </div>
    {:else}
      <div class="branch-card-locked">
        <div class="branch-icon-box">
          <Store size={16} />
        </div>
        <div class="branch-content">
          <span class="branch-kicker">CABANG PENUGASAN:</span>
          <strong class="branch-name-text">{branch.activeBranchName}</strong>
        </div>
      </div>
    {/if}
  </div>

  <!-- Right: Metrics & User Profile & Actions -->
  <div class="navbar-right">
    <!-- Quick AI Chat Button (Desktop/Tablet) -->
    <button
      type="button"
      class="ai-nav-btn"
      class:ai-nav-active={isAiPage || ui.isAiDrawerOpen}
      onclick={() => {
        if (isAiPage) {
          goto("/");
        } else {
          ui.toggleAiDrawer();
        }
      }}
      title={isAiPage ? "Sedang di Mode AI (Klik untuk ke Dashboard)" : "Buka Chat AI Kasir & Laporan (Ctrl+K)"}
      aria-label="Mode Chat AI"
    >
      <Sparkles size={15} />
      <span class="ai-nav-text">Chat AI</span>
    </button>

    <!-- Live Total Money Display -->
    <div class="balance-card">
      <Wallet size={15} class="balance-icon" style="color: var(--palette-coral); flex-shrink: 0;" />
      <div class="balance-text-wrap">
        <span class="balance-kicker">TOTAL KAS ({branch.activeBranchId === 'all' ? 'SEMUA' : branch.activeBranchName.split(' ')[0]}):</span>
        <strong class="balance-amount">{totalBalance}</strong>
      </div>
    </div>

    <!-- Refresh Button on Riwayat Page -->
    {#if isHistoryPage}
      <button
        type="button"
        class="nav-refresh-btn"
        onclick={() => ui.notifyDataChanged()}
        disabled={ui.isRefreshing}
        title="Segarkan Riwayat Transaksi"
        aria-label="Segarkan Riwayat Transaksi"
      >
        <RefreshCw size={16} class={ui.isRefreshing ? "nav-spin" : ""} />
      </button>
    {/if}

    <!-- Theme Toggle Switch -->
    <ThemeToggle />

    <!-- User Profile Pill & Role -->
    {#if auth.user}
      <div class="user-pill">
        <div class="user-avatar-mini">
          {auth.user.name.slice(0, 2).toUpperCase()}
        </div>
        <div class="user-info-text">
          <span class="user-fullname">{auth.user.name}</span>
          <div style="display: flex; align-items: center; gap: 0.35rem;">
            {#if auth.isOwner}
              <span class="role-tag role-tag-owner">
                <Crown size={12} strokeWidth={2.4} />
                <span>OWNER</span>
              </span>
            {:else if auth.isAdmin}
              <span class="role-tag role-tag-admin">
                <ShieldCheck size={12} strokeWidth={2.4} />
                <span>ADMIN</span>
              </span>
            {:else}
              <span class="role-tag role-tag-kasir">
                <CreditCard size={12} strokeWidth={2.4} />
                <span>KASIR</span>
              </span>
            {/if}
          </div>
        </div>
      </div>

      <!-- Logout Button -->
      <button 
        type="button"
        class="logout-btn" 
        title="Keluar / Ganti Akun"
        onclick={() => auth.logout()}
      >
        <LogOut size={16} />
        <span class="logout-text">Keluar</span>
      </button>
    {/if}
  </div>
</header>

<style>
  .branch-card-control, .branch-card-locked {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    padding: 0.3rem 0.65rem;
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-raised);
    transition: all 0.2s ease;
    min-width: 0;
    max-width: 245px;
    flex: 0 1 auto;
  }

  .branch-card-control:hover {
    border-color: var(--palette-coral);
  }

  .branch-icon-box {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: rgba(56, 189, 248, 0.13);
    color: var(--primary);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .branch-content {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
    overflow: hidden;
  }

  .branch-kicker {
    font-size: 0.6rem;
    font-weight: 800;
    color: var(--text-muted);
    letter-spacing: 0.05em;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .branch-dropdown {
    background: transparent;
    border: none;
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-main);
    cursor: pointer;
    outline: none;
    padding: 0.1rem 0;
    font-family: inherit;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
  }

  .branch-dropdown option {
    background: var(--bg-surface);
    color: var(--text-main);
  }

  .branch-name-text {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .balance-card {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: rgba(56, 189, 248, 0.09);
    border: 1px solid rgba(56, 189, 248, 0.24);
    padding: 0.38rem 0.78rem;
    border-radius: var(--radius-md);
    flex-shrink: 0;
  }

  .balance-text-wrap {
    display: flex;
    flex-direction: column;
    line-height: 1.15;
  }

  .balance-kicker {
    font-size: 0.6rem;
    color: var(--text-muted);
    display: block;
    line-height: 1;
    font-weight: 700;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }

  .balance-amount {
    font-size: 0.9rem;
    font-family: var(--font-mono);
    color: var(--palette-coral);
    white-space: nowrap;
  }

  .ai-nav-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    padding: 0.44rem 0.82rem;
    border-radius: var(--radius-md);
    border: 1px solid rgba(56, 189, 248, 0.3);
    background: rgba(56, 189, 248, 0.12);
    color: var(--primary);
    font-size: 0.78rem;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.2s ease;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .ai-nav-btn:hover,
  .ai-nav-btn.ai-nav-active {
    background: var(--primary-gradient);
    color: #fff;
    border-color: transparent;
    transform: translateY(-1px);
  }

  .user-pill {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    padding: 0.35rem 0.75rem;
    border-radius: 999px;
    box-shadow: var(--shadow-raised);
  }

  .user-avatar-mini {
    width: 28px;
    height: 28px;
    border-radius: 999px;
    background: var(--primary-gradient);
    color: #fff;
    font-size: 0.75rem;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .user-info-text {
    display: flex;
    flex-direction: column;
    line-height: 1.15;
  }

  .user-fullname {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--text-main);
  }

  .role-tag {
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    padding: 0.15rem 0.45rem;
    border-radius: 4px;
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .role-tag-owner {
    background: rgba(56, 189, 248, 0.14);
    color: var(--primary);
    border: 1px solid rgba(56, 189, 248, 0.28);
  }

  .role-tag-admin {
    background: rgba(16, 185, 129, 0.15);
    color: #059669;
    border: 1px solid rgba(16, 185, 129, 0.3);
  }

  .role-tag-kasir {
    background: rgba(59, 130, 246, 0.15);
    color: #2563eb;
    border: 1px solid rgba(59, 130, 246, 0.3);
  }

  .logout-btn {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.5rem 0.85rem;
    border-radius: var(--radius-md);
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    color: var(--danger, #ef4444);
    font-size: 0.8rem;
    font-weight: 700;
    cursor: pointer;
    box-shadow: var(--shadow-raised);
    transition: all 0.2s ease;
  }

  .logout-btn:hover {
    background: rgba(239, 68, 68, 0.1);
    border-color: rgba(239, 68, 68, 0.3);
    transform: translateY(-1px);
  }

  .nav-refresh-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border-radius: 10px;
    background: rgba(56, 189, 248, 0.08);
    border: 1px solid rgba(186, 230, 253, 0.2);
    color: var(--primary);
    cursor: pointer;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
    transition: all 0.2s ease;
    flex-shrink: 0;
  }

  .nav-refresh-btn:hover:not(:disabled) {
    background: rgba(56, 189, 248, 0.16);
    border-color: rgba(56, 189, 248, 0.42);
    transform: translateY(-1px);
  }

  .nav-refresh-btn:disabled {
    opacity: 0.7;
    cursor: default;
  }

  :global(.nav-spin) {
    animation: navSpin 0.85s linear infinite;
  }

  @keyframes navSpin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .navbar-left {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
    flex: 1 1 auto;
    overflow: hidden;
  }

  .navbar-right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  .sidebar-toggle-btn {
    display: none;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-sm);
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    color: var(--text-main);
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: var(--shadow-raised);
    transition: all 0.15s ease;
    flex-shrink: 0;
  }

  .sidebar-toggle-btn:hover {
    color: var(--palette-coral);
    border-color: var(--palette-coral);
    transform: translateY(-1px);
  }

  @media (max-width: 1024px) {
    .sidebar-toggle-btn {
      display: flex;
    }

    .branch-card-control, .branch-card-locked {
      max-width: 215px;
    }
  }

  /* Tablet & Landscape Phones (e.g. Pixel 6 Pro 892x412) */
  @media (max-width: 960px), (max-height: 520px) {
    .branch-kicker, .balance-kicker, .logout-text {
      display: none;
    }

    .branch-card-control, .branch-card-locked {
      max-width: 190px;
      padding: 0.26rem 0.55rem;
      gap: 0.4rem;
    }

    .branch-icon-box {
      width: 24px;
      height: 24px;
    }

    .branch-dropdown, .branch-name-text {
      font-size: 0.78rem;
    }

    .balance-card {
      padding: 0.34rem 0.65rem;
      gap: 0.38rem;
    }

    .balance-amount {
      font-size: 0.82rem;
    }

    .ai-nav-btn {
      padding: 0.4rem 0.65rem;
      font-size: 0.74rem;
    }

    .user-pill {
      padding: 0.24rem 0.55rem 0.24rem 0.3rem;
      gap: 0.4rem;
    }

    .user-fullname {
      font-size: 0.74rem;
    }

    .logout-btn {
      width: 36px;
      height: 36px;
      padding: 0;
      justify-content: center;
    }
  }

  @media (max-width: 780px) {
    .user-info-text, .ai-nav-text {
      display: none;
    }

    .ai-nav-btn {
      width: 36px;
      height: 36px;
      padding: 0;
    }

    .user-pill {
      padding: 0.2rem;
    }
  }

  /* Portrait & Mobile Phones (<= 768px — clean Wondr/Jago top bar, bottom nav holds menu, Riwayat & AI) */
  @media (max-width: 768px) {
    .sidebar-toggle-btn,
    .ai-nav-btn,
    .balance-card,
    .user-pill {
      display: none !important;
    }

    .navbar-left {
      gap: 0.45rem;
    }

    .navbar-right {
      gap: 0.4rem;
    }

    .branch-icon-box {
      display: flex;
      width: 26px;
      height: 26px;
    }

    .branch-card-control, .branch-card-locked {
      flex: 0 1 auto;
      max-width: 245px;
      padding: 0.28rem 0.65rem;
      height: 38px;
      border-radius: 999px;
      box-shadow: none;
    }

    .branch-dropdown, .branch-name-text {
      font-size: 0.8rem;
      font-weight: 700;
    }

    .logout-btn {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      box-shadow: none;
    }
  }
</style>

