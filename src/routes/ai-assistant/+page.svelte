<script lang="ts">
  import { onMount } from "svelte";
  import {
    Wallet,
    ShieldCheck,
    AlertTriangle,
    RefreshCw,
    PlusCircle,
    ArrowLeftRight,
    ReceiptText,
    Send,
    BarChart3,
    Settings,
  } from "lucide-svelte";
  import AiChatPanel from "$lib/components/AiChatPanel.svelte";
  import { API_URL, getStoredToken } from "$lib/api";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";
  import { alertError, alertSuccess } from "$lib/swal";

  let reconcileRows = $state<any[]>([]);
  let auditSummary = $state<any>({ status: "OK", totalDiscrepancy: 0, balancedAccounts: 0, totalAccounts: 0 });
  let hasCashAccount = $state(true);
  let loadingPanel = $state(true);
  let ensuringCash = $state(false);

  function formatRp(val: number): string {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(Math.round(val || 0));
  }

  function isCashName(name: string): boolean {
    const l = (name || "").toLowerCase();
    return l.includes("kas") || l.includes("tunai") || l.includes("laci") || l.includes("cash");
  }

  async function loadSidebarStatus() {
    loadingPanel = true;
    try {
      const bId = branch.activeBranchId || "all";
      const token = getStoredToken();
      const headers: Record<string, string> = {};
      if (token) headers["authorization"] = `Bearer ${token}`;

      const res = await fetch(`${API_URL}/api/v1/dashboard/reconcile?branchId=${encodeURIComponent(bId)}`, { headers });
      const json = await res.json();
      if (json?.success) {
        reconcileRows = json.data || [];
        auditSummary = json.auditSummary || auditSummary;
        hasCashAccount = reconcileRows.some((r) => isCashName(r.account_name));
      }
    } catch (e) {
      console.error("Gagal muat status saldo:", e);
    } finally {
      loadingPanel = false;
    }
  }

  async function handleEnsureCash() {
    ensuringCash = true;
    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["authorization"] = `Bearer ${token}`;

      const res = await fetch(`${API_URL}/api/v1/accounts/ensure-cash`, {
        method: "POST",
        headers,
        body: JSON.stringify({ branchId: branch.activeBranchId || "all" }),
      });
      const json = await res.json();
      if (json?.success && json.data?.account) {
        alertSuccess(
          "Laci Kas Tunai Siap!",
          `Rekening "${json.data.account.account_name}" sekarang aktif untuk menampung uang cash agar pencatatan selalu selisih Rp 0.`
        );
        ui.notifyDataChanged();
        await loadSidebarStatus();
      } else {
        alertError("Gagal", json?.error?.message || "Tidak dapat mengaktifkan kas tunai.");
      }
    } catch (err: any) {
      alertError("Error", err.message);
    } finally {
      ensuringCash = false;
    }
  }

  let totalBalance = $derived(reconcileRows.reduce((s, r) => s + Number(r.current_balance || 0), 0));

  $effect(() => {
    const _b = branch.activeBranchId;
    const _v = ui.dataVersion;
    loadSidebarStatus();
  });

  onMount(() => {
    loadSidebarStatus();
  });
</script>

<svelte:head>
  <title>Asisten AI Kasir & Laporan | POS-Annisa</title>
</svelte:head>

