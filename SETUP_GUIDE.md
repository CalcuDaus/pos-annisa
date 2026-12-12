# Panduan Setup POS-Annisa (Vercel Fullstack + Turso)

**POS-Annisa** berjalan dengan arsitektur **100% Gratis, Tanpa Manual Unpause, dan 1 Deployment Fullstack**:
- **Frontend & API Terintegrasi:** SvelteKit (Svelte 5 Runes) + ElysiaJS (`/api/v1/*`) dalam 1 aplikasi di **Vercel**.
- **Database Cloud Gratis Permanen:** **Turso (libSQL / SQLite Cloud)** — gratis 5 GB storage, 500 juta row reads/bulan, 10 juta row writes/bulan, tanpa batas jam aktif, dan auto-wake otomatis.
- **Keamanan & Persistensi:** Seluruh data (`users` dengan hash `scrypt`, `sessions`, `branches`, `branch_stocks`, `accounts`, transaksi POS, tukar saldo, hutang, titipan) tersimpan aman di Turso.

---

## 1. Environment Variables

Di lokal (`.env`) dan **Vercel Dashboard → Settings → Environment Variables**, cukup isi 2 variable:

```env
TURSO_DATABASE_URL=libsql://<db-name>-<org>.aws-ap-southeast-1.turso.io
TURSO_AUTH_TOKEN=<token-read-write-turso>
```

*(Untuk development lokal tanpa Turso, kosongkan `TURSO_DATABASE_URL` agar otomatis memakai SQLite lokal `file:./pos-annisa.db`.)*

---

## 2. Perintah Utama

| Perintah | Fungsi |
|---|---|
| `bun run dev` | Menjalankan Frontend + API `/api/v1/*` di `http://localhost:5173` |
| `bun run build` | Production build SvelteKit + API |
| `bun run check` | TypeScript & Svelte diagnostic check |
| `bun run db:init` | Inisialisasi schema & verifikasi koneksi Turso |
| `bun run db:seed` | *(Opsional)* Mengisi contoh kategori, rekening, & produk dari `database/seed.sql` |

---

## 3. Health Check

Verifikasi status koneksi database kapan saja di:
- Lokal: `http://localhost:5173/api/health`
- Production: `https://pos-annisa.vercel.app/api/health`
