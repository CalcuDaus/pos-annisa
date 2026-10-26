import { treaty } from "@elysiajs/eden";
import type { App } from "../../server/src";

const apiUrl = import.meta.env.VITE_PUBLIC_API_URL || "http://localhost:3001";
export const api = treaty<App>(apiUrl);
