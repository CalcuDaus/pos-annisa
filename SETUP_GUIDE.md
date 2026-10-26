# 🚀 Panduan Menjalankan POS-Annisa

Selamat! Proyek **POS-Annisa** telah berhasil direwrite secara menyeluruh dengan arsitektur modern menggunakan:
- **Runtime & Tooling:** Bun 1.4+
- **Backend API:** ElysiaJS + TypeBox + Swagger + Eden Treaty
- **Frontend POS:** Svelte 5 (Runes) + SvelteKit + Modern Vanilla CSS Design System
- **Database & Storage:** Supabase (PostgreSQL 16, Auth, Realtime, Storage)

---

## 1. Setup Database Supabase

1. Buka dashboard proyek Supabase Anda: [https://supabase.com/dashboard](https://supabase.com/dashboard)
2. Buka menu **SQL Editor**, buat query baru, lalu salin dan jalankan seluruh isi file:
   `supabase/schema.sql`
3. Jalankan query seed untuk data awal:
   `supabase/seed.sql`
4. Salin URL dan Anon Key Supabase dari **Project Settings -> API**, lalu masukkan ke file `.env` di root proyek:
   ```env
   SUPABASE_URL=https://your-project-id.supabase.co
   SUPABASE_ANON_KEY=your-anon-key-here
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key-here
   PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here
   PORT=3001
   PUBLIC_API_URL=http://localhost:3001
   ```

---

## 2. Cara Menjalankan Aplikasi

Jalankan perintah berikut di folder proyek `M:\DATA\Project JS\pos-annisa`:

```bash
# Menjalankan Backend ElysiaJS dan Frontend SvelteKit bersamaan
bun run dev
```

Aplikasi akan aktif pada:
- 🌐 **Frontend Kasir POS:** [http://localhost:5173](http://localhost:5173)
- 🚀 **Backend ElysiaJS API:** [http://localhost:3001](http://localhost:3001)
- 📖 **Dokumentasi Interaktif Swagger OpenAPI:** [http://localhost:3001/swagger](http://localhost:3001/swagger)

---

## 3. Fitur & Halaman yang Tersedia

| Halaman | URL | Keterangan |
|---|---|---|
| **Dashboard** | `/` | Ringkasan likuiditas, total titipan, laba hari ini & rekonsiliasi kasir. |
| **Kasir POS** | `/pos` | Kasir ritel cepat: Barcode scanner autofocus, keranjang reaktif Svelte 5, shortcut `SPACE` untuk bayar, cetak struk termal. |
| **Tukar Saldo** | `/exchanges` | Pertukaran Tunai <-> Saldo Digital dengan live preview biaya admin toko. |
| **Jasa Keuangan** | `/sales-money` | Tarik tunai nasabah, setor tunai, top-up e-wallet, dan mutasi saldo. |
| **Transfer Likuiditas** | `/transfers` | Pemindahan dana internal antar laci kasir dan rekening bank. |
| **Produk & Stok** | `/products` | Master barang, SKU, barcode, HPP (modal), harga jual, dan stok. |
| **Pelanggan** | `/customers` | Master data kontak pelanggan/nasabah. |
| **Buku Hutang** | `/debts` | Catatan piutang pelanggan dan pelunasan bertahap. |
| **Titipan Uang** | `/deposits` | Manajemen tabungan/titipan nasabah di kasir. |
| **Pengeluaran** | `/expenses` | Beban operasional toko, listrik, makan, dan biaya transfer. |
| **Laporan & Audit** | `/reports` | Rekonsiliasi kas harian dan riwayat mutasi general ledger. |

---

## 4. Keyboard Shortcuts Kasir POS

- **F1 / Klik Menu Kasir:** Buka halaman kasir POS.
- **Scan Barcode / Enter:** Langsung menambahkan barang ke keranjang kasir.
- **SPACE:** Membuka modal pembayaran checkout secara instan.
- **ESC:** Menutup modal pembayaran atau reset dialog.
- **Pecahan Uang Pas / 50k / 100k / 200k:** Tombol cepat nominal bayar.
- **Cetak Struk:** Otomatis menyesuaikan format printer termal 58mm/80mm ESC/POS.
