<script lang="ts">
  import { onMount } from "svelte";
  import {
    Settings,
    Lock,
    Key,
    Save,
    Eye,
    EyeOff,
    User,
    Mail,
    Shield,
    Download,
    CheckCircle2,
    Smartphone,
    Monitor,
    RefreshCw,
    Sparkles
  } from "lucide-svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { pwa } from "$lib/stores/pwa.svelte";
  import { alertSuccess, alertError, Swal } from "$lib/swal";
  import { api, API_URL, getStoredToken } from "$lib/api";

  let currentPassword = $state("");
  let newPassword = $state("");
  let confirmPassword = $state("");
  let showCurrentPassword = $state(false);
  let showNewPassword = $state(false);
  let showConfirmPassword = $state(false);
  let isSubmitting = $state(false);

  // AI Assistant Configuration (Owner Only)
  let aiProvider = $state<"builtin" | "gemini" | "groq" | "openai_compatible">("builtin");
  let aiModel = $state("pos-annisa-nlp-v2");
  let aiBaseUrl = $state("");
  let aiApiKeyInput = $state("");
  let aiMaskedKey = $state("");
  let aiHasKey = $state(false);
  let aiAutoConfirm = $state(false);
  let savingAi = $state(false);
  let testingAi = $state(false);
  let aiTestResult = $state<{ ok: boolean; text: string } | null>(null);
  let trainingStats = $state<{
    totalExamples: number;
    verifiedCount: number;
    voidedCount: number;
    totalHits: number;
    recentExamples: Array<{ id: number; rawText: string; actionCount: number; source: string; hitCount: number }>;
  } | null>(null);
  let syncingTraining = $state(false);
  let exportingTraining = $state(false);

  // PWA Install state handled globally via $lib/stores/pwa.svelte.ts
  let isInstallingPwa = $state(false);

  async function handleChangePassword(e: Event) {
    e.preventDefault();

    if (!currentPassword || !newPassword || !confirmPassword) {
      alertError("Lengkapi Form", "Semua field password harus diisi");
      return;
    }

    if (newPassword !== confirmPassword) {
      alertError("Password Tidak Cocok", "Password baru dan konfirmasi password tidak sama");
      return;
    }

    if (newPassword.length < 6) {
      alertError("Password Terlalu Pendek", "Password minimal 6 karakter");
      return;
    }

    isSubmitting = true;

    try {
      const res = await api.api.v1.auth["change-password"].post({
        currentPassword,
        newPassword
      }, {
        headers: {
          authorization: `Bearer ${auth.token}`
        }
      });

      if (res.data?.success) {
        alertSuccess("Password Berhasil Diubah", "Password Anda telah diperbarui");
        currentPassword = "";
        newPassword = "";
        confirmPassword = "";
      } else {
        alertError("Gagal Ubah Password", res.data?.error?.message || "Terjadi kesalahan");
      }
    } catch (err: any) {
      alertError("Terjadi Kesalahan", err.message || "Gagal mengubah password");
    } finally {
      isSubmitting = false;
    }
  }

  async function handleInstallPWA() {
    isInstallingPwa = true;
    try {
      const outcome = await pwa.triggerInstall();
      if (outcome === "accepted") {
        alertSuccess(
          "Berhasil Install!",
          "Aplikasi POS-Annisa telah ditambahkan ke layar utama perangkat Anda."
        );
      } else if (outcome === "already-installed") {
        alertSuccess("Sudah Terinstall", "Anda sedang membuka POS-Annisa dalam mode aplikasi (PWA).");
      } else if (outcome === "ios-guide") {
        await Swal.fire({
          title: "Cara Install di iPhone / iPad",
          html: `
            <div style="text-align: left; font-size: 0.88rem; line-height: 1.65;">
              <p style="margin-bottom: 0.65rem;">Safari iOS memasang PWA langsung melalui menu Bagikan:</p>
              <ol style="padding-left: 1.25rem; display: flex; flex-direction: column; gap: 0.4rem;">
                <li>Tap ikon <strong>Share (Bagikan)</strong> di bagian bawah/atas Safari.</li>
                <li>Geser ke bawah lalu pilih <strong>"Tambah ke Layar Utama" (Add to Home Screen)</strong>.</li>
                <li>Tap <strong>"Tambah" (Add)</strong> di pojok kanan atas.</li>
              </ol>
            </div>
          `,
          icon: "info",
          confirmButtonColor: "#da6556",
          confirmButtonText: "Mengerti",
          background: "var(--modal-bg, #221a1a)",
          color: "var(--text-main, #fdf6f2)",
        });
      } else if (outcome === "manual-guide") {
        await Swal.fire({
          title: "Install Aplikasi POS-Annisa",
          html: `
            <div style="text-align: left; font-size: 0.88rem; line-height: 1.65;">
              <p style="margin-bottom: 0.65rem;">Browser belum memunculkan dialog otomatis (bisa karena mode Incognito atau sudah pernah terinstall). Anda tetap bisa install manual:</p>
              <ol style="padding-left: 1.25rem; display: flex; flex-direction: column; gap: 0.4rem;">
                <li><strong>HP Android (Chrome/Edge):</strong> Ketuk menu <strong>⋮</strong> di pojok kanan atas → pilih <strong>"Install aplikasi"</strong> atau <strong>"Tambahkan ke layar utama"</strong>.</li>
                <li><strong>Laptop / PC (Chrome/Edge):</strong> Klik ikon <strong>Install (komputer/+)</strong> di sisi kanan address bar.</li>
              </ol>
            </div>
          `,
          icon: "info",
          confirmButtonColor: "#da6556",
          confirmButtonText: "Siap, Mengerti",
          background: "var(--modal-bg, #221a1a)",
          color: "var(--text-main, #fdf6f2)",
        });
      }
    } finally {
      isInstallingPwa = false;
    }
  }

  async function loadAiSettings() {
    if (!auth.isOwner) return;
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_URL}/api/v1/ai/settings`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (json?.success && json.data) {
        aiProvider = json.data.provider || "builtin";
        aiModel = json.data.model || "pos-annisa-nlp-v2";
        aiBaseUrl = json.data.baseUrl || "";
        aiMaskedKey = json.data.maskedApiKey || "";
        aiHasKey = Boolean(json.data.hasApiKey);
        aiAutoConfirm = Boolean(json.data.autoConfirm);
      }
    } catch (err) {
      console.error("Gagal muat setting AI:", err);
    }
  }

  function handleProviderPreset(nextProvider: "builtin" | "gemini" | "groq" | "openai_compatible") {
    aiProvider = nextProvider;
    aiTestResult = null;
    if (nextProvider === "builtin") {
      aiModel = "pos-annisa-nlp-v2";
      aiBaseUrl = "";
    } else if (nextProvider === "gemini") {
      aiModel = "gemini-3-flash-preview";
      aiBaseUrl = "";
    } else if (nextProvider === "groq") {
      aiModel = "llama-3.3-70b-versatile";
      aiBaseUrl = "https://api.groq.com/openai/v1";
    } else {
      aiModel = "gpt-4o-mini";
      aiBaseUrl = "https://api.openai.com/v1";
    }
  }

  async function handleTestAiConnection() {
    testingAi = true;
    aiTestResult = null;
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_URL}/api/v1/ai/test`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          provider: aiProvider,
          model: aiModel,
          baseUrl: aiBaseUrl,
          apiKey: aiApiKeyInput.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (json?.success && json.data) {
        if (json.data.model) aiModel = json.data.model;
        aiTestResult = {
          ok: true,
          text: `Terhubung ke ${json.data.model} (${json.data.latencyMs}ms): "${json.data.reply}"`,
        };
      } else {
        aiTestResult = {
          ok: false,
          text: json?.error?.message || json?.data?.error || "Koneksi gagal.",
        };
      }
    } catch (err: any) {
      aiTestResult = { ok: false, text: err.message || "Gagal menghubungi server." };
    } finally {
      testingAi = false;
    }
  }

  async function handleSaveAiSettings(e: Event) {
    e.preventDefault();
    savingAi = true;
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_URL}/api/v1/ai/settings`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          provider: aiProvider,
          model: aiModel,
          baseUrl: aiBaseUrl,
          apiKey: aiApiKeyInput.trim() || undefined,
          autoConfirm: aiAutoConfirm,
        }),
      });
      const json = await res.json();
      if (json?.success && json.data) {
        aiMaskedKey = json.data.maskedApiKey || "";
        aiHasKey = Boolean(json.data.hasApiKey);
        aiApiKeyInput = "";
        alertSuccess("Pengaturan AI Disimpan!", "Asisten AI Kasir sudah menggunakan konfigurasi terbaru.");
      } else {
        alertError("Gagal Simpan", json?.error?.message || "Tidak dapat menyimpan pengaturan AI.");
      }
    } catch (err: any) {
      alertError("Error", err.message);
    } finally {
      savingAi = false;
    }
  }

  async function loadTrainingStats() {
    if (!auth.isOwner) return;
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_URL}/api/v1/ai/training/stats`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (json?.success && json.data) {
        trainingStats = json.data;
      }
    } catch (err) {
      console.error("Gagal muat statistik latihan AI lokal:", err);
    }
  }

  async function handleSyncTraining() {
    syncingTraining = true;
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_URL}/api/v1/ai/training/sync`, {
        method: "POST",
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (json?.success) {
        if (json.data?.stats) trainingStats = json.data.stats;
        alertSuccess("AI Lokal Dilatih!", json.message || "Memori AI lokal diperbarui dari riwayat chat.");
      } else {
        alertError("Gagal Latih AI Lokal", json?.error?.message || "Tidak dapat menyinkronkan riwayat chat.");
      }
    } catch (err: any) {
      alertError("Error", err.message);
    } finally {
      syncingTraining = false;
    }
  }

  async function handleExportTrainingJsonl() {
    exportingTraining = true;
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_URL}/api/v1/ai/training/export`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (json?.success && json.data) {
        if (!json.data.count) {
          alertError("Dataset Masih Kosong", "Belum ada transaksi terkonfirmasi yang terekam. Klik 'Latih dari Riwayat Chat' terlebih dahulu.");
          return;
        }
        const blob = new Blob([json.data.jsonl], { type: "application/x-ndjson;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `pos-annisa-ai-training-${new Date().toISOString().slice(0, 10)}.jsonl`;
        a.click();
        URL.revokeObjectURL(url);
        alertSuccess("Dataset Diunduh!", `${json.data.count} contoh percakapan terverifikasi berhasil diekspor ke format JSONL.`);
      } else {
        alertError("Gagal Ekspor", json?.error?.message || "Tidak dapat mengekspor dataset.");
      }
    } catch (err: any) {
      alertError("Error", err.message);
    } finally {
      exportingTraining = false;
    }
  }

  onMount(() => {
    pwa.init();
    loadAiSettings();
    loadTrainingStats();
  });
