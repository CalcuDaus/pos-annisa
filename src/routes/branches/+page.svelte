<script lang="ts">
  import { onMount } from "svelte";
  import { 
    Store, 
    Building2, 
    MapPin, 
    Phone, 
    CreditCard, 
    Landmark, 
    Edit2, 
    Save, 
    X, 
    CheckCircle2, 
    AlertTriangle,
    Layers,
    Share2,
    ShieldAlert,
    Tag,
    Globe,
    Coins,
    Wallet,
    Users,
    UserPlus,
    Trash2,
    Crown,
    ShieldCheck,
    ShoppingCart,
    Lock,
    Mail,
    User,
    Eye,
    EyeOff,
    Plus
  } from "lucide-svelte";
  import { api, API_URL } from "$lib/api";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch, type Branch } from "$lib/stores/branch.svelte";
  import { alertSuccess, alertError, alertWarning, confirmDialog } from "$lib/swal";

  let accountMappings = $state<any[]>([]);
  let usersList = $state<any[]>([]);
  let isLoading = $state(true);
  let isLoadingUsers = $state(false);

  // Filter for users list
  let userBranchFilter = $state<string>("all");

  // Edit Branch Modal State
  let isEditingBranch = $state(false);
  let editBranchForm = $state<Branch>({
    id: "",
    name: "",
    code: "",
    address: "",
    phone: "",
    is_active: true,
    created_at: ""
  });

  // User Modal State (Add / Edit)
  let showUserModal = $state(false);
  let isEditingUser = $state(false);
  let showPasswordInModal = $state(false);
  let isSubmittingUser = $state(false);
  let userForm = $state({
    id: "",
    name: "",
    email: "",
    username: "",
    password: "",
    role: "kasir",
    branch_id: "cabang-1"
  });

  // Account Modal State (Add branch financial account)
  let showAddAccountModal = $state(false);
  let isSubmittingAccount = $state(false);
  let newAccountForm = $state({
    account_name: "",
    balance: 0,
    branch_id: "cabang-1",
    image_url: "https://cdn-icons-png.flaticon.com/512/2488/2488749.png"
  });

  const PRESET_LOGOS = [
    { name: "Kas Tunai", url: "https://cdn-icons-png.flaticon.com/512/2488/2488749.png" },
    { name: "SeaBank", url: "https://upload.wikimedia.org/wikipedia/commons/e/eb/SeaBank_Logo.png" },
    { name: "BCA", url: "https://upload.wikimedia.org/wikipedia/commons/5/5c/Bank_Central_Asia.svg" },
    { name: "BRI", url: "https://upload.wikimedia.org/wikipedia/commons/6/68/BANK_BRI_logo.svg" },
    { name: "Mandiri", url: "https://upload.wikimedia.org/wikipedia/commons/a/ad/Bank_Mandiri_logo_2016.svg" },
    { name: "DANA", url: "https://upload.wikimedia.org/wikipedia/commons/7/72/Logo_dana_blue.svg" },
    { name: "GoPay", url: "https://upload.wikimedia.org/wikipedia/commons/8/86/Gopay_logo.svg" },
  ];

  // Derived filtered users
  let filteredUsers = $derived.by(() => {
    if (userBranchFilter === "all") return usersList;
    if (userBranchFilter === "owner") return usersList.filter(u => u.role === "owner" || u.branch_id === "all");
    return usersList.filter(u => u.branch_id === userBranchFilter);
  });

  // Derived user counts
  let countBranch1 = $derived(usersList.filter(u => u.branch_id === "cabang-1").length);
  let countBranch2 = $derived(usersList.filter(u => u.branch_id === "cabang-2").length);
  let countOwner = $derived(usersList.filter(u => u.role === "owner" || u.branch_id === "all").length);

  async function loadData() {
    isLoading = true;
    try {
      await branch.loadBranches();
      await loadAccountMappings();
      await loadUsers();
    } catch (e: any) {
      console.error("Gagal memuat data cabang:", e);
    } finally {
      isLoading = false;
    }
  }

  async function loadAccountMappings() {
    try {
      const resMappings = await (api.api.v1.branches as any)["account-mappings"].get();
      if (resMappings.data?.success && Array.isArray(resMappings.data.data)) {
        accountMappings = resMappings.data.data;
      }
    } catch (e) {
      console.error("Gagal memuat pemetaan rekening:", e);
    }
  }

  async function loadUsers() {
    isLoadingUsers = true;
    try {
      const res = await (api.api.v1.auth.users as any).get();
      if (res.data?.success && Array.isArray(res.data.data)) {
        usersList = res.data.data;
      }
    } catch (e) {
      console.error("Gagal memuat pengguna:", e);
    } finally {
      isLoadingUsers = false;
    }
  }

  // Branch Edit Modal
  function openEditBranchModal(b: Branch) {
    editBranchForm = { ...b };
    isEditingBranch = true;
  }

  function closeEditBranchModal() {
    isEditingBranch = false;
  }

  async function saveBranch() {
    if (!editBranchForm.name.trim()) {
      alertError("Validasi", "Nama cabang tidak boleh kosong");
      return;
    }

    const success = await branch.updateBranch(editBranchForm.id, {
      name: editBranchForm.name,
      code: editBranchForm.code,
      address: editBranchForm.address,
      phone: editBranchForm.phone
    });

    if (success) {
      closeEditBranchModal();
      await loadData();
    }
  }

  // User Management
  function openAddUserModal(defaultBranchId?: string) {
    isEditingUser = false;
    showPasswordInModal = false;
    const targetBranch = defaultBranchId || (branch.branches[0]?.id || "cabang-1");
    userForm = {
      id: "",
      name: "",
      email: "",
      username: "",
      password: "password123",
      role: "kasir",
      branch_id: targetBranch
    };
    showUserModal = true;
  }

  function openEditUserModal(u: any) {
    isEditingUser = true;
    showPasswordInModal = false;
    userForm = {
      id: u.id,
      name: u.name,
      email: u.email,
      username: u.username || "",
      password: "",
      role: u.role || "kasir",
      branch_id: u.branch_id || "cabang-1"
    };
    showUserModal = true;
  }

  function closeUserModal() {
    showUserModal = false;
  }

  async function handleSaveUser(e: Event) {
    e.preventDefault();
    if (!userForm.name.trim()) {
      alertWarning("Validasi", "Nama pengguna wajib diisi");
      return;
    }
    if (!userForm.email.trim()) {
      alertWarning("Validasi", "Email wajib diisi");
      return;
    }
    if (!isEditingUser && !userForm.password.trim()) {
      alertWarning("Validasi", "Password wajib diisi untuk akun baru");
      return;
    }

    isSubmittingUser = true;
    try {
      if (isEditingUser) {
        const payload: any = {
          name: userForm.name.trim(),
          email: userForm.email.trim(),
          username: userForm.username.trim() || userForm.email.split("@")[0],
          role: userForm.role,
          branch_id: userForm.role === "owner" ? "all" : userForm.branch_id
        };
        if (userForm.password.trim()) {
          payload.password = userForm.password.trim();
        }

        const res = await (api.api.v1.auth.users as any)({ id: userForm.id }).put(payload);
        if (res.data?.success) {
          alertSuccess("Berhasil", "Data akun pengguna berhasil diperbarui!");
          closeUserModal();
          await loadUsers();
        } else {
          alertError("Gagal", res.data?.error?.message || "Gagal memperbarui akun");
        }
      } else {
        const payload = {
          name: userForm.name.trim(),
          email: userForm.email.trim(),
          username: userForm.username.trim() || userForm.email.split("@")[0],
          password: userForm.password.trim() || "password123",
          role: userForm.role,
          branch_id: userForm.role === "owner" ? "all" : userForm.branch_id
        };

        const res = await (api.api.v1.auth.users as any).post(payload);
        if (res.data?.success) {
          alertSuccess("Berhasil Ditambahkan!", `Akun ${payload.name} (${payload.role.toUpperCase()}) siap digunakan login.`);
          closeUserModal();
          await loadUsers();
        } else {
          alertError("Gagal Menambahkan Akun", res.data?.error?.message || "Terjadi kesalahan server");
        }
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    } finally {
      isSubmittingUser = false;
    }
  }

  async function handleDeleteUser(u: any) {
    if (u.role === "owner") {
      alertWarning("Akses Ditolak", "Akun Owner utama tidak dapat dihapus!");
      return;
    }

    const confirmed = await confirmDialog({
      title: "Hapus Akun Pengguna?",
      text: `Yakin ingin menghapus akun ${u.name} (${u.role.toUpperCase()} - ${u.branch_name})? Pengguna ini tidak akan bisa login lagi.`,
      confirmText: "Hapus Akun",
      cancelText: "Batal",
      isDanger: true
    });

    if (!confirmed) return;

    try {
      const res = await (api.api.v1.auth.users as any)({ id: u.id }).delete();
      if (res.data?.success) {
        alertSuccess("Akun Terhapus", `Akun ${u.name} berhasil dihapus dari sistem.`);
        await loadUsers();
      } else {
        alertError("Gagal Menghapus", res.data?.error?.message || "Gagal menghapus pengguna");
      }
    } catch (err: any) {
      alertError("Error", err.message);
    }
  }

  // Account Branch Mapping & Creation
  async function updateAccountBranch(accountId: string, newBranchId: string) {
    try {
      const res = await (api.api.v1.branches as any)["account-mappings"]({ id: accountId }).put({
        branch_id: newBranchId
      });
      if (res.data?.success) {
        alertSuccess("Rekening Diperbarui", "Pemetaan cabang rekening berhasil diubah.");
        await loadAccountMappings();
      } else {
        alertError("Gagal", res.data?.error?.message || "Gagal memperbarui pemetaan.");
      }
    } catch (e: any) {
      alertError("Error", e.message);
    }
  }

  async function handleForceDeleteBranchAccount(acc: any) {
    if (!auth.isOwner) {
      alertError("Akses Ditolak", "Fitur Hapus Paksa ini khusus untuk akun dengan peran Owner.");
      return;
    }

    const confirmed = await confirmDialog({
      title: "⚠️ HAPUS PAKSA REKENING?",
      text: `PERINGATAN KHUSUS OWNER: Rekening "${acc.account_name || acc.name}" beserta SELURUH riwayat mutasinya akan DIHAPUS PERMANEN dari database. Semua jejak mutasi akun ini akan hilang dan tidak dapat dipulihkan! Lanjutkan?`,
      isDanger: true,
      confirmText: "Ya, Hapus Paksa & Semua Mutasi"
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
        alertSuccess("Berhasil Dihapus Paksa!", data.message || "Rekening dan seluruh mutasinya telah terhapus.");
        await loadAccountMappings();
      } else {
        alertError("Gagal Hapus Paksa", data?.error?.message || "Terjadi kesalahan server");
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message);
    }
  }

  function openAddAccountModal(defaultBranchId?: string) {
    newAccountForm = {
      account_name: "",
      balance: 0,
      branch_id: defaultBranchId || "cabang-1",
      image_url: "https://cdn-icons-png.flaticon.com/512/2488/2488749.png"
    };
    showAddAccountModal = true;
  }

  async function handleCreateBranchAccount(e: Event) {
    e.preventDefault();
    if (!newAccountForm.account_name.trim()) {
      alertWarning("Validasi", "Nama rekening wajib diisi");
      return;
    }

    isSubmittingAccount = true;
    try {
      const res = await api.api.v1.accounts.post({
        account_name: newAccountForm.account_name.trim(),
        balance: Number(newAccountForm.balance) || 0,
        image_url: newAccountForm.image_url,
        is_active: true,
        branch_id: newAccountForm.branch_id
      });

      if (res.data?.success) {
        alertSuccess("Berhasil Didaftarkan!", `Rekening ${newAccountForm.account_name} berhasil dibuat untuk cabang terpilih.`);
        showAddAccountModal = false;
        await loadAccountMappings();
      } else {
        alertError("Gagal", res.data?.error?.message || "Gagal menambahkan rekening");
      }
    } catch (err: any) {
      alertError("Error", err.message);
    } finally {
      isSubmittingAccount = false;
    }
  }

  onMount(() => {
    loadData();
  });
</script>

<svelte:head>
  <title>Kelola Cabang & Akun | POS-Annisa</title>
</svelte:head>

<div class="page-container">
  {#if !auth.isOwner}
    <!-- Access Denied Card -->
    <div class="card access-denied">
      <div class="access-icon-box">
        <ShieldAlert size={48} style="color: var(--palette-coral);" />
      </div>
      <h2>Akses Terbatas</h2>
      <p style="color: var(--text-muted); max-width: 480px; margin: 0.5rem auto 1.5rem auto;">
        Halaman Pengelolaan Cabang ini hanya dapat diakses oleh akun dengan peran <strong>Owner</strong>.
        Anda saat ini masuk sebagai <strong>{auth.user?.role?.toUpperCase()}</strong>.
      </p>
      <a href="/" class="btn btn-primary" style="padding: 0.65rem 1.5rem; border-radius: var(--radius-md);">
        Kembali ke Dashboard
      </a>
    </div>
  {:else}
    <!-- Header -->
    <div class="header-section">
      <div>
        <h1 class="page-title">
          <Store size={26} style="color: var(--palette-coral); display: inline-block; vertical-align: middle; margin-right: 0.5rem;" />
          Kelola Cabang & Akun Toko
        </h1>
        <p class="page-subtitle">
          Atur informasi cabang, tambahkan akun kasir/admin di tiap toko, serta kelola rekening kas operasional.
        </p>
      </div>

      <div class="badge-consolidated">
        <Layers size={16} />
        <span>Sistem Multi-Cabang Aktif ({branch.branches.length} Toko Terhubung)</span>
      </div>
    </div>

    <!-- 1. SEKSI IDENTITAS CABANG -->
    <div class="branches-grid">
      {#each branch.branches as b, idx}
        <div class="branch-card">
          <div class="branch-card-header">
            <div class="branch-avatar">
              {#if idx === 0}
                <Building2 size={24} style="color: var(--palette-coral);" />
              {:else}
                <Store size={24} style="color: var(--palette-peach);" />
              {/if}
            </div>
            <div style="flex: 1; min-width: 0;">
              <div style="display: flex; align-items: center; justify-content: space-between;">
                <span class="branch-badge-pill">{b.code || `CABANG-${idx+1}`}</span>
                <span class="badge badge-success" style="font-size: 0.65rem;">AKTIF OPERASIONAL</span>
              </div>
              <h2 class="branch-title">{b.name}</h2>
            </div>
          </div>

          <div class="branch-meta-list">
            <div class="meta-row">
              <MapPin size={16} class="meta-icon" />
              <div>
                <span class="meta-label">Alamat Toko:</span>
                <p class="meta-value">{b.address || "Belum diatur"}</p>
              </div>
            </div>

            <div class="meta-row">
              <Phone size={16} class="meta-icon" />
              <div>
                <span class="meta-label">Kontak / WhatsApp:</span>
                <p class="meta-value">{b.phone || "Belum diatur"}</p>
              </div>
            </div>
          </div>

          <div class="branch-card-footer">
            <button 
              type="button"
              class="btn btn-outline" 
              style="flex: 1; justify-content: center; font-size: 0.82rem;"
              onclick={() => openEditBranchModal(b)}
            >
              <Edit2 size={14} style="margin-right: 0.35rem;" />
              Ubah Info Toko
            </button>
            <button 
              type="button"
              class="btn btn-primary" 
              style="font-size: 0.82rem;"
              onclick={() => openAddUserModal(b.id)}
              title="Tambah akun kasir/admin untuk {b.name}"
            >
              <UserPlus size={14} style="margin-right: 0.35rem;" />
              + Akun Cabang
            </button>
          </div>
        </div>
      {/each}
    </div>

    <!-- 2. SEKSI KELOLA AKUN PENGGUNA / KASIR PER CABANG -->
    <div class="card" style="margin-top: 2rem;">
      <div class="section-header-row">
        <div>
          <h3 class="section-title">
            <Users size={20} style="color: var(--palette-coral);" />
            Akun Pengguna & Kasir Tiap Cabang
          </h3>
          <p class="section-subtitle">
            Daftar akun login kasir, admin, dan owner. Setiap kasir login sesuai cabang penugasannya.
          </p>
        </div>

        <button 
          type="button" 
          class="btn btn-primary" 
          onclick={() => openAddUserModal()}
        >
          <UserPlus size={16} />
          <span>Tambah Akun Baru</span>
        </button>
      </div>

      <!-- Filter Tabs -->
      <div class="user-filter-bar">
        <button 
          type="button" 
          class="filter-tab-btn" 
          class:active={userBranchFilter === 'all'}
          onclick={() => userBranchFilter = 'all'}
        >
          Semua Akun ({usersList.length})
        </button>
        {#each branch.branches as b}
          <button 
            type="button" 
            class="filter-tab-btn" 
            class:active={userBranchFilter === b.id}
            onclick={() => userBranchFilter = b.id}
          >
            {b.name} ({usersList.filter(u => u.branch_id === b.id).length})
          </button>
        {/each}
        <button 
          type="button" 
          class="filter-tab-btn" 
          class:active={userBranchFilter === 'owner'}
          onclick={() => userBranchFilter = 'owner'}
        >
          Owner / Terkonsolidasi ({countOwner})
        </button>
      </div>

      {#if isLoadingUsers}
        <div class="empty-loading-box">
          <div class="spinner-mini" style="border-top-color: var(--palette-coral); margin-bottom: 0.5rem;"></div>
          <span>Memuat data akun pengguna...</span>
        </div>
      {:else if filteredUsers.length === 0}
        <div class="empty-loading-box">
          <Users size={36} style="color: var(--text-muted); opacity: 0.5; margin-bottom: 0.5rem;" />
          <p style="font-weight: 700; color: var(--text-main);">Belum ada akun di cabang ini</p>
          <p class="text-xs text-muted" style="margin-top: 0.25rem;">Klik "Tambah Akun Baru" di atas untuk mendaftarkan kasir atau admin.</p>
        </div>
      {:else}
        <div class="users-grid">
          {#each filteredUsers as u}
            <div class="user-item-card">
              <div class="user-avatar-frame" class:owner={u.role === 'owner'} class:admin={u.role === 'admin'} class:kasir={u.role === 'kasir'}>
                {#if u.role === 'owner'}
                  <Crown size={20} />
                {:else if u.role === 'admin'}
                  <ShieldCheck size={20} />
                {:else}
                  <ShoppingCart size={20} />
                {/if}
              </div>

              <div class="user-info-frame">
                <div class="user-title-row">
                  <strong class="user-name-text">{u.name}</strong>
                  <span class="role-badge-tag role-{u.role}">
                    {u.role.toUpperCase()}
                  </span>
                </div>

                <div class="user-subtext-row">
                  <span class="username-tag">@{u.username || u.email.split('@')[0]}</span>
                  <span class="user-email-text">{u.email}</span>
                </div>

                <div class="user-branch-pill">
                  {#if u.branch_id === 'all' || u.role === 'owner'}
                    <Globe size={12} style="color: var(--palette-coral);" />
                    <span>Semua Cabang (Terkonsolidasi)</span>
                  {:else}
                    <Building2 size={12} style="color: #059669;" />
                    <span>{u.branch_name || u.branch_id}</span>
                  {/if}
                </div>
              </div>

              <div class="user-actions-frame">
                <button 
                  type="button" 
                  class="action-icon-btn edit" 
                  title="Ubah data akun {u.name}"
                  onclick={() => openEditUserModal(u)}
                >
                  <Edit2 size={15} />
                </button>
                {#if u.role !== 'owner'}
                  <button 
                    type="button" 
                    class="action-icon-btn delete" 
                    title="Hapus akun {u.name}"
                    onclick={() => handleDeleteUser(u)}
                  >
                    <Trash2 size={15} />
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>

    <!-- 3. SEKSI DISTRIBUSI REKENING KAS & BANK CABANG -->
    <div class="card" style="margin-top: 2rem;">
      <div class="section-header-row">
        <div>
          <h3 class="section-title">
            <Landmark size={20} style="color: var(--palette-coral);" />
            Distribusi Rekening Kas & Bank per Cabang
          </h3>
          <p class="section-subtitle">
            Atur rekening mana yang khusus untuk <strong>Kas Laci Toko</strong> tertentu, dan mana yang digunakan <strong>Terkonsolidasi (Semua Cabang)</strong>.
          </p>
        </div>

        <button 
          type="button" 
          class="btn btn-outline" 
          onclick={() => openAddAccountModal()}
        >
          <Plus size={16} />
          <span>Tambah Rekening Cabang</span>
        </button>
      </div>

      {#if isLoading}
        <div class="empty-loading-box">
          Memuat pemetaan rekening cabang...
        </div>
      {:else}
        <div class="table-container">
          <table class="table">
            <thead>
              <tr>
                <th>Nama Rekening</th>
                <th>Saldo Terkini</th>
                <th>Cabang Penugasan</th>
                <th>Ubah Penugasan Cabang</th>
                <th style="text-align: center;">Hapus Paksa</th>
              </tr>
            </thead>
            <tbody>
              {#each accountMappings as acc}
                <tr>
                  <td>
                    <div style="display: flex; align-items: center; gap: 0.75rem;">
                      <div class="acc-icon-mini">
                        {#if acc.image_url}
                          <img src={acc.image_url} alt="" style="width: 22px; height: 22px; object-fit: contain;" />
                        {:else if (acc.account_name || '').toLowerCase().includes('kas')}
                          <Coins size={16} style="color: var(--palette-coral);" />
                        {:else}
                          <Landmark size={16} style="color: #3b82f6;" />
                        {/if}
                      </div>
                      <div>
                        <strong style="color: var(--text-main); font-size: 0.9rem;">{acc.account_name || acc.name}</strong>
                        <span style="display: block; font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase;">
                          ID: #{acc.id}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span style="font-family: var(--font-mono); font-size: 0.92rem; font-weight: 700; color: var(--text-main);">
                      {new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(acc.balance || 0)}
                    </span>
                  </td>
                  <td>
                    {#if acc.branch_id === 'all'}
                      <span class="badge" style="background: rgba(235, 137, 91, 0.2); color: #d97706; font-weight: 800; border: 1px solid rgba(235, 137, 91, 0.4); padding: 0.25rem 0.6rem; display: inline-flex; align-items: center; gap: 0.35rem;">
                        <Globe size={13} /> Terkonsolidasi (Semua Cabang)
                      </span>
                    {:else if acc.branch_id === 'cabang-1'}
                      <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #059669; font-weight: 800; border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.25rem 0.6rem; display: inline-flex; align-items: center; gap: 0.35rem;">
                        <Building2 size={13} /> Toko 1 (Pusat)
                      </span>
                    {:else if acc.branch_id === 'cabang-2'}
                      <span class="badge" style="background: rgba(59, 130, 246, 0.15); color: #2563eb; font-weight: 800; border: 1px solid rgba(59, 130, 246, 0.3); padding: 0.25rem 0.6rem; display: inline-flex; align-items: center; gap: 0.35rem;">
                        <Store size={13} /> Toko 2 (Cabang)
                      </span>
                    {:else}
                      <span class="badge badge-subtle">{acc.branch_id}</span>
                    {/if}
                  </td>
                  <td>
                    <select 
                      class="assign-dropdown"
                      value={acc.branch_id}
                      onchange={(e) => updateAccountBranch(String(acc.id), (e.target as HTMLSelectElement).value)}
                    >
                      <option value="all">Terkonsolidasi (Semua Cabang)</option>
                      {#each branch.branches as b}
                        <option value={b.id}>Khusus {b.name}</option>
                      {/each}
                    </select>
                  </td>
                  <td style="text-align: center;">
                    <button 
                      type="button" 
                      class="action-icon-btn delete" 
                      style="margin: 0 auto; color: #ef4444;"
                      title="HAPUS PAKSA (Khusus Owner): Hapus rekening & seluruh mutasinya"
                      onclick={() => handleForceDeleteBranchAccount(acc)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>
  {/if}
</div>

<!-- ============================================== -->
<!-- MODAL 1: UBAH DATA CABANG (IDENTITAS)          -->
<!-- ============================================== -->
{#if isEditingBranch}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="modal-backdrop" onclick={closeEditBranchModal} role="presentation">
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="modal-card" onclick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" tabindex="-1">
      <div class="modal-header">
        <div style="display: flex; align-items: center; gap: 0.85rem;">
          <div class="modal-icon-badge">
            <Store size={22} />
          </div>
          <div>
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <h3 class="modal-title">Ubah Data Cabang</h3>
              <span class="modal-code-badge">{editBranchForm.code || editBranchForm.id}</span>
            </div>
            <p class="modal-subtitle">Perbarui identitas, kontak, dan alamat toko operasional.</p>
          </div>
        </div>
        <button type="button" class="close-btn" onclick={closeEditBranchModal} aria-label="Tutup modal">
          <X size={18} />
        </button>
      </div>

      <div class="modal-body">
        <div class="modal-field-group">
          <label for="branch-name" class="modal-field-label">
            <Store size={15} style="color: var(--palette-coral);" />
            <span>Nama Cabang Toko</span>
            <span class="required-star">*</span>
          </label>
          <div class="modal-input-wrap">
            <input 
              id="branch-name" 
              type="text" 
              class="modal-input" 
              bind:value={editBranchForm.name} 
              placeholder="Contoh: Toko 1 (Pusat)" 
              required
            />
          </div>
        </div>

        <div class="modal-grid-2">
          <div class="modal-field-group">
            <label for="branch-code" class="modal-field-label">
              <Tag size={15} style="color: var(--palette-peach);" />
              <span>Kode Cabang</span>
            </label>
            <div class="modal-input-wrap">
              <input 
                id="branch-code" 
                type="text" 
                class="modal-input font-mono" 
                bind:value={editBranchForm.code} 
                placeholder="Contoh: TKO-01" 
              />
            </div>
          </div>

          <div class="modal-field-group">
            <label for="branch-phone" class="modal-field-label">
              <Phone size={15} style="color: #10b981;" />
              <span>No. Telepon / WA</span>
            </label>
            <div class="modal-input-wrap">
              <input 
                id="branch-phone" 
                type="text" 
                class="modal-input font-mono" 
                bind:value={editBranchForm.phone} 
                placeholder="0812-3456-7890" 
              />
            </div>
          </div>
        </div>

        <div class="modal-field-group">
          <label for="branch-address" class="modal-field-label">
            <MapPin size={15} style="color: var(--palette-coral);" />
            <span>Alamat Lengkap Toko</span>
          </label>
          <div class="modal-textarea-wrap">
            <textarea 
              id="branch-address" 
              class="modal-textarea" 
              rows="3" 
              bind:value={editBranchForm.address} 
              placeholder="Contoh: Jl. Ahmad Yani No. 12"
            ></textarea>
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-outline" onclick={closeEditBranchModal}>
          Batal
        </button>
        <button type="button" class="btn btn-primary" onclick={saveBranch}>
          <Save size={16} />
          <span>Simpan Perubahan</span>
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ============================================== -->
<!-- MODAL 2: TAMBAH / UBAH AKUN PENGGUNA CABANG    -->
<!-- ============================================== -->
{#if showUserModal}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="modal-backdrop" onclick={closeUserModal} role="presentation">
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="modal-card" onclick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" tabindex="-1">
      <div class="modal-header">
        <div style="display: flex; align-items: center; gap: 0.85rem;">
          <div class="modal-icon-badge" style="color: var(--palette-coral);">
            {#if isEditingUser}
              <Edit2 size={22} />
            {:else}
              <UserPlus size={22} />
            {/if}
          </div>
          <div>
            <h3 class="modal-title">
              {isEditingUser ? 'Ubah Akun Pengguna' : 'Tambah Akun Cabang'}
            </h3>
            <p class="modal-subtitle">
              {isEditingUser ? 'Perbarui informasi peran, kredensial, atau cabang akun' : 'Buat akun login baru untuk kasir atau admin cabang'}
            </p>
          </div>
        </div>
        <button type="button" class="close-btn" onclick={closeUserModal} aria-label="Tutup modal">
          <X size={18} />
        </button>
      </div>

      <form onsubmit={handleSaveUser}>
        <div class="modal-body">
          <!-- Nama Lengkap -->
          <div class="modal-field-group">
            <label for="user-name" class="modal-field-label">
              <User size={15} style="color: var(--palette-coral);" />
              <span>Nama Lengkap</span>
              <span class="required-star">*</span>
            </label>
            <div class="modal-input-wrap">
              <input 
                id="user-name" 
                type="text" 
                class="modal-input" 
                bind:value={userForm.name} 
                placeholder="Contoh: Siti Rahma / Budi Santoso" 
                required
              />
            </div>
          </div>

          <!-- Peran & Cabang Grid -->
          <div class="modal-grid-2">
            <!-- Peran / Role -->
            <div class="modal-field-group">
              <label for="user-role" class="modal-field-label">
                <Crown size={15} style="color: var(--palette-peach);" />
                <span>Peran / Role</span>
                <span class="required-star">*</span>
              </label>
              <div class="modal-input-wrap">
                <select id="user-role" class="modal-input select" bind:value={userForm.role}>
                  <option value="kasir">Kasir (Transaksi & POS)</option>
                  <option value="admin">Admin Cabang (Kelola Stok & Data)</option>
                  <option value="owner">Owner (Akses Penuh Semua Cabang)</option>
                </select>
              </div>
            </div>

            <!-- Cabang Penugasan -->
            <div class="modal-field-group">
              <label for="user-branch" class="modal-field-label">
                <Store size={15} style="color: #10b981;" />
                <span>Cabang Penugasan</span>
                <span class="required-star">*</span>
              </label>
              <div class="modal-input-wrap">
                <select 
                  id="user-branch" 
                  class="modal-input select" 
                  bind:value={userForm.branch_id}
                  disabled={userForm.role === 'owner'}
                >
                  {#if userForm.role === 'owner'}
                    <option value="all">Semua Cabang (Terkonsolidasi)</option>
                  {:else}
                    {#each branch.branches as b}
                      <option value={b.id}>{b.name}</option>
                    {/each}
                  {/if}
                </select>
              </div>
            </div>
          </div>

          <!-- Email & Username Grid -->
          <div class="modal-grid-2">
            <div class="modal-field-group">
              <label for="user-email" class="modal-field-label">
                <Mail size={15} style="color: var(--palette-coral);" />
                <span>Email Login</span>
                <span class="required-star">*</span>
              </label>
              <div class="modal-input-wrap">
                <input 
                  id="user-email" 
                  type="email" 
                  class="modal-input" 
                  bind:value={userForm.email} 
                  placeholder="kasir@annisa.com" 
                  required
                />
              </div>
            </div>

            <div class="modal-field-group">
              <label for="user-username" class="modal-field-label">
                <Tag size={15} style="color: var(--palette-peach);" />
                <span>Username</span>
              </label>
              <div class="modal-input-wrap">
                <input 
                  id="user-username" 
                  type="text" 
                  class="modal-input font-mono" 
                  bind:value={userForm.username} 
                  placeholder="kasir1" 
                />
              </div>
            </div>
          </div>

          <!-- Password -->
          <div class="modal-field-group">
            <label for="user-password" class="modal-field-label">
              <Lock size={15} style="color: var(--palette-coral);" />
              <span>{isEditingUser ? 'Password Baru (Kosongkan jika tidak diubah)' : 'Password Login'}</span>
              {#if !isEditingUser}<span class="required-star">*</span>{/if}
            </label>
            <div class="modal-input-wrap" style="position: relative;">
              <input 
                id="user-password" 
                type={showPasswordInModal ? "text" : "password"} 
                class="modal-input font-mono" 
                bind:value={userForm.password} 
                placeholder={isEditingUser ? "•••••••• (Biarkan kosong jika tetap)" : "Minimal 6 karakter"}
                required={!isEditingUser}
              />
              <button 
                type="button" 
                class="field-toggle-btn"
                onclick={() => showPasswordInModal = !showPasswordInModal}
                aria-label="Tampilkan sandi"
              >
                {#if showPasswordInModal}<EyeOff size={16} />{:else}<Eye size={16} />{/if}
              </button>
            </div>
            <span class="modal-field-hint">
              Kredensial ini digunakan pengguna untuk login ke sistem POS di cabang bersangkutan.
            </span>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick={closeUserModal}>
            Batal
          </button>
          <button type="submit" class="btn btn-primary" disabled={isSubmittingUser}>
            {#if isSubmittingUser}
              <span>Menyimpan...</span>
            {:else}
              <Save size={16} />
              <span>{isEditingUser ? 'Perbarui Akun' : 'Simpan Akun Baru'}</span>
            {/if}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- ============================================== -->
<!-- MODAL 3: TAMBAH REKENING CABANG                -->
<!-- ============================================== -->
{#if showAddAccountModal}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="modal-backdrop" onclick={() => showAddAccountModal = false} role="presentation">
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="modal-card" onclick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" tabindex="-1">
      <div class="modal-header">
        <div style="display: flex; align-items: center; gap: 0.85rem;">
          <div class="modal-icon-badge" style="color: #3b82f6;">
            <Landmark size={22} />
          </div>
          <div>
            <h3 class="modal-title">Tambah Rekening Cabang</h3>
            <p class="modal-subtitle">Daftarkan akun kas laci atau rekening bank baru untuk cabang tertentu</p>
          </div>
        </div>
        <button type="button" class="close-btn" onclick={() => showAddAccountModal = false} aria-label="Tutup modal">
          <X size={18} />
        </button>
      </div>

      <form onsubmit={handleCreateBranchAccount}>
        <div class="modal-body">
          <div class="modal-field-group">
            <label for="acc-name" class="modal-field-label">
              <Landmark size={15} style="color: var(--palette-coral);" />
              <span>Nama Rekening / Kas Laci</span>
              <span class="required-star">*</span>
            </label>
            <div class="modal-input-wrap">
              <input 
                id="acc-name" 
                type="text" 
                class="modal-input" 
                bind:value={newAccountForm.account_name} 
                placeholder="Contoh: Kas Laci Toko 2 / BCA Toko 1" 
                required
              />
            </div>
          </div>

          <div class="modal-grid-2">
            <div class="modal-field-group">
              <label for="acc-balance" class="modal-field-label">
                <Coins size={15} style="color: #10b981;" />
                <span>Saldo Awal (Rp)</span>
              </label>
              <div class="modal-input-wrap">
                <input 
                  id="acc-balance" 
                  type="number" 
                  class="modal-input font-mono" 
                  bind:value={newAccountForm.balance} 
                  min="0"
                />
              </div>
            </div>

            <div class="modal-field-group">
              <label for="acc-branch" class="modal-field-label">
                <Store size={15} style="color: var(--palette-peach);" />
                <span>Cabang Penugasan</span>
                <span class="required-star">*</span>
              </label>
              <div class="modal-input-wrap">
                <select id="acc-branch" class="modal-input select" bind:value={newAccountForm.branch_id}>
                  <option value="all">Semua Cabang (Terkonsolidasi)</option>
                  {#each branch.branches as b}
                    <option value={b.id}>Khusus {b.name}</option>
                  {/each}
                </select>
              </div>
            </div>
          </div>

          <!-- Preset Icon Selection -->
          <div class="modal-field-group">
            <label class="modal-field-label">
              <span>Pilih Logo / Ikon Rekening</span>
            </label>
            <div class="preset-logo-grid">
              {#each PRESET_LOGOS as p}
                <button 
                  type="button" 
                  class="preset-logo-btn" 
                  class:selected={newAccountForm.image_url === p.url}
                  onclick={() => newAccountForm.image_url = p.url}
                >
                  <img src={p.url} alt={p.name} style="width: 24px; height: 24px; object-fit: contain;" />
                  <span>{p.name}</span>
                </button>
              {/each}
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick={() => showAddAccountModal = false}>
            Batal
          </button>
          <button type="submit" class="btn btn-primary" disabled={isSubmittingAccount}>
            {#if isSubmittingAccount}
              <span>Menyimpan...</span>
            {:else}
              <Save size={16} />
              <span>Simpan Rekening</span>
            {/if}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<style>
  .page-container {
    max-width: 1200px;
    margin: 0 auto;
    padding-bottom: 3rem;
  }

  .header-section {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 2rem;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .page-title {
    font-size: 1.65rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-main);
  }

  .page-subtitle {
    font-size: 0.88rem;
    color: var(--text-muted);
    margin-top: 0.35rem;
  }

  .badge-consolidated {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.15), rgba(235, 137, 91, 0.1));
    border: 1px solid rgba(218, 101, 86, 0.3);
    padding: 0.5rem 1rem;
    border-radius: var(--radius-md);
    color: var(--palette-coral);
    font-size: 0.8rem;
    font-weight: 700;
  }

  .branches-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
    gap: 1.5rem;
  }

  .branch-card {
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-raised);
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    transition: transform 0.2s ease, border-color 0.2s ease;
  }

  .branch-card:hover {
    border-color: rgba(218, 101, 86, 0.4);
    transform: translateY(-2px);
  }

  .branch-card-header {
    display: flex;
    gap: 1rem;
    align-items: center;
  }

  .branch-avatar {
    width: 48px;
    height: 48px;
    border-radius: var(--radius-md);
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.15), rgba(235, 137, 91, 0.1));
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1.5rem;
    border: 1px solid rgba(218, 101, 86, 0.25);
  }

  .branch-badge-pill {
    font-size: 0.65rem;
    font-family: var(--font-mono);
    font-weight: 800;
    color: var(--text-muted);
    letter-spacing: 0.05em;
  }

  .branch-title {
    font-size: 1.25rem;
    font-weight: 800;
    color: var(--text-main);
    margin-top: 0.15rem;
  }

  .branch-meta-list {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    background: var(--bg-card);
    padding: 1rem;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
  }

  .meta-row {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
  }

  :global(.meta-icon) {
    color: var(--palette-coral);
    flex-shrink: 0;
    margin-top: 0.2rem;
  }

  .meta-label {
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--text-muted);
    display: block;
  }

  .meta-value {
    font-size: 0.85rem;
    color: var(--text-main);
    font-weight: 600;
    margin-top: 0.1rem;
  }

  .branch-card-footer {
    display: flex;
    gap: 0.5rem;
    margin-top: auto;
  }

  /* Section Header inside cards */
  .section-header-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 1rem;
    margin-bottom: 1.25rem;
  }

  .section-title {
    font-size: 1.18rem;
    font-weight: 800;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--text-main);
  }

  .section-subtitle {
    font-size: 0.82rem;
    color: var(--text-muted);
    margin-top: 0.2rem;
  }

  /* Users Filter Bar */
  .user-filter-bar {
    display: flex;
    gap: 0.5rem;
    margin-bottom: 1.25rem;
    flex-wrap: wrap;
    border-bottom: 1px solid var(--border-subtle);
    padding-bottom: 0.75rem;
  }

  .filter-tab-btn {
    padding: 0.45rem 0.85rem;
    border-radius: var(--radius-sm);
    font-size: 0.8rem;
    font-weight: 700;
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .filter-tab-btn:hover {
    color: var(--text-main);
    background: var(--bg-hover);
  }

  .filter-tab-btn.active {
    background: var(--palette-coral);
    color: #ffffff;
    border-color: var(--palette-coral);
    box-shadow: 0 2px 8px var(--primary-glow);
  }

  /* Users Grid */
  .users-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
    gap: 1rem;
  }

  .user-item-card {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 1rem;
    border-radius: var(--radius-md);
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    transition: all 0.2s ease;
  }

  .user-item-card:hover {
    border-color: var(--palette-coral);
    transform: translateY(-1px);
    box-shadow: var(--shadow-sm);
  }

  .user-avatar-frame {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .user-avatar-frame.owner {
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.2), rgba(235, 137, 91, 0.15));
    color: var(--palette-coral);
    border: 1px solid rgba(218, 101, 86, 0.3);
  }

  .user-avatar-frame.admin {
    background: linear-gradient(135deg, rgba(235, 137, 91, 0.2), rgba(253, 183, 115, 0.15));
    color: var(--palette-peach);
    border: 1px solid rgba(235, 137, 91, 0.3);
  }

  .user-avatar-frame.kasir {
    background: linear-gradient(135deg, rgba(16, 185, 129, 0.2), rgba(5, 150, 105, 0.15));
    color: #10b981;
    border: 1px solid rgba(16, 185, 129, 0.3);
  }

  .user-info-frame {
    flex: 1;
    min-width: 0;
  }

  .user-title-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .user-name-text {
    font-size: 0.95rem;
    font-weight: 800;
    color: var(--text-main);
  }

  .role-badge-tag {
    font-size: 0.62rem;
    font-weight: 800;
    padding: 0.1rem 0.45rem;
    border-radius: 6px;
    letter-spacing: 0.04em;
  }

  .role-badge-tag.role-owner {
    background: rgba(218, 101, 86, 0.15);
    color: var(--palette-coral);
  }

  .role-badge-tag.role-admin {
    background: rgba(235, 137, 91, 0.15);
    color: #d97706;
  }

  .role-badge-tag.role-kasir {
    background: rgba(16, 185, 129, 0.15);
    color: #059669;
  }

  .user-subtext-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    margin: 0.15rem 0;
  }

  .username-tag {
    font-family: var(--font-mono);
    color: var(--palette-coral);
    font-weight: 700;
  }

  .user-email-text {
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .user-branch-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.72rem;
    color: var(--text-muted);
    background: var(--bg-input);
    padding: 0.15rem 0.5rem;
    border-radius: 4px;
    margin-top: 0.25rem;
    border: 1px solid var(--border-subtle);
  }

  .user-actions-frame {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .action-icon-btn {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-surface);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.2s ease;
    color: var(--text-muted);
  }

  .action-icon-btn.edit:hover {
    color: var(--palette-coral);
    border-color: var(--palette-coral);
    background: rgba(218, 101, 86, 0.08);
  }

  .action-icon-btn.delete:hover {
    color: var(--danger);
    border-color: var(--danger);
    background: rgba(239, 68, 68, 0.08);
  }

  .field-toggle-btn {
    position: absolute;
    right: 0.75rem;
    top: 50%;
    transform: translateY(-50%);
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    display: flex;
    align-items: center;
  }

  /* Preset Logos */
  .preset-logo-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
    gap: 0.5rem;
  }

  .preset-logo-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.35rem;
    padding: 0.6rem 0.4rem;
    border-radius: var(--radius-sm);
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    cursor: pointer;
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--text-main);
    transition: all 0.15s ease;
  }

  .preset-logo-btn:hover {
    border-color: var(--palette-coral);
    transform: translateY(-1px);
  }

  .preset-logo-btn.selected {
    border-color: var(--palette-coral);
    background: rgba(218, 101, 86, 0.12);
  }

  .empty-loading-box {
    text-align: center;
    padding: 2.5rem 1.5rem;
    color: var(--text-muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }

  .spinner-mini {
    width: 20px;
    height: 20px;
    border: 2px solid rgba(0, 0, 0, 0.1);
    border-top-color: currentColor;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  /* Table styling */
  .acc-icon-mini {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: var(--bg-input);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1rem;
    border: 1px solid var(--border-subtle);
  }

  .assign-dropdown {
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    padding: 0.35rem 0.65rem;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--text-main);
    cursor: pointer;
    box-shadow: var(--shadow-sm);
  }

  /* Modal Backdrop & Container */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.65);
    backdrop-filter: blur(8px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
    padding: 1.25rem;
    animation: fadeIn 0.2s ease-out;
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  .modal-card {
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    border-radius: 20px;
    box-shadow: 0 24px 48px -12px rgba(0, 0, 0, 0.45), var(--shadow-raised);
    width: 100%;
    max-width: 540px;
    overflow: hidden;
    animation: modalPop 0.25s cubic-bezier(0.34, 1.35, 0.64, 1);
  }

  @keyframes modalPop {
    from {
      opacity: 0;
      transform: scale(0.94) translateY(8px);
    }
    to {
      opacity: 1;
      transform: scale(1) translateY(0);
    }
  }

  .modal-header {
    padding: 1.25rem 1.5rem;
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1px solid var(--border-subtle);
    background: linear-gradient(180deg, var(--bg-card-hover) 0%, var(--bg-surface) 100%);
  }

  .modal-icon-badge {
    width: 42px;
    height: 42px;
    border-radius: 12px;
    background: linear-gradient(135deg, rgba(218, 101, 86, 0.2), rgba(235, 137, 91, 0.15));
    border: 1px solid rgba(218, 101, 86, 0.35);
    color: var(--palette-coral);
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 4px 10px rgba(218, 101, 86, 0.2);
    flex-shrink: 0;
  }

  .modal-title {
    font-size: 1.2rem;
    font-weight: 800;
    color: var(--text-main);
    letter-spacing: -0.02em;
  }

  .modal-code-badge {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 800;
    background: rgba(218, 101, 86, 0.15);
    color: var(--palette-coral);
    border: 1px solid rgba(218, 101, 86, 0.3);
    padding: 0.1rem 0.45rem;
    border-radius: 6px;
  }

  .modal-subtitle {
    font-size: 0.78rem;
    color: var(--text-muted);
    margin-top: 0.15rem;
  }

  .close-btn {
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    color: var(--text-muted);
    cursor: pointer;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s ease;
  }

  .close-btn:hover {
    background: rgba(239, 68, 68, 0.12);
    border-color: rgba(239, 68, 68, 0.3);
    color: var(--danger);
    transform: scale(1.05);
  }

  .modal-body {
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
    max-height: 70vh;
    overflow-y: auto;
  }

  .modal-field-group {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .modal-field-label {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--text-main);
    letter-spacing: 0.02em;
  }

  .required-star {
    color: var(--danger);
    font-weight: 800;
  }

  .modal-field-hint {
    font-size: 0.72rem;
    color: var(--text-muted);
    line-height: 1.25;
  }

  .modal-grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  @media (max-width: 480px) {
    .modal-grid-2 {
      grid-template-columns: 1fr;
    }
  }

  .modal-input-wrap, .modal-textarea-wrap {
    position: relative;
    width: 100%;
  }

  .modal-input, .modal-textarea {
    width: 100%;
    padding: 0.75rem 1rem;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    border-radius: 12px;
    color: var(--text-main);
    font-family: inherit;
    font-size: 0.92rem;
    font-weight: 600;
    outline: none;
    box-shadow: var(--shadow-sunken);
    transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  }

  .modal-textarea {
    resize: vertical;
    min-height: 85px;
    line-height: 1.45;
  }

  .modal-input:focus, .modal-textarea:focus {
    background: var(--bg-card);
    border-color: var(--palette-coral);
    box-shadow: var(--shadow-sunken), 0 0 0 3px rgba(218, 101, 86, 0.22);
  }

  .modal-footer {
    padding: 1.15rem 1.5rem;
    border-top: 1px solid var(--border-subtle);
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 0.85rem;
    background: var(--bg-card);
  }

  .access-denied {
    text-align: center;
    padding: 3.5rem 1.5rem;
    margin-top: 2rem;
  }

  .access-icon-box {
    margin-bottom: 1rem;
  }
</style>
