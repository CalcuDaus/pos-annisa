<script lang="ts">
  import { onMount } from "svelte";
  import { ReceiptText, Plus, X, Sparkles, Undo2, ShieldCheck } from "lucide-svelte";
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
