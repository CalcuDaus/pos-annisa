import fs from "node:fs";
import path from "node:path";
import { getDb } from "../server/src/config/db";
import { hashPassword, isPasswordHashed } from "../server/src/config/password";

interface LocalBranch {
  id: string;
  name: string;
  code?: string;
  address?: string;
  phone?: string;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

interface LocalUser {
  id: string;
  name: string;
  email: string;
  username?: string;
  password?: string;
  role: string;
  branch_id?: string;
  avatar_url?: string | null;
  created_at?: string;
  updated_at?: string;
}

function readJsonIfExists<T>(relPath: string): T | null {
  const fullPath = path.resolve(process.cwd(), relPath);
  if (!fs.existsSync(fullPath)) return null;
  return JSON.parse(fs.readFileSync(fullPath, "utf8")) as T;
}

export async function migrateLocalJsonToDb(): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();

  // 1. Branches
  const branches = readJsonIfExists<LocalBranch[]>("server/src/data/branches.json");
  if (branches && branches.length > 0) {
    for (const br of branches) {
      await db.execute({
        sql: `INSERT INTO branches (id, name, code, address, phone, is_active, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (id) DO UPDATE SET
                name = excluded.name,
                code = excluded.code,
                address = excluded.address,
                phone = excluded.phone,
                is_active = excluded.is_active,
                updated_at = excluded.updated_at`,
        args: [
          br.id,
          br.name,
          br.code || br.id.toUpperCase(),
          br.address || "",
          br.phone || "",
          br.is_active === false ? 0 : 1,
          br.created_at || now,
          br.updated_at || now,
        ],
      });
    }
    console.log(`[OK] Migrasi ${branches.length} cabang dari branches.json`);
  }

  // 2. Users (hash plaintext passwords with scrypt)
  const users = readJsonIfExists<LocalUser[]>("server/src/data/users.json");
  if (users && users.length > 0) {
    // Remove auto-seeded placeholder emails that don't exist in local real users to avoid clutter
    const localIds = new Set(users.map((u) => u.id));
    const existingUsers = await db.execute("SELECT id, email FROM users");
    for (const row of existingUsers.rows) {
      const id = String(row.id);
      const email = String(row.email);
      if (email.endsWith("@annisa.com") && !localIds.has(id)) {
        await db.execute({ sql: "DELETE FROM users WHERE id = ?", args: [id] });
      }
    }

    for (const u of users) {
      const role = u.role === "owner" || u.role === "admin" || u.role === "kasir" ? u.role : "kasir";
      const rawPassword = u.password || "password123";
      const passwordHash = isPasswordHashed(rawPassword) ? rawPassword : hashPassword(rawPassword);
      const email = u.email.trim().toLowerCase();
      const username = (u.username || email.split("@")[0]).trim();

      await db.execute({
        sql: `INSERT INTO users (id, name, email, username, password_hash, role, branch_id, avatar_url, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (id) DO UPDATE SET
                name = excluded.name,
                email = excluded.email,
                username = excluded.username,
                password_hash = excluded.password_hash,
                role = excluded.role,
                branch_id = excluded.branch_id,
                avatar_url = excluded.avatar_url,
                updated_at = excluded.updated_at`,
        args: [
          u.id,
          u.name,
          email,
          username,
          passwordHash,
          role,
          u.branch_id || (role === "owner" ? "all" : "cabang-1"),
          u.avatar_url ?? null,
          u.created_at || now,
          u.updated_at || now,
        ],
      });
    }
    console.log(`[OK] Migrasi ${users.length} pengguna dari users.json (password di-hash dengan scrypt)`);
  }

  // 3. Account-branch mappings
  const accountBranches = readJsonIfExists<Record<string, string>>("server/src/data/account-branches.json");
  if (accountBranches) {
    let applied = 0;
    for (const [accIdStr, branchId] of Object.entries(accountBranches)) {
      const accId = Number(accIdStr);
      if (!Number.isFinite(accId)) continue;
      const res = await db.execute({
        sql: "UPDATE accounts SET branch_id = ?, updated_at = ? WHERE id = ?",
        args: [branchId, now, accId],
      });
      if ((res.rowsAffected ?? 0) > 0) applied += 1;
    }
    console.log(`[OK] Sinkronisasi ${applied} mapping cabang rekening dari account-branches.json`);
  }

  // 4. Branch stocks
  const branchStocks = readJsonIfExists<Record<string, Record<string, number>>>("server/src/data/branch-stocks.json");
  if (branchStocks) {
    let applied = 0;
    for (const [prodIdStr, perBranch] of Object.entries(branchStocks)) {
      const prodId = Number(prodIdStr);
      if (!Number.isFinite(prodId)) continue;
      const prodExists = await db.execute({ sql: "SELECT id FROM products WHERE id = ? LIMIT 1", args: [prodId] });
      if (!prodExists.rows[0]) continue;

      for (const [branchId, stockVal] of Object.entries(perBranch)) {
        await db.execute({
          sql: `INSERT INTO branch_stocks (product_id, branch_id, stock, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT (product_id, branch_id)
                DO UPDATE SET stock = excluded.stock, updated_at = excluded.updated_at`,
          args: [prodId, branchId, Math.max(0, Math.floor(Number(stockVal) || 0)), now],
        });
        applied += 1;
      }
    }
    console.log(`[OK] Sinkronisasi ${applied} entri stok cabang dari branch-stocks.json`);
  }
}

if (import.meta.main) {
  migrateLocalJsonToDb()
    .then(() => {
      console.log("Selesai migrasi file JSON lokal ke database!");
    })
    .catch((err) => {
      console.error("Gagal migrasi JSON lokal:", err);
      process.exit(1);
    });
}
