<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import "$lib/styles/app.css";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import Navbar from "$lib/components/Navbar.svelte";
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
{:else if !auth.isInitialized}
  <div class="session-splash-container">
    <div class="session-splash-card">
      <div class="session-spinner"></div>
      <div class="session-splash-text">
        <span class="session-badge">POS-ANNISA SECURITY</span>
        <h3>Memeriksa Sesi...</h3>
        <p>Memvalidasi izin akses kasir & toko</p>
      </div>
    </div>
  </div>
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
  </div>
{/if}

<style>
  .session-splash-container {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 100vh;
    background: var(--bg-main, #fdfbf7);
    padding: 1.5rem;
  }
  .session-splash-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 1.25rem;
    padding: 2.5rem 2rem;
    background: var(--bg-surface, #ffffff);
    border: 1px solid var(--border-color, #f1eae4);
    border-radius: 1.25rem;
    box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05);
    max-width: 380px;
    width: 100%;
  }
  .session-spinner {
    width: 2.75rem;
    height: 2.75rem;
    border: 3.5px solid var(--border-color, #e5e7eb);
    border-top-color: var(--primary, #e05d44);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  .session-badge {
    display: inline-block;
    font-size: 0.65rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--primary, #e05d44);
    background: rgba(224, 93, 68, 0.1);
    padding: 0.2rem 0.5rem;
    border-radius: 9999px;
    margin-bottom: 0.5rem;
  }
  .session-splash-text h3 {
    margin: 0;
    font-size: 1.15rem;
    font-weight: 700;
    color: var(--text-main, #1f2937);
  }
  .session-splash-text p {
    margin: 0.25rem 0 0;
    font-size: 0.85rem;
    color: var(--text-muted, #6b7280);
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }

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
    border: 1px solid rgba(255, 255, 255, 0.2);
    background: linear-gradient(135deg, #da6556 0%, #eb895b 100%);
    color: #fff;
    font-size: 0.84rem;
    font-weight: 800;
    cursor: pointer;
    box-shadow: 0 10px 26px rgba(218, 101, 86, 0.45);
    transition: transform 0.2s ease, box-shadow 0.2s ease;
  }

  .ai-fab-btn:hover {
    transform: translateY(-2px);
    box-shadow: 0 14px 32px rgba(218, 101, 86, 0.55);
  }

  .ai-drawer-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1090;
    background: rgba(0, 0, 0, 0.45);
    backdrop-filter: blur(3px);
  }

  .ai-drawer-panel {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(500px, 100vw);
    max-width: 100%;
    z-index: 1100;
    background: var(--bg-surface);
    border-left: 1px solid var(--border-subtle);
    box-shadow: -12px 0 36px rgba(0, 0, 0, 0.45);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  @media (max-width: 640px) {
    .ai-fab-btn {
      right: 0.9rem;
      bottom: max(0.9rem, env(safe-area-inset-bottom));
      padding: 0.62rem 0.95rem;
      font-size: 0.78rem;
    }
  }
</style>
