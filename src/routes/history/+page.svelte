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
    X,
    ChevronLeft,
    ChevronRight,
    FileText,
    CheckCircle2,
    Ban,
    Zap,
    Activity,
    TrendingUp
  } from "lucide-svelte";
  import { api } from "$lib/api";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";
  import ReceiptModal from "$lib/components/ReceiptModal.svelte";

  type TxType = "all" | "sale" | "exchange" | "ppob" | "transfer" | "expense";
  type PeriodType = "today" | "yesterday" | "7d" | "30d" | "all";

  let items = $state<any[]>([]);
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
    ui.setRefreshing(true);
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
      ui.setRefreshing(false);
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
    return () => {
      ui.setRefreshing(false);
    };
  });
</script>

<div class="history-page">
  <!-- Minimalist Header -->
  <div class="page-header">
    <div class="title-row">
      <History size={20} style="color: var(--primary);" />
      <h1 class="page-title">Riwayat Transaksi</h1>
    </div>
  </div>

  <!-- Glacier 2-Column Summary Grid -->
  <div class="summary-strip">
    <div class="glacier-stat stat-sky">
      <div class="stat-top">
        <span class="stat-label">Total Transaksi</span>
        <span class="stat-badge badge-sky"><Activity size={13} /></span>
      </div>
      <strong class="stat-value font-mono">{summary.totalCount}</strong>
      <span class="stat-note">
        {periodOptions.find((p) => p.id === activePeriod)?.label}
      </span>
    </div>

    <div class="glacier-stat stat-emerald">
      <div class="stat-top">
        <span class="stat-label">Penjualan POS</span>
        <span class="stat-badge badge-emerald"><ShoppingCart size={13} /></span>
      </div>
      <strong class="stat-value font-mono amt-in">{formatRp(summary.salesTotal)}</strong>
      <span class="stat-note">{summary.salesCount} transaksi</span>
    </div>

    <div class="glacier-stat stat-mint">
      <div class="stat-top">
        <span class="stat-label">Fee Tukar Saldo</span>
        <span class="stat-badge badge-mint"><ArrowLeftRight size={13} /></span>
      </div>
      <strong class="stat-value font-mono amt-mint">+{formatRp(summary.exchangeFeeTotal)}</strong>
      <span class="stat-note">{summary.exchangeCount} transaksi</span>
    </div>

    <div class="glacier-stat stat-profit">
      <div class="stat-top">
        <span class="stat-label">Laba Bersih</span>
        <span class="stat-badge badge-profit"><TrendingUp size={13} /></span>
      </div>
      <strong class="stat-value font-mono amt-in">+{formatRp(summary.netProfitTotal)}</strong>
      <span class="stat-note" title="Fee {formatRp(summary.exchangeFeeTotal)} + POS {formatRp(summary.salesProfitTotal)}{summary.ppobProfitTotal > 0 ? ` + PPOB ${formatRp(summary.ppobProfitTotal)}` : ''}">
        Fee {formatRp(summary.exchangeFeeTotal)} · POS {formatRp(summary.salesProfitTotal)}{#if summary.ppobProfitTotal > 0} · PPOB {formatRp(summary.ppobProfitTotal)}{/if}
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
    gap: 0.95rem;
    max-width: 1080px;
    margin: 0 auto;
    padding-bottom: 3.5rem;
  }

  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .title-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .page-title {
    font-size: 1.32rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-main);
  }

  /* Glacier 2-Column Summary Grid */
  .summary-strip {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.72rem;
  }

  .glacier-stat {
    position: relative;
    overflow: hidden;
    padding: 0.9rem 0.95rem;
    border-radius: 16px;
    display: flex;
    flex-direction: column;
    gap: 0.28rem;
    min-width: 0;
    background: linear-gradient(
      145deg,
      rgba(224, 242, 254, 0.085) 0%,
      rgba(15, 23, 42, 0.68) 48%,
      rgba(15, 23, 42, 0.82) 100%
    );
    backdrop-filter: blur(20px) saturate(155%);
    -webkit-backdrop-filter: blur(20px) saturate(155%);
    border: 1px solid rgba(186, 230, 253, 0.16);
    box-shadow:
      0 8px 24px -6px rgba(2, 6, 23, 0.45),
      inset 0 1px 0 rgba(255, 255, 255, 0.14),
      inset 0 -1px 0 rgba(56, 189, 248, 0.06);
    transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
  }

  .glacier-stat::before {
    content: "";
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: linear-gradient(
      125deg,
      rgba(255, 255, 255, 0.1) 0%,
      rgba(186, 230, 253, 0.04) 28%,
      transparent 58%
    );
  }

  .glacier-stat::after {
    content: "";
    position: absolute;
    top: -32px;
    right: -28px;
    width: 88px;
    height: 88px;
    border-radius: 999px;
    pointer-events: none;
    filter: blur(22px);
    opacity: 0.34;
    transition: opacity 0.2s ease;
  }

  .glacier-stat:hover {
    transform: translateY(-2px);
    border-color: rgba(125, 211, 252, 0.32);
    box-shadow:
      0 12px 28px -6px rgba(2, 6, 23, 0.52),
      inset 0 1px 0 rgba(255, 255, 255, 0.2);
  }

  .glacier-stat:hover::after {
    opacity: 0.5;
  }

  .stat-sky::after {
    background: #38bdf8;
  }

  .stat-emerald::after {
    background: #34d399;
  }

  .stat-mint::after {
    background: #2dd4bf;
  }

  .stat-profit {
    border-color: rgba(52, 211, 153, 0.28);
    background: linear-gradient(
      145deg,
      rgba(45, 212, 191, 0.13) 0%,
      rgba(15, 23, 42, 0.68) 52%,
      rgba(15, 23, 42, 0.84) 100%
    );
  }

  .stat-profit::after {
    background: #34d399;
    opacity: 0.42;
  }

  :global([data-theme="light"]) .glacier-stat {
    background: linear-gradient(
      145deg,
      rgba(255, 255, 255, 0.92) 0%,
      rgba(240, 249, 255, 0.78) 55%,
      rgba(224, 242, 254, 0.64) 100%
    );
    border: 1px solid rgba(148, 163, 184, 0.28);
    box-shadow:
      0 6px 20px -6px rgba(15, 23, 42, 0.08),
      inset 0 1px 0 rgba(255, 255, 255, 0.96);
  }

  :global([data-theme="light"]) .glacier-stat::before {
    background: linear-gradient(
      125deg,
      rgba(255, 255, 255, 0.7) 0%,
      rgba(255, 255, 255, 0.15) 35%,
      transparent 65%
    );
  }

  :global([data-theme="light"]) .glacier-stat::after {
    opacity: 0.22;
  }

  :global([data-theme="light"]) .stat-profit {
    border-color: rgba(16, 185, 129, 0.34);
    background: linear-gradient(
      145deg,
      rgba(236, 253, 245, 0.9) 0%,
      rgba(240, 249, 255, 0.8) 55%,
      rgba(255, 255, 255, 0.85) 100%
    );
  }

  .stat-top {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .stat-badge {
    width: 24px;
    height: 24px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    border: 1px solid rgba(255, 255, 255, 0.08);
  }

  .badge-sky {
    background: rgba(56, 189, 248, 0.14);
    color: var(--primary);
  }

  .badge-emerald {
    background: rgba(52, 211, 153, 0.14);
    color: var(--success);
  }

  .badge-mint {
    background: rgba(45, 212, 191, 0.15);
    color: var(--palette-peach);
  }

  .badge-profit {
    background: rgba(52, 211, 153, 0.18);
    color: var(--success);
  }

  .stat-label {
    font-size: 0.66rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .stat-value {
    position: relative;
    z-index: 1;
    font-size: clamp(0.98rem, 3.6vw, 1.24rem);
    font-weight: 800;
    color: var(--text-main);
    letter-spacing: -0.02em;
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .amt-mint {
    color: var(--palette-peach);
  }

  .stat-note {
    position: relative;
    z-index: 1;
    font-size: 0.7rem;
    color: var(--text-subtle);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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
    border-color: rgba(56, 189, 248, 0.4);
  }

  .pill-btn.pill-active {
    background: var(--primary-gradient);
    color: #fff;
    border-color: transparent;
    box-shadow: 0 3px 10px rgba(14, 165, 233, 0.32);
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

  @media (max-width: 720px) {
    .summary-strip {
      gap: 0.6rem;
    }

    .glacier-stat {
      padding: 0.8rem 0.82rem;
      border-radius: 14px;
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
</style>