<div class="ai-workspace-grid">
  <!-- LEFT / MAIN: FULL AI CHAT -->
  <div class="ai-main-col">
    <AiChatPanel mode="page" onDataMutated={loadSidebarStatus} />
  </div>

  <!-- RIGHT: LIVE BALANCES & ANTI-SELISIH MONITOR -->
  <aside class="ai-side-col">
    <!-- Audit Status Banner -->
    <div class="card side-card">
      <div class="side-card-head">
        <div class="side-title-group">
          <Wallet size={17} style="color: var(--palette-coral);" />
          <h4>Saldo Live & Audit</h4>
        </div>
        <button type="button" class="mini-refresh" onclick={loadSidebarStatus} title="Segarkan saldo">
          <RefreshCw size={14} class={loadingPanel ? "spin" : ""} />
        </button>
      </div>

      <div class="live-total-box">
        <span>Total Saldo Aktif</span>
        <strong class="font-mono">{formatRp(totalBalance)}</strong>
      </div>

      <div class="audit-pill-banner" class:audit-ok={auditSummary.status === "OK"} class:audit-warn={auditSummary.status !== "OK"}>
        {#if auditSummary.status === "OK"}
          <ShieldCheck size={15} />
          <span><strong>Selisih Rp 0</strong> — {auditSummary.balancedAccounts}/{auditSummary.totalAccounts} akun cocok dengan buku mutasi.</span>
        {:else}
          <AlertTriangle size={15} />
          <span>Selisih historis <strong>{formatRp(auditSummary.totalDiscrepancy)}</strong>. Cek detail di Laporan.</span>
        {/if}
      </div>

      {#if !hasCashAccount && !loadingPanel}
        <div class="cash-setup-box">
          <p>
            <strong>Tips Anti-Selisih:</strong> Belum ada rekening <em>Kas Tunai</em> aktif di cabang ini untuk mencatat uang cash masuk dari pelanggan.
          </p>
          <button type="button" class="btn btn-primary btn-sm" style="width: 100%;" disabled={ensuringCash} onclick={handleEnsureCash}>
            <PlusCircle size={14} />
            {ensuringCash ? "Menyiapkan..." : "Aktifkan / Buat Laci Kas Tunai"}
          </button>
        </div>
      {/if}

      <div class="side-accounts-list">
        {#if reconcileRows.length === 0 && !loadingPanel}
          <p class="text-xs text-muted" style="text-align: center; padding: 1rem 0;">Belum ada rekening aktif.</p>
        {:else}
          {#each reconcileRows as acc}
            <div class="side-acc-row">
              <div class="side-acc-left">
                <strong>{acc.account_name}</strong>
                <span>{acc.branch_name}</span>
              </div>
              <div class="side-acc-right font-mono">
                <strong>{formatRp(acc.current_balance)}</strong>
                <span class:text-success={acc.is_balanced} class:text-danger={!acc.is_balanced}>
                  {acc.is_balanced ? "✅ Rp 0" : `⚠️ ${formatRp(acc.audit_discrepancy)}`}
                </span>
              </div>
            </div>
          {/each}
        {/if}
      </div>
    </div>

    <!-- Quick Manual Mode Card -->
    <div class="card side-card">
      <h4 class="side-section-heading">Tetap Butuh Input Manual?</h4>
      <p class="side-section-desc">
        Semua form manual tetap tersedia penuh & terhubung ke mesin akuntansi anti-selisih yang sama.
      </p>
      <div class="manual-links-stack">
        <a href="/exchanges" class="manual-nav-item">
          <ArrowLeftRight size={15} />
          <span>Form Manual Tukar Saldo</span>
        </a>
        <a href="/expenses" class="manual-nav-item">
          <ReceiptText size={15} />
          <span>Form Manual Pengeluaran</span>
        </a>
        <a href="/transfers" class="manual-nav-item">
          <Send size={15} />
          <span>Form Transfer Antar Rekening</span>
        </a>
        {#if auth.isOwner || auth.isAdmin}
          <a href="/reports" class="manual-nav-item">
            <BarChart3 size={15} />
            <span>Halaman Laporan & Audit Lengkap</span>
          </a>
        {/if}
        {#if auth.isOwner}
          <a href="/settings" class="manual-nav-item">
            <Settings size={15} />
            <span>Konfigurasi AI (Opsional Gemini/Groq)</span>
          </a>
        {/if}
      </div>
    </div>
  </aside>
</div>

<style>
  .ai-workspace-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 320px;
    gap: 1.15rem;
    align-items: start;
    max-width: 1380px;
    width: 100%;
    margin: 0 auto;
  }

  .ai-main-col,
  .ai-side-col {
    min-width: 0;
    width: 100%;
    max-width: 100%;
  }

  .ai-side-col {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .side-card {
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .side-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .side-title-group {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .side-title-group h4, .side-section-heading {
    margin: 0;
    font-size: 0.9rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .side-section-desc {
    margin: -0.35rem 0 0 0;
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  .mini-refresh {
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .live-total-box {
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.14), rgba(235, 137, 91, 0.08));
    border: 1px solid rgba(218, 101, 86, 0.3);
    border-radius: var(--radius-md);
    padding: 0.75rem 0.85rem;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .live-total-box span {
    font-size: 0.68rem;
    font-weight: 800;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .live-total-box strong {
    font-size: clamp(1.05rem, 4.5vw, 1.25rem);
    color: var(--palette-coral);
    word-break: break-word;
  }

  .audit-pill-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.45rem;
    padding: 0.6rem 0.7rem;
    border-radius: 10px;
    font-size: 0.73rem;
    line-height: 1.38;
    min-width: 0;
    word-break: break-word;
  }

  .audit-pill-banner :global(svg) {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .audit-ok {
    background: rgba(16, 185, 129, 0.12);
    border: 1px solid rgba(16, 185, 129, 0.32);
    color: var(--success);
  }

  .audit-warn {
    background: rgba(245, 158, 11, 0.14);
    border: 1px solid rgba(245, 158, 11, 0.35);
    color: #d97706;
  }

  .cash-setup-box {
    background: rgba(59, 130, 246, 0.1);
    border: 1px solid rgba(59, 130, 246, 0.3);
    border-radius: 10px;
    padding: 0.7rem;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .cash-setup-box p {
    margin: 0;
    font-size: 0.73rem;
    color: var(--text-main);
    line-height: 1.4;
  }

  .side-accounts-list {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .side-acc-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.35rem 0.5rem;
    flex-wrap: wrap;
    padding: 0.55rem 0.65rem;
    border-radius: 10px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    min-width: 0;
  }

  .side-acc-left, .side-acc-right {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .side-acc-left {
    flex: 1 1 130px;
  }

  .side-acc-left strong {
    font-size: 0.8rem;
    color: var(--text-main);
    overflow-wrap: anywhere;
  }

  .side-acc-left span {
    font-size: 0.67rem;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .side-acc-right {
    text-align: right;
    flex-shrink: 0;
  }

  .side-acc-right strong {
    font-size: 0.8rem;
    color: var(--text-main);
  }

  .side-acc-right span {
    font-size: 0.66rem;
    font-weight: 700;
  }

  .manual-links-stack {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .manual-nav-item {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.55rem 0.75rem;
    border-radius: 10px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    color: var(--text-main);
    font-size: 0.78rem;
    font-weight: 600;
    text-decoration: none;
    transition: all 0.15s ease;
  }

  .manual-nav-item:hover {
    border-color: var(--palette-coral);
    color: var(--palette-coral);
    transform: translateX(2px);
  }

  .spin {
    animation: spin-a 0.8s linear infinite;
  }

  @keyframes spin-a {
    to { transform: rotate(360deg); }
  }

  @media (max-width: 1080px), (max-height: 520px) {
    .ai-workspace-grid {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.85rem;
    }
  }
</style>
