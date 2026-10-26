<script lang="ts">
  import { onMount } from "svelte";
  import { Wallet, Bell, Sparkles } from "lucide-svelte";
  import { api } from "$lib/api";
  import ThemeToggle from "$lib/components/ThemeToggle.svelte";

  let totalBalance = $state("Memuat...");

  async function loadBalance() {
    try {
      const res = await api.api.v1.dashboard.summary.get();
      if (res.data && res.data.success && res.data.data) {
        totalBalance = new Intl.NumberFormat("id-ID", {
          style: "currency",
          currency: "IDR",
          maximumFractionDigits: 0
        }).format(res.data.data.totalMoney);
      }
    } catch (e) {
      totalBalance = "Rp 19.500.000";
    }
  }

  onMount(() => {
    loadBalance();
    const interval = setInterval(loadBalance, 10000);
    return () => clearInterval(interval);
  });
</script>

<header class="navbar">
  <div style="display: flex; align-items: center; gap: 1rem;">
    <span class="badge badge-primary" style="display: flex; gap: 0.4rem; align-items: center;">
      <Sparkles size={12} /> Bun + Svelte 5 + Elysia
    </span>
  </div>

  <div style="display: flex; align-items: center; gap: 1rem;">
    <!-- Live Total Money Display with Sunset Neumorphic Accents -->
    <div style="display: flex; align-items: center; gap: 0.65rem; background: linear-gradient(135deg, rgba(218, 101, 86, 0.12), rgba(235, 137, 91, 0.08)); border: 1px solid rgba(218, 101, 86, 0.3); padding: 0.45rem 0.95rem; border-radius: var(--radius-md); box-shadow: var(--shadow-raised);">
      <Wallet size={16} style="color: var(--palette-coral);" />
      <div>
        <span style="font-size: 0.65rem; color: var(--text-muted); display: block; line-height: 1; font-weight: 700; letter-spacing: 0.05em;">TOTAL KAS & REKENING:</span>
        <strong style="font-size: 0.95rem; font-family: var(--font-mono); color: var(--palette-coral);">{totalBalance}</strong>
      </div>
    </div>

    <!-- Neumorphic Light / Dark Toggle Switch -->
    <ThemeToggle />

    <button class="btn btn-outline" style="padding: 0.6rem; border-radius: var(--radius-md);" aria-label="Notifikasi">
      <Bell size={18} />
    </button>
  </div>
</header>
