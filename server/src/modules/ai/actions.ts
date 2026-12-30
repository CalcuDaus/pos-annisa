import crypto from "node:crypto";
import { getDb, isDbConfigured, toBool, toNum, toNullableNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import {
  computeAccountLedgerAudit,
  getWibDateString,
  isCashAccountName,
  isVoidedNote,
} from "../../config/accounting";
import type {
  AccountRecord,
  BranchRecord,
  CustomerRecord,
  ProductRecord,
  SafeUser,
} from "../../types/models";
import { getBranches, getBranchStocks, upsertBranchStock } from "../branches";
import {
  detectBankIconUrl,
  ensureCashAccountForBranch,
  executeAccountTransfer,
  executeBalanceAdjustment,
  executeCashInTransaction,
  executeCreateAccount,
  mapAccountRow,
  voidAccountTransfer,
} from "../accounts";
import { executeExchangeTransaction, executePpobProfitRecord, voidExchangeTransaction } from "../exchanges";
import { executeExpenseTransaction, voidExpenseTransaction } from "../expenses";
import { buildVerifiedTransactionDraft } from "./drafts";
import { matchAccountInText, matchBranchInText } from "./parser";
import type {
  ActionDetailRow,
  ActionPlanDraft,
  ActionPlanItem,
  AiActionType,
  AiTransactionKind,
  BalanceImpactRow,
  RawAiAction,
  SuggestedRoute,
} from "./types";

export interface SnapshotAccount extends AccountRecord {
  ledgerBalance: number;
  discrepancy: number;
}

export interface SnapshotCategory {
  id: number;
  name: string;
  product_count: number;
}

export interface SnapshotProduct extends ProductRecord {
  category_name: string | null;
  branch_stocks: Record<string, number>;
}

export interface SnapshotDebt {
  id: number;
  customer_id: number;
  customer_name: string;
  amount: number;
  note: string | null;
  created_at: string;
}

export interface SnapshotDeposit {
  id: number;
  customer_id: number;
  customer_name: string;
  amount: number;
  note: string | null;
  created_at: string;
}

export interface SnapshotRecentExchange {
  id: number;
  reference_no: string;
  type: "cash_to_digital" | "digital_to_cash";
  digital_account_name: string;
  cash_account_name: string;
  principal_amount: number;
  admin_fee: number;
  customer_name: string | null;
  note: string | null;
  is_voided: boolean;
  created_at: string;
}

export interface SnapshotRecentExpense {
  id: number;
  date: string;
  category: string;
  amount: number;
  description: string | null;
  account_name: string | null;
  is_voided: boolean;
  created_at: string;
}

export interface SnapshotRecentTransfer {
  id: number;
  reference_no: string;
  from_account_id: number;
  to_account_id: number;
  from_account_name: string;
  to_account_name: string;
  amount: number;
  transfer_fee: number;
  total_deducted: number;
  note: string | null;
  is_voided: boolean;
  created_at: string;
}

export interface SnapshotLoadScope {
  audit?: boolean;
  catalog?: boolean;
  crm?: boolean;
  recentTx?: boolean;
}

export interface FullWebsiteSnapshot {
  accounts: SnapshotAccount[];
  branches: BranchRecord[];
  categories: SnapshotCategory[];
  products: SnapshotProduct[];
  customers: CustomerRecord[];
  debts: SnapshotDebt[];
  deposits: SnapshotDeposit[];
  recentExchanges: SnapshotRecentExchange[];
  recentTransfers: SnapshotRecentTransfer[];
  recentExpenses: SnapshotRecentExpense[];
  loadedScope?: Required<SnapshotLoadScope>;
}

/**
 * Infers which database sections are actually needed for a chat message so routine
 * cashier inputs ("beli dana julia 50rb", "pindah mandiri ke dana 450") only run
 * 2 fast queries instead of 12 queries + full-table account_mutations audit scan!
 */
export function inferSnapshotScope(message: string, pendingSlot?: unknown): Required<SnapshotLoadScope> {
  const lower = (message || "").toLowerCase();
  const hasPending = Boolean(pendingSlot);

  const needsAudit =
    /\b(selisih|audit|sync|sinkron|sesuai|sesuain|opname|opnme|rekon|buku\s*besar|cocok|cek\s+saldo)\b/i.test(lower);
  const needsRecentTx =
    hasPending ||
    /\b(batal|batalkan|cancel|void|hapus|terakhir|sebelum|sebelumnya|riwayat|undo|balik|tf-|trf-|ex-|exp-)\b/i.test(lower);
  const needsCrm =
    /\b(hutang|utang|piutang|titip|titipan|deposit|pelanggan|customer|lunas|lunasi|cicil|ngutang|bon)\b/i.test(lower);
  const needsCatalogExplicit =
    /\b(produk|barang|stok|stock|kategori|kasir|pos|jual|penjualan|harga|barcode|kode|diamond|voucher|kabel|charger|casing|tempered|kartu|sim|acc|aksesoris|headset|earphone|baterai|hp|kuota|perdana)\b/i.test(
      lower
    );

  // If the message clearly looks like a routine financial transaction (exchange/transfer/expense/ppob/void/report),
  // skip loading the full product catalog unless catalog keywords were also mentioned.
  const isRoutineFinancial =
    /\b(beli\s+(?:saldo|dana|gopay|ovo|shopeepay|spay|bri|bca|bni|mandiri|seabank|superbank|linkaja)|tarik\s*tunai|tarik|tf\b|transfer|pindah\s*saldo|kirim\s*saldo|pengeluaran|keluar|biaya|makan|bensin|listrik|pln|pdam|bpjs|ppob|token|modal|pemasukan|laporan|rekap|omzet|untung|laba)\b/i.test(
      lower
    ) ||
    needsRecentTx ||
    needsAudit;

  const needsCatalog = needsCatalogExplicit || (!isRoutineFinancial && !needsCrm);

  return {
    audit: needsAudit,
    catalog: needsCatalog,
    crm: needsCrm,
    recentTx: needsRecentTx,
  };
}

function fmtRp(val: number): string {
  return `Rp ${Math.round(val || 0).toLocaleString("id-ID")}`;
}

function fmtSignedRp(val: number): string {
  const n = Math.round(val || 0);
  if (n === 0) return "Rp 0";
  return `${n > 0 ? "+" : "-"}Rp ${Math.abs(n).toLocaleString("id-ID")}`;
}

/** Strips parenthetical "(VOID)" labels from shared service messages shown in AI Chat. */
export function sanitizeAiCancelText(text: string): string {
  return text.replace(/\s*\(VOID\)/gi, "");
}

export async function loadFullWebsiteSnapshot(scope?: SnapshotLoadScope): Promise<FullWebsiteSnapshot> {
  const effectiveScope: Required<SnapshotLoadScope> = {
    audit: scope?.audit ?? true,
    catalog: scope?.catalog ?? true,
    crm: scope?.crm ?? true,
    recentTx: scope?.recentTx ?? true,
  };

  const emptyRes = { rows: [] as Record<string, unknown>[] };
  const db = await getDb();
  const [
    accRes,
    branches,
    ledgerMap,
    catRes,
    prodRes,
    branchStocks,
    custRes,
    debtRes,
    depRes,
    exRes,
    tfRes,
    expRes,
  ] = await Promise.all([
    db.execute("SELECT * FROM accounts ORDER BY id ASC"),
    getBranches(),
    effectiveScope.audit ? computeAccountLedgerAudit(db) : Promise.resolve(null),
    effectiveScope.catalog
      ? db.execute(
          `SELECT c.id, c.name, COUNT(p.id) AS product_count
           FROM categories c
           LEFT JOIN products p ON p.category_id = c.id
           GROUP BY c.id
           ORDER BY c.name ASC`
        )
      : Promise.resolve(emptyRes),
    effectiveScope.catalog
      ? db.execute(
          `SELECT p.*, c.name AS cat_name
           FROM products p
           LEFT JOIN categories c ON c.id = p.category_id
           ORDER BY p.name ASC`
        )
      : Promise.resolve(emptyRes),
    effectiveScope.catalog ? getBranchStocks() : Promise.resolve({} as Record<string, Record<string, number>>),
    effectiveScope.crm ? db.execute("SELECT * FROM customers ORDER BY name ASC") : Promise.resolve(emptyRes),
    effectiveScope.crm
      ? db.execute(
          `SELECT d.id, d.customer_id, d.amount, d.note, d.created_at, c.name AS customer_name
           FROM debts d
           LEFT JOIN customers c ON c.id = d.customer_id
           WHERE d.amount > 0
           ORDER BY d.updated_at DESC, d.id DESC`
        )
      : Promise.resolve(emptyRes),
    effectiveScope.crm
      ? db.execute(
          `SELECT d.id, d.customer_id, d.amount, d.note, d.created_at, c.name AS customer_name
           FROM deposits d
           LEFT JOIN customers c ON c.id = d.customer_id
           WHERE d.amount > 0
           ORDER BY d.updated_at DESC, d.id DESC`
        )
      : Promise.resolve(emptyRes),
    effectiveScope.recentTx
      ? db.execute(
          `SELECT e.id, e.reference_no, e.type, e.principal_amount, e.admin_fee, c.name AS customer_name, e.note, e.created_at,
                  da.account_name AS digital_name, ca.account_name AS cash_name
           FROM exchange_transactions e
           LEFT JOIN customers c ON c.id = e.customer_id
           LEFT JOIN accounts da ON da.id = e.digital_account_id
           LEFT JOIN accounts ca ON ca.id = e.cash_account_id
           ORDER BY e.id DESC LIMIT 12`
        )
      : Promise.resolve(emptyRes),
    effectiveScope.recentTx
      ? db.execute(
          `SELECT t.id, t.reference_no, t.from_account_id, t.to_account_id, t.amount, t.transfer_fee, t.total_deducted, t.note, t.created_at,
                  fa.account_name AS from_name, ta.account_name AS to_name
           FROM account_transfers t
           LEFT JOIN accounts fa ON fa.id = t.from_account_id
           LEFT JOIN accounts ta ON ta.id = t.to_account_id
           ORDER BY t.id DESC LIMIT 12`
        )
      : Promise.resolve(emptyRes),
    effectiveScope.recentTx
      ? db.execute(
          `SELECT ex.id, ex.date, ex.category, ex.amount, ex.description, ex.created_at, a.account_name
           FROM expenses ex
           LEFT JOIN accounts a ON a.id = ex.account_id
           ORDER BY ex.id DESC LIMIT 10`
        )
      : Promise.resolve(emptyRes),
  ]);

  const accounts: SnapshotAccount[] = accRes.rows.map((r) => {
    const base = mapAccountRow(r as Record<string, unknown>, branches);
    const ledger = ledgerMap ? (ledgerMap.get(base.id)?.ledgerBalance ?? 0) : base.balance;
    return {
      ...base,
      ledgerBalance: ledger,
      discrepancy: ledgerMap ? base.balance - ledger : 0,
    };
  });

  const categories: SnapshotCategory[] = catRes.rows.map((r) => ({
    id: toNum(r.id),
    name: toStr(r.name),
    product_count: toNum(r.product_count),
  }));

  const products: SnapshotProduct[] = prodRes.rows.map((r) => {
    const id = toNum(r.id);
    return {
      id,
      category_id: toNullableNum(r.category_id),
      category_name: toNullableStr(r.cat_name),
      name: toStr(r.name),
      product_code: toStr(r.product_code),
      barcode: toStr(r.barcode),
      cost_price: toNum(r.cost_price),
      price: toNum(r.price),
      stock: toNum(r.stock),
      stock_mode: toStr(r.stock_mode).toLowerCase() === "unlimited" ? "unlimited" : "tracked",
      image_url: toNullableStr(r.image_url),
      description: toNullableStr(r.description),
      created_at: toStr(r.created_at),
      updated_at: toStr(r.updated_at),
      branch_stocks: { ...(branchStocks[String(id)] || {}) },
    };
  });

  const customers: CustomerRecord[] = custRes.rows.map((r) => ({
    id: toNum(r.id),
    name: toStr(r.name),
    phone: toNullableStr(r.phone),
    email: toNullableStr(r.email),
    address: toNullableStr(r.address),
    created_at: toStr(r.created_at),
    updated_at: toStr(r.updated_at),
  }));

  const debts: SnapshotDebt[] = debtRes.rows.map((r) => ({
    id: toNum(r.id),
    customer_id: toNum(r.customer_id),
    customer_name: toStr(r.customer_name, `Pelanggan #${toNum(r.customer_id)}`),
    amount: toNum(r.amount),
    note: toNullableStr(r.note),
    created_at: toStr(r.created_at),
  }));

  const deposits: SnapshotDeposit[] = depRes.rows.map((r) => ({
    id: toNum(r.id),
    customer_id: toNum(r.customer_id),
    customer_name: toStr(r.customer_name, `Pelanggan #${toNum(r.customer_id)}`),
    amount: toNum(r.amount),
    note: toNullableStr(r.note),
    created_at: toStr(r.created_at),
  }));

  const recentExchanges: SnapshotRecentExchange[] = exRes.rows.map((r) => ({
    id: toNum(r.id),
    reference_no: toStr(r.reference_no),
    type: toStr(r.type) === "digital_to_cash" ? "digital_to_cash" : "cash_to_digital",
    digital_account_name: toStr(r.digital_name, "Digital"),
    cash_account_name: toStr(r.cash_name, "Kas"),
    principal_amount: toNum(r.principal_amount),
    admin_fee: toNum(r.admin_fee),
    customer_name: toNullableStr(r.customer_name),
    note: toNullableStr(r.note),
    is_voided: isVoidedNote(toNullableStr(r.note)),
    created_at: toStr(r.created_at),
  }));

  const recentTransfers: SnapshotRecentTransfer[] = tfRes.rows.map((r) => ({
    id: toNum(r.id),
    reference_no: toStr(r.reference_no),
    from_account_id: toNum(r.from_account_id),
    to_account_id: toNum(r.to_account_id),
    from_account_name: toStr(r.from_name, "Rekening Asal"),
    to_account_name: toStr(r.to_name, "Rekening Tujuan"),
    amount: toNum(r.amount),
    transfer_fee: toNum(r.transfer_fee),
    total_deducted: toNum(r.total_deducted),
    note: toNullableStr(r.note),
    is_voided: isVoidedNote(toNullableStr(r.note)),
    created_at: toStr(r.created_at),
  }));

  const recentExpenses: SnapshotRecentExpense[] = expRes.rows.map((r) => ({
    id: toNum(r.id),
    date: toStr(r.date),
    category: toStr(r.category),
    amount: toNum(r.amount),
    description: toNullableStr(r.description),
    account_name: toNullableStr(r.account_name),
    is_voided: isVoidedNote(toNullableStr(r.description)),
    created_at: toStr(r.created_at),
  }));

  return {
    accounts,
    branches,
    categories,
    products,
    customers,
    debts,
    deposits,
    recentExchanges,
    recentTransfers,
    recentExpenses,
    loadedScope: effectiveScope,
  };
}

const OWNER_ONLY_ACTIONS = new Set<AiActionType>([
  "create_branch",
  "update_branch",
  "map_account_branch",
]);

const ADMIN_OR_OWNER_ACTIONS = new Set<AiActionType>([
  "adjust_balance",
  "sync_ledger",
  "create_account",
  "update_account",
  "create_product",
  "update_product",
  "update_branch_stock",
  "delete_product",
  "create_category",
  "update_category",
  "delete_category",
]);

const ROUTINE_CASHIER_ACTIONS = new Set<AiActionType>([
  "exchange_cash_to_digital",
  "exchange_digital_to_cash",
  "transfer",
  "expense",
  "cash_in_income",
  "cash_in_capital",
]);

export function checkActionPermission(
  actionType: AiActionType,
  user: SafeUser | null
): { allowed: boolean; reason?: string } {
  const role = user?.role || "guest";
  if (OWNER_ONLY_ACTIONS.has(actionType)) {
    if (role !== "owner") {
      return {
        allowed: false,
        reason: `Aksi ini khusus akun **OWNER** (role Anda saat ini: ${role.toUpperCase()}).`,
      };
    }
    return { allowed: true };
  }
  if (ADMIN_OR_OWNER_ACTIONS.has(actionType)) {
    if (role !== "owner" && role !== "admin") {
      return {
        allowed: false,
        reason: `Aksi ini hanya untuk akun **ADMIN / OWNER** (role Anda saat ini: ${role.toUpperCase()}).`,
      };
    }
    return { allowed: true };
  }
  return { allowed: true };
}

function findAccountFlexible(
  accounts: SnapshotAccount[],
  id?: number | null,
  hint?: string | null,
  options?: { preferDigital?: boolean; preferCash?: boolean; excludeIds?: number[] }
): SnapshotAccount | null {
  if (id !== undefined && id !== null && Number.isFinite(Number(id))) {
    const byId = accounts.find((a) => a.id === Number(id));
    if (byId) return byId;
  }
  const cleanHint = (hint || "").trim();
  if (!cleanHint) return null;
  const lower = cleanHint.toLowerCase();
  const excluded = new Set(options?.excludeIds || []);
  const exact = accounts.find((a) => !excluded.has(a.id) && a.account_name.toLowerCase().trim() === lower);
  if (exact) return exact;
  const matched = matchAccountInText(cleanHint, accounts, options);
  return matched ? (accounts.find((a) => a.id === matched.id) || null) : null;
}

function findBranchFlexible(
  branches: BranchRecord[],
  id?: string | null,
  hint?: string | null
): BranchRecord | null {
  if (id && id !== "all") {
    const byId = branches.find((b) => b.id === id);
    if (byId) return byId;
  }
  const q = (hint || id || "").trim();
  if (!q || q.toLowerCase() === "all") return null;
  const lower = q.toLowerCase();
  const exact = branches.find(
    (b) => b.id.toLowerCase() === lower || b.name.toLowerCase() === lower || b.code.toLowerCase() === lower
  );
  if (exact) return exact;
  return matchBranchInText(q, branches);
}

function findProductFlexible(
  products: SnapshotProduct[],
  id?: number | null,
  hint?: string | null
): SnapshotProduct | null {
  if (id !== undefined && id !== null && Number.isFinite(Number(id))) {
    const byId = products.find((p) => p.id === Number(id));
    if (byId) return byId;
  }
  const q = (hint || "").trim().toLowerCase();
  if (!q) return null;
  const exact = products.find(
    (p) =>
      p.name.toLowerCase() === q ||
      p.product_code.toLowerCase() === q ||
      p.barcode.toLowerCase() === q
  );
  if (exact) return exact;
  const contains = products.find((p) => p.name.toLowerCase().includes(q) || q.includes(p.name.toLowerCase()));
  if (contains) return contains;
  const words = q.split(/\s+/).filter((w) => w.length >= 2);
  let best: { p: SnapshotProduct; score: number } | null = null;
  for (const p of products) {
    const pn = p.name.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (pn.includes(w)) score += 10 + w.length;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { p, score };
    }
  }
  return best?.p || null;
}

