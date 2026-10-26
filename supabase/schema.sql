-- ========================================================
-- 1. EXTENSIONS & CUSTOM ENUMS
-- ========================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('admin', 'cashier');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE mutation_type AS ENUM ('in', 'out');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE exchange_type AS ENUM ('cash_to_digital', 'digital_to_cash');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE inventory_change_type AS ENUM ('add', 'remove', 'sale', 'adjustment');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE payment_mode AS ENUM ('Tunai', 'QRIS', 'Transfer');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ========================================================
-- 2. PROFILES (Extends Supabase auth.users)
-- ========================================================
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    role user_role DEFAULT 'cashier' NOT NULL,
    avatar_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- ========================================================
-- 3. FINANCIAL ACCOUNTS (Kas Laci & Rekening Bank)
-- ========================================================
CREATE TABLE IF NOT EXISTS accounts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_name VARCHAR(255) NOT NULL,
    balance NUMERIC(15,2) DEFAULT 0.00 NOT NULL,
    image_url TEXT,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    CONSTRAINT chk_account_balance CHECK (balance >= 0)
);

-- ========================================================
-- 4. CUSTOMERS
-- ========================================================
CREATE TABLE IF NOT EXISTS customers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(50),
    email VARCHAR(255),
    address TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- ========================================================
-- 5. CATEGORIES & PRODUCTS
-- ========================================================
CREATE TABLE IF NOT EXISTS categories (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id BIGINT REFERENCES categories(id) ON DELETE RESTRICT,
    name VARCHAR(255) NOT NULL,
    product_code VARCHAR(100) UNIQUE NOT NULL,
    barcode VARCHAR(100) UNIQUE NOT NULL,
    cost_price NUMERIC(15,2) DEFAULT 0.00 NOT NULL,
    price NUMERIC(15,2) DEFAULT 0.00 NOT NULL,
    stock INTEGER DEFAULT 0 NOT NULL,
    image_url TEXT,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    CONSTRAINT chk_product_stock CHECK (stock >= 0),
    CONSTRAINT chk_product_prices CHECK (price >= cost_price)
);

-- ========================================================
-- 6. SALES & SALE ITEMS
-- ========================================================
CREATE TABLE IF NOT EXISTS sales (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    invoice VARCHAR(100) UNIQUE NOT NULL,
    user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    customer_id BIGINT REFERENCES customers(id) ON DELETE SET NULL,
    account_id BIGINT REFERENCES accounts(id) ON DELETE RESTRICT,
    total NUMERIC(15,2) NOT NULL,
    payment NUMERIC(15,2) NOT NULL,
    change NUMERIC(15,2) DEFAULT 0.00 NOT NULL,
    payment_method payment_mode DEFAULT 'Tunai' NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS sale_items (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sale_id BIGINT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    cost_price NUMERIC(15,2) NOT NULL,
    price NUMERIC(15,2) NOT NULL,
    profit NUMERIC(15,2) NOT NULL,
    subtotal NUMERIC(15,2) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- ========================================================
-- 7. FEE TIERS (Tingkat Biaya Admin)
-- ========================================================
CREATE TABLE IF NOT EXISTS fee_tiers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fee_type VARCHAR(100) NOT NULL, -- 'exchange_admin', 'money_agency'
    min_amount NUMERIC(15,2) NOT NULL,
    max_amount NUMERIC(15,2),
    fee_amount NUMERIC(15,2) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- ========================================================
-- 8. EXCHANGE TRANSACTIONS
-- ========================================================
CREATE TABLE IF NOT EXISTS exchange_transactions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reference_no VARCHAR(100) UNIQUE NOT NULL,
    user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    customer_id BIGINT REFERENCES customers(id) ON DELETE SET NULL,
    type exchange_type NOT NULL,
    digital_account_id BIGINT NOT NULL REFERENCES accounts(id),
    cash_account_id BIGINT NOT NULL REFERENCES accounts(id),
    principal_amount NUMERIC(15,2) NOT NULL CHECK (principal_amount > 0),
    admin_fee NUMERIC(15,2) DEFAULT 0.00 NOT NULL,
    total_received NUMERIC(15,2) NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- ========================================================
-- 9. ACCOUNT TRANSFERS
-- ========================================================
CREATE TABLE IF NOT EXISTS account_transfers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reference_no VARCHAR(100) UNIQUE NOT NULL,
    user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    from_account_id BIGINT NOT NULL REFERENCES accounts(id),
    to_account_id BIGINT NOT NULL REFERENCES accounts(id),
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    transfer_fee NUMERIC(15,2) DEFAULT 0.00 NOT NULL,
    total_deducted NUMERIC(15,2) NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    CONSTRAINT chk_different_accounts CHECK (from_account_id <> to_account_id)
);

-- ========================================================
-- 10. GENERAL ACCOUNT MUTATIONS (General Ledger)
-- ========================================================
CREATE TABLE IF NOT EXISTS account_mutations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    mutation_type mutation_type NOT NULL,
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    balance_after NUMERIC(15,2) NOT NULL,
    reference_type VARCHAR(50) NOT NULL,
    reference_id BIGINT,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- ========================================================
-- 11. INCOMES & EXPENSES
-- ========================================================
CREATE TABLE IF NOT EXISTS incomes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    date DATE DEFAULT CURRENT_DATE NOT NULL,
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    source_type VARCHAR(50) NOT NULL,
    source_id BIGINT,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    date DATE DEFAULT CURRENT_DATE NOT NULL,
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    category VARCHAR(255) NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- ========================================================
-- 12. DEBTS & DEPOSITS
-- ========================================================
CREATE TABLE IF NOT EXISTS debts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sale_id BIGINT REFERENCES sales(id) ON DELETE SET NULL,
    amount NUMERIC(15,2) DEFAULT 0.00 NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS deposits (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    amount NUMERIC(15,2) DEFAULT 0.00 NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- ========================================================
-- 13. INVENTORY LOGS
-- ========================================================
CREATE TABLE IF NOT EXISTS inventory_logs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    change_type inventory_change_type NOT NULL,
    quantity INTEGER NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- ========================================================
-- 14. PERFORMANCE INDEXES
-- ========================================================
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE INDEX IF NOT EXISTS idx_products_code ON products(product_code);
CREATE INDEX IF NOT EXISTS idx_mutations_account_created ON account_mutations(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mutations_ref ON account_mutations(reference_type, reference_id);
CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_incomes_date ON incomes(date);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
CREATE INDEX IF NOT EXISTS idx_inventory_product_created ON inventory_logs(product_id, created_at DESC);

-- ========================================================
-- 15. SUPABASE REALTIME REPLICATION SETUP (IDEMPOTENT)
-- ========================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'accounts'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE accounts;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'account_mutations'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE account_mutations;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'sales'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE sales;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'products'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE products;
    END IF;
END $$;
