import { browser } from "$app/environment";
import { goto } from "$app/navigation";
import { api, API_URL } from "$lib/api";
import { alertSuccess, alertError, alertWarning } from "$lib/swal";

export interface User {
  id: string;
  name: string;
  email: string;
  username: string;
  role: "owner" | "admin" | "kasir";
  branch_id: string; // 'all' for owner, or 'cabang-1', 'cabang-2'
  branch_name: string;
  avatar_url?: string | null;
}

export interface SessionInfo {
  user: User;
  token: string;
  expiresAt: number;
  rememberMe: boolean;
}

// 30 menit batas waktu diam tanpa interaksi untuk keamanan kasir
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

// Session timeout berdasarkan role
const ADMIN_SESSION_TIMEOUT_MS = 60 * 60 * 1000; // 1 jam untuk admin

class AuthStore {
  user = $state<User | null>(null);
  token = $state<string | null>(null);
  expiresAt = $state<number | null>(null);
  isInitialized = $state(false);
  isVerifying = $state(false);

  isOwner = $derived(this.user?.role === "owner");
  isAdmin = $derived(this.user?.role === "admin");
  isKasir = $derived(this.user?.role === "kasir");
  isAuthenticated = $derived(Boolean(this.user && this.token));

  private idleTimer: any = null;
  private idleListenersAttached = false;
  private sessionExpiryTimer: any = null;
  private sessionCheckInterval: any = null;