function findCategoryFlexible(
  categories: SnapshotCategory[],
  id?: number | null,
  hint?: string | null
): SnapshotCategory | null {
  if (id !== undefined && id !== null && Number.isFinite(Number(id))) {
    const byId = categories.find((c) => c.id === Number(id));
    if (byId) return byId;
  }
  const q = (hint || "").trim().toLowerCase();
  if (!q) return null;
  return (
    categories.find((c) => c.name.toLowerCase() === q) ||
    categories.find((c) => c.name.toLowerCase().includes(q) || q.includes(c.name.toLowerCase())) ||
    null
  );
}

function findCustomerFlexible(
  customers: CustomerRecord[],
  id?: number | null,
  name?: string | null
): CustomerRecord | null {
  if (id !== undefined && id !== null && Number.isFinite(Number(id))) {
    const byId = customers.find((c) => c.id === Number(id));
    if (byId) return byId;
  }
  const q = (name || "").trim().toLowerCase();
  if (!q) return null;
  return (
    customers.find((c) => c.name.toLowerCase() === q) ||
    customers.find((c) => c.name.toLowerCase().includes(q) || q.includes(c.name.toLowerCase())) ||
    null
  );
}

function suggestRouteForActions(items: ActionPlanItem[]): SuggestedRoute | undefined {
  if (items.length === 0) return undefined;
  const first = items[0].type;
  if (first === "adjust_balance" || first === "sync_ledger" || first === "create_account" || first === "update_account" || first === "ensure_cash") {
    return { label: "Buka Rekening & Kas", path: "/accounts" };
  }
  if (first === "exchange_cash_to_digital" || first === "exchange_digital_to_cash" || first === "void_exchange" || first === "record_ppob_profit") {
    return { label: "Buka Tukar Saldo & PPOB", path: "/exchanges" };
  }
  if (first === "transfer" || first === "void_transfer") return { label: "Buka Transfer Kas", path: "/transfers" };
  if (first === "expense" || first === "void_expense") return { label: "Buka Pengeluaran", path: "/expenses" };
  if (first === "create_product" || first === "update_product" || first === "update_branch_stock" || first === "delete_product") {
    return { label: "Buka Produk & Stok", path: "/products" };
  }
  if (first === "create_category" || first === "update_category" || first === "delete_category") {
    return { label: "Buka Kategori", path: "/categories" };
  }
  if (first === "pos_checkout") return { label: "Buka Kasir POS", path: "/pos" };
  if (first === "create_customer") return { label: "Buka Pelanggan", path: "/customers" };
  if (first === "create_debt" || first === "add_debt" || first === "payoff_debt") {
    return { label: "Buka Hutang Pelanggan", path: "/debts" };
  }
  if (first === "create_deposit" || first === "withdraw_deposit" || first === "payoff_deposit") {
    return { label: "Buka Titipan Uang", path: "/deposits" };
  }
  if (first === "create_branch" || first === "update_branch" || first === "map_account_branch") {
    return { label: "Buka Kelola Cabang", path: "/branches" };
  }
  return undefined;
}

