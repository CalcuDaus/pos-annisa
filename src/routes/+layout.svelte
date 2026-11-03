<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import "$lib/styles/app.css";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import Navbar from "$lib/components/Navbar.svelte";
  import { theme } from "$lib/stores/theme.svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  let { children } = $props();
  let isLoginPage = $derived(page.url.pathname === "/login");

  onMount(async () => {
    theme.init();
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
  });
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') ui.closeSidebar(); }} />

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
</style>
