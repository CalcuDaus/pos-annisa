-- ========================================================
-- INITIAL SEED DATA FOR POS-ANNISA
-- ========================================================

-- Categories
INSERT INTO categories (name) VALUES 
('Alat Tulis'),
('Buku & Kertas'),
('Voucher & Pulsa'),
('Elektronik & Aksesoris'),
('Makanan & Minuman'),
('Kategori Lainnya')
ON CONFLICT (name) DO NOTHING;

-- Financial Accounts
INSERT INTO accounts (account_name, balance, is_active) VALUES
('Kas Tunai (Laci Kasir)', 1500000.00, true),
('SeaBank Operasional', 5000000.00, true),
('BCA Rekening Utama', 7500000.00, true),
('DANA Kasir', 2000000.00, true),
('BRI Link / Agen', 3500000.00, true)
ON CONFLICT DO NOTHING;

-- Fee Tiers for Exchange
INSERT INTO fee_tiers (fee_type, min_amount, max_amount, fee_amount, is_active) VALUES
('exchange_admin', 1.00, 99999.99, 2000.00, true),
('exchange_admin', 100000.00, 499999.99, 3000.00, true),
('exchange_admin', 500000.00, 2999999.99, 5000.00, true),
('exchange_admin', 3000000.00, NULL, 10000.00, true)
ON CONFLICT DO NOTHING;

-- Default Customer
INSERT INTO customers (name, phone, address) VALUES
('Pelanggan Umum', '-', 'Di Tempat')
ON CONFLICT DO NOTHING;

-- Sample Products
INSERT INTO products (category_id, name, product_code, barcode, cost_price, price, stock, description) VALUES
(1, 'Pulpen Pilot G2 0.5 Hitam', 'PRD-00001', '899123400001', 12000.00, 15000.00, 48, 'Pulpen gel hitam 0.5mm'),
(1, 'Pensil 2B Faber-Castell', 'PRD-00002', '899123400002', 3500.00, 5000.00, 75, 'Pensil kayu 2B original'),
(2, 'Buku Tulis Sinar Dunia 38 Lembar', 'PRD-00003', '899123400003', 3200.00, 4500.00, 120, 'Buku tulis garis'),
(3, 'Voucher Telkomsel 10GB 30 Hari', 'PRD-00004', '899123400004', 32000.00, 36000.00, 30, 'Paket data Telkomsel internet bulanan'),
(3, 'Voucher Indosat 8GB 30 Hari', 'PRD-00005', '899123400005', 25000.00, 29000.00, 25, 'Paket Freedom Internet')
ON CONFLICT (barcode) DO NOTHING;
