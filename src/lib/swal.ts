import Swal from "sweetalert2";

// Helper to get CSS variable dynamically
function getCssVar(name: string, fallback: string): string {
  if (typeof window !== "undefined" && typeof getComputedStyle !== "undefined") {
    const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (val) return val;
  }
  return fallback;
}

export const alertSuccess = (title: string, text?: string) => {
  return Swal.fire({
    icon: "success",
    title,
    text,
    timer: 2200,
    showConfirmButton: false,
    background: getCssVar("--modal-bg", "#111827"),
    color: getCssVar("--text-main", "#f1f5f9"),
    customClass: {
      popup: "neo-swal-popup",
    },
  });
};

export const alertError = (title: string, text?: string) => {
  return Swal.fire({
    icon: "error",
    title,
    text,
    confirmButtonText: "Tutup",
    background: getCssVar("--modal-bg", "#111827"),
    color: getCssVar("--text-main", "#f1f5f9"),
    confirmButtonColor: getCssVar("--primary", "#0ea5e9"),
    customClass: {
      popup: "neo-swal-popup",
      confirmButton: "neo-swal-confirm-btn",
    },
  });
};

export const alertWarning = (title: string, text?: string) => {
  return Swal.fire({
    icon: "warning",
    title,
    text,
    confirmButtonText: "Mengerti",
    background: getCssVar("--modal-bg", "#111827"),
    color: getCssVar("--text-main", "#f1f5f9"),
    confirmButtonColor: getCssVar("--primary", "#0ea5e9"),
    customClass: {
      popup: "neo-swal-popup",
      confirmButton: "neo-swal-confirm-btn",
    },
  });
};

export const confirmDialog = async (options: {
  title: string;
  text?: string;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
}): Promise<boolean> => {
  const isDanger = options.isDanger ?? true;
  const res = await Swal.fire({
    title: options.title,
    text: options.text,
    icon: isDanger ? "warning" : "question",
    showCancelButton: true,
    confirmButtonText: options.confirmText || (isDanger ? "Ya, Hapus" : "Ya, Lanjutkan"),
    cancelButtonText: options.cancelText || "Batal",
    confirmButtonColor: isDanger ? "#e11d48" : getCssVar("--primary", "#0ea5e9"),
    cancelButtonColor: getCssVar("--text-subtle", "#64748b"),
    background: getCssVar("--modal-bg", "#111827"),
    color: getCssVar("--text-main", "#f1f5f9"),
    reverseButtons: true,
    focusCancel: true,
    customClass: {
      popup: "neo-swal-popup",
      confirmButton: "neo-swal-confirm-btn",
      cancelButton: "neo-swal-cancel-btn",
    },
  });
  return res.isConfirmed;
};

export const toast = (title: string, icon: "success" | "info" | "warning" | "error" = "success") => {
  return Swal.fire({
    title,
    icon,
    toast: true,
    position: "top-end",
    showConfirmButton: false,
    timer: 2500,
    timerProgressBar: true,
    background: getCssVar("--modal-bg", "#111827"),
    color: getCssVar("--text-main", "#f1f5f9"),
    customClass: {
      popup: "neo-swal-toast",
    },
  });
};

export { Swal };
