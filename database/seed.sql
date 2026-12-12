-- ========================================================
-- OPTIONAL SAMPLE SEED DATA FOR POS-ANNISA (TURSO / SQLITE)
-- Note: Branches, default users, fee_tiers, and Pelanggan Umum
-- are auto-bootstrapped by server/src/config/db.ts.
-- Run this only if you want sample categories, accounts & products.
-- ========================================================

INSERT OR IGNORE INTO categories (name) VALUES
  ('Alat Tulis'),
  ('Buku & Kertas'),
  ('Voucher & Pulsa'),
  ('Elektronik & Aksesoris'),
  ('Makanan & Minuman'),
  ('Kategori Lainnya');

INSERT INTO accounts (account_name, balance, is_active, branch_id)
SELECT 'Kas Tunai (Laci Kasir)', 1500000.00, 1, 'cabang-1'
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE account_name = 'Kas Tunai (Laci Kasir)');

INSERT INTO accounts (account_name, balance, is_active, branch_id)
SELECT 'SeaBank Operasional', 5000000.00, 1, 'all'
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE account_name = 'SeaBank Operasional');

INSERT INTO accounts (account_name, balance, is_active, branch_id)
SELECT 'BCA Rekening Utama', 7500000.00, 1, 'all'
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE account_name = 'BCA Rekening Utama');

INSERT INTO accounts (account_name, balance, is_active, branch_id)
SELECT 'DANA Kasir', 2000000.00, 1, 'cabang-1'
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE account_name = 'DANA Kasir');

INSERT INTO accounts (account_name, balance, is_active, branch_id)
SELECT 'BRI Link / Agen', 3500000.00, 1, 'cabang-2'
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE account_name = 'BRI Link / Agen');

INSERT OR IGNORE INTO products (category_id, name, product_code, barcode, cost_price, price, stock, description)
VALUES
  ((SELECT id FROM categories WHERE name = 'Alat Tulis'), 'Pulpen Pilot G2 0.5 Hitam', 'PRD-00001', '899123400001', 12000.00, 15000.00, 48, 'Pulpen gel hitam 0.5mm'),
  ((SELECT id FROM categories WHERE name = 'Alat Tulis'), 'Pensil 2B Faber-Castell', 'PRD-00002', '899123400002', 3500.00, 5000.00, 75, 'Pensil kayu 2B original'),
  ((SELECT id FROM categories WHERE name = 'Buku & Kertas'), 'Buku Tulis Sinar Dunia 38 Lembar', 'PRD-00003', '899123400003', 3200.00, 4500.00, 120, 'Buku tulis garis'),
  ((SELECT id FROM categories WHERE name = 'Voucher & Pulsa'), 'Voucher Telkomsel 10GB 30 Hari', 'PRD-00004', '899123400004', 32000.00, 36000.00, 30, 'Paket data Telkomsel internet bulanan'),
  ((SELECT id FROM categories WHERE name = 'Voucher & Pulsa'), 'Voucher Indosat 8GB 30 Hari', 'PRD-00005', '899123400005', 25000.00, 29000.00, 25, 'Paket Freedom Internet');
