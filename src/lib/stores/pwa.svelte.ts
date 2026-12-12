// Global Reactive PWA Install Store (works for all roles across all routes)
let deferredPrompt = $state<any>(null);
let isInstalled = $state(false);
let isIos = $state(false);
let isAndroid = $state(false);
let initialized = false;

function checkStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    Boolean((window.navigator as any).standalone)
  );
}

function syncFromWindow() {
  if (typeof window === "undefined") return;
  const win = window as any;
  if (win.__deferredPwaPrompt && !deferredPrompt) {
    deferredPrompt = win.__deferredPwaPrompt;
  }
  if (checkStandalone()) {
    isInstalled = true;
  }
}

export const pwa = {
  get canPrompt() {
    return Boolean(deferredPrompt) && !isInstalled;
  },
  get isInstalled() {
    return isInstalled;
  },
  get isIos() {
    return isIos;
  },
  get isAndroid() {
    return isAndroid;
  },

  init() {
    if (typeof window === "undefined") return;
    syncFromWindow();

    if (initialized) return;
    initialized = true;

    const ua = window.navigator.userAgent || "";
    isIos = /iPad|iPhone|iPod/i.test(ua) || (ua.includes("Mac") && "ontouchend" in document);
    isAndroid = /Android/i.test(ua);
    isInstalled = checkStandalone();

    const onPromptReady = () => syncFromWindow();
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      (window as any).__deferredPwaPrompt = e;
      deferredPrompt = e;
    };
    const onInstalled = () => {
      isInstalled = true;
      deferredPrompt = null;
      (window as any).__deferredPwaPrompt = null;
    };

    window.addEventListener("pwa:prompt-ready", onPromptReady);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("pwa:installed", onInstalled);
    window.addEventListener("appinstalled", onInstalled);

    try {
      window.matchMedia("(display-mode: standalone)").addEventListener("change", (ev) => {
        if (ev.matches) isInstalled = true;
      });
    } catch {
      // Older Safari fallback
    }
  },

  async triggerInstall(): Promise<"accepted" | "dismissed" | "ios-guide" | "manual-guide" | "already-installed"> {
    syncFromWindow();
    if (isInstalled) return "already-installed";

    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        deferredPrompt = null;
        if (typeof window !== "undefined") {
          (window as any).__deferredPwaPrompt = null;
        }
        if (choice?.outcome === "accepted") {
          isInstalled = true;
          return "accepted";
        }
        return "dismissed";
      } catch {
        return isIos ? "ios-guide" : "manual-guide";
      }
    }

    return isIos ? "ios-guide" : "manual-guide";
  },
};
