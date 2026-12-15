<script lang="ts">
  import { page } from "$app/state";
  import { 
    LayoutDashboard,
    Landmark, 
    ShoppingCart, 
    ArrowLeftRight, 
    Banknote, 
    Send, 
    Package, 
    Tags, 
    Users, 
    CreditCard, 
    PiggyBank, 
    ReceiptText, 
    BarChart3,
    Store,
    Crown,
    ShieldCheck,
    X,
    Settings,
    Sparkles,
    History
  } from "lucide-svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  interface MenuItem {
    label: string;
    href: string;
    icon: any;
    badge?: string;
  }

  interface MenuSection {
    title: string;
    items: MenuItem[];
  }

  let menuSections = $derived.by((): MenuSection[] => {
    const role = auth.user?.role || "kasir";

    // 1. Menu Utama
    const mainItems: MenuItem[] = [
      { label: "Dashboard", href: "/", icon: LayoutDashboard },
      { label: "Asisten AI Kasir", href: "/ai-assistant", icon: Sparkles, badge: "AI" }
    ];
    if (role === "owner" || role === "admin") {
      mainItems.push({ label: "Laporan & Audit", href: "/reports", icon: BarChart3 });
    }
    if (role === "owner") {
      mainItems.push({ label: "Kelola Cabang", href: "/branches", icon: Store });
    }

    // 2. Operasional Kasir
    const operationalItems: MenuItem[] = [
      { label: "Kasir POS", href: "/pos", icon: ShoppingCart, badge: "F1" },
      { label: "Riwayat Transaksi", href: "/history", icon: History },
      { label: "Tukar Saldo & Jasa Agen", href: "/exchanges", icon: ArrowLeftRight },
      { label: "Transfer Kas", href: "/transfers", icon: Send },
      { label: "Pengeluaran", href: "/expenses", icon: ReceiptText },
    ];

    // 3. Piutang & Titipan
    const debtItems: MenuItem[] = [
      { label: "Hutang Pelanggan", href: "/debts", icon: CreditCard },
      { label: "Titipan Uang", href: "/deposits", icon: PiggyBank },
    ];

    const sections: MenuSection[] = [
      { title: "Menu Utama", items: mainItems },
      { title: "Operasional Kasir", items: operationalItems },
      { title: "Piutang & Titipan", items: debtItems },
    ];

    // 4. Master Data (Khusus Admin & Owner)
    if (role === "owner" || role === "admin") {
      sections.push({
        title: "Master Data",
        items: [
          { label: "Produk & Stok", href: "/products", icon: Package },
          { label: "Kategori Produk", href: "/categories", icon: Tags },
          { label: "Rekening & Kas", href: "/accounts", icon: Landmark },
          { label: "Data Pelanggan", href: "/customers", icon: Users },
        ]
      });
    }

    return sections;
  });
</script>

