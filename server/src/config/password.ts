import crypto from "node:crypto";

const HASH_PREFIX = "scrypt$";
const KEY_LENGTH = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

/**
 * Hash password using Node.js native scrypt with a random 16-byte salt.
 * Works identically on Vercel Serverless (Node.js) and Bun without native C++ addons.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, KEY_LENGTH, SCRYPT_PARAMS).toString("hex");
  return `${HASH_PREFIX}${salt}$${derived}`;
}

export function isPasswordHashed(stored: string): boolean {
  return stored.startsWith(HASH_PREFIX) && stored.split("$").length === 3;
}

/**
 * Verify password against a stored scrypt hash using timing-safe comparison.
 * Also supports graceful migration if a legacy plaintext password is encountered.
 */
export function verifyPassword(password: string, stored: string): { valid: boolean; needsRehash: boolean } {
  if (!stored) {
    return { valid: false, needsRehash: false };
  }

  if (!isPasswordHashed(stored)) {
    const a = Buffer.from(password, "utf8");
    const b = Buffer.from(stored, "utf8");
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    return { valid, needsRehash: valid };
  }

  const parts = stored.split("$");
  const salt = parts[1];
  const storedHex = parts[2];
  if (!salt || !storedHex) {
    return { valid: false, needsRehash: false };
  }

  const derived = crypto.scryptSync(password, salt, KEY_LENGTH, SCRYPT_PARAMS);
  const storedBuf = Buffer.from(storedHex, "hex");
  if (derived.length !== storedBuf.length) {
    return { valid: false, needsRehash: false };
  }

  return {
    valid: crypto.timingSafeEqual(derived, storedBuf),
    needsRehash: false,
  };
}
