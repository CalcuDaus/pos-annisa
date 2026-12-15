export type UserRole = "owner" | "admin" | "kasir";
export type MutationType = "in" | "out";
export type ExchangeType = "cash_to_digital" | "digital_to_cash";
export type InventoryChangeType = "add" | "remove" | "sale" | "adjustment";
export type PaymentMode = "Tunai" | "QRIS" | "Transfer";
export type ProductStockMode = "tracked" | "unlimited";

export interface BranchRecord {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  username: string;
  password_hash: string;
  role: UserRole;
  branch_id: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  username: string;
  role: UserRole;
  branch_id: string;
  branch_name: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface SessionRecord {
  token: string;
  userId: string;
  rememberMe: boolean;
  createdAt: number;
  expiresAt: number;
  lastActiveAt: number;
}

export interface AccountRecord {
  id: number;
  account_name: string;
  balance: number;
  image_url: string | null;
  is_active: boolean;
  branch_id: string;
  branch_name?: string;
  created_at: string;
  updated_at: string;
}

export interface CategoryRecord {
  id: number;
  name: string;
  created_at: string;
  product_count?: number;
}

export interface ProductRecord {
  id: number;
  category_id: number | null;
  name: string;
  product_code: string;
  barcode: string;
  cost_price: number;
  price: number;
  stock: number;
  stock_mode: ProductStockMode;
  image_url: string | null;
  description: string | null;
  created_at: string;
  updated_at: string;
  category?: CategoryRecord | null;
}

export interface CustomerRecord {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  created_at: string;
  updated_at: string;
}

export interface AccountMutationRecord {
  id: number;
  account_id: number;
  mutation_type: MutationType;
  amount: number;
  balance_after: number;
  reference_type: string;
  reference_id: number | null;
  note: string | null;
  created_at: string;
  account?: AccountRecord;
  branch_id?: string;
  branch_name?: string;
}

export interface ExchangeTransactionRecord {
  id: number;
  reference_no: string;
  user_id: string | null;
  customer_id: number | null;
  type: ExchangeType;
  digital_account_id: number;
  cash_account_id: number;
  principal_amount: number;
  admin_fee: number;
  total_received: number;
  fee_settlement?: "add_cash" | "deduct_cash" | "add_digital";
  note: string | null;
  created_at: string;
  digital_account?: AccountRecord | null;
  cash_account?: AccountRecord | null;
}

export interface FeeTierRecord {
  id: number;
  fee_type: string;
  min_amount: number;
  max_amount: number | null;
  fee_amount: number;
  is_active: boolean;
  created_at: string;
}

export interface DebtRecord {
  id: number;
  customer_id: number;
  sale_id: number | null;
  amount: number;
  note: string | null;
  created_at: string;
  updated_at: string;
  customer?: CustomerRecord | null;
}

export interface DepositRecord {
  id: number;
  customer_id: number;
  amount: number;
  note: string | null;
  created_at: string;
  updated_at: string;
  customer?: CustomerRecord | null;
}

export interface ExpenseRecord {
  id: number;
  date: string;
  amount: number;
  category: string;
  description: string | null;
  account_id?: number | null;
  account_name?: string | null;
  branch_id?: string;
  created_at: string;
}
