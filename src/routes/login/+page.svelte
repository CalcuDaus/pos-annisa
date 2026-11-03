<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import {
    Lock,
    Mail,
    Sparkles,
    Eye,
    EyeOff,
    ArrowRight,
    CheckCircle2,
    Building2,
    Shield,
    Crown,
    ShoppingCart,
    Store,
    UserCheck,
    X,
    RotateCcw,
  } from "lucide-svelte";
  import { auth } from "$lib/stores/auth.svelte";
  import { theme } from "$lib/stores/theme.svelte";
  import ThemeToggle from "$lib/components/ThemeToggle.svelte";

  let loginInput = $state("");
  let passwordInput = $state("");
  let rememberMe = $state(false);
  let showPassword = $state(false);
  let isSubmitting = $state(false);
  let remembered = $state<any>(null);

  // Jika sudah terautentikasi dan sesi valid, arahkan ke dashboard
  $effect(() => {
    if (auth.isInitialized && auth.isAuthenticated) {
      goto("/");
    }
  });

  // Preset chips for quick fill into the form
  const quickFillPresets = [
    {
      label: "Owner",
      login: "owner",
      pass: "password",
      icon: Crown,
      color: "var(--palette-coral)",
    },
    {
      label: "Admin Toko 1",
      login: "Praja",
      pass: "12345",
      icon: Shield,
      color: "var(--palette-peach)",
    },
    {
      label: "Kasir Toko 1",
      login: "prajakasir@gmail.com",
      pass: "password",
      icon: ShoppingCart,
      color: "#10b981",
    },
    {
      label: "Kasir Toko 2",
      login: "daus",
      pass: "password",
      icon: Store,
      color: "#3b82f6",
    },
  ];

  function applyPreset(preset: (typeof quickFillPresets)[0]) {
    loginInput = preset.login;
    passwordInput = preset.pass;
  }

  function clearRemembered() {
    auth.clearRemembered();
    remembered = null;
    loginInput = "";
    passwordInput = "";
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    if (!loginInput || !passwordInput) return;
    isSubmitting = true;
    try {
      await auth.login(loginInput, passwordInput, rememberMe);
    } finally {
      isSubmitting = false;
    }
  }

  onMount(() => {
    theme.init();
    auth.init();

    // Load remembered credentials if any
    const saved = auth.getRemembered();
    if (saved) {
      remembered = saved;
      loginInput = saved.login || "";
      passwordInput = saved.password || "";
      rememberMe = saved.rememberMe ?? false;
    } else {
      // Default form preset untuk uji coba cepat
      loginInput = "owner";
      passwordInput = "password";
      rememberMe = false;
    }
  });
</script>

<svelte:head>
  <title>Login | POS-Annisa</title>
</svelte:head>

