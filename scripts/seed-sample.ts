import fs from "node:fs";
import path from "node:path";
import { getDb } from "../server/src/config/db";

async function main() {
  const db = await getDb();
  const seedPath = path.resolve(process.cwd(), "database/seed.sql");
  const sql = fs.readFileSync(seedPath, "utf8");

  const statements = sql
    .split(/;\s*\r?\n/)
    .map((s) => s.replace(/--.*$/gm, "").trim())
    .filter((s) => s.length > 0);

  for (const stmt of statements) {
    await db.execute(stmt);
  }

  console.log(`Berhasil menjalankan ${statements.length} query sample seed dari database/seed.sql`);
}

main().catch((err) => {
  console.error("Gagal seeding sample data:", err);
  process.exit(1);
});
