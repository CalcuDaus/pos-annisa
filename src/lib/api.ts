import { treaty } from "@elysiajs/eden";
import type { App } from "../../server/src";

export const API_URL = 
  import.meta.env.VITE_PUBLIC_API_URL || 
  import.meta.env.PUBLIC_API_URL || 
  "http://localhost:3001";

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
        authorization: `Bearer ${token}`
      };
    }
    return {};
  }
});

