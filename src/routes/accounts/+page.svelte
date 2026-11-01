<script lang="ts">
  import { onMount } from "svelte";
  import {
    Landmark,
    Plus,
    Search,
    Edit,
    Trash2,
    ArrowLeftRight,
    History,
    Wallet,
    CheckCircle2,
    Building2,
    Coins,
    CreditCard,
    AlertCircle,
    X,
    Send,
    Upload,
    ImageIcon,
    Link,
    Sparkles,
    Zap,
    ArrowRight,
    Store,
    Globe,
  } from "lucide-svelte";
  import { api, API_URL } from "$lib/api";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import {
    alertSuccess,
    alertError,
    alertWarning,
    confirmDialog,
  } from "$lib/swal";
  import {
    optimizeImageToWebP,
    formatBytes,
    type ImageOptimizationResult,
  } from "$lib/utils/imageOptimizer";

  let accounts = $state<any[]>([]);
  let loading = $state(true);
  let searchQuery = $state("");
  let filterStatus = $state<"all" | "active">("all");
  let filterBranch = $state<string>("all");

  // Modals state
  let showAddModal = $state(false);
  let showEditModal = $state(false);
  let showMutationsModal = $state(false);

  // Form states for Add
  let newAccountName = $state("");
  let newInitialBalance = $state(0);
  let newImageUrl = $state("");
  let newIsActive = $state(true);
  let newBranchId = $state("all");
  let isSubmitting = $state(false);

  // Form states for Edit
  let editId = $state<number | null>(null);
  let editAccountName = $state("");
  let editImageUrl = $state("");
  let editIsActive = $state(true);
  let editBranchId = $state("all");

  // Logo Input Mode ('preset' | 'upload' | 'url')
  let addLogoMode = $state<"preset" | "upload" | "url">("preset");
  let editLogoMode = $state<"preset" | "upload" | "url">("preset");
  let newImageStats = $state<ImageOptimizationResult | null>(null);
  let editImageStats = $state<ImageOptimizationResult | null>(null);
  let isOptimizingImage = $state(false);

  // Mutations modal state
  let selectedAccount = $state<any>(null);
  let accountMutations = $state<any[]>([]);
  let loadingMutations = $state(false);

  // Preset Bank & Wallet Logos for 1-click selection
  const PRESET_LOGOS = [
    {
      name: "Kas Tunai",
      url: "https://cdn-icons-png.flaticon.com/512/2488/2488749.png",
      label: "Laci Kas",
    },
    {
      name: "SeaBank",
      url: "https://upload.wikimedia.org/wikipedia/commons/e/eb/SeaBank_Logo.png",
      label: "SeaBank",
    },
    {
      name: "BCA",
      url: "https://upload.wikimedia.org/wikipedia/commons/5/5c/Bank_Central_Asia.svg",
      label: "BCA",
    },
    {
      name: "BRI",
      url: "https://upload.wikimedia.org/wikipedia/commons/6/68/BANK_BRI_logo.svg",
      label: "BRI",
    },
    {
      name: "Mandiri",
      url: "https://upload.wikimedia.org/wikipedia/commons/a/ad/Bank_Mandiri_logo_2016.svg",
      label: "Mandiri",
    },
    {
      name: "BNI",
      url: "https://upload.wikimedia.org/wikipedia/id/5/55/BNI_logo.svg",
      label: "BNI",
    },
    {
      name: "DANA",
      url: "https://upload.wikimedia.org/wikipedia/commons/7/72/Logo_dana_blue.svg",
      label: "DANA",
    },
    {
      name: "GoPay",
      url: "https://upload.wikimedia.org/wikipedia/commons/8/86/Gopay_logo.svg",
      label: "GoPay",
    },
    {
      name: "OVO",
      url: "https://upload.wikimedia.org/wikipedia/commons/e/eb/Logo_ovo_purple.svg",
      label: "OVO",
    },
  ];

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val);
  }

  function getAccountType(name: string): {
    label: string;
    color: string;
    icon: any;
  } {
    const lower = name.toLowerCase();
    if (
      lower.includes("kas") ||
      lower.includes("tunai") ||
      lower.includes("laci")
    ) {
      return { label: "Kas Tunai", color: "var(--palette-coral)", icon: Coins };
    }
    if (
      lower.includes("dana") ||
      lower.includes("gopay") ||
      lower.includes("ovo") ||
      lower.includes("shopeepay")
    ) {
      return { label: "E-Wallet", color: "var(--palette-peach)", icon: Wallet };
    }
    if (
      lower.includes("seabank") ||
      lower.includes("jago") ||
      lower.includes("neo") ||
      lower.includes("blu")
    ) {
      return {
        label: "Bank Digital",
        color: "var(--palette-apricot)",
        icon: CreditCard,
      };
    }
    return {
      label: "Bank Konvensional",
      color: "var(--palette-rust)",
      icon: Building2,
    };
  }

  async function processFileAndOptimize(file: File, isEdit: boolean) {
    if (
      !file.type.startsWith("image/") &&
      !file.name.match(/\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i)
    ) {
      alertWarning(
        "Format Tidak Didukung",
        "Pastikan file berupa gambar (PNG, JPG, SVG, WebP, dll)",
      );
      return;
    }

    try {
      isOptimizingImage = true;
      const res = await optimizeImageToWebP(file, {
        maxWidth: 512,
        maxHeight: 512,
        quality: 0.85,
      });
      if (isEdit) {
        editImageUrl = res.dataUrl;
        editImageStats = res;
      } else {
        newImageUrl = res.dataUrl;
        newImageStats = res;
      }
    } catch (err: any) {
      console.error("Gagal optimasi gambar rekening:", err);
      alertWarning(
        "Gagal Optimasi Gambar",
        err?.message || "Gagal mengonversi gambar ke WebP.",
      );
    } finally {
      isOptimizingImage = false;
    }
  }

  function handleFileSelect(e: Event, isEdit: boolean) {
    const target = e.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;
    processFileAndOptimize(file, isEdit);
    target.value = "";
  }

  function handleDrop(e: DragEvent, isEdit: boolean) {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      processFileAndOptimize(file, isEdit);
    }
  }

  async function convertUrlToWebP(isEdit: boolean) {
    const currentUrl = isEdit ? editImageUrl : newImageUrl;
    if (!currentUrl || currentUrl.startsWith("data:image/webp")) return;

    try {
      isOptimizingImage = true;
      const res = await optimizeImageToWebP(currentUrl, {
        maxWidth: 512,
        maxHeight: 512,
        quality: 0.85,
      });
      if (isEdit) {
        editImageUrl = res.dataUrl;
        editImageStats = res;
      } else {
        newImageUrl = res.dataUrl;
        newImageStats = res;
      }
      alertSuccess(
        "Terkonversi ke WebP!",
        `Gambar berhasil dioptimalkan (-${res.savedPercentage}% lebih hemat).`,
      );
    } catch (e: any) {
      alertWarning(
        "CORS / Proteksi Server",
        "Browser membatasi pengambilan gambar URL karena CORS. Silakan unduh gambar dan upload langsung.",
      );
    } finally {
      isOptimizingImage = false;
    }
  }

  async function loadAccounts() {
    loading = true;
    try {
      const res = await api.api.v1.accounts.get({ query: { all: "true" } });
      if (res.data?.success && res.data.data) {
        accounts = res.data.data;
      }
    } catch (e) {
      console.error("Gagal memuat akun:", e);
      accounts = [
        {
          id: 1,
          account_name: "Kas Tunai (Laci Kasir)",
          balance: 1500000,
          is_active: true,
          image_url: "https://cdn-icons-png.flaticon.com/512/2488/2488749.png",
        },
        {
          id: 2,
          account_name: "SeaBank Operasional",
          balance: 5000000,
          is_active: true,
          image_url:
            "https://upload.wikimedia.org/wikipedia/commons/e/eb/SeaBank_Logo.png",
        },
        {
          id: 3,
          account_name: "BCA Rekening Utama",
          balance: 7500000,
          is_active: true,
          image_url:
            "https://upload.wikimedia.org/wikipedia/commons/5/5c/Bank_Central_Asia.svg",
        },
        {
          id: 4,
          account_name: "DANA Kasir",
          balance: 2000000,
          is_active: true,
          image_url:
            "https://upload.wikimedia.org/wikipedia/commons/7/72/Logo_dana_blue.svg",
        },
        {
          id: 5,
          account_name: "BRI Link / Agen",
          balance: 3500000,
          is_active: true,
          image_url:
            "https://upload.wikimedia.org/wikipedia/commons/6/68/BANK_BRI_logo.svg",
        },
      ];
    } finally {
      loading = false;
    }
  }

  async function handleCreateAccount(e: Event) {
    e.preventDefault();
    if (!newAccountName.trim()) {
      alertWarning("Validasi Gagal", "Nama rekening wajib diisi");
      return;
    }

    isSubmitting = true;
    try {
      const res = await api.api.v1.accounts.post({
        account_name: newAccountName.trim(),
        balance: Number(newInitialBalance) || 0,
        image_url: newImageUrl.trim() || undefined,
        is_active: newIsActive,
        branch_id: newBranchId,
      });

      if (res.data?.success) {
        alertSuccess(
          "Berhasil Didaftarkan!",
          "Rekening baru berhasil disimpan ke sistem.",
        );
        newAccountName = "";
        newInitialBalance = 0;
        newImageUrl = "";
        newIsActive = true;
        newBranchId = "all";
        showAddModal = false;
        await loadAccounts();
      } else {
        const msg =
          res.data?.error?.message ||
          (res as any).error?.value?.error?.message ||
          (res as any).error?.value?.message ||
          (res as any).error?.message ||
          "Kesalahan server";
        alertError("Gagal Menambahkan Rekening", msg);
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    } finally {
      isSubmitting = false;
    }
  }

  function openEditModal(acc: any) {
    editId = acc.id;
    editAccountName = acc.account_name;
    editImageUrl = acc.image_url || "";
    editIsActive = acc.is_active;
    editBranchId = acc.branch_id || "all";
    editImageStats = null;
    showEditModal = true;
  }

  async function handleUpdateAccount(e: Event) {
    e.preventDefault();
    if (!editId || !editAccountName.trim()) return;

    isSubmitting = true;
    try {
      const res = await (api.api.v1.accounts as any)({ id: editId }).put({
        account_name: editAccountName.trim(),
        image_url: editImageUrl.trim() || undefined,
        is_active: editIsActive,
        branch_id: editBranchId,
      });

      if (res.data?.success) {
        alertSuccess(
          "Berhasil Diperbarui!",
          "Data rekening berhasil diperbarui.",
        );
        showEditModal = false;
        await loadAccounts();
      } else {
        const msg =
          res.data?.error?.message ||
          (res as any).error?.value?.error?.message ||
          (res as any).error?.value?.message ||
          (res as any).error?.message ||
          "Kesalahan server";
        alertError("Gagal Memperbarui", msg);
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleDeleteAccount(acc: any) {
    const confirmed = await confirmDialog({
      title: "Hapus / Nonaktifkan Rekening?",
      text: `Apakah Anda yakin ingin menghapus atau menonaktifkan rekening "${acc.account_name}"?`,
      isDanger: true,
      confirmText: "Ya, Proses",
    });
    if (!confirmed) return;

    try {
      const res = await api.api.v1.accounts({ id: acc.id }).delete();
      if (res.data?.success) {
        alertSuccess(
          "Berhasil!",
          res.data.message || "Rekening berhasil diproses.",
        );
        await loadAccounts();
      } else {
        const msg =
          res.data?.error?.message ||
          (res as any).error?.value?.error?.message ||
          (res as any).error?.value?.message ||
          (res as any).error?.message ||
          "Kesalahan server";
        alertError("Gagal Menghapus", msg);
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    }
  }

  async function handleForceDeleteAccount(acc: any) {
    if (!auth.isOwner) {
      alertError(
        "Akses Ditolak",
        "Fitur Hapus Paksa ini khusus untuk pengguna dengan peran Owner.",
      );
      return;
    }

    const confirmed = await confirmDialog({
      title: "⚠️ HAPUS PAKSA REKENING?",
      text: `PERINGATAN KHUSUS OWNER: Rekening "${acc.account_name}" beserta SELURUH riwayat mutasinya akan DIHAPUS PERMANEN dari database Supabase. Semua jejak mutasi akun ini akan hilang dan tidak dapat dipulihkan! Lanjutkan?`,
      isDanger: true,
      confirmText: "Ya, Hapus Paksa & Semua Mutasi",
    });
    if (!confirmed) return;

    try {
      const res = await fetch(`${API_URL}/api/v1/accounts/${acc.id}?force=true&role=owner`, {
        method: "DELETE",
        headers: {
          "x-user-role": "owner"
        }
      });
      const data = await res.json();
      if (data?.success) {
        alertSuccess(
          "Berhasil Dihapus Paksa!",
          data.message ||
            "Rekening dan seluruh mutasinya telah terhapus permanen.",
        );
        showEditModal = false;
        await loadAccounts();
      } else {
        alertError(
          "Gagal Hapus Paksa",
          data?.error?.message || "Terjadi kesalahan server",
        );
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    }
  }

  async function openMutationsModal(acc: any) {
    selectedAccount = acc;
    loadingMutations = true;
    showMutationsModal = true;
    try {
      const res = await api.api.v1.accounts({ id: acc.id }).get();
      if (res.data?.success && res.data.data) {
        accountMutations = res.data.data.recent_mutations || [];
      } else {
        accountMutations = [];
      }
    } catch (e) {
      accountMutations = [];
    } finally {
      loadingMutations = false;
    }
  }

  let filteredAccounts = $derived(
    accounts.filter((a) => {
      const matchesSearch = a.account_name
        .toLowerCase()
        .includes(searchQuery.toLowerCase());
      const matchesStatus = filterStatus === "all" ? true : a.is_active;
      const matchesBranch =
        filterBranch === "all" ? true : a.branch_id === filterBranch;
      return matchesSearch && matchesStatus && matchesBranch;
    }),
  );

  let totalBalance = $derived(
    accounts
      .filter((a) => a.is_active)
      .reduce((sum, a) => sum + Number(a.balance || 0), 0),
  );

  let totalActive = $derived(accounts.filter((a) => a.is_active).length);

  onMount(() => {
    loadAccounts();
    branch.loadBranches();
  });
</script>

<div class="accounts-page">
  <!-- PAGE HEADER -->
  <div class="header-section">
    <div>
      <div
        style="display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.25rem;"
      >
        <span class="badge badge-primary">MASTER DATA</span>
        <h1 class="page-title">Master Rekening & Kas</h1>
      </div>
      <p class="page-subtitle">
        Kelola daftar rekening bank, dompet digital, logo/avatar resmi, dan kas
        laci toko.
      </p>
    </div>

    <div style="display: flex; gap: 0.75rem; align-items: center;">
      <a href="/transfers" class="btn btn-outline">
        <Send size={16} /> Transfer Antar Kas
      </a>
      <button
        class="btn btn-primary btn-lg"
        onclick={() => (showAddModal = true)}
      >
        <Plus size={18} /> Tambah Rekening
      </button>
    </div>
  </div>

  <!-- KPI SUMMARY CARDS -->
  <div class="grid grid-cols-3 gap-4">
    <div class="card stat-card stat-primary">
      <div
        style="display: flex; justify-content: space-between; align-items: flex-start;"
      >
        <span class="form-label">Total Saldo Likuiditas (Aktif)</span>
        <div
          style="background: var(--primary-glow); padding: 0.4rem; border-radius: var(--radius-sm);"
        >
          <Wallet size={18} class="text-primary" />
        </div>
      </div>
      <h3
        style="font-size: 1.6rem; font-family: var(--font-mono); font-weight: 800; color: var(--palette-coral);"
      >
        {formatRp(totalBalance)}
      </h3>
      <span class="text-xs text-muted"
        >Akumulasi seluruh kas laci & rekening aktif</span
      >
    </div>

    <div class="card stat-card stat-warning">
      <div
        style="display: flex; justify-content: space-between; align-items: flex-start;"
      >
        <span class="form-label">Jumlah Rekening Aktif</span>
        <div
          style="background: var(--warning-glow); padding: 0.4rem; border-radius: var(--radius-sm);"
        >
          <CheckCircle2 size={18} style="color: var(--palette-peach);" />
        </div>
      </div>
      <h3
        style="font-size: 1.6rem; font-family: var(--font-mono); font-weight: 800;"
      >
        {totalActive}
        <span
          style="font-size: 0.9rem; font-weight: 600; color: var(--text-muted);"
          >/ {accounts.length} Akun</span
        >
      </h3>
      <span class="text-xs text-muted"
        >Siap digunakan untuk transaksi POS & Jasa</span
      >
    </div>

    <div class="card stat-card stat-purple">
      <div
        style="display: flex; justify-content: space-between; align-items: flex-start;"
      >
        <span class="form-label">Visual & Branding Logo</span>
        <div
          style="background: rgba(139, 92, 246, 0.2); padding: 0.4rem; border-radius: var(--radius-sm);"
        >
          <ImageIcon size={18} style="color: var(--purple);" />
        </div>
      </div>
      <h3
        style="font-size: 1.25rem; font-weight: 800; color: var(--text-main); margin-top: 0.25rem;"
      >
        Logo Resmi Akun
      </h3>
      <span class="text-xs text-muted"
        >Mendukung upload gambar atau logo preset bank</span
      >
    </div>
  </div>

  <!-- SEARCH & FILTER CONTROLS -->
  <div class="card accounts-filter-card">
    <div style="position: relative; flex: 1; max-width: 400px;">
      <input
        bind:value={searchQuery}
        class="input text-sm"
        placeholder="Cari nama rekening atau bank..."
      />
      <Search
        size={16}
        class="text-muted"
        style="position: absolute; right: 12px; top: 12px;"
      />
    </div>

    <div
      style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap;"
    >
      <span class="text-xs text-muted font-bold">Filter Status:</span>
      <button
        type="button"
        class="btn btn-sm {filterStatus === 'all'
          ? 'btn-primary'
          : 'btn-outline'}"
        onclick={() => (filterStatus = "all")}
      >
        Semua ({accounts.length})
      </button>
      <button
        type="button"
        class="btn btn-sm {filterStatus === 'active'
          ? 'btn-primary'
          : 'btn-outline'}"
        onclick={() => (filterStatus = "active")}
      >
        Hanya Aktif ({totalActive})
      </button>

      <span class="text-xs text-muted font-bold" style="margin-left: 0.5rem;"
        >Cabang:</span
      >
      <select
        class="select"
        style="padding: 0.25rem 0.5rem; font-size: 0.78rem; font-weight: 700; width: auto;"
        bind:value={filterBranch}
      >
        <option value="all">Semua Cabang</option>
        {#each branch.branches as b}
          <option value={b.id}>{b.name}</option>
        {/each}
      </select>
    </div>
  </div>

  <!-- ACCOUNTS 3D NEUMORPHIC GRID -->
  {#if loading}
    <div
      class="card"
      style="text-align: center; padding: 4rem; color: var(--text-muted);"
    >
      <p>Memuat data rekening kas & bank...</p>
    </div>
  {:else if filteredAccounts.length === 0}
    <div
      class="card"
      style="text-align: center; padding: 4rem; color: var(--text-muted);"
    >
      <AlertCircle
        size={32}
        style="margin: 0 auto 0.75rem auto; opacity: 0.5;"
      />
      <h3 style="font-size: 1.1rem; font-weight: 700; color: var(--text-main);">
        Tidak ada rekening ditemukan
      </h3>
      <p style="font-size: 0.85rem; margin-top: 0.25rem;">
        Coba sesuaikan kata kunci pencarian atau tambah rekening baru.
      </p>
    </div>
  {:else}
    <div class="grid grid-cols-3 gap-4">
      {#each filteredAccounts as acc}
        {@const typeInfo = getAccountType(acc.account_name)}
        <div
          class="card account-3d-card"
          class:account-inactive={!acc.is_active}
        >
          <!-- Card Top Bar: Logo & Badges -->
          <div
            style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.85rem;"
          >
            <!-- Brand Logo / Avatar Box -->
            <div class="account-logo-box">
              {#if acc.image_url}
                <img
                  src={acc.image_url}
                  alt={acc.account_name}
                  class="logo-img"
                  onerror={(e) => {
                    const img = e.currentTarget as HTMLImageElement;
                    img.style.display = "none";
                    img.parentElement?.classList.add("fallback-mode");
                  }}
                />
              {:else}
                <typeInfo.icon size={22} style="color: {typeInfo.color};" />
              {/if}
            </div>

            <!-- Status Indicator & Type Badge -->
            <div
              style="display: flex; flex-direction: column; align-items: flex-end; gap: 0.35rem;"
            >
              <span
                class="badge {acc.is_active ? 'badge-success' : 'badge-danger'}"
              >
                {acc.is_active ? "Aktif" : "Nonaktif"}
              </span>
              <span
                class="badge"
                style="background: rgba(218, 101, 86, 0.12); color: {typeInfo.color}; font-size: 0.68rem;"
              >
                {typeInfo.label}
              </span>
              {#if acc.branch_id === "cabang-1"}
                <span
                  class="badge"
                  style="background: rgba(16, 185, 129, 0.15); color: #059669; font-size: 0.65rem; font-weight: 700;"
                >
                  Toko 1 (Pusat)
                </span>
              {:else if acc.branch_id === "cabang-2"}
                <span
                  class="badge"
                  style="background: rgba(59, 130, 246, 0.15); color: #2563eb; font-size: 0.65rem; font-weight: 700;"
                >
                  Toko 2 (Cabang)
                </span>
              {:else}
                <span
                  class="badge"
                  style="background: rgba(235, 137, 91, 0.15); color: #d97706; font-size: 0.65rem; font-weight: 700;"
                >
                  Semua Cabang
                </span>
              {/if}
            </div>
          </div>

          <!-- Account Name -->
          <h3 class="account-title">{acc.account_name}</h3>
          <span
            class="text-xs text-muted"
            style="display: block; margin-bottom: 1rem;"
            >ID Rekening: #{acc.id}</span
          >

          <!-- Balance Box (Sunken Well) -->
          <div class="balance-box">
            <span
              class="text-xs text-muted font-bold"
              style="letter-spacing: 0.05em;">SALDO SAAT INI</span
            >
            <div class="balance-num font-mono">{formatRp(acc.balance)}</div>
          </div>

          <!-- Action Buttons Bar -->
          <div class="account-actions">
            <button
              type="button"
              class="btn btn-outline btn-sm action-btn"
              onclick={() => openMutationsModal(acc)}
              title="Lihat Mutasi Kas Akun"
            >
              <History size={14} /> Mutasi
            </button>

            <button
              type="button"
              class="btn btn-outline btn-sm action-btn"
              onclick={() => openEditModal(acc)}
              title="Ubah Nama, Logo, atau Status"
            >
              <Edit size={14} /> Edit
            </button>

            <button
              type="button"
              class="btn btn-outline btn-sm action-btn delete-btn"
              onclick={() => handleDeleteAccount(acc)}
              title={acc.is_active ? "Nonaktifkan Rekening" : "Hapus Rekening"}
            >
              <Trash2 size={14} />
            </button>

            {#if auth.isOwner}
              <button
                type="button"
                class="btn btn-outline btn-sm action-btn force-delete-btn"
                onclick={() => handleForceDeleteAccount(acc)}
                title="HAPUS PAKSA (Khusus Owner): Hapus rekening beserta seluruh riwayat mutasinya sampai tuntas"
              >
                <Trash2 size={13} />
                <span>Paksa</span>
              </button>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {/if}

  <!-- ============================================== -->
  <!-- MODAL 1: TAMBAH REKENING BARU DENGAN LOGO      -->
  <!-- ============================================== -->
  {#if showAddModal}
    <div class="modal-backdrop">
      <div class="modal-dialog" style="max-width: 560px;">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <div
              style="background: var(--primary-glow); padding: 0.4rem; border-radius: var(--radius-sm); color: var(--palette-coral);"
            >
              <Landmark size={20} />
            </div>
            <div>
              <h3 style="font-size: 1.15rem; font-weight: 800;">
                Tambah Rekening Baru
              </h3>
              <p class="text-xs text-muted">
                Daftarkan akun kas laci, bank, atau dompet digital toko.
              </p>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            onclick={() => (showAddModal = false)}
          >
            <X size={16} />
          </button>
        </div>

        <form onsubmit={handleCreateAccount}>
          <div
            class="modal-body"
            style="display: flex; flex-direction: column; gap: 1.15rem;"
          >
            <!-- Nama Rekening -->
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="add-account-name"
                >Nama Rekening / Akun</label
              >
              <input
                id="add-account-name"
                bind:value={newAccountName}
                class="input input-lg"
                placeholder="Contoh: SeaBank Kasir, BCA Utama, Laci Kasir..."
                required
              />
            </div>

            <!-- Logo / Gambar Rekening Section -->
            <div class="form-group" style="margin-bottom: 0;">
              <div
                style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;"
              >
                <label class="form-label" style="margin: 0;"
                  >Logo / Gambar Rekening (Opsional)</label
                >
                <!-- Mode Switcher -->
                <div style="display: flex; gap: 0.3rem;">
                  <button
                    type="button"
                    class="btn btn-sm {addLogoMode === 'preset'
                      ? 'btn-primary'
                      : 'btn-outline'}"
                    style="padding: 0.15rem 0.5rem; font-size: 0.7rem;"
                    onclick={() => (addLogoMode = "preset")}
                  >
                    Preset Bank
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm {addLogoMode === 'upload'
                      ? 'btn-primary'
                      : 'btn-outline'}"
                    style="padding: 0.15rem 0.5rem; font-size: 0.7rem;"
                    onclick={() => (addLogoMode = "upload")}
                  >
                    Upload File
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm {addLogoMode === 'url'
                      ? 'btn-primary'
                      : 'btn-outline'}"
                    style="padding: 0.15rem 0.5rem; font-size: 0.7rem;"
                    onclick={() => (addLogoMode = "url")}
                  >
                    Link URL
                  </button>
                </div>
              </div>

              <!-- PREVIEW CONTAINER & CONTROLS -->
              <div
                class="logo-preview-box"
                ondragover={(e) => e.preventDefault()}
                ondrop={(e) => handleDrop(e, false)}
                title="Bisa drag & drop file gambar langsung ke sini untuk auto WebP"
              >
                <!-- Preview Thumb -->
                <div class="preview-avatar">
                  {#if isOptimizingImage}
                    <Zap size={22} class="pulsing-icon text-primary" />
                  {:else if newImageUrl}
                    <img
                      src={newImageUrl}
                      alt="Preview Logo"
                      style="width: 100%; height: 100%; object-fit: contain; padding: 4px;"
                    />
                  {:else}
                    <Landmark
                      size={24}
                      style="color: var(--text-muted); opacity: 0.6;"
                    />
                  {/if}
                </div>

                <!-- Input according to selected mode -->
                <div style="flex: 1; min-width: 0;">
                  {#if addLogoMode === "preset"}
                    <!-- 1-Click Preset Grid -->
                    <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
                      {#each PRESET_LOGOS as p}
                        <button
                          type="button"
                          class="preset-chip"
                          class:selected={newImageUrl === p.url}
                          onclick={() => {
                            newImageUrl = p.url;
                            newImageStats = null;
                          }}
                        >
                          <img src={p.url} alt={p.name} class="chip-img" />
                          <span>{p.label}</span>
                        </button>
                      {/each}
                    </div>
                  {:else if addLogoMode === "upload"}
                    <!-- File Upload Input with WebP auto converter -->
                    <div
                      style="display: flex; flex-direction: column; gap: 0.35rem;"
                    >
                      <div
                        style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap;"
                      >
                        <label
                          class="btn btn-primary btn-sm"
                          style="cursor: pointer; display: flex; align-items: center; gap: 0.4rem;"
                        >
                          <Upload size={14} /> Upload & Auto WebP
                          <input
                            type="file"
                            accept="image/*"
                            style="display: none;"
                            onchange={(e) => handleFileSelect(e, false)}
                            disabled={isOptimizingImage}
                          />
                        </label>
                        <span
                          class="badge"
                          style="background: rgba(16, 185, 129, 0.15); color: var(--success); font-size: 0.68rem; font-weight: 700; display: inline-flex; align-items: center; gap: 0.25rem;"
                        >
                          <Zap size={11} strokeWidth={2.5} />
                          <span>Otomatis Kompresi WebP</span>
                        </span>
                      </div>
                      {#if newImageStats}
                        <div class="webp-stat-badge">
                          <CheckCircle2 size={12} class="text-success" />
                          <span
                            >WebP {formatBytes(
                              newImageStats.optimizedSize,
                            )}</span
                          >
                          <span class="text-success font-bold"
                            >(-{newImageStats.savedPercentage}%)</span
                          >
                        </div>
                      {/if}
                    </div>
                  {:else}
                    <!-- Direct URL Input -->
                    <div
                      style="display: flex; gap: 0.4rem; align-items: center;"
                    >
                      <input
                        bind:value={newImageUrl}
                        class="input text-sm"
                        placeholder="https://example.com/logo-bank.png"
                      />
                      {#if newImageUrl && !newImageUrl.startsWith("data:image/webp")}
                        <button
                          type="button"
                          class="btn btn-outline btn-sm"
                          style="white-space: nowrap; font-size: 0.72rem;"
                          onclick={() => convertUrlToWebP(false)}
                          disabled={isOptimizingImage}
                        >
                          <Sparkles size={12} /> WebP
                        </button>
                      {/if}
                    </div>
                  {/if}
                </div>

                <!-- Reset / Clear Logo -->
                {#if newImageUrl}
                  <button
                    type="button"
                    class="btn btn-outline btn-sm"
                    style="padding: 0.35rem 0.5rem; color: var(--danger);"
                    onclick={() => {
                      newImageUrl = "";
                      newImageStats = null;
                    }}
                    title="Hapus Logo"
                  >
                    <X size={14} />
                  </button>
                {/if}
              </div>
            </div>

            <!-- Saldo Awal -->
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="add-initial-balance"
                >Saldo Awal (Rp)</label
              >
              <input
                id="add-initial-balance"
                type="number"
                bind:value={newInitialBalance}
                class="input font-mono"
                min="0"
                step="1000"
                placeholder="0"
              />
              <span class="text-xs text-muted" style="margin-top: 0.25rem;"
                >Jika diisi > 0, otomatis akan dicatat sebagai mutasi Saldo Awal
                di buku besar.</span
              >
            </div>

            <!-- Cabang Penugasan -->
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="add-account-branch"
                >Cabang Penugasan</label
              >
              <select
                id="add-account-branch"
                class="select"
                bind:value={newBranchId}
              >
                <option value="all">Terkonsolidasi (Semua Cabang)</option>
                {#each branch.branches as b}
                  <option value={b.id}>Khusus {b.name}</option>
                {/each}
              </select>
              <span class="text-xs text-muted" style="margin-top: 0.25rem;"
                >Tentukan apakah rekening kas/bank ini dapat diakses semua
                cabang atau khusus untuk kasir cabang tertentu.</span
              >
            </div>

            <!-- Checkbox Aktif -->
            <div
              style="display: flex; align-items: center; gap: 0.6rem; padding: 0.75rem; background: var(--bg-input); border-radius: var(--radius-md); border: 1px solid var(--border-subtle);"
            >
              <input
                type="checkbox"
                id="newIsActive"
                bind:checked={newIsActive}
                style="width: 18px; height: 18px; cursor: pointer; accent-color: var(--palette-coral);"
              />
              <label
                for="newIsActive"
                style="font-size: 0.85rem; font-weight: 600; cursor: pointer; user-select: none;"
              >
                Langsung aktifkan rekening ini untuk transaksi kasir
              </label>
            </div>
          </div>

          <div class="modal-footer">
            <button
              type="button"
              class="btn btn-outline"
              onclick={() => (showAddModal = false)}
            >
              Batal
            </button>
            <button
              type="submit"
              class="btn btn-primary"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Menyimpan..." : "Simpan Rekening"}
            </button>
          </div>
        </form>
      </div>
    </div>
  {/if}

  <!-- ============================================== -->
  <!-- MODAL 2: EDIT REKENING & LOGO                  -->
  <!-- ============================================== -->
  {#if showEditModal}
    <div class="modal-backdrop">
      <div class="modal-dialog" style="max-width: 560px;">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <div
              style="background: var(--primary-glow); padding: 0.4rem; border-radius: var(--radius-sm); color: var(--palette-coral);"
            >
              <Edit size={20} />
            </div>
            <div>
              <h3 style="font-size: 1.15rem; font-weight: 800;">
                Edit Rekening
              </h3>
              <p class="text-xs text-muted">
                Perbarui nama, logo resmi, dan status aktif rekening.
              </p>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            onclick={() => (showEditModal = false)}
          >
            <X size={16} />
          </button>
        </div>

        <form onsubmit={handleUpdateAccount}>
          <div
            class="modal-body"
            style="display: flex; flex-direction: column; gap: 1.15rem;"
          >
            <!-- Nama Rekening -->
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="edit-account-name"
                >Nama Rekening / Akun</label
              >
              <input
                id="edit-account-name"
                bind:value={editAccountName}
                class="input input-lg"
                required
              />
            </div>

            <!-- Logo Section -->
            <div class="form-group" style="margin-bottom: 0;">
              <div
                style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;"
              >
                <label class="form-label" style="margin: 0;"
                  >Logo / Gambar Rekening</label
                >
                <!-- Mode Switcher -->
                <div style="display: flex; gap: 0.3rem;">
                  <button
                    type="button"
                    class="btn btn-sm {editLogoMode === 'preset'
                      ? 'btn-primary'
                      : 'btn-outline'}"
                    style="padding: 0.15rem 0.5rem; font-size: 0.7rem;"
                    onclick={() => (editLogoMode = "preset")}
                  >
                    Preset Bank
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm {editLogoMode === 'upload'
                      ? 'btn-primary'
                      : 'btn-outline'}"
                    style="padding: 0.15rem 0.5rem; font-size: 0.7rem;"
                    onclick={() => (editLogoMode = "upload")}
                  >
                    Upload File
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm {editLogoMode === 'url'
                      ? 'btn-primary'
                      : 'btn-outline'}"
                    style="padding: 0.15rem 0.5rem; font-size: 0.7rem;"
                    onclick={() => (editLogoMode = "url")}
                  >
                    Link URL
                  </button>
                </div>
              </div>

              <!-- PREVIEW CONTAINER & CONTROLS -->
              <div
                class="logo-preview-box"
                ondragover={(e) => e.preventDefault()}
                ondrop={(e) => handleDrop(e, true)}
                title="Bisa drag & drop file gambar langsung ke sini untuk auto WebP"
              >
                <!-- Preview Thumb -->
                <div class="preview-avatar">
                  {#if isOptimizingImage}
                    <Zap size={22} class="pulsing-icon text-primary" />
                  {:else if editImageUrl}
                    <img
                      src={editImageUrl}
                      alt="Preview Logo"
                      style="width: 100%; height: 100%; object-fit: contain; padding: 4px;"
                    />
                  {:else}
                    <Landmark
                      size={24}
                      style="color: var(--text-muted); opacity: 0.6;"
                    />
                  {/if}
                </div>

                <!-- Input according to selected mode -->
                <div style="flex: 1; min-width: 0;">
                  {#if editLogoMode === "preset"}
                    <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
                      {#each PRESET_LOGOS as p}
                        <button
                          type="button"
                          class="preset-chip"
                          class:selected={editImageUrl === p.url}
                          onclick={() => {
                            editImageUrl = p.url;
                            editImageStats = null;
                          }}
                        >
                          <img src={p.url} alt={p.name} class="chip-img" />
                          <span>{p.label}</span>
                        </button>
                      {/each}
                    </div>
                  {:else if editLogoMode === "upload"}
                    <div
                      style="display: flex; flex-direction: column; gap: 0.35rem;"
                    >
                      <div
                        style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap;"
                      >
                        <label
                          class="btn btn-primary btn-sm"
                          style="cursor: pointer; display: flex; align-items: center; gap: 0.4rem;"
                        >
                          <Upload size={14} /> Ganti File & Auto WebP
                          <input
                            type="file"
                            accept="image/*"
                            style="display: none;"
                            onchange={(e) => handleFileSelect(e, true)}
                            disabled={isOptimizingImage}
                          />
                        </label>
                        <span
                          class="badge"
                          style="background: rgba(16, 185, 129, 0.15); color: var(--success); font-size: 0.68rem; font-weight: 700; display: inline-flex; align-items: center; gap: 0.25rem;"
                        >
                          <Zap size={11} strokeWidth={2.5} />
                          <span>Otomatis Kompresi WebP</span>
                        </span>
                      </div>
                      {#if editImageStats}
                        <div class="webp-stat-badge">
                          <CheckCircle2 size={12} class="text-success" />
                          <span
                            >WebP {formatBytes(
                              editImageStats.optimizedSize,
                            )}</span
                          >
                          <span class="text-success font-bold"
                            >(-{editImageStats.savedPercentage}%)</span
                          >
                        </div>
                      {/if}
                    </div>
                  {:else}
                    <div
                      style="display: flex; gap: 0.4rem; align-items: center;"
                    >
                      <input
                        bind:value={editImageUrl}
                        class="input text-sm"
                        placeholder="https://example.com/logo-bank.png"
                      />
                      {#if editImageUrl && !editImageUrl.startsWith("data:image/webp")}
                        <button
                          type="button"
                          class="btn btn-outline btn-sm"
                          style="white-space: nowrap; font-size: 0.72rem;"
                          onclick={() => convertUrlToWebP(true)}
                          disabled={isOptimizingImage}
                        >
                          <Sparkles size={12} /> WebP
                        </button>
                      {/if}
                    </div>
                  {/if}
                </div>

                {#if editImageUrl}
                  <button
                    type="button"
                    class="btn btn-outline btn-sm"
                    style="padding: 0.35rem 0.5rem; color: var(--danger);"
                    onclick={() => {
                      editImageUrl = "";
                      editImageStats = null;
                    }}
                    title="Hapus Logo"
                  >
                    <X size={14} />
                  </button>
                {/if}
              </div>
            </div>

            <!-- Checkbox Aktif -->
            <div
              style="display: flex; align-items: center; gap: 0.6rem; padding: 0.75rem; background: var(--bg-input); border-radius: var(--radius-md); border: 1px solid var(--border-subtle);"
            >
              <input
                type="checkbox"
                id="editIsActive"
                bind:checked={editIsActive}
                style="width: 18px; height: 18px; cursor: pointer; accent-color: var(--palette-coral);"
              />
              <label
                for="editIsActive"
                style="font-size: 0.85rem; font-weight: 600; cursor: pointer; user-select: none;"
              >
                Status Rekening Aktif
              </label>
            </div>

            <!-- Cabang Penugasan -->
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="edit-account-branch"
                >Cabang Penugasan</label
              >
              <select
                id="edit-account-branch"
                class="select"
                bind:value={editBranchId}
              >
                <option value="all">Terkonsolidasi (Semua Cabang)</option>
                {#each branch.branches as b}
                  <option value={b.id}>Khusus {b.name}</option>
                {/each}
              </select>
            </div>
          </div>

          <div
            class="modal-footer"
            style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;"
          >
            <div>
              {#if auth.isOwner && editId}
                <button
                  type="button"
                  class="btn btn-outline btn-sm"
                  style="color: var(--danger); border-color: rgba(239, 68, 68, 0.4); background: rgba(239, 68, 68, 0.08);"
                  onclick={() =>
                    handleForceDeleteAccount({
                      id: editId,
                      account_name: editAccountName,
                      balance: 0,
                    })}
                  title="HAPUS PAKSA (Khusus Owner): Hapus permanen rekening & semua mutasi"
                >
                  <Trash2 size={14} />
                  <span>Hapus Paksa & Mutasi (Owner)</span>
                </button>
              {/if}
            </div>
            <div style="display: flex; gap: 0.5rem;">
              <button
                type="button"
                class="btn btn-outline"
                onclick={() => (showEditModal = false)}
              >
                Batal
              </button>
              <button
                type="submit"
                class="btn btn-primary"
                disabled={isSubmitting}
              >
                {isSubmitting ? "Menyimpan..." : "Simpan Perubahan"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  {/if}

  <!-- ============================================== -->
  <!-- MODAL 3: RIWAYAT MUTASI AKUN                   -->
  <!-- ============================================== -->
  {#if showMutationsModal && selectedAccount}
    <div class="modal-backdrop">
      <div class="modal-dialog" style="max-width: 680px;">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.75rem;">
            <!-- Logo in Header -->
            <div class="header-logo-box">
              {#if selectedAccount.image_url}
                <img
                  src={selectedAccount.image_url}
                  alt={selectedAccount.account_name}
                  style="width: 100%; height: 100%; object-fit: contain; padding: 2px;"
                />
              {:else}
                <Landmark size={20} style="color: var(--palette-coral);" />
              {/if}
            </div>
            <div>
              <h3 style="font-size: 1.15rem; font-weight: 800;">
                Riwayat Mutasi: {selectedAccount.account_name}
              </h3>
              <p class="text-xs text-muted">
                20 catatan transaksi arus masuk & keluar terakhir.
              </p>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            onclick={() => (showMutationsModal = false)}
          >
            <X size={16} />
          </button>
        </div>

        <div class="modal-body" style="padding: 1rem;">
          {#if loadingMutations}
            <p class="text-center text-muted" style="padding: 2rem;">
              Memuat daftar mutasi...
            </p>
          {:else if accountMutations.length === 0}
            <div
              style="text-align: center; padding: 2.5rem; color: var(--text-muted);"
            >
              <p>Belum ada riwayat mutasi untuk rekening ini.</p>
            </div>
          {:else}
            <div class="table-container">
              <table class="table">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Tipe</th>
                    <th class="text-right">Nominal</th>
                    <th class="text-right">Saldo Akhir</th>
                    <th>Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {#each accountMutations as mut}
                    <tr>
                      <td class="font-mono text-xs text-muted">
                        {new Date(mut.created_at).toLocaleDateString("id-ID", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td>
                        <span
                          class="badge {mut.mutation_type === 'in'
                            ? 'badge-success'
                            : 'badge-danger'}"
                        >
                          {mut.mutation_type === "in" ? "+ Masuk" : "- Keluar"}
                        </span>
                      </td>
                      <td
                        class="text-right font-mono font-bold {mut.mutation_type ===
                        'in'
                          ? 'text-success'
                          : 'text-danger'}"
                      >
                        {mut.mutation_type === "in" ? "+" : "-"}{formatRp(
                          mut.amount,
                        )}
                      </td>
                      <td class="text-right font-mono text-muted text-xs">
                        {formatRp(mut.balance_after)}
                      </td>
                      <td
                        class="text-xs"
                        style="max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"
                      >
                        {mut.note || "-"}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>

        <div class="modal-footer">
          <button
            type="button"
            class="btn btn-outline"
            onclick={() => (showMutationsModal = false)}
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .accounts-page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding-bottom: 2.5rem;
  }

  .header-section {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .accounts-filter-card {
    padding: 1rem 1.25rem;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  @media (max-width: 640px) {
    .header-section {
      flex-direction: column;
      align-items: stretch;
    }
    .accounts-filter-card {
      flex-direction: column;
      align-items: stretch;
    }
    .accounts-filter-card > div:first-child {
      max-width: 100% !important;
    }
  }

  .page-title {
    font-size: 1.75rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .page-subtitle {
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  /* --- 3D NEUMORPHIC ACCOUNT CARD --- */
  .account-3d-card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    position: relative;
    padding: 1.4rem;
    border-radius: 22px;
    transition:
      transform 0.25s cubic-bezier(0.34, 1.25, 0.64, 1),
      box-shadow 0.25s ease;
  }

  .account-3d-card:hover {
    transform: translateY(-3px);
    box-shadow: var(--shadow-raised-hover);
    border-color: var(--palette-coral);
  }

  .account-inactive {
    opacity: 0.6;
    filter: grayscale(0.5);
  }

  .account-logo-box {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: var(--bg-surface);
    box-shadow: var(--shadow-raised);
    border: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    overflow: hidden;
    padding: 4px;
  }

  :global([data-theme="light"]) .account-logo-box {
    background: #ffffff;
    box-shadow:
      2px 3px 8px rgba(161, 70, 70, 0.12),
      -2px -2px 6px rgba(255, 255, 255, 0.95);
  }

  .logo-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: 8px;
  }

  .account-title {
    font-size: 1.15rem;
    font-weight: 800;
    color: var(--text-main);
    line-height: 1.25;
    margin-bottom: 0.2rem;
  }

  .balance-box {
    background: var(--bg-input);
    box-shadow: var(--shadow-sunken);
    border: 1px solid var(--border-subtle);
    border-radius: 14px;
    padding: 0.85rem 1rem;
    margin-bottom: 1.15rem;
  }

  .balance-num {
    font-size: 1.4rem;
    font-weight: 800;
    color: var(--palette-coral);
    margin-top: 0.2rem;
  }

  .account-actions {
    display: flex;
    gap: 0.5rem;
  }

  .action-btn {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    font-size: 0.78rem;
    padding: 0.45rem 0.6rem;
  }

  .delete-btn {
    flex: 0 0 36px;
    color: var(--danger);
  }
  .delete-btn:hover {
    border-color: var(--danger);
    background: rgba(239, 68, 68, 0.1);
  }

  .force-delete-btn {
    flex: 0 0 auto;
    color: #ef4444 !important;
    border-color: rgba(239, 68, 68, 0.4) !important;
    background: rgba(239, 68, 68, 0.08) !important;
    font-weight: 800;
    padding: 0.45rem 0.65rem;
    gap: 0.3rem;
  }
  .force-delete-btn:hover {
    background: #ef4444 !important;
    color: #ffffff !important;
    transform: translateY(-1px);
    box-shadow: 0 4px 12px rgba(239, 68, 68, 0.35);
  }

  /* --- LOGO PREVIEW & PRESET SELECTOR IN MODAL --- */
  .logo-preview-box {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 0.75rem 0.9rem;
    background: var(--bg-input);
    box-shadow: var(--shadow-sunken);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
  }

  .preview-avatar {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-raised);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    flex-shrink: 0;
  }

  :global([data-theme="light"]) .preview-avatar {
    background: #ffffff;
  }

  .preset-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.25rem 0.55rem;
    border-radius: 999px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    font-family: var(--font-sans);
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--text-main);
    cursor: pointer;
    transition: all 0.15s ease;
  }

  :global([data-theme="light"]) .preset-chip {
    background: #ffffff;
  }

  .preset-chip:hover {
    border-color: var(--palette-coral);
    transform: translateY(-1px);
  }

  .preset-chip.selected {
    border-color: var(--palette-coral);
    background: linear-gradient(
      90deg,
      rgba(218, 101, 86, 0.2),
      rgba(235, 137, 91, 0.1)
    );
    color: var(--palette-coral);
  }

  .chip-img {
    width: 14px;
    height: 14px;
    object-fit: contain;
  }

  .header-logo-box {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }

  .webp-stat-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--text-main);
    background: rgba(16, 185, 129, 0.1);
    border: 1px solid rgba(16, 185, 129, 0.25);
    padding: 0.15rem 0.5rem;
    border-radius: 999px;
  }

  .pulsing-icon {
    animation: iconPulse 1s infinite alternate ease-in-out;
  }

  @keyframes iconPulse {
    from {
      transform: scale(0.9);
      opacity: 0.7;
    }
    to {
      transform: scale(1.15);
      opacity: 1;
    }
  }
</style>
