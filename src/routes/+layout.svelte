<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import "$lib/styles/app.css";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import Navbar from "$lib/components/Navbar.svelte";
  import MobileBottomNav from "$lib/components/MobileBottomNav.svelte";
  import AiChatPanel from "$lib/components/AiChatPanel.svelte";
  import { Sparkles } from "lucide-svelte";
  import { theme } from "$lib/stores/theme.svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";
  import { pwa } from "$lib/stores/pwa.svelte";

  let { children } = $props();
  let isLoginPage = $derived(page.url.pathname === "/login");
  let isAiPage = $derived(page.url.pathname === "/ai-assistant");

  onMount(async () => {
    theme.init();
    pwa.init();
    await auth.init();
    branch.init();

    if (!auth.isAuthenticated && !isLoginPage) {
      goto("/login");
    }
  });

  $effect(() => {
    if (auth.isInitialized && !auth.isAuthenticated && !isLoginPage) {
      goto("/login");
    }
  });

  // Automatically close sidebar when navigating on mobile
  $effect(() => {
    const _ = page.url.pathname;
    ui.closeSidebar();
    if (page.url.pathname === "/ai-assistant") {
      ui.closeAiDrawer();
    }
  });

  function handleGlobalKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      ui.closeSidebar();
      ui.closeAiDrawer();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !isLoginPage && !isAiPage) {
      e.preventDefault();
      ui.toggleAiDrawer();
    }
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

{#if isLoginPage}
  {@render children()}
{:else if auth.isAuthenticated}
  <div class="app-container">
    <Sidebar />

    {#if ui.isSidebarOpen}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div 
        class="sidebar-backdrop" 
        onclick={() => ui.closeSidebar()}
        tabindex="-1"
        aria-label="Tutup Navigasi"
      ></div>
    {/if}

    <div class="main-content">
      <Navbar />
      <main class="page-body">
        {@render children()}
      </main>
    </div>

    <!-- FLOATING AI CHAT LAUNCHER & SLIDE-OVER DRAWER (Available on every page!) -->
    {#if !isAiPage}
      {#if !ui.isAiDrawerOpen}
        <button
          type="button"
          class="ai-fab-btn"
          onclick={() => ui.openAiDrawer()}
          title="Buka Chat AI Kasir & Laporan (Ctrl+K)"
        >
          <Sparkles size={19} />
          <span>Chat AI</span>
        </button>
      {/if}

      {#if ui.isAiDrawerOpen}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="ai-drawer-backdrop" onclick={() => ui.closeAiDrawer()}></div>
        <div class="ai-drawer-panel" role="dialog" aria-label="Asisten AI Kasir">
          <AiChatPanel mode="drawer" onClose={() => ui.closeAiDrawer()} />
        </div>
      {/if}
    {/if}

    <!-- NATIVE FINTECH BOTTOM NAVIGATION BAR (Mobile <= 768px) -->
    <MobileBottomNav />
  </div>
{/if}

<style>
  .ai-fab-btn {
    position: fixed;
    right: 1.35rem;
    bottom: 1.35rem;
    z-index: 950;
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.72rem 1.15rem;
    border-radius: 999px;
    border: 1px solid rgba(186, 230, 253, 0.3);
    background: var(--primary-gradient);
    color: #fff;
    font-size: 0.84rem;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 8px 24px -4px rgba(14, 165, 233, 0.42);
    transition: transform 0.2s ease, box-shadow 0.2s ease;
  }

  .ai-fab-btn:hover {
    transform: translateY(-2px);
    box-shadow: 0 12px 28px -4px rgba(14, 165, 233, 0.5);
  }

  .ai-drawer-backdrop {
    position: fixed;
    top: var(--navbar-height);
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 44;
    background: rgba(2, 6, 23, 0.48);
    backdrop-filter: blur(6px);
  }

  .ai-drawer-panel {
    position: fixed;
    top: var(--navbar-height);
    right: 0;
    bottom: 0;
    width: min(500px, 100vw);
    max-width: 100%;
    z-index: 45;
    background: var(--bg-surface);
    backdrop-filter: var(--glass-blur);
    -webkit-backdrop-filter: var(--glass-blur);
    border-left: 1px solid var(--border-subtle);
    box-shadow: -12px 0 36px rgba(2, 6, 23, 0.35);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  @media (max-width: 768px) {
    .ai-fab-btn {
      display: none;
    }

    .ai-drawer-backdrop,
    .ai-drawer-panel {
      bottom: calc(var(--bottom-nav-height, 64px) + env(safe-area-inset-bottom, 0px));
    }
  }
</style>
