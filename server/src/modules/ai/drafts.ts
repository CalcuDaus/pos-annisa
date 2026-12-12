import crypto from "node:crypto";
import type { AccountRecord, BranchRecord } from "../../types/models";
import { computeExchangeSettlement, isCashAccountName, type FeeSettlementMode } from "../../config/accounting";
import { computeExchangeFee } from "../exchanges";
import { matchAccountInText } from "./parser";
import type { AiTransactionKind, BalanceImpactRow, ParsedIntentResult, TransactionDraft } from "./types";

function resolveCashCandidate(
  accounts: AccountRecord[],
  branches: BranchRecord[],
  branchId: string,
  hint?: string | null,
  excludeId?: number | null
): {
  account: AccountRecord | null;
  willReactivate: boolean;
  willCreate: boolean;
  proposedName?: string;
} {
  const excluded = excludeId ? [excludeId] : [];
  if (hint) {
    const hinted = matchAccountInText(hint, accounts, { preferCash: true, excludeIds: excluded });
    if (hinted && isCashAccountName(hinted.account_name)) {
      return { account: hinted, willReactivate: !hinted.is_active, willCreate: false };
    }
  }

  // 1. Active cash account for this branch (or shared 'all')
  const activeBranchCash = accounts.find(
    (a) =>
      a.is_active &&
      a.id !== excludeId &&
      isCashAccountName(a.account_name) &&
      (branchId === "all" || a.branch_id === branchId || a.branch_id === "all")
  );
  if (activeBranchCash) {
    return { account: activeBranchCash, willReactivate: false, willCreate: false };
  }

  // 2. Any active cash account across branches
  const anyActiveCash = accounts.find((a) => a.is_active && a.id !== excludeId && isCashAccountName(a.account_name));
  if (anyActiveCash) {
    return { account: anyActiveCash, willReactivate: false, willCreate: false };
  }

  // 3. Inactive cash account matching this branch (can be auto-reactivated!)
  const inactiveBranchCash = accounts.find(
    (a) =>
      !a.is_active &&
      a.id !== excludeId &&
      isCashAccountName(a.account_name) &&
      (branchId === "all" || a.branch_id === branchId || a.branch_id === "all")
  );
  if (inactiveBranchCash) {
    return { account: inactiveBranchCash, willReactivate: true, willCreate: false };
  }

  // 4. Propose creating a dedicated Kas Tunai drawer for this branch
  const targetBranch = branches.find((b) => b.id === branchId);
  const proposedName = targetBranch ? `Kas Tunai - ${targetBranch.name}` : "Kas Tunai (Laci Utama)";
  return { account: null, willReactivate: false, willCreate: true, proposedName };
}

function resolveDigitalCandidate(
  accounts: AccountRecord[],
  branchId: string,
  hint?: string | null
): AccountRecord | null {
  if (hint) {
    const hinted = matchAccountInText(hint, accounts, { preferDigital: true });
    if (hinted && !isCashAccountName(hinted.account_name)) {
      return hinted;
    }
  }
  return (
    accounts.find(
      (a) =>
        a.is_active &&
        !isCashAccountName(a.account_name) &&
        (branchId === "all" || a.branch_id === branchId || a.branch_id === "all")
    ) ||
    accounts.find((a) => a.is_active && !isCashAccountName(a.account_name)) ||
    null
  );
}

export interface DraftBuildInput {
  draftId?: string;
  kind: AiTransactionKind;
  principalAmount: number;
  adminFee?: number | null;
  feeExplicit?: boolean;
  feeSettlement?: FeeSettlementMode;
  digitalAccountId?: number | null;
  cashAccountId?: number | null;
  fromAccountId?: number | null;
  toAccountId?: number | null;
  accountId?: number | null;
  digitalAccountHint?: string | null;
  cashAccountHint?: string | null;
  fromAccountHint?: string | null;
  toAccountHint?: string | null;
  accountHint?: string | null;
  category?: string | null;
  customerName?: string | null;
  note?: string | null;
  branchId: string;
}