  /**
   * Calculate session expiry time based on user role
   * - Admin: 1 hour from now
   * - Kasir: Until midnight (12:00 AM next day)
   * - Owner: 30 days (default)
   */
  private calculateSessionExpiry(role: string): number {
    const now = new Date();
    
    if (role === "admin") {
      // Admin: 1 hour from now
      return now.getTime() + ADMIN_SESSION_TIMEOUT_MS;
    } else if (role === "kasir") {
      // Kasir: Until midnight (12:00 AM next day)
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0); // Set to next midnight
      return midnight.getTime();
    } else {
      // Owner: 30 days
      return now.getTime() + 30 * 24 * 60 * 60 * 1000;
    }
  }

  /**
   * Start session expiry timer based on role
   */
  private startSessionExpiryTimer() {
    if (!browser || !this.user || !this.expiresAt) return;
    
    this.stopSessionExpiryTimer();
    
    const now = Date.now();
    const timeUntilExpiry = this.expiresAt - now;
    
    console.log("[Session Timer] Starting for role:", this.user.role, "Time until expiry:", Math.round(timeUntilExpiry / 1000 / 60), "minutes");

    // 1. Cek berkala setiap 30 detik (heartbeat interval)
    // Pendekatan ini aman dari integer overflow, tahan mode sleep/wake laptop, dan ramah baterai
    this.sessionCheckInterval = setInterval(() => {
      if (!this.isAuthenticated || !this.expiresAt) return;
      if (Date.now() >= this.expiresAt) {
        console.warn("[Session Timer] Sesi kedaluwarsa via pemeriksaan periodik.");
        this.handleSessionExpiry();
      }
    }, 30000);

    // 2. Batas aman delay setTimeout di JavaScript adalah 24 jam (86.400.000 ms).
    // PERINGATAN KRITIS: setTimeout di JavaScript memakai 32-bit signed integer (maks 2.147.483.647 ms ≈ 24.8 hari).
    // Nilai 30 hari (2.592.000.000 ms) pada akun Owner menyebabkan integer overflow ke 1 ms sehingga langsung logout seketika!
    const MAX_SAFE_DELAY_MS = 24 * 60 * 60 * 1000; // 24 jam

    if (timeUntilExpiry > 0 && timeUntilExpiry <= MAX_SAFE_DELAY_MS) {
      this.sessionExpiryTimer = setTimeout(() => {
        this.handleSessionExpiry();
      }, timeUntilExpiry);
    } else if (timeUntilExpiry <= 0) {
      console.error("[Session Timer] Session already expired! Time until expiry:", timeUntilExpiry);
      // Don't logout immediately if just logged in
      // This might be a race condition or clock skew
      if (timeUntilExpiry < -60000) { // More than 1 minute expired
        this.handleSessionExpiry();
      }
    }
  }

  /**
   * Stop session expiry timer and interval
   */
  private stopSessionExpiryTimer() {
    if (this.sessionExpiryTimer) {
      clearTimeout(this.sessionExpiryTimer);
      this.sessionExpiryTimer = null;
    }
    if (this.sessionCheckInterval) {
      clearInterval(this.sessionCheckInterval);
      this.sessionCheckInterval = null;
    }
  }

  /**
   * Handle session expiry
   */
  private handleSessionExpiry() {
    if (!this.isAuthenticated) return;
    
    const role = this.user?.role || "";
    let message = "Sesi Anda telah berakhir. Silakan login kembali.";
    
    if (role === "admin") {
      message = "Sesi admin Anda telah berakhir (1 jam). Silakan login kembali untuk keamanan.";
    } else if (role === "kasir") {
      message = "Sesi kasir telah berakhir (shift harian berakhir pukul 00:00). Silakan login kembali untuk shift baru.";
    }
    
    console.warn("Session expired for role:", role);
    this.logout(false, message);
  }

  /**
   * Bersihkan semua storage sesi dan token warisan lama
   */
  clearSession() {
    if (!browser) return;
    try {
      // Hapus data sesi baru
      sessionStorage.removeItem("pos_session_token");
      sessionStorage.removeItem("pos_session_user");
      sessionStorage.removeItem("pos_session_expires");
      sessionStorage.removeItem("pos_session_remember");

      localStorage.removeItem("pos_session_token");
      localStorage.removeItem("pos_session_user");
      localStorage.removeItem("pos_session_expires");
      localStorage.removeItem("pos_session_remember");

      // Hapus token dan user lama yang dulu tersimpan permanen tanpa kadaluarsa
      localStorage.removeItem("pos_auth_user");
      localStorage.removeItem("pos_auth_token");
    } catch (e) {
      console.error("Gagal menghapus storage sesi:", e);
    }
  }

  /**
   * Simpan sesi baru:
   * - rememberMe = true: Simpan di localStorage dengan waktu kadaluarsa (30 hari)
   * - rememberMe = false: Simpan di sessionStorage (otomatis terhapus saat browser ditutup)
   */
  saveSession(user: User, token: string, expiresAt: number, rememberMe: boolean) {
    if (!browser) return;
    this.clearSession();

    const targetStorage = rememberMe ? localStorage : sessionStorage;
    try {
      targetStorage.setItem("pos_session_token", token);
      targetStorage.setItem("pos_session_user", JSON.stringify(user));
      targetStorage.setItem("pos_session_expires", String(expiresAt));
      targetStorage.setItem("pos_session_remember", rememberMe ? "true" : "false");
    } catch (e) {
      console.error("Gagal menyimpan data sesi:", e);
    }
  }

  /**
   * Ambil data sesi yang tersimpan di browser
   */
  readSession(): SessionInfo | null {
    if (!browser) return null;
    try {
      // Prioritaskan sessionStorage (sesi aktif saat ini)
      let token = sessionStorage.getItem("pos_session_token");
      let rawUser = sessionStorage.getItem("pos_session_user");
      let rawExpires = sessionStorage.getItem("pos_session_expires");
      let rememberMe = false;

      // Jika tidak ada di sessionStorage, cek localStorage jika pengguna memilih "Ingat Saya"
      if (!token) {
        token = localStorage.getItem("pos_session_token");
        rawUser = localStorage.getItem("pos_session_user");
        rawExpires = localStorage.getItem("pos_session_expires");
        rememberMe = localStorage.getItem("pos_session_remember") === "true";
      }

      // Bersihkan sisa token versi lawas (tanpa sistem session) agar tidak bocor
      localStorage.removeItem("pos_auth_user");
      localStorage.removeItem("pos_auth_token");

      if (token && rawUser) {
        const user = JSON.parse(rawUser);
        const expiresAt = Number(rawExpires) || 0;
        return { user, token, expiresAt, rememberMe };
      }
    } catch (e) {
      console.error("Gagal membaca sesi lokal:", e);
    }
    return null;
  }

  /**
   * Inisialisasi autentikasi saat aplikasi dimuat & verifikasi ke backend
   */
  async init() {
    if (!browser || this.isInitialized) return;

    try {
      const session = this.readSession();
      if (!session) {
        this.user = null;
        this.token = null;
        this.expiresAt = null;
        this.isInitialized = true;
        return;
      }

      const now = Date.now();
      // 1. Cek apakah sesi lokal sudah melewati batas waktu kadaluarsa
      if (session.expiresAt && now > session.expiresAt) {
        console.warn("Sesi lokal telah kedaluwarsa. Role:", session.user.role, "Expired at:", new Date(session.expiresAt), "Now:", new Date(now));
        this.clearSession();
        this.user = null;
        this.token = null;
        this.expiresAt = null;
        this.isInitialized = true;
        return;
      }

      // 2. Set state awal dari sesi lokal
      this.user = session.user;
      this.token = session.token;
      
      // For owner with long session (30 days), keep the original expiry
      // For admin and kasir, recalculate to ensure correct daily/hourly limits
      if (session.user.role === "owner") {
        this.expiresAt = session.expiresAt;
        console.log("Owner session restored. Expires at:", new Date(this.expiresAt), "Valid for:", Math.round((this.expiresAt - now) / 1000 / 60 / 60 / 24), "days");
      } else {
        // Recalculate expiry for admin (1 hour) and kasir (until midnight)
        const recalculatedExpiry = this.calculateSessionExpiry(session.user.role);
        this.expiresAt = recalculatedExpiry;
      }
      
      this.isVerifying = true;

      // 3. Verifikasi token ke backend server
      try {
        const res = await api.api.v1.auth.me.get({
          headers: {
            authorization: `Bearer ${session.token}`
          }
        });

        if (res.data?.success && res.data.data) {
          // Update data terbaru dari server
          this.user = res.data.data;
          if (res.data.session?.expiresAt) {
            this.expiresAt = res.data.session.expiresAt;
          }
          // Perbarui data di storage
          this.saveSession(this.user, this.token, this.expiresAt || session.expiresAt, session.rememberMe);
          this.startIdleTimer();
          this.startSessionExpiryTimer();
        } else {
          // Token ditolak server (misal sesi dihapus / user dihapus / backend restart tanpa persistensi)
          console.warn("Backend menolak sesi:", res.error);
          this.clearSession();
          this.user = null;
          this.token = null;
          this.expiresAt = null;
        }
      } catch (err) {
        // Jika server backend offline / network error sementara, jangan langsung logout jika waktu sesi lokal masih panjang
        console.warn("Gagal verifikasi sesi ke backend (kemungkinan koneksi jaringan):", err);
      }
    } catch (e) {
      console.error("Error inisialisasi sesi:", e);
      this.clearSession();
      this.user = null;
      this.token = null;
    } finally {
      this.isVerifying = false;
      this.isInitialized = true;
    }
  }

  getRemembered() {
    if (!browser) return null;
    try {
      const item = localStorage.getItem("pos_remember_login");
      return item ? JSON.parse(item) : null;
    } catch {
      return null;
    }
  }

  clearRemembered() {
    if (!browser) return;
    localStorage.removeItem("pos_remember_login");
  }

  /**
   * Login utama dengan Username/Email dan Password
   */
  async login(loginInput: string, passwordInput: string, rememberMe = false) {
    try {
      // Clear any existing session before login to prevent conflicts
      this.clearSession();
      
      const res = await api.api.v1.auth.login.post({
        login: loginInput,
        password: passwordInput,
        rememberMe,
      });

      if (res.data?.success && res.data.data) {
        const { user, token, session } = res.data.data;
        this.user = user;
        this.token = token;
        
        // Calculate expiry based on user role
        this.expiresAt = this.calculateSessionExpiry(user.role);
        
        console.log("Login successful. Role:", user.role, "Expires at:", new Date(this.expiresAt), "Valid for:", Math.round((this.expiresAt - Date.now()) / 1000 / 60 / 60 / 24), "days");

        // Simpan sesi dengan strategi RememberMe
        this.saveSession(this.user, this.token, this.expiresAt, rememberMe);

        if (browser) {
          if (rememberMe) {
            localStorage.setItem(
              "pos_remember_login",
              JSON.stringify({
                login: loginInput,
                password: passwordInput,
                rememberMe: true,
                name: this.user?.name,
                role: this.user?.role,
                branch_name: this.user?.branch_name
              })
            );
          } else {
            localStorage.removeItem("pos_remember_login");
          }
        }

        this.startIdleTimer();
        this.startSessionExpiryTimer();
        
        // Enable fullscreen mode after successful login
        if (browser && document.documentElement.requestFullscreen) {
          try {
            await document.documentElement.requestFullscreen();
          } catch (err) {
            console.warn("Fullscreen request failed:", err);
          }
        }
        
        alertSuccess("Login Berhasil", `Selamat datang kembali, ${this.user?.name}!`);
        goto("/");
        return true;
      } else {
        if (res.error) {
          const errVal = (res.error as any)?.value;
          const serverMsg = errVal?.error?.message || errVal?.message || (res.error as any)?.message;
          const isConnectionError = 
            !serverMsg || 
            String(serverMsg).toLowerCase().includes("failed to fetch") || 
            String(serverMsg).toLowerCase().includes("networkerror") ||
            (res.error as any)?.status === 0;

          if (isConnectionError) {
            alertError(
              "Gagal Terhubung ke Backend",
              `Tidak dapat menjangkau server API di (${API_URL}). Pastikan server backend sedang aktif dan konfigurasi VITE_PUBLIC_API_URL sudah sesuai.`
            );
            return false;
          }
          alertError("Login Gagal", serverMsg);
          return false;
        }

        alertError("Login Gagal", res.data?.error?.message || "Email / Username atau password salah!");
        return false;
      }
    } catch (e: any) {
      if (String(e?.message).toLowerCase().includes("fetch") || String(e?.message).toLowerCase().includes("network")) {
        alertError(
          "Koneksi Gagal",
          `Tidak dapat menghubungi server backend di (${API_URL}). Pastikan server backend sedang berjalan!`
        );
      } else {
        alertError("Terjadi Kesalahan", e.message || "Gagal menghubungi server");
      }
      return false;
    }
  }

  /**
   * Quick Login untuk demo / uji coba peran cepat (hanya berlaku pada sesi browser saat ini)
   */
  async quickLogin(role: "owner" | "admin" | "kasir", branchId?: string) {
    try {
      const res = await api.api.v1.auth["quick-login"].post({
        role,
        branchId
      });

      if (res.data?.success && res.data.data) {
        const { user, token, session } = res.data.data;
        this.user = user;
        this.token = token;
        
        // Calculate expiry based on user role
        this.expiresAt = this.calculateSessionExpiry(user.role);

        // Quick login selalu menggunakan sessionStorage (tidak disimpan permanen di localStorage)
        this.saveSession(this.user, this.token, this.expiresAt, false);
        this.startIdleTimer();
        this.startSessionExpiryTimer();

        // Enable fullscreen mode after successful quick login
        if (browser && document.documentElement.requestFullscreen) {
          try {
            await document.documentElement.requestFullscreen();
          } catch (err) {
            console.warn("Fullscreen request failed:", err);
          }
        }

        alertSuccess("Login Berhasil", `Beralih sebagai ${this.user?.name} (${role.toUpperCase()})`);
        goto("/");
        return true;
      } else {
        if (res.error) {
          alertError(
            "Gagal Terhubung ke Backend",
            `Tidak dapat menghubungi server API di (${API_URL}). Pastikan server backend sedang aktif.`
          );
          return false;
        }
        alertError("Quick Login Gagal", "Pengguna tidak ditemukan");
        return false;
      }
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message || "Gagal menghubungi server");
      return false;
    }
  }

  /**
   * Mengakhiri sesi (Logout)
   */
  async logout(quiet = false, message = "Anda telah keluar dari aplikasi.") {
    const currentToken = this.token;
    this.stopIdleTimer();
    this.stopSessionExpiryTimer();
    this.clearSession();
    this.user = null;
    this.token = null;
    this.expiresAt = null;

    if (currentToken) {
      try {
        await api.api.v1.auth.logout.post({
          headers: {
            authorization: `Bearer ${currentToken}`
          }
        });
      } catch (e) {
        // Abaikan error jaringan saat logout
      }
    }

    if (!quiet) {
      alertSuccess("Logout Berhasil", message);
    }
    goto("/login");
  }

  updateProfile(partial: Partial<User>) {
    if (this.user) {
      this.user = { ...this.user, ...partial };
      if (this.token && this.expiresAt) {
        const isRemember = localStorage.getItem("pos_session_remember") === "true";
        this.saveSession(this.user, this.token, this.expiresAt, isRemember);
      }
    }
  }

  // ==========================================
  // FITUR KEAMANAN: TIMEOUT INAKTIVITAS KASIR
  // ==========================================

  private startIdleTimer() {
    if (!browser) return;
    this.stopIdleTimer();

    const reset = () => {
      if (this.idleTimer) clearTimeout(this.idleTimer);
      if (this.isAuthenticated) {
        this.idleTimer = setTimeout(() => {
          this.handleIdleTimeout();
        }, IDLE_TIMEOUT_MS);
      }
    };

    if (!this.idleListenersAttached) {
      const events = ["mousedown", "keydown", "touchstart", "scroll"];
      events.forEach((evt) => {
        window.addEventListener(evt, reset, { passive: true });
      });
      this.idleListenersAttached = true;
    }

    reset();
  }

  private stopIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private handleIdleTimeout() {
    if (!this.isAuthenticated) return;
    console.warn("Sesi otomatis ditutup karena tidak ada aktivitas.");
    this.logout(
      false, 
      "Sesi Anda telah ditutup otomatis demi keamanan toko karena tidak ada aktivitas selama 30 menit."
    );
  }
}

export const auth = new AuthStore();
