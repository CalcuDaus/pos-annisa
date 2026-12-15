import { createClient as createHttpClient, type Client, type InStatement } from "@libsql/client/http";
import fs from "node:fs";
import path from "node:path";
import { hashPassword } from "./password";

const DEFAULT_LOCAL_DB_URL = "file:./pos-annisa.db";

let envLoaded = false;

function loadLocalEnvIfPresent(): void {
  if (envLoaded) return;
  envLoaded = true;

  // On Vercel / production platforms, env vars are already injected by the runtime
  if (process.env.VERCEL || process.env.TURSO_DATABASE_URL) return;

  try {
    const rootEnv = path.resolve(process.cwd(), ".env");
    if (!fs.existsSync(rootEnv)) return;

    const content = fs.readFileSync(rootEnv, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
      if (key && val && !process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore read errors in serverless environments without filesystem .env
  }
}

export function getDatabaseConfig(): { url: string; authToken?: string; isRemote: boolean } {
  loadLocalEnvIfPresent();

  const rawUrl = (process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL || "").trim();
  const authToken = (process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN || "").trim() || undefined;

  if (rawUrl) {
    const isRemote =
      rawUrl.startsWith("libsql://") ||
      rawUrl.startsWith("https://") ||
      rawUrl.startsWith("http://") ||
      rawUrl.startsWith("wss://") ||
      rawUrl.startsWith("ws://");
    return { url: rawUrl, authToken, isRemote };
  }

  // On Vercel/production without TURSO_DATABASE_URL, do not fall back to ephemeral file DB
  if (process.env.VERCEL || process.env.NODE_ENV === "production") {
    return { url: "", authToken: undefined, isRemote: true };
  }

  // In local development, allow seamless local SQLite file fallback
  return { url: DEFAULT_LOCAL_DB_URL, authToken: undefined, isRemote: false };
}

export function isDbConfigured(): boolean {
  const { url } = getDatabaseConfig();
  return Boolean(url) && !url.includes("your-database-name");
}

let clientPromise: Promise<Client> | null = null;
let lastUrl = "";
let initializedPromise: Promise<void> | null = null;

async function createLibsqlClient(): Promise<Client> {
  const { url, authToken, isRemote } = getDatabaseConfig();

  if (!url || url.includes("your-database-name")) {
    throw new Error(
      "TURSO_DATABASE_URL belum dikonfigurasi. Tambahkan TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN di .env atau Vercel Environment Variables."
    );
  }

  if (isRemote) {
    // Pure HTTP/fetch client: zero native binaries, 100% compatible with Vercel Serverless & Bun
    return createHttpClient({ url, authToken });
  }

  // Local file:// SQLite client for local dev/testing (dynamically imported so Vercel never bundles native binaries)
  const localModuleName = "@libsql/client";
  const mod = await import(/* @vite-ignore */ localModuleName);
  return mod.createClient({ url, authToken });
}

export async function getRawDb(): Promise<Client> {
  const { url } = getDatabaseConfig();
  if (!clientPromise || lastUrl !== url) {
    lastUrl = url;
    initializedPromise = null;
    clientPromise = createLibsqlClient().catch((err) => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'kasir')),
    branch_id TEXT NOT NULL DEFAULT 'cabang-1',
    avatar_url TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    remember_me INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    last_active_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_name TEXT NOT NULL,
    balance REAL NOT NULL DEFAULT 0.00 CHECK (balance >= 0),
    image_url TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    branch_id TEXT NOT NULL DEFAULT 'all',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER REFERENCES categories(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    product_code TEXT NOT NULL UNIQUE,
    barcode TEXT NOT NULL UNIQUE,
    cost_price REAL NOT NULL DEFAULT 0.00,
    price REAL NOT NULL DEFAULT 0.00,
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    stock_mode TEXT NOT NULL DEFAULT 'tracked' CHECK (stock_mode IN ('tracked', 'unlimited')),
    image_url TEXT,
    description TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (price >= cost_price)
  )`,
  `CREATE TABLE IF NOT EXISTS branch_stocks (
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (product_id, branch_id)
  )`,
  `CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice TEXT NOT NULL UNIQUE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    account_id INTEGER REFERENCES accounts(id) ON DELETE RESTRICT,
    total REAL NOT NULL,
    payment REAL NOT NULL,
    change REAL NOT NULL DEFAULT 0.00,
    payment_method TEXT NOT NULL DEFAULT 'Tunai' CHECK (payment_method IN ('Tunai', 'QRIS', 'Transfer')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    cost_price REAL NOT NULL,
    price REAL NOT NULL,
    profit REAL NOT NULL,
    subtotal REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS fee_tiers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fee_type TEXT NOT NULL,
    min_amount REAL NOT NULL,
    max_amount REAL,
    fee_amount REAL NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS exchange_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference_no TEXT NOT NULL UNIQUE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('cash_to_digital', 'digital_to_cash')),
    digital_account_id INTEGER NOT NULL REFERENCES accounts(id),
    cash_account_id INTEGER NOT NULL REFERENCES accounts(id),
    principal_amount REAL NOT NULL CHECK (principal_amount > 0),
    admin_fee REAL NOT NULL DEFAULT 0.00,
    total_received REAL NOT NULL,
    fee_settlement TEXT NOT NULL DEFAULT 'add_cash',
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS account_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference_no TEXT NOT NULL UNIQUE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    from_account_id INTEGER NOT NULL REFERENCES accounts(id),
    to_account_id INTEGER NOT NULL REFERENCES accounts(id),
    amount REAL NOT NULL CHECK (amount > 0),
    transfer_fee REAL NOT NULL DEFAULT 0.00,
    total_deducted REAL NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (from_account_id <> to_account_id)
  )`,
  `CREATE TABLE IF NOT EXISTS account_mutations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    mutation_type TEXT NOT NULL CHECK (mutation_type IN ('in', 'out')),
    amount REAL NOT NULL CHECK (amount > 0),
    balance_after REAL NOT NULL,
    reference_type TEXT NOT NULL,
    reference_id INTEGER,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS incomes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL DEFAULT (date('now')),
    amount REAL NOT NULL CHECK (amount > 0),
    source_type TEXT NOT NULL,
    source_id INTEGER,
    description TEXT,
    branch_id TEXT NOT NULL DEFAULT 'all',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL DEFAULT (date('now')),
    amount REAL NOT NULL CHECK (amount >= 0),
    category TEXT NOT NULL,
    description TEXT,
    account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    branch_id TEXT NOT NULL DEFAULT 'all',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS debts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
    amount REAL NOT NULL DEFAULT 0.00,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS deposits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    amount REAL NOT NULL DEFAULT 0.00,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS inventory_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    change_type TEXT NOT NULL CHECK (change_type IN ('add', 'remove', 'sale', 'adjustment')),
    quantity INTEGER NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS ai_chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    user_id TEXT,
    branch_id TEXT NOT NULL DEFAULT 'all',
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    payload_json TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS idempotency_keys (
    key TEXT PRIMARY KEY,
    response_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS ai_training_examples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    raw_text TEXT NOT NULL,
    normalized_text TEXT NOT NULL,
    pattern_template TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'action_plan',
    actions_json TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'gemini_confirmed',
    model_used TEXT,
    verified INTEGER NOT NULL DEFAULT 1,
    voided INTEGER NOT NULL DEFAULT 0,
    hit_count INTEGER NOT NULL DEFAULT 0,
    source_message_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`,
  `CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)`,
  `CREATE INDEX IF NOT EXISTS idx_products_code ON products(product_code)`,
  `CREATE INDEX IF NOT EXISTS idx_mutations_account_created ON account_mutations(account_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_mutations_ref ON account_mutations(reference_type, reference_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_incomes_date ON incomes(date)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_product_created ON inventory_logs(product_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_chat_session_created ON ai_chat_messages(session_id, created_at ASC, id ASC)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_training_verified ON ai_training_examples(verified, voided, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_training_pattern ON ai_training_examples(pattern_template)`,
];

const CURRENT_SCHEMA_VERSION = "5";

async function ensureColumn(
  client: Client,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  await ensureColumnReturnAdded(client, table, column, definition);
}

async function ensureColumnReturnAdded(
  client: Client,
  table: string,
  column: string,
  definition: string
): Promise<boolean> {
  const info = await client.execute(`PRAGMA table_info(${table})`);
  const exists = info.rows.some((r) => String(r.name) === column);
  if (!exists) {
    await client.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    return true;
  }
  return false;
}

async function runSchemaAndBootstrap(client: Client, forceDdl = false): Promise<void> {
  if (!forceDdl) {
    const existing = await client.execute(
      "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'sessions', 'branches', 'accounts', 'app_settings', 'ai_chat_messages', 'idempotency_keys', 'ai_training_examples')"
    );
    if (Number(existing.rows[0]?.cnt ?? 0) === 8) {
      const verRes = await client.execute(
        "SELECT value FROM app_settings WHERE key = 'schema_version' LIMIT 1"
      );
      if (String(verRes.rows[0]?.value ?? "") === CURRENT_SCHEMA_VERSION) {
        return;
      }
    }
  }

  await client.execute("PRAGMA foreign_keys = ON");
  await client.batch(
    SCHEMA_STATEMENTS.map((sql): InStatement => ({ sql, args: [] })),
    "write"
  );

  // Additive column upgrades for existing Turso databases
  await ensureColumn(client, "exchange_transactions", "fee_settlement", "TEXT NOT NULL DEFAULT 'add_cash'");
  await ensureColumn(client, "expenses", "account_id", "INTEGER REFERENCES accounts(id) ON DELETE SET NULL");
  await ensureColumn(client, "expenses", "branch_id", "TEXT NOT NULL DEFAULT 'all'");
  await ensureColumn(client, "incomes", "branch_id", "TEXT NOT NULL DEFAULT 'all'");
  const addedStockMode = await ensureColumnReturnAdded(
    client,
    "products",
    "stock_mode",
    "TEXT NOT NULL DEFAULT 'tracked'"
  );

  // One-time smart migration for existing 0-stock digital/PPOB products (e.g. Diamond Free Fire, Token PLN)
  if (addedStockMode) {
    await client.execute({
      sql: `UPDATE products
            SET stock_mode = 'unlimited', updated_at = ?
            WHERE stock = 0
              AND stock_mode = 'tracked'
              AND (
                LOWER(name) LIKE '%diamond%' OR
                LOWER(name) LIKE '%free fire%' OR
                LOWER(name) LIKE '%mlbb%' OR
                LOWER(name) LIKE '%mobile legend%' OR
                LOWER(name) LIKE '%token%' OR
                LOWER(name) LIKE '%pln%' OR
                LOWER(name) LIKE '%pulsa%' OR
                LOWER(name) LIKE '%topup%' OR
                LOWER(name) LIKE '%top up%' OR
                LOWER(name) LIKE '%pubg%' OR
                LOWER(name) LIKE '%roblox%' OR
                LOWER(name) LIKE '%genshin%' OR
                LOWER(name) LIKE '%bpjs%' OR
                LOWER(name) LIKE '%pdam%'
              )`,
      args: [new Date().toISOString()],
    });
  }

  await client.execute({
    sql: "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('schema_version', ?, ?)",
    args: [CURRENT_SCHEMA_VERSION, new Date().toISOString()],
  });

  // Seed default branches if table is empty
  const branchCount = await client.execute("SELECT COUNT(*) AS cnt FROM branches");
  if (Number(branchCount.rows[0]?.cnt ?? 0) === 0) {
    const now = new Date().toISOString();
    await client.batch(
      [
        {
          sql: `INSERT OR IGNORE INTO branches (id, name, code, address, phone, is_active, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
          args: ["cabang-1", "Annisa Ponsel", "TKO-01", "Jl Putra Denai Desa Denai Kuala", "085218564268", now, now],
        },
        {
          sql: `INSERT OR IGNORE INTO branches (id, name, code, address, phone, is_active, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
          args: ["cabang-2", "Annisa Ponsel 2", "TKO-02", "Jl Binjai Bakung", "083111536065", now, now],
        },
      ],
      "write"
    );
  }

  // Seed default users with scrypt-hashed password if table is empty
  const userCount = await client.execute("SELECT COUNT(*) AS cnt FROM users");
  if (Number(userCount.rows[0]?.cnt ?? 0) === 0) {
    const now = new Date().toISOString();
    const defaultPwd = process.env.DEFAULT_SEED_PASSWORD || "password123";
    const hashed = hashPassword(defaultPwd);
    await client.batch(
      [
        {
          sql: `INSERT OR IGNORE INTO users (id, name, email, username, password_hash, role, branch_id, avatar_url, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: ["usr-owner-1", "Ibu Annisa", "owner@annisa.com", "owner", hashed, "owner", "all", null, now, now],
        },
        {
          sql: `INSERT OR IGNORE INTO users (id, name, email, username, password_hash, role, branch_id, avatar_url, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: ["usr-admin-1", "Admin Pusat", "admin@annisa.com", "admin", hashed, "admin", "cabang-1", null, now, now],
        },
        {
          sql: `INSERT OR IGNORE INTO users (id, name, email, username, password_hash, role, branch_id, avatar_url, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: ["usr-kasir-1", "Kasir Pusat", "kasir@annisa.com", "kasir", hashed, "kasir", "cabang-1", null, now, now],
        },
      ],
      "write"
    );
  }

  // Seed default exchange fee tiers if table is empty
  const feeCount = await client.execute("SELECT COUNT(*) AS cnt FROM fee_tiers");
  if (Number(feeCount.rows[0]?.cnt ?? 0) === 0) {
    await client.batch(
      [
        {
          sql: "INSERT INTO fee_tiers (fee_type, min_amount, max_amount, fee_amount, is_active) VALUES (?, ?, ?, ?, 1)",
          args: ["exchange_admin", 1, 99999.99, 2000],
        },
        {
          sql: "INSERT INTO fee_tiers (fee_type, min_amount, max_amount, fee_amount, is_active) VALUES (?, ?, ?, ?, 1)",
          args: ["exchange_admin", 100000, 499999.99, 3000],
        },
        {
          sql: "INSERT INTO fee_tiers (fee_type, min_amount, max_amount, fee_amount, is_active) VALUES (?, ?, ?, ?, 1)",
          args: ["exchange_admin", 500000, 2999999.99, 5000],
        },
        {
          sql: "INSERT INTO fee_tiers (fee_type, min_amount, max_amount, fee_amount, is_active) VALUES (?, ?, ?, ?, 1)",
          args: ["exchange_admin", 3000000, null, 10000],
        },
      ],
      "write"
    );
  }

  // Seed default general customer if empty
  const custCount = await client.execute("SELECT COUNT(*) AS cnt FROM customers");
  if (Number(custCount.rows[0]?.cnt ?? 0) === 0) {
    await client.execute({
      sql: "INSERT INTO customers (name, phone, address) VALUES (?, ?, ?)",
      args: ["Pelanggan Umum", "-", "Di Tempat"],
    });
  }
}

export async function ensureDbSchema(): Promise<void> {
  const client = await getRawDb();
  await runSchemaAndBootstrap(client, true);
  initializedPromise = Promise.resolve();
}

export async function getDb(): Promise<Client> {
  const client = await getRawDb();
  if (!initializedPromise) {
    initializedPromise = runSchemaAndBootstrap(client).catch((err) => {
      initializedPromise = null;
      throw err;
    });
  }
  await initializedPromise;
  return client;
}

export function resetDbStateForTests(): void {
  clientPromise = null;
  initializedPromise = null;
  lastUrl = "";
  envLoaded = false;
}

export async function checkDbHealth(): Promise<{
  status: string;
  connected: boolean;
  latencyMs?: number;
  driver: string;
  message: string;
  serverTime?: string;
}> {
  const start = Date.now();
  const cfg = getDatabaseConfig();
  if (!isDbConfigured()) {
    return {
      status: "unconfigured",
      connected: false,
      driver: "turso-libsql",
      message: "TURSO_DATABASE_URL belum dikonfigurasi di environment variables",
    };
  }
  try {
    const db = await getDb();
    await db.execute("SELECT 1 AS ok");
    return {
      status: "connected",
      connected: true,
      latencyMs: Date.now() - start,
      driver: cfg.isRemote ? "turso-http" : "libsql-local",
      message: cfg.isRemote
        ? "Koneksi Turso (libSQL) aktif & responsif"
        : "Koneksi SQLite lokal aktif & responsif",
      serverTime: new Date().toISOString(),
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Gagal menghubungi database Turso";
    return {
      status: "error",
      connected: false,
      latencyMs: Date.now() - start,
      driver: cfg.isRemote ? "turso-http" : "libsql-local",
      message: msg,
    };
  }
}

export function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

export function toNum(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function toNullableNum(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return toNum(value);
}

export function toStr(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return fallback;
  return String(value);
}

export function toNullableStr(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

export function formatDbError(err: unknown): { code: string; message: string } {
  if (err && typeof err === "object") {
    const rec = err as { code?: unknown; message?: unknown };
    const message = typeof rec.message === "string" ? rec.message : "Terjadi kesalahan database";
    const code = typeof rec.code === "string" ? rec.code : "DB_ERROR";
    if (message.includes("UNIQUE constraint failed")) {
      return { code: "UNIQUE_VIOLATION", message: "Data duplikat sudah ada di database" };
    }
    if (message.includes("FOREIGN KEY constraint failed")) {
      return { code: "FOREIGN_KEY_VIOLATION", message: "Data masih terhubung dengan transaksi atau referensi lain" };
    }
    if (message.includes("CHECK constraint failed")) {
      return { code: "CHECK_VIOLATION", message: "Nilai data tidak valid atau melanggar aturan batas (mis. saldo/stok negatif atau harga jual < modal)" };
    }
    return { code, message };
  }
  return { code: "DB_ERROR", message: "Terjadi kesalahan database" };
}