export async function buildVerifiedTransactionDraft(
  input: DraftBuildInput,
  accounts: AccountRecord[],
  branches: BranchRecord[]
): Promise<TransactionDraft> {
  const draftId = input.draftId || `ai-tx-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const principal = Math.max(0, Math.round(Number(input.principalAmount) || 0));
  const warnings: string[] = [];
  const errors: string[] = [];

  if (principal <= 0) {
    errors.push("Nominal transaksi harus lebih dari Rp 0.");
  }

  // 1. Agency Exchanges (Cash <-> Digital)
  if (input.kind === "exchange_cash_to_digital" || input.kind === "exchange_digital_to_cash") {
    const exType = input.kind === "exchange_cash_to_digital" ? "cash_to_digital" : "digital_to_cash";

    const digitalAcc =
      (input.digitalAccountId ? accounts.find((a) => a.id === Number(input.digitalAccountId)) : null) ||
      resolveDigitalCandidate(accounts, input.branchId, input.digitalAccountHint);

    // Derive target branch from digital account if current view is "all"
    const effectiveBranch =
      input.branchId !== "all" ? input.branchId : digitalAcc?.branch_id || "all";

    let cashAcc: AccountRecord | null = input.cashAccountId
      ? accounts.find((a) => a.id === Number(input.cashAccountId)) || null
      : null;
    let willReactivateCash = false;
    let willCreateCash = false;
    let proposedCashName: string | undefined;

    if (!cashAcc) {
      const resolvedCash = resolveCashCandidate(
        accounts,
        branches,
        effectiveBranch,
        input.cashAccountHint,
        digitalAcc?.id ?? null
      );
      cashAcc = resolvedCash.account;
      willReactivateCash = resolvedCash.willReactivate;
      willCreateCash = resolvedCash.willCreate;
      proposedCashName = resolvedCash.proposedName;
    } else if (!cashAcc.is_active) {
      willReactivateCash = true;
    }

    if (!digitalAcc) {
      errors.push("Belum ada rekening digital (DANA/Bank/E-Wallet) yang aktif. Buat rekening digital dulu di menu Rekening & Kas.");
    }
    if (digitalAcc && cashAcc && digitalAcc.id === cashAcc.id) {
      errors.push("Rekening Kas Tunai dan Rekening Digital tidak boleh sama! Pilih rekening kas tunai yang berbeda.");
    }

    let adminFee = 0;
    if (input.adminFee !== undefined && input.adminFee !== null && !Number.isNaN(Number(input.adminFee))) {
      adminFee = Math.max(0, Math.round(Number(input.adminFee)));
    } else if (principal > 0) {
      adminFee = await computeExchangeFee(principal);
      if (adminFee > 0 && !input.feeExplicit) {
        warnings.push(
          `Untung/biaya admin otomatis dihitung Rp ${adminFee.toLocaleString("id-ID")} sesuai tarif tier. Anda bisa mengubahnya langsung di kartu ini.`
        );
      }
    }

    const settlement = computeExchangeSettlement(exType, principal, adminFee, input.feeSettlement);

    if (exType === "digital_to_cash" && settlement.feeSettlement === "deduct_cash" && principal <= adminFee && principal > 0) {
      errors.push(
        "Untuk Tarik Tunai potong kas, nominal pokok harus lebih besar dari biaya admin, atau ubah metode ke 'Tambah ke Transfer Digital'."
      );
    }

    const impacts: BalanceImpactRow[] = [];

    if (digitalAcc) {
      const nextDig = digitalAcc.balance + settlement.digitalDelta;
      impacts.push({
        accountId: digitalAcc.id,
        accountName: digitalAcc.account_name,
        role: "digital",
        before: digitalAcc.balance,
        delta: settlement.digitalDelta,
        after: nextDig,
      });
      if (nextDig < 0) {
        errors.push(
          `Saldo ${digitalAcc.account_name} tidak mencukupi (tersedia Rp ${digitalAcc.balance.toLocaleString("id-ID")}, butuh Rp ${Math.abs(settlement.digitalDelta).toLocaleString("id-ID")}).`
        );
      }
    }

    const cashBefore = cashAcc ? cashAcc.balance : 0;
    const cashAfter = cashBefore + settlement.cashDelta;
    const cashDisplayName = cashAcc ? cashAcc.account_name : proposedCashName || "Kas Tunai";

    impacts.push({
      accountId: cashAcc ? cashAcc.id : null,
      accountName: cashDisplayName,
      role: "cash",
      before: cashBefore,
      delta: settlement.cashDelta,
      after: cashAfter,
      willCreate: willCreateCash,
      willReactivate: willReactivateCash,
    });

    if (willCreateCash) {
      warnings.push(
        `Cabang ini belum punya laci kas tunai aktif. Saat disimpan, rekening "${cashDisplayName}" akan dibuat otomatis agar uang cash fisik tercatat & selisih Rp 0.`
      );
    } else if (willReactivateCash && cashAcc) {
      warnings.push(
        `Rekening "${cashAcc.account_name}" sedang nonaktif dan akan otomatis diaktifkan kembali agar pencatatan kas tidak selisih.`
      );
    }

    if (cashAfter < 0) {
      errors.push(
        `Uang tunai di ${cashDisplayName} tidak mencukupi (tersedia Rp ${cashBefore.toLocaleString("id-ID")}, butuh Rp ${Math.abs(settlement.cashDelta).toLocaleString("id-ID")}).`
      );
    }

    const expectedNetAssetDelta = impacts.reduce((s, r) => s + r.delta, 0);
    const selisih = expectedNetAssetDelta - adminFee;

    return {
      draftId,
      kind: input.kind,
      title:
        exType === "cash_to_digital"
          ? `Beli Saldo / Top-Up (${digitalAcc?.account_name || "Digital"})`
          : `Tarik Tunai (${digitalAcc?.account_name || "Digital"})`,
      subtitle:
        exType === "cash_to_digital"
          ? `Pelanggan bayar cash Rp ${settlement.totalReceived.toLocaleString("id-ID")} → Saldo ${digitalAcc?.account_name || "Digital"} keluar Rp ${principal.toLocaleString("id-ID")} • Untung +Rp ${adminFee.toLocaleString("id-ID")}`
          : settlement.feeSettlement === "add_digital"
            ? `Pelanggan transfer Rp ${(principal + adminFee).toLocaleString("id-ID")} ke ${digitalAcc?.account_name || "Digital"} → Kas keluar Rp ${principal.toLocaleString("id-ID")} • Untung +Rp ${adminFee.toLocaleString("id-ID")}`
            : `Pelanggan transfer Rp ${principal.toLocaleString("id-ID")} ke ${digitalAcc?.account_name || "Digital"} → Kas keluar bersih Rp ${Math.max(0, principal - adminFee).toLocaleString("id-ID")} • Untung +Rp ${adminFee.toLocaleString("id-ID")}`,
      principalAmount: principal,
      adminFee,
      feeSettlement: settlement.feeSettlement,
      digitalAccountId: digitalAcc?.id ?? null,
      cashAccountId: cashAcc?.id ?? null,
      customerName: input.customerName || undefined,
      note: (input.note || "").trim(),
      branchId: effectiveBranch,
      autoCreateCashAccount: willCreateCash || willReactivateCash,
      proposedCashAccountName: willCreateCash ? cashDisplayName : undefined,
      impacts,
      profitImpact: adminFee,
      expectedNetAssetDelta,
      selisih,
      isBalanced: selisih === 0 && errors.length === 0,
      warnings,
      errors,
      canCommit: selisih === 0 && errors.length === 0,
      status: "draft",
    };
  }

  // 2. Internal Liquidity Transfer
  if (input.kind === "transfer") {
    const activeAccounts = accounts.filter((a) => a.is_active);
    const fromAcc =
      (input.fromAccountId ? accounts.find((a) => a.id === Number(input.fromAccountId)) : null) ||
      (input.fromAccountHint ? matchAccountInText(input.fromAccountHint, accounts) : null) ||
      activeAccounts[0] ||
      null;
    const toAcc =
      (input.toAccountId ? accounts.find((a) => a.id === Number(input.toAccountId)) : null) ||
      (input.toAccountHint
        ? matchAccountInText(input.toAccountHint, accounts, { excludeIds: fromAcc ? [fromAcc.id] : [] })
        : null) ||
      activeAccounts.find((a) => a.id !== fromAcc?.id) ||
      null;

    const fee = Math.max(0, Math.round(Number(input.adminFee) || 0));
    const totalDeducted = principal + fee;

    if (!fromAcc || !toAcc) {
      errors.push("Minimal dibutuhkan 2 rekening aktif (asal & tujuan) untuk melakukan transfer antar rekening.");
    } else if (fromAcc.id === toAcc.id) {
      errors.push("Rekening asal dan tujuan transfer tidak boleh sama.");
    }

    const impacts: BalanceImpactRow[] = [];
    if (fromAcc) {
      const afterFrom = fromAcc.balance - totalDeducted;
      impacts.push({
        accountId: fromAcc.id,
        accountName: fromAcc.account_name,
        role: "source",
        before: fromAcc.balance,
        delta: -totalDeducted,
        after: afterFrom,
      });
      if (afterFrom < 0) {
        errors.push(`Saldo ${fromAcc.account_name} tidak cukup (tersedia Rp ${fromAcc.balance.toLocaleString("id-ID")}, butuh Rp ${totalDeducted.toLocaleString("id-ID")}).`);
      }
    }
    if (toAcc) {
      impacts.push({
        accountId: toAcc.id,
        accountName: toAcc.account_name,
        role: "target",
        before: toAcc.balance,
        delta: principal,
        after: toAcc.balance + principal,
      });
    }

    const expectedNetAssetDelta = impacts.reduce((s, r) => s + r.delta, 0);
    // Transfer fee is recorded as expense (-fee), so ΔAssets should equal -fee
    const selisih = expectedNetAssetDelta - -fee;

    return {
      draftId,
      kind: "transfer",
      title: `Transfer Antar Rekening`,
      subtitle: `${fromAcc?.account_name || "?"} → ${toAcc?.account_name || "?"} sebesar Rp ${principal.toLocaleString("id-ID")}${fee > 0 ? ` (+ biaya admin Rp ${fee.toLocaleString("id-ID")})` : ""}`,
      principalAmount: principal,
      adminFee: fee,
      fromAccountId: fromAcc?.id ?? null,
      toAccountId: toAcc?.id ?? null,
      note: (input.note || "").trim(),
      branchId: input.branchId,
      impacts,
      profitImpact: -fee,
      expectedNetAssetDelta,
      selisih,
      isBalanced: selisih === 0 && errors.length === 0,
      warnings,
      errors,
      canCommit: selisih === 0 && errors.length === 0,
      status: "draft",
    };
  }

  // 3. Operational Expense
  if (input.kind === "expense") {
    const resolvedAcc =
      (input.accountId ? accounts.find((a) => a.id === Number(input.accountId)) : null) ||
      (input.accountHint ? matchAccountInText(input.accountHint, accounts, { preferCash: true }) : null) ||
      accounts.find((a) => a.is_active && isCashAccountName(a.account_name)) ||
      accounts.find((a) => a.is_active) ||
      null;

    const category = (input.category || "Operasional Toko").trim();
    const impacts: BalanceImpactRow[] = [];

    if (!resolvedAcc) {
      errors.push("Tidak ada rekening aktif untuk sumber pembayaran pengeluaran.");
    } else {
      const after = resolvedAcc.balance - principal;
      impacts.push({
        accountId: resolvedAcc.id,
        accountName: resolvedAcc.account_name,
        role: "source",
        before: resolvedAcc.balance,
        delta: -principal,
        after,
      });
      if (after < 0) {
        errors.push(`Saldo ${resolvedAcc.account_name} tidak cukup untuk pengeluaran ini (tersedia Rp ${resolvedAcc.balance.toLocaleString("id-ID")}).`);
      }
    }

    const expectedNetAssetDelta = impacts.reduce((s, r) => s + r.delta, 0);
    const selisih = expectedNetAssetDelta - -principal;

    return {
      draftId,
      kind: "expense",
      title: `Pengeluaran: ${category}`,
      subtitle: `Potong saldo ${resolvedAcc?.account_name || "Rekening"} sebesar Rp ${principal.toLocaleString("id-ID")}`,
      principalAmount: principal,
      adminFee: 0,
      accountId: resolvedAcc?.id ?? null,
      category,
      note: (input.note || "").trim(),
      branchId: resolvedAcc?.branch_id || input.branchId,
      impacts,
      profitImpact: -principal,
      expectedNetAssetDelta,
      selisih,
      isBalanced: selisih === 0 && errors.length === 0,
      warnings,
      errors,
      canCommit: selisih === 0 && errors.length === 0,
      status: "draft",
    };
  }

  // 4. Cash-in (Operating Income or Capital Top-up)
  const isCapital = input.kind === "cash_in_capital";
  const resolvedAcc =
    (input.accountId ? accounts.find((a) => a.id === Number(input.accountId)) : null) ||
    (input.accountHint ? matchAccountInText(input.accountHint, accounts) : null) ||
    accounts.find((a) => a.is_active) ||
    null;

  const impacts: BalanceImpactRow[] = [];
  if (!resolvedAcc) {
    errors.push("Belum ada rekening aktif tujuan pemasukan.");
  } else {
    impacts.push({
      accountId: resolvedAcc.id,
      accountName: resolvedAcc.account_name,
      role: "target",
      before: resolvedAcc.balance,
      delta: principal,
      after: resolvedAcc.balance + principal,
    });
  }

  const expectedNetAssetDelta = impacts.reduce((s, r) => s + r.delta, 0);
  const selisih = expectedNetAssetDelta - principal;

  return {
    draftId,
    kind: input.kind,
    title: isCapital ? `Tambah Modal (${resolvedAcc?.account_name || "Rekening"})` : `Pemasukan Lainnya (${resolvedAcc?.account_name || "Rekening"})`,
    subtitle: isCapital
      ? `Saldo ${resolvedAcc?.account_name || "Rekening"} bertambah +Rp ${principal.toLocaleString("id-ID")} (Dicatat sebagai modal, bukan laba operasional)`
      : `Saldo ${resolvedAcc?.account_name || "Rekening"} bertambah +Rp ${principal.toLocaleString("id-ID")} & dicatat sebagai pendapatan`,
    principalAmount: principal,
    adminFee: 0,
    accountId: resolvedAcc?.id ?? null,
    note: (input.note || "").trim(),
    branchId: resolvedAcc?.branch_id || input.branchId,
    impacts,
    profitImpact: isCapital ? 0 : principal,
    expectedNetAssetDelta,
    selisih,
    isBalanced: selisih === 0 && errors.length === 0,
    warnings,
    errors,
    canCommit: selisih === 0 && errors.length === 0,
    status: "draft",
  };
}

export async function buildDraftFromParsedIntent(
  parsed: ParsedIntentResult,
  accounts: AccountRecord[],
  branches: BranchRecord[],
  branchId: string
): Promise<TransactionDraft> {
  return buildVerifiedTransactionDraft(
    {
      kind: parsed.intent as AiTransactionKind,
      principalAmount: parsed.principalAmount || 0,
      adminFee: parsed.adminFee,
      feeExplicit: parsed.feeExplicit,
      feeSettlement: parsed.feeSettlement,
      digitalAccountHint: parsed.digitalAccountHint,
      cashAccountHint: parsed.cashAccountHint,
      fromAccountHint: parsed.fromAccountHint,
      toAccountHint: parsed.toAccountHint,
      accountHint: parsed.accountHint,
      category: parsed.category,
      customerName: parsed.customerName,
      note: parsed.note || parsed.rawText,
      branchId,
    },
    accounts,
    branches
  );
}
