import { getDb, getDatabaseConfig } from "../server/src/config/db";
import { migrateLocalJsonToDb } from "./migrate-local-json";

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
const SUPABASE_KEY = (
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  ""
).trim();

async function fetchSupabaseTable(table: string): Promise<Record<string, unknown>[]> {
  const pageSize = 1000;
  let offset = 0;
  const allRows: Record<string, unknown>[] = [];

  while (true) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*&order=id.asc`, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Range: `${offset}-${offset + pageSize - 1}`,
      },
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Gagal fetch tabel Supabase "${table}" (${res.status}): ${body}`);
    }

    const batch = (await res.json()) as Record<string, unknown>[];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  return allRows;
}

async function main() {
  if (!SUPABASE_URL || !SUPABASE_KEY || SUPABASE_URL.includes("your-project-id")) {
    console.error("SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY harus tersedia di .env untuk migrasi data lama.");
    process.exit(1);
  }

  const cfg = getDatabaseConfig();
  console.log(`Migrasi data Supabase (${SUPABASE_URL}) -> Turso/libSQL (${cfg.url})...`);

  const db = await getDb();

  // Disable FK temporarily during bulk id-preserving import
  await db.execute("PRAGMA foreign_keys = OFF");

  const tableColumnMap: Array<{ table: string; columns: string[]; boolCols?: string[] }> = [
    { table: "categories", columns: ["id", "name", "created_at"] },
    {
      table: "accounts",
      columns: ["id", "account_name", "balance", "image_url", "is_active", "created_at", "updated_at"],
      boolCols: ["is_active"],
    },
    { table: "customers", columns: ["id", "name", "phone", "email", "address", "created_at", "updated_at"] },
    {
      table: "products",
      columns: [
        "id",
        "category_id",
        "name",
        "product_code",
        "barcode",
        "cost_price",
        "price",
        "stock",
        "image_url",
        "description",
        "created_at",
        "updated_at",
      ],
    },
    {
      table: "fee_tiers",
      columns: ["id", "fee_type", "min_amount", "max_amount", "fee_amount", "is_active", "created_at"],
      boolCols: ["is_active"],
    },
    {
      table: "sales",
      columns: ["id", "invoice", "customer_id", "account_id", "total", "payment", "change", "payment_method", "created_at"],
    },
    {
      table: "sale_items",
      columns: ["id", "sale_id", "product_id", "quantity", "cost_price", "price", "profit", "subtotal", "created_at"],
    },
    {
      table: "exchange_transactions",
      columns: [
        "id",
        "reference_no",
        "customer_id",
        "type",
        "digital_account_id",
        "cash_account_id",
        "principal_amount",
        "admin_fee",
        "total_received",
        "note",
        "created_at",
      ],
    },
    {
      table: "account_transfers",
      columns: [
        "id",
        "reference_no",
        "from_account_id",
        "to_account_id",
        "amount",
        "transfer_fee",
        "total_deducted",
        "note",
        "created_at",
      ],
    },
    {
      table: "account_mutations",
      columns: ["id", "account_id", "mutation_type", "amount", "balance_after", "reference_type", "reference_id", "note", "created_at"],
    },
    { table: "incomes", columns: ["id", "date", "amount", "source_type", "source_id", "description", "created_at"] },
    { table: "expenses", columns: ["id", "date", "amount", "category", "description", "created_at"] },
    { table: "debts", columns: ["id", "customer_id", "sale_id", "amount", "note", "created_at", "updated_at"] },
    { table: "deposits", columns: ["id", "customer_id", "amount", "note", "created_at", "updated_at"] },
    { table: "inventory_logs", columns: ["id", "product_id", "change_type", "quantity", "note", "created_at"] },
  ];

  // Clear auto-seeded defaults on fee_tiers & customers if Supabase has data so IDs stay exact
  for (const spec of tableColumnMap) {
    const rows = await fetchSupabaseTable(spec.table);
    console.log(`-> Tabel ${spec.table}: ${rows.length} baris dari Supabase`);
    if (rows.length === 0) continue;

    if (spec.table === "fee_tiers" || spec.table === "customers") {
      await db.execute(`DELETE FROM ${spec.table}`);
    }

    const placeholders = spec.columns.map(() => "?").join(", ");
    const colList = spec.columns.join(", ");
    const sql = `INSERT OR REPLACE INTO ${spec.table} (${colList}) VALUES (${placeholders})`;
    const boolSet = new Set(spec.boolCols || []);

    const statements = rows.map((row) => ({
      sql,
      args: spec.columns.map((col) => {
        const val = row[col];
        if (val === undefined) return null;
        if (boolSet.has(col)) return val ? 1 : 0;
        return val as string | number | null;
      }),
    }));

    // Batch in chunks of 100
    for (let i = 0; i < statements.length; i += 100) {
      await db.batch(statements.slice(i, i + 100), "write");
    }
  }

  await db.execute("PRAGMA foreign_keys = ON");

  // Also migrate local JSON users (hashed!), branches, account-branches & branch-stocks
  await migrateLocalJsonToDb();

  console.log("\nSELESAI! Seluruh data Supabase + file JSON lokal berhasil dimigrasikan ke Turso!");
}

main().catch((err) => {
  console.error("Migrasi gagal:", err);
  process.exit(1);
});
