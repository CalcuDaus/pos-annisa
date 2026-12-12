# POS-Annisa

Aplikasi **Point of Sale (POS) & Agen Keuangan Multi-Cabang** berbasis fullstack modern dengan biaya hosting **100% gratis** (Vercel + Turso Cloud, tanpa manual unpause).

## Tech Stack
- **Frontend & Fullstack Runtime:** SvelteKit + Svelte 5 (Runes) + PWA
- **API Engine:** ElysiaJS (terintegrasi di SvelteKit `/api/[...slugs]/+server.ts`) + Eden Treaty
- **Database:** Turso (`@libsql/client/http` — libSQL / SQLite Cloud, auto-wake otomatis)
- **Keamanan Auth:** Password hashing `node:crypto` `scrypt` + `timingSafeEqual`, session tersimpan di database

## Quick Start

```bash
# Install dependencies
bun install

# Jalankan development server (Frontend + API /api/v1/* di port 5173)
bun run dev

# Build production
bun run build

# Typecheck
bun run check

# Inisialisasi schema database Turso
bun run db:init
```

Lihat panduan konfigurasi & deployment lengkap di [SETUP_GUIDE.md](./SETUP_GUIDE.md).
