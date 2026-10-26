class ThemeStore {
  current = $state<"dark" | "light">("dark");

  init() {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("pos_theme") as "dark" | "light" | null;
      if (saved) {
        this.setTheme(saved);
      } else {
        const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        this.setTheme(prefersDark ? "dark" : "light");
      }
    }
  }

  toggle() {
    this.setTheme(this.current === "dark" ? "light" : "dark");
  }

  setTheme(t: "dark" | "light") {
    this.current = t;
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", t);
      localStorage.setItem("pos_theme", t);
    }
  }
}

export const theme = new ThemeStore();
