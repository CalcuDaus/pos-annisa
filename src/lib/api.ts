import { treaty } from "@elysiajs/eden";
import type { App } from "../../server/src";

export const API_URL = 
  import.meta.env.VITE_PUBLIC_API_URL || 
  import.meta.env.PUBLIC_API_URL || 
  "http://localhost:3001";

export const api = treaty<App>(API_URL);

