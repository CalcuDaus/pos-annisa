import { api } from "$lib/api";
import { auth } from "./auth.svelte";
import { alertSuccess, alertError } from "$lib/swal";

const browser = typeof window !== "undefined";

export interface Branch {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  is_active: boolean;
  created_at: string;
}

class BranchStore {
  branches = $state<Branch[]>([
    { id: "cabang-1", name: "Toko 1 (Pusat)", code: "TKO-01", address: "Jl. Ahmad Yani No. 12, Pusat", phone: "0812-3456-7890", is_active: true, created_at: "" },
    { id: "cabang-2", name: "Toko 2 (Cabang)", code: "TKO-02", address: "Jl. Sudirman No. 45, Cabang Timur", phone: "0812-9876-5432", is_active: true, created_at: "" }
  ]);
  
  selectedBranchId = $state<string>("all");
  isLoading = $state(false);

  // Active branch ID resolved based on user role
  activeBranchId = $derived.by(() => {
    if (!auth.user) return "cabang-1";
    if (auth.isOwner) {
      return this.selectedBranchId; // Owner can view 'all' or specific branch
    }
    // Admin or Kasir are bound to their assigned branch
    return auth.user.branch_id || "cabang-1";
  });

  activeBranchName = $derived.by(() => {
    if (this.activeBranchId === "all") return "Semua Cabang (Konsolidasi)";
    const b = this.branches.find(item => item.id === this.activeBranchId);
    return b ? b.name : "Toko Annisa";
  });

  init() {
    if (browser) {
      const stored = localStorage.getItem("pos_selected_branch");
      if (stored) {
        this.selectedBranchId = stored;
      }
    }
    this.loadBranches();
  }

  async loadBranches() {
    this.isLoading = true;
    try {
      const res = await api.api.v1.branches.get();
      if (res.data?.success && res.data.data) {
        this.branches = res.data.data;
      }
    } catch (e) {
      console.error("Gagal muat data cabang:", e);
    } finally {
      this.isLoading = false;
    }
  }

  switchBranch(branchId: string) {
    if (!auth.isOwner && branchId !== auth.user?.branch_id) {
      alertError("Akses Terbatas", "Hanya Owner yang dapat berganti cabang secara bebas.");
      return;
    }
    this.selectedBranchId = branchId;
    if (browser) {
      localStorage.setItem("pos_selected_branch", branchId);
    }
  }

  async updateBranch(id: string, payload: Partial<Branch>) {
    try {
      const res = await api.api.v1.branches({ id }).put(payload);
      if (res.data?.success) {
        alertSuccess("Cabang Diperbarui", "Data cabang berhasil disimpan.");
        await this.loadBranches();
        return true;
      } else {
        alertError("Gagal Update", res.data?.error?.message || "Gagal memperbarui cabang");
        return false;
      }
    } catch (e: any) {
      alertError("Terjadi Kesalahan", e.message);
      return false;
    }
  }
}

export const branch = new BranchStore();
