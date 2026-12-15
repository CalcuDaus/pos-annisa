<script lang="ts">
  import { onMount } from "svelte";
  import {
    History,
    RefreshCw,
    Search,
    ShoppingCart,
    ArrowLeftRight,
    Send,
    ReceiptText,
    Printer,
    Clock,
    X,
    ChevronLeft,
    ChevronRight,
    FileText,
    CheckCircle2,
    Ban,
    Zap
  } from "lucide-svelte";
  import { api } from "$lib/api";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";
  import ReceiptModal from "$lib/components/ReceiptModal.svelte";

  type TxType = "all" | "sale" | "exchange" | "ppob" | "transfer" | "expense";
  type PeriodType = "today" | "yesterday" | "7d" | "30d" | "all";

  let items = $state<any[]>([]);
  let latestTx = $state<any>(null);
  let summary = $state({
    totalCount: 0,
    salesCount: 0,
    salesTotal: 0,
    salesProfitTotal: 0,
    exchangeCount: 0,
    exchangeVolume: 0,
    exchangeFeeTotal: 0,
    ppobCount: 0,
    ppobProfitTotal: 0,
    netProfitTotal: 0,
    transferCount: 0,
    expenseCount: 0,
    expenseTotal: 0,
  });

  let isLoading = $state(true);
  let errorMsg = $state("");

  let activeType = $state<TxType>("all");
  let activePeriod = $state<PeriodType>("30d");
  let searchQuery = $state("");
  let currentPage = $state(1);
  const perPage = 15;

  let selectedTx = $state<any>(null);
  let showReceiptModal = $state(false);
  let receiptData = $state<any>(null);

  const typeTabs: Array<{ id: TxType; label: string }> = [
    { id: "all", label: "Semua" },
    { id: "sale", label: "Penjualan" },
    { id: "exchange", label: "Tukar Saldo" },
    { id: "ppob", label: "PPOB / Tagihan" },
    { id: "transfer", label: "Transfer" },
    { id: "expense", label: "Pengeluaran" },
  ];

  const periodOptions: Array<{ id: PeriodType; label: string }> = [
    { id: "today", label: "Hari Ini" },
    { id: "yesterday", label: "Kemarin" },
    { id: "7d", label: "7 Hari" },
    { id: "30d", label: "30 Hari" },
    { id: "all", label: "Semua Waktu" },
  ];

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val || 0);
  }

  function formatRelativeTime(iso: string): string {
    if (!iso) return "-";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
    if (diffSec < 60) return "Baru saja";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} menit lalu`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} jam lalu`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay === 1) return "Kemarin";
    if (diffDay < 7) return `${diffDay} hari lalu`;
    return dt.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  }

  function formatShortDateTime(iso: string): string {
    if (!iso) return "-";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    const now = new Date();
    const sameDay =
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate();
    const timeStr = dt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    if (sameDay) return `Hari ini, ${timeStr}`;
    const dateStr = dt.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
    return `${dateStr}, ${timeStr}`;
  }

  function formatFullDateTime(iso: string): string {
    if (!iso) return "-";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function getTypeMeta(type: string) {
    switch (type) {
      case "sale":
        return { icon: ShoppingCart, badgeClass: "tag-sale", iconClass: "icon-sale" };
      case "exchange":
        return { icon: ArrowLeftRight, badgeClass: "tag-exchange", iconClass: "icon-exchange" };
      case "ppob":
        return { icon: Zap, badgeClass: "tag-ppob", iconClass: "icon-ppob" };
      case "transfer":
        return { icon: Send, badgeClass: "tag-transfer", iconClass: "icon-transfer" };
      case "expense":
        return { icon: ReceiptText, badgeClass: "tag-expense", iconClass: "icon-expense" };
      default:
        return { icon: FileText, badgeClass: "tag-sale", iconClass: "icon-sale" };
    }
  }

  async function loadHistory() {
    isLoading = true;
    errorMsg = "";
    try {
      const res = await (api.api.v1.pos.history as any).get({
        query: {
          branchId: branch.activeBranchId || "all",
          type: activeType,
          period: activePeriod,
          limit: 150,
        },
      });
      if (res.data?.success && res.data.data) {
        items = res.data.data.items || [];
        latestTx = res.data.data.latest || null;
        if (res.data.data.summary) {
          const s = res.data.data.summary;
          summary = {
            ...summary,
            ...s,
            salesProfitTotal: Number(s.salesProfitTotal || 0),
            ppobCount: Number(s.ppobCount || 0),
            ppobProfitTotal: Number(s.ppobProfitTotal || 0),
            netProfitTotal:
              s.netProfitTotal !== undefined
                ? Number(s.netProfitTotal)
                : Number(s.exchangeFeeTotal || 0) + Number(s.salesProfitTotal || 0) + Number(s.ppobProfitTotal || 0),
          };
        }
        currentPage = 1;
      } else {
        errorMsg = res.data?.error?.message || "Gagal memuat riwayat transaksi.";
      }
    } catch (e: any) {
      errorMsg = e?.message || "Terjadi kesalahan saat memuat riwayat.";
    } finally {
      isLoading = false;
    }
  }

  let filteredItems = $derived.by(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const haystack = [
        item.reference,
        item.title,
        item.subtitle,
        item.typeLabel,
        item.accountLabel,
        item.customerName,
        item.cashierName,
        item.note,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  });

  let totalPages = $derived(Math.max(1, Math.ceil(filteredItems.length / perPage)));
  let safePage = $derived(Math.min(currentPage, totalPages));
  let paginatedItems = $derived(
    filteredItems.slice((safePage - 1) * perPage, safePage * perPage)
  );

  function openReceipt(tx: any, e?: Event) {
    if (e) e.stopPropagation();
    if (!tx?.saleDetail) return;
    receiptData = {
      invoice: tx.saleDetail.invoice,
      total: tx.saleDetail.total,
      payment: tx.saleDetail.payment,
      change: tx.saleDetail.change,
      paymentMethod: tx.saleDetail.paymentMethod,
      createdAt: tx.saleDetail.createdAt,
      items: tx.saleDetail.items || [],
    };
    selectedTx = null;
    showReceiptModal = true;
  }

  function handleTypeChange(t: TxType) {
    if (activeType === t) return;
    activeType = t;
    loadHistory();
  }

  function handlePeriodChange(p: PeriodType) {
    if (activePeriod === p) return;
    activePeriod = p;
    loadHistory();
  }

  let initialized = false;
  $effect(() => {
    const _b = branch.activeBranchId;
    const _v = ui.dataVersion;
    if (initialized) {
      loadHistory();
    }
  });

  onMount(() => {
    initialized = true;
    loadHistory();
  });
</script>

<div class="history-page">
  <!-- Header -->
  <div class="page-header">
    <div>
      <div class="title-row">
        <History size={22} style="color: var(--palette-coral);" />
        <h1 class="page-title">Riwayat Transaksi</h1>
      </div>
      <p class="page-subtitle">
        Cek transaksi terakhir dan log penjualan secara cepat dan simpel.
      </p>
    </div>

    <div class="header-actions">
      <a href="/pos" class="btn btn-primary btn-sm">
        <ShoppingCart size={15} /> Kasir POS
      </a>
      <button type="button" class="btn btn-outline btn-sm" onclick={loadHistory} disabled={isLoading}>
        <RefreshCw size={15} class={isLoading ? "spin" : ""} />
        Segarkan
      </button>
    </div>
  </div>

  <!-- Highlight: Transaksi Terakhir -->
  {#if latestTx}
    {@const latestMeta = getTypeMeta(latestTx.type)}
    {@const LatestIcon = latestMeta.icon}
    <div class="card latest-card">
      <div class="latest-top">
        <span class="latest-kicker">
          <Clock size={13} />
          TRANSAKSI TERAKHIR
        </span>
        <span class="latest-rel-time">
          {formatRelativeTime(latestTx.createdAt)} • {formatShortDateTime(latestTx.createdAt)}
        </span>
      </div>

      <div class="latest-main">
        <div class="latest-left">
          <div class="tx-icon-circle {latestMeta.iconClass}">
            <LatestIcon size={19} />
          </div>
          <div class="latest-info">
            <div class="latest-badges">
              <span class="tx-tag {latestMeta.badgeClass}">{latestTx.typeLabel}</span>
              <span class="tx-ref font-mono">{latestTx.reference}</span>
            </div>
            <h2 class="latest-title">{latestTx.title}</h2>
            <p class="latest-sub">{latestTx.subtitle}</p>
          </div>
        </div>

        <div class="latest-right">
          <div class="latest-amount-wrap">
            <div
              class="latest-amount font-mono"
              class:amt-in={latestTx.direction === "in"}
              class:amt-out={latestTx.direction === "out"}
            >
              {latestTx.direction === "out" ? "-" : ""}{formatRp(latestTx.amount)}
            </div>
            {#if latestTx.fee > 0}
              <span class="fee-chip font-mono">
                {latestTx.type === "exchange" ? `+Fee ${formatRp(latestTx.fee)}` : `Admin ${formatRp(latestTx.fee)}`}
              </span>
            {/if}
          </div>

          <div class="latest-buttons">
            <button type="button" class="btn btn-outline btn-sm" onclick={() => (selectedTx = latestTx)}>
              Detail
            </button>
            {#if latestTx.type === "sale"}
              <button type="button" class="btn btn-primary btn-sm" onclick={(e) => openReceipt(latestTx, e)}>
                <Printer size={14} /> Struk
              </button>
            {/if}
          </div>
        </div>
      </div>
    </div>
  {:else if !isLoading}
    <div class="card empty-latest">
      <History size={28} style="color: var(--text-subtle);" />
      <div>
        <strong>Belum ada transaksi tercatat</strong>
        <p class="text-xs text-muted">Transaksi dari Kasir POS, Tukar Saldo, Transfer, atau Pengeluaran akan otomatis muncul di sini.</p>
      </div>
    </div>
  {/if}

  <!-- Compact Summary Strip -->
  <div class="summary-strip">
    <div class="card stat-mini">
      <span class="stat-label">Total Transaksi</span>
      <strong class="stat-value font-mono">{summary.totalCount}</strong>
      <span class="stat-note">
        {periodOptions.find((p) => p.id === activePeriod)?.label}
      </span>
    </div>
    <div class="card stat-mini">
      <span class="stat-label">Penjualan POS</span>
      <strong class="stat-value font-mono amt-in">{formatRp(summary.salesTotal)}</strong>
      <span class="stat-note">{summary.salesCount} transaksi</span>
    </div>
    <div class="card stat-mini">
      <span class="stat-label">Fee Tukar Saldo</span>
      <strong class="stat-value font-mono" style="color: var(--palette-peach);">+{formatRp(summary.exchangeFeeTotal)}</strong>
      <span class="stat-note">{summary.exchangeCount} transaksi</span>
    </div>
    <div class="card stat-mini stat-profit">
      <span class="stat-label">Laba Bersih</span>
      <strong class="stat-value font-mono amt-in">+{formatRp(summary.netProfitTotal)}</strong>
      <span class="stat-note">
        Fee {formatRp(summary.exchangeFeeTotal)} + POS {formatRp(summary.salesProfitTotal)}{#if summary.ppobProfitTotal > 0} + PPOB {formatRp(summary.ppobProfitTotal)}{/if}
      </span>
    </div>
  </div>

  <!-- Simple Filter Bar -->
  <div class="card filter-bar">
    <div class="type-pills" role="tablist" aria-label="Filter jenis transaksi">
      {#each typeTabs as tab}
        <button
          type="button"
          class="pill-btn"
          class:pill-active={activeType === tab.id}
          onclick={() => handleTypeChange(tab.id)}
        >
          {tab.label}
        </button>
      {/each}
    </div>

    <div class="filter-controls">
      <select
        class="form-select period-select"
        aria-label="Periode waktu"
        value={activePeriod}
        onchange={(e) => handlePeriodChange((e.target as HTMLSelectElement).value as PeriodType)}
      >
        {#each periodOptions as opt}
          <option value={opt.id}>{opt.label}</option>
        {/each}
      </select>

      <div class="search-wrap">
        <Search size={15} class="search-icon" />
        <input
          type="text"
          class="form-input search-input"
          placeholder="Cari produk, invoice, catatan..."
          bind:value={searchQuery}
          oninput={() => (currentPage = 1)}
        />
        {#if searchQuery}
          <button
            type="button"
            class="search-clear"
            aria-label="Hapus pencarian"
            onclick={() => {
              searchQuery = "";
              currentPage = 1;
            }}
          >
            <X size={14} />
          </button>
        {/if}
      </div>
    </div>
  </div>

  <!-- Error Message -->
  {#if errorMsg}
    <div class="card error-box">
      <span>{errorMsg}</span>
      <button type="button" class="btn btn-outline btn-sm" onclick={loadHistory}>Coba Lagi</button>
    </div>
  {/if}

  <!-- Clean Transaction Feed -->
  <div class="card feed-card">
    <div class="feed-header">
      <span class="feed-title">Log Aktivitas ({filteredItems.length})</span>
      <span class="feed-hint">Klik baris untuk lihat detail</span>
    </div>

    {#if isLoading}
      <div class="feed-state">
        <RefreshCw size={22} class="spin" style="color: var(--palette-coral);" />
        <span>Memuat riwayat transaksi...</span>
      </div>
    {:else if paginatedItems.length === 0}
      <div class="feed-state">
        <History size={28} style="color: var(--text-subtle);" />
        <span>Tidak ada transaksi untuk filter ini.</span>
      </div>
    {:else}
      <div class="tx-list">
        {#each paginatedItems as tx (tx.uid)}
          {@const meta = getTypeMeta(tx.type)}
          {@const TxIcon = meta.icon}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="tx-row"
            class:tx-voided={tx.isVoided}
            onclick={() => (selectedTx = tx)}
          >
            <div class="tx-row-left">
              <div class="tx-icon-circle {meta.iconClass}">
                <TxIcon size={17} />
              </div>

              <div class="tx-content">
                <div class="tx-top-line">
                  <span class="tx-title">{tx.title}</span>
                  {#if tx.isVoided}
                    <span class="void-badge">
                      <Ban size={11} /> Batal
                    </span>
                  {/if}
                </div>
                <div class="tx-meta-line">
                  <span class="tx-tag {meta.badgeClass}">{tx.typeLabel}</span>
                  <span class="tx-sep">•</span>
                  <span class="tx-sub">{tx.subtitle}</span>
                </div>
              </div>
            </div>

            <div class="tx-row-right">
              <div class="tx-amount-col">
                <span
                  class="tx-amount font-mono"
                  class:amt-in={tx.direction === "in" && !tx.isVoided}
                  class:amt-out={tx.direction === "out" && !tx.isVoided}
                >
                  {tx.direction === "out" ? "-" : ""}{formatRp(tx.amount)}
                </span>
                <div class="tx-time-line">
                  {#if tx.fee > 0}
                    <span class="fee-mini font-mono">
                      {tx.type === "exchange" ? `+Fee ${formatRp(tx.fee)}` : `Adm ${formatRp(tx.fee)}`}
                    </span>
                    <span class="tx-sep">•</span>
                  {/if}
                  <span class="tx-time">{formatShortDateTime(tx.createdAt)}</span>
                </div>
              </div>

              {#if tx.type === "sale"}
                <button
                  type="button"
                  class="btn btn-outline btn-xs receipt-btn"
                  title="Lihat & Cetak Struk"
                  onclick={(e) => openReceipt(tx, e)}
                >
                  <Printer size={14} />
                </button>
              {/if}
            </div>
          </div>
        {/each}
      </div>

      <!-- Simple Pagination -->
      {#if totalPages > 1}
        <div class="pagination-bar">
          <span class="page-info">
            Halaman {safePage} dari {totalPages}
          </span>
          <div class="page-btns">
            <button
              type="button"
              class="btn btn-outline btn-sm"
              disabled={safePage <= 1}
              onclick={() => (currentPage = Math.max(1, safePage - 1))}
            >
              <ChevronLeft size={15} /> Sebelumnya
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              disabled={safePage >= totalPages}
              onclick={() => (currentPage = Math.min(totalPages, safePage + 1))}
            >
              Berikutnya <ChevronRight size={15} />
            </button>
          </div>
        </div>
      {/if}
    {/if}
  </div>
</div>

<!-- Detail Modal -->
{#if selectedTx}
  {@const detailMeta = getTypeMeta(selectedTx.type)}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-backdrop" onclick={() => (selectedTx = null)}>
    <div class="modal-dialog detail-modal" onclick={(e) => e.stopPropagation()}>
      <div class="modal-header">
        <div style="display: flex; align-items: center; gap: 0.5rem;">
          <span class="tx-tag {detailMeta.badgeClass}">{selectedTx.typeLabel}</span>
          <span class="font-mono text-xs text-muted">{selectedTx.reference}</span>
        </div>
        <button type="button" class="btn btn-outline btn-sm" onclick={() => (selectedTx = null)}>
          <X size={16} />
        </button>
      </div>

      <div class="modal-body detail-body">
        <div class="detail-hero">
          <div class="detail-amount font-mono" class:amt-in={selectedTx.direction === "in"} class:amt-out={selectedTx.direction === "out"}>
            {selectedTx.direction === "out" ? "-" : ""}{formatRp(selectedTx.amount)}
          </div>
          <div class="detail-time">{formatFullDateTime(selectedTx.createdAt)}</div>
          {#if selectedTx.isVoided}
            <span class="void-badge" style="margin-top: 0.35rem;">
              <Ban size={12} /> Transaksi Dibatalkan
            </span>
          {:else}
            <span class="ok-badge" style="margin-top: 0.35rem;">
              <CheckCircle2 size={12} /> Tercatat
            </span>
          {/if}
        </div>

        <div class="detail-rows">
          <div class="detail-row">
            <span>Rekening</span>
            <strong>{selectedTx.accountLabel}</strong>
          </div>
          {#if selectedTx.paymentMethod}
            <div class="detail-row">
              <span>Metode</span>
              <strong>{selectedTx.paymentMethod}</strong>
            </div>
          {/if}
          {#if selectedTx.cashierName}
            <div class="detail-row">
              <span>Kasir</span>
              <strong>{selectedTx.cashierName}</strong>
            </div>
          {/if}
          {#if selectedTx.customerName}
            <div class="detail-row">
              <span>Pelanggan</span>
              <strong>{selectedTx.customerName}</strong>
            </div>
          {/if}

          {#if selectedTx.type === "sale" && selectedTx.saleDetail}
            <div class="detail-items-box">
              <div class="detail-items-title">Rincian Barang</div>
              {#each selectedTx.saleDetail.items as it}
                <div class="detail-item-line">
                  <div>
                    <div class="item-name">{it.name}</div>
                    <div class="item-qty font-mono">{it.quantity} x {formatRp(it.price)}</div>
                  </div>
                  <strong class="font-mono">{formatRp(it.subtotal)}</strong>
                </div>
              {/each}
            </div>
            <div class="detail-row">
              <span>Dibayar</span>
              <strong class="font-mono">{formatRp(selectedTx.saleDetail.payment)}</strong>
            </div>
            <div class="detail-row">
              <span>Kembalian</span>
              <strong class="font-mono amt-in">{formatRp(selectedTx.saleDetail.change)}</strong>
            </div>
            {#if selectedTx.saleDetail.profit !== undefined}
              <div class="detail-row">
                <span>Untung Penjualan</span>
                <strong class="font-mono amt-in">+{formatRp(selectedTx.saleDetail.profit)}</strong>
              </div>
            {/if}
          {/if}

          {#if selectedTx.type === "exchange" && selectedTx.exchangeDetail}
            <div class="detail-row">
              <span>Nominal Pokok</span>
              <strong class="font-mono">{formatRp(selectedTx.exchangeDetail.principalAmount)}</strong>
            </div>
            <div class="detail-row">
              <span>Fee Jasa Agen</span>
              <strong class="font-mono amt-in">+{formatRp(selectedTx.exchangeDetail.adminFee)}</strong>
            </div>
            <div class="detail-row">
              <span>Total Diterima</span>
              <strong class="font-mono">{formatRp(selectedTx.exchangeDetail.totalReceived)}</strong>
            </div>
          {/if}

          {#if selectedTx.type === "transfer" && selectedTx.transferDetail}
            <div class="detail-row">
              <span>Biaya Admin</span>
              <strong class="font-mono">{formatRp(selectedTx.transferDetail.transferFee)}</strong>
            </div>
            <div class="detail-row">
              <span>Total Terpotong</span>
              <strong class="font-mono">{formatRp(selectedTx.transferDetail.totalDeducted)}</strong>
            </div>
          {/if}

          {#if selectedTx.type === "expense" && selectedTx.expenseDetail}
            <div class="detail-row">
              <span>Kategori</span>
              <strong>{selectedTx.expenseDetail.category}</strong>
            </div>
          {/if}

          {#if selectedTx.note}
            <div class="detail-note">
              <span>Catatan</span>
              <p>{selectedTx.note}</p>
            </div>
          {/if}
        </div>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-outline" onclick={() => (selectedTx = null)}>
          Tutup
        </button>
        {#if selectedTx.type === "sale"}
          <button type="button" class="btn btn-primary" onclick={(e) => openReceipt(selectedTx, e)}>
            <Printer size={15} /> Cetak Struk
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<ReceiptModal
  show={showReceiptModal}
  invoiceData={receiptData}
  title="Struk Penjualan"
  onClose={() => (showReceiptModal = false)}
/>

<style>
  .history-page {
    display: flex;
    flex-direction: column;
    gap: 1.15rem;
    max-width: 1080px;
    margin: 0 auto;
    padding-bottom: 3.5rem;
  }

  .page-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 0.75rem;
  }

  .title-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .page-title {
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-main);
  }

  .page-subtitle {
    font-size: 0.84rem;
    color: var(--text-muted);
    margin-top: 0.2rem;
  }

  .header-actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  /* Latest Transaction Highlight */
  .latest-card {
    padding: 1.05rem 1.2rem;
    border-color: rgba(218, 101, 86, 0.35);
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.11), rgba(235, 137, 91, 0.04) 55%, var(--bg-card));
  }

  .latest-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-bottom: 0.75rem;
  }

  .latest-kicker {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.07em;
    color: var(--palette-coral);
  }

  .latest-rel-time {
    font-size: 0.74rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .latest-main {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .latest-left {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    min-width: 0;
    flex: 1 1 280px;
  }

  .latest-info {
    min-width: 0;
    flex: 1;
  }

  .latest-badges {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
    margin-bottom: 0.2rem;
  }

  .latest-title {
    font-size: 1.05rem;
    font-weight: 800;
    color: var(--text-main);
    line-height: 1.3;
    word-break: break-word;
  }

  .latest-sub {
    font-size: 0.78rem;
    color: var(--text-muted);
    margin-top: 0.15rem;
  }

  .latest-right {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    flex-wrap: wrap;
  }

  .latest-amount-wrap {
    text-align: right;
  }

  .latest-amount {
    font-size: 1.25rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .latest-buttons {
    display: flex;
    gap: 0.45rem;
  }

  .empty-latest {
    padding: 1.25rem;
    display: flex;
    align-items: center;
    gap: 0.85rem;
  }

  /* Compact Summary Strip */
  .summary-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .stat-mini {
    padding: 0.85rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
  }

  .stat-profit {
    border-color: rgba(16, 185, 129, 0.32);
    background: linear-gradient(135deg, rgba(16, 185, 129, 0.1), rgba(235, 137, 91, 0.04) 65%, var(--bg-card));
  }

  .stat-label {
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }

  .stat-value {
    font-size: 1.15rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .stat-note {
    font-size: 0.72rem;
    color: var(--text-subtle);
  }

  /* Filter Bar */
  .filter-bar {
    padding: 0.8rem 1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .type-pills {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

  .pill-btn {
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    padding: 0.42rem 0.78rem;
    border-radius: var(--radius-pill);
    font-size: 0.78rem;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .pill-btn:hover {
    color: var(--text-main);
    border-color: rgba(218, 101, 86, 0.4);
  }

  .pill-btn.pill-active {
    background: var(--primary-gradient);
    color: #fff;
    border-color: transparent;
    box-shadow: 0 3px 10px rgba(218, 101, 86, 0.3);
  }

  .filter-controls {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex: 1 1 280px;
    justify-content: flex-end;
  }

  .period-select {
    width: auto;
    min-width: 122px;
    padding: 0.45rem 0.65rem;
    font-size: 0.8rem;
    height: 36px;
  }

  .search-wrap {
    position: relative;
    flex: 1 1 180px;
    max-width: 260px;
  }

  :global(.search-icon) {
    position: absolute;
    left: 0.7rem;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-subtle);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 0.45rem 1.9rem 0.45rem 2.1rem;
    font-size: 0.8rem;
    height: 36px;
  }

  .search-clear {
    position: absolute;
    right: 0.45rem;
    top: 50%;
    transform: translateY(-50%);
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.2rem;
  }

  /* Error Box */
  .error-box {
    padding: 0.85rem 1rem;
    border-color: rgba(239, 68, 68, 0.4);
    color: var(--danger);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    font-size: 0.84rem;
  }

  /* Feed List */
  .feed-card {
    padding: 0;
    overflow: hidden;
  }

  .feed-header {
    padding: 0.8rem 1.1rem;
    border-bottom: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: var(--table-header-bg);
  }

  .feed-title {
    font-size: 0.82rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .feed-hint {
    font-size: 0.72rem;
    color: var(--text-subtle);
  }

  .feed-state {
    padding: 2.75rem 1rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    color: var(--text-muted);
    font-size: 0.86rem;
    text-align: center;
  }

  .tx-list {
    display: flex;
    flex-direction: column;
  }

  .tx-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.85rem;
    padding: 0.85rem 1.1rem;
    border-bottom: 1px solid var(--border-subtle);
    cursor: pointer;
    transition: background 0.15s ease;
  }

  .tx-row:last-child {
    border-bottom: none;
  }

  .tx-row:hover {
    background: var(--bg-card-hover);
  }

  .tx-row.tx-voided {
    opacity: 0.6;
  }

  .tx-row-left {
    display: flex;
    align-items: center;
    gap: 0.78rem;
    min-width: 0;
    flex: 1;
  }

  .tx-icon-circle {
    width: 38px;
    height: 38px;
    border-radius: 11px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .icon-sale {
    background: rgba(16, 185, 129, 0.14);
    color: var(--success);
  }

  .icon-exchange {
    background: rgba(235, 137, 91, 0.16);
    color: var(--palette-peach);
  }

  .icon-ppob {
    background: rgba(245, 158, 11, 0.16);
    color: #f59e0b;
  }

  .icon-transfer {
    background: rgba(59, 130, 246, 0.14);
    color: #3b82f6;
  }

  .icon-expense {
    background: rgba(239, 68, 68, 0.14);
    color: var(--danger);
  }

  .tx-content {
    min-width: 0;
    flex: 1;
  }

  .tx-top-line {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  .tx-title {
    font-size: 0.9rem;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .tx-meta-line {
    display: flex;
    align-items: center;
    gap: 0.38rem;
    margin-top: 0.2rem;
    flex-wrap: wrap;
    font-size: 0.74rem;
    color: var(--text-muted);
  }

  .tx-sub {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 360px;
  }

  .tx-sep {
    color: var(--text-subtle);
  }

  .tx-ref {
    font-size: 0.7rem;
    color: var(--text-subtle);
  }

  .tx-tag {
    font-size: 0.66rem;
    font-weight: 800;
    padding: 0.12rem 0.45rem;
    border-radius: 5px;
    display: inline-flex;
    align-items: center;
  }

  .tag-sale {
    background: rgba(16, 185, 129, 0.15);
    color: var(--success);
  }

  .tag-ppob {
    background: rgba(245, 158, 11, 0.16);
    color: #f59e0b;
  }

  .tag-exchange {
    background: rgba(235, 137, 91, 0.18);
    color: var(--palette-peach);
  }

  .tag-transfer {
    background: rgba(59, 130, 246, 0.16);
    color: #3b82f6;
  }

  .tag-expense {
    background: rgba(239, 68, 68, 0.15);
    color: var(--danger);
  }

  .void-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.66rem;
    font-weight: 800;
    padding: 0.1rem 0.42rem;
    border-radius: 5px;
    background: rgba(239, 68, 68, 0.16);
    color: var(--danger);
  }

  .ok-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.68rem;
    font-weight: 800;
    padding: 0.12rem 0.5rem;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.14);
    color: var(--success);
  }

  .tx-row-right {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    flex-shrink: 0;
  }

  .tx-amount-col {
    text-align: right;
  }

  .tx-amount {
    font-size: 0.94rem;
    font-weight: 800;
    color: var(--text-main);
    display: block;
  }

  .amt-in {
    color: var(--success);
  }

  .amt-out {
    color: var(--danger);
  }

  .tx-time-line {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.3rem;
    margin-top: 0.12rem;
  }

  .tx-time {
    font-size: 0.72rem;
    color: var(--text-subtle);
  }

  .fee-chip {
    display: inline-block;
    margin-top: 0.15rem;
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--palette-peach);
  }

  .fee-mini {
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--palette-peach);
  }

  .btn-xs {
    padding: 0.34rem 0.48rem;
    font-size: 0.74rem;
    border-radius: 8px;
  }

  .pagination-bar {
    padding: 0.8rem 1.1rem;
    border-top: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .page-info {
    font-size: 0.78rem;
    color: var(--text-muted);
    font-weight: 600;
  }

  .page-btns {
    display: flex;
    gap: 0.45rem;
  }

  /* Detail Modal */
  .detail-modal {
    max-width: 440px;
    width: calc(100% - 1.5rem);
  }

  .detail-body {
    padding: 1.1rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .detail-hero {
    text-align: center;
    padding: 0.9rem;
    border-radius: var(--radius-md);
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .detail-amount {
    font-size: 1.45rem;
    font-weight: 800;
  }

  .detail-time {
    font-size: 0.78rem;
    color: var(--text-muted);
    margin-top: 0.15rem;
  }

  .detail-rows {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    font-size: 0.84rem;
  }

  .detail-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding-bottom: 0.45rem;
    border-bottom: 1px dashed var(--border-subtle);
  }

  .detail-row span {
    color: var(--text-muted);
  }

  .detail-items-box {
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    padding: 0.7rem 0.85rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .detail-items-title {
    font-size: 0.72rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }

  .detail-item-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.82rem;
  }

  .item-name {
    font-weight: 700;
    color: var(--text-main);
  }

  .item-qty {
    font-size: 0.72rem;
    color: var(--text-muted);
  }

  .detail-note {
    background: var(--bg-input);
    border-radius: var(--radius-sm);
    padding: 0.65rem 0.8rem;
    font-size: 0.8rem;
  }

  .detail-note span {
    display: block;
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--text-muted);
    margin-bottom: 0.2rem;
  }

  :global(.spin) {
    animation: spinAnim 0.9s linear infinite;
  }

  @keyframes spinAnim {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  @media (max-width: 960px) {
    .summary-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 720px) {
    .summary-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .latest-right {
      width: 100%;
      justify-content: space-between;
    }

    .latest-amount-wrap {
      text-align: left;
    }

    .filter-controls {
      width: 100%;
      justify-content: stretch;
    }

    .search-wrap {
      max-width: none;
    }

    .tx-row {
      align-items: flex-start;
      padding: 0.8rem 0.9rem;
    }

    .tx-title {
      white-space: normal;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      -webkit-box-orient: vertical;
    }

    .tx-sub {
      max-width: 200px;
    }

    .receipt-btn {
      display: none;
    }
  }

  @media (max-width: 480px) {
    .summary-strip {
      grid-template-columns: 1fr;
    }
  }
</style>
