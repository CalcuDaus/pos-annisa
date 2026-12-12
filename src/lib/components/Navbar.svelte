<script lang="ts">
  import { onMount } from "svelte";
  import { Wallet, Store, LogOut, ShieldCheck, Crown, CreditCard, Building2, User as UserIcon, Menu, Sparkles } from "lucide-svelte";
  import { api } from "$lib/api";
  import ThemeToggle from "$lib/components/ThemeToggle.svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  let totalBalance = $state("Memuat...");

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
    <!-- Quick AI Chat Button -->
    <button
      type="button"
      class="ai-nav-btn"
      onclick={() => ui.toggleAiDrawer()}
      title="Buka Chat AI Kasir & Laporan (Ctrl+K)"
    >
      <Sparkles size={15} />
      <span class="ai-nav-text">Chat AI</span>
    </button>

    <!-- Live Total Money Display -->
    <div class="balance-card">
      <Wallet size={16} style="color: var(--palette-coral);" />
      <div>
        <span class="balance-kicker">TOTAL KAS ({branch.activeBranchId === 'all' ? 'SEMUA' : branch.activeBranchName.split(' ')[0]}):</span>
        <strong class="balance-amount">{totalBalance}</strong>
      </div>
    </div>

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
    gap: 0.6rem;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    padding: 0.35rem 0.75rem;
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-raised);
    transition: all 0.2s ease;
  }

  .branch-card-control:hover {
    border-color: var(--palette-coral);
  }

  .branch-icon-box {
    width: 30px;
    height: 30px;
    border-radius: var(--radius-sm);
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.2), rgba(235, 137, 91, 0.15));
    color: var(--palette-coral);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .branch-content {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .branch-kicker {
    font-size: 0.62rem;
    font-weight: 800;
    color: var(--text-muted);
    letter-spacing: 0.05em;
    line-height: 1.1;
  }

  .branch-dropdown {
    background: transparent;
    border: none;
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--text-main);
    cursor: pointer;
    outline: none;
    padding: 0.15rem 0;
    font-family: inherit;
  }

  .branch-dropdown option {
    background: var(--bg-surface);
    color: var(--text-main);
  }

  .branch-name-text {
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
  }

  .balance-card {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.12), rgba(235, 137, 91, 0.08));
    border: 1px solid rgba(218, 101, 86, 0.3);
    padding: 0.45rem 0.95rem;
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-raised);
  }

  .balance-kicker {
    font-size: 0.65rem;
    color: var(--text-muted);
    display: block;
    line-height: 1;
    font-weight: 700;
    letter-spacing: 0.05em;
  }

  .balance-amount {
    font-size: 0.95rem;
    font-family: var(--font-mono);
    color: var(--palette-coral);
  }

  .ai-nav-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.46rem 0.85rem;
    border-radius: var(--radius-md);
    border: 1px solid rgba(218, 101, 86, 0.35);
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.2), rgba(235, 137, 91, 0.14));
    color: var(--palette-coral);
    font-size: 0.8rem;
    font-weight: 800;
    cursor: pointer;
    box-shadow: var(--shadow-raised);
    transition: all 0.2s ease;
  }

  .ai-nav-btn:hover {
    background: linear-gradient(135deg, #da6556, #eb895b);
    color: #fff;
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
    background: linear-gradient(135deg, var(--palette-coral), var(--palette-peach));
    color: #fff;
    font-size: 0.75rem;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 2px 6px rgba(218, 101, 86, 0.3);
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
    background: rgba(235, 137, 91, 0.2);
    color: #d97706;
    border: 1px solid rgba(235, 137, 91, 0.4);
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

  .navbar-left {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
  }

  .navbar-right {
    display: flex;
    align-items: center;
    gap: 0.75rem;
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
  }

  @media (max-width: 768px) {
    .logout-text, .balance-kicker, .user-fullname, .ai-nav-text {
      display: none;
    }
    .balance-card {
      padding: 0.35rem 0.65rem;
    }
    .balance-amount {
      font-size: 0.85rem;
    }
    .branch-card-control, .branch-card-locked {
      padding: 0.25rem 0.5rem;
    }
  }

  @media (max-width: 580px) {
    .branch-kicker {
      display: none;
    }
    .branch-icon-box {
      width: 26px;
      height: 26px;
    }
    .branch-dropdown {
      font-size: 0.78rem;
    }
    .branch-name-text {
      font-size: 0.78rem;
    }
    .user-pill {
      padding: 0.25rem;
    }
    .logout-btn {
      padding: 0.45rem;
    }
  }
</style>

