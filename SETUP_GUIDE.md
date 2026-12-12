# Panduan Setup Gratis POS-Annisa (Vercel Fullstack + Turso)

Proyek **POS-Annisa** kini berjalan dengan arsitektur **100% Gratis, Tanpa Manual Unpause, dan 1 Deployment Fullstack**:
- **Frontend & Backend Terintegrasi:** SvelteKit (Svelte 5 Runes) + ElysiaJS (`/api/v1/*`) dalam 1 aplikasi di **Vercel**.
- **Database Cloud Gratis Permanen:** **Turso (libSQL / SQLite Cloud)** — gratis 5 GB storage, 500 juta row reads/bulan, 10 juta row writes/bulan, **tanpa batas jam aktif**, dan **auto-wake otomatis** (tidak pernah perlu buka dashboard untuk unpause!).
- **Semua Data Tersimpan di Database:** User (password di-hash dengan `scrypt`), session, cabang, stok per cabang, mapping rekening-cabang, transaksi POS, tukar saldo, hutang, dan titipan — aman saat redeploy Vercel.

---

## 1. Buat Database Gratis di Turso (2 Menit, Tanpa Kartu Kredit)

1. Buka [https://turso.tech](https://turso.tech) dan login dengan akun GitHub.
2. Buat database baru (misalnya nama: `pos-annisa`), pilih region terdekat dari Indonesia (misal **Singapore / Tokyo**).
3. Di halaman database Turso:
   - Salin **Database URL** (contoh: `libsql://pos-annisa-username.turso.io`).
   - Klik **Create Token** (pilih akses *Read & Write* dengan masa berlaku *Never expire*), lalu salin **Auth Token**-nya.

---

## 2. Konfigurasi Lokal (`.env`) & Migrasi Data Lama

1. Buka file `.env` di root proyek, lalu aktifkan/isi kredensial Turso Anda:
   ```env
   TURSO_DATABASE_URL=libsql://pos-annisa-username.turso.io
   TURSO_AUTH_TOKEN=eyJ...token-turso-anda...
   ```
   *(Catatan: Untuk development lokal tanpa internet, biarkan `TURSO_DATABASE_URL` kosong — aplikasi otomatis memakai SQLite lokal `file:./pos-annisa.db`.)*

2. Inisialisasi tabel database di Turso:
   ```bash
   bun run db:init
   ```

3. **Jika ingin memindahkan akun user & cabang lokal (`server/src/data/*.json`) ke Turso** (password otomatis di-hash aman dengan `scrypt`):
   ```bash
   bun run db:migrate-local
   ```

4. **Jika masih ada data transaksi/produk lama di Supabase** (pastikan Supabase sedang aktif sebentar untuk terakhir kalinya, dan `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` masih ada di `.env`):
   ```bash
   bun run db:migrate-supabase
   ```
   Perintah ini otomatis menyalin seluruh 15 tabel dari Supabase + seluruh user/cabang/mapping dari JSON lokal ke Turso!

5. *(Opsional)* Jika mulai dari database baru dan ingin contoh produk/rekening/kategori:
   ```bash
   bun run db:seed
   ```

---

## 3. Deploy Fullstack Gratis di Vercel (1 Repo, Tanpa Backend Terpisah)

Karena backend ElysiaJS sudah menyatu ke route SvelteKit (`src/routes/api/[...slugs]/+server.ts`), Anda **tidak perlu lagi hosting backend terpisah** (Render/Railway/Koyeb/Docker):

1. Buka project Anda di **Vercel Dashboard -> Settings -> Environment Variables**.
2. Tambahkan 2 variable berikut:
   - `TURSO_DATABASE_URL` = `libsql://pos-annisa-username.turso.io`
   - `TURSO_AUTH_TOKEN` = `token-turso-anda`
3. **PENTING:** Hapus variable lama `VITE_PUBLIC_API_URL` dan `PUBLIC_API_URL` di Vercel (jika sebelumnya diarahkan ke URL backend lama) agar frontend otomatis memanggil API terintegrasi di domain Vercel yang sama (`/api/v1/*`). Variable `SUPABASE_*` lama juga sudah boleh dihapus dari Vercel.
4. Push perubahan ke GitHub — Vercel akan otomatis build & deploy fullstack!
5. Verifikasi koneksi database dengan membuka:
   `https://domain-vercel-anda.vercel.app/api/health`

---

## 4. Menjalankan Secara Lokal

Cukup jalankan 1 perintah (sudah menjalankan Frontend SvelteKit + Backend API `/api/v1/*` bersamaan di port `5173`):

```bash
bun run dev
```

- Aplikasi & API: `http://localhost:5173`
- Health Check DB: `http://localhost:5173/api/health`

*(Jika sewaktu-waktu tetap ingin menjalankan server Elysia standalone terpisah di port `3001`, perintah `bun run start:server` dan `Dockerfile` masih tetap didukung.)*
