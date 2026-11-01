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

  onMount(() => {
    theme.init();
    auth.init();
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
{:else}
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
