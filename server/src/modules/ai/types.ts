import type { FeeSettlementMode } from "../../config/accounting";

export type AiTransactionKind =
  | "exchange_cash_to_digital"
  | "exchange_digital_to_cash"
  | "transfer"
  | "expense"
  | "cash_in_income"
  | "cash_in_capital";

export type AiReportKind =
  | "summary"
  | "balances"
  | "audit"
  | "mutations"
  | "expenses"
  | "debts_deposits";

export type AiPeriodKey = "today" | "yesterday" | "7d" | "30d" | "month" | "all";

export type AiActionType =
  // Keuangan & Akuntansi (Anti-Selisih Rp 0)
  | "exchange_cash_to_digital"
  | "exchange_digital_to_cash"
  | "transfer"
  | "expense"
  | "cash_in_income"
  | "cash_in_capital"
  | "record_ppob_profit"
  | "adjust_balance"
  | "sync_ledger"
  | "void_exchange"
  | "void_transfer"
  | "void_expense"
  | "pos_checkout"
  // Rekening & Kas
  | "create_account"
  | "update_account"
  | "ensure_cash"
  // Produk, Stok & Kategori
  | "create_product"
  | "update_product"
  | "update_branch_stock"
  | "delete_product"
  | "create_category"
  | "update_category"
  | "delete_category"
  // Pelanggan, Hutang & Titipan
  | "create_customer"
  | "create_debt"
  | "add_debt"
  | "payoff_debt"
  | "create_deposit"
  | "withdraw_deposit"
  | "payoff_deposit"
  // Cabang & Mapping (Owner)
  | "create_branch"
  | "update_branch"
  | "map_account_branch";

export interface SuggestedRoute {
  label: string;
  path: string;
}

export interface ActionDetailRow {
  label: string;
  value: string;
  tone?: "neutral" | "success" | "danger" | "warning" | "primary";
}

export interface RawAiAction {
  type: AiActionType;
  // Financial & account fields
  principalAmount?: number | null;
  amount?: number | null;
  adminFee?: number | null;
  feeExplicit?: boolean;
  feeSettlement?: FeeSettlementMode;
  targetBalance?: number | null;
  syncHistoricalDiscrepancy?: boolean;
  digitalAccountId?: number | null;
  digitalAccountHint?: string | null;
  cashAccountId?: number | null;
  cashAccountHint?: string | null;
  fromAccountId?: number | null;
  fromAccountHint?: string | null;
  toAccountId?: number | null;
  toAccountHint?: string | null;
  accountId?: number | null;
  accountHint?: string | null;
  accountName?: string | null;
  newAccountName?: string | null;
  initialBalance?: number | null;
  isActive?: boolean | null;
  imageUrl?: string | null;
  // Void references
  recordId?: number | null;
  referenceNo?: string | null;
  reason?: string | null;
  // PPOB / Tagihan profit-only fields
  serviceName?: string | null;
  billAmount?: number | null;
  sellingPrice?: number | null;
  // Expense / notes / metadata
  category?: string | null;
  note?: string | null;
  description?: string | null;
  branchId?: string | null;
  branchHint?: string | null;
  // Products & Stock & Categories
  productId?: number | null;
  productHint?: string | null;
  productName?: string | null;
  productCode?: string | null;
  barcode?: string | null;
  categoryId?: number | null;
  categoryHint?: string | null;
  categoryName?: string | null;
  newCategoryName?: string | null;
  costPrice?: number | null;
  price?: number | null;
  stock?: number | null;
  stockDelta?: number | null;
  stockMode?: "tracked" | "unlimited" | null;
  // POS retail checkout items
  items?: Array<{
    productId?: number | null;
    productHint?: string | null;
    quantity: number;
  }>;
  paymentMethod?: "cash" | "transfer" | "qris" | "debt" | null;
  payment?: number | null;
  // Customers, Debts & Deposits
  customerId?: number | null;
  customerName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  debtId?: number | null;
  depositId?: number | null;
  // Branches
  branchName?: string | null;
  branchCode?: string | null;
}

export interface ActionPlanItem {
  itemId: string;
  index: number;
  type: AiActionType;
  badge: string;
  tone: "primary" | "success" | "warning" | "danger" | "info";
  title: string;
  subtitle: string;
  enabled: boolean;
  isDestructive: boolean;
  params: Record<string, unknown>;
  rawAction: RawAiAction;
  impacts: BalanceImpactRow[];
  details: ActionDetailRow[];
  profitImpact: number;
  selisih: number;
  warnings: string[];
  errors: string[];
  canExecute: boolean;
  status: "pending" | "committed" | "failed" | "skipped" | "voided";
  result?: {
    referenceNo?: string;
    recordId?: number;
    recordType?: "exchange" | "expense" | "transfer" | "cash_in" | "adjustment" | "ppob" | "other";
    message?: string;
    error?: string;
    committedAt?: string;
  };
}

export interface ActionPlanDraft {
  planId: string;
  title: string;
  summary: string;
  branchId: string;
  items: ActionPlanItem[];
  totalEnabled: number;
  executableCount: number;
  hasErrors: boolean;
  hasWarnings: boolean;
  requiresConfirmation: boolean;
  totalProfitImpact: number;
  totalSelisih: number;
  status: "draft" | "committed" | "partial" | "cancelled";
  suggestedRoute?: SuggestedRoute;
}

