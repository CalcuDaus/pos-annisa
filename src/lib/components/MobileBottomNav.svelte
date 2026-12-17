<script lang="ts">
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { Home, History, Sparkles, PieChart, Menu } from "lucide-svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  let pathname = $derived(page.url.pathname);
  let viewParam = $derived(page.url.searchParams.get("view"));
  let rekapHref = $derived(auth.isOwner || auth.isAdmin ? "/reports" : "/?view=rekap");
  let isHomeActive = $derived(pathname === "/" && viewParam !== "rekap" && !ui.isAiDrawerOpen);
  let isHistoryActive = $derived(pathname === "/history" && !ui.isAiDrawerOpen);
  let isRekapActive = $derived(
    ((auth.isOwner || auth.isAdmin) ? pathname === "/reports" : pathname === "/" && viewParam === "rekap") &&
      !ui.isAiDrawerOpen
  );
  let isAiActive = $derived(pathname === "/ai-assistant" || ui.isAiDrawerOpen);

  function handleNavClick(href: string) {
    ui.closeAiDrawer();
    ui.closeSidebar();
    const currentFull = pathname + page.url.search;
    if (currentFull !== href) {
      goto(href);
    }
  }

  function handleAiCenterClick() {
    ui.closeSidebar();
    if (pathname === "/ai-assistant") {
      return;
    }
    goto("/ai-assistant");
  }
</script>

<nav class="mobile-bottom-nav" aria-label="Navigasi Utama Mobile">
  <button
    type="button"
    class="bnav-item"
    class:is-active={isHomeActive}
    onclick={() => handleNavClick("/")}
  >
    <span class="bnav-icon-wrap">
      <Home size={20} strokeWidth={isHomeActive ? 2.4 : 1.9} />
    </span>
    <span class="bnav-label">Beranda</span>
  </button>

  <button
    type="button"
    class="bnav-item"
    class:is-active={isHistoryActive}
    onclick={() => handleNavClick("/history")}
  >
    <span class="bnav-icon-wrap">
      <History size={20} strokeWidth={isHistoryActive ? 2.4 : 1.9} />
    </span>
    <span class="bnav-label">Riwayat</span>
  </button>

  <!-- Center Elevated Wondr-Style Primary Action: Chat AI -->
  <button
    type="button"
    class="bnav-center-wrap"
    class:is-active={isAiActive}
    onclick={handleAiCenterClick}
    aria-label="Asisten AI Kasir"
  >
    <span class="bnav-center-pill">
      <Sparkles size={20} strokeWidth={2.2} />
      <span class="bnav-center-text">AI</span>
    </span>
  </button>

  <button
    type="button"
    class="bnav-item"
    class:is-active={isRekapActive}
    onclick={() => handleNavClick(rekapHref)}
  >
    <span class="bnav-icon-wrap">
      <PieChart size={20} strokeWidth={isRekapActive ? 2.4 : 1.9} />
    </span>
    <span class="bnav-label">Rekap</span>
  </button>

  <button
    type="button"
    class="bnav-item"
    class:is-active={ui.isSidebarOpen}
    onclick={() => {
      ui.closeAiDrawer();
      ui.toggleSidebar();
    }}
  >
    <span class="bnav-icon-wrap">
      <Menu size={20} strokeWidth={ui.isSidebarOpen ? 2.4 : 1.9} />
    </span>
    <span class="bnav-label">Lainnya</span>
  </button>
</nav>

<style>
  .mobile-bottom-nav {
    display: none;
  }

  @media (max-width: 768px) {
    .mobile-bottom-nav {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 52;
      height: calc(var(--bottom-nav-height, 64px) + env(safe-area-inset-bottom, 0px));
      padding: 0.35rem 0.5rem calc(0.35rem + env(safe-area-inset-bottom, 0px)) 0.5rem;
      background: var(--bg-navbar, var(--bg-surface));
      backdrop-filter: blur(22px) saturate(165%);
      -webkit-backdrop-filter: blur(22px) saturate(165%);
      border-top: 1px solid var(--border-subtle);
      box-shadow: 0 -6px 24px rgba(15, 23, 42, 0.08);
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      align-items: center;
      gap: 0.15rem;
    }

    .bnav-item {
      appearance: none;
      border: none;
      background: transparent;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.18rem;
      padding: 0.25rem 0.15rem;
      border-radius: 12px;
      color: var(--text-muted);
      cursor: pointer;
      transition: color 0.15s ease, transform 0.15s ease;
      font-family: var(--font-sans);
    }

    .bnav-item:active {
      transform: scale(0.94);
    }

    .bnav-icon-wrap {
      width: 28px;
      height: 24px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background-color 0.15s ease;
    }

    .bnav-label {
      font-size: 0.66rem;
      font-weight: 600;
      line-height: 1.1;
      white-space: nowrap;
    }

    .bnav-item.is-active {
      color: var(--primary);
    }

    .bnav-item.is-active .bnav-icon-wrap {
      background: rgba(56, 189, 248, 0.14);
    }

    .bnav-item.is-active .bnav-label {
      font-weight: 800;
    }

    /* Elevated Wondr-style Center AI Action Pill */
    .bnav-center-wrap {
      appearance: none;
      border: none;
      background: transparent;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      margin-top: -18px;
    }

    .bnav-center-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.28rem;
      height: 46px;
      min-width: 68px;
      padding: 0 0.95rem;
      border-radius: 999px;
      background: var(--text-main);
      color: var(--bg-app);
      font-family: var(--font-sans);
      font-weight: 800;
      font-size: 0.78rem;
      box-shadow: 0 8px 20px rgba(15, 23, 42, 0.24), 0 0 0 4px var(--bg-app);
      transition: transform 0.18s ease, background 0.18s ease, box-shadow 0.18s ease;
    }

    .bnav-center-wrap.is-active .bnav-center-pill {
      background: var(--primary-gradient);
      color: #ffffff;
      box-shadow: 0 8px 22px rgba(14, 165, 233, 0.38), 0 0 0 4px var(--bg-app);
    }

    .bnav-center-wrap:active .bnav-center-pill {
      transform: scale(0.94);
    }

    .bnav-center-text {
      letter-spacing: 0.02em;
    }
  }
</style>