export async function buildVerifiedActionPlan(
  rawActions: RawAiAction[],
  snapshot: FullWebsiteSnapshot,
  user: SafeUser | null,
  effectiveBranchId: string,
  planIdOverride?: string,
  suggestedRouteOverride?: SuggestedRoute | null
): Promise<ActionPlanDraft> {
  const planId = planIdOverride || `ai-plan-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

  // Lazy-hydrate any DB section that wasn't preloaded by inferSnapshotScope if an action actually needs it!
  let activeSnapshot = snapshot;
  if (snapshot.loadedScope) {
    const needAudit = rawActions.some((a) => a.type === "adjust_balance" || a.type === "sync_ledger");
    const needCatalog = rawActions.some(
      (a) =>
        a.type === "pos_checkout" ||
        a.type === "create_product" ||
        a.type === "update_product" ||
        a.type === "update_branch_stock" ||
        a.type === "delete_product" ||
        a.type === "create_category" ||
        a.type === "update_category" ||
        a.type === "delete_category"
    );
    const needCrm = rawActions.some(
      (a) =>
        a.type === "create_customer" ||
        a.type === "create_debt" ||
        a.type === "add_debt" ||
        a.type === "payoff_debt" ||
        a.type === "create_deposit" ||
        a.type === "withdraw_deposit" ||
        a.type === "payoff_deposit"
    );
    const needRecentTx = rawActions.some(
      (a) => a.type === "void_exchange" || a.type === "void_transfer" || a.type === "void_expense"
    );

    const missingAudit = needAudit && !snapshot.loadedScope.audit;
    const missingCatalog = needCatalog && !snapshot.loadedScope.catalog;
    const missingCrm = needCrm && !snapshot.loadedScope.crm;
    const missingRecentTx = needRecentTx && !snapshot.loadedScope.recentTx;

    if (missingAudit || missingCatalog || missingCrm || missingRecentTx) {
      activeSnapshot = await loadFullWebsiteSnapshot({
        audit: snapshot.loadedScope.audit || missingAudit,
        catalog: snapshot.loadedScope.catalog || missingCatalog,
        crm: snapshot.loadedScope.crm || missingCrm,
        recentTx: snapshot.loadedScope.recentTx || missingRecentTx,
      });
    }
  }

  // Clone snapshot into mutable virtual state for sequential cumulative simulation across batch items!
  const vAccounts: SnapshotAccount[] = activeSnapshot.accounts.map((a) => ({ ...a }));
  const vBranches: BranchRecord[] = activeSnapshot.branches.map((b) => ({ ...b }));
  const vCategories: SnapshotCategory[] = activeSnapshot.categories.map((c) => ({ ...c }));
  const vProducts: SnapshotProduct[] = activeSnapshot.products.map((p) => ({
    ...p,
    branch_stocks: { ...p.branch_stocks },
  }));
  const vCustomers: CustomerRecord[] = activeSnapshot.customers.map((c) => ({ ...c }));
  const vDebts: SnapshotDebt[] = activeSnapshot.debts.map((d) => ({ ...d }));
  const vDeposits: SnapshotDeposit[] = activeSnapshot.deposits.map((d) => ({ ...d }));
  const vExchanges: SnapshotRecentExchange[] = activeSnapshot.recentExchanges.map((e) => ({ ...e }));
  const vTransfers: SnapshotRecentTransfer[] = (activeSnapshot.recentTransfers || []).map((t) => ({ ...t }));
  const vExpenses: SnapshotRecentExpense[] = activeSnapshot.recentExpenses.map((e) => ({ ...e }));

  let tempIdSeq = -1000;
  const items: ActionPlanItem[] = [];
  const boundedActions = rawActions.slice(0, 25);

  for (let i = 0; i < boundedActions.length; i++) {
    const raw = boundedActions[i];
    const itemId = `${planId}-item-${i + 1}`;
    const perm = checkActionPermission(raw.type, user);
    const warnings: string[] = [];
    const errors: string[] = [];
    const impacts: BalanceImpactRow[] = [];
    const details: ActionDetailRow[] = [];

    if (!perm.allowed && perm.reason) {
      errors.push(perm.reason);
    }

    const scopedBranchId =
      user && user.role !== "owner"
        ? user.branch_id
        : raw.branchId ||
          findBranchFlexible(vBranches, raw.branchId, raw.branchHint)?.id ||
          effectiveBranchId ||
          "all";

    // =========================================================================
    // A. ROUTINE DOUBLE-ENTRY FINANCIAL TRANSACTIONS (6 types)
    // =========================================================================
    if (ROUTINE_CASHIER_ACTIONS.has(raw.type)) {
      const amountVal = Number(raw.principalAmount ?? raw.amount ?? 0);
      const draft = await buildVerifiedTransactionDraft(
        {
          draftId: itemId,
          kind: raw.type as AiTransactionKind,
          principalAmount: amountVal,
          adminFee: raw.adminFee,
          feeExplicit: raw.feeExplicit ?? (raw.adminFee !== undefined && raw.adminFee !== null),
          feeSettlement: raw.feeSettlement,
          digitalAccountId: raw.digitalAccountId,
          cashAccountId: raw.cashAccountId,
          fromAccountId: raw.fromAccountId,
          toAccountId: raw.toAccountId,
          accountId: raw.accountId,
          digitalAccountHint: raw.digitalAccountHint,
          cashAccountHint: raw.cashAccountHint,
          fromAccountHint: raw.fromAccountHint,
          toAccountHint: raw.toAccountHint,
          accountHint: raw.accountHint,
          category: raw.category,
          customerName: raw.customerName,
          note: raw.note || raw.description || "",
          branchId: scopedBranchId,
        },
        vAccounts,
        vBranches
      );

      warnings.push(...draft.warnings);
      errors.push(...draft.errors);
      impacts.push(...draft.impacts);

      // Apply cumulative balance delta to virtual accounts so Item N+1 sees post-Item-N balance!
      if (errors.length === 0) {
        for (const imp of draft.impacts) {
          if (imp.accountId) {
            const target = vAccounts.find((a) => a.id === imp.accountId);
            if (target) {
              target.balance = imp.after;
              target.ledgerBalance += imp.delta;
              target.is_active = true;
            }
          } else if (imp.willCreate) {
            tempIdSeq -= 1;
            vAccounts.push({
              id: tempIdSeq,
              account_name: imp.accountName,
              balance: imp.after,
              ledgerBalance: imp.after,
              discrepancy: 0,
              image_url: detectBankIconUrl(imp.accountName),
              is_active: true,
              branch_id: draft.branchId,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
          }
        }
      }

      const badgeMap: Record<AiTransactionKind, string> = {
        exchange_cash_to_digital: "Beli Saldo",
        exchange_digital_to_cash: "Tarik Tunai",
        transfer: "Transfer Kas",
        expense: "Pengeluaran",
        cash_in_income: "Pemasukan",
        cash_in_capital: "Tambah Modal",
      };

      const toneMap: Record<AiTransactionKind, ActionPlanItem["tone"]> = {
        exchange_cash_to_digital: "primary",
        exchange_digital_to_cash: "info",
        transfer: "info",
        expense: "warning",
        cash_in_income: "success",
        cash_in_capital: "success",
      };

      items.push({
        itemId,
        index: i + 1,
        type: raw.type,
        badge: badgeMap[raw.type as AiTransactionKind],
        tone: toneMap[raw.type as AiTransactionKind],
        title: draft.title,
        subtitle: draft.subtitle,
        enabled: true,
        isDestructive: false,
        params: {
          kind: draft.kind,
          principalAmount: draft.principalAmount,
          adminFee: draft.adminFee,
          feeSettlement: draft.feeSettlement,
          digitalAccountId: draft.digitalAccountId,
          digitalAccountName: draft.impacts.find((x) => x.role === "digital")?.accountName,
          cashAccountId: draft.cashAccountId,
          cashAccountName: draft.impacts.find((x) => x.role === "cash")?.accountName,
          fromAccountId: draft.fromAccountId,
          fromAccountName: draft.impacts.find((x) => x.role === "source")?.accountName,
          toAccountId: draft.toAccountId,
          toAccountName: draft.impacts.find((x) => x.role === "target")?.accountName,
          accountId: draft.accountId,
          accountName: draft.impacts[0]?.accountName,
          category: draft.category,
          customerName: draft.customerName,
          note: draft.note,
          branchId: draft.branchId,
          autoCreateCashAccount: draft.autoCreateCashAccount,
        },
        rawAction: raw,
        impacts,
        details,
        profitImpact: draft.profitImpact,
        selisih: draft.selisih,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    // =========================================================================
    // A2. PPOB / TAGIHAN PROFIT-ONLY RECORD (record_ppob_profit)
    // For volatile PPOB apps (PLN, PDAM, BPJS, Pulsa) — records profit cleanly without touching volatile wallets!
    // =========================================================================
    if (raw.type === "record_ppob_profit") {
      const serviceName = (raw.serviceName || "Bayar Tagihan Listrik / PPOB").trim();
      const billAmount =
        raw.billAmount !== undefined && raw.billAmount !== null && Number(raw.billAmount) > 0
          ? Math.round(Number(raw.billAmount))
          : null;
      const sellingPrice =
        raw.sellingPrice !== undefined && raw.sellingPrice !== null && Number(raw.sellingPrice) > 0
          ? Math.round(Number(raw.sellingPrice))
          : null;

      let profitAmount = Math.round(Number(raw.amount ?? raw.adminFee ?? raw.principalAmount ?? 0));
      if (profitAmount <= 0 && billAmount !== null && sellingPrice !== null && sellingPrice > billAmount) {
        profitAmount = sellingPrice - billAmount;
      }

      if (profitAmount <= 0) {
        errors.push("Nominal untung PPOB/Tagihan harus lebih dari Rp 0 (atau Harga Jual > Tagihan).");
      }

      // Optional account credit: ONLY if user explicitly mentioned a target account to receive the profit
      const explicitAcc =
        raw.accountId || raw.accountHint
          ? findAccountFlexible(vAccounts, raw.accountId, raw.accountHint)
          : null;

      details.push({ label: "Layanan", value: serviceName, tone: "primary" });
      if (raw.customerName) details.push({ label: "Pelanggan", value: raw.customerName });
      if (billAmount !== null) details.push({ label: "Nominal Tagihan", value: fmtRp(billAmount) });
      if (sellingPrice !== null) details.push({ label: "Harga Jual", value: fmtRp(sellingPrice) });
      details.push({
        label: "Untung / Laba",
        value: `+${fmtRp(profitAmount)}`,
        tone: "success",
      });
      if (explicitAcc && profitAmount > 0) {
        const afterBal = explicitAcc.balance + profitAmount;
        impacts.push({
          accountId: explicitAcc.id,
          accountName: explicitAcc.account_name,
          role: "target",
          before: explicitAcc.balance,
          delta: profitAmount,
          after: afterBal,
        });
        if (errors.length === 0) {
          explicitAcc.balance = afterBal;
          explicitAcc.ledgerBalance += profitAmount;
        }
      } else {
        details.push({
          label: "Saldo Rekening",
          value: "Tidak diubah (Catat Laba Saja • Selisih Rp 0)",
          tone: "neutral",
        });
      }

      items.push({
        itemId,
        index: i + 1,
        type: "record_ppob_profit",
        badge: "Untung PPOB",
        tone: "success",
        title: `Untung ${serviceName}`,
        subtitle:
          billAmount && sellingPrice
            ? `Tagihan ${fmtRp(billAmount)} → Jual ${fmtRp(sellingPrice)} • Laba +${fmtRp(profitAmount)}`
            : `Catat laba +${fmtRp(profitAmount)}${explicitAcc ? ` (masuk ${explicitAcc.account_name})` : " (tanpa ubah saldo rekening)"}`,
        enabled: true,
        isDestructive: false,
        params: {
          serviceName,
          profitAmount,
          billAmount,
          sellingPrice,
          customerName: raw.customerName || null,
          accountId: explicitAcc?.id ?? null,
          accountName: explicitAcc?.account_name ?? null,
          branchId: scopedBranchId,
          note: raw.note || raw.description || null,
        },
        rawAction: raw,
        impacts,
        details,
        profitImpact: profitAmount,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    // =========================================================================
    // B. BALANCE ADJUSTMENT / STOCK OPNAME (adjust_balance)
    // =========================================================================
    if (raw.type === "adjust_balance") {
      const targetAcc = findAccountFlexible(vAccounts, raw.accountId, raw.accountHint || raw.accountName);
      const targetBalance =
        raw.targetBalance !== undefined && raw.targetBalance !== null
          ? Math.round(Number(raw.targetBalance))
          : raw.amount !== undefined && raw.amount !== null
            ? Math.round(Number(raw.amount))
            : NaN;

      if (!targetAcc) {
        errors.push(`Rekening "${raw.accountHint || raw.accountName || "?"}" tidak ditemukan di database.`);
      }
      if (!Number.isFinite(targetBalance) || targetBalance < 0) {
        errors.push("Nominal saldo riil tujuan tidak valid (harus angka >= Rp 0).");
      }

      let delta = 0;
      const syncHist = Boolean(raw.syncHistoricalDiscrepancy);
      if (targetAcc && Number.isFinite(targetBalance) && targetBalance >= 0) {
        delta = targetBalance - targetAcc.balance;
        impacts.push({
          accountId: targetAcc.id,
          accountName: targetAcc.account_name,
          role: isCashAccountName(targetAcc.account_name) ? "cash" : "digital",
          before: targetAcc.balance,
          delta,
          after: targetBalance,
        });

        if (delta === 0 && !syncHist) {
          warnings.push(`Saldo ${targetAcc.account_name} saat ini sudah sama dengan ${fmtRp(targetBalance)}.`);
        }
        if (targetAcc.discrepancy !== 0) {
          if (syncHist) {
            details.push({
              label: "Sinkron Selisih Historis",
              value: `${fmtSignedRp(targetAcc.discrepancy)} → Rp 0`,
              tone: "success",
            });
          } else {
            warnings.push(
              `Rekening ini memiliki selisih historis buku mutasi ${fmtSignedRp(targetAcc.discrepancy)}. Penyesuaian saldo ini tidak menambah selisih baru (mutasi penyesuaian ${fmtSignedRp(delta)} tercatat rapi).`
            );
          }
        }

        if (errors.length === 0) {
          targetAcc.balance = targetBalance;
          if (syncHist) {
            targetAcc.ledgerBalance = targetBalance;
            targetAcc.discrepancy = 0;
          } else {
            targetAcc.ledgerBalance += delta;
          }
        }
      }

      const reason =
        (raw.reason || raw.note || "").trim() ||
        (targetAcc ? `Penyesuaian / Opname Saldo ${targetAcc.account_name} ke ${fmtRp(targetBalance)}` : "Penyesuaian Saldo");

      items.push({
        itemId,
        index: i + 1,
        type: "adjust_balance",
        badge: "Penyesuaian Saldo",
        tone: "warning",
        title: `Opname Saldo: ${targetAcc?.account_name || raw.accountHint || "?"}`,
        subtitle: targetAcc && Number.isFinite(targetBalance)
          ? `Sesuaikan dari ${fmtRp(impacts[0]?.before ?? 0)} → ${fmtRp(targetBalance)} (${fmtSignedRp(delta)}) + catat mutasi penyesuaian`
          : reason,
        enabled: true,
        isDestructive: false,
        params: {
          accountId: targetAcc?.id ?? null,
          accountName: targetAcc?.account_name ?? raw.accountHint ?? null,
          targetBalance: Number.isFinite(targetBalance) ? targetBalance : 0,
          reason,
          syncHistoricalDiscrepancy: syncHist,
        },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    // =========================================================================
    // C. SYNC HISTORICAL LEDGER DISCREPANCY (sync_ledger)
    // =========================================================================
    if (raw.type === "sync_ledger") {
      const wantsAll =
        !raw.accountId &&
        (!raw.accountHint || /^(?:all|semua|seluruh)$/i.test(raw.accountHint.trim()));
      const targets = wantsAll
        ? vAccounts.filter((a) => a.discrepancy !== 0)
        : [findAccountFlexible(vAccounts, raw.accountId, raw.accountHint)].filter(
            (x): x is SnapshotAccount => Boolean(x)
          );

      if (targets.length === 0) {
        if (wantsAll) {
          warnings.push("Semua rekening sudah seimbang (Selisih Buku Mutasi Rp 0). Tidak ada yang perlu disinkronkan.");
        } else {
          errors.push(`Rekening "${raw.accountHint || "?"}" tidak ditemukan.`);
        }
      } else {
        for (const t of targets) {
          if (t.discrepancy === 0) {
            warnings.push(`Rekening ${t.account_name} sudah seimbang (Selisih Rp 0).`);
          } else {
            details.push({
              label: t.account_name,
              value: `Selisih ${fmtSignedRp(t.discrepancy)} → Rp 0 (Saldo tetap ${fmtRp(t.balance)})`,
              tone: "success",
            });
            if (errors.length === 0) {
              t.ledgerBalance = t.balance;
              t.discrepancy = 0;
            }
          }
        }
      }

      items.push({
        itemId,
        index: i + 1,
        type: "sync_ledger",
        badge: "Sinkron Audit",
        tone: "info",
        title: wantsAll
          ? `Sinkronkan Buku Mutasi (${targets.length} Rekening)`
          : `Sinkronkan Buku Mutasi: ${targets[0]?.account_name || raw.accountHint || "?"}`,
        subtitle: "Menambahkan jurnal penyeimbang historis agar Saldo Riil = Saldo Buku Mutasi (Selisih Rp 0)",
        enabled: true,
        isDestructive: false,
        params: {
          accountIds: targets.map((t) => t.id),
          accountNames: targets.map((t) => t.account_name),
        },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0 && targets.some((t) => t.discrepancy !== 0 || details.length > 0),
        status: "pending",
      });
      continue;
    }

    // =========================================================================
    // D. CREATE / UPDATE ACCOUNT / ENSURE CASH
    // =========================================================================
    if (raw.type === "create_account") {
      const name = (raw.accountName || raw.accountHint || "").trim();
      const initBal = Math.max(0, Math.round(Number(raw.initialBalance ?? raw.amount ?? raw.targetBalance ?? 0)));
      const br = findBranchFlexible(vBranches, raw.branchId, raw.branchHint);
      const branchId = user && user.role !== "owner" ? user.branch_id : br?.id || "all";
      const iconUrl = raw.imageUrl || detectBankIconUrl(name);

      if (!name) errors.push("Nama rekening baru wajib disebutkan.");
      if (name && vAccounts.some((a) => a.account_name.toLowerCase() === name.toLowerCase())) {
        warnings.push(`Rekening dengan nama "${name}" sudah ada di database — pastikan bukan duplikat.`);
      }

      details.push(
        { label: "Nama Rekening", value: name || "-", tone: "primary" },
        { label: "Saldo Awal", value: fmtRp(initBal), tone: initBal > 0 ? "success" : "neutral" },
        { label: "Cabang", value: br ? br.name : "Tergabung (Semua Cabang)" },
        { label: "Ikon Otomatis", value: iconUrl ? iconUrl.replace("/bank-icons/", "") : "Default" }
      );

      if (errors.length === 0) {
        tempIdSeq -= 1;
        vAccounts.push({
          id: tempIdSeq,
          account_name: name,
          balance: initBal,
          ledgerBalance: initBal,
          discrepancy: 0,
          image_url: iconUrl,
          is_active: raw.isActive ?? true,
          branch_id: branchId,
          branch_name: br?.name || "Tergabung (Semua Cabang)",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }

      items.push({
        itemId,
        index: i + 1,
        type: "create_account",
        badge: "Tambah Rekening",
        tone: "success",
        title: `Buat Rekening Baru: ${name || "?"}`,
        subtitle: `Saldo awal ${fmtRp(initBal)} • ${br ? br.name : "Semua Cabang"}`,
        enabled: true,
        isDestructive: false,
        params: { accountName: name, initialBalance: initBal, branchId, imageUrl: iconUrl, isActive: raw.isActive ?? true },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "update_account") {
      const targetAcc = findAccountFlexible(vAccounts, raw.accountId, raw.accountHint || raw.accountName);
      if (!targetAcc) {
        errors.push(`Rekening "${raw.accountHint || raw.accountName || "?"}" tidak ditemukan.`);
      } else {
        const nextName = (raw.newAccountName || "").trim() || targetAcc.account_name;
        const nextActive = raw.isActive !== undefined && raw.isActive !== null ? Boolean(raw.isActive) : targetAcc.is_active;
        const br = raw.branchId || raw.branchHint ? findBranchFlexible(vBranches, raw.branchId, raw.branchHint) : null;
        const nextBranchId =
          raw.branchId === "all" || (raw.branchHint && /semua/i.test(raw.branchHint))
            ? "all"
            : br?.id || targetAcc.branch_id;
        const nextIcon = raw.imageUrl !== undefined ? raw.imageUrl : detectBankIconUrl(nextName) || targetAcc.image_url;

        if (nextName !== targetAcc.account_name) {
          details.push({ label: "Nama", value: `${targetAcc.account_name} → ${nextName}`, tone: "primary" });
        }
        if (nextActive !== targetAcc.is_active) {
          details.push({
            label: "Status",
            value: nextActive ? "Diaktifkan" : "Dinonaktifkan",
            tone: nextActive ? "success" : "warning",
          });
        }
        if (nextBranchId !== targetAcc.branch_id) {
          details.push({ label: "Cabang", value: nextBranchId === "all" ? "Semua Cabang" : br?.name || nextBranchId });
        }
        if (details.length === 0) {
          warnings.push("Tidak ada perubahan atribut rekening yang terdeteksi.");
        }

        if (errors.length === 0) {
          targetAcc.account_name = nextName;
          targetAcc.is_active = nextActive;
          targetAcc.branch_id = nextBranchId;
          targetAcc.image_url = nextIcon;
        }

        items.push({
          itemId,
          index: i + 1,
          type: "update_account",
          badge: "Ubah Rekening",
          tone: "info",
          title: `Update Rekening: ${targetAcc.account_name}`,
          subtitle: details.map((d) => `${d.label}: ${d.value}`).join(" • ") || "Perbarui info rekening",
          enabled: true,
          isDestructive: !nextActive,
          params: {
            accountId: targetAcc.id,
            accountName: targetAcc.account_name,
            newAccountName: nextName,
            isActive: nextActive,
            branchId: nextBranchId,
            imageUrl: nextIcon,
          },
          rawAction: raw,
          impacts,
          details,
          profitImpact: 0,
          selisih: 0,
          warnings,
          errors,
          canExecute: errors.length === 0,
          status: "pending",
        });
        continue;
      }

      items.push({
        itemId,
        index: i + 1,
        type: "update_account",
        badge: "Ubah Rekening",
        tone: "danger",
        title: `Update Rekening: ${raw.accountHint || "?"}`,
        subtitle: errors[0] || "Rekening tidak ditemukan",
        enabled: true,
        isDestructive: false,
        params: {},
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: false,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "ensure_cash") {
      const br = findBranchFlexible(vBranches, raw.branchId, raw.branchHint);
      const targetBranchId = user && user.role !== "owner" ? user.branch_id : br?.id || scopedBranchId;
      details.push({
        label: "Target Cabang",
        value: br ? br.name : targetBranchId === "all" ? "Utama (Semua Cabang)" : targetBranchId,
      });
      items.push({
        itemId,
        index: i + 1,
        type: "ensure_cash",
        badge: "Laci Kas Tunai",
        tone: "success",
        title: "Aktifkan / Buat Laci Kas Tunai",
        subtitle: `Pastikan laci Kas Tunai aktif untuk ${br ? br.name : "cabang aktif"}`,
        enabled: true,
        isDestructive: false,
        params: { branchId: targetBranchId },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    // =========================================================================
    // E. VOID EXCHANGE / TRANSFER / EXPENSE
    // =========================================================================
    const rawRefUpper = (raw.referenceNo || "").trim().toUpperCase();
    const effectiveVoidType =
      raw.type === "void_exchange" && (rawRefUpper.startsWith("TF-") || rawRefUpper.startsWith("TRF-"))
        ? "void_transfer"
        : raw.type === "void_transfer" && rawRefUpper.startsWith("EX-")
          ? "void_exchange"
          : raw.type;

    if (effectiveVoidType === "void_transfer") {
      const hasExplicitRef = Boolean(raw.recordId || raw.referenceNo);
      const matchTf =
        (raw.recordId ? vTransfers.find((t) => t.id === Number(raw.recordId)) : null) ||
        (raw.referenceNo
          ? vTransfers.find((t) => t.reference_no.toLowerCase() === raw.referenceNo!.trim().toLowerCase())
          : null) ||
        (!hasExplicitRef ? vTransfers.find((t) => !t.is_voided) : null) ||
        null;

      if (!matchTf) {
        errors.push(
          hasExplicitRef
            ? `Transaksi transfer "${raw.referenceNo || `#${raw.recordId}`}" tidak ditemukan di riwayat terbaru.`
            : "Transaksi transfer antar kas yang akan dibatalkan tidak ditemukan."
        );
      } else if (matchTf.is_voided) {
        errors.push(`Transfer ${matchTf.reference_no} sudah pernah dibatalkan sebelumnya.`);
      } else {
        const fromAcc = vAccounts.find((a) => a.id === matchTf.from_account_id);
        const toAcc = vAccounts.find((a) => a.id === matchTf.to_account_id);
        const refundSender = matchTf.total_deducted || matchTf.amount + matchTf.transfer_fee;

        if (toAcc && toAcc.balance < matchTf.amount) {
          errors.push(
            `Saldo ${toAcc.account_name} (${fmtRp(toAcc.balance)}) tidak cukup untuk membatalkan transfer ${matchTf.reference_no} (butuh ${fmtRp(matchTf.amount)}).`
          );
        } else {
          if (fromAcc) {
            const before = fromAcc.balance;
            const after = before + refundSender;
            impacts.push({
              accountId: fromAcc.id,
              accountName: fromAcc.account_name,
              role: "source",
              before,
              delta: refundSender,
              after,
            });
            fromAcc.balance = after;
            fromAcc.ledgerBalance += refundSender;
          }
          if (toAcc) {
            const before = toAcc.balance;
            const after = before - matchTf.amount;
            impacts.push({
              accountId: toAcc.id,
              accountName: toAcc.account_name,
              role: "target",
              before,
              delta: -matchTf.amount,
              after,
            });
            toAcc.balance = after;
            toAcc.ledgerBalance -= matchTf.amount;
          }
          details.push(
            { label: "No. Ref", value: matchTf.reference_no, tone: "danger" },
            { label: "Jenis", value: "Transfer Antar Kas" },
            {
              label: "Nominal / Admin",
              value: `${fmtRp(matchTf.amount)} / ${fmtRp(matchTf.transfer_fee)}`,
            },
            { label: "Rekening", value: `${matchTf.from_account_name} → ${matchTf.to_account_name}` }
          );
          matchTf.is_voided = true;
        }
      }

      const reason = (raw.reason || raw.note || "Dibatalkan via Asisten AI").trim();
      items.push({
        itemId,
        index: i + 1,
        type: "void_transfer",
        badge: "Batal Transfer",
        tone: "danger",
        title: `Batalkan Transfer: ${matchTf?.reference_no || raw.referenceNo || `#${raw.recordId || "?"}`}`,
        subtitle: `Alasan: ${reason} • Saldo pengirim & penerima dikembalikan tepat seperti semula`,
        enabled: true,
        isDestructive: true,
        params: {
          recordId: matchTf?.id ?? raw.recordId ?? null,
          referenceNo: matchTf?.reference_no ?? raw.referenceNo ?? null,
          reason,
        },
        rawAction: { ...raw, type: "void_transfer" },
        impacts,
        details,
        profitImpact: matchTf ? matchTf.transfer_fee : 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (effectiveVoidType === "void_exchange") {
      const hasExplicitRef = Boolean(raw.recordId || raw.referenceNo);
      const matchEx =
        (raw.recordId ? vExchanges.find((e) => e.id === Number(raw.recordId)) : null) ||
        (raw.referenceNo
          ? vExchanges.find((e) => e.reference_no.toLowerCase() === raw.referenceNo!.trim().toLowerCase())
          : null) ||
        (!hasExplicitRef ? vExchanges.find((e) => !e.is_voided) : null) ||
        null;

      if (!matchEx) {
        errors.push(
          hasExplicitRef
            ? `Transaksi tukar saldo "${raw.referenceNo || `#${raw.recordId}`}" tidak ditemukan di riwayat terbaru.`
            : "Transaksi tukar saldo yang akan dibatalkan tidak ditemukan."
        );
      } else if (matchEx.is_voided) {
        errors.push(`Transaksi ${matchEx.reference_no} sudah pernah dibatalkan sebelumnya.`);
      } else {
        details.push(
          { label: "No. Ref", value: matchEx.reference_no, tone: "danger" },
          { label: "Jenis", value: matchEx.type === "cash_to_digital" ? "Beli Saldo" : "Tarik Tunai" },
          { label: "Pokok / Admin", value: `${fmtRp(matchEx.principal_amount)} / ${fmtRp(matchEx.admin_fee)}` },
          { label: "Rekening", value: `${matchEx.digital_account_name} ↔ ${matchEx.cash_account_name}` }
        );
        matchEx.is_voided = true;
      }

      const reason = (raw.reason || raw.note || "Dibatalkan via Asisten AI").trim();
      items.push({
        itemId,
        index: i + 1,
        type: "void_exchange",
        badge: "Batal Transaksi",
        tone: "danger",
        title: `Batalkan Transaksi: ${matchEx?.reference_no || raw.referenceNo || `#${raw.recordId || "?"}`}`,
        subtitle: `Alasan: ${reason} • Saldo semua rekening dikembalikan tepat seperti semula`,
        enabled: true,
        isDestructive: true,
        params: { recordId: matchEx?.id ?? raw.recordId ?? null, referenceNo: matchEx?.reference_no ?? null, reason },
        rawAction: raw,
        impacts,
        details,
        profitImpact: matchEx ? -matchEx.admin_fee : 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (effectiveVoidType === "void_expense") {
      const hasExplicitId = Boolean(raw.recordId);
      const matchExp =
        (raw.recordId ? vExpenses.find((e) => e.id === Number(raw.recordId)) : null) ||
        (!hasExplicitId ? vExpenses.find((e) => !e.is_voided) : null) ||
        null;

      if (!matchExp) {
        errors.push(
          hasExplicitId
            ? `Data pengeluaran #${raw.recordId} tidak ditemukan di riwayat terbaru.`
            : "Data pengeluaran yang akan dibatalkan tidak ditemukan."
        );
      } else if (matchExp.is_voided) {
        errors.push(`Pengeluaran #${matchExp.id} sudah pernah dibatalkan sebelumnya.`);
      } else {
        details.push(
          { label: "ID / Kategori", value: `EXP-${matchExp.id} (${matchExp.category})`, tone: "danger" },
          { label: "Nominal Dikembalikan", value: fmtRp(matchExp.amount), tone: "success" },
          ...(matchExp.account_name ? [{ label: "Rekening", value: matchExp.account_name }] : [])
        );
        matchExp.is_voided = true;
      }

      const reason = (raw.reason || raw.note || "Dibatalkan via Asisten AI").trim();
      items.push({
        itemId,
        index: i + 1,
        type: "void_expense",
        badge: "Batal Pengeluaran",
        tone: "danger",
        title: `Batalkan Pengeluaran: EXP-${matchExp?.id || raw.recordId || "?"}`,
        subtitle: `Alasan: ${reason} • Saldo rekening dikembalikan otomatis`,
        enabled: true,
        isDestructive: true,
        params: { recordId: matchExp?.id ?? raw.recordId ?? null, reason },
        rawAction: raw,
        impacts,
        details,
        profitImpact: matchExp ? matchExp.amount : 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    // =========================================================================
    // F. POS RETAIL CHECKOUT (pos_checkout)
    // =========================================================================
    if (raw.type === "pos_checkout") {
      const reqItems = Array.isArray(raw.items) ? raw.items : [];
      if (reqItems.length === 0 && (raw.productId || raw.productHint)) {
        reqItems.push({ productId: raw.productId, productHint: raw.productHint, quantity: Number(raw.stock || 1) });
      }
      if (reqItems.length === 0) {
        errors.push("Daftar produk untuk transaksi POS belum disebutkan.");
      }

      const targetBranch =
        scopedBranchId && scopedBranchId !== "all" ? scopedBranchId : vBranches[0]?.id || "cabang-1";
      const resolvedItems: Array<{ productId: number; productName: string; qty: number; price: number; subtotal: number; profit: number }> = [];
      let totalAmount = 0;
      let totalProfit = 0;

      for (const reqIt of reqItems) {
        const prod = findProductFlexible(vProducts, reqIt.productId, reqIt.productHint);
        const qty = Math.max(1, Math.floor(Number(reqIt.quantity || 1)));
        if (!prod) {
          errors.push(`Produk "${reqIt.productHint || reqIt.productId || "?"}" tidak ditemukan di katalog.`);
          continue;
        }
        const isUnlimited = prod.stock_mode === "unlimited";
        const avail = prod.branch_stocks[targetBranch] ?? prod.stock;
        if (!isUnlimited && avail < qty) {
          errors.push(`Stok ${prod.name} tidak cukup (tersedia ${avail}, diminta ${qty}).`);
          continue;
        }
        const subtotal = prod.price * qty;
        const profit = (prod.price - prod.cost_price) * qty;
        totalAmount += subtotal;
        totalProfit += profit;
        resolvedItems.push({ productId: prod.id, productName: prod.name, qty, price: prod.price, subtotal, profit });
        details.push({
          label: `${prod.name} x${qty}`,
          value: isUnlimited ? `${fmtRp(subtotal)} (Non-Stok)` : fmtRp(subtotal),
          tone: "primary",
        });

        if (errors.length === 0 && !isUnlimited) {
          prod.branch_stocks[targetBranch] = Math.max(0, avail - qty);
          prod.stock = Math.max(0, prod.stock - qty);
        }
      }

      const payMethod = raw.paymentMethod || "cash";
      const payAcc =
        findAccountFlexible(vAccounts, raw.accountId, raw.accountHint, {
          preferCash: payMethod === "cash",
          preferDigital: payMethod !== "cash",
        }) ||
        vAccounts.find((a) => a.is_active && (payMethod === "cash" ? isCashAccountName(a.account_name) : !isCashAccountName(a.account_name))) ||
        vAccounts.find((a) => a.is_active) ||
        null;

      if (!payAcc) {
        errors.push("Belum ada rekening aktif penerima pembayaran POS.");
      } else if (totalAmount > 0) {
        const afterBal = payAcc.balance + totalAmount;
        impacts.push({
          accountId: payAcc.id,
          accountName: payAcc.account_name,
          role: "target",
          before: payAcc.balance,
          delta: totalAmount,
          after: afterBal,
        });
        if (errors.length === 0) {
          payAcc.balance = afterBal;
          payAcc.ledgerBalance += totalAmount;
        }
      }

      const customer = raw.customerId || raw.customerName
        ? findCustomerFlexible(vCustomers, raw.customerId, raw.customerName)
        : null;
      const paymentVal = Math.max(totalAmount, Math.round(Number(raw.payment ?? totalAmount)));

      items.push({
        itemId,
        index: i + 1,
        type: "pos_checkout",
        badge: "Kasir POS",
        tone: "success",
        title: `Penjualan Ritel (${resolvedItems.length} Produk)`,
        subtitle: `Total ${fmtRp(totalAmount)} via ${payAcc?.account_name || payMethod} • Laba kotor ${fmtRp(totalProfit)}`,
        enabled: true,
        isDestructive: false,
        params: {
          items: resolvedItems.map((x) => ({ productId: x.productId, productName: x.productName, quantity: x.qty })),
          accountId: payAcc?.id ?? null,
          accountName: payAcc?.account_name ?? null,
          paymentMethod: payMethod,
          payment: paymentVal,
          customerId: customer?.id ?? null,
          branchId: targetBranch,
        },
        rawAction: raw,
        impacts,
        details,
        profitImpact: totalProfit,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0 && resolvedItems.length > 0,
        status: "pending",
      });
      continue;
    }

    // =========================================================================
    // G. CATEGORIES (create / update / delete)
    // =========================================================================
    if (raw.type === "create_category") {
      const catName = (raw.categoryName || raw.categoryHint || "").trim();
      if (!catName) errors.push("Nama kategori baru wajib diisi.");
      if (catName && vCategories.some((c) => c.name.toLowerCase() === catName.toLowerCase())) {
        errors.push(`Kategori "${catName}" sudah ada.`);
      }
      details.push({ label: "Nama Kategori", value: catName || "-", tone: "primary" });
      if (errors.length === 0) {
        tempIdSeq -= 1;
        vCategories.push({ id: tempIdSeq, name: catName, product_count: 0 });
      }
      items.push({
        itemId,
        index: i + 1,
        type: "create_category",
        badge: "Tambah Kategori",
        tone: "success",
        title: `Buat Kategori: ${catName || "?"}`,
        subtitle: "Kategori baru siap dipakai untuk produk katalog",
        enabled: true,
        isDestructive: false,
        params: { categoryName: catName },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "update_category") {
      const cat = findCategoryFlexible(vCategories, raw.categoryId, raw.categoryHint || raw.categoryName);
      const nextName = (raw.newCategoryName || "").trim();
      if (!cat) errors.push(`Kategori "${raw.categoryHint || "?"}" tidak ditemukan.`);
      if (!nextName) errors.push("Nama kategori baru wajib disebutkan.");
      if (cat && nextName) {
        details.push({ label: "Perubahan Nama", value: `${cat.name} → ${nextName}`, tone: "primary" });
        if (errors.length === 0) cat.name = nextName;
      }
      items.push({
        itemId,
        index: i + 1,
        type: "update_category",
        badge: "Ubah Kategori",
        tone: "info",
        title: `Ubah Kategori: ${cat?.name || raw.categoryHint || "?"}`,
        subtitle: nextName ? `Menjadi "${nextName}"` : "Nama baru belum diisi",
        enabled: true,
        isDestructive: false,
        params: { categoryId: cat?.id ?? null, oldName: cat?.name ?? null, newCategoryName: nextName },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "delete_category") {
      const cat = findCategoryFlexible(vCategories, raw.categoryId, raw.categoryHint || raw.categoryName);
      if (!cat) {
        errors.push(`Kategori "${raw.categoryHint || "?"}" tidak ditemukan.`);
      } else if (cat.product_count > 0) {
        errors.push(`Kategori "${cat.name}" masih dipakai oleh ${cat.product_count} produk sehingga tidak bisa dihapus.`);
      } else {
        details.push({ label: "Kategori Dihapus", value: cat.name, tone: "danger" });
      }
      items.push({
        itemId,
        index: i + 1,
        type: "delete_category",
        badge: "Hapus Kategori",
        tone: "danger",
        title: `Hapus Kategori: ${cat?.name || raw.categoryHint || "?"}`,
        subtitle: "Menghapus kategori secara permanen dari katalog",
        enabled: true,
        isDestructive: true,
        params: { categoryId: cat?.id ?? null, categoryName: cat?.name ?? null },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    // =========================================================================
    // H. PRODUCTS & BRANCH STOCKS
    // =========================================================================
    if (raw.type === "create_product") {
      const name = (raw.productName || raw.productHint || "").trim();
      const price = Math.max(0, Math.round(Number(raw.price ?? 0)));
      const costPrice = Math.max(0, Math.round(Number(raw.costPrice ?? Math.round(price * 0.8))));
      const looksDigital = /\b(?:diamond|free\s*fire|ff|mlbb|mobile\s*legend|token|pln|pulsa|top\s*up|topup|pubg|roblox|genshin|bpjs|pdam|jasa)\b/i.test(name);
      const stockMode: "tracked" | "unlimited" =
        raw.stockMode === "unlimited" || raw.stockMode === "tracked"
          ? raw.stockMode
          : (raw.stock === undefined || raw.stock === null || Number(raw.stock) === 0) && looksDigital
            ? "unlimited"
            : "tracked";
      const stock = stockMode === "unlimited" ? 0 : Math.max(0, Math.floor(Number(raw.stock ?? 0)));
      const existingCat =
        findCategoryFlexible(vCategories, raw.categoryId, raw.categoryHint || raw.categoryName) ||
        vCategories[0] ||
        null;
      const newCatName = !existingCat ? (raw.categoryName || raw.categoryHint || "Umum").trim() : null;
      const code = (raw.productCode || "").trim() || `PRD-${Date.now().toString().slice(-6)}-${i + 1}`;
      const barcode = (raw.barcode || "").trim() || code;

      if (!name) errors.push("Nama produk wajib diisi.");
      if (price <= 0) errors.push("Harga jual produk harus lebih dari Rp 0.");
      if (costPrice > price && price > 0) {
        errors.push(`Harga modal (${fmtRp(costPrice)}) tidak boleh lebih besar dari harga jual (${fmtRp(price)}).`);
      }
      if (raw.costPrice === undefined || raw.costPrice === null) {
        warnings.push(`Harga modal tidak disebutkan — otomatis diperkirakan ${fmtRp(costPrice)} (bisa diubah kapan saja).`);
      }

      details.push(
        { label: "Produk", value: name || "-", tone: "primary" },
        { label: "Harga Jual", value: fmtRp(price), tone: "success" },
        { label: "Harga Modal", value: fmtRp(costPrice) },
        {
          label: "Status Stok",
          value: stockMode === "unlimited" ? "∞ Non-Stok (Digital / Unlimited)" : `Stok Fisik (${stock} pcs)`,
          tone: stockMode === "unlimited" ? "primary" : undefined,
        },
        { label: "Kategori", value: existingCat ? existingCat.name : `${newCatName} (baru)` }
      );

      if (errors.length === 0) {
        let catId = existingCat?.id ?? null;
        if (!existingCat && newCatName) {
          tempIdSeq -= 1;
          catId = tempIdSeq;
          vCategories.push({ id: catId, name: newCatName, product_count: 1 });
        }
        tempIdSeq -= 1;
        vProducts.push({
          id: tempIdSeq,
          category_id: catId,
          category_name: existingCat?.name || newCatName,
          name,
          product_code: code,
          barcode,
          cost_price: costPrice,
          price,
          stock,
          stock_mode: stockMode,
          image_url: null,
          description: raw.description || null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          branch_stocks: stockMode === "unlimited" ? {} : { [scopedBranchId !== "all" ? scopedBranchId : vBranches[0]?.id || "cabang-1"]: stock },
        });
      }

      items.push({
        itemId,
        index: i + 1,
        type: "create_product",
        badge: "Tambah Produk",
        tone: "success",
        title: `Tambah Produk: ${name || "?"}`,
        subtitle: `Jual ${fmtRp(price)} • Modal ${fmtRp(costPrice)} • ${stockMode === "unlimited" ? "∞ Non-Stok (Digital)" : `Stok ${stock} pcs`}`,
        enabled: true,
        isDestructive: false,
        params: {
          name,
          productCode: code,
          barcode,
          categoryId: existingCat?.id ?? null,
          categoryName: existingCat?.name || newCatName || "Umum",
          costPrice,
          price,
          stock,
          stockMode,
          description: raw.description || null,
          branchId: scopedBranchId !== "all" ? scopedBranchId : vBranches[0]?.id || "cabang-1",
        },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "update_product") {
      const prod = findProductFlexible(vProducts, raw.productId, raw.productHint || raw.productName);
      if (!prod) {
        errors.push(`Produk "${raw.productHint || raw.productName || "?"}" tidak ditemukan.`);
      } else {
        const nextName = (raw.productName && raw.productName !== prod.name && raw.productHint ? raw.productName : undefined) || prod.name;
        const nextPrice = raw.price !== undefined && raw.price !== null ? Math.round(Number(raw.price)) : prod.price;
        const nextCost = raw.costPrice !== undefined && raw.costPrice !== null ? Math.round(Number(raw.costPrice)) : prod.cost_price;
        const nextStockMode: "tracked" | "unlimited" =
          raw.stockMode === "unlimited" || raw.stockMode === "tracked" ? raw.stockMode : prod.stock_mode;
        const nextStock =
          nextStockMode === "unlimited"
            ? 0
            : raw.stock !== undefined && raw.stock !== null
              ? Math.max(0, Math.floor(Number(raw.stock)))
              : raw.stockDelta !== undefined && raw.stockDelta !== null
                ? Math.max(0, prod.stock + Math.floor(Number(raw.stockDelta)))
                : prod.stock;
        const cat = raw.categoryId || raw.categoryHint ? findCategoryFlexible(vCategories, raw.categoryId, raw.categoryHint) : null;
        const nextCatId = cat ? cat.id : prod.category_id;

        if (nextPrice !== prod.price) details.push({ label: "Harga Jual", value: `${fmtRp(prod.price)} → ${fmtRp(nextPrice)}`, tone: "primary" });
        if (nextCost !== prod.cost_price) details.push({ label: "Harga Modal", value: `${fmtRp(prod.cost_price)} → ${fmtRp(nextCost)}` });
        if (nextStockMode !== prod.stock_mode) {
          details.push({
            label: "Status Stok",
            value: `${prod.stock_mode === "unlimited" ? "∞ Non-Stok" : "Stok Fisik"} → ${nextStockMode === "unlimited" ? "∞ Non-Stok (Digital)" : "Stok Fisik"}`,
            tone: "success",
          });
        }
        if (nextStockMode === "tracked" && nextStock !== prod.stock) details.push({ label: "Stok Total", value: `${prod.stock} → ${nextStock} pcs`, tone: "success" });
        if (cat && cat.id !== prod.category_id) details.push({ label: "Kategori", value: cat.name });
        if (details.length === 0) warnings.push("Tidak ada perubahan atribut produk yang berbeda dari nilai saat ini.");

        if (errors.length === 0) {
          prod.name = nextName;
          prod.price = nextPrice;
          prod.cost_price = nextCost;
          prod.stock = nextStock;
          prod.stock_mode = nextStockMode;
          prod.category_id = nextCatId;
        }

        items.push({
          itemId,
          index: i + 1,
          type: "update_product",
          badge: "Ubah Produk",
          tone: "info",
          title: `Update Produk: ${prod.name}`,
          subtitle: details.map((d) => `${d.label}: ${d.value}`).join(" • ") || "Perbarui data produk",
          enabled: true,
          isDestructive: false,
          params: {
            productId: prod.id,
            productName: prod.name,
            nextName,
            price: nextPrice,
            costPrice: nextCost,
            stock: nextStock,
            stockMode: nextStockMode,
            categoryId: nextCatId,
            description: raw.description !== undefined ? raw.description : prod.description,
          },
          rawAction: raw,
          impacts,
          details,
          profitImpact: 0,
          selisih: 0,
          warnings,
          errors,
          canExecute: errors.length === 0,
          status: "pending",
        });
        continue;
      }

      items.push({
        itemId,
        index: i + 1,
        type: "update_product",
        badge: "Ubah Produk",
        tone: "danger",
        title: `Update Produk: ${raw.productHint || "?"}`,
        subtitle: errors[0],
        enabled: true,
        isDestructive: false,
        params: {},
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: false,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "update_branch_stock") {
      const prod = findProductFlexible(vProducts, raw.productId, raw.productHint || raw.productName);
      const br = findBranchFlexible(vBranches, raw.branchId, raw.branchHint) || vBranches.find((b) => b.id === scopedBranchId) || vBranches[0] || null;
      if (!prod) errors.push(`Produk "${raw.productHint || "?"}" tidak ditemukan.`);
      if (!br) errors.push("Cabang tujuan pengaturan stok tidak ditemukan.");

      let beforeStock = 0;
      let nextStock = 0;
      if (prod && br) {
        beforeStock = prod.branch_stocks[br.id] ?? 0;
        if (raw.stock !== undefined && raw.stock !== null) {
          nextStock = Math.max(0, Math.floor(Number(raw.stock)));
        } else if (raw.stockDelta !== undefined && raw.stockDelta !== null) {
          nextStock = Math.max(0, beforeStock + Math.floor(Number(raw.stockDelta)));
        } else {
          errors.push("Jumlah stok baru atau perubahan stok (+ / -) belum disebutkan.");
        }
        details.push(
          { label: "Produk", value: prod.name, tone: "primary" },
          { label: "Cabang", value: br.name },
          { label: "Stok", value: `${beforeStock} → ${nextStock} pcs`, tone: nextStock >= beforeStock ? "success" : "warning" }
        );
        if (errors.length === 0) {
          prod.branch_stocks[br.id] = nextStock;
          prod.stock = Object.values(prod.branch_stocks).reduce((s, v) => s + v, 0);
        }
      }

      items.push({
        itemId,
        index: i + 1,
        type: "update_branch_stock",
        badge: "Stok Cabang",
        tone: "info",
        title: `Atur Stok: ${prod?.name || raw.productHint || "?"}`,
        subtitle: br ? `${br.name}: ${beforeStock} → ${nextStock} pcs` : "Atur stok cabang",
        enabled: true,
        isDestructive: false,
        params: { productId: prod?.id ?? null, productName: prod?.name ?? null, branchId: br?.id ?? null, stock: nextStock },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "delete_product") {
      const prod = findProductFlexible(vProducts, raw.productId, raw.productHint || raw.productName);
      if (!prod) {
        errors.push(`Produk "${raw.productHint || "?"}" tidak ditemukan.`);
      } else {
        details.push(
          { label: "Produk Dihapus", value: prod.name, tone: "danger" },
          { label: "Kode / Harga", value: `${prod.product_code} • ${fmtRp(prod.price)}` }
        );
      }
      items.push({
        itemId,
        index: i + 1,
        type: "delete_product",
        badge: "Hapus Produk",
        tone: "danger",
        title: `Hapus Produk: ${prod?.name || raw.productHint || "?"}`,
        subtitle: "Menghapus produk secara permanen dari katalog",
        enabled: true,
        isDestructive: true,
        params: { productId: prod?.id ?? null, productName: prod?.name ?? null },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    // =========================================================================
    // I. CUSTOMERS, DEBTS & DEPOSITS
    // =========================================================================
    if (raw.type === "create_customer") {
      const custName = (raw.customerName || "").trim();
      if (!custName) errors.push("Nama pelanggan wajib diisi.");
      details.push({ label: "Nama Pelanggan", value: custName || "-", tone: "primary" });
      if (raw.phone) details.push({ label: "No. HP", value: raw.phone });
      if (raw.address) details.push({ label: "Alamat", value: raw.address });
      if (errors.length === 0) {
        tempIdSeq -= 1;
        vCustomers.push({
          id: tempIdSeq,
          name: custName,
          phone: raw.phone || null,
          email: raw.email || null,
          address: raw.address || null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
      items.push({
        itemId,
        index: i + 1,
        type: "create_customer",
        badge: "Tambah Pelanggan",
        tone: "success",
        title: `Daftar Pelanggan: ${custName || "?"}`,
        subtitle: [raw.phone, raw.address].filter(Boolean).join(" • ") || "Data pelanggan baru",
        enabled: true,
        isDestructive: false,
        params: { name: custName, phone: raw.phone || null, email: raw.email || null, address: raw.address || null },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "create_debt") {
      const amount = Math.round(Number(raw.amount ?? raw.principalAmount ?? 0));
      const existingCust = findCustomerFlexible(vCustomers, raw.customerId, raw.customerName);
      const custName = existingCust?.name || (raw.customerName || "").trim();
      if (!custName) errors.push("Nama pelanggan untuk catatan hutang wajib disebutkan.");
      if (amount <= 0) errors.push("Nominal hutang harus lebih dari Rp 0.");
      if (!existingCust && custName) {
        warnings.push(`Pelanggan "${custName}" belum terdaftar — akan dibuatkan data pelanggannya otomatis.`);
      }
      details.push(
        { label: "Pelanggan", value: custName || "-", tone: "primary" },
        { label: "Nominal Hutang", value: fmtRp(amount), tone: "danger" },
        ...(raw.note ? [{ label: "Catatan", value: raw.note }] : [])
      );
      if (errors.length === 0) {
        let cId = existingCust?.id;
        if (!cId) {
          tempIdSeq -= 1;
          cId = tempIdSeq;
          vCustomers.push({
            id: cId,
            name: custName,
            phone: raw.phone || null,
            email: null,
            address: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
        tempIdSeq -= 1;
        vDebts.push({ id: tempIdSeq, customer_id: cId, customer_name: custName, amount, note: raw.note || null, created_at: new Date().toISOString() });
      }
      items.push({
        itemId,
        index: i + 1,
        type: "create_debt",
        badge: "Catat Hutang",
        tone: "warning",
        title: `Hutang Baru: ${custName || "?"}`,
        subtitle: `Nominal ${fmtRp(amount)}${raw.note ? ` • ${raw.note}` : ""}`,
        enabled: true,
        isDestructive: false,
        params: { customerId: existingCust?.id ?? null, customerName: custName, phone: raw.phone || null, amount, note: raw.note || null },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "add_debt" || raw.type === "payoff_debt") {
      const cust = findCustomerFlexible(vCustomers, raw.customerId, raw.customerName);
      const debt =
        (raw.debtId ? vDebts.find((d) => d.id === Number(raw.debtId)) : null) ||
        (cust ? vDebts.find((d) => d.customer_id === cust.id && d.amount > 0) : null) ||
        (raw.customerName
          ? vDebts.find((d) => d.customer_name.toLowerCase().includes(raw.customerName!.trim().toLowerCase()) && d.amount > 0)
          : null) ||
        null;

      if (!debt) {
        errors.push(`Data hutang aktif untuk "${raw.customerName || `#${raw.debtId || "?"}`}" tidak ditemukan.`);
      }

      if (raw.type === "add_debt") {
        const addVal = Math.round(Number(raw.amount ?? raw.principalAmount ?? 0));
        if (addVal <= 0) errors.push("Nominal tambahan hutang harus lebih dari Rp 0.");
        if (debt && addVal > 0) {
          const nextAmt = debt.amount + addVal;
          details.push(
            { label: "Pelanggan", value: debt.customer_name, tone: "primary" },
            { label: "Hutang", value: `${fmtRp(debt.amount)} → ${fmtRp(nextAmt)} (+${fmtRp(addVal)})`, tone: "warning" }
          );
          if (errors.length === 0) debt.amount = nextAmt;
        }
        items.push({
          itemId,
          index: i + 1,
          type: "add_debt",
          badge: "Tambah Hutang",
          tone: "warning",
          title: `Tambah Hutang: ${debt?.customer_name || raw.customerName || "?"}`,
          subtitle: `Tambah ${fmtRp(Math.round(Number(raw.amount ?? raw.principalAmount ?? 0)))}`,
          enabled: true,
          isDestructive: false,
          params: { debtId: debt?.id ?? null, customerName: debt?.customer_name ?? raw.customerName ?? null, amount: Math.round(Number(raw.amount ?? raw.principalAmount ?? 0)) },
          rawAction: raw,
          impacts,
          details,
          profitImpact: 0,
          selisih: 0,
          warnings,
          errors,
          canExecute: errors.length === 0,
          status: "pending",
        });
      } else {
        if (debt) {
          details.push(
            { label: "Pelanggan", value: debt.customer_name, tone: "primary" },
            { label: "Hutang Dilunasi", value: `${fmtRp(debt.amount)} → Rp 0 (LUNAS)`, tone: "success" }
          );
          if (errors.length === 0) debt.amount = 0;
        }
        items.push({
          itemId,
          index: i + 1,
          type: "payoff_debt",
          badge: "Lunas Hutang",
          tone: "success",
          title: `Lunasi Hutang: ${debt?.customer_name || raw.customerName || "?"}`,
          subtitle: debt ? `Melunasi sisa hutang ${fmtRp(debt.amount)} menjadi Rp 0` : "Pelunasan hutang",
          enabled: true,
          isDestructive: false,
          params: { debtId: debt?.id ?? null, customerName: debt?.customer_name ?? raw.customerName ?? null },
          rawAction: raw,
          impacts,
          details,
          profitImpact: 0,
          selisih: 0,
          warnings,
          errors,
          canExecute: errors.length === 0,
          status: "pending",
        });
      }
      continue;
    }

    if (raw.type === "create_deposit") {
      const amount = Math.round(Number(raw.amount ?? raw.principalAmount ?? 0));
      const existingCust = findCustomerFlexible(vCustomers, raw.customerId, raw.customerName);
      const custName = existingCust?.name || (raw.customerName || "").trim();
      if (!custName) errors.push("Nama pelanggan untuk titipan uang wajib disebutkan.");
      if (amount <= 0) errors.push("Nominal titipan harus lebih dari Rp 0.");
      if (!existingCust && custName) {
        warnings.push(`Pelanggan "${custName}" belum terdaftar — akan dibuatkan otomatis.`);
      }
      details.push(
        { label: "Pelanggan", value: custName || "-", tone: "primary" },
        { label: "Nominal Titipan", value: fmtRp(amount), tone: "success" },
        ...(raw.note ? [{ label: "Catatan", value: raw.note }] : [])
      );
      if (errors.length === 0) {
        let cId = existingCust?.id;
        if (!cId) {
          tempIdSeq -= 1;
          cId = tempIdSeq;
          vCustomers.push({
            id: cId,
            name: custName,
            phone: raw.phone || null,
            email: null,
            address: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
        tempIdSeq -= 1;
        vDeposits.push({ id: tempIdSeq, customer_id: cId, customer_name: custName, amount, note: raw.note || null, created_at: new Date().toISOString() });
      }
      items.push({
        itemId,
        index: i + 1,
        type: "create_deposit",
        badge: "Catat Titipan",
        tone: "info",
        title: `Titipan Uang: ${custName || "?"}`,
        subtitle: `Nominal ${fmtRp(amount)}${raw.note ? ` • ${raw.note}` : ""}`,
        enabled: true,
        isDestructive: false,
        params: { customerId: existingCust?.id ?? null, customerName: custName, phone: raw.phone || null, amount, note: raw.note || null },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "withdraw_deposit" || raw.type === "payoff_deposit") {
      const cust = findCustomerFlexible(vCustomers, raw.customerId, raw.customerName);
      const dep =
        (raw.depositId ? vDeposits.find((d) => d.id === Number(raw.depositId)) : null) ||
        (cust ? vDeposits.find((d) => d.customer_id === cust.id && d.amount > 0) : null) ||
        (raw.customerName
          ? vDeposits.find((d) => d.customer_name.toLowerCase().includes(raw.customerName!.trim().toLowerCase()) && d.amount > 0)
          : null) ||
        null;

      if (!dep) {
        errors.push(`Saldo titipan aktif untuk "${raw.customerName || `#${raw.depositId || "?"}`}" tidak ditemukan.`);
      }

      if (raw.type === "withdraw_deposit") {
        const withdrawVal = Math.round(Number(raw.amount ?? raw.principalAmount ?? 0));
        if (withdrawVal <= 0) errors.push("Nominal penarikan titipan harus lebih dari Rp 0.");
        if (dep && withdrawVal > dep.amount) {
          errors.push(`Penarikan ${fmtRp(withdrawVal)} melebihi saldo titipan ${dep.customer_name} (${fmtRp(dep.amount)}).`);
        }
        if (dep && withdrawVal > 0 && withdrawVal <= dep.amount) {
          const nextAmt = dep.amount - withdrawVal;
          details.push(
            { label: "Pelanggan", value: dep.customer_name, tone: "primary" },
            { label: "Sisa Titipan", value: `${fmtRp(dep.amount)} → ${fmtRp(nextAmt)} (-${fmtRp(withdrawVal)})`, tone: "warning" }
          );
          if (errors.length === 0) dep.amount = nextAmt;
        }
        items.push({
          itemId,
          index: i + 1,
          type: "withdraw_deposit",
          badge: "Tarik Titipan",
          tone: "warning",
          title: `Tarik Titipan: ${dep?.customer_name || raw.customerName || "?"}`,
          subtitle: `Ambil ${fmtRp(withdrawVal)} dari saldo titipan`,
          enabled: true,
          isDestructive: false,
          params: { depositId: dep?.id ?? null, customerName: dep?.customer_name ?? raw.customerName ?? null, amount: withdrawVal },
          rawAction: raw,
          impacts,
          details,
          profitImpact: 0,
          selisih: 0,
          warnings,
          errors,
          canExecute: errors.length === 0,
          status: "pending",
        });
      } else {
        if (dep) {
          details.push(
            { label: "Pelanggan", value: dep.customer_name, tone: "primary" },
            { label: "Titipan Diambil Penuh", value: `${fmtRp(dep.amount)} → Rp 0`, tone: "success" }
          );
          if (errors.length === 0) dep.amount = 0;
        }
        items.push({
          itemId,
          index: i + 1,
          type: "payoff_deposit",
          badge: "Ambil Penuh Titipan",
          tone: "success",
          title: `Cairkan Penuh Titipan: ${dep?.customer_name || raw.customerName || "?"}`,
          subtitle: dep ? `Mengosongkan saldo titipan ${fmtRp(dep.amount)} menjadi Rp 0` : "Pencairan penuh titipan",
          enabled: true,
          isDestructive: false,
          params: { depositId: dep?.id ?? null, customerName: dep?.customer_name ?? raw.customerName ?? null },
          rawAction: raw,
          impacts,
          details,
          profitImpact: 0,
          selisih: 0,
          warnings,
          errors,
          canExecute: errors.length === 0,
          status: "pending",
        });
      }
      continue;
    }

    // =========================================================================
    // J. BRANCHES & ACCOUNT MAPPING (Owner Only)
    // =========================================================================
    if (raw.type === "create_branch") {
      const name = (raw.branchName || raw.branchHint || "").trim();
      const code = (raw.branchCode || "").trim() || `TKO-0${vBranches.length + 1}`;
      if (!name) errors.push("Nama cabang baru wajib diisi.");
      details.push(
        { label: "Nama Cabang", value: name || "-", tone: "primary" },
        { label: "Kode", value: code },
        ...(raw.address ? [{ label: "Alamat", value: raw.address }] : []),
        ...(raw.phone ? [{ label: "Telepon", value: raw.phone }] : [])
      );
      if (errors.length === 0) {
        vBranches.push({
          id: `cabang-${vBranches.length + 1}`,
          name,
          code,
          address: raw.address || "",
          phone: raw.phone || "",
          is_active: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
      items.push({
        itemId,
        index: i + 1,
        type: "create_branch",
        badge: "Tambah Cabang",
        tone: "success",
        title: `Tambah Cabang: ${name || "?"}`,
        subtitle: `Kode ${code}${raw.address ? ` • ${raw.address}` : ""}`,
        enabled: true,
        isDestructive: false,
        params: { name, code, address: raw.address || "", phone: raw.phone || "" },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "update_branch") {
      const br = findBranchFlexible(vBranches, raw.branchId, raw.branchHint || raw.branchName);
      if (!br) {
        errors.push(`Cabang "${raw.branchHint || raw.branchId || "?"}" tidak ditemukan.`);
      } else {
        const nextName = (raw.branchName || "").trim() || br.name;
        const nextCode = (raw.branchCode || "").trim() || br.code;
        const nextAddr = raw.address !== undefined && raw.address !== null ? raw.address : br.address;
        const nextPhone = raw.phone !== undefined && raw.phone !== null ? raw.phone : br.phone;
        const nextActive = raw.isActive !== undefined && raw.isActive !== null ? Boolean(raw.isActive) : br.is_active;

        if (nextName !== br.name) details.push({ label: "Nama", value: `${br.name} → ${nextName}`, tone: "primary" });
        if (nextCode !== br.code) details.push({ label: "Kode", value: `${br.code} → ${nextCode}` });
        if (nextAddr !== br.address) details.push({ label: "Alamat", value: nextAddr || "-" });
        if (nextPhone !== br.phone) details.push({ label: "Telepon", value: nextPhone || "-" });
        if (nextActive !== br.is_active) details.push({ label: "Status", value: nextActive ? "Aktif" : "Nonaktif" });

        items.push({
          itemId,
          index: i + 1,
          type: "update_branch",
          badge: "Ubah Cabang",
          tone: "info",
          title: `Update Cabang: ${br.name}`,
          subtitle: details.map((d) => `${d.label}: ${d.value}`).join(" • ") || "Perbarui data cabang",
          enabled: true,
          isDestructive: false,
          params: { branchId: br.id, name: nextName, code: nextCode, address: nextAddr, phone: nextPhone, isActive: nextActive },
          rawAction: raw,
          impacts,
          details,
          profitImpact: 0,
          selisih: 0,
          warnings,
          errors,
          canExecute: errors.length === 0,
          status: "pending",
        });
        continue;
      }

      items.push({
        itemId,
        index: i + 1,
        type: "update_branch",
        badge: "Ubah Cabang",
        tone: "danger",
        title: `Update Cabang: ${raw.branchHint || "?"}`,
        subtitle: errors[0],
        enabled: true,
        isDestructive: false,
        params: {},
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: false,
        status: "pending",
      });
      continue;
    }

    if (raw.type === "map_account_branch") {
      const acc = findAccountFlexible(vAccounts, raw.accountId, raw.accountHint || raw.accountName);
      const isAll =
        raw.branchId === "all" || Boolean(raw.branchHint && /semua|konsolidasi|gabung/i.test(raw.branchHint));
      const br = isAll ? null : findBranchFlexible(vBranches, raw.branchId, raw.branchHint);
      if (!acc) errors.push(`Rekening "${raw.accountHint || "?"}" tidak ditemukan.`);
      if (!isAll && !br) errors.push(`Cabang tujuan "${raw.branchHint || raw.branchId || "?"}" tidak ditemukan.`);
      const targetBranchId = isAll ? "all" : br?.id || "all";
      const targetBranchLabel = isAll ? "Tergabung (Semua Cabang)" : br?.name || targetBranchId;

      if (acc) {
        details.push(
          { label: "Rekening", value: acc.account_name, tone: "primary" },
          { label: "Cabang Baru", value: targetBranchLabel, tone: "success" }
        );
        if (errors.length === 0) acc.branch_id = targetBranchId;
      }

      items.push({
        itemId,
        index: i + 1,
        type: "map_account_branch",
        badge: "Mapping Cabang",
        tone: "info",
        title: `Atur Cabang Rekening: ${acc?.account_name || raw.accountHint || "?"}`,
        subtitle: `Dipetakan ke ${targetBranchLabel}`,
        enabled: true,
        isDestructive: false,
        params: { accountId: acc?.id ?? null, accountName: acc?.account_name ?? null, branchId: targetBranchId },
        rawAction: raw,
        impacts,
        details,
        profitImpact: 0,
        selisih: 0,
        warnings,
        errors,
        canExecute: errors.length === 0,
        status: "pending",
      });
      continue;
    }
  }

  const enabledItems = items.filter((it) => it.enabled);
  const executableCount = enabledItems.filter((it) => it.canExecute).length;
  const hasErrors = enabledItems.some((it) => it.errors.length > 0);
  const hasWarnings = enabledItems.some((it) => it.warnings.length > 0);
  const totalProfitImpact = enabledItems.reduce((s, it) => s + it.profitImpact, 0);
  const totalSelisih = enabledItems.reduce((s, it) => s + Math.abs(it.selisih), 0);

  // Only allow auto-confirm without explicit click for a SINGLE clean routine cashier transaction!
  // Always require explicit 1-click confirmation for cash_in_income & cash_in_capital
  // so balance/capital additions can never silently pollute Laba Bersih via Auto-Simpan!
  const isSingleRoutineClean =
    items.length === 1 &&
    ROUTINE_CASHIER_ACTIONS.has(items[0].type) &&
    items[0].type !== "cash_in_income" &&
    items[0].type !== "cash_in_capital" &&
    items[0].canExecute &&
    items[0].warnings.length === 0 &&
    !Boolean(items[0].params.autoCreateCashAccount);

  const title =
    items.length === 1
      ? items[0].title
      : `Rencana Aksi (${items.length} Perintah)`;

  const summary =
    items.length === 1
      ? items[0].subtitle
      : `${executableCount} dari ${items.length} aksi siap dijalankan berurutan dengan validasi anti-selisih Rp 0.`;

  return {
    planId,
    title,
    summary,
    branchId: effectiveBranchId,
    items,
    totalEnabled: enabledItems.length,
    executableCount,
    hasErrors,
    hasWarnings,
    requiresConfirmation: !isSingleRoutineClean,
    totalProfitImpact,
    totalSelisih,
    status: "draft",
    suggestedRoute: suggestedRouteOverride || suggestRouteForActions(items),
  };
}

export async function executeActionPlan(
  plan: ActionPlanDraft,
  user: SafeUser | null
): Promise<{
  success: boolean;
  plan: ActionPlanDraft;
  committedCount: number;
  failedCount: number;
  message: string;
}> {
  const db = await getDb();
  const updatedItems: ActionPlanItem[] = [];

  // Track entities created earlier in the same batch so later items resolve to real DB IDs!
  const createdAccountsByLower = new Map<string, number>();
  const createdCategoriesByLower = new Map<string, number>();
  const createdCustomersByLower = new Map<string, number>();
  const createdProductsByLower = new Map<string, number>();
  const createdBranchesByLower = new Map<string, string>();

  async function resolveLiveAccountId(id: unknown, nameHint: unknown): Promise<number | null> {
    const numId = Number(id);
    if (Number.isFinite(numId) && numId > 0) return numId;
    const hint = typeof nameHint === "string" ? nameHint.trim().toLowerCase() : "";
    if (hint && createdAccountsByLower.has(hint)) return createdAccountsByLower.get(hint)!;
    if (hint) {
      const res = await db.execute({
        sql: "SELECT id FROM accounts WHERE LOWER(account_name) = ? LIMIT 1",
        args: [hint],
      });
      if (res.rows[0]) return toNum(res.rows[0].id);
    }
    return null;
  }

  async function resolveOrCreateCustomer(customerId: unknown, customerName: unknown, phone?: unknown): Promise<number> {
    const numId = Number(customerId);
    if (Number.isFinite(numId) && numId > 0) return numId;
    const cleanName = String(customerName || "").trim();
    const lower = cleanName.toLowerCase();
    if (createdCustomersByLower.has(lower)) return createdCustomersByLower.get(lower)!;

    const existing = await db.execute({
      sql: "SELECT id FROM customers WHERE LOWER(name) = ? LIMIT 1",
      args: [lower],
    });
    if (existing.rows[0]) {
      const eid = toNum(existing.rows[0].id);
      createdCustomersByLower.set(lower, eid);
      return eid;
    }

    const now = new Date().toISOString();
    const ins = await db.execute({
      sql: "INSERT INTO customers (name, phone, created_at, updated_at) VALUES (?, ?, ?, ?)",
      args: [cleanName, phone ? String(phone) : null, now, now],
    });
    const newId = Number(ins.lastInsertRowid);
    createdCustomersByLower.set(lower, newId);
    return newId;
  }

  let committedCount = 0;
  let failedCount = 0;

  for (const item of plan.items) {
    if (!item.enabled) {
      updatedItems.push({ ...item, status: "skipped" });
      continue;
    }
    if (item.status === "committed") {
      committedCount++;
      updatedItems.push(item);
      continue;
    }

    const perm = checkActionPermission(item.type, user);
    if (!perm.allowed) {
      failedCount++;
      updatedItems.push({
        ...item,
        status: "failed",
        result: { error: perm.reason || "Akses ditolak" },
      });
      continue;
    }

    const p = item.params || {};
    const txKey = `${plan.planId}-${item.itemId}`;
    const now = new Date().toISOString();

    try {
      // 1. Exchange Cash <-> Digital
      if (item.type === "exchange_cash_to_digital" || item.type === "exchange_digital_to_cash") {
        let cashId = await resolveLiveAccountId(p.cashAccountId, p.cashAccountName);
        if (!cashId || Boolean(p.autoCreateCashAccount)) {
          const ensured = await ensureCashAccountForBranch(String(p.branchId || plan.branchId || "all"));
          cashId = ensured.account.id;
        }
        const digitalId = await resolveLiveAccountId(p.digitalAccountId, p.digitalAccountName);
        if (!digitalId || !cashId) {
          throw new Error("Rekening digital atau kas tunai tidak ditemukan.");
        }
        const res = await executeExchangeTransaction({
          type: item.type === "exchange_cash_to_digital" ? "cash_to_digital" : "digital_to_cash",
          cashAccountId: cashId,
          digitalAccountId: digitalId,
          principalAmount: Number(p.principalAmount),
          adminFee: Number(p.adminFee || 0),
          feeSettlement: p.feeSettlement as "add_cash" | "deduct_cash" | "add_digital" | undefined,
          customerName: p.customerName ? String(p.customerName) : undefined,
          note: String(p.note || "[AI Copilot]"),
          userId: user?.id ?? null,
          clientTxId: txKey,
        });
        if (!res.success || !res.data) throw new Error(res.error?.message || "Gagal menyimpan transaksi tukar saldo");

        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          impacts: [
            {
              accountId: res.data.digitalAccount.id,
              accountName: res.data.digitalAccount.name,
              role: "digital",
              before: res.data.digitalAccount.before,
              delta: res.data.digitalAccount.delta,
              after: res.data.digitalAccount.after,
            },
            {
              accountId: res.data.cashAccount.id,
              accountName: res.data.cashAccount.name,
              role: "cash",
              before: res.data.cashAccount.before,
              delta: res.data.cashAccount.delta,
              after: res.data.cashAccount.after,
            },
          ],
          result: {
            referenceNo: res.data.referenceNo,
            recordId: res.data.id,
            recordType: "exchange",
            message: `Tercatat ${res.data.referenceNo} • Selisih Rp 0`,
            committedAt: now,
          },
        });
        continue;
      }

      // 2. Internal Transfer
      if (item.type === "transfer") {
        const fromId = await resolveLiveAccountId(p.fromAccountId, p.fromAccountName);
        const toId = await resolveLiveAccountId(p.toAccountId, p.toAccountName);
        if (!fromId || !toId) throw new Error("Rekening asal/tujuan transfer tidak ditemukan.");
        const res = await executeAccountTransfer({
          fromAccountId: fromId,
          toAccountId: toId,
          amount: Number(p.principalAmount),
          transferFee: Number(p.adminFee || 0),
          note: String(p.note || "[AI Copilot]"),
          clientTxId: txKey,
        });
        if (!res.success || !res.data) throw new Error(res.error?.message || "Gagal mengeksekusi transfer");
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          impacts: [
            {
              accountId: res.data.fromAccount.id,
              accountName: res.data.fromAccount.name,
              role: "source",
              before: res.data.fromAccount.before,
              delta: -(res.data.amount + res.data.transferFee),
              after: res.data.fromAccount.after,
            },
            {
              accountId: res.data.toAccount.id,
              accountName: res.data.toAccount.name,
              role: "target",
              before: res.data.toAccount.before,
              delta: res.data.amount,
              after: res.data.toAccount.after,
            },
          ],
          result: {
            referenceNo: res.data.referenceNo,
            recordId: res.data.id,
            recordType: "transfer",
            message: `Transfer ${res.data.referenceNo} tersimpan`,
            committedAt: now,
          },
        });
        continue;
      }

      // 3. Expense
      if (item.type === "expense") {
        const accId = await resolveLiveAccountId(p.accountId, p.accountName);
        const res = await executeExpenseTransaction({
          amount: Number(p.principalAmount),
          category: String(p.category || "Operasional Toko"),
          description: String(p.note || "[AI Copilot]"),
          accountId: accId,
          branchId: String(p.branchId || plan.branchId || "all"),
          clientTxId: txKey,
        });
        if (!res.success || !res.data) throw new Error(res.error?.message || "Gagal mencatat pengeluaran");
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: {
            referenceNo: `EXP-${res.data.id}`,
            recordId: res.data.id,
            recordType: "expense",
            message: `Pengeluaran EXP-${res.data.id} dicatat & saldo terpotong otomatis`,
            committedAt: now,
          },
        });
        continue;
      }

      // 4. Cash-in (Income / Capital)
      if (item.type === "cash_in_income" || item.type === "cash_in_capital") {
        const accId = await resolveLiveAccountId(p.accountId, p.accountName);
        if (!accId) throw new Error("Rekening tujuan pemasukan tidak ditemukan.");
        const res = await executeCashInTransaction({
          accountId: accId,
          amount: Number(p.principalAmount),
          mode: item.type === "cash_in_capital" ? "capital" : "income",
          description: String(p.note || "[AI Copilot]"),
          clientTxId: txKey,
        });
        if (!res.success || !res.data) throw new Error(res.error?.message || "Gagal mencatat kas masuk");
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          impacts: [
            {
              accountId: res.data.account.id,
              accountName: res.data.account.name,
              role: "target",
              before: res.data.account.before,
              delta: res.data.amount,
              after: res.data.account.after,
            },
          ],
          result: {
            referenceNo: res.data.mode === "capital" ? `CAP-${res.data.mutationId}` : `INC-${res.data.incomeId || res.data.mutationId}`,
            recordId: res.data.mutationId,
            recordType: "cash_in",
            message: res.data.mode === "capital" ? "Tambah modal tercatat rapi" : "Pemasukan tercatat rapi",
            committedAt: now,
          },
        });
        continue;
      }

      // 4B. PPOB / Tagihan Profit-Only Record
      if (item.type === "record_ppob_profit") {
        const accId = p.accountId || p.accountName ? await resolveLiveAccountId(p.accountId, p.accountName) : null;
        const res = await executePpobProfitRecord({
          serviceName: String(p.serviceName || "Bayar Tagihan / PPOB"),
          profitAmount: Number(p.profitAmount || 0),
          billAmount: p.billAmount ? Number(p.billAmount) : null,
          sellingPrice: p.sellingPrice ? Number(p.sellingPrice) : null,
          customerName: p.customerName ? String(p.customerName) : null,
          accountId: accId,
          branchId: String(p.branchId || plan.branchId || "all"),
          note: p.note ? String(p.note) : null,
          clientTxId: txKey,
        });
        if (!res.success || !res.data) throw new Error(res.error?.message || "Gagal mencatat untung PPOB");
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          impacts: res.data.account
            ? [
                {
                  accountId: res.data.account.id,
                  accountName: res.data.account.name,
                  role: "target",
                  before: res.data.account.before,
                  delta: res.data.account.delta,
                  after: res.data.account.after,
                },
              ]
            : [],
          result: {
            referenceNo: res.data.referenceNo,
            recordId: res.data.id,
            recordType: "ppob",
            message: `Laba PPOB ${res.data.referenceNo} (+${fmtRp(res.data.profitAmount)}) tercatat rapi`,
            committedAt: now,
          },
        });
        continue;
      }

      // 5. Balance Adjustment / Opname
      if (item.type === "adjust_balance") {
        const accId = await resolveLiveAccountId(p.accountId, p.accountName);
        if (!accId) throw new Error("Rekening untuk penyesuaian saldo tidak ditemukan.");
        const res = await executeBalanceAdjustment({
          accountId: accId,
          targetBalance: Number(p.targetBalance),
          reason: String(p.reason || "Penyesuaian saldo via Asisten AI"),
          syncHistoricalDiscrepancy: Boolean(p.syncHistoricalDiscrepancy),
          clientTxId: txKey,
        });
        if (!res.success || !res.data) throw new Error(res.error?.message || "Gagal menyesuaikan saldo");
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          impacts: [
            {
              accountId: res.data.account.id,
              accountName: res.data.account.name,
              role: isCashAccountName(res.data.account.name) ? "cash" : "digital",
              before: res.data.account.before,
              delta: res.data.account.delta,
              after: res.data.account.after,
            },
          ],
          result: {
            referenceNo: res.data.referenceNo,
            recordId: res.data.mutationId,
            recordType: "adjustment",
            message: `Saldo ${res.data.account.name} disesuaikan ke ${fmtRp(res.data.account.after)} (${fmtSignedRp(res.data.account.delta)})`,
            committedAt: now,
          },
        });
        continue;
      }

      // 6. Sync Historical Ledger Discrepancy
      if (item.type === "sync_ledger") {
        const ids = Array.isArray(p.accountIds) ? p.accountIds.map(Number).filter((n) => n > 0) : [];
        let syncedCount = 0;
        for (const aid of ids) {
          const accRow = await db.execute({ sql: "SELECT balance FROM accounts WHERE id = ? LIMIT 1", args: [aid] });
          if (!accRow.rows[0]) continue;
          const bal = toNum(accRow.rows[0].balance);
          const r = await executeBalanceAdjustment({
            accountId: aid,
            targetBalance: bal,
            syncHistoricalDiscrepancy: true,
            clientTxId: `${txKey}-acc-${aid}`,
          });
          if (r.success) syncedCount++;
        }
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: {
            referenceNo: `SYNC-${syncedCount}ACC`,
            recordType: "adjustment",
            message: `${syncedCount} rekening berhasil disinkronkan (Selisih Buku Mutasi Rp 0)`,
            committedAt: now,
          },
        });
        continue;
      }

      // 7. Create Account
      if (item.type === "create_account") {
        const res = await executeCreateAccount({
          account_name: String(p.accountName),
          balance: Number(p.initialBalance || 0),
          image_url: p.imageUrl ? String(p.imageUrl) : undefined,
          is_active: p.isActive !== undefined ? Boolean(p.isActive) : true,
          branch_id: String(p.branchId || "all"),
        });
        if (!res.success || !res.data) throw new Error(res.error?.message || "Gagal membuat rekening baru");
        createdAccountsByLower.set(res.data.account_name.toLowerCase(), res.data.id);
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: {
            referenceNo: `ACC-${res.data.id}`,
            recordId: res.data.id,
            recordType: "other",
            message: `Rekening "${res.data.account_name}" dibuat dengan saldo ${fmtRp(res.data.balance)}`,
            committedAt: now,
          },
        });
        continue;
      }

      // 8. Update Account
      if (item.type === "update_account") {
        const accId = await resolveLiveAccountId(p.accountId, p.accountName);
        if (!accId) throw new Error("Rekening tidak ditemukan.");
        await db.execute({
          sql: "UPDATE accounts SET account_name = ?, image_url = ?, is_active = ?, branch_id = ?, updated_at = ? WHERE id = ?",
          args: [
            String(p.newAccountName),
            p.imageUrl ? String(p.imageUrl) : null,
            p.isActive ? 1 : 0,
            String(p.branchId || "all"),
            now,
            accId,
          ],
        });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: {
            referenceNo: `ACC-${accId}`,
            recordId: accId,
            recordType: "other",
            message: `Rekening "${p.newAccountName}" diperbarui`,
            committedAt: now,
          },
        });
        continue;
      }

      // 9. Ensure Cash Account
      if (item.type === "ensure_cash") {
        const res = await ensureCashAccountForBranch(String(p.branchId || "all"));
        createdAccountsByLower.set(res.account.account_name.toLowerCase(), res.account.id);
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: {
            referenceNo: `ACC-${res.account.id}`,
            recordId: res.account.id,
            recordType: "other",
            message: res.created
              ? `Laci "${res.account.account_name}" berhasil dibuat`
              : res.reactivated
                ? `Laci "${res.account.account_name}" diaktifkan kembali`
                : `Laci "${res.account.account_name}" sudah aktif`,
            committedAt: now,
          },
        });
        continue;
      }

      // 10. VOID Exchange / Transfer / Expense
      if (item.type === "void_transfer") {
        const voidedBy = user ? `${user.name} (${user.role.toUpperCase()})` : "Asisten AI";
        const res = await voidAccountTransfer(Number(p.recordId), String(p.reason || "Dibatalkan via Asisten AI"), voidedBy);
        if (!res.success) throw new Error(sanitizeAiCancelText(res.error?.message || "Gagal membatalkan transfer"));
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: {
            referenceNo: String(p.referenceNo || `TF-${p.recordId}`),
            recordId: Number(p.recordId),
            recordType: "other",
            message: sanitizeAiCancelText(res.message || "Transfer berhasil dibatalkan & saldo dikembalikan"),
            committedAt: now,
          },
        });
        continue;
      }

      if (item.type === "void_exchange") {
        const voidedBy = user ? `${user.name} (${user.role.toUpperCase()})` : "Asisten AI";
        const res = await voidExchangeTransaction(Number(p.recordId), String(p.reason || "Dibatalkan via Asisten AI"), voidedBy);
        if (!res.success) throw new Error(sanitizeAiCancelText(res.error?.message || "Gagal membatalkan transaksi"));
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: {
            referenceNo: String(p.referenceNo || `EX-${p.recordId}`),
            recordId: Number(p.recordId),
            recordType: "other",
            message: sanitizeAiCancelText(res.message || "Transaksi berhasil dibatalkan & saldo dikembalikan"),
            committedAt: now,
          },
        });
        continue;
      }

      if (item.type === "void_expense") {
        const res = await voidExpenseTransaction(Number(p.recordId), String(p.reason || "Dibatalkan via Asisten AI"));
        if (!res.success) throw new Error(sanitizeAiCancelText(res.error?.message || "Gagal membatalkan pengeluaran"));
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: {
            referenceNo: `EXP-${p.recordId}`,
            recordId: Number(p.recordId),
            recordType: "other",
            message: sanitizeAiCancelText(res.message || "Pengeluaran berhasil dibatalkan & saldo dikembalikan"),
            committedAt: now,
          },
        });
        continue;
      }

      // 11. POS Retail Checkout
      if (item.type === "pos_checkout") {
        const accId = await resolveLiveAccountId(p.accountId, p.accountName);
        if (!accId) throw new Error("Rekening penerima pembayaran POS tidak ditemukan.");
        const saleItemsInput = (Array.isArray(p.items) ? p.items : []) as Array<{ productId: number; productName?: string; quantity: number }>;
        const targetBranch = String(p.branchId || "cabang-1");

        const tx = await db.transaction("write");
        try {
          let totalAmount = 0;
          let totalProfit = 0;
          const prepared: Array<{ productId: number; qty: number; cost: number; price: number; profit: number; subtotal: number; isUnlimited: boolean; nextProdStock: number; nextBranchStock: number }> = [];

          for (const it of saleItemsInput) {
            let pid = Number(it.productId);
            if ((!pid || pid <= 0) && it.productName) {
              pid = createdProductsByLower.get(it.productName.toLowerCase()) || 0;
            }
            const prodRes = await tx.execute({ sql: "SELECT id, name, price, cost_price, stock, stock_mode FROM products WHERE id = ? LIMIT 1", args: [pid] });
            const prodRow = prodRes.rows[0];
            if (!prodRow) throw new Error(`Produk #${pid} tidak ditemukan`);
            const isUnlimited = toStr(prodRow.stock_mode).toLowerCase() === "unlimited";
            const bsRes = await tx.execute({ sql: "SELECT stock FROM branch_stocks WHERE product_id = ? AND branch_id = ? LIMIT 1", args: [pid, targetBranch] });
            const prodStock = toNum(prodRow.stock);
            const curBranchStock = bsRes.rows[0] ? toNum(bsRes.rows[0].stock) : prodStock;
            if (!isUnlimited && curBranchStock < it.quantity) throw new Error(`Stok ${toStr(prodRow.name)} tidak mencukupi (sisa ${curBranchStock})`);
            const price = toNum(prodRow.price);
            const cost = toNum(prodRow.cost_price);
            const subtotal = price * it.quantity;
            const profit = (price - cost) * it.quantity;
            totalAmount += subtotal;
            totalProfit += profit;
            prepared.push({
              productId: pid,
              qty: it.quantity,
              cost,
              price,
              profit,
              subtotal,
              isUnlimited,
              nextProdStock: isUnlimited ? prodStock : Math.max(0, prodStock - it.quantity),
              nextBranchStock: isUnlimited ? curBranchStock : Math.max(0, curBranchStock - it.quantity),
            });
          }

          const paymentVal = Math.max(totalAmount, Number(p.payment || totalAmount));
          const change = paymentVal - totalAmount;
          const invoice = `INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

          const rawPayMethod = String(p.paymentMethod || "Tunai").toLowerCase();
          const dbPaymentMethod =
            rawPayMethod.includes("qris")
              ? "QRIS"
              : rawPayMethod.includes("transfer") || rawPayMethod.includes("tf")
                ? "Transfer"
                : "Tunai";

          const saleIns = await tx.execute({
            sql: "INSERT INTO sales (invoice, user_id, customer_id, account_id, total, payment, change, payment_method, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            args: [invoice, user?.id ?? null, p.customerId ? Number(p.customerId) : null, accId, totalAmount, paymentVal, change, dbPaymentMethod, now],
          });
          const saleId = Number(saleIns.lastInsertRowid);

          for (const row of prepared) {
            await tx.execute({
              sql: "INSERT INTO sale_items (sale_id, product_id, quantity, cost_price, price, profit, subtotal) VALUES (?, ?, ?, ?, ?, ?, ?)",
              args: [saleId, row.productId, row.qty, row.cost, row.price, row.profit, row.subtotal],
            });
            if (!row.isUnlimited) {
              await tx.execute({ sql: "UPDATE products SET stock = ?, updated_at = ? WHERE id = ?", args: [row.nextProdStock, now, row.productId] });
              await tx.execute({
                sql: `INSERT INTO branch_stocks (product_id, branch_id, stock, updated_at) VALUES (?, ?, ?, ?)
                      ON CONFLICT (product_id, branch_id) DO UPDATE SET stock = excluded.stock, updated_at = excluded.updated_at`,
                args: [row.productId, targetBranch, row.nextBranchStock, now],
              });
              await tx.execute({
                sql: "INSERT INTO inventory_logs (product_id, change_type, quantity, note) VALUES (?, 'sale', ?, ?)",
                args: [row.productId, row.nextProdStock, `Penjualan AI POS ${invoice}`],
              });
            }
          }

          const accRes = await tx.execute({ sql: "SELECT id, account_name, balance, branch_id FROM accounts WHERE id = ? LIMIT 1", args: [accId] });
          const accBefore = toNum(accRes.rows[0]?.balance);
          const accBranch = toStr(accRes.rows[0]?.branch_id, "all");
          const saleBranchId = accBranch !== "all" ? accBranch : targetBranch;
          const accAfter = accBefore + totalAmount;
          await tx.execute({ sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?", args: [accAfter, now, accId] });
          await tx.execute({
            sql: "INSERT INTO account_mutations (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note, created_at) VALUES (?, 'in', ?, ?, 'retail_sale', ?, ?, ?)",
            args: [accId, totalAmount, accAfter, saleId, `Penjualan Ritel AI POS ${invoice}`, now],
          });

          if (totalProfit > 0) {
            await tx.execute({
              sql: "INSERT INTO incomes (date, amount, source_type, source_id, description, branch_id, created_at) VALUES (?, ?, 'retail_sale', ?, ?, ?, ?)",
              args: [getWibDateString(), totalProfit, saleId, `Laba kotor penjualan ${invoice}`, saleBranchId, now],
            });
          }

          await tx.commit();
          committedCount++;
          updatedItems.push({
            ...item,
            status: "committed",
            impacts: [
              {
                accountId: accId,
                accountName: toStr(accRes.rows[0]?.account_name, "Kas"),
                role: "target",
                before: accBefore,
                delta: totalAmount,
                after: accAfter,
              },
            ],
            result: {
              referenceNo: invoice,
              recordId: saleId,
              recordType: "other",
              message: `Invoice ${invoice} tersimpan • Total ${fmtRp(totalAmount)}`,
              committedAt: now,
            },
          });
        } catch (err) {
          await tx.rollback();
          throw err;
        }
        continue;
      }

      // 12. Categories
      if (item.type === "create_category") {
        const name = String(p.categoryName).trim();
        const ins = await db.execute({ sql: "INSERT INTO categories (name) VALUES (?)", args: [name] });
        const newId = Number(ins.lastInsertRowid);
        createdCategoriesByLower.set(name.toLowerCase(), newId);
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `CAT-${newId}`, recordId: newId, recordType: "other", message: `Kategori "${name}" dibuat`, committedAt: now },
        });
        continue;
      }

      if (item.type === "update_category") {
        const cid = Number(p.categoryId);
        await db.execute({ sql: "UPDATE categories SET name = ? WHERE id = ?", args: [String(p.newCategoryName).trim(), cid] });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `CAT-${cid}`, recordId: cid, recordType: "other", message: `Kategori diubah menjadi "${p.newCategoryName}"`, committedAt: now },
        });
        continue;
      }

      if (item.type === "delete_category") {
        const cid = Number(p.categoryId);
        const cnt = await db.execute({ sql: "SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?", args: [cid] });
        if (toNum(cnt.rows[0]?.cnt) > 0) throw new Error("Kategori masih digunakan oleh produk aktif.");
        await db.execute({ sql: "DELETE FROM categories WHERE id = ?", args: [cid] });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `CAT-${cid}`, recordId: cid, recordType: "other", message: `Kategori "${p.categoryName}" dihapus`, committedAt: now },
        });
        continue;
      }

      // 13. Products & Branch Stocks
      if (item.type === "create_product") {
        let catId = Number(p.categoryId);
        if (!catId || catId <= 0) {
          const catName = String(p.categoryName || "Umum").trim();
          const existingCat = await db.execute({ sql: "SELECT id FROM categories WHERE LOWER(name) = ? LIMIT 1", args: [catName.toLowerCase()] });
          if (existingCat.rows[0]) {
            catId = toNum(existingCat.rows[0].id);
          } else if (createdCategoriesByLower.has(catName.toLowerCase())) {
            catId = createdCategoriesByLower.get(catName.toLowerCase())!;
          } else {
            const cIns = await db.execute({ sql: "INSERT INTO categories (name) VALUES (?)", args: [catName] });
            catId = Number(cIns.lastInsertRowid);
            createdCategoriesByLower.set(catName.toLowerCase(), catId);
          }
        }
        const stockMode = String(p.stockMode || "").toLowerCase() === "unlimited" ? "unlimited" : "tracked";
        const stock = stockMode === "unlimited" ? 0 : Math.max(0, Math.floor(Number(p.stock || 0)));
        const ins = await db.execute({
          sql: `INSERT INTO products (name, product_code, barcode, category_id, cost_price, price, stock, stock_mode, description, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [String(p.name), String(p.productCode), String(p.barcode), catId, Number(p.costPrice), Number(p.price), stock, stockMode, p.description ? String(p.description) : null, now, now],
        });
        const newProdId = Number(ins.lastInsertRowid);
        createdProductsByLower.set(String(p.name).toLowerCase(), newProdId);
        const brId = String(p.branchId || "cabang-1");
        if (stockMode === "tracked" && stock > 0) {
          await upsertBranchStock(newProdId, brId, stock);
          await db.execute({
            sql: "INSERT INTO inventory_logs (product_id, change_type, quantity, note) VALUES (?, 'add', ?, ?)",
            args: [newProdId, stock, "Stok awal produk baru via AI"],
          });
        }
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `PRD-${newProdId}`, recordId: newProdId, recordType: "other", message: `Produk "${p.name}" ditambahkan (${fmtRp(Number(p.price))})`, committedAt: now },
        });
        continue;
      }

      if (item.type === "update_product") {
        let pid = Number(p.productId);
        if ((!pid || pid <= 0) && p.productName) pid = createdProductsByLower.get(String(p.productName).toLowerCase()) || 0;
        if (!pid) throw new Error("Produk tidak ditemukan.");
        const nextMode = String(p.stockMode || "").toLowerCase() === "unlimited" ? "unlimited" : "tracked";
        const nextStockVal = nextMode === "unlimited" ? 0 : Math.max(0, Math.floor(Number(p.stock || 0)));
        await db.execute({
          sql: "UPDATE products SET name = ?, price = ?, cost_price = ?, stock = ?, stock_mode = ?, category_id = ?, description = ?, updated_at = ? WHERE id = ?",
          args: [String(p.nextName), Number(p.price), Number(p.costPrice), nextStockVal, nextMode, p.categoryId ? Number(p.categoryId) : null, p.description ? String(p.description) : null, now, pid],
        });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `PRD-${pid}`, recordId: pid, recordType: "other", message: `Produk "${p.nextName}" berhasil diperbarui`, committedAt: now },
        });
        continue;
      }

      if (item.type === "update_branch_stock") {
        let pid = Number(p.productId);
        if ((!pid || pid <= 0) && p.productName) pid = createdProductsByLower.get(String(p.productName).toLowerCase()) || 0;
        const brId = String(p.branchId);
        const stock = Math.max(0, Math.floor(Number(p.stock)));
        await upsertBranchStock(pid, brId, stock);
        await db.execute({
          sql: "INSERT INTO inventory_logs (product_id, change_type, quantity, note) VALUES (?, 'adjustment', ?, ?)",
          args: [pid, stock, `Penyesuaian stok cabang ${brId} via AI`],
        });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `STK-${pid}`, recordId: pid, recordType: "other", message: `Stok "${p.productName}" di ${brId} menjadi ${stock} pcs`, committedAt: now },
        });
        continue;
      }

      if (item.type === "delete_product") {
        const pid = Number(p.productId);
        await db.execute({ sql: "DELETE FROM products WHERE id = ?", args: [pid] });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `PRD-${pid}`, recordId: pid, recordType: "other", message: `Produk "${p.productName}" dihapus permanen`, committedAt: now },
        });
        continue;
      }

      // 14. Customers, Debts & Deposits
      if (item.type === "create_customer") {
        const cid = await resolveOrCreateCustomer(null, p.name, p.phone);
        if (p.email || p.address) {
          await db.execute({
            sql: "UPDATE customers SET email = COALESCE(?, email), address = COALESCE(?, address), updated_at = ? WHERE id = ?",
            args: [p.email ? String(p.email) : null, p.address ? String(p.address) : null, now, cid],
          });
        }
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `CUST-${cid}`, recordId: cid, recordType: "other", message: `Pelanggan "${p.name}" terdaftar`, committedAt: now },
        });
        continue;
      }

      if (item.type === "create_debt") {
        const cid = await resolveOrCreateCustomer(p.customerId, p.customerName, p.phone);
        const ins = await db.execute({
          sql: "INSERT INTO debts (customer_id, amount, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
          args: [cid, Number(p.amount), p.note ? String(p.note) : null, now, now],
        });
        const did = Number(ins.lastInsertRowid);
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `DEBT-${did}`, recordId: did, recordType: "other", message: `Hutang ${p.customerName} (${fmtRp(Number(p.amount))}) tercatat`, committedAt: now },
        });
        continue;
      }

      if (item.type === "add_debt") {
        const did = Number(p.debtId);
        const cur = await db.execute({ sql: "SELECT amount FROM debts WHERE id = ? LIMIT 1", args: [did] });
        if (!cur.rows[0]) throw new Error("Data hutang tidak ditemukan.");
        const nextAmt = toNum(cur.rows[0].amount) + Number(p.amount);
        await db.execute({ sql: "UPDATE debts SET amount = ?, updated_at = ? WHERE id = ?", args: [nextAmt, now, did] });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `DEBT-${did}`, recordId: did, recordType: "other", message: `Hutang ${p.customerName} kini ${fmtRp(nextAmt)}`, committedAt: now },
        });
        continue;
      }

      if (item.type === "payoff_debt") {
        const did = Number(p.debtId);
        await db.execute({ sql: "UPDATE debts SET amount = 0, updated_at = ? WHERE id = ?", args: [now, did] });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `DEBT-${did}`, recordId: did, recordType: "other", message: `Hutang ${p.customerName} dinyatakan LUNAS (Rp 0)`, committedAt: now },
        });
        continue;
      }

      if (item.type === "create_deposit") {
        const cid = await resolveOrCreateCustomer(p.customerId, p.customerName, p.phone);
        const ins = await db.execute({
          sql: "INSERT INTO deposits (customer_id, amount, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
          args: [cid, Number(p.amount), p.note ? String(p.note) : null, now, now],
        });
        const depId = Number(ins.lastInsertRowid);
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `DEP-${depId}`, recordId: depId, recordType: "other", message: `Titipan ${p.customerName} (${fmtRp(Number(p.amount))}) tercatat`, committedAt: now },
        });
        continue;
      }

      if (item.type === "withdraw_deposit") {
        const depId = Number(p.depositId);
        const cur = await db.execute({ sql: "SELECT amount FROM deposits WHERE id = ? LIMIT 1", args: [depId] });
        if (!cur.rows[0]) throw new Error("Data titipan tidak ditemukan.");
        const curAmt = toNum(cur.rows[0].amount);
        const amt = Number(p.amount);
        if (amt > curAmt) throw new Error("Nominal penarikan melebihi sisa titipan.");
        const nextAmt = curAmt - amt;
        await db.execute({ sql: "UPDATE deposits SET amount = ?, updated_at = ? WHERE id = ?", args: [nextAmt, now, depId] });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `DEP-${depId}`, recordId: depId, recordType: "other", message: `Titipan ${p.customerName} ditarik ${fmtRp(amt)}, sisa ${fmtRp(nextAmt)}`, committedAt: now },
        });
        continue;
      }

      if (item.type === "payoff_deposit") {
        const depId = Number(p.depositId);
        await db.execute({ sql: "UPDATE deposits SET amount = 0, updated_at = ? WHERE id = ?", args: [now, depId] });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `DEP-${depId}`, recordId: depId, recordType: "other", message: `Titipan ${p.customerName} dicairkan penuh (Rp 0)`, committedAt: now },
        });
        continue;
      }

      // 15. Branches & Mapping (Owner Only)
      if (item.type === "create_branch") {
        const existing = await getBranches();
        let idx = existing.length + 1;
        let newId = `cabang-${idx}`;
        const used = new Set(existing.map((b) => b.id));
        while (used.has(newId)) {
          idx++;
          newId = `cabang-${idx}`;
        }
        const name = String(p.name).trim();
        const code = String(p.code || `TKO-0${idx}`).trim();
        await db.execute({
          sql: "INSERT INTO branches (id, name, code, address, phone, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
          args: [newId, name, code, String(p.address || ""), String(p.phone || ""), now, now],
        });
        createdBranchesByLower.set(name.toLowerCase(), newId);
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: newId, recordType: "other", message: `Cabang "${name}" (${code}) berhasil ditambahkan`, committedAt: now },
        });
        continue;
      }

      if (item.type === "update_branch") {
        const bid = String(p.branchId);
        await db.execute({
          sql: "UPDATE branches SET name = ?, code = ?, address = ?, phone = ?, is_active = ?, updated_at = ? WHERE id = ?",
          args: [String(p.name), String(p.code), String(p.address || ""), String(p.phone || ""), p.isActive ? 1 : 0, now, bid],
        });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: bid, recordType: "other", message: `Cabang "${p.name}" diperbarui`, committedAt: now },
        });
        continue;
      }

      if (item.type === "map_account_branch") {
        const accId = await resolveLiveAccountId(p.accountId, p.accountName);
        if (!accId) throw new Error("Rekening tidak ditemukan.");
        const targetBranch = createdBranchesByLower.get(String(p.branchId || "").toLowerCase()) || String(p.branchId || "all");
        await db.execute({
          sql: "UPDATE accounts SET branch_id = ?, updated_at = ? WHERE id = ?",
          args: [targetBranch, now, accId],
        });
        committedCount++;
        updatedItems.push({
          ...item,
          status: "committed",
          result: { referenceNo: `ACC-${accId}`, recordId: accId, recordType: "other", message: `Rekening "${p.accountName}" dipetakan ke ${targetBranch}`, committedAt: now },
        });
        continue;
      }

      throw new Error(`Tipe aksi belum dikenali: ${item.type}`);
    } catch (err: unknown) {
      failedCount++;
      const errMsg = err instanceof Error ? err.message : formatDbError(err).message;
      updatedItems.push({
        ...item,
        status: "failed",
        result: { error: errMsg },
      });
    }
  }

  const nextStatus: ActionPlanDraft["status"] =
    committedCount > 0 && failedCount === 0
      ? "committed"
      : committedCount > 0 && failedCount > 0
        ? "partial"
        : "draft";

  const nextPlan: ActionPlanDraft = {
    ...plan,
    items: updatedItems,
    status: nextStatus,
  };

  const message =
    failedCount === 0
      ? committedCount === 1
        ? updatedItems.find((x) => x.status === "committed")?.result?.message || "Aksi berhasil dijalankan!"
        : `Berhasil menjalankan ${committedCount} aksi sekaligus tanpa selisih!`
      : `${committedCount} aksi berhasil, ${failedCount} aksi gagal — cek detail di setiap baris.`;

  return {
    success: committedCount > 0 || failedCount === 0,
    plan: nextPlan,
    committedCount,
    failedCount,
    message,
  };
}
