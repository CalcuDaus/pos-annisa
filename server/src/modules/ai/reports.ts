import { getDb, isDbConfigured, toBool, toNum, toNullableStr, toStr } from "../../config/db";
import { computeAccountLedgerAudit, getWibRange, isVoidedNote } from "../../config/accounting";
import { getBranches } from "../branches";
import type { AiPeriodKey, AiReportKind, FinancialReportAccountRow, FinancialReportPayload } from "./types";
import { matchAccountInText } from "./parser";
import type { AccountRecord } from "../../types/models";

function formatRp(val: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Math.round(val || 0));
}

function formatWibTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16);
  }
}

export async function generateFinancialReport(params: {
  reportType: AiReportKind;
  period?: AiPeriodKey;
  branchId?: string;
  accountHint?: string | null;
}): Promise<FinancialReportPayload> {
  const period: AiPeriodKey = params.period || "today";
  const branchId = params.branchId || "all";
  const range = getWibRange(period);
  const todayRange = getWibRange("today");

  if (!isDbConfigured()) {
    return {
      reportType: params.reportType,
      title: "Laporan Keuangan",
      periodLabel: range.label,
      branchLabel: "Semua Cabang",
      generatedAt: new Date().toISOString(),
      kpis: [],
      auditStatus: { isBalanced: true, totalDiscrepancy: 0, message: "Database belum terkonfigurasi" },
      whatsappText: "Database belum terkonfigurasi.",
    };
  }

  const db = await getDb();
  const [
    branches,
    accountsRes,
    ledgerAuditMap,
    todayMutRes,
    salesRes,
    exchangeRes,
    incomesRes,
    expensesRes,
    recentMutRes,
    debtsRes,
    depositsRes,
  ] = await Promise.all([
    getBranches(),
    db.execute("SELECT * FROM accounts WHERE is_active = 1 ORDER BY id ASC"),
    computeAccountLedgerAudit(db),
    db.execute({
      sql: "SELECT account_id, mutation_type, amount FROM account_mutations WHERE created_at >= ?",
      args: [todayRange.startIso],
    }),
    db.execute({
      sql: "SELECT id, invoice, total, account_id, payment_method, created_at FROM sales WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC",
      args: [range.startIso, range.endIso],
    }),
    db.execute({
      sql: `SELECT e.*, da.account_name AS da_name, ca.account_name AS ca_name
            FROM exchange_transactions e
            LEFT JOIN accounts da ON da.id = e.digital_account_id
            LEFT JOIN accounts ca ON ca.id = e.cash_account_id
            WHERE e.created_at >= ? AND e.created_at <= ?
            ORDER BY e.created_at DESC`,
      args: [range.startIso, range.endIso],
    }),
    db.execute({
      sql: "SELECT id, date, amount, source_type, source_id, branch_id, description, created_at FROM incomes WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC",
      args: [range.startIso, range.endIso],
    }),
    db.execute({
      sql: `SELECT e.*, a.account_name AS acc_name
            FROM expenses e
            LEFT JOIN accounts a ON a.id = e.account_id
            WHERE e.created_at >= ? AND e.created_at <= ?
            ORDER BY e.created_at DESC`,
      args: [range.startIso, range.endIso],
    }),
    db.execute({
      sql: `SELECT m.*, a.account_name AS acc_name, a.branch_id AS acc_branch_id
            FROM account_mutations m
            LEFT JOIN accounts a ON a.id = m.account_id
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT 40`,
      args: [],
    }),
    db.execute(
      `SELECT d.*, c.name AS cust_name
       FROM debts d LEFT JOIN customers c ON c.id = d.customer_id
       WHERE d.amount > 0 ORDER BY d.amount DESC`
    ),
    db.execute(
      `SELECT d.*, c.name AS cust_name
       FROM deposits d LEFT JOIN customers c ON c.id = d.customer_id
       WHERE d.amount > 0 ORDER BY d.amount DESC`
    ),
  ]);

  const branchNameMap = new Map<string, string>();
  for (const b of branches) branchNameMap.set(b.id, b.name);

  const branchLabel =
    branchId === "all" ? "Semua Cabang (Konsolidasi)" : branchNameMap.get(branchId) || branchId;

  const allActiveAccounts: AccountRecord[] = accountsRes.rows.map((r) => ({
    id: toNum(r.id),
    account_name: toStr(r.account_name),
    balance: toNum(r.balance),
    image_url: toNullableStr(r.image_url),
    is_active: toBool(r.is_active),
    branch_id: toStr(r.branch_id, "all"),
    branch_name:
      toStr(r.branch_id, "all") === "all"
        ? "Semua Cabang"
        : branchNameMap.get(toStr(r.branch_id)) || "Semua Cabang",
    created_at: toStr(r.created_at),
    updated_at: toStr(r.updated_at),
  }));

  const matchesBranch = (accBranch: string) =>
    branchId === "all" || accBranch === branchId || accBranch === "all";

  const scopedAccounts = allActiveAccounts.filter((a) => matchesBranch(a.branch_id));
  const targetAccount = params.accountHint ? matchAccountInText(params.accountHint, allActiveAccounts) : null;
  const accountBranchMap = new Map<number, string>();
  for (const a of allActiveAccounts) accountBranchMap.set(a.id, a.branch_id);

  // Build per-account audit rows
  const todayMuts = todayMutRes.rows.map((m) => ({
    account_id: toNum(m.account_id),
    mutation_type: toStr(m.mutation_type),
    amount: toNum(m.amount),
  }));

  const accountRows: FinancialReportAccountRow[] = (targetAccount ? [targetAccount] : scopedAccounts).map((acc) => {
    const muts = todayMuts.filter((m) => m.account_id === acc.id);
    const todayIn = muts.filter((m) => m.mutation_type === "in").reduce((s, m) => s + m.amount, 0);
    const todayOut = muts.filter((m) => m.mutation_type === "out").reduce((s, m) => s + m.amount, 0);
    const audit = ledgerAuditMap.get(acc.id);
    const ledgerBalance = audit ? audit.ledgerBalance : acc.balance;
    const discrepancy = Math.round(acc.balance - ledgerBalance);
    return {
      id: acc.id,
      name: acc.account_name,
      branchName: acc.branch_name || "Semua Cabang",
      balance: acc.balance,
      todayIn,
      todayOut,
      ledgerBalance,
      discrepancy,
      isBalanced: Math.abs(discrepancy) < 1,
    };
  });

  const totalBalance = accountRows.reduce((s, a) => s + a.balance, 0);
  const totalDiscrepancy = accountRows.reduce((s, a) => s + Math.abs(a.discrepancy), 0);
  const auditStatus = {
    isBalanced: totalDiscrepancy === 0,
    totalDiscrepancy,
    message:
      totalDiscrepancy === 0
        ? `Selisih Rp 0 — Semua ${accountRows.length} rekening cocok 100% dengan buku mutasi.`
        : `Terdeteksi selisih historis sebesar ${formatRp(totalDiscrepancy)} antara saldo rekening dan total mutasi. Periksa tabel audit di bawah.`,
  };

  // Financial flow calculations (zero double-counting!)
  const validSales = salesRes.rows
    .map((s) => ({
      invoice: toStr(s.invoice),
      total: toNum(s.total),
      account_id: toNum(s.account_id),
      payment_method: toStr(s.payment_method),
      created_at: toStr(s.created_at),
    }))
    .filter((s) => matchesBranch(accountBranchMap.get(s.account_id) || "all"));

  const activeExchanges = exchangeRes.rows
    .filter((r) => !isVoidedNote(toNullableStr(r.note)))
    .map((r) => {
      const digBranch = accountBranchMap.get(toNum(r.digital_account_id)) || "all";
      const cashBranch = accountBranchMap.get(toNum(r.cash_account_id)) || "all";
      return {
        reference_no: toStr(r.reference_no),
        type: toStr(r.type),
        principal: toNum(r.principal_amount),
        fee: toNum(r.admin_fee),
        digitalName: toStr(r.da_name, "Digital"),
        cashName: toStr(r.ca_name, "Kas"),
        note: toNullableStr(r.note),
        branch_id: digBranch !== "all" ? digBranch : cashBranch,
        created_at: toStr(r.created_at),
      };
    })
    .filter((e) => matchesBranch(e.branch_id));

  const retailSalesTotal = validSales.reduce((s, x) => s + x.total, 0);
  const exchangeVolume = activeExchanges.reduce((s, x) => s + x.principal, 0);
  const exchangeProfit = activeExchanges.reduce((s, x) => s + x.fee, 0);

  const saleBranchMap = new Map<number, string>();
  for (const s of salesRes.rows) {
    saleBranchMap.set(toNum(s.id), accountBranchMap.get(toNum(s.account_id)) || "all");
  }

  const validIncomes = incomesRes.rows
    .filter((i) => !isVoidedNote(toNullableStr(i.description)))
    .map((i) => {
      const sourceType = toStr(i.source_type);
      const rawBranch = toStr(i.branch_id, "all");
      const resolvedBranch =
        sourceType === "retail_sale" && rawBranch === "all"
          ? saleBranchMap.get(toNum(i.source_id)) || "all"
          : rawBranch;
      return {
        amount: toNum(i.amount),
        source_type: sourceType,
        branch_id: resolvedBranch,
      };
    })
    .filter((i) => {
      if (i.source_type === "retail_sale" && branchId !== "all") {
        return i.branch_id === branchId;
      }
      return matchesBranch(i.branch_id);
    });

  const retailProfit = validIncomes
    .filter((i) => i.source_type === "retail_sale")
    .reduce((s, i) => s + i.amount, 0);
  const otherIncomes = validIncomes.filter(
    (i) => i.source_type !== "exchange_admin" && i.source_type !== "retail_sale"
  );
  const otherIncomeTotal = otherIncomes.reduce((s, i) => s + i.amount, 0);

  const validExpenses = expensesRes.rows
    .filter((e) => !isVoidedNote(toNullableStr(e.description)))
    .map((e) => ({
      id: toNum(e.id),
      date: toStr(e.date),
      amount: toNum(e.amount),
      category: toStr(e.category),
      description: toNullableStr(e.description),
      accountName: toNullableStr(e.acc_name),
      branch_id: toStr(e.branch_id, "all"),
      created_at: toStr(e.created_at),
    }))
    .filter((e) => matchesBranch(e.branch_id));

  const totalExpenses = validExpenses.reduce((s, e) => s + e.amount, 0);
  const totalGrossProfit = retailProfit + exchangeProfit + otherIncomeTotal;
  const netProfit = totalGrossProfit - totalExpenses;

  const totalDebts = debtsRes.rows.reduce((s, d) => s + toNum(d.amount), 0);
  const totalDeposits = depositsRes.rows.reduce((s, d) => s + toNum(d.amount), 0);

  // Build report payload by requested type
  const nowIso = new Date().toISOString();

  if (params.reportType === "balances") {
    const waLines = [
      `*CEK SALDO REKENING - POS ANNISA*`,
      `Cabang: ${branchLabel}`,
      `Total Saldo Aktif: *${formatRp(totalBalance)}*`,
      `--------------------------------`,
      ...accountRows.map(
        (a) => `• ${a.name}: *${formatRp(a.balance)}* (Masuk hari ini +${formatRp(a.todayIn)}, Keluar -${formatRp(a.todayOut)})`
      ),
      `--------------------------------`,
      `Audit: ${auditStatus.isBalanced ? "✅ Selisih Rp 0 (Cocok)" : `⚠️ Selisih ${formatRp(totalDiscrepancy)}`}`,
    ];

    return {
      reportType: "balances",
      title: targetAccount ? `Saldo Rekening: ${targetAccount.account_name}` : "Ringkasan Saldo Semua Rekening",
      periodLabel: "Real-Time Saat Ini",
      branchLabel,
      generatedAt: nowIso,
      kpis: [
        { label: "Total Saldo Aktif", value: totalBalance, display: formatRp(totalBalance), tone: "primary" },
        { label: "Jumlah Rekening", value: accountRows.length, display: `${accountRows.length} Rekening`, tone: "neutral" },
        {
          label: "Status Anti-Selisih",
          value: totalDiscrepancy,
          display: totalDiscrepancy === 0 ? "Selisih Rp 0" : `Selisih ${formatRp(totalDiscrepancy)}`,
          tone: totalDiscrepancy === 0 ? "success" : "warning",
        },
      ],
      accounts: accountRows,
      auditStatus,
      whatsappText: waLines.join("\n"),
    };
  }

  if (params.reportType === "audit") {
    const waLines = [
      `*AUDIT REKONSILIASI ANTI-SELISIH - POS ANNISA*`,
      `Cabang: ${branchLabel}`,
      `Status: ${auditStatus.isBalanced ? "✅ SEIMBANG (Selisih Rp 0)" : `⚠️ SELISIH ${formatRp(totalDiscrepancy)}`}`,
      `--------------------------------`,
      ...accountRows.map(
        (a) =>
          `• ${a.name}: Saldo ${formatRp(a.balance)} | Buku Mutasi ${formatRp(a.ledgerBalance)} | ${a.isBalanced ? "✅ Cocok" : `⚠️ Selisih ${formatRp(a.discrepancy)}`}`
      ),
    ];
    return {
      reportType: "audit",
      title: "Audit Rekonsiliasi & Cek Selisih",
      periodLabel: "Verifikasi Buku Besar Real-Time",
      branchLabel,
      generatedAt: nowIso,
      kpis: [
        { label: "Total Saldo Tercatat", value: totalBalance, display: formatRp(totalBalance), tone: "primary" },
        {
          label: "Total Selisih Buku",
          value: totalDiscrepancy,
          display: formatRp(totalDiscrepancy),
          tone: totalDiscrepancy === 0 ? "success" : "danger",
        },
        {
          label: "Rekening Cocok",
          value: accountRows.filter((a) => a.isBalanced).length,
          display: `${accountRows.filter((a) => a.isBalanced).length} / ${accountRows.length}`,
          tone: "success",
        },
      ],
      accounts: accountRows,
      auditStatus,
      whatsappText: waLines.join("\n"),
    };
  }

  if (params.reportType === "mutations") {
    const filteredMuts = recentMutRes.rows
      .filter((m) => {
        if (targetAccount) return toNum(m.account_id) === targetAccount.id;
        return matchesBranch(toStr(m.acc_branch_id, "all"));
      })
      .slice(0, 15);

    const recentItems = filteredMuts.map((m) => ({
      time: formatWibTime(toStr(m.created_at)),
      title: toStr(m.acc_name, "Rekening"),
      subtitle: `${toStr(m.note, toStr(m.reference_type))} (Saldo: ${formatRp(toNum(m.balance_after))})`,
      amount: toNum(m.amount),
      direction: (toStr(m.mutation_type) === "in" ? "in" : "out") as "in" | "out",
      ref: toStr(m.reference_type),
    }));

    return {
      reportType: "mutations",
      title: targetAccount ? `Mutasi Terakhir: ${targetAccount.account_name}` : "Mutasi Rekening Terakhir",
      periodLabel: "15 Mutasi Terbaru",
      branchLabel,
      generatedAt: nowIso,
      kpis: [
        { label: "Total Saldo Aktif", value: totalBalance, display: formatRp(totalBalance), tone: "primary" },
        { label: "Mutasi Ditampilkan", value: recentItems.length, display: `${recentItems.length} Catatan`, tone: "neutral" },
      ],
      accounts: targetAccount ? accountRows : undefined,
      recentItems,
      auditStatus,
      whatsappText: [
        `*MUTASI TERAKHIR - ${targetAccount ? targetAccount.account_name : branchLabel}*`,
        ...recentItems.slice(0, 10).map((it) => `• ${it.time} | ${it.direction === "in" ? "+" : "-"}${formatRp(it.amount)} | ${it.subtitle}`),
      ].join("\n"),
    };
  }

  if (params.reportType === "expenses") {
    const byCat = new Map<string, { amount: number; count: number }>();
    for (const e of validExpenses) {
      const prev = byCat.get(e.category) || { amount: 0, count: 0 };
      byCat.set(e.category, { amount: prev.amount + e.amount, count: prev.count + 1 });
    }
    const breakdown = Array.from(byCat.entries())
      .map(([label, v]) => ({ label, amount: v.amount, count: v.count, type: "out" as const }))
      .sort((a, b) => b.amount - a.amount);

    const recentItems = validExpenses.slice(0, 12).map((e) => ({
      time: formatWibTime(e.created_at),
      title: e.category,
      subtitle: `${e.description || "Tanpa catatan"}${e.accountName ? ` • Sumber: ${e.accountName}` : ""}`,
      amount: e.amount,
      direction: "out" as const,
    }));

    return {
      reportType: "expenses",
      title: `Laporan Pengeluaran (${range.label})`,
      periodLabel: `${range.label} (${range.startDate} s/d ${range.endDate})`,
      branchLabel,
      generatedAt: nowIso,
      kpis: [
        { label: "Total Pengeluaran", value: totalExpenses, display: formatRp(totalExpenses), tone: "danger" },
        { label: "Jumlah Transaksi", value: validExpenses.length, display: `${validExpenses.length} Catatan`, tone: "neutral" },
      ],
      breakdown,
      recentItems,
      auditStatus,
      whatsappText: [
        `*LAPORAN PENGELUARAN (${range.label.toUpperCase()})*`,
        `Cabang: ${branchLabel}`,
        `Total: *-${formatRp(totalExpenses)}* (${validExpenses.length} catatan)`,
        ...breakdown.map((b) => `• ${b.label}: ${formatRp(b.amount)} (${b.count}x)`),
      ].join("\n"),
    };
  }

  if (params.reportType === "debts_deposits") {
    const recentItems = [
      ...debtsRes.rows.slice(0, 8).map((d) => ({
        time: "Piutang",
        title: `Hutang: ${toStr(d.cust_name, "Pelanggan")}`,
        subtitle: toStr(d.note, "Belum lunas"),
        amount: toNum(d.amount),
        direction: "out" as const,
      })),
      ...depositsRes.rows.slice(0, 8).map((d) => ({
        time: "Titipan",
        title: `Titipan: ${toStr(d.cust_name, "Pelanggan")}`,
        subtitle: toStr(d.note, "Saldo titipan aktif"),
        amount: toNum(d.amount),
        direction: "in" as const,
      })),
    ];

    return {
      reportType: "debts_deposits",
      title: "Ringkasan Hutang & Titipan Pelanggan",
      periodLabel: "Saldo Aktif Saat Ini",
      branchLabel,
      generatedAt: nowIso,
      kpis: [
        { label: "Total Hutang Pelanggan", value: totalDebts, display: formatRp(totalDebts), tone: "warning", sub: `${debtsRes.rows.length} pelanggan` },
        { label: "Total Titipan Uang", value: totalDeposits, display: formatRp(totalDeposits), tone: "primary", sub: `${depositsRes.rows.length} pelanggan` },
      ],
      recentItems,
      auditStatus,
      whatsappText: `*HUTANG & TITIPAN - POS ANNISA*\n• Total Hutang Pelanggan: ${formatRp(totalDebts)} (${debtsRes.rows.length} org)\n• Total Titipan Aktif: ${formatRp(totalDeposits)} (${depositsRes.rows.length} org)`,
    };
  }

  // Default: Full Financial Summary Report ("Laporan Keuangan")
  const recentItems = [
    ...activeExchanges.slice(0, 8).map((e) => ({
      time: formatWibTime(e.created_at),
      title:
        e.type === "cash_to_digital"
          ? `Beli Saldo ${e.digitalName} (${formatRp(e.principal)})`
          : `Tarik Tunai ${e.digitalName} (${formatRp(e.principal)})`,
      subtitle: `Untung +${formatRp(e.fee)} • Kas: ${e.cashName}`,
      amount: e.fee,
      direction: "in" as const,
      ref: e.reference_no,
    })),
    ...validExpenses.slice(0, 5).map((e) => ({
      time: formatWibTime(e.created_at),
      title: `Pengeluaran: ${e.category}`,
      subtitle: `${e.description || "-"}${e.accountName ? ` (${e.accountName})` : ""}`,
      amount: e.amount,
      direction: "out" as const,
    })),
  ].slice(0, 10);

  const waLines = [
    `*LAPORAN KEUANGAN POS-ANNISA*`,
    `Periode: ${range.label} (${range.startDate} s/d ${range.endDate})`,
    `Cabang : ${branchLabel}`,
    `--------------------------------`,
    `💰 Total Saldo Kas & Digital : *${formatRp(totalBalance)}*`,
    `📈 Laba Jasa Tukar Saldo     : +${formatRp(exchangeProfit)} (${activeExchanges.length} trx, vol ${formatRp(exchangeVolume)})`,
    `🛒 Penjualan Ritel POS       : +${formatRp(retailSalesTotal)} (${validSales.length} trx, laba ${formatRp(retailProfit)})`,
    ...(otherIncomeTotal > 0 ? [`💵 Pemasukan Lainnya         : +${formatRp(otherIncomeTotal)}`] : []),
    `📉 Total Pengeluaran         : -${formatRp(totalExpenses)} (${validExpenses.length} trx)`,
    `✨ *LABA BERSIH (${range.label.toUpperCase()})* : *${netProfit >= 0 ? "+" : ""}${formatRp(netProfit)}*`,
    `--------------------------------`,
    `Rincian Saldo Rekening:`,
    ...accountRows.map((a) => `• ${a.name}: ${formatRp(a.balance)}`),
    `--------------------------------`,
    `Audit: ${auditStatus.isBalanced ? "✅ Selisih Rp 0 (Seimbang)" : `⚠️ Selisih historis ${formatRp(totalDiscrepancy)}`}`,
  ];

  return {
    reportType: "summary",
    title: `Laporan Keuangan (${range.label})`,
    periodLabel: `${range.label} • ${range.startDate === range.endDate ? range.startDate : `${range.startDate} s/d ${range.endDate}`}`,
    branchLabel,
    generatedAt: nowIso,
    kpis: [
      {
        label: "Laba Bersih",
        value: netProfit,
        display: `${netProfit >= 0 ? "+" : ""}${formatRp(netProfit)}`,
        tone: netProfit >= 0 ? "success" : "danger",
        sub: `Laba kotor ${formatRp(totalGrossProfit)} - Beban ${formatRp(totalExpenses)}`,
      },
      {
        label: "Total Saldo Aktif",
        value: totalBalance,
        display: formatRp(totalBalance),
        tone: "primary",
        sub: `${accountRows.length} rekening aktif`,
      },
      {
        label: "Untung Jasa Agen",
        value: exchangeProfit,
        display: `+${formatRp(exchangeProfit)}`,
        tone: "success",
        sub: `${activeExchanges.length} trx • Vol ${formatRp(exchangeVolume)}`,
      },
      {
        label: "Total Pengeluaran",
        value: totalExpenses,
        display: `-${formatRp(totalExpenses)}`,
        tone: "danger",
        sub: `${validExpenses.length} catatan beban`,
      },
    ],
    accounts: accountRows,
    breakdown: [
      { label: "Laba Fee Tukar Saldo / Agen", amount: exchangeProfit, count: activeExchanges.length, type: "in" },
      { label: "Penjualan Ritel POS (Omzet)", amount: retailSalesTotal, count: validSales.length, type: "info" },
      { label: "Laba Kotor Ritel POS", amount: retailProfit, count: validSales.length, type: "in" },
      { label: "Pemasukan Lainnya", amount: otherIncomeTotal, count: otherIncomes.length, type: "in" },
      { label: "Total Pengeluaran Operasional", amount: totalExpenses, count: validExpenses.length, type: "out" },
    ],
    recentItems,
    auditStatus,
    whatsappText: waLines.join("\n"),
  };
}
