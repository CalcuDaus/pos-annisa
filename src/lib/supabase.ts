import { createClient } from "@supabase/supabase-js";

const supabaseUrl = 
  import.meta.env.VITE_PUBLIC_SUPABASE_URL || 
  import.meta.env.PUBLIC_SUPABASE_URL || 
  "https://ujggsialuyogqmwifbfe.supabase.co";

const supabaseAnonKey = 
  import.meta.env.VITE_PUBLIC_SUPABASE_ANON_KEY || 
  import.meta.env.PUBLIC_SUPABASE_ANON_KEY || 
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVqZ2dzaWFsdXlvZ3Ftd2lmYmZlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI4NTc2NTIsImV4cCI6MjEwODQzMzY1Mn0.R6DQ5dqFminEBCYHcZz8Xikmdiw4ZV7mL3_azDyWXJI";

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export async function testClientSupabaseConnection() {
  const start = Date.now();
  try {
    const { data, error } = await supabase.from("accounts").select("id").limit(1);
    const latencyMs = Date.now() - start;
    if (error) {
      return { ok: false, message: error.message, latencyMs };
    }
    return { ok: true, message: "Koneksi Supabase aktif", latencyMs, count: data?.length ?? 0 };
  } catch (err: any) {
    return { ok: false, message: err.message || "Gagal terkoneksi ke Supabase", latencyMs: Date.now() - start };
  }
}
