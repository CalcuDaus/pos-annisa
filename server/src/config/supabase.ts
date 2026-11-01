import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

function readEnv() {
  // Read root .env file
  const rootEnv = path.resolve(process.cwd(), ".env");
  const fallbackEnv = "M:\\DATA\\Project JS\\pos-annisa\\.env";
  const targetEnv = fs.existsSync(rootEnv) ? rootEnv : (fs.existsSync(fallbackEnv) ? fallbackEnv : null);

  if (targetEnv) {
    try {
      const content = fs.readFileSync(targetEnv, "utf8");
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const idx = trimmed.indexOf("=");
        if (idx !== -1) {
          const key = trimmed.slice(0, idx).trim();
          const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
          if (key && val) {
            process.env[key] = val;
          }
        }
      }
    } catch (e) {
      console.error("Gagal membaca .env:", e);
    }
  }
}

// Initial read
readEnv();

function getCredentials() {
  readEnv();
  const url = process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL || process.env.VITE_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_PUBLIC_SUPABASE_ANON_KEY || "";
  return { url, key };
}

export const isSupabaseConfigured = () => {
  const { url, key } = getCredentials();
  return (
    Boolean(url) &&
    Boolean(key) &&
    url !== "https://placeholder.supabase.co" &&
    key !== "placeholder-key" &&
    !url.includes("your-project-id")
  );
};

let clientInstance: any = null;
let lastUsedKey = "";

export function getSupabaseClient() {
  const { url, key } = getCredentials();
  if (!clientInstance || lastUsedKey !== key) {
    clientInstance = createClient(
      url || "https://placeholder.supabase.co",
      key || "placeholder-key",
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );
    lastUsedKey = key;
    console.log(`[Supabase Client] Terhubung ke: ${url}`);
  }
  return clientInstance;
}

// Proxy wrapper so any call to supabase.from() automatically uses active credentials
export const supabase: any = new Proxy({} as any, {
  get(_target, prop) {
    const client = getSupabaseClient();
    const value = client[prop];
    if (typeof value === "function") {
      return value.bind(client);
    }
    return value;
  },
});
