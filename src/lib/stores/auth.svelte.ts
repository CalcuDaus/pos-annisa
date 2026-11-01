import { browser } from "$app/environment";
import { goto } from "$app/navigation";
import { api } from "$lib/api";
import { alertSuccess, alertError } from "$lib/swal";

export interface User {
  id: string;
  name: string;
  email: string;
  username: string;
  role: "owner" | "admin" | "kasir";
  branch_id: string; // 'all' for owner, or 'cabang-1', 'cabang-2'
  branch_name: string;
  avatar_url?: string;
}

class AuthStore {
  user = $state<User | null>(null);
  token = $state<string | null>(null);
  isInitialized = $state(false);

  isOwner = $derived(this.user?.role === "owner");
  isAdmin = $derived(this.user?.role === "admin");
  isKasir = $derived(this.user?.role === "kasir");
  isAuthenticated = $derived(Boolean(this.user));

  init() {
    if (!browser || this.isInitialized) return;
    try {
      const storedUser = localStorage.getItem("pos_auth_user");
      const storedToken = localStorage.getItem("pos_auth_token");
      if (storedUser && storedToken) {
        this.user = JSON.parse(storedUser);
        this.token = storedToken;
      } else {
        this.user = null;
        this.token = null;
      }
    } catch (e) {
      console.error("Gagal membaca auth storage:", e);
      this.user = null;
      this.token = null;
    } finally {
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

  async login(loginInput: string, passwordInput: string, rememberMe = true) {
    try {
      const res = await api.api.v1.auth.login.post({
        login: loginInput,
        password: passwordInput,
      });

      if (res.data?.success && res.data.data) {
        this.user = res.data.data.user;
        this.token = res.data.data.token;
        if (browser) {
          localStorage.setItem("pos_auth_user", JSON.stringify(this.user));
          localStorage.setItem("pos_auth_token", this.token || "");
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
        alertSuccess("Login Berhasil", `Selamat datang kembali, ${this.user?.name}!`);
        goto("/");
        return true;
      } else {
        alertError("Login Gagal", res.data?.error?.message || "Kredensial tidak valid");
        return false;
      }
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message || "Gagal menghubungi server");
      return false;
    }
  }

  async quickLogin(role: "owner" | "admin" | "kasir", branchId?: string) {
    try {
      const res = await api.api.v1.auth["quick-login"].post({
        role,
        branchId
      });

      if (res.data?.success && res.data.data) {
        this.user = res.data.data.user;
        this.token = res.data.data.token;
        if (browser) {
          localStorage.setItem("pos_auth_user", JSON.stringify(this.user));
          localStorage.setItem("pos_auth_token", this.token || "");
        }
        alertSuccess("Login Berhasil", `Beralih sebagai ${this.user?.name} (${role.toUpperCase()})`);
        goto("/");
        return true;
      } else {
        alertError("Quick Login Gagal", "Pengguna tidak ditemukan");
        return false;
      }
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message);
      return false;
    }
  }

  logout() {
    this.user = null;
    this.token = null;
    if (browser) {
      localStorage.removeItem("pos_auth_user");
      localStorage.removeItem("pos_auth_token");
    }
    alertSuccess("Logout", "Anda telah keluar dari aplikasi.");
    goto("/login");
  }

  updateProfile(partial: Partial<User>) {
    if (this.user) {
      this.user = { ...this.user, ...partial };
      if (browser) {
        localStorage.setItem("pos_auth_user", JSON.stringify(this.user));
      }
    }
  }
}

export const auth = new AuthStore();
