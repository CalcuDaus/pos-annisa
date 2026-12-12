import crypto from "node:crypto";
import { getDb, toBool, toNum, toStr } from "../../config/db";
import type { SessionRecord } from "../../types/models";

export type SessionData = SessionRecord;

// Session durations
const NORMAL_SESSION_DURATION = 12 * 60 * 60 * 1000; // 12 jam (Shift kerja kasir)
const REMEMBER_SESSION_DURATION = 30 * 24 * 60 * 60 * 1000; // 30 hari
const TOUCH_INTERVAL_MS = 5 * 60 * 1000; // Update last_active_at max every 5 mins

function extractToken(token?: string | null): string {
  if (!token) return "";
  return token.startsWith("Bearer ") ? token.slice(7).trim() : token.trim();
}

/**
 * Buat sesi baru di database Turso untuk pengguna yang berhasil login
 */
export async function createSession(userId: string, rememberMe = false): Promise<SessionRecord> {
  const db = await getDb();
  const now = Date.now();
  const randomPart = crypto.randomBytes(24).toString("hex");
  const token = `sess_${userId}_${randomPart}_${now.toString(36)}`;
  const expiresAt = now + (rememberMe ? REMEMBER_SESSION_DURATION : NORMAL_SESSION_DURATION);

  await db.batch(
    [
      {
        sql: "DELETE FROM sessions WHERE expires_at <= ?",
        args: [now],
      },
      {
        sql: `INSERT INTO sessions (token, user_id, remember_me, created_at, expires_at, last_active_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [token, userId, rememberMe ? 1 : 0, now, expiresAt, now],
      },
    ],
    "write"
  );

  return {
    token,
    userId,
    rememberMe,
    createdAt: now,
    expiresAt,
    lastActiveAt: now,
  };
}

/**
 * Validasi dan ambil data sesi dari Turso berdasarkan Bearer token
 */
export async function getSession(token?: string | null): Promise<SessionRecord | null> {
  const cleanToken = extractToken(token);
  if (!cleanToken) return null;

  const db = await getDb();
  const res = await db.execute({
    sql: "SELECT token, user_id, remember_me, created_at, expires_at, last_active_at FROM sessions WHERE token = ? LIMIT 1",
    args: [cleanToken],
  });

  const row = res.rows[0];
  if (!row) return null;

  const expiresAt = toNum(row.expires_at);
  const now = Date.now();

  if (now > expiresAt) {
    await db.execute({
      sql: "DELETE FROM sessions WHERE token = ?",
      args: [cleanToken],
    });
    return null;
  }

  const lastActiveAt = toNum(row.last_active_at);
  if (now - lastActiveAt > TOUCH_INTERVAL_MS) {
    await db
      .execute({
        sql: "UPDATE sessions SET last_active_at = ? WHERE token = ?",
        args: [now, cleanToken],
      })
      .catch(() => {
        // Non-critical activity timestamp update
      });
  }

  return {
    token: toStr(row.token),
    userId: toStr(row.user_id),
    rememberMe: toBool(row.remember_me),
    createdAt: toNum(row.created_at),
    expiresAt,
    lastActiveAt: now,
  };
}

/**
 * Hapus sesi (Logout)
 */
export async function destroySession(token?: string | null): Promise<boolean> {
  const cleanToken = extractToken(token);
  if (!cleanToken) return false;

  const db = await getDb();
  const res = await db.execute({
    sql: "DELETE FROM sessions WHERE token = ?",
    args: [cleanToken],
  });
  return (res.rowsAffected ?? 0) > 0;
}

/**
 * Hapus seluruh sesi milik pengguna tertentu
 */
export async function destroyUserSessions(userId: string): Promise<number> {
  const db = await getDb();
  const res = await db.execute({
    sql: "DELETE FROM sessions WHERE user_id = ?",
    args: [userId],
  });
  return res.rowsAffected ?? 0;
}

/**
 * Bersihkan seluruh sesi yang sudah kedaluwarsa
 */
export async function cleanExpiredSessions(): Promise<number> {
  const db = await getDb();
  const res = await db.execute({
    sql: "DELETE FROM sessions WHERE expires_at <= ?",
    args: [Date.now()],
  });
  return res.rowsAffected ?? 0;
}