</script>

<svelte:head>
  <title>Pengaturan | POS-Annisa</title>
</svelte:head>

<div class="settings-page-wrapper">
  <!-- Page Header -->
  <div class="page-header">
    <div>
      <h1 class="page-title">Pengaturan Akun</h1>
      <p class="page-subtitle">
        Kelola informasi akun dan keamanan Anda
      </p>
    </div>
  </div>

  <div class="settings-grid">
    <!-- Left Column: Account Info -->
    <div class="settings-section">
      <div class="card">
        <div class="card-header">
          <div class="card-header-icon">
            <User size={20} />
          </div>
          <div>
            <h2 class="card-title">Informasi Akun</h2>
            <p class="card-subtitle">Data profil pengguna Anda</p>
          </div>
        </div>

        <div class="account-info-grid">
          <div class="info-row">
            <span class="info-label">Nama Lengkap</span>
            <strong class="info-value">{auth.user?.name || '-'}</strong>
          </div>

          <div class="info-row">
            <span class="info-label">
              <Mail size={14} style="display: inline; vertical-align: middle;" />
              Email
            </span>
            <strong class="info-value">{auth.user?.email || '-'}</strong>
          </div>

          <div class="info-row">
            <span class="info-label">Username</span>
            <strong class="info-value font-mono">{auth.user?.username || '-'}</strong>
          </div>

          <div class="info-row">
            <span class="info-label">
              <Shield size={14} style="display: inline; vertical-align: middle;" />
              Role / Jabatan
            </span>
            <span class="role-badge role-{auth.user?.role}">
              {auth.user?.role?.toUpperCase() || '-'}
            </span>
          </div>

          <div class="info-row">
            <span class="info-label">Cabang</span>
            <strong class="info-value">{auth.user?.branch_name || 'Semua Cabang'}</strong>
          </div>
        </div>
      </div>

      <!-- PWA Install Card (Tersedia untuk SEMUA Role: Owner, Admin, Kasir) -->
      <div class="card">
        <div class="card-header">
          <div class="card-header-icon">
            <Smartphone size={20} />
          </div>
          <div>
            <h2 class="card-title">Install Aplikasi (PWA)</h2>
            <p class="card-subtitle">Tersedia untuk semua role — gunakan seperti aplikasi native</p>
          </div>
        </div>

        <div class="pwa-content">
          {#if pwa.isInstalled}
            <div class="pwa-status installed">
              <CheckCircle2 size={24} />
              <div>
                <strong>Aplikasi Sudah Terinstall</strong>
                <p>Anda sedang menjalankan POS-Annisa dalam mode aplikasi penuh (PWA).</p>
              </div>
            </div>
          {:else}
            {#if pwa.canPrompt}
              <div class="pwa-status installable">
                <Download size={24} />
                <div>
                  <strong>Siap Diinstall 1-Klik</strong>
                  <p>Pasang POS-Annisa di layar utama HP atau desktop untuk akses super cepat.</p>
                </div>
              </div>
            {:else if pwa.isIos}
              <div class="pwa-status not-available">
                <Smartphone size={24} />
                <div>
                  <strong>Install di iPhone / iPad (Safari)</strong>
                  <p>Klik tombol di bawah untuk panduan singkat menambahkan ke Layar Utama.</p>
                </div>
              </div>
            {:else}
              <div class="pwa-status not-available">
                <Monitor size={24} />
                <div>
                  <strong>Pasang ke Layar Utama (HP / PC)</strong>
                  <p>Klik tombol di bawah untuk memasang aplikasi POS-Annisa di perangkat ini.</p>
                </div>
              </div>
            {/if}

            <button
              type="button"
              class="btn btn-primary btn-lg"
              style="width: 100%;"
              disabled={isInstallingPwa}
              onclick={handleInstallPWA}
            >
              <Download size={18} />
              {#if isInstallingPwa}
                Membuka Dialog Install...
              {:else if pwa.canPrompt}
                Install Aplikasi Sekarang
              {:else if pwa.isIos}
                Install Aplikasi ke iPhone / iPad
              {:else}
                Install Aplikasi (PWA)
              {/if}
            </button>
          {/if}

          <div class="pwa-benefits">
            <p class="text-sm text-muted" style="margin-bottom: 0.5rem;"><strong>Keuntungan Install PWA:</strong></p>
            <ul class="benefits-list">
              <li>✓ Akses 1-tap langsung dari layar utama HP / Desktop</li>
              <li>✓ Tampilan layar penuh tanpa address bar browser</li>
              <li>✓ Loading lebih ringan & cepat untuk kasir harian</li>
              <li>✓ Dapat diinstall oleh Owner, Admin, maupun Kasir</li>
            </ul>
          </div>
        </div>
      </div>
    </div>

    <!-- Right Column: Change Password -->
    <div class="settings-section">
      <div class="card">
        <div class="card-header">
          <div class="card-header-icon">
            <Lock size={20} />
          </div>
          <div>
            <h2 class="card-title">Ubah Password</h2>
            <p class="card-subtitle">Perbarui password untuk keamanan akun</p>
          </div>
        </div>

        <form onsubmit={handleChangePassword} class="password-form">
          <!-- Current Password -->
          <div class="form-group">
            <label for="current-password" class="form-label">
              Password Saat Ini
            </label>
            <div class="input-icon-wrap">
              <span class="input-icon">
                <Key size={16} />
              </span>
              <input
                id="current-password"
                type={showCurrentPassword ? "text" : "password"}
                bind:value={currentPassword}
                class="input input-with-icon font-mono"
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                class="password-toggle-btn"
                onclick={() => (showCurrentPassword = !showCurrentPassword)}
              >
                {#if showCurrentPassword}
                  <EyeOff size={16} />
                {:else}
                  <Eye size={16} />
                {/if}
              </button>
            </div>
          </div>

          <!-- New Password -->
          <div class="form-group">
            <label for="new-password" class="form-label">
              Password Baru
            </label>
            <div class="input-icon-wrap">
              <span class="input-icon">
                <Lock size={16} />
              </span>
              <input
                id="new-password"
                type={showNewPassword ? "text" : "password"}
                bind:value={newPassword}
                class="input input-with-icon font-mono"
                placeholder="••••••••"
                minlength="6"
                required
              />
              <button
                type="button"
                class="password-toggle-btn"
                onclick={() => (showNewPassword = !showNewPassword)}
              >
                {#if showNewPassword}
                  <EyeOff size={16} />
                {:else}
                  <Eye size={16} />
                {/if}
              </button>
            </div>
            <span class="help-text">Minimal 6 karakter</span>
          </div>

          <!-- Confirm Password -->
          <div class="form-group">
            <label for="confirm-password" class="form-label">
              Konfirmasi Password Baru
            </label>
            <div class="input-icon-wrap">
              <span class="input-icon">
                <Lock size={16} />
              </span>
              <input
                id="confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                bind:value={confirmPassword}
                class="input input-with-icon font-mono"
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                class="password-toggle-btn"
                onclick={() => (showConfirmPassword = !showConfirmPassword)}
              >
                {#if showConfirmPassword}
                  <EyeOff size={16} />
                {:else}
                  <Eye size={16} />
                {/if}
              </button>
            </div>
          </div>

          <button
            type="submit"
            class="btn btn-primary btn-lg"
            disabled={isSubmitting}
            style="width: 100%; margin-top: 0.5rem;"
          >
            {#if isSubmitting}
              <RefreshCw size={18} class="spinning" />
              Menyimpan...
            {:else}
              <Save size={18} />
              Simpan Password Baru
            {/if}
          </button>
        </form>
      </div>

      {#if auth.isOwner}
        <!-- AI Assistant Engine Settings (Owner Only) -->
        <div class="card">
          <div class="card-header">
            <div class="card-header-icon">
              <Sparkles size={20} />
            </div>
            <div>
              <h2 class="card-title">Asisten AI Kasir & Laporan</h2>
              <p class="card-subtitle">Berjalan 100% gratis built-in, atau opsional tambah API Key Gemini/Groq</p>
            </div>
          </div>

          <form onsubmit={handleSaveAiSettings} class="password-form">
            <div class="form-group">
              <label for="ai-provider" class="form-label">Mesin AI</label>
              <select
                id="ai-provider"
                class="select"
                value={aiProvider}
                onchange={(e) => handleProviderPreset((e.target as HTMLSelectElement).value as any)}
              >
                <option value="builtin">Built-in POS NLP Indonesia (100% Gratis, Tanpa API Key)</option>
                <option value="gemini">Google Gemini Free Tier (Hybrid + Anti-Selisih)</option>
                <option value="groq">Groq Llama Free Tier (Hybrid + Anti-Selisih)</option>
                <option value="openai_compatible">OpenAI / OpenRouter / Custom Compatible</option>
              </select>
            </div>

            {#if aiProvider !== "builtin"}
              <div class="form-group">
                <label for="ai-model" class="form-label">Nama Model</label>
                {#if aiProvider === "gemini"}
                  <select id="ai-model" bind:value={aiModel} class="select font-mono">
                    <option value="gemini-3-flash-preview">gemini-3-flash-preview (Rekomendasi • Paling Cerdas & Cepat)</option>
                    <option value="gemini-3.8-flash">gemini-3.8-flash (Gemini 3.8 Flash • Terbaru)</option>
                    <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Super Stabil & Ringan)</option>
                    <option value="gemini-3.5-flash">gemini-3.5-flash (Gemini 3.5 Flash)</option>
                    <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Gemini 3.5 Flash-Lite)</option>
                    <option value="gemini-3.1-pro-preview">gemini-3.1-pro-preview (Butuh Cloud Billing AI Studio)</option>
                  </select>
                  <span class="help-text">
                    Auto-Failover aktif: jika model utama sibuk (503/429), sistem otomatis pindah ke model Gemini cadangan lalu ke AI Lokal Terlatih agar chat tidak pernah down.
                  </span>
                {:else}
                  <input id="ai-model" type="text" bind:value={aiModel} class="input font-mono" placeholder="llama-3.3-70b-versatile" />
                {/if}
              </div>

              {#if aiProvider === "groq" || aiProvider === "openai_compatible"}
                <div class="form-group">
                  <label for="ai-baseurl" class="form-label">Base URL API</label>
                  <input id="ai-baseurl" type="text" bind:value={aiBaseUrl} class="input font-mono" placeholder="https://api.groq.com/openai/v1" />
                </div>
              {/if}

              <div class="form-group">
                <label for="ai-apikey" class="form-label">
                  API Key {aiHasKey ? `(Tersimpan: ${aiMaskedKey})` : "(Opsional)"}
                </label>
                <input
                  id="ai-apikey"
                  type="password"
                  bind:value={aiApiKeyInput}
                  class="input font-mono"
                  placeholder={aiHasKey ? "Kosongkan jika tetap pakai key tersimpan" : "Tempel API Key di sini..."}
                />
              </div>
            {/if}

            <label style="display: flex; align-items: center; gap: 0.55rem; font-size: 0.82rem; color: var(--text-main); cursor: pointer;">
              <input type="checkbox" bind:checked={aiAutoConfirm} />
              <span>Aktifkan mode <strong>Auto-Simpan</strong> secara default (tetap ada tombol Batalkan/VOID 1-klik)</span>
            </label>

            {#if aiTestResult}
              <div
                style="padding: 0.65rem 0.8rem; border-radius: 10px; font-size: 0.78rem; line-height: 1.45; border: 1px solid {aiTestResult.ok ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)'}; background: {aiTestResult.ok ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)'}; color: {aiTestResult.ok ? 'var(--success)' : 'var(--danger)'};"
              >
                {aiTestResult.ok ? "✅ " : "❌ "}{aiTestResult.text}
              </div>
            {/if}

            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
              <button type="submit" class="btn btn-primary" style="flex: 1;" disabled={savingAi}>
                <Save size={15} />
                {savingAi ? "Menyimpan..." : "Simpan Pengaturan AI"}
              </button>
              {#if aiProvider !== "builtin"}
                <button
                  type="button"
                  class="btn btn-outline"
                  disabled={testingAi}
                  onclick={handleTestAiConnection}
                >
                  <RefreshCw size={15} class={testingAi ? "spinning" : ""} />
                  {testingAi ? "Menguji..." : "Uji Koneksi API"}
                </button>
              {/if}
            </div>
          </form>

          <!-- Self-Learning Local AI Memory & Dataset Section -->
          <div class="local-training-box">
            <div class="lt-header">
              <div>
                <strong>Memori &amp; Latihan AI Lokal (Cadangan Offline)</strong>
                <p class="help-text" style="margin-top: 0.15rem;">
                  Setiap transaksi chat yang dikonfirmasi otomatis direkam untuk melatih AI Lokal (anti-typo &amp; multi-transaksi) agar aplikasi tetap jalan walau API Key bermasalah.
                </p>
              </div>
            </div>

            {#if trainingStats}
              <div class="lt-stats-grid">
                <div class="lt-stat">
                  <span>Pola Terlatih</span>
                  <strong class="font-mono">{trainingStats.verifiedCount}</strong>
                </div>
                <div class="lt-stat">
                  <span>Dipakai Offline</span>
                  <strong class="font-mono">{trainingStats.totalHits}x</strong>
                </div>
                <div class="lt-stat">
                  <span>VOID Diabaikan</span>
                  <strong class="font-mono">{trainingStats.voidedCount}</strong>
                </div>
              </div>
            {/if}

            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.75rem;">
              <button
                type="button"
                class="btn btn-outline btn-sm"
                style="flex: 1;"
                disabled={syncingTraining}
                onclick={handleSyncTraining}
              >
                <RefreshCw size={14} class={syncingTraining ? "spinning" : ""} />
                {syncingTraining ? "Melatih dari Riwayat..." : "Latih dari Riwayat Chat"}
              </button>
              <button
                type="button"
                class="btn btn-outline btn-sm"
                disabled={exportingTraining}
                onclick={handleExportTrainingJsonl}
              >
                <Download size={14} />
                {exportingTraining ? "Mengekspor..." : "Unduh Dataset (.jsonl)"}
              </button>
            </div>
          </div>
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .settings-page-wrapper {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding-bottom: 2rem;
  }

  .page-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .page-title {
    font-size: 1.75rem;
    font-weight: 800;
    color: var(--text-main);
    margin-bottom: 0.25rem;
  }

  .page-subtitle {
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  .settings-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.5rem;
    align-items: start;
  }

  @media (max-width: 1024px) {
    .settings-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .settings-section {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    min-width: 0;
  }

  .card {
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    padding: 1.5rem;
    box-shadow: var(--shadow-raised);
  }

  .card-header {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    margin-bottom: 1.5rem;
    padding-bottom: 1rem;
    border-bottom: 1px solid var(--border-subtle);
  }

  .card-header-icon {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: rgba(218, 101, 86, 0.1);
    color: var(--palette-coral);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .card-title {
    font-size: 1.1rem;
    font-weight: 800;
    color: var(--text-main);
    margin-bottom: 0.2rem;
  }

  .card-subtitle {
    font-size: 0.8rem;
    color: var(--text-muted);
  }

  /* Account Info */
  .account-info-grid {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .info-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    padding: 0.7rem 0.75rem;
    background: var(--bg-input);
    border-radius: var(--radius-md);
    gap: 0.3rem 0.75rem;
    min-width: 0;
  }

  .info-label {
    font-size: 0.82rem;
    color: var(--text-muted);
    font-weight: 600;
    flex-shrink: 0;
  }

  .info-value {
    font-size: 0.86rem;
    color: var(--text-main);
    text-align: right;
    min-width: 0;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .role-badge {
    font-size: 0.75rem;
    font-weight: 800;
    padding: 0.25rem 0.65rem;
    border-radius: 999px;
    letter-spacing: 0.05em;
  }

  .role-owner {
    background: rgba(218, 101, 86, 0.15);
    color: var(--palette-coral);
  }

  .role-admin {
    background: rgba(235, 137, 91, 0.15);
    color: var(--palette-peach);
  }

  .role-kasir {
    background: rgba(16, 185, 129, 0.15);
    color: #10b981;
  }

  /* PWA Content */
  .pwa-content {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .pwa-status {
    display: flex;
    align-items: flex-start;
    gap: 0.8rem;
    padding: 0.9rem;
    border-radius: var(--radius-md);
    min-width: 0;
    word-break: break-word;
  }

  .pwa-status :global(svg) {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .pwa-status.installed {
    background: rgba(16, 185, 129, 0.1);
    color: #10b981;
    border: 1px solid rgba(16, 185, 129, 0.25);
  }

  .pwa-status.installable {
    background: rgba(59, 130, 246, 0.1);
    color: #3b82f6;
    border: 1px solid rgba(59, 130, 246, 0.25);
  }

  .pwa-status.not-available {
    background: var(--bg-input);
    color: var(--text-muted);
    border: 1px solid var(--border-subtle);
  }

  .pwa-status strong {
    display: block;
    font-size: 0.95rem;
    margin-bottom: 0.2rem;
    color: var(--text-main);
  }

  .pwa-status p {
    font-size: 0.8rem;
    margin: 0;
    color: var(--text-muted);
  }

  .pwa-benefits {
    padding: 1rem;
    background: var(--bg-input);
    border-radius: var(--radius-md);
    border: 1px solid var(--border-subtle);
  }

  .benefits-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .benefits-list li {
    font-size: 0.85rem;
    color: var(--text-main);
  }

  /* Password Form */
  .password-form {
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
  }

  .form-group {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .form-label {
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--text-main);
  }

  .input-icon-wrap {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
  }

  .input-icon {
    position: absolute;
    left: 1rem;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-muted);
    pointer-events: none;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 5;
  }

  .input-with-icon {
    width: 100%;
    padding: 0.85rem 3rem 0.85rem 3.25rem !important;
    font-size: 0.95rem;
    border-radius: var(--radius-md);
    background: var(--input-bg);
    border: 1.5px solid var(--border-color);
    color: var(--text-main);
    transition: all 0.2s ease;
  }

  .input-with-icon:focus {
    outline: none;
    border-color: var(--palette-coral);
    box-shadow: 0 0 0 3px rgba(218, 101, 86, 0.15);
  }

  .password-toggle-btn {
    position: absolute;
    right: 1rem;
    top: 50%;
    transform: translateY(-50%);
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 0.35rem;
    display: flex;
    align-items: center;
    border-radius: 4px;
    transition: color 0.2s ease;
    z-index: 5;
  }

  .password-toggle-btn:hover {
    color: var(--text-main);
  }

  .help-text {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .local-training-box {
    margin-top: 1.25rem;
    padding-top: 1.1rem;
    border-top: 1px dashed var(--border-subtle);
  }

  .lt-header strong {
    font-size: 0.88rem;
    color: var(--text-main);
  }

  .lt-stats-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    margin-top: 0.65rem;
  }

  .lt-stat {
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    padding: 0.55rem 0.65rem;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .lt-stat span {
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
  }

  .lt-stat strong {
    font-size: 1rem;
    font-weight: 800;
    color: var(--palette-coral);
  }
</style>
