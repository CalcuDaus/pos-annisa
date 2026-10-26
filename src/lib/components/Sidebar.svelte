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
    BarChart3
  } from "lucide-svelte";

  const menuSections = [
    {
      title: "Menu Utama",
      items: [
        { label: "Dashboard", href: "/", icon: LayoutDashboard },
        { label: "Laporan & Audit", href: "/reports", icon: BarChart3 },
      ]
    },
    {
      title: "Operasional Kasir",
      items: [
        { label: "Kasir POS", href: "/pos", icon: ShoppingCart, badge: "F1" },
        { label: "Tukar Saldo", href: "/exchanges", icon: ArrowLeftRight },
        { label: "Jasa Keuangan", href: "/sales-money", icon: Banknote },
        { label: "Transfer Antar Kas", href: "/transfers", icon: Send },
        { label: "Pengeluaran", href: "/expenses", icon: ReceiptText },
      ]
    },
    {
      title: "Piutang & Titipan",
      items: [
        { label: "Hutang Pelanggan", href: "/debts", icon: CreditCard },
        { label: "Titipan Uang", href: "/deposits", icon: PiggyBank },
      ]
    },
    {
      title: "Master Data",
      items: [
        { label: "Produk & Stok", href: "/products", icon: Package },
        { label: "Kategori Produk", href: "/categories", icon: Tags },
        { label: "Rekening & Kas", href: "/accounts", icon: Landmark },
        { label: "Data Pelanggan", href: "/customers", icon: Users },
      ]
    }
  ];
</script>

<aside class="sidebar">
  <div class="sidebar-header">
    <div class="logo-box">
      A
    </div>
    <div>
      <h2 style="font-size: 1.05rem; font-weight: 800; letter-spacing: -0.02em;">POS-ANNISA</h2>
      <p style="font-size: 0.68rem; color: var(--text-muted); font-weight: 600;">HYBRID POS & AGENT</p>
    </div>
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
    <div class="avatar-badge">
      AD
    </div>
    <div style="flex: 1; min-width: 0;">
      <p style="font-size: 0.85rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Admin Kasir</p>
      <span class="badge badge-success" style="font-size: 0.65rem; padding: 0.1rem 0.4rem;">ONLINE</span>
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
    align-items: center;
    gap: 0.75rem;
    background: var(--bg-surface);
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
</style>
