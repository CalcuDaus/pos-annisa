<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { ArrowLeftRight } from "lucide-svelte";

  onMount(() => {
    goto("/exchanges", { replaceState: true });
  });
</script>

<div style="min-height: 60vh; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 1rem; padding: 2rem;">
  <div style="width: 56px; height: 56px; border-radius: 16px; background: rgba(218, 101, 86, 0.15); color: var(--palette-coral); display: flex; align-items: center; justify-content: center;">
    <ArrowLeftRight size={28} />
  </div>
  <div>
    <h2 style="font-size: 1.25rem; font-weight: 800; margin-bottom: 0.35rem;">Menu Telah Digabungkan</h2>
    <p class="text-sm text-muted" style="max-width: 420px; margin: 0 auto 1.25rem;">
      Menu <strong>Jasa Keuangan</strong> telah disatukan ke dalam <strong>Tukar Saldo & Jasa Agen</strong> dengan fitur super lengkap (saran nominal, cetak struk, fee kustom, dll).
    </p>
    <a href="/exchanges" class="btn btn-primary">
      Buka Tukar Saldo & Jasa Agen &rarr;
    </a>
  </div>
</div>