<div class="login-wrapper">
  <!-- Header Bar -->
  <header class="login-header">
    <div class="brand-row">
      <div class="brand-badge">A</div>
      <div>
        <h1 class="brand-title">POS-ANNISA</h1>
        <p class="brand-sub">HYBRID POS & FINANCIAL AGENT</p>
      </div>
    </div>

    <ThemeToggle />
  </header>

  <!-- Main Login Card -->
  <main class="login-container">
    <div class="login-card">
      <div class="card-hero-header">
        <div class="hero-icon-bubble">
          <Lock size={26} />
        </div>
        <h2 class="card-title">Masuk ke Sistem POS</h2>
        <p class="card-subtitle">
          Akses portal kasir, pencatatan transaksi & keuangan toko
        </p>
      </div>

      <!-- Remembered Account Badge (If remembered) -->
      {#if remembered && remembered.login}
        <div class="remembered-account-banner">
          <div class="remembered-avatar">
            <UserCheck size={20} />
          </div>
          <div class="remembered-meta">
            <div class="remembered-top">
              <strong>{remembered.name || remembered.login}</strong>
              {#if remembered.role}
                <span class="role-pill-mini"
                  >{remembered.role.toUpperCase()}</span
                >
              {/if}
            </div>
            <p class="remembered-text">
              {#if remembered.password}
                Kredensial tersimpan. Tinggal klik <strong
                  >Masuk Sekarang</strong
                >.
              {:else}
                Akun tersimpan. Silakan masukkan password Anda.
              {/if}
            </p>
          </div>
          <button
            type="button"
            class="clear-remembered-btn"
            onclick={clearRemembered}
            title="Gunakan akun lain"
          >
            <RotateCcw size={14} />
            <span>Ganti</span>
          </button>
        </div>
      {/if}

      <!-- Login Form -->
      <form onsubmit={handleSubmit} class="login-form">
        <!-- Email / Username Input -->
        <div class="form-group">
          <label for="login-username" class="form-label">
            Email atau Username
          </label>
          <div class="input-icon-wrap">
            <span class="input-icon">
              <Mail size={18} />
            </span>
            <input
              id="login-username"
              type="text"
              bind:value={loginInput}
              class="input input-with-icon"
              style="padding-left: 3.1rem !important; padding-right: 1.25rem !important;"
              placeholder="Contoh: owner@annisa.com / admin / kasir"
              autocomplete="username"
              required
            />
          </div>
        </div>

        <!-- Password Input -->
        <div class="form-group">
          <label for="login-password" class="form-label"> Password </label>
          <div class="input-icon-wrap">
            <span class="input-icon">
              <Lock size={18} />
            </span>
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              bind:value={passwordInput}
              class="input input-with-icon font-mono"
              style="padding-left: 3.1rem !important; padding-right: 2.85rem !important;"
              placeholder="••••••••"
              autocomplete="current-password"
              required
            />
            <button
              type="button"
              class="password-toggle-btn"
              onclick={() => (showPassword = !showPassword)}
              aria-label={showPassword
                ? "Sembunyikan sandi"
                : "Tampilkan sandi"}
            >
              {#if showPassword}
                <EyeOff size={16} />
              {:else}
                <Eye size={16} />
              {/if}
            </button>
          </div>
        </div>

        <!-- Remind Me Checkbox -->
        <div class="remind-me-row">
          <label class="remind-label">
            <input
              type="checkbox"
              bind:checked={rememberMe}
              class="checkbox-input"
            />
            <span class="checkbox-custom"></span>
            <div class="remind-text-wrap">
              <span class="remind-title">Ingat saya di perangkat ini</span>
              <span class="remind-desc">
                {rememberMe 
                  ? "Sesi disimpan hingga 30 hari (Disarankan untuk perangkat pribadi)" 
                  : "Sesi hanya aktif saat jendela browser dibuka (Aman untuk kasir bergantian)"}
              </span>
            </div>
          </label>
        </div>

        <!-- Submit Button -->
        <button
          type="submit"
          class="btn btn-primary submit-btn"
          disabled={isSubmitting || !loginInput || !passwordInput}
        >
          {#if isSubmitting}
            <div class="spinner-mini"></div>
            <span>Memverifikasi...</span>
          {:else if remembered && passwordInput}
            <span>Masuk Sekarang (1-Klik)</span>
            <ArrowRight size={18} />
          {:else}
            <span>Masuk ke Aplikasi</span>
            <ArrowRight size={18} />
          {/if}
        </button>
      </form>

      <!-- Quick Preset Selector Chips -->
      <div class="presets-section">
        <div class="presets-divider">
          <span>atau pilih akun demo untuk isi cepat</span>
        </div>
        <div class="preset-chips-grid">
          {#each quickFillPresets as p}
            <button
              type="button"
              class="preset-chip"
              onclick={() => applyPreset(p)}
              title="Isi {p.label}"
            >
              <p.icon size={13} style="color: {p.color};" />
              <span>{p.label}</span>
            </button>
          {/each}
        </div>
      </div>
    </div>
  </main>

  <!-- Footer -->
  <footer class="login-footer">
    <p class="text-xs text-muted">
      POS-Annisa &copy; 2026. Mendukung Multi-Cabang & Multi-Role Terintegrasi.
    </p>
  </footer>
</div>

<style>
  .login-wrapper {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    background: var(--bg-body);
    padding: 1.5rem 1.5rem;
    position: relative;
  }

  .login-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    max-width: 480px;
    width: 100%;
    margin: 0 auto;
  }

  .brand-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .brand-badge {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    background: var(--primary-gradient);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 800;
    font-size: 1.2rem;
    box-shadow: 0 4px 12px var(--primary-glow);
  }

  .brand-title {
    font-size: 1.1rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-main);
    line-height: 1.1;
  }

  .brand-sub {
    font-size: 0.65rem;
    color: var(--text-muted);
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .login-container {
    max-width: 460px;
    width: 100%;
    margin: 2rem auto;
  }

  .login-card {
    background: var(--card-bg);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-xl);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.06);
    padding: 2.25rem 2rem;
    backdrop-filter: blur(8px);
  }

  .card-hero-header {
    text-align: center;
    margin-bottom: 1.75rem;
  }

  .hero-icon-bubble {
    width: 54px;
    height: 54px;
    border-radius: 16px;
    background: linear-gradient(
      135deg,
      rgba(218, 101, 86, 0.15),
      rgba(235, 137, 91, 0.1)
    );
    color: var(--palette-coral);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 1rem;
    border: 1px solid rgba(218, 101, 86, 0.2);
  }

  .card-title {
    font-size: 1.45rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-main);
    margin: 0 0 0.4rem 0;
  }

  .card-subtitle {
    font-size: 0.85rem;
    color: var(--text-muted);
    line-height: 1.4;
    margin: 0;
  }

  /* Remembered Account Banner */
  .remembered-account-banner {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    background: linear-gradient(
      135deg,
      rgba(16, 185, 129, 0.08),
      rgba(5, 150, 105, 0.04)
    );
    border: 1px solid rgba(16, 185, 129, 0.25);
    border-radius: var(--radius-md);
    padding: 0.85rem 1rem;
    margin-bottom: 1.5rem;
  }

  .remembered-avatar {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: #10b981;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .remembered-meta {
    flex: 1;
    min-width: 0;
  }

  .remembered-top {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.9rem;
    color: var(--text-main);
  }

  .role-pill-mini {
    font-size: 0.65rem;
    font-weight: 800;
    padding: 0.1rem 0.45rem;
    border-radius: 9999px;
    background: rgba(16, 185, 129, 0.2);
    color: #059669;
  }

  .remembered-text {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0.2rem 0 0 0;
    line-height: 1.3;
  }

  .clear-remembered-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--text-muted);
    background: transparent;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-sm);
    padding: 0.35rem 0.6rem;
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .clear-remembered-btn:hover {
    color: var(--palette-coral);
    border-color: var(--palette-coral);
    background: rgba(218, 101, 86, 0.05);
  }

  /* Form */
  .login-form {
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
  }

  .form-group {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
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
    left: 1.1rem;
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
    padding: 0.8rem 2.85rem 0.8rem 3.1rem !important;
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
    right: 0.85rem;
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 0.35rem;
    display: flex;
    align-items: center;
    border-radius: 4px;
    transition: color 0.2s ease;
  }

  .password-toggle-btn:hover {
    color: var(--text-main);
  }

  /* Remind Me Row */
  .remind-me-row {
    margin-top: -0.2rem;
    margin-bottom: 0.2rem;
  }

  .remind-label {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    cursor: pointer;
    user-select: none;
  }

  .checkbox-input {
    width: 18px;
    height: 18px;
    accent-color: var(--palette-coral);
    cursor: pointer;
    margin-top: 0.15rem;
  }

  .remind-text-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .remind-title {
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--text-main);
  }

  .remind-desc {
    font-size: 0.72rem;
    color: var(--text-muted);
  }

  .submit-btn {
    width: 100%;
    padding: 0.85rem 1.25rem;
    font-size: 0.98rem;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    border-radius: var(--radius-md);
    background: var(--primary-gradient);
    color: #ffffff;
    box-shadow: 0 4px 14px var(--primary-glow);
    cursor: pointer;
    transition: all 0.2s ease;
    border: none;
    margin-top: 0.4rem;
  }

  .submit-btn:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 6px 20px var(--primary-glow);
  }

  .submit-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .spinner-mini {
    width: 16px;
    height: 16px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #ffffff;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* Preset Chips */
  .presets-section {
    margin-top: 1.75rem;
    padding-top: 1.25rem;
    border-top: 1px solid var(--border-color);
  }

  .presets-divider {
    text-align: center;
    margin-bottom: 0.85rem;
  }

  .presets-divider span {
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .preset-chips-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.5rem;
  }

  .preset-chip {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.45rem 0.65rem;
    border-radius: var(--radius-sm);
    background: var(--bg-hover);
    border: 1px solid var(--border-color);
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-main);
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .preset-chip:hover {
    background: var(--card-bg);
    border-color: var(--palette-coral);
    transform: translateY(-1px);
  }

  .login-footer {
    text-align: center;
    padding: 1rem 0;
  }
</style>
