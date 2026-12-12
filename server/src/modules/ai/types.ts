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
  missingField: "principalAmount" | "amount" | "digitalAccount" | "sourceAccount" | "targetAccount";
  partialIntent: ParsedIntentResult;
  quickReplies: Array<{ label: string; value: string }>;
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
  kind: "draft" | "report" | "clarify" | "chat" | "help" | "error";
  engine?: "builtin" | "llm";
  modelUsed?: string;
  llmWarning?: string;
  draft?: TransactionDraft;
  report?: FinancialReportPayload;
  clarify?: ClarificationPayload;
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
