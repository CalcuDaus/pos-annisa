import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const SESSIONS_FILE = path.resolve(process.cwd(), "server/src/data/sessions.json");

export interface SessionData {
  token: string;
  userId: string;
  rememberMe: boolean;
  createdAt: number;
  expiresAt: number;
  lastActiveAt: number;
}

// In-memory cache for fast lookups
const sessionsMap = new Map<string, SessionData>();

function loadSessions(): void {
  try {
    if (fs.existsSync(SESSIONS_FILE)) {
      const raw = fs.readFileSync(SESSIONS_FILE, "utf-8");
      const list: SessionData[] = JSON.parse(raw);
      const now = Date.now();
      sessionsMap.clear();
      for (const sess of list) {
        if (sess.expiresAt > now) {
          sessionsMap.set(sess.token, sess);
        }
      }
    }
  } catch (e) {
    console.error("Gagal membaca sessions.json:", e);
  }
}

function persistSessions(): void {
  try {
    fs.mkdirSync(path.dirname(SESSIONS_FILE), { recursive: true });
    const list = Array.from(sessionsMap.values());
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify(list, null, 2), "utf-8");
  } catch (e) {
    console.error("Gagal menyimpan sessions.json:", e);
  }
}

// Initialize sessions on load
loadSessions();

// Session durations
const NORMAL_SESSION_DURATION = 12 * 60 * 60 * 1000; // 12 jam (Shift kerja kasir)
const REMEMBER_SESSION_DURATION = 30 * 24 * 60 * 60 * 1000; // 30 hari

/**
 * Buat sesi baru untuk pengguna yang berhasil login
 */
export function createSession(userId: string, rememberMe = false): SessionData {
  const now = Date.now();
  const randomPart = crypto.randomBytes(24).toString("hex");
  const token = `sess_${userId}_${randomPart}_${now.toString(36)}`;
  const expiresAt = now + (rememberMe ? REMEMBER_SESSION_DURATION : NORMAL_SESSION_DURATION);

  const session: SessionData = {
    token,
    userId,
    rememberMe,
    createdAt: now,
    expiresAt,
    lastActiveAt: now,
  };

  sessionsMap.set(token, session);
  persistSessions();
  return session;
}

/**
 * Validasi dan ambil data sesi berdasarkan token
 */
export function getSession(token?: string | null): SessionData | null {
  if (!token) return null;
  const cleanToken = token.startsWith("Bearer ") ? token.slice(7).trim() : token.trim();
  if (!cleanToken) return null;

  const session = sessionsMap.get(cleanToken);
  if (!session) return null;

  const now = Date.now();
  if (now > session.expiresAt) {
    // Sesi sudah kedaluwarsa
    sessionsMap.delete(cleanToken);
    persistSessions();
    return null;
  }

  // Perbarui waktu aktivitas terakhir
  session.lastActiveAt = now;
  return session;
}

/**
 * Hapus sesi (Logout)
 */
export function destroySession(token?: string | null): boolean {
  if (!token) return false;
  const cleanToken = token.startsWith("Bearer ") ? token.slice(7).trim() : token.trim();
  if (!cleanToken) return false;

  const existed = sessionsMap.delete(cleanToken);
  if (existed) {
    persistSessions();
  }
  return existed;
}

/**
 * Hapus seluruh sesi milik pengguna tertentu (misal jika di-revoke)
 */
export function destroyUserSessions(userId: string): number {
  let count = 0;
  for (const [token, sess] of sessionsMap.entries()) {
    if (sess.userId === userId) {
      sessionsMap.delete(token);
      count++;
    }
  }
  if (count > 0) {
    persistSessions();
  }
  return count;
}

/**
 * Bersihkan sesi yang sudah kadaluarsa secara berkala
 */
export function cleanExpiredSessions(): number {
  const now = Date.now();
  let cleaned = 0;
  for (const [token, sess] of sessionsMap.entries()) {
    if (now > sess.expiresAt) {
      sessionsMap.delete(token);
      cleaned++;
    }
  }
  if (cleaned > 0) {
    persistSessions();
  }
  return cleaned;
}

// Jadwalkan pembersihan otomatis tiap 30 menit
setInterval(cleanExpiredSessions, 30 * 60 * 1000);

