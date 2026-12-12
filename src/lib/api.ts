import { treaty } from "@elysiajs/eden";
import type { App } from "../../server/src/app";

const configuredApiUrl = (
  import.meta.env.VITE_PUBLIC_API_URL ||
  import.meta.env.PUBLIC_API_URL ||
  ""
).replace(/\/$/, "");

/**
 * Default to same-origin (SvelteKit integrated API routes on Vercel & local dev).
 * Set VITE_PUBLIC_API_URL only if pointing to an external standalone backend.
 */
export const API_URL =
  configuredApiUrl ||
  (typeof window !== "undefined" ? window.location.origin : "http://localhost:5173");

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return (
    sessionStorage.getItem("pos_session_token") ||
    localStorage.getItem("pos_session_token") ||
    sessionStorage.getItem("pos_auth_token") ||
    localStorage.getItem("pos_auth_token")
  );
}

export const api = treaty<App>(API_URL, {
  headers: () => {
    const token = getStoredToken();
    if (token) {
      return {
        authorization: `Bearer ${token}`,
      };
    }
    return {};
  },
});
