<script lang="ts">
  import { onMount } from "svelte";
  import "$lib/styles/app.css";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import Navbar from "$lib/components/Navbar.svelte";
  import { theme } from "$lib/stores/theme.svelte";

  let { children } = $props();

  onMount(() => {
    theme.init();
  });
</script>

<div class="app-container">
  <Sidebar />
  <div class="main-content">
    <Navbar />
    <main class="page-body">
      {@render children()}
    </main>
  </div>
</div>