export interface BalanceImpactRow {
  accountId: number | null;
  accountName: string;
  role: "digital" | "cash" | "source" | "target";
  before: number;
  delta: number;
  after: number;
  willCreate?: boolean;
  willReactivate?: boolean;
}

export interface TransactionDraft {
  draftId: string;
  kind: AiTransactionKind;
  title: string;
  subtitle: string;
  principalAmount: number;
  adminFee: number;
  feeSettlement?: FeeSettlementMode;
  digitalAccountId?: number | null;
  cashAccountId?: number | null;
  fromAccountId?: number | null;
  toAccountId?: number | null;
  accountId?: number | null;
  category?: string;
  customerName?: string;
  note: string;
  branchId: string;
  autoCreateCashAccount?: boolean;
  proposedCashAccountName?: string;
  impacts: BalanceImpactRow[];
  profitImpact: number;
  expectedNetAssetDelta: number;
  selisih: number;
  isBalanced: boolean;
  warnings: string[];
  errors: string[];
  canCommit: boolean;
  status: "draft" | "committed" | "voided";
  committedResult?: {
    referenceNo?: string;
    recordId?: number;
    recordType?: "exchange" | "transfer" | "expense" | "cash_in";
    message?: string;
    committedAt?: string;
  };
}

export interface FinancialReportKpi {
  label: string;
  value: number;
  display: string;
  tone: "neutral" | "success" | "danger" | "primary" | "warning";
  sub?: string;
}

export interface FinancialReportAccountRow {
  id: number;
  name: string;
  branchName: string;
  balance: number;
  todayIn: number;
  todayOut: number;
  ledgerBalance: number;
  discrepancy: number;
  isBalanced: boolean;
}

export interface FinancialReportPayload {
  reportType: AiReportKind;
  title: string;
  periodLabel: string;
  branchLabel: string;
  generatedAt: string;
  kpis: FinancialReportKpi[];
  accounts?: FinancialReportAccountRow[];
  breakdown?: Array<{ label: string; amount: number; count?: number; type: "in" | "out" | "info" }>;
  recentItems?: Array<{
    time: string;
    title: string;
    subtitle: string;
    amount: number;
    direction: "in" | "out" | "neutral";
    ref?: string;
  }>;
  auditStatus: {
    isBalanced: boolean;
    totalDiscrepancy: number;
    message: string;
  };
  whatsappText: string;
}

export interface ClarificationPayload {
  missingField:
    | "principalAmount"
    | "amount"
    | "digitalAccount"
    | "sourceAccount"
    | "targetAccount"
    | "details";
  question?: string;
  missingDetails?: string[];
  partialIntent?: ParsedIntentResult;
  partialActions?: RawAiAction[];
  originalMessage?: string;
  quickReplies: Array<{ label: string; value: string }>;
}

export interface LlmAgentDecision {
  mode: "action_plan" | "report" | "clarify" | "chat" | "help";
  confidence: number;
  engine: "builtin" | "llm";
  modelUsed?: string;
  reply?: string | null;
  actions?: RawAiAction[];
  report?: {
    reportType: AiReportKind;
    period: AiPeriodKey;
    accountHint?: string | null;
    branchHint?: string | null;
  };
  clarify?: {
    question: string;
    missingDetails?: string[];
    partialActions?: RawAiAction[];
    quickReplies?: Array<{ label: string; value: string }>;
  };
  suggestedRoute?: SuggestedRoute | null;
  rawText: string;
}

export interface ParsedIntentResult {
  intent:
    | AiTransactionKind
    | "report"
    | "chat"
    | "help"
    | "unknown";
  confidence: number;
  engine: "builtin" | "llm";
  modelUsed?: string;
  reply?: string | null;
  principalAmount?: number | null;
  adminFee?: number | null;
  feeExplicit?: boolean;
  feeSettlement?: FeeSettlementMode;
  digitalAccountHint?: string | null;
  cashAccountHint?: string | null;
  fromAccountHint?: string | null;
  toAccountHint?: string | null;
  accountHint?: string | null;
  category?: string | null;
  customerName?: string | null;
  note?: string | null;
  reportType?: AiReportKind;
  period?: AiPeriodKey;
  branchHint?: string | null;
  rawText: string;
  missingFields?: string[];
  clarificationHint?: string;
}

export interface AiMessagePayload {
  kind: "draft" | "plan" | "report" | "clarify" | "chat" | "help" | "error";
  engine?: "builtin" | "llm";
  modelUsed?: string;
  llmWarning?: string;
  draft?: TransactionDraft;
  plan?: ActionPlanDraft;
  report?: FinancialReportPayload;
  clarify?: ClarificationPayload;
  suggestedRoute?: SuggestedRoute | null;
  quickPrompts?: Array<{ label: string; prompt: string }>;
}

export interface AiChatMessageRecord {
  id: number;
  session_id: string;
  user_id: string | null;
  branch_id: string;
  role: "user" | "assistant";
  content: string;
  payload: AiMessagePayload | null;
  created_at: string;
}

export interface AiRuntimeConfig {
  provider: "builtin" | "gemini" | "groq" | "openai_compatible";
  model: string;
  baseUrl: string;
  apiKey: string;
  hasApiKey: boolean;
  autoConfirm: boolean;
}
