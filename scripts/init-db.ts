import { checkDbHealth, ensureDbSchema, getDatabaseConfig } from "../server/src/config/db";

async function main() {
  const cfg = getDatabaseConfig();
  console.log(`Target database: ${cfg.url || "(not configured)"} (${cfg.isRemote ? "Turso Remote HTTP" : "Local SQLite"})`);

  await ensureDbSchema();
  const health = await checkDbHealth();
  console.log("Health check:", JSON.stringify(health, null, 2));

  if (!health.connected) {
    process.exit(1);
  }
  console.log("Schema & bootstrap data berhasil diinisialisasi!");
}

main().catch((err) => {
  console.error("Gagal menginisialisasi database:", err);
  process.exit(1);
});