<aside class="sidebar" class:sidebar-open={ui.isSidebarOpen}>
  <div class="sidebar-header">
    <div class="logo-box">
      A
    </div>
    <div style="flex: 1; min-width: 0;">
      <h2 style="font-size: 1.05rem; font-weight: 800; letter-spacing: -0.02em;">POS-ANNISA</h2>
      <p style="font-size: 0.68rem; color: var(--text-muted); font-weight: 600;">MULTI CABANG & ROLE</p>
    </div>
    <button 
      type="button" 
      class="sidebar-close-btn" 
      onclick={() => ui.closeSidebar()}
      aria-label="Tutup Menu Navigasi"
    >
      <X size={18} />
    </button>
  </div>

  <nav class="sidebar-nav">
    {#each menuSections as section, idx}
      <div class="nav-section">
        <div class="nav-section-title">{section.title}</div>
        <div class="nav-section-items">
          {#each section.items as item}
            {@const isActive = page.url.pathname === item.href}
            <a 
              href={item.href} 
              class="nav-link {isActive ? 'nav-active' : ''}"
              onclick={() => ui.closeSidebar()}
            >
              <item.icon size={18} class="nav-icon" />
              <span style="flex: 1;">{item.label}</span>
              {#if item.badge}
                <span class="badge badge-primary">{item.badge}</span>
              {/if}
            </a>
          {/each}
        </div>
      </div>
      {#if idx < menuSections.length - 1}
        <div class="nav-divider"></div>
      {/if}
    {/each}
  </nav>

  <div class="sidebar-footer">
    <!-- Settings Link -->
    <a 
      href="/settings" 
      class="settings-link {page.url.pathname === '/settings' ? 'settings-active' : ''}"
      onclick={() => ui.closeSidebar()}
    >
      <Settings size={18} />
      <span>Pengaturan</span>
    </a>

    <div class="user-info">
      <div class="avatar-badge">
        {auth.user?.name ? auth.user.name.slice(0, 2).toUpperCase() : "US"}
      </div>
      <div style="flex: 1; min-width: 0;">
        <p style="font-size: 0.82rem; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text-main);">
          {auth.user?.name || "Pengguna"}
        </p>
        <div style="display: flex; align-items: center; gap: 0.35rem; margin-top: 0.2rem; flex-wrap: wrap;">
          {#if auth.isOwner}
            <span class="badge" style="background: rgba(235, 137, 91, 0.2); color: #d97706; font-size: 0.62rem; padding: 0.12rem 0.4rem; font-weight: 800; border-radius: 4px; display: inline-flex; align-items: center; gap: 0.25rem;">
              <Crown size={11} strokeWidth={2.4} /> OWNER
            </span>
          {:else if auth.isAdmin}
            <span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #059669; font-size: 0.62rem; padding: 0.12rem 0.4rem; font-weight: 800; border-radius: 4px; display: inline-flex; align-items: center; gap: 0.25rem;">
              <ShieldCheck size={11} strokeWidth={2.4} /> ADMIN
            </span>
          {:else}
            <span class="badge" style="background: rgba(59, 130, 246, 0.2); color: #2563eb; font-size: 0.62rem; padding: 0.12rem 0.4rem; font-weight: 800; border-radius: 4px; display: inline-flex; align-items: center; gap: 0.25rem;">
              <CreditCard size={11} strokeWidth={2.4} /> KASIR
            </span>
          {/if}
          <span style="font-size: 0.65rem; color: var(--text-muted); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100px;">
            {branch.activeBranchId === 'all' ? 'Semua Cabang' : branch.activeBranchName}
          </span>
        </div>
      </div>
    </div>
  </div>
</aside>

<style>
  .sidebar-header {
    padding: 1.25rem 1.5rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    border-bottom: 1px solid var(--border-subtle);
  }

  .logo-box {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: linear-gradient(135deg, #a14646 0%, #da6556 50%, #eb895b 100%); box-shadow: 0 4px 12px rgba(218, 101, 86, 0.35);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 800;
    font-size: 1.2rem;
    color: #fff;
    box-shadow: 0 4px 12px rgba(59, 130, 246, 0.3);
  }

  .sidebar-nav {
    padding: 0.75rem 0.65rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    flex: 1;
    overflow-y: auto;
  }

  .nav-section {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .nav-section-title {
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--text-subtle);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    padding: 0.5rem 0.75rem 0.25rem 0.75rem;
  }

  .nav-section-items {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .nav-divider {
    height: 1px;
    background: var(--border-subtle);
    margin: 0.25rem 0.5rem;
  }

  .nav-link {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0.85rem;
    border-radius: var(--radius-md);
    color: var(--text-muted);
    text-decoration: none;
    font-size: 0.86rem;
    font-weight: 600;
    transition: all 0.15s ease;
  }

  .nav-link:hover {
    background: var(--bg-card-hover);
    color: var(--text-main);
  }

  .nav-active {
    background: linear-gradient(90deg, rgba(218, 101, 86, 0.2), rgba(235, 137, 91, 0.08));
    color: var(--primary);
    border: 1px solid rgba(218, 101, 86, 0.35);
    box-shadow: var(--shadow-raised);
    transform: translateX(3px);
  }

  .sidebar-footer {
    padding: 1rem 1.25rem;
    border-top: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    background: var(--bg-surface);
  }

  .settings-link {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    padding: 0.65rem 0.85rem;
    border-radius: var(--radius-md);
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    color: var(--text-main);
    font-size: 0.85rem;
    font-weight: 600;
    text-decoration: none;
    transition: all 0.2s ease;
  }

  .settings-link:hover {
    background: var(--bg-card-hover);
    border-color: var(--palette-coral);
    color: var(--palette-coral);
  }

  .settings-link.settings-active {
    background: linear-gradient(90deg, rgba(218, 101, 86, 0.15), rgba(235, 137, 91, 0.08));
    color: var(--palette-coral);
    border-color: var(--palette-coral);
    box-shadow: var(--shadow-sm);
  }

  .user-info {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .avatar-badge {
    width: 34px;
    height: 34px;
    border-radius: 999px;
    background: var(--bg-input);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 700;
    font-size: 0.85rem;
    border: 1px solid var(--border-subtle);
  }

  .sidebar-close-btn {
    display: none;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    color: var(--text-muted);
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .sidebar-close-btn:hover {
    color: var(--palette-coral);
    border-color: var(--palette-coral);
  }

  @media (max-width: 1024px) {
    .sidebar-close-btn {
      display: flex;
    }
  }
</style>
