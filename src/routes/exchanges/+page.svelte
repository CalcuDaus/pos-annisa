<script lang="ts">
  import { onMount } from "svelte";
  import {
    ArrowLeftRight,
    Check,
    Sparkles,
    Coins,
    Wallet,
    CreditCard,
    Building2,
    Search,
    Filter,
    ChevronLeft,
    ChevronRight,
    Calendar,
    RefreshCw,
    Receipt,
    AlertCircle,
    ArrowRight,
    Printer,
    Share2,
    X,
    User,
    Phone,
    Calculator,
    Plus,
    RotateCcw,
    CheckCircle2,
    AlertTriangle,
    TrendingUp,
    Ban,
    Undo2,
    ShieldCheck,
    PlusCircle,
    Zap
  } from "lucide-svelte";
  import { api, API_URL, getStoredToken } from "$lib/api";
  import { alertSuccess, alertError, alertWarning, Swal } from "$lib/swal";
  import { branch } from "$lib/stores/branch.svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { ui } from "$lib/stores/ui.svelte";

  // Form States
  let type = $state<"cash_to_digital" | "digital_to_cash" | "ppob_profit">("cash_to_digital");
  let feeSettlement = $state<"deduct_cash" | "add_digital">("deduct_cash");
  let principalAmount = $state<number>(100000);
  let selectedAccountId = $state<number>(0);
  let selectedCashAccountId = $state<number>(0);
  let ensuringCash = $state(false);
  let customerName = $state("");
  let customerPhone = $state("");
  let note = $state("");

  // PPOB / Tagihan Profit-Only States
  let ppobServiceName = $state("Bayar Tagihan Listrik PLN");
  let ppobInputMode = $state<"rate" | "calculator">("rate");
  let ppobProfitAmount = $state<number>(2000);
  let ppobBillAmount = $state<number | null>(null);
  let ppobSellingPrice = $state<number | null>(null);
  let ppobAccountId = $state<number>(0); // 0 = Catat Laba Saja (tidak ubah saldo rekening)
  let ppobHistory = $state<any[]>([]);

  const ppobServicePresets = [
    "Bayar Tagihan Listrik PLN",
    "Token Listrik PLN",
    "Bayar PDAM",
    "Bayar BPJS",
    "Pulsa / Paket Data",
    "Tagihan / PPOB Lainnya",
  ];

  const ppobRatePresets = [
    { label: "Rp 1.500", val: 1500 },
    { label: "Rp 2.000", val: 2000 },
    { label: "Rp 2.500", val: 2500 },
    { label: "Rp 3.000", val: 3000 },
    { label: "Rp 4.000", val: 4000 },
    { label: "Rp 5.000", val: 5000 },
  ];

  // Fee Calculation & Custom Fee Override
  let feeMode = $state<"auto" | "custom">("auto");
  let customFeeInput = $state<number>(3000);
  let calculatedFee = $state<number>(3000);
  let isSubmitting = $state(false);
  let loadingData = $state(true);

  // Accounts & History
  let accounts = $state<any[]>([]);
  let history = $state<any[]>([]);

  // Receipt Modal State
  let showReceiptModal = $state(false);
  let lastTransactionReceipt = $state<any>(null);

  // Quick Amount Suggestions (Super Lengkap)
  const quickAmountSuggestions = [
    { label: "20 Rb", val: 20000 },
    { label: "50 Rb", val: 50000 },
    { label: "100 Rb", val: 100000 },
    { label: "150 Rb", val: 150000 },
    { label: "200 Rb", val: 200000 },
    { label: "250 Rb", val: 250000 },
    { label: "300 Rb", val: 300000 },
    { label: "500 Rb", val: 500000 },
    { label: "750 Rb", val: 750000 },
    { label: "1 Jt", val: 1000000 },
    { label: "1.5 Jt", val: 1500000 },
    { label: "2 Jt", val: 2000000 },
    { label: "2.5 Jt", val: 2500000 },
    { label: "3 Jt", val: 3000000 },
    { label: "5 Jt", val: 5000000 },
  ];

  // Quick Fee Suggestions
  const quickFeePresets = [
    { label: "Otomatis", mode: "auto", val: 0 },
    { label: "Gratis (Rp 0)", mode: "custom", val: 0 },
    { label: "Rp 2.000", mode: "custom", val: 2000 },
    { label: "Rp 3.000", mode: "custom", val: 3000 },
    { label: "Rp 5.000", mode: "custom", val: 5000 },
    { label: "Rp 10.000", mode: "custom", val: 10000 },
  ];

  // History Filter & Pagination States (5 Hari Terakhir)
  let filterType = $state<"all" | "cash_to_digital" | "digital_to_cash" | "ppob_profit">("all");
  let searchQuery = $state("");
  let currentPage = $state(1);
  const itemsPerPage = 6;

  // Cutoff 5 Hari Terakhir
  function getFiveDaysAgo(): Date {
    const d = new Date();
    d.setDate(d.getDate() - 5);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const fiveDaysCutoff = getFiveDaysAgo();
  const fiveDaysFormatted = new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(fiveDaysCutoff);

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val || 0);
  }

  function isCashAccount(name: string): boolean {
    const lower = (name || "").toLowerCase();
    return (
      lower.includes("kas") || lower.includes("tunai") || lower.includes("laci")
    );
  }

  function getAccountIcon(name: string) {
    const lower = (name || "").toLowerCase();
    if (
      lower.includes("kas") ||
      lower.includes("tunai") ||
      lower.includes("laci")
    )
      return Coins;
    if (
      lower.includes("dana") ||
      lower.includes("gopay") ||
      lower.includes("ovo") ||
      lower.includes("shopeepay")
    )
      return Wallet;
    if (
      lower.includes("seabank") ||
      lower.includes("jago") ||
      lower.includes("blu") ||
      lower.includes("digital")
    )
      return CreditCard;
    return Building2;
  }

  // Active fee calculation & Zero-Selisih double-entry preview
  let activeAdminFee = $derived(
    feeMode === "custom" ? Number(customFeeInput || 0) : calculatedFee,
  );

  let settlementPreview = $derived.by(() => {
    const p = Math.max(0, Math.round(Number(principalAmount || 0)));
    const f = Math.max(0, Math.round(Number(activeAdminFee || 0)));
    if (type === "cash_to_digital") {
      return {
        digitalDelta: -p,
        cashDelta: p + f,
        totalCustomerAmount: p + f,
        netAssetDelta: f,
        selisih: 0,
      };
    }
    if (feeSettlement === "add_digital") {
      return {
        digitalDelta: p + f,
        cashDelta: -p,
        totalCustomerAmount: p + f,
        netAssetDelta: f,
        selisih: 0,
      };
    }
    return {
      digitalDelta: p,
      cashDelta: -(p - f),
      totalCustomerAmount: p,
      netAssetDelta: f,
      selisih: 0,
    };
  });

  let totalTransaction = $derived(settlementPreview.totalCustomerAmount);

  // PPOB smart rounding calculator & effective profit
  let ppobRoundingSuggestions = $derived.by(() => {
    const bill = Math.round(Number(ppobBillAmount || 0));
    if (bill <= 0) return [];
    const baseCeil = Math.ceil((bill + 1000) / 1000) * 1000;
    const candidates = [
      baseCeil,
      baseCeil + 1000,
      baseCeil + 2000,
      Math.ceil((bill + 2000) / 5000) * 5000,
    ];
    const unique = Array.from(new Set(candidates))
      .filter((sell) => sell > bill)
      .sort((a, b) => a - b)
      .slice(0, 4);
    return unique.map((sell) => ({
      sellingPrice: sell,
      profit: sell - bill,
    }));
  });

  let effectivePpobProfit = $derived.by(() => {
    if (ppobInputMode === "calculator") {
      const bill = Math.round(Number(ppobBillAmount || 0));
      const sell = Math.round(Number(ppobSellingPrice || 0));
      if (bill > 0 && sell > bill) return sell - bill;
      return 0;
    }
    return Math.max(0, Math.round(Number(ppobProfitAmount || 0)));
  });

  let selectedPpobAccount = $derived(
    ppobAccountId > 0 ? accounts.find((a) => a.id === ppobAccountId) || null : null
  );

  // Accounts filtering (strictly separated Digital vs Cash to guarantee ZERO selisih)
  let activeAccounts = $derived(accounts.filter((a) => a.is_active));
  let digitalAccounts = $derived(
    activeAccounts.filter((a) => !isCashAccount(a.account_name))
  );
  let cashAccounts = $derived(
    activeAccounts.filter((a) => isCashAccount(a.account_name))
  );
  let displayAccounts = $derived(
    digitalAccounts.length > 0 ? digitalAccounts : activeAccounts.length > 0 ? activeAccounts : accounts,
  );

  let currentSelectedAccount = $derived(
    accounts.find((a) => a.id === selectedAccountId) || displayAccounts[0],
  );
  let currentCashAccount = $derived(
    accounts.find((a) => a.id === selectedCashAccountId) || cashAccounts[0] || null,
  );

  // Balance sufficiency check
  let isBalanceInsufficient = $derived.by(() => {
    if (type === "cash_to_digital") {
      if (!currentSelectedAccount) return false;
      return Number(currentSelectedAccount.balance || 0) < Math.abs(settlementPreview.digitalDelta);
    }
    if (!currentCashAccount) return false;
    return Number(currentCashAccount.balance || 0) < Math.abs(settlementPreview.cashDelta);
  });

  function isVoided(ex: any): boolean {
    const noteUpper = (ex?.note || "").toUpperCase();
    return noteUpper.includes("[VOID") || noteUpper.includes("[BATAL");
  }

  // Combine exchange + PPOB profit history sorted newest first (5 Hari Terakhir)
  let combinedHistory = $derived.by(() => {
    const normalizedPpob = (ppobHistory || []).map((p) => ({
      id: p.id,
      reference_no: `PPOB-${p.id}`,
      type: "ppob_profit",
      principal_amount: 0,
      admin_fee: Number(p.amount || 0),
      total_received: Number(p.amount || 0),
      note: p.description || "Untung Tagihan / PPOB",
      created_at: p.created_at,
      account_id: p.source_id ? Number(p.source_id) : null,
      digital_account: {
        account_name: p.source_id
          ? accounts.find((a) => a.id === Number(p.source_id))?.account_name || "Masuk Rekening"
          : "Catat Laba Saja (Anti-Selisih)",
      },
      isPpob: true,
    }));
    return [...history, ...normalizedPpob].sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );
  });

  // Filter 5 Hari Terakhir
  let last5DaysHistory = $derived(
    combinedHistory.filter((ex) => {
      if (!ex.created_at) return true;
      const exDate = new Date(ex.created_at);
      return exDate >= fiveDaysCutoff;
    }),
  );

  // Today stats for cashier summary (Exclude Voided)
  let todaySummary = $derived.by(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const todayItems = combinedHistory.filter((h) => {
      if (!h.created_at) return false;
      const d = new Date(h.created_at);
      return !isNaN(d.getTime()) && d >= today && d < tomorrow && !isVoided(h);
    });
    const count = todayItems.length;
    const volume = todayItems.reduce(
      (s, h) => s + Number(h.principal_amount || 0),
      0,
    );
    const profit = todayItems.reduce((s, h) => s + Number(h.admin_fee || 0), 0);
    const ppobProfit = todayItems
      .filter((h) => h.type === "ppob_profit")
      .reduce((s, h) => s + Number(h.admin_fee || 0), 0);
    return { count, volume, profit, ppobProfit };
  });

  // Search & Type filter
  let filteredHistory = $derived(
    last5DaysHistory.filter((ex) => {
      if (filterType !== "all" && ex.type !== filterType) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchRef = (ex.reference_no || "").toLowerCase().includes(q);
        const matchNote = (ex.note || "").toLowerCase().includes(q);
        const matchCash = (ex.cash_account?.account_name || "")
          .toLowerCase()
          .includes(q);
        const matchDig = (ex.digital_account?.account_name || "")
          .toLowerCase()
          .includes(q);
        if (!matchRef && !matchNote && !matchCash && !matchDig) {
          return false;
        }
      }
      return true;
    }),
  );

  let totalPages = $derived(
    Math.max(1, Math.ceil(filteredHistory.length / itemsPerPage)),
  );
  let paginatedHistory = $derived(
    filteredHistory.slice(
      (currentPage - 1) * itemsPerPage,
      currentPage * itemsPerPage,
    ),
  );

  async function calculateFee() {
    if (!principalAmount || principalAmount <= 0) {
      calculatedFee = 0;
      return;
    }
    try {
      const res = await api.api.v1.exchanges["calculate-fee"].get({
        query: { amount: principalAmount },
      });
      if (res.data?.success && res.data.data) {
        calculatedFee = res.data.data.fee;
        if (feeMode === "auto") {
          customFeeInput = res.data.data.fee;
        }
      }
    } catch (e) {
      console.error("Gagal hitung fee:", e);
    }
  }

  function setAmount(val: number) {
    principalAmount = val;
    calculateFee();
  }

  function addAmount(delta: number) {
    principalAmount = Math.max(0, (principalAmount || 0) + delta);
    calculateFee();
  }

  function setFeePreset(preset: (typeof quickFeePresets)[0]) {
    feeMode = preset.mode as any;
    if (preset.mode === "custom") {
      customFeeInput = preset.val;
    } else {
      calculateFee();
    }
  }

  async function loadData() {
    loadingData = true;
    try {
      const queryParam: any = { all: "true" };
      const activeBr = branch.activeBranchId || "all";
      if (activeBr !== "all") {
        queryParam.branchId = activeBr;
      }
      const token = getStoredToken();
      const authHeaders: Record<string, string> = {};
      if (token) authHeaders["authorization"] = `Bearer ${token}`;

      const [accRes, exRes, ppobRes] = await Promise.all([
        (api.api.v1.accounts as any).get({ query: queryParam }),
        api.api.v1.exchanges.get(),
        fetch(`${API_URL}/api/v1/exchanges/ppob-profit?branchId=${encodeURIComponent(activeBr)}`, {
          headers: authHeaders,
        })
          .then((r) => r.json())
          .catch(() => null),
      ]);
      if (accRes.data?.success && Array.isArray(accRes.data.data)) {
        accounts = accRes.data.data;
        const activeDig = accounts.filter((a) => a.is_active && !isCashAccount(a.account_name));
        const activeCash = accounts.filter((a) => a.is_active && isCashAccount(a.account_name));

        if (!selectedAccountId || !activeDig.some((a) => a.id === selectedAccountId)) {
          const defaultAcc = activeDig[0] || accounts.find((a) => a.is_active) || accounts[0];
          if (defaultAcc) selectedAccountId = defaultAcc.id;
        }
        if (!selectedCashAccountId || !activeCash.some((a) => a.id === selectedCashAccountId)) {
          selectedCashAccountId = activeCash[0]?.id || 0;
        }
      }
      if (exRes.data?.success && exRes.data.data) {
        history = exRes.data.data;
      }
      if (ppobRes?.success && Array.isArray(ppobRes.data)) {
        ppobHistory = ppobRes.data;
      }
    } catch (e) {
      console.error("Gagal muat data exchange:", e);
    } finally {
      loadingData = false;
    }
  }

  $effect(() => {
    const _ = branch.activeBranchId;
    const _v = ui.dataVersion;
    loadData();
  });

  async function handleEnsureCashDrawer() {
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
        selectedCashAccountId = json.data.account.id;
        alertSuccess("Laci Kas Tunai Aktif!", `Rekening "${json.data.account.account_name}" siap digunakan.`);
        ui.notifyDataChanged();
        await loadData();
      } else {
        alertError("Gagal", json?.error?.message || "Tidak dapat membuat laci kas tunai.");
      }
    } catch (err: any) {
      alertError("Error", err.message);
    } finally {
      ensuringCash = false;
    }
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();

    // Branch: Profit-Only PPOB / Tagihan (e.g., Bayar Listrik PLN, PDAM, BPJS)
    if (type === "ppob_profit") {
      const profit = effectivePpobProfit;
      if (!profit || profit <= 0) {
        alertError(
          "Untung Belum Valid",
          ppobInputMode === "calculator"
            ? "Pastikan Harga Jual lebih besar dari Nominal Tagihan agar untung > Rp 0."
            : "Masukkan nominal untung PPOB / tagihan di atas Rp 0."
        );
        return;
      }

      isSubmitting = true;
      try {
        const token = getStoredToken();
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (token) headers["authorization"] = `Bearer ${token}`;

        const res = await fetch(`${API_URL}/api/v1/exchanges/ppob-profit`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            serviceName: ppobServiceName.trim() || "Bayar Tagihan Listrik PLN",
            profitAmount: profit,
            billAmount:
              ppobInputMode === "calculator" && ppobBillAmount && ppobBillAmount > 0
                ? Math.round(Number(ppobBillAmount))
                : undefined,
            sellingPrice:
              ppobInputMode === "calculator" && ppobSellingPrice && ppobSellingPrice > 0
                ? Math.round(Number(ppobSellingPrice))
                : undefined,
            accountId: ppobAccountId > 0 ? ppobAccountId : null,
            branchId: branch.activeBranchId || "all",
            customerName: customerName.trim() || undefined,
            note: note.trim() || undefined,
            clientTxId: `manual-ppob-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          }),
        });
        const json = await res.json();
        if (json?.success) {
          alertSuccess(
            "Untung Tagihan Tercatat!",
            `${ppobServiceName} • Laba +${formatRp(profit)} (${
              selectedPpobAccount
                ? `Masuk ke ${selectedPpobAccount.account_name}`
                : "Catat Laba Saja — Saldo rekening tidak diubah, Selisih Rp 0"
            }).`
          );
          ppobBillAmount = null;
          ppobSellingPrice = null;
          customerName = "";
          note = "";
          ui.notifyDataChanged();
          await loadData();
        } else {
          alertError("Gagal Mencatat", json?.error?.message || "Terjadi kesalahan saat menyimpan laba PPOB.");
        }
      } catch (err: any) {
        alertError("Terjadi Kesalahan", err.message);
      } finally {
        isSubmitting = false;
      }
      return;
    }

    if (!principalAmount || principalAmount <= 0) {
      alertError(
        "Nominal Tidak Valid",
        "Masukkan nominal pertukaran di atas Rp 0.",
      );
      return;
    }

    if (!currentSelectedAccount) {
      alertError(
        "Belum Ada Rekening Digital",
        "Silakan buat rekening digital (DANA/Bank) di menu Rekening & Kas terlebih dahulu.",
      );
      return;
    }

    let resolvedCashAccountId = currentCashAccount?.id || 0;
    const resolvedDigitalAccountId = currentSelectedAccount.id;

    // Anti-selisih: Ensure a separate active Cash account exists (never reuse digital account!)
    if (!resolvedCashAccountId || resolvedCashAccountId === resolvedDigitalAccountId) {
      alertWarning(
        "Laci Kas Tunai Belum Aktif",
        "Klik tombol 'Aktifkan / Buat Laci Kas Tunai' terlebih dahulu agar uang tunai dan saldo digital tidak tercampur (anti-selisih)."
      );
      return;
    }

    isSubmitting = true;

    try {
      const res = await api.api.v1.exchanges.post({
        type,
        cashAccountId: resolvedCashAccountId,
        digitalAccountId: resolvedDigitalAccountId,
        principalAmount: Number(principalAmount),
        adminFee: activeAdminFee,
        feeSettlement: type === "cash_to_digital" ? "add_cash" : feeSettlement,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        note,
        clientTxId: `manual-ex-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      });

      if (res.data?.success) {
        const refNo = res.data.data?.referenceNo || `EX-${Date.now()}`;
        lastTransactionReceipt = {
          referenceNo: refNo,
          type,
          accountName: currentSelectedAccount?.account_name || "Rekening Kasir",
          principal: principalAmount,
          fee: activeAdminFee,
          total: totalTransaction,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          note: note.trim(),
          createdAt: new Date().toISOString(),
        };
        showReceiptModal = true;

        // Reset form
        customerName = "";
        customerPhone = "";
        note = "";
        ui.notifyDataChanged();
        await loadData();
      } else {
        alertError(
          "Gagal Transaksi",
          res.data?.error?.message || "Kesalahan transaksi",
        );
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    } finally {
      isSubmitting = false;
    }
  }

  function shareReceiptWhatsApp(receipt: any) {
    const custPhone = receipt.customerPhone || "";
    const cleanPhone = custPhone.replace(/[^0-9]/g, "").replace(/^0/, "62");
    const storeName = branch.activeBranchName || "POS-Annisa";
    const refNo = receipt.referenceNo || receipt.reference_no;
    const waktu = new Date(
      receipt.createdAt || receipt.created_at || Date.now(),
    ).toLocaleString("id-ID");
    const tipeText =
      receipt.type === "cash_to_digital"
        ? "Setor Tunai / Transfer Digital"
        : "Tarik Tunai Saldo";
    const akun =
      receipt.accountName ||
      receipt.digital_account?.account_name ||
      "Kasir Toko";

    const text =
      `*BUKTI TRANSAKSI AGEN - ${storeName.toUpperCase()}*\n` +
      `--------------------------------\n` +
      `No. Ref   : ${refNo}\n` +
      `Waktu     : ${waktu}\n` +
      `Layanan   : ${tipeText}\n` +
      `Akun/Bank : ${akun}\n` +
      (receipt.customerName ? `Pelanggan : ${receipt.customerName}\n` : "") +
      `--------------------------------\n` +
      `Nominal   : ${formatRp(receipt.principal || receipt.principal_amount)}\n` +
      `Biaya Adm : ${formatRp(receipt.fee || receipt.admin_fee)}\n` +
      `*TOTAL     : ${formatRp(receipt.total || receipt.total_received)}*\n` +
      `--------------------------------\n` +
      `Terima kasih telah bertransaksi di ${storeName}.\nSimpan struk ini sebagai bukti pembayaran resmi.`;

    const url = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank");
  }

  function printReceipt() {
    window.print();
  }

  function openReceiptForHistory(ex: any) {
    lastTransactionReceipt = {
      referenceNo: ex.reference_no,
      type: ex.type,
      accountName:
        ex.digital_account?.account_name ||
        ex.cash_account?.account_name ||
        "Rekening",
      principal: ex.principal_amount,
      fee: ex.admin_fee,
      total: ex.total_received,
      customerName: "",
      customerPhone: "",
      note: ex.note || "",
      isVoid: isVoided(ex),
      createdAt: ex.created_at,
    };
    showReceiptModal = true;
  }

  async function handleVoidPpob(item: any) {
    const { isConfirmed } = await Swal.fire({
      title: "Hapus / VOID Catatan Laba PPOB?",
      html: `
        <div style="text-align: left; font-size: 0.88rem; line-height: 1.5;">
          <p style="margin-bottom: 0.5rem;">Catatan laba tagihan berikut akan dibatalkan:</p>
          <div style="background: rgba(245,158,11,0.12); padding: 0.75rem 1rem; border-radius: 10px; border-left: 4px solid #f59e0b; margin-bottom: 0.75rem;">
            <div><strong>${item.note}</strong></div>
            <div class="font-mono" style="color: #10b981; font-weight: 800; margin-top: 0.25rem;">+${formatRp(item.admin_fee)}</div>
          </div>
          <p style="color: #ef4444; font-size: 0.78rem; margin: 0;">
            Catatan laba akan dihapus dari laporan${item.account_id ? " dan saldo rekening terkait dikembalikan otomatis (Selisih Rp 0)." : " (Selisih Rp 0)."}
          </p>
        </div>
      `,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#6b7280",
      confirmButtonText: "Ya, Batalkan (VOID)",
      cancelButtonText: "Kembali",
      reverseButtons: true,
      background: "var(--modal-bg, #221a1a)",
      color: "var(--text-main, #fdf6f2)",
    });
    if (!isConfirmed) return;

    try {
      loadingData = true;
      const token = getStoredToken();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["authorization"] = `Bearer ${token}`;
      const res = await fetch(`${API_URL}/api/v1/exchanges/ppob-profit/${item.id}/void`, {
        method: "POST",
        headers,
        body: JSON.stringify({ reason: "VOID dari halaman Tukar Saldo" }),
      });
      const json = await res.json();
      if (json?.success) {
        alertSuccess("Berhasil Dibatalkan", json.message || "Catatan untung PPOB dihapus.");
        ui.notifyDataChanged();
        await loadData();
      } else {
        alertError("Gagal VOID", json?.error?.message || "Tidak dapat membatalkan catatan PPOB.");
      }
    } catch (err: any) {
      alertError("Koneksi Gagal", err.message);
    } finally {
      loadingData = false;
    }
  }

  async function handleVoidTransaction(ex: any) {
    if (isVoided(ex)) {
      alertWarning("Sudah Dibatalkan", "Transaksi ini sudah pernah dibatalkan (VOID) sebelumnya!");
      return;
    }

    const { value: reason, isConfirmed } = await Swal.fire({
      title: "Batalkan Transaksi (VOID)?",
      html: `
        <div style="text-align: left; font-size: 0.88rem; line-height: 1.5; color: var(--text-main, #333);">
          <p style="margin-bottom: 0.6rem;">Anda akan membatalkan transaksi berikut:</p>
          <div style="background: rgba(218,101,86,0.1); padding: 0.75rem 1rem; border-radius: 10px; border-left: 4px solid var(--palette-coral, #da6556); margin-bottom: 0.85rem;">
            <div style="display:flex; justify-content:space-between; margin-bottom: 0.25rem;">
              <span class="text-muted" style="color: var(--text-muted, #777);">No. Ref:</span>
              <strong class="font-mono">${ex.reference_no}</strong>
            </div>
            <div style="display:flex; justify-content:space-between; margin-bottom: 0.25rem;">
              <span class="text-muted" style="color: var(--text-muted, #777);">Layanan:</span>
              <span>${ex.type === 'cash_to_digital' ? 'Setor Tunai (Kasir Transfer Digital)' : 'Tarik Tunai (Kasir Beri Kas Fisik)'}</span>
            </div>
            <div style="display:flex; justify-content:space-between; margin-bottom: 0.25rem;">
              <span class="text-muted" style="color: var(--text-muted, #777);">Nominal Pokok:</span>
              <strong class="font-mono" style="color: var(--palette-coral, #da6556);">${formatRp(ex.principal_amount)}</strong>
            </div>
            <div style="display:flex; justify-content:space-between; margin-bottom: 0.25rem;">
              <span class="text-muted" style="color: var(--text-muted, #777);">Biaya Admin:</span>
              <span class="font-mono" style="color: #10b981; font-weight: 700;">+${formatRp(ex.admin_fee)}</span>
            </div>
            <div style="display:flex; justify-content:space-between;">
              <span class="text-muted" style="color: var(--text-muted, #777);">Rekening Digital:</span>
              <span>${ex.digital_account?.account_name || 'Digital'}</span>
            </div>
          </div>
          <p style="color: #ef4444; font-size: 0.78rem; font-weight: 700; margin: 0;">
            ⚠️ Peringatan: Saldo uang tunai dan rekening digital akan otomatis dikembalikan ke kondisi semula. Laba admin akan ditarik dari pembukuan.
          </p>
        </div>
      `,
      input: "text",
      inputLabel: "Alasan Pembatalan / VOID (Wajib):",
      inputPlaceholder: "Contoh: Kasir salah input nominal / Nasabah batal transfer...",
      inputValidator: (val) => {
        if (!val || val.trim().length < 3) {
          return "Alasan pembatalan wajib diisi minimal 3 karakter!";
        }
      },
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#6b7280",
      confirmButtonText: "Ya, Batalkan (VOID)",
      cancelButtonText: "Kembali",
      reverseButtons: true,
      background: "var(--modal-bg, #221a1a)",
      color: "var(--text-main, #fdf6f2)",
    });

    if (!isConfirmed || !reason) return;

    try {
      loadingData = true;
      const res = await fetch(`${API_URL}/api/v1/exchanges/${ex.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-name": auth.user?.name || "Kasir",
          "x-user-role": auth.user?.role || "kasir"
        },
        body: JSON.stringify({
          reason: reason.trim(),
          voidedBy: `${auth.user?.name || 'Kasir'} (${(auth.user?.role || 'kasir').toUpperCase()})`
        })
      });

      const data = await res.json();
      if (data?.success) {
        alertSuccess("Transaksi Dibatalkan (VOID)!", data.message || "Saldo dan mutasi telah dibalikkan.");
        ui.notifyDataChanged();
        await loadData();
      } else {
        alertError("Gagal Membatalkan Transaksi", data?.error?.message || "Terjadi kesalahan sistem");
      }
    } catch (err: any) {
      alertError("Koneksi Gagal", err.message);
    } finally {
      loadingData = false;
    }
  }

  onMount(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("tab") === "ppob") {
        type = "ppob_profit";
      }
    }
    loadData();
    calculateFee();
  });
</script>

<svelte:head>
  <title>Tukar Saldo & Jasa Agen | POS-Annisa</title>
</svelte:head>

<div class="exchange-page-wrapper">
  <!-- PAGE HEADER -->
  <div class="exchange-header">
    <div>
      <div
        style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem;"
      >
        <h1 class="page-title">Tukar Saldo & Jasa Agen</h1>
        <span class="active-badge font-mono">
          <Sparkles size={11} /> FITUR SUPER LENGKAP
        </span>
      </div>
      <p class="page-subtitle">
        Pusat transaksi tarik tunai, setor tunai, top-up e-wallet (DANA, BCA,
        BRI Link, SeaBank), dan pertukaran saldo dengan kalkulasi fee otomatis &
        cetak struk kasir.
      </p>
    </div>

    <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
      <button
        type="button"
        class="btn btn-primary"
        onclick={() => ui.openAiDrawer()}
        title="Catat transaksi lebih cepat lewat Chat AI"
      >
        <Sparkles size={15} /> Input via Chat AI
      </button>
      <button
        type="button"
        class="btn btn-outline"
        onclick={loadData}
        title="Perbarui data terbaru"
      >
        <RefreshCw size={15} class={loadingData ? "spinning" : ""} /> Refresh
      </button>
    </div>
  </div>

  <!-- MAIN 2-COLUMN GRID -->
  <div class="exchange-main-grid">
    <!-- ============================================== -->
    <!-- KOLOM KIRI (UTAMA): FORM TRANSAKSI LENGKAP     -->
    <!-- ============================================== -->
    <div class="card form-panel-card">
      <div class="card-header-row">
        <div>
          <h2 class="section-title">Form Layanan Jasa Keuangan</h2>
          <p class="text-xs text-muted">
            Input transaksi nasabah, pilih nominal cepat, dan cetak bukti
            transaksi.
          </p>
        </div>
        <span class="active-badge font-mono">
          <Coins size={11} /> KASIR AGEN
        </span>
      </div>

      <form onsubmit={handleSubmit} class="exchange-form">
        <!-- 1. TIPE PERTUKARAN TABS -->
        <div class="form-group">
          <label class="form-label">Tipe Layanan / Pertukaran</label>
          <div class="exchange-type-selector">
            <!-- Tab 1: Tunai ke Digital -->
            <button
              type="button"
              class="type-tab-btn"
              class:is-active={type === "cash_to_digital"}
              onclick={() => {
                type = "cash_to_digital";
                calculateFee();
              }}
            >
              <div class="tab-icon-frame">
                <Coins size={18} />
              </div>
              <div class="tab-text-group">
                <strong
                  class="tab-main-text"
                  style="display: inline-flex; align-items: center; gap: 0.35rem;"
                >
                  Setor Tunai <ArrowRight size={13} /> Digital
                </strong>
                <span class="tab-sub-text">Orang Ngisi Saldo</span>
              </div>
              {#if type === "cash_to_digital"}
                <div class="tab-selected-pill">
                  <Check size={12} strokeWidth={3} />
                </div>
              {/if}
            </button>

            <!-- Tab 2: Digital ke Tunai -->
            <button
              type="button"
              class="type-tab-btn"
              class:is-active={type === "digital_to_cash"}
              onclick={() => {
                type = "digital_to_cash";
                calculateFee();
              }}
            >
              <div class="tab-icon-frame">
                <CreditCard size={18} />
              </div>
              <div class="tab-text-group">
                <strong
                  class="tab-main-text"
                  style="display: inline-flex; align-items: center; gap: 0.35rem;"
                >
                  Digital <ArrowRight size={13} /> Tarik Tunai
                </strong>
                <span class="tab-sub-text">Orang Narik Duit</span>
              </div>
              {#if type === "digital_to_cash"}
                <div class="tab-selected-pill">
                  <Check size={12} strokeWidth={3} />
                </div>
              {/if}
            </button>

            <!-- Tab 3: Untung Tagihan / PPOB (Catat Laba Saja) -->
            <button
              type="button"
              class="type-tab-btn ppob-tab-btn"
              class:is-active={type === "ppob_profit"}
              onclick={() => {
                type = "ppob_profit";
              }}
            >
              <div class="tab-icon-frame ppob-icon-frame">
                <Zap size={18} />
              </div>
              <div class="tab-text-group">
                <strong class="tab-main-text">Untung Tagihan / PPOB</strong>
                <span class="tab-sub-text">Listrik PLN • Catat Laba Saja</span>
              </div>
              {#if type === "ppob_profit"}
                <div class="tab-selected-pill">
                  <Check size={12} strokeWidth={3} />
                </div>
              {/if}
            </button>
          </div>
        </div>

        {#if type === "ppob_profit"}
          <!-- ============================================== -->
          <!-- FORM KHUSUS: UNTUNG TAGIHAN / PPOB (LABA SAJA) -->
          <!-- ============================================== -->
          <div class="ppob-info-banner">
            <ShieldCheck size={16} />
            <div>
              <strong>Mode Catat Laba Saja (Anti-Selisih):</strong> Cocok untuk bayar listrik PLN, PDAM, BPJS, atau pulsa yang saldonya keluar-masuk di aplikasi luar. Rekening toko tidak perlu diubah agar audit tetap <strong>Selisih Rp 0</strong>.
            </div>
          </div>

          <!-- Layanan PPOB -->
          <div class="form-group">
            <label class="form-label">Jenis Tagihan / Layanan</label>
            <div class="fee-preset-row">
              {#each ppobServicePresets as svc}
                <button
                  type="button"
                  class="fee-preset-btn"
                  class:is-active={ppobServiceName === svc}
                  onclick={() => (ppobServiceName = svc)}
                >
                  {svc}
                </button>
              {/each}
            </div>
            <input
              type="text"
              bind:value={ppobServiceName}
              class="input input-sm"
              placeholder="Contoh: Bayar Tagihan Listrik PLN"
              style="margin-top: 0.45rem;"
            />
          </div>

          <!-- Mode Input: Rate Cepat vs Kalkulator Pembulatan -->
          <div class="form-group">
            <div class="label-with-hint">
              <label class="form-label">Cara Hitung Keuntungan</label>
              <span class="text-xs text-success font-mono font-bold">
                Laba: +{formatRp(effectivePpobProfit)}
              </span>
            </div>

            <div class="ppob-mode-switch">
              <button
                type="button"
                class="ppob-mode-btn"
                class:is-active={ppobInputMode === "rate"}
                onclick={() => (ppobInputMode = "rate")}
              >
                <Zap size={13} /> Rate Untung Cepat (2rb - 3rb)
              </button>
              <button
                type="button"
                class="ppob-mode-btn"
                class:is-active={ppobInputMode === "calculator"}
                onclick={() => (ppobInputMode = "calculator")}
              >
                <Calculator size={13} /> Hitung dari Pembulatan Tagihan
              </button>
            </div>

            {#if ppobInputMode === "rate"}
              <div class="fee-preset-row" style="margin-top: 0.55rem;">
                {#each ppobRatePresets as rp}
                  <button
                    type="button"
                    class="fee-preset-btn font-mono"
                    class:is-active={ppobProfitAmount === rp.val}
                    onclick={() => (ppobProfitAmount = rp.val)}
                  >
                    {rp.label}
                  </button>
                {/each}
              </div>

              <div class="input-with-currency" style="margin-top: 0.5rem;">
                <span class="currency-prefix font-mono">Rp</span>
                <input
                  type="number"
                  bind:value={ppobProfitAmount}
                  class="input input-lg font-mono amount-input"
                  min="100"
                  step="500"
                  placeholder="2000"
                />
              </div>
            {:else}
              <div class="ppob-calc-box">
                <div class="customer-row-grid">
                  <div style="flex: 1;">
                    <label class="form-label" style="font-size: 0.74rem;">Nominal Tagihan / Modal Aplikasi</label>
                    <div class="input-with-currency">
                      <span class="currency-prefix font-mono" style="font-size: 0.78rem;">Rp</span>
                      <input
                        type="number"
                        bind:value={ppobBillAmount}
                        class="input input-sm font-mono"
                        min="0"
                        step="1"
                        placeholder="Contoh: 48771"
                      />
                    </div>
                  </div>
                  <div style="flex: 1;">
                    <label class="form-label" style="font-size: 0.74rem;">Harga Jual ke Pelanggan (Digenapkan)</label>
                    <div class="input-with-currency">
                      <span class="currency-prefix font-mono" style="font-size: 0.78rem;">Rp</span>
                      <input
                        type="number"
                        bind:value={ppobSellingPrice}
                        class="input input-sm font-mono"
                        min="0"
                        step="500"
                        placeholder="Contoh: 50000 atau 51000"
                      />
                    </div>
                  </div>
                </div>

                {#if ppobRoundingSuggestions.length > 0}
                  <div class="section-sub-label" style="margin-top: 0.65rem;">
                    Saran Pembulatan Cerdas (1-Klik pilih harga jual):
                  </div>
                  <div class="ppob-rounding-grid">
                    {#each ppobRoundingSuggestions as sug}
                      <button
                        type="button"
                        class="ppob-round-pill font-mono"
                        class:is-active={Number(ppobSellingPrice) === sug.sellingPrice}
                        onclick={() => (ppobSellingPrice = sug.sellingPrice)}
                      >
                        <span class="round-sell">Jual {formatRp(sug.sellingPrice)}</span>
                        <span class="round-profit">Untung +{formatRp(sug.profit)}</span>
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
            {/if}
          </div>

          <!-- Optional: Masuk ke Rekening atau Laba Saja -->
          <div class="form-group">
            <label class="form-label">Pengaruh ke Saldo Rekening (Opsional)</label>
            <select bind:value={ppobAccountId} class="select">
              <option value={0}>Catat Laba Saja — Tidak Ubah Saldo Rekening (Disarankan • Anti-Selisih)</option>
              {#each activeAccounts as acc}
                <option value={acc.id}>Tambahkan Untungnya Saja (+{formatRp(effectivePpobProfit)}) ke {acc.account_name} (Saldo: {formatRp(acc.balance)})</option>
              {/each}
            </select>
          </div>

          <!-- Pelanggan & Catatan Opsional -->
          <div class="form-group customer-details-box">
            <div class="customer-row-grid">
              <div style="flex: 1;">
                <label class="form-label" style="font-size: 0.75rem;">Nama Pelanggan / ID Pel (Opsional)</label>
                <div class="input-icon-wrap">
                  <span class="input-icon"><User size={14} /></span>
                  <input
                    type="text"
                    bind:value={customerName}
                    class="input input-sm input-with-icon"
                    placeholder="Contoh: DAHLIA"
                  />
                </div>
              </div>
              <div style="flex: 1;">
                <label class="form-label" style="font-size: 0.75rem;">Catatan Tambahan (Opsional)</label>
                <input
                  type="text"
                  bind:value={note}
                  class="input input-sm"
                  placeholder="Contoh: ID 126120198411 / PLN Bulanan"
                />
              </div>
            </div>
          </div>

          <!-- Ringkasan Live PPOB -->
          <div class="live-summary-box">
            <div class="summary-account-selected-row">
              <span class="text-xs text-muted">Ringkasan Pencatatan Laba PPOB:</span>
              <span class="badge badge-success font-mono" style="display: inline-flex; align-items: center; gap: 0.25rem;">
                <ShieldCheck size={12} /> SELISIH Rp 0
              </span>
            </div>
            <div class="summary-divider"></div>
            <div class="summary-row">
              <span class="text-muted">Layanan:</span>
              <strong>{ppobServiceName || "Tagihan PPOB"}</strong>
            </div>
            {#if ppobInputMode === "calculator" && ppobBillAmount && ppobSellingPrice}
              <div class="summary-row">
                <span class="text-muted">Tagihan → Harga Jual:</span>
                <span class="font-mono">{formatRp(ppobBillAmount)} → {formatRp(ppobSellingPrice)}</span>
              </div>
            {/if}
            <div class="summary-row">
              <span class="text-muted">Saldo Rekening:</span>
              <span class="font-mono text-xs">
                {#if selectedPpobAccount}
                  {selectedPpobAccount.account_name}: +{formatRp(effectivePpobProfit)}
                {:else}
                  Tidak diubah (Laba masuk Laporan & Laba Bersih)
                {/if}
              </span>
            </div>
            <div class="summary-divider"></div>
            <div class="summary-row summary-total-row">
              <span class="total-label-lead">Laba Bersih Dicatat:</span>
              <span class="font-mono total-amount-val text-success">+{formatRp(effectivePpobProfit)}</span>
            </div>
          </div>

          <button
            type="submit"
            class="btn btn-primary btn-lg submit-exchange-btn"
            disabled={isSubmitting || effectivePpobProfit <= 0}
          >
            {#if isSubmitting}
              <RefreshCw size={18} class="spinning" /> Menyimpan Laba...
            {:else}
              <Zap size={18} /> Simpan Untung Tagihan (+{formatRp(effectivePpobProfit)})
            {/if}
          </button>
        {:else}

        <!-- 2. PILIH REKENING TRANSAKSI (TABLET FRIENDLY CARD) -->
        <div class="form-group">
          <div class="label-with-hint">
            <label class="form-label"
              >Pilih Rekening Transaksi ({displayAccounts.length} Rekening)</label
            >
            <span class="text-xs text-muted"
              >Klik untuk memilih rekening yang digunakan</span
            >
          </div>

          {#if displayAccounts.length === 0}
            <div class="empty-account-warning">
              <AlertCircle size={16} />
              <span
                >Belum ada rekening aktif. Silakan tambah rekening di menu <strong
                  >Rekening & Kas</strong
                >.</span
              >
            </div>
          {:else}
            <div class="account-card-grid">
              {#each displayAccounts as a (a.id)}
                {@const IconComp = getAccountIcon(a.account_name)}
                <button
                  type="button"
                  class="tablet-account-card"
                  class:is-selected={selectedAccountId === a.id}
                  onclick={() => (selectedAccountId = a.id)}
                >
                  <div class="card-logo-frame">
                    {#if a.image_url}
                      <img src={a.image_url} alt="" class="card-logo-img" />
                    {:else}
                      <IconComp
                        size={18}
                        style="color: var(--palette-coral);"
                      />
                    {/if}
                  </div>

                  <div class="card-text-body">
                    <span class="card-acc-name" title={a.account_name}
                      >{a.account_name}</span
                    >
                    <span class="card-acc-balance font-mono"
                      >{formatRp(a.balance)}</span
                    >
                  </div>

                  {#if selectedAccountId === a.id}
                    <div class="card-check-pill">
                      <Check size={12} strokeWidth={3} />
                    </div>
                  {/if}
                </button>
              {/each}
            </div>
          {/if}

          <!-- Insufficient Balance Warning -->
          {#if isBalanceInsufficient}
            <div class="balance-warning-banner">
              <AlertTriangle size={15} />
              <span>
                <strong>Perhatian:</strong>
                {#if type === "cash_to_digital"}
                  Saldo rekening <em>{currentSelectedAccount?.account_name}</em> ({formatRp(currentSelectedAccount?.balance)}) kurang dari nominal transfer ({formatRp(Math.abs(settlementPreview.digitalDelta))}).
                {:else}
                  Uang tunai di laci <em>{currentCashAccount?.account_name}</em> ({formatRp(currentCashAccount?.balance)}) kurang dari nominal serah tunai ({formatRp(Math.abs(settlementPreview.cashDelta))}).
                {/if}
              </span>
            </div>
          {/if}
        </div>

        <!-- 2B. PILIH REKENING KAS TUNAI / LACI (ANTI-SELISIH) -->
        <div class="form-group">
          <div class="label-with-hint">
            <label class="form-label">Rekening Kas Tunai / Laci Kasir (Anti-Selisih)</label>
            <span class="text-xs text-success font-bold" style="display: inline-flex; align-items: center; gap: 0.25rem;">
              <ShieldCheck size={12} /> Double-Entry Aktif
            </span>
          </div>

          {#if cashAccounts.length === 0}
            <div class="empty-account-warning" style="justify-content: space-between; flex-wrap: wrap; gap: 0.6rem;">
              <div style="display: flex; align-items: center; gap: 0.45rem;">
                <AlertCircle size={16} />
                <span>Belum ada rekening <strong>Kas Tunai</strong> aktif untuk cabang ini. Wajib aktifkan agar uang cash tercatat tanpa selisih.</span>
              </div>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                disabled={ensuringCash}
                onclick={handleEnsureCashDrawer}
              >
                <PlusCircle size={14} />
                {ensuringCash ? "Menyiapkan..." : "Aktifkan / Buat Laci Kas Tunai"}
              </button>
            </div>
          {:else}
            <select bind:value={selectedCashAccountId} class="select">
              {#each cashAccounts as ca}
                <option value={ca.id}>{ca.account_name} — Saldo: {formatRp(ca.balance)}</option>
              {/each}
            </select>
          {/if}

          {#if type === "digital_to_cash"}
            <div style="margin-top: 0.65rem;">
              <label class="form-label" style="font-size: 0.74rem;">Metode Pembayaran Admin Tarik Tunai</label>
              <select bind:value={feeSettlement} class="select">
                <option value="deduct_cash">Potong Tunai / Bayar Admin Cash (Digital +{formatRp(principalAmount || 0)}, Kas -{formatRp(Math.max(0, (principalAmount || 0) - activeAdminFee))})</option>
                <option value="add_digital">Tambah ke Transfer Digital (Digital +{formatRp((principalAmount || 0) + activeAdminFee)}, Kas -{formatRp(principalAmount || 0)})</option>
              </select>
            </div>
          {/if}
        </div>

        <!-- 3. NOMINAL PERTUKARAN DENGAN SUGGESTION CHIPS LENGKAP -->
        <div class="form-group">
          <div class="label-with-hint">
            <label class="form-label">Nominal Uang Pertukaran</label>
            <span class="text-xs text-primary font-mono font-bold"
              >{formatRp(principalAmount || 0)}</span
            >
          </div>

          <div class="input-with-currency">
            <span class="currency-prefix font-mono">Rp</span>
            <input
              type="number"
              bind:value={principalAmount}
              oninput={calculateFee}
              class="input input-lg font-mono amount-input"
              min="1000"
              step="1000"
              placeholder="0"
              required
            />
          </div>

          <!-- Quick Increment Calculators (+10rb, +50rb, +100rb, +500rb, +1Jt, Reset) -->
          <div class="calc-modifier-row">
            <span class="calc-label"
              ><Calculator size={12} /> Tambah Cepat:</span
            >
            <button
              type="button"
              class="btn-calc-pill font-mono"
              onclick={() => addAmount(10000)}>+10 Rb</button
            >
            <button
              type="button"
              class="btn-calc-pill font-mono"
              onclick={() => addAmount(50000)}>+50 Rb</button
            >
            <button
              type="button"
              class="btn-calc-pill font-mono"
              onclick={() => addAmount(100000)}>+100 Rb</button
            >
            <button
              type="button"
              class="btn-calc-pill font-mono"
              onclick={() => addAmount(500000)}>+500 Rb</button
            >
            <button
              type="button"
              class="btn-calc-pill font-mono"
              onclick={() => addAmount(1000000)}>+1 Jt</button
            >
            <button
              type="button"
              class="btn-calc-pill font-mono reset-btn"
              onclick={() => setAmount(0)}
            >
              <RotateCcw size={10} /> Reset
            </button>
          </div>

          <!-- Suggestion Nominal Chips (Super Lengkap 15 Chips) -->
          <div class="section-sub-label">Saran Nominal Populer (1-Klik):</div>
          <div class="quick-chips-grid">
            {#each quickAmountSuggestions as s}
              <button
                type="button"
                class="chip-btn font-mono"
                class:active={principalAmount === s.val}
                onclick={() => setAmount(s.val)}
              >
                {s.label}
              </button>
            {/each}
          </div>
        </div>

        <!-- 4. BIAYA ADMIN / FEE PENDAPATAN TOKO (FLEKSIBEL & SUGGEST FEE) -->
        <div class="form-group">
          <div class="label-with-hint">
            <label class="form-label">Biaya Admin Kasir (Pendapatan Jasa)</label
            >
            <span class="text-xs text-success font-mono font-bold"
              >+{formatRp(activeAdminFee)}</span
            >
          </div>

          <!-- Fee Preset Buttons -->
          <div class="fee-preset-row">
            {#each quickFeePresets as p}
              <button
                type="button"
                class="fee-preset-btn font-mono"
                class:is-active={feeMode === p.mode &&
                  (p.mode === "auto" || customFeeInput === p.val)}
                onclick={() => setFeePreset(p)}
              >
                {p.label}
              </button>
            {/each}
          </div>

          <!-- Custom Fee Input -->
          <div class="custom-fee-input-row">
            <span class="text-xs text-muted"
              >Atau masukkan nominal fee kustom:</span
            >
            <div class="input-with-currency" style="max-width: 200px;">
              <span
                class="currency-prefix font-mono"
                style="font-size: 0.75rem;">Rp</span
              >
              <input
                type="number"
                bind:value={customFeeInput}
                oninput={() => (feeMode = "custom")}
                class="input input-sm font-mono text-right"
                min="0"
                step="500"
                placeholder="0"
              />
            </div>
          </div>
        </div>

        <!-- 5. IDENTITAS PELANGGAN & CATATAN (OPSIONAL) -->
        <div class="form-group customer-details-box">
          <div class="customer-row-grid">
            <div style="flex: 1;">
              <label class="form-label" style="font-size: 0.75rem;"
                >Nama Pelanggan (Opsional)</label
              >
              <div class="input-icon-wrap">
                <span class="input-icon">
                  <User size={14} />
                </span>
                <input
                  type="text"
                  bind:value={customerName}
                  class="input input-sm input-with-icon"
                  placeholder="Contoh: Bpk. Dani"
                />
              </div>
            </div>

            <div style="flex: 1;">
              <label class="form-label" style="font-size: 0.75rem;"
                >No. HP / Rekening Tujuan (WhatsApp)</label
              >
              <div class="input-icon-wrap">
                <span class="input-icon">
                  <Phone size={14} />
                </span>
                <input
                  type="text"
                  bind:value={customerPhone}
                  class="input input-sm input-with-icon font-mono"
                  placeholder="0812xxxx / No Rekening..."
                />
              </div>
            </div>
          </div>

          <div style="margin-top: 0.5rem;">
            <label class="form-label" style="font-size: 0.75rem;"
              >Catatan Transaksi</label
            >
            <input
              type="text"
              bind:value={note}
              class="input input-sm"
              placeholder="Contoh: Tarik tunai SeaBank / Setor uang modal..."
            />
          </div>
        </div>

        <!-- 6. LIVE SETTLEMENT SUMMARY BOX (ANTI-SELISIH) -->
        <div class="live-summary-box">
          <div class="summary-account-selected-row">
            <span class="text-xs text-muted">Simulasi Mutasi (Selisih Rp 0):</span>
            <span class="badge badge-success font-mono" style="display: inline-flex; align-items: center; gap: 0.25rem;">
              <ShieldCheck size={12} /> BALANCE COCOK
            </span>
          </div>

          <div class="summary-divider"></div>

          <div class="summary-row">
            <span class="text-muted">Digital ({currentSelectedAccount?.account_name || "-"}):</span>
            <span class="font-mono font-bold {settlementPreview.digitalDelta >= 0 ? 'text-success' : 'text-danger'}">
              {formatRp(currentSelectedAccount?.balance || 0)} → {formatRp((currentSelectedAccount?.balance || 0) + settlementPreview.digitalDelta)}
              ({settlementPreview.digitalDelta >= 0 ? '+' : ''}{formatRp(settlementPreview.digitalDelta)})
            </span>
          </div>

          <div class="summary-row">
            <span class="text-muted">Laci Kas ({currentCashAccount?.account_name || "Belum aktif"}):</span>
            <span class="font-mono font-bold {settlementPreview.cashDelta >= 0 ? 'text-success' : 'text-danger'}">
              {formatRp(currentCashAccount?.balance || 0)} → {formatRp((currentCashAccount?.balance || 0) + settlementPreview.cashDelta)}
              ({settlementPreview.cashDelta >= 0 ? '+' : ''}{formatRp(settlementPreview.cashDelta)})
            </span>
          </div>

          <div class="summary-row">
            <div style="display: flex; align-items: center; gap: 0.35rem;">
              <span class="text-muted">Untung / Biaya Admin:</span>
              <span class="admin-fee-badge font-mono">+LABA</span>
            </div>
            <span
              class="font-mono text-success font-bold"
              style="font-size: 1.05rem;"
            >
              +{formatRp(activeAdminFee)}
            </span>
          </div>

          <div class="summary-divider"></div>

          <div class="summary-row summary-total-row">
            <div class="total-label-wrap">
              <span class="total-label-lead">
                {type === "cash_to_digital"
                  ? "Total Uang Tunai Masuk ke Laci Kasir:"
                  : feeSettlement === "add_digital"
                    ? "Total Transfer Digital dari Nasabah:"
                    : "Uang Tunai Bersih Diserahkan ke Nasabah:"}
              </span>
              <span
                class="total-hint text-xs text-muted"
                style="display: inline-flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;"
              >
                {#if type === "cash_to_digital"}
                  Terima tunai fisik {formatRp(settlementPreview.cashDelta)}
                  <ArrowRight size={11} style="opacity: 0.7;" /> Kirim saldo pokok
                  {formatRp(principalAmount || 0)}
                {:else if feeSettlement === "add_digital"}
                  Nasabah transfer {formatRp(settlementPreview.digitalDelta)}
                  <ArrowRight size={11} style="opacity: 0.7;" /> Kasir serahkan tunai
                  penuh {formatRp(principalAmount || 0)}
                {:else}
                  Nasabah transfer {formatRp(principalAmount || 0)}
                  <ArrowRight size={11} style="opacity: 0.7;" /> Kasir serahkan bersih
                  {formatRp(Math.abs(settlementPreview.cashDelta))} (admin {formatRp(activeAdminFee)})
                {/if}
              </span>
            </div>
            <span class="font-mono total-amount-val text-primary"
              >{formatRp(type === "digital_to_cash" && feeSettlement === "deduct_cash" ? Math.abs(settlementPreview.cashDelta) : totalTransaction)}</span
            >
          </div>
        </div>

        <!-- 7. SUBMIT BUTTON -->
        <button
          type="submit"
          class="btn btn-primary btn-lg submit-exchange-btn"
          disabled={isSubmitting}
        >
          {#if isSubmitting}
            <RefreshCw size={18} class="spinning" /> Memproses Transaksi...
          {:else}
            <ArrowLeftRight size={18} /> Simpan Transaksi & Cetak Bukti ({formatRp(
              totalTransaction,
            )})
          {/if}
        </button>
        {/if}
      </form>
    </div>

    <!-- ============================================== -->
    <!-- KOLOM KANAN: STATISTIK HARI INI & RIWAYAT       -->
    <!-- ============================================== -->
    <div class="card history-panel-card">
      <div>
        <!-- Ringkasan Jasa Agen Hari Ini -->
        <div class="today-agent-stats-grid">
          <div class="today-stat-box">
            <span class="stat-box-title">Transaksi Hari Ini</span>
            <strong class="font-mono text-lg">{todaySummary.count} Kali</strong>
          </div>
          <div class="today-stat-box">
            <span class="stat-box-title">Volume Perputaran</span>
            <strong class="font-mono text-lg text-primary"
              >{formatRp(todaySummary.volume)}</strong
            >
          </div>
          <div class="today-stat-box highlight">
            <span class="stat-box-title">Laba Fee Bersih</span>
            <strong class="font-mono text-lg text-success"
              >+{formatRp(todaySummary.profit)}</strong
            >
          </div>
        </div>

        <!-- Header Riwayat dengan Badge 5 Hari Terakhir -->
        <div class="history-header" style="margin-top: 1rem;">
          <div>
            <div
              style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.2rem;"
            >
              <h2 class="section-title" style="font-size: 1.05rem;">
                Riwayat Transaksi
              </h2>
              <span class="five-days-pill font-mono">
                <Calendar size={11} /> 5 Hari Terakhir
              </span>
            </div>
            <p class="text-xs text-muted">
              Daftar transaksi sejak {fiveDaysFormatted} ({filteredHistory.length}
              data ditemukan)
            </p>
          </div>
        </div>

        <!-- Filter Controls: Tipe & Search -->
        <div class="history-filter-bar">
          <div class="filter-pills-wrap">
            <button
              type="button"
              class="filter-pill-btn"
              class:is-active={filterType === "all"}
              onclick={() => { filterType = "all"; currentPage = 1; }}
            >
              Semua ({last5DaysHistory.length})
            </button>
            <button
              type="button"
              class="filter-pill-btn"
              class:is-active={filterType === "cash_to_digital"}
              onclick={() => { filterType = "cash_to_digital"; currentPage = 1; }}
              style="display: inline-flex; align-items: center; gap: 0.3rem;"
            >
              Setor <ArrowRight size={11} />
            </button>
            <button
              type="button"
              class="filter-pill-btn"
              class:is-active={filterType === "digital_to_cash"}
              onclick={() => { filterType = "digital_to_cash"; currentPage = 1; }}
              style="display: inline-flex; align-items: center; gap: 0.3rem;"
            >
              Tarik <ArrowRight size={11} />
            </button>
            <button
              type="button"
              class="filter-pill-btn"
              class:is-active={filterType === "ppob_profit"}
              onclick={() => { filterType = "ppob_profit"; currentPage = 1; }}
              style="display: inline-flex; align-items: center; gap: 0.3rem;"
            >
              <Zap size={11} /> PPOB
            </button>
          </div>

          <div class="history-search-box">
            <span class="search-icon">
              <Search size={14} />
            </span>
            <input
              type="text"
              bind:value={searchQuery}
              oninput={() => (currentPage = 1)}
              placeholder="Cari Ref / Catatan / Akun..."
              class="history-search-input"
            />
          </div>
        </div>

        <!-- History Table Container -->
        <div class="table-container history-table-frame">
          <table class="table">
            <thead>
              <tr>
                <th>Ref & Waktu</th>
                <th>Layanan & Akun</th>
                <th class="text-right">Pokok</th>
                <th class="text-right">Fee</th>
                <th class="text-center">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {#if loadingData}
                <tr>
                  <td
                    colspan="5"
                    class="text-center text-muted"
                    style="padding: 2.5rem 1rem;"
                  >
                    <RefreshCw
                      size={20}
                      class="spinning"
                      style="margin: 0 auto 0.5rem;"
                    />
                    <p class="text-xs">Memuat data riwayat transaksi...</p>
                  </td>
                </tr>
              {:else if filteredHistory.length === 0}
                <tr>
                  <td
                    colspan="5"
                    class="text-center text-muted"
                    style="padding: 3rem 1rem;"
                  >
                    <div class="empty-icon-wrap">
                      <Receipt size={24} style="color: var(--text-muted);" />
                    </div>
                    <strong
                      style="display: block; margin-top: 0.5rem; font-size: 0.88rem; color: var(--text-main);"
                    >
                      Tidak Ada Transaksi Jasa Agen
                    </strong>
                    <span class="text-xs text-muted">
                      {searchQuery
                        ? "Tidak ditemukan transaksi yang cocok dengan pencarian."
                        : "Belum ada transaksi dalam 5 hari terakhir."}
                    </span>
                  </td>
                </tr>
              {:else}
                {#each paginatedHistory as ex (ex.id || ex.reference_no)}
                  {@const isVoid = isVoided(ex)}
                  <tr class="history-row" class:is-voided-row={isVoid}>
                    <!-- Ref No & Timestamp -->
                    <td>
                      <div style="display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;">
                        <strong class="font-mono history-ref" class:text-line-through={isVoid}>{ex.reference_no}</strong>
                        {#if isVoid}
                          <span class="void-tag-pill font-mono">BATAL / VOID</span>
                        {/if}
                      </div>
                      <span class="history-time font-mono text-muted">
                        {new Date(ex.created_at).toLocaleDateString("id-ID", {
                          day: "2-digit",
                          month: "short",
                        })}, {new Date(ex.created_at).toLocaleTimeString(
                          "id-ID",
                          { hour: "2-digit", minute: "2-digit" },
                        )}
                      </span>
                      {#if ex.note}
                        <span class="history-note" class:void-note-text={isVoid} title={ex.note}>"{ex.note}"</span>
                      {/if}
                    </td>

                    <!-- Tipe & Akun Terlibat -->
                    <td>
                      <span class="badge {isVoid ? 'badge-muted' : (ex.type === 'cash_to_digital' ? 'badge-primary' : ex.type === 'ppob_profit' ? 'badge-ppob' : 'badge-warning')}" style="font-size: 0.68rem; margin-bottom: 0.2rem; display: inline-flex; align-items: center; gap: 0.25rem;">
                        {#if ex.type === 'cash_to_digital'}
                          Setor <ArrowRight size={10} /> Digital
                        {:else if ex.type === 'ppob_profit'}
                          <Zap size={10} /> Untung PPOB
                        {:else}
                          Tarik <ArrowRight size={10} /> Tunai
                        {/if}
                      </span>
                      <div
                        class="history-accounts-sub text-xs text-muted"
                        style="display: flex; align-items: center; gap: 0.3rem;"
                      >
                        <span
                          title={ex.digital_account?.account_name || "Rekening"}
                        >
                          {ex.digital_account?.account_name || "Digital"}
                        </span>
                      </div>
                    </td>

                    <!-- Pokok -->
                    <td class="text-right font-mono" class:text-line-through={isVoid} class:text-muted={isVoid || ex.type === 'ppob_profit'} style="font-size: 0.85rem;">
                      {ex.type === 'ppob_profit' ? 'Laba Saja' : formatRp(ex.principal_amount)}
                    </td>

                    <!-- Admin Fee -->
                    <td class="text-right font-mono font-semibold" class:text-line-through={isVoid} class:text-success={!isVoid} class:text-muted={isVoid} style="font-size: 0.82rem;">
                      +{formatRp(ex.admin_fee)}
                    </td>

                    <!-- Action: Re-print Receipt & Void Button -->
                    <td class="text-center">
                      <div style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem;">
                        {#if ex.type !== 'ppob_profit'}
                          <button 
                            type="button" 
                            class="btn btn-outline btn-sm action-receipt-btn" 
                            title="Cetak Bukti / Bagikan Struk"
                            onclick={() => openReceiptForHistory(ex)}
                          >
                            <Printer size={13} />
                          </button>
                        {/if}

                        {#if !isVoid}
                          <button 
                            type="button" 
                            class="btn btn-danger-outline btn-sm action-void-btn" 
                            title="Batalkan Transaksi (VOID) & Kembalikan Saldo"
                            onclick={() => ex.type === 'ppob_profit' ? handleVoidPpob(ex) : handleVoidTransaction(ex)}
                          >
                            <Ban size={12} />
                            <span>Void</span>
                          </button>
                        {:else}
                          <span class="void-status-label" title="Transaksi telah dibatalkan">Batal</span>
                        {/if}
                      </div>
                    </td>
                  </tr>
                {/each}
              {/if}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Pagination Footer Controls -->
      {#if filteredHistory.length > 0}
        <div class="history-pagination-footer">
          <span class="text-xs text-muted font-mono">
            Halaman {currentPage} dari {totalPages}
          </span>

          <div class="pagination-buttons">
            <button
              type="button"
              class="page-nav-btn"
              disabled={currentPage === 1}
              onclick={() => currentPage--}
              aria-label="Halaman Sebelumnya"
            >
              <ChevronLeft size={15} />
            </button>

            {#each Array(totalPages) as _, idx}
              {#if totalPages <= 5 || (idx + 1 >= currentPage - 1 && idx + 1 <= currentPage + 1) || idx + 1 === 1 || idx + 1 === totalPages}
                <button
                  type="button"
                  class="page-num-btn font-mono"
                  class:is-active={currentPage === idx + 1}
                  onclick={() => (currentPage = idx + 1)}
                >
                  {idx + 1}
                </button>
              {/if}
            {/each}

            <button
              type="button"
              class="page-nav-btn"
              disabled={currentPage === totalPages}
              onclick={() => currentPage++}
              aria-label="Halaman Berikutnya"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      {/if}
    </div>
  </div>
</div>

<!-- ============================================== -->
<!-- MODAL: STRUK TRANSAKSI & BUKTI RESMI KASIR     -->
<!-- ============================================== -->
{#if showReceiptModal && lastTransactionReceipt}
  <div class="modal-backdrop" onclick={() => (showReceiptModal = false)}>
    <div
      class="modal-dialog receipt-dialog"
      onclick={(e) => e.stopPropagation()}
    >
      <div class="modal-header">
        <div style="display: flex; align-items: center; gap: 0.5rem;">
          {#if lastTransactionReceipt.isVoid}
            <AlertTriangle size={18} style="color: #ef4444;" />
            <h3 style="font-size: 1.15rem; font-weight: 800; color: #ef4444;">Struk Transaksi (BATAL / VOID)</h3>
          {:else}
            <CheckCircle2 size={18} class="text-success" />
            <h3 style="font-size: 1.15rem; font-weight: 800;">Struk Transaksi Berhasil</h3>
          {/if}
        </div>
        <button
          class="btn btn-outline btn-sm"
          onclick={() => (showReceiptModal = false)}
          style="padding: 0.25rem 0.5rem; display: flex; align-items: center; justify-content: center;"
        >
          <X size={15} />
        </button>
      </div>

      <div class="modal-body receipt-modal-body">
        <!-- Thermal Receipt Container (Screen & Print Format) -->
        <div class="thermal-receipt-printable">
          {#if lastTransactionReceipt.isVoid}
            <div class="receipt-void-banner">
              *** TRANSAKSI INI DIBATALKAN (VOID) ***
            </div>
          {/if}
          <div class="receipt-header-center">
            <h4 class="receipt-store-name">
              {branch.activeBranchName || "POS-ANNISA"}
            </h4>
            <p class="receipt-sub">PUSAT LAYANAN KEUANGAN AGEN</p>
            <p class="receipt-divider">================================</p>
          </div>

          <div class="receipt-meta-grid">
            <div class="meta-row">
              <span>No. Ref</span><strong class="font-mono"
                >{lastTransactionReceipt.referenceNo}</strong
              >
            </div>
            <div class="meta-row">
              <span>Waktu</span><span class="font-mono"
                >{new Date(lastTransactionReceipt.createdAt).toLocaleString(
                  "id-ID",
                )}</span
              >
            </div>
            <div class="meta-row">
              <span>Layanan</span><span
                >{lastTransactionReceipt.type === "cash_to_digital"
                  ? "Setor Tunai (Transfer Digital)"
                  : "Tarik Tunai Bank/Saldo"}</span
              >
            </div>
            <div class="meta-row">
              <span>Rekening</span><strong
                >{lastTransactionReceipt.accountName}</strong
              >
            </div>
            {#if lastTransactionReceipt.customerName}
              <div class="meta-row">
                <span>Pelanggan</span><span
                  >{lastTransactionReceipt.customerName}</span
                >
              </div>
            {/if}
            {#if lastTransactionReceipt.customerPhone}
              <div class="meta-row">
                <span>No. HP / WA</span><span class="font-mono"
                  >{lastTransactionReceipt.customerPhone}</span
                >
              </div>
            {/if}
          </div>

          <p class="receipt-divider">--------------------------------</p>

          <div class="receipt-amount-section">
            <div class="amt-row">
              <span>Nominal Pokok</span>
              <strong class="font-mono"
                >{formatRp(lastTransactionReceipt.principal)}</strong
              >
            </div>
            <div class="amt-row">
              <span>Biaya Jasa Admin</span>
              <span class="font-mono"
                >+{formatRp(lastTransactionReceipt.fee)}</span
              >
            </div>
            <p class="receipt-divider">--------------------------------</p>
            <div class="amt-row total-highlight">
              <strong>TOTAL TRANSAKSI</strong>
              <strong class="font-mono" style="font-size: 1.1rem;"
                >{formatRp(lastTransactionReceipt.total)}</strong
              >
            </div>
          </div>

          <div class="receipt-footer-center">
            <p class="receipt-divider">================================</p>
            <p class="thank-you-msg">Terima Kasih atas Kunjungan Anda</p>
            <p class="footer-hint">
              Simpan struk ini sebagai bukti pembayaran yang sah.
            </p>
          </div>
        </div>

        <!-- Action Buttons -->
        <div class="receipt-actions-bar">
          <button
            type="button"
            class="btn btn-outline"
            onclick={printReceipt}
            style="flex: 1;"
          >
            <Printer size={16} /> Cetak Struk Thermal
          </button>
          <button
            type="button"
            class="btn btn-primary"
            onclick={() => shareReceiptWhatsApp(lastTransactionReceipt)}
            style="flex: 1;"
          >
            <Share2 size={16} /> Kirim via WhatsApp
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .exchange-page-wrapper {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding-bottom: 2.5rem;
  }

  .exchange-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .page-title {
    font-size: 1.75rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .page-subtitle {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin-top: 0.2rem;
  }

  .exchange-main-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
    gap: 1.35rem;
    align-items: start;
    width: 100%;
  }

  @media (max-width: 1080px) {
    .exchange-main-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .form-panel-card {
    padding: 1.25rem;
    border-radius: 20px;
    min-width: 0;
  }

  .history-panel-card {
    padding: 1.25rem;
    border-radius: 20px;
    display: flex;
    flex-direction: column;
    min-height: 460px;
    min-width: 0;
    justify-content: space-between;
  }

  .card-header-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 1.25rem;
    padding-bottom: 0.85rem;
    border-bottom: 1px solid var(--border-subtle);
  }

  .section-title {
    font-size: 1.2rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .active-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.65rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    padding: 0.2rem 0.5rem;
    border-radius: 999px;
    background: rgba(218, 101, 86, 0.12);
    color: var(--palette-coral);
    border: 1px solid rgba(218, 101, 86, 0.25);
  }

  .exchange-form {
    display: flex;
    flex-direction: column;
    gap: 1.15rem;
  }

  /* --- 1. TABS --- */
  .exchange-type-selector {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.65rem;
  }

  @media (max-width: 780px) {
    .exchange-type-selector {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .type-tab-btn {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 0.85rem 1rem;
    border-radius: 14px;
    background: var(--bg-input);
    border: 2px solid transparent;
    cursor: pointer;
    text-align: left;
    transition: all 0.2s ease;
  }

  .type-tab-btn:hover {
    background: var(--bg-card-hover);
    border-color: rgba(218, 101, 86, 0.3);
  }

  .type-tab-btn.is-active {
    background: var(--bg-surface);
    border-color: var(--palette-coral);
    box-shadow: var(--shadow-raised);
  }

  .tab-icon-frame {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    background: rgba(218, 101, 86, 0.12);
    color: var(--palette-coral);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .tab-text-group {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
  }

  .tab-main-text {
    font-size: 0.9rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .tab-sub-text {
    font-size: 0.68rem;
    color: var(--text-muted);
  }

  .tab-selected-pill {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--palette-coral);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  /* --- 2. REKENING SELECTION --- */
  .label-with-hint {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.4rem;
  }

  .account-card-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 165px), 1fr));
    gap: 0.65rem;
  }

  .tablet-account-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.65rem;
    padding: 0.65rem 0.75rem;
    border-radius: 12px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    cursor: pointer;
    text-align: left;
    transition: all 0.2s ease;
  }

  .tablet-account-card:hover {
    background: var(--bg-card-hover);
    border-color: rgba(218, 101, 86, 0.4);
    transform: translateY(-1px);
  }

  .tablet-account-card.is-selected {
    background: var(--bg-surface);
    border-color: var(--palette-coral);
    box-shadow: var(--shadow-raised);
  }

  .card-logo-frame {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: var(--bg-input);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    flex-shrink: 0;
  }

  .card-logo-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .card-text-body {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .card-acc-name {
    font-size: 0.78rem;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .card-acc-balance {
    font-size: 0.75rem;
    color: var(--palette-coral);
    font-weight: 800;
  }

  .card-check-pill {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--palette-coral);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .empty-account-warning {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.75rem 1rem;
    border-radius: 10px;
    background: rgba(239, 68, 68, 0.1);
    color: #ef4444;
    font-size: 0.8rem;
    border: 1px dashed rgba(239, 68, 68, 0.3);
  }

  .balance-warning-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.5rem;
    padding: 0.6rem 0.85rem;
    border-radius: 10px;
    background: rgba(234, 179, 8, 0.12);
    color: #ca8a04;
    border: 1px solid rgba(234, 179, 8, 0.3);
    font-size: 0.75rem;
  }

  /* --- 3. AMOUNT & SUGGESTIONS --- */
  .input-with-currency {
    position: relative;
    display: flex;
    align-items: center;
  }

  .currency-prefix {
    position: absolute;
    left: 1rem;
    font-size: 1rem;
    font-weight: 800;
    color: var(--palette-coral);
    pointer-events: none;
  }

  .amount-input {
    padding-left: 2.75rem;
    font-size: 1.35rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .calc-modifier-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 0.5rem;
  }

  .calc-label {
    font-size: 0.72rem;
    color: var(--text-muted);
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    margin-right: 0.25rem;
  }

  .btn-calc-pill {
    padding: 0.25rem 0.55rem;
    border-radius: 6px;
    font-size: 0.72rem;
    font-weight: 700;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    color: var(--text-main);
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .btn-calc-pill:hover {
    background: var(--bg-card-hover);
    border-color: var(--palette-coral);
    color: var(--palette-coral);
  }

  .btn-calc-pill.reset-btn {
    color: #ef4444;
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
  }

  .section-sub-label {
    font-size: 0.72rem;
    font-weight: 700;
    color: var(--text-muted);
    margin-top: 0.65rem;
    margin-bottom: 0.35rem;
  }

  .quick-chips-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(78px, 1fr));
    gap: 0.4rem;
  }

  .chip-btn {
    padding: 0.45rem 0.3rem;
    border-radius: 8px;
    font-size: 0.75rem;
    font-weight: 700;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    color: var(--text-muted);
    cursor: pointer;
    text-align: center;
    transition: all 0.15s ease;
  }

  .chip-btn:hover {
    background: var(--bg-card-hover);
    color: var(--text-main);
    border-color: var(--palette-coral);
  }

  .chip-btn.active {
    background: rgba(218, 101, 86, 0.15);
    color: var(--palette-coral);
    border-color: var(--palette-coral);
    font-weight: 800;
  }

  /* --- 4. FEE SECTION --- */
  .fee-preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-bottom: 0.4rem;
  }

  .fee-preset-btn {
    padding: 0.35rem 0.65rem;
    border-radius: 8px;
    font-size: 0.75rem;
    font-weight: 700;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .fee-preset-btn:hover {
    border-color: var(--palette-coral);
    color: var(--text-main);
  }

  .fee-preset-btn.is-active {
    background: rgba(16, 185, 129, 0.15);
    color: #10b981;
    border-color: #10b981;
    font-weight: 800;
  }

  .custom-fee-input-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  /* --- 5. CUSTOMER DETAILS --- */
  .customer-details-box {
    padding: 0.85rem;
    background: var(--bg-input);
    border-radius: 12px;
    border: 1px solid var(--border-subtle);
  }

  .customer-row-grid {
    display: flex;
    gap: 0.75rem;
  }

  @media (max-width: 600px) {
    .customer-row-grid {
      flex-direction: column;
    }
  }

  .input-icon-wrap {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
  }

  .input-icon {
    position: absolute;
    left: 0.85rem;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    z-index: 2;
    transition: color 0.15s ease;
  }

  .input-icon-wrap:focus-within .input-icon {
    color: var(--palette-coral);
  }

  .input-with-icon {
    width: 100%;
    padding-left: 2.35rem !important;
  }

  /* --- 6. LIVE SUMMARY BOX --- */
  .live-summary-box {
    padding: 1.15rem;
    border-radius: 14px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .summary-account-selected-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .summary-divider {
    height: 1px;
    background: var(--border-subtle);
  }

  .summary-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.88rem;
  }

  .admin-fee-badge {
    font-size: 0.62rem;
    font-weight: 800;
    padding: 0.1rem 0.35rem;
    border-radius: 4px;
    background: rgba(34, 197, 94, 0.15);
    color: #16a34a;
  }

  .summary-total-row {
    padding-top: 0.25rem;
  }

  .total-label-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .total-label-lead {
    font-weight: 800;
    font-size: 0.92rem;
    color: var(--text-main);
  }

  .total-amount-val {
    font-size: 1.5rem;
    font-weight: 900;
  }

  .submit-exchange-btn {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    font-weight: 800;
  }

  /* --- TODAY AGENT STATS --- */
  .today-agent-stats-grid {
    display: grid;
    grid-template-columns: 1fr 1.2fr 1fr;
    gap: 0.5rem;
    margin-bottom: 0.85rem;
  }

  .today-stat-box {
    padding: 0.75rem;
    border-radius: 12px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .today-stat-box.highlight {
    background: rgba(16, 185, 129, 0.08);
    border-color: rgba(16, 185, 129, 0.25);
  }

  .stat-box-title {
    font-size: 0.65rem;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  /* --- HISTORY TABLE --- */
  .five-days-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.65rem;
    padding: 0.15rem 0.45rem;
    border-radius: 999px;
    background: rgba(235, 137, 91, 0.12);
    color: var(--palette-peach);
  }

  .history-filter-bar {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: 0.85rem 0;
  }

  .filter-pills-wrap {
    display: flex;
    gap: 0.35rem;
  }

  .filter-pill-btn {
    padding: 0.3rem 0.65rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 700;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    color: var(--text-muted);
    cursor: pointer;
  }

  .filter-pill-btn.is-active {
    background: var(--palette-coral);
    color: #ffffff;
    border-color: var(--palette-coral);
  }

  .history-search-box {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    max-width: 320px;
  }

  @media (max-width: 600px) {
    .history-search-box {
      max-width: 100%;
    }
  }

  .search-icon {
    position: absolute;
    left: 0.85rem;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    z-index: 2;
    transition: color 0.15s ease;
  }

  .history-search-box:focus-within .search-icon {
    color: var(--palette-coral);
  }

  .history-search-input {
    width: 100%;
    padding: 0.52rem 0.85rem 0.52rem 2.35rem;
    font-size: 0.82rem;
    border-radius: var(--radius-md);
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    color: var(--text-main);
    box-shadow: var(--shadow-sunken);
    outline: none;
    transition: all 0.2s ease;
  }

  .history-search-input:focus {
    border-color: var(--border-focus);
    box-shadow:
      var(--shadow-sunken),
      0 0 0 3px var(--primary-glow);
  }

  .history-table-frame {
    max-height: 400px;
    overflow-y: auto;
  }

  .history-ref {
    font-size: 0.78rem;
    display: block;
  }

  .history-time {
    font-size: 0.7rem;
    display: block;
  }

  .history-note {
    font-size: 0.68rem;
    color: var(--text-muted);
    display: block;
    font-style: italic;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 160px;
  }

  .action-receipt-btn {
    padding: 0.25rem 0.5rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  /* --- VOID STYLING --- */
  .is-voided-row {
    opacity: 0.65;
    background: rgba(220, 38, 38, 0.03);
  }

  .text-line-through {
    text-decoration: line-through;
  }

  .void-tag-pill {
    font-size: 0.62rem;
    font-weight: 800;
    padding: 0.12rem 0.45rem;
    border-radius: 999px;
    background: rgba(239, 68, 68, 0.15);
    color: #ef4444;
    border: 1px solid rgba(239, 68, 68, 0.35);
    letter-spacing: 0.03em;
  }

  .void-note-text {
    color: #ef4444 !important;
    font-weight: 600;
  }

  .badge-muted {
    background: rgba(120, 113, 108, 0.15);
    color: var(--text-muted);
  }

  .btn-danger-outline {
    background: rgba(239, 68, 68, 0.08);
    border: 1px solid rgba(239, 68, 68, 0.35);
    color: #ef4444;
    padding: 0.25rem 0.5rem;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.72rem;
    font-weight: 700;
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .btn-danger-outline:hover {
    background: #ef4444;
    color: #ffffff;
    border-color: #ef4444;
  }

  .void-status-label {
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--text-muted);
    padding: 0.2rem 0.45rem;
    border-radius: 4px;
    background: rgba(120, 113, 108, 0.12);
  }

  .receipt-void-banner {
    background: #fee2e2;
    color: #b91c1c;
    border: 1.5px dashed #dc2626;
    padding: 0.4rem;
    font-weight: 900;
    font-size: 0.75rem;
    text-align: center;
    border-radius: 6px;
    margin-bottom: 0.75rem;
    letter-spacing: 0.05em;
  }

  .history-pagination-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-top: 0.75rem;
    border-top: 1px solid var(--border-subtle);
    margin-top: 0.75rem;
  }

  .pagination-buttons {
    display: flex;
    gap: 0.25rem;
  }

  .page-nav-btn,
  .page-num-btn {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    font-size: 0.75rem;
    cursor: pointer;
    color: var(--text-main);
  }

  .page-num-btn.is-active {
    background: var(--palette-coral);
    color: #ffffff;
    border-color: var(--palette-coral);
    font-weight: 800;
  }

  /* --- THERMAL RECEIPT MODAL --- */
  .receipt-dialog {
    max-width: 440px;
  }

  .receipt-modal-body {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .thermal-receipt-printable {
    background: #ffffff;
    color: #000000;
    padding: 1.25rem;
    border-radius: 10px;
    box-shadow: 0 4px 15px rgba(0, 0, 0, 0.15);
    font-family: "JetBrains Mono", monospace, courier;
    font-size: 0.8rem;
  }

  .receipt-header-center,
  .receipt-footer-center {
    text-align: center;
  }

  .receipt-store-name {
    font-size: 1.1rem;
    font-weight: 900;
    letter-spacing: 0.05em;
    margin: 0;
  }

  .receipt-sub {
    font-size: 0.65rem;
    color: #555;
    margin: 0.15rem 0 0.35rem;
  }

  .receipt-divider {
    font-size: 0.65rem;
    color: #777;
    margin: 0.25rem 0;
    overflow: hidden;
  }

  .receipt-meta-grid {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin: 0.5rem 0;
  }

  .meta-row {
    display: flex;
    justify-content: space-between;
    font-size: 0.72rem;
  }

  .receipt-amount-section {
    margin: 0.5rem 0;
  }

  .amt-row {
    display: flex;
    justify-content: space-between;
    font-size: 0.78rem;
    margin: 0.2rem 0;
  }

  .amt-row.total-highlight {
    font-size: 0.9rem;
    font-weight: 900;
    padding-top: 0.2rem;
  }

  .thank-you-msg {
    font-weight: 800;
    font-size: 0.78rem;
    margin: 0.35rem 0 0.15rem;
  }

  .footer-hint {
    font-size: 0.65rem;
    color: #555;
    margin: 0;
  }

  .receipt-actions-bar {
    display: flex;
    gap: 0.75rem;
  }

  .ppob-icon-frame {
    background: rgba(245, 158, 11, 0.14);
    color: #f59e0b;
  }

  .ppob-tab-btn.is-active {
    border-color: #f59e0b;
  }

  .ppob-info-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    padding: 0.75rem 0.9rem;
    border-radius: 12px;
    background: rgba(16, 185, 129, 0.1);
    border: 1px solid rgba(16, 185, 129, 0.28);
    color: var(--text-main);
    font-size: 0.78rem;
    line-height: 1.45;
  }

  .ppob-info-banner :global(svg) {
    color: var(--success);
    flex-shrink: 0;
    margin-top: 2px;
  }

  .ppob-mode-switch {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (max-width: 540px) {
    .ppob-mode-switch {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .ppob-mode-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    padding: 0.55rem 0.75rem;
    border-radius: 10px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    font-size: 0.76rem;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .ppob-mode-btn.is-active {
    background: rgba(245, 158, 11, 0.14);
    border-color: #f59e0b;
    color: var(--text-main);
  }

  .ppob-calc-box {
    margin-top: 0.55rem;
    padding: 0.85rem;
    border-radius: 12px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
  }

  .ppob-rounding-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    margin-top: 0.35rem;
  }

  @media (max-width: 540px) {
    .ppob-rounding-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .ppob-round-pill {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.12rem;
    padding: 0.55rem 0.7rem;
    border-radius: 10px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-surface);
    cursor: pointer;
    text-align: left;
    transition: all 0.15s ease;
  }

  .ppob-round-pill:hover,
  .ppob-round-pill.is-active {
    border-color: #10b981;
    background: rgba(16, 185, 129, 0.12);
  }

  .round-sell {
    font-size: 0.78rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .round-profit {
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--success);
  }

  .badge-ppob {
    background: rgba(245, 158, 11, 0.16);
    color: #f59e0b;
    border: 1px solid rgba(245, 158, 11, 0.35);
  }

  /* PRINT MEDIA FOR THERMAL RECEIPT */
  @media print {
    body * {
      visibility: hidden;
    }
    .thermal-receipt-printable,
    .thermal-receipt-printable * {
      visibility: visible;
    }
    .thermal-receipt-printable {
      position: fixed;
      left: 0;
      top: 0;
      width: 100%;
      max-width: 58mm;
      margin: 0;
      padding: 2mm;
      box-shadow: none;
      border-radius: 0;
    }
  }
</style>
