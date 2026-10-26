import { spawn } from "bun";
import path from "node:path";

const bunPath = process.execPath;
const bunDir = path.dirname(bunPath);

console.log("\x1b[36m%s\x1b[0m", "🚀 Memulai POS-Annisa (Backend Elysia & Frontend SvelteKit)...");
console.log("\x1b[90m%s\x1b[0m", `Menggunakan Bun di: ${bunPath}`);

// 1. Jalankan Backend ElysiaJS
const server = spawn([bunPath, "run", "--watch", "server/src/index.ts"], {
  stdout: "inherit",
  stderr: "inherit",
  env: {
    ...process.env,
    PATH: `${bunDir};${process.env.PATH}`,
  },
});

// 2. Jalankan Frontend SvelteKit (Vite)
const client = spawn([bunPath, "run", "vite", "dev", "--port", "5173"], {
  stdout: "inherit",
  stderr: "inherit",
  env: {
    ...process.env,
    PATH: `${bunDir};${process.env.PATH}`,
  },
});

function cleanup() {
  console.log("\n\x1b[33m%s\x1b[0m", "🛑 Menghentikan server POS-Annisa...");
  try { server.kill(); } catch {}
  try { client.kill(); } catch {}
  process.exit(0);
}

process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
