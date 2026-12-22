<script lang="ts">
  import { onMount } from "svelte";
  import { ReceiptText, Plus, X, Sparkles, Undo2, ShieldCheck, CalendarDays, CalendarRange, Wallet, Tag } from "lucide-svelte";
  import { api, API_URL, getStoredToken } from "$lib/api";
  import { alertSuccess, alertError, Swal } from "$lib/swal";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  let expenses = $state<any[]>([]);
  let accounts = $state<any[]>([]);
  let showModal = $state(false);
  let amount = $state(20000);
  let category = $state("Operasional Toko");
  let description = $state("");
  let selectedAccountId = $state<number>(0);
  let isSubmitting = $state(false);

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val || 0);
  }

  function isCashName(name: string): boolean {
    const l = (name || "").toLowerCase();
    return l.includes("kas") || l.includes("tunai") || l.includes("laci") || l.includes("cash");
  }

  function isVoidedExpense(exp: any): boolean {
    return /\[void/i.test(String(exp?.description || ""));
  }

  function parseExpenseDate(exp: any): Date | null {
    const raw = exp?.date || exp?.created_at;
    if (!raw) return null;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  let expenseSummary = $derived.by(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const curDate = now.getDate();

    let todayTotal = 0;
    let todayCount = 0;
    let monthTotal = 0;
    let monthCount = 0;
    let allTotal = 0;
    let allCount = 0;
    const byCategory = new Map<string, number>();

    for (const exp of expenses) {
      if (isVoidedExpense(exp)) continue;
      const amt = Number(exp.amount || 0);
      allTotal += amt;
      allCount += 1;

      const cat = String(exp.category || "Lainnya");
      byCategory.set(cat, (byCategory.get(cat) || 0) + amt);

      const dt = parseExpenseDate(exp);
      if (dt) {
        if (dt.getFullYear() === curYear && dt.getMonth() === curMonth) {
          monthTotal += amt;
          monthCount += 1;
          if (dt.getDate() === curDate) {
            todayTotal += amt;
            todayCount += 1;
          }
        }
      }
    }

    let topCategory = "-";
    let topCategoryTotal = 0;
    for (const [cat, total] of byCategory.entries()) {
      if (total > topCategoryTotal) {
        topCategory = cat;
        topCategoryTotal = total;
      }
    }
    const topCategoryPct = allTotal > 0 ? Math.round((topCategoryTotal / allTotal) * 100) : 0;

    return {
      todayTotal,
      todayCount,
      monthTotal,
      monthCount,
      allTotal,
      allCount,
      topCategory,
      topCategoryTotal,
      topCategoryPct,
    };
  });

  async function loadData() {
    try {
      const bParam = branch.activeBranchId && branch.activeBranchId !== "all" ? { branchId: branch.activeBranchId } : {};
      const [expRes, accRes] = await Promise.all([
        (api.api.v1.expenses as any).get({ query: bParam }),
        (api.api.v1.accounts as any).get({ query: bParam }),
      ]);
      if (expRes.data?.success && expRes.data.data) expenses = expRes.data.data;
      if (accRes.data?.success && Array.isArray(accRes.data.data)) {
        accounts = accRes.data.data;
        if (!selectedAccountId || !accounts.some((a) => a.id === selectedAccountId)) {
          const defaultAcc = accounts.find((a) => isCashName(a.account_name)) || accounts[0];
          selectedAccountId = defaultAcc?.id || 0;
        }
      }
    } catch (e) {
      console.error(e);
    }
  }

  async function handleAddExpense(e: Event) {
    e.preventDefault();
    if (!amount || amount <= 0) {
      alertError("Nominal Tidak Valid", "Masukkan nominal pengeluaran lebih dari Rp 0.");
      return;
    }

    isSubmitting = true;
    try {
      const res = await (api.api.v1.expenses as any).post({
        date: new Date().toISOString().split("T")[0],
        amount: Number(amount),
        category,
        description,
        accountId: selectedAccountId || undefined,
        branchId: branch.activeBranchId || "all",
        clientTxId: `manual-exp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      });

      if (res.data?.success) {
        showModal = false;
        description = "";
        alertSuccess(
          "Pengeluaran Dicatat!",
          selectedAccountId
            ? "Saldo rekening sumber telah terpotong otomatis (Selisih Rp 0)."
            : "Pengeluaran telah tersimpan."
        );
        ui.notifyDataChanged();
        await loadData();
      } else {
        alertError("Gagal Simpan", res.data?.error?.message || "Terjadi kesalahan");
      }
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleVoidExpense(exp: any) {
    const confirm = await Swal.fire({
      title: "Batalkan Pengeluaran Ini?",
      text: exp.account_name
        ? `Nominal ${formatRp(exp.amount)} akan dikembalikan ke saldo "${exp.account_name}" (Selisih Rp 0).`
        : `Data pengeluaran ${formatRp(exp.amount)} akan dihapus.`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      confirmButtonText: "Ya, Batalkan",
      cancelButtonText: "Tutup",
      background: "var(--modal-bg, #221a1a)",
      color: "var(--text-main, #fdf6f2)",
    });
    if (!confirm.isConfirmed) return;

    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["authorization"] = `Bearer ${token}`;
      const res = await fetch(`${API_URL}/api/v1/expenses/${exp.id}/void`, {
        method: "POST",
        headers,
        body: JSON.stringify({ reason: "Dibatalkan dari halaman pengeluaran" }),
      });
      const json = await res.json();
      if (json?.success) {
        alertSuccess("Dibatalkan!", json.message || "Pengeluaran telah dibatalkan.");
        ui.notifyDataChanged();
        await loadData();
      } else {
        alertError("Gagal", json?.error?.message || "Gagal membatalkan pengeluaran.");
      }
    } catch (err: any) {
      alertError("Error", err.message);
    }
  }

  $effect(() => {
    const _b = branch.activeBranchId;
    const _v = ui.dataVersion;
    loadData();
  });

  onMount(() => {
    loadData();
  });
</script>

<div style="display: flex; flex-direction: column; gap: 1.5rem;">
  <div class="page-header" style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 1rem;">
    <div>
      <h1 style="font-size: 1.75rem; font-weight: 800;">Pengeluaran Operasional</h1>
      <p style="color: var(--text-muted); font-size: 0.875rem;">
        Catat beban operasional & potong saldo rekening sumber secara otomatis agar pembukuan selalu selisih Rp 0.
      </p>
    </div>
    <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
      <button type="button" class="btn btn-outline" onclick={() => ui.openAiDrawer()}>
        <Sparkles size={16} /> Catat via Chat AI
      </button>
      <button type="button" class="btn btn-danger" onclick={() => (showModal = true)}>
        <Plus size={18} /> Catat Pengeluaran Manual
      </button>
    </div>
  </div>

  <!-- Glacier Summary Cards -->
  <div class="exp-summary-grid">
    <div class="exp-stat-card stat-rose">
      <div class="exp-stat-head">
        <span class="exp-stat-label">Hari Ini</span>
        <span class="exp-stat-icon icon-rose"><CalendarDays size={14} /></span>
      </div>
      <strong class="exp-stat-value font-mono text-danger">
        {expenseSummary.todayTotal > 0 ? `-${formatRp(expenseSummary.todayTotal)}` : formatRp(0)}
      </strong>
      <span class="exp-stat-note">{expenseSummary.todayCount} transaksi hari ini</span>
    </div>

    <div class="exp-stat-card stat-amber">
      <div class="exp-stat-head">
        <span class="exp-stat-label">Bulan Ini</span>
        <span class="exp-stat-icon icon-amber"><CalendarRange size={14} /></span>
      </div>
      <strong class="exp-stat-value font-mono text-danger">
        {expenseSummary.monthTotal > 0 ? `-${formatRp(expenseSummary.monthTotal)}` : formatRp(0)}
      </strong>
      <span class="exp-stat-note">{expenseSummary.monthCount} transaksi bulan ini</span>
    </div>

    <div class="exp-stat-card stat-sky">
      <div class="exp-stat-head">
        <span class="exp-stat-label">Total Tercatat</span>
        <span class="exp-stat-icon icon-sky"><Wallet size={14} /></span>
      </div>
      <strong class="exp-stat-value font-mono">
        {expenseSummary.allTotal > 0 ? `-${formatRp(expenseSummary.allTotal)}` : formatRp(0)}
      </strong>
      <span class="exp-stat-note">{expenseSummary.allCount} pengeluaran aktif</span>
    </div>

    <div class="exp-stat-card stat-indigo">
      <div class="exp-stat-head">
        <span class="exp-stat-label">Kategori Terbesar</span>
        <span class="exp-stat-icon icon-indigo"><Tag size={14} /></span>
      </div>
      <strong class="exp-stat-value exp-stat-cat" title={expenseSummary.topCategory}>
        {expenseSummary.topCategory}
      </strong>
      <span class="exp-stat-note font-mono">
        {expenseSummary.topCategoryTotal > 0
          ? `${formatRp(expenseSummary.topCategoryTotal)} (${expenseSummary.topCategoryPct}%)`
          : "Belum ada data"}
      </span>
    </div>
  </div>

  <div class="card">
    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Kategori</th>
            <th>Sumber Rekening</th>
            <th class="text-right">Jumlah</th>
            <th>Keterangan</th>
            <th class="text-right">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {#if expenses.length === 0}
            <tr><td colspan="6" class="text-center text-muted" style="padding: 2rem;">Belum ada pengeluaran dicatat.</td></tr>
          {:else}
            {#each expenses as exp}
              <tr>
                <td class="font-mono text-xs">{exp.date}</td>
                <td><span class="badge badge-warning">{exp.category}</span></td>
                <td>
                  {#if exp.account_name}
                    <span class="badge badge-primary">{exp.account_name}</span>
                  {:else}
                    <span class="text-xs text-muted">Non-rekening</span>
                  {/if}
                </td>
                <td class="text-right font-mono font-bold text-danger">-{formatRp(exp.amount)}</td>
                <td class="text-muted text-sm">{exp.description || "-"}</td>
                <td class="text-right">
                  <button
                    type="button"
                    class="btn btn-outline btn-sm"
                    title="Batalkan & kembalikan saldo"
                    onclick={() => handleVoidExpense(exp)}
                  >
                    <Undo2 size={13} /> Batal
                  </button>
                </td>
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
    </div>
  </div>
</div>

{#if showModal}
  <div class="modal-backdrop">
    <div class="modal-dialog">
      <div class="modal-header">
        <h3 style="font-size: 1.15rem; font-weight: 700;">Catat Pengeluaran Toko</h3>
        <button class="btn btn-outline btn-sm" onclick={() => (showModal = false)} style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"><X size={15} /></button>
      </div>
      <form onsubmit={handleAddExpense}>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 0.75rem;">
          <div class="form-group">
            <label class="form-label">Sumber Rekening Pembayaran (Anti-Selisih)</label>
            <select bind:value={selectedAccountId} class="select">
              {#each accounts as acc}
                <option value={acc.id}>{acc.account_name} — Saldo: {formatRp(acc.balance)}</option>
              {/each}
              {#if accounts.length === 0}
                <option value={0}>Belum ada rekening aktif</option>
              {/if}
            </select>
            <span class="text-xs text-success" style="display: inline-flex; align-items: center; gap: 0.25rem; margin-top: 0.25rem;">
              <ShieldCheck size={12} /> Saldo rekening dipilih akan otomatis berkurang & tercatat di mutasi.
            </span>
          </div>
          <div class="form-group">
            <label class="form-label">Kategori Pengeluaran</label>
            <select bind:value={category} class="select">
              <option value="Operasional Toko">Operasional Toko</option>
              <option value="Listrik & Internet">Listrik & Internet</option>
              <option value="Makan Kasir">Makan Kasir</option>
              <option value="Sewa Tempat">Sewa Tempat</option>
              <option value="Belanja Stok">Belanja Stok</option>
              <option value="Biaya Transfer Antar Bank">Biaya Transfer Antar Bank</option>
              <option value="Lainnya">Lainnya</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Nominal Pengeluaran (Rp)</label>
            <input type="number" bind:value={amount} class="input input-lg font-mono" min="500" step="500" required />
          </div>
          <div class="form-group">
            <label class="form-label">Keterangan / Rincian</label>
            <input bind:value={description} class="input text-sm" placeholder="Rincian pengeluaran..." />
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick={() => (showModal = false)}>Batal</button>
          <button type="submit" class="btn btn-danger" disabled={isSubmitting}>
            {isSubmitting ? "Menyimpan..." : "Simpan Pengeluaran"}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<style>
  .exp-summary-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.85rem;
  }

  .exp-stat-card {
    position: relative;
    overflow: hidden;
    padding: 0.95rem 1.05rem;
    border-radius: 16px;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    min-width: 0;
    background: linear-gradient(
      145deg,
      rgba(224, 242, 254, 0.08) 0%,
      rgba(15, 23, 42, 0.68) 50%,
      rgba(15, 23, 42, 0.82) 100%
    );
    backdrop-filter: blur(18px) saturate(150%);
    -webkit-backdrop-filter: blur(18px) saturate(150%);
    border: 1px solid rgba(186, 230, 253, 0.16);
    box-shadow:
      0 8px 22px -6px rgba(2, 6, 23, 0.4),
      inset 0 1px 0 rgba(255, 255, 255, 0.12);
    transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
  }

  .exp-stat-card::after {
    content: "";
    position: absolute;
    top: -30px;
    right: -26px;
    width: 82px;
    height: 82px;
    border-radius: 999px;
    pointer-events: none;
    filter: blur(22px);
    opacity: 0.3;
  }

  .exp-stat-card:hover {
    transform: translateY(-2px);
    border-color: rgba(125, 211, 252, 0.32);
  }

  .stat-rose::after { background: #fb7185; }
  .stat-amber::after { background: #fbbf24; }
  .stat-sky::after { background: #38bdf8; }
  .stat-indigo::after { background: #818cf8; }

  :global([data-theme="light"]) .exp-stat-card {
    background: linear-gradient(
      145deg,
      rgba(255, 255, 255, 0.94) 0%,
      rgba(240, 249, 255, 0.78) 55%,
      rgba(224, 242, 254, 0.58) 100%
    );
    border: 1px solid rgba(148, 163, 184, 0.26);
    box-shadow:
      0 6px 20px -6px rgba(15, 23, 42, 0.07),
      inset 0 1px 0 rgba(255, 255, 255, 0.96);
  }

  :global([data-theme="light"]) .exp-stat-card::after {
    opacity: 0.2;
  }

  .exp-stat-head {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem;
  }

  .exp-stat-label {
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .exp-stat-icon {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .icon-rose { background: rgba(244, 63, 94, 0.14); color: var(--danger); }
  .icon-amber { background: rgba(245, 158, 11, 0.15); color: var(--warning); }
  .icon-sky { background: rgba(56, 189, 248, 0.14); color: var(--primary); }
  .icon-indigo { background: rgba(129, 140, 248, 0.15); color: var(--accent); }

  .exp-stat-value {
    position: relative;
    z-index: 1;
    font-size: clamp(1rem, 2.2vw, 1.24rem);
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-main);
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .exp-stat-cat {
    font-size: clamp(0.92rem, 2vw, 1.08rem);
  }

  .exp-stat-note {
    position: relative;
    z-index: 1;
    font-size: 0.72rem;
    color: var(--text-subtle);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @media (max-width: 960px) {
    .exp-summary-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.65rem;
    }

    .exp-stat-card {
      padding: 0.82rem 0.88rem;
      border-radius: 14px;
    }
  }
</style>
