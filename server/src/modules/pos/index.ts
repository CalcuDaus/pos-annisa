import { Elysia } from "elysia";
import { getDb, isDbConfigured, toNum, toStr, toNullableStr, formatDbError } from "../../config/db";
import { getWibRange, isVoidedNote } from "../../config/accounting";
import { getSession } from "../auth/sessions";
import { CheckoutRequestSchema } from "../../types/schema";

interface ProductRow {
  id: number;
  name: string;
  price: number;
  cost_price: number;
  stock: number;
  stock_mode: "tracked" | "unlimited";
}

export interface TransactionLogItem {
  uid: string;
  id: number;
  type: "sale" | "exchange" | "ppob" | "transfer" | "expense";
  typeLabel: string;
  reference: string;
  title: string;
  subtitle: string;
  amount: number;
  fee: number;
  profit: number;
  direction: "in" | "out" | "neutral";
  accountLabel: string;
  paymentMethod: string | null;
  branchId: string;
  cashierName: string | null;
  customerName: string | null;
  note: string | null;
  isVoided: boolean;
  createdAt: string;
  saleDetail?: {
    invoice: string;
    total: number;
    profit: number;
    payment: number;
    change: number;
    paymentMethod: string;
    accountName: string;
    customerName: string | null;
    cashierName: string | null;
    createdAt: string;
    items: Array<{
      productId: number;
      name: string;
      quantity: number;
      price: number;
      profit: number;
      subtotal: number;
    }>;
  };
  exchangeDetail?: {
    exchangeType: "cash_to_digital" | "digital_to_cash";
    digitalAccountName: string;
    cashAccountName: string;
    principalAmount: number;
    adminFee: number;
    totalReceived: number;
    feeSettlement: string;
  };
  transferDetail?: {
    fromAccountName: string;
    toAccountName: string;
    amount: number;
    transferFee: number;
    totalDeducted: number;
  };
  expenseDetail?: {
    category: string;
    accountName: string | null;
    date: string;
  };
}

function matchesBranch(itemBranchId: string, targetBranch: string): boolean {
  if (!targetBranch || targetBranch === "all") return true;
  return itemBranchId === targetBranch || itemBranchId === "all";
}

async function fetchTransactionLogs(options: {
  branchId: string;
  type: string;
  startIso?: string;
  endIso?: string;
  perTableLimit: number;
}): Promise<TransactionLogItem[]> {
  const db = await getDb();
  const { branchId, type, startIso, endIso, perTableLimit } = options;

  const includeSales = type === "all" || type === "sale";
  const includeExchanges = type === "all" || type === "exchange";
  const includePpob = type === "all" || type === "ppob";
  const includeTransfers = type === "all" || type === "transfer";
  const includeExpenses = type === "all" || type === "expense";

  const timeWhere = startIso && endIso ? "WHERE created_at >= ? AND created_at <= ?" : "";
  const timeArgs = startIso && endIso ? [startIso, endIso] : [];

  const [salesRes, exchangesRes, ppobRes, transfersRes, expensesRes] = await Promise.all([
    includeSales
      ? db.execute({
          sql: `SELECT
                  s.id, s.invoice, s.total, s.payment, s.change, s.payment_method, s.created_at,
                  a.account_name, a.branch_id AS account_branch_id,
                  c.name AS customer_name,
                  u.name AS cashier_name
                FROM sales s
                LEFT JOIN accounts a ON a.id = s.account_id
                LEFT JOIN customers c ON c.id = s.customer_id
                LEFT JOIN users u ON u.id = s.user_id
                ${startIso && endIso ? "WHERE s.created_at >= ? AND s.created_at <= ?" : ""}
                ORDER BY s.created_at DESC, s.id DESC
                LIMIT ?`,
          args: [...timeArgs, perTableLimit],
        })
      : Promise.resolve({ rows: [] }),
    includeExchanges
      ? db.execute({
          sql: `SELECT
                  e.id, e.reference_no, e.type, e.principal_amount, e.admin_fee, e.total_received,
                  e.fee_settlement, e.note, e.created_at,
                  da.account_name AS digital_account_name, da.branch_id AS digital_branch_id,
                  ca.account_name AS cash_account_name, ca.branch_id AS cash_branch_id,
                  c.name AS customer_name,
                  u.name AS cashier_name
                FROM exchange_transactions e
                LEFT JOIN accounts da ON da.id = e.digital_account_id
                LEFT JOIN accounts ca ON ca.id = e.cash_account_id
                LEFT JOIN customers c ON c.id = e.customer_id
                LEFT JOIN users u ON u.id = e.user_id
                ${startIso && endIso ? "WHERE e.created_at >= ? AND e.created_at <= ?" : ""}
                ORDER BY e.created_at DESC, e.id DESC
                LIMIT ?`,
          args: [...timeArgs, perTableLimit],
        })
      : Promise.resolve({ rows: [] }),
    includePpob
      ? db.execute({
          sql: `SELECT
                  i.id, i.date, i.amount, i.source_type, i.source_id, i.description, i.branch_id, i.created_at,
                  COALESCE(a_direct.account_name, a_mut.account_name) AS account_name,
                  COALESCE(a_direct.branch_id, a_mut.branch_id) AS account_branch_id
                FROM incomes i
                LEFT JOIN accounts a_direct ON i.source_type = 'ppob_profit' AND a_direct.id = i.source_id
                LEFT JOIN account_mutations m ON i.source_type <> 'ppob_profit' AND m.id = i.source_id
                LEFT JOIN accounts a_mut ON a_mut.id = m.account_id
                WHERE i.source_type NOT IN ('retail_sale', 'exchange_admin')
                ${type === "ppob" ? "AND i.source_type = 'ppob_profit'" : ""}
                ${startIso && endIso ? "AND i.created_at >= ? AND i.created_at <= ?" : ""}
                ORDER BY i.created_at DESC, i.id DESC
                LIMIT ?`,
          args: [...timeArgs, perTableLimit],
        })
      : Promise.resolve({ rows: [] }),
    includeTransfers
      ? db.execute({
          sql: `SELECT
                  t.id, t.reference_no, t.amount, t.transfer_fee, t.total_deducted, t.note, t.created_at,
                  fa.account_name AS from_account_name, fa.branch_id AS from_branch_id,
                  ta.account_name AS to_account_name, ta.branch_id AS to_branch_id,
                  u.name AS cashier_name
                FROM account_transfers t
                LEFT JOIN accounts fa ON fa.id = t.from_account_id
                LEFT JOIN accounts ta ON ta.id = t.to_account_id
                LEFT JOIN users u ON u.id = t.user_id
                ${startIso && endIso ? "WHERE t.created_at >= ? AND t.created_at <= ?" : ""}
                ORDER BY t.created_at DESC, t.id DESC
                LIMIT ?`,
          args: [...timeArgs, perTableLimit],
        })
      : Promise.resolve({ rows: [] }),
    includeExpenses
      ? db.execute({
          sql: `SELECT
                  ex.id, ex.date, ex.amount, ex.category, ex.description, ex.branch_id, ex.created_at,
                  a.account_name, a.branch_id AS account_branch_id
                FROM expenses ex
                LEFT JOIN accounts a ON a.id = ex.account_id
                ${timeWhere.replaceAll("created_at", "ex.created_at")}
                ORDER BY ex.created_at DESC, ex.id DESC
                LIMIT ?`,
          args: [...timeArgs, perTableLimit],
        })
      : Promise.resolve({ rows: [] }),
  ]);

  // Fetch sale items in one batch query for all returned sales
  const saleIds = salesRes.rows.map((r) => toNum(r.id)).filter((id) => id > 0);
  const saleItemsMap = new Map<
    number,
    Array<{ productId: number; name: string; quantity: number; price: number; profit: number; subtotal: number }>
  >();

  if (saleIds.length > 0) {
    const placeholders = saleIds.map(() => "?").join(", ");
    const itemsRes = await db.execute({
      sql: `SELECT si.sale_id, si.product_id, si.quantity, si.cost_price, si.price, si.profit, si.subtotal, p.name AS product_name
            FROM sale_items si
            LEFT JOIN products p ON p.id = si.product_id
            WHERE si.sale_id IN (${placeholders})
            ORDER BY si.id ASC`,
      args: saleIds,
    });

    for (const row of itemsRes.rows) {
      const sid = toNum(row.sale_id);
      const list = saleItemsMap.get(sid) || [];
      const qty = toNum(row.quantity);
      const price = toNum(row.price);
      const costPrice = toNum(row.cost_price);
      const itemProfit =
        row.profit !== null && row.profit !== undefined
          ? toNum(row.profit)
          : (price - costPrice) * qty;
      list.push({
        productId: toNum(row.product_id),
        name: toStr(row.product_name, `Produk #${toNum(row.product_id)}`),
        quantity: qty,
        price,
        profit: itemProfit,
        subtotal: toNum(row.subtotal),
      });
      saleItemsMap.set(sid, list);
    }
  }

  const logs: TransactionLogItem[] = [];

  for (const row of salesRes.rows) {
    const id = toNum(row.id);
    const resolvedBranch = toStr(row.account_branch_id, "all");
    if (!matchesBranch(resolvedBranch, branchId)) continue;

    const invoice = toStr(row.invoice, `INV-${id}`);
    const total = toNum(row.total);
    const payment = toNum(row.payment);
    const change = toNum(row.change);
    const paymentMethod = toStr(row.payment_method, "Tunai");
    const accountName = toStr(row.account_name, "Kasir");
    const customerName = toNullableStr(row.customer_name);
    const cashierName = toNullableStr(row.cashier_name);
    const createdAt = toStr(row.created_at);
    const items = saleItemsMap.get(id) || [];

    const totalQty = items.reduce((s, it) => s + it.quantity, 0);
    const saleProfit = items.reduce((s, it) => s + it.profit, 0);
    const previewNames = items
      .slice(0, 2)
      .map((it) => `${it.name} x${it.quantity}`)
      .join(", ");
    const extraCount = items.length > 2 ? ` +${items.length - 2} lainnya` : "";
    const title = items.length > 0 ? `${previewNames}${extraCount}` : `Penjualan ${invoice}`;

    const subtitleParts = [`${totalQty || items.length} item`, paymentMethod, accountName];
    if (customerName && customerName !== "Pelanggan Umum") {
      subtitleParts.push(customerName);
    }

    logs.push({
      uid: `sale-${id}`,
      id,
      type: "sale",
      typeLabel: "Penjualan POS",
      reference: invoice,
      title,
      subtitle: subtitleParts.join(" • "),
      amount: total,
      fee: 0,
      profit: saleProfit,
      direction: "in",
      accountLabel: accountName,
      paymentMethod,
      branchId: resolvedBranch,
      cashierName,
      customerName,
      note: null,
      isVoided: false,
      createdAt,
      saleDetail: {
        invoice,
        total,
        profit: saleProfit,
        payment,
        change,
        paymentMethod,
        accountName,
        customerName,
        cashierName,
        createdAt,
        items,
      },
    });
  }

  for (const row of exchangesRes.rows) {
    const id = toNum(row.id);
    const digBranch = toStr(row.digital_branch_id, "all");
    const cashBranch = toStr(row.cash_branch_id, "all");
    const resolvedBranch = digBranch !== "all" ? digBranch : cashBranch;
    if (!matchesBranch(resolvedBranch, branchId)) continue;

    const exchangeType = toStr(row.type) === "digital_to_cash" ? "digital_to_cash" : "cash_to_digital";
    const digitalName = toStr(row.digital_account_name, "Saldo Digital");
    const cashName = toStr(row.cash_account_name, "Kas Tunai");
    const principalAmount = toNum(row.principal_amount);
    const adminFee = toNum(row.admin_fee);
    const totalReceived = toNum(row.total_received);
    const note = toNullableStr(row.note);
    const voided = isVoidedNote(note);
    const isBuyDigital = exchangeType === "cash_to_digital";

    const title = isBuyDigital
      ? `Beli Saldo ${digitalName}`
      : `Tarik Tunai ${digitalName}`;
    const accountLabel = isBuyDigital
      ? `${cashName} → ${digitalName}`
      : `${digitalName} → ${cashName}`;

    const subtitleParts = [accountLabel];
    if (adminFee > 0) {
      subtitleParts.push(`Fee Rp ${adminFee.toLocaleString("id-ID")}`);
    }
    const customerName = toNullableStr(row.customer_name);
    if (customerName) subtitleParts.push(customerName);

    logs.push({
      uid: `exchange-${id}`,
      id,
      type: "exchange",
      typeLabel: isBuyDigital ? "Beli Saldo" : "Tarik Tunai",
      reference: toStr(row.reference_no, `EX-${id}`),
      title,
      subtitle: subtitleParts.join(" • "),
      amount: principalAmount,
      fee: adminFee,
      profit: adminFee,
      direction: "in",
      accountLabel,
      paymentMethod: isBuyDigital ? "Tunai → Digital" : "Digital → Tunai",
      branchId: resolvedBranch,
      cashierName: toNullableStr(row.cashier_name),
      customerName,
      note,
      isVoided: voided,
      createdAt: toStr(row.created_at),
      exchangeDetail: {
        exchangeType,
        digitalAccountName: digitalName,
        cashAccountName: cashName,
        principalAmount,
        adminFee,
        totalReceived,
        feeSettlement: toStr(row.fee_settlement, isBuyDigital ? "add_cash" : "deduct_cash"),
      },
    });
  }

  for (const row of ppobRes.rows) {
    const id = toNum(row.id);
    const incBranch = toStr(row.branch_id, "all");
    const accBranch = toStr(row.account_branch_id, "all");
    const resolvedBranch = incBranch !== "all" ? incBranch : accBranch;
    if (!matchesBranch(resolvedBranch, branchId)) continue;

    const sourceType = toStr(row.source_type, "ppob_profit");
    const isPpob = sourceType === "ppob_profit";
    const profit = toNum(row.amount);
    const desc = toStr(row.description, isPpob ? "Untung Tagihan / PPOB" : "Pemasukan Lainnya");
    const voided = isVoidedNote(desc);
    const cleanDesc = desc.replace(/^\[PPOB\]\s*/i, "");
    const parts = cleanDesc.split("•").map((s) => s.trim()).filter(Boolean);
    const title = parts[0] || (isPpob ? "Untung Tagihan / PPOB" : "Pemasukan Lainnya");
    const accountName = toNullableStr(row.account_name);
    const subtitleParts = parts.slice(1);
    if (accountName) subtitleParts.push(`Masuk ${accountName}`);
    else subtitleParts.push(isPpob ? "Catat Laba Saja" : "Pemasukan Lainnya");

    logs.push({
      uid: `${isPpob ? "ppob" : "income"}-${id}`,
      id,
      type: "ppob",
      typeLabel: isPpob ? "Untung PPOB" : "Pemasukan Lain",
      reference: isPpob ? `PPOB-${id}` : `INC-${id}`,
      title,
      subtitle: subtitleParts.join(" • "),
      amount: profit,
      fee: profit,
      profit,
      direction: "in",
      accountLabel: accountName || "Laba Saja (Non-Rekening)",
      paymentMethod: accountName ? `Masuk ${accountName}` : "Laba Saja",
      branchId: resolvedBranch,
      cashierName: null,
      customerName: null,
      note: desc,
      isVoided: voided,
      createdAt: toStr(row.created_at),
    });
  }

  for (const row of transfersRes.rows) {
    const id = toNum(row.id);
    const fromBranch = toStr(row.from_branch_id, "all");
    const toBranch = toStr(row.to_branch_id, "all");
    const resolvedBranch = fromBranch !== "all" ? fromBranch : toBranch;
    if (!matchesBranch(resolvedBranch, branchId)) continue;

    const fromName = toStr(row.from_account_name, "Rekening Asal");
    const toName = toStr(row.to_account_name, "Rekening Tujuan");
    const amount = toNum(row.amount);
    const transferFee = toNum(row.transfer_fee);
    const totalDeducted = toNum(row.total_deducted);
    const note = toNullableStr(row.note);
    const accountLabel = `${fromName} → ${toName}`;

    const subtitleParts = [transferFee > 0 ? `Biaya admin Rp ${transferFee.toLocaleString("id-ID")}` : "Tanpa biaya admin"];
    if (note) subtitleParts.push(note);

    logs.push({
      uid: `transfer-${id}`,
      id,
      type: "transfer",
      typeLabel: "Transfer Kas",
      reference: toStr(row.reference_no, `TRF-${id}`),
      title: `Transfer ${fromName} → ${toName}`,
      subtitle: subtitleParts.join(" • "),
      amount,
      fee: transferFee,
      profit: 0,
      direction: "neutral",
      accountLabel,
      paymentMethod: "Transfer",
      branchId: resolvedBranch,
      cashierName: toNullableStr(row.cashier_name),
      customerName: null,
      note,
      isVoided: isVoidedNote(note),
      createdAt: toStr(row.created_at),
      transferDetail: {
        fromAccountName: fromName,
        toAccountName: toName,
        amount,
        transferFee,
        totalDeducted,
      },
    });
  }

  for (const row of expensesRes.rows) {
    const id = toNum(row.id);
    const expBranch = toStr(row.branch_id, "all");
    const accBranch = toStr(row.account_branch_id, "all");
    const resolvedBranch = expBranch !== "all" ? expBranch : accBranch;
    if (!matchesBranch(resolvedBranch, branchId)) continue;

    const category = toStr(row.category, "Pengeluaran");
    const description = toNullableStr(row.description);
    const accountName = toNullableStr(row.account_name);
    const amount = toNum(row.amount);
    const voided = isVoidedNote(description);

    const subtitleParts = [category];
    if (accountName) subtitleParts.push(accountName);

    logs.push({
      uid: `expense-${id}`,
      id,
      type: "expense",
      typeLabel: "Pengeluaran",
      reference: `EXP-${id}`,
      title: description || category,
      subtitle: subtitleParts.join(" • "),
      amount,
      fee: 0,
      profit: 0,
      direction: "out",
      accountLabel: accountName || "Kas Operasional",
      paymentMethod: accountName || "Kas",
      branchId: resolvedBranch,
      cashierName: null,
      customerName: null,
      note: description,
      isVoided: voided,
      createdAt: toStr(row.created_at),
      expenseDetail: {
        category,
        accountName,
        date: toStr(row.date),
      },
    });
  }

  logs.sort((a, b) => {
    const timeDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff;
    return b.id - a.id;
  });

  return logs;
}

async function computeFullPeriodHistorySummary(options: {
  branchId: string;
  type: string;
  startIso?: string;
  endIso?: string;
}) {
  const db = await getDb();
  const { branchId, type, startIso, endIso } = options;

  const includeSales = type === "all" || type === "sale";
  const includeExchanges = type === "all" || type === "exchange";
  const includePpob = type === "all" || type === "ppob";
  const includeTransfers = type === "all" || type === "transfer";
  const includeExpenses = type === "all" || type === "expense";

  const timeWhere = startIso && endIso ? "WHERE created_at >= ? AND created_at <= ?" : "";
  const timeArgs = startIso && endIso ? [startIso, endIso] : [];

  const [accountsRes, salesRes, exchangesRes, incomesRes, transfersRes, expensesRes] = await Promise.all([
    db.execute("SELECT id, branch_id FROM accounts"),
    includeSales
      ? db.execute({
          sql: `SELECT id, total, account_id FROM sales ${timeWhere}`,
          args: timeArgs,
        })
      : Promise.resolve({ rows: [] }),
    includeExchanges
      ? db.execute({
          sql: `SELECT principal_amount, admin_fee, digital_account_id, cash_account_id, note FROM exchange_transactions ${timeWhere}`,
          args: timeArgs,
        })
      : Promise.resolve({ rows: [] }),
    includeSales || includePpob || type === "all"
      ? db.execute({
          sql: `SELECT amount, source_type, source_id, branch_id, description FROM incomes ${timeWhere}`,
          args: timeArgs,
        })
      : Promise.resolve({ rows: [] }),
    includeTransfers
      ? db.execute({
          sql: `SELECT from_account_id, to_account_id, note FROM account_transfers ${timeWhere}`,
          args: timeArgs,
        })
      : Promise.resolve({ rows: [] }),
    includeExpenses
      ? db.execute({
          sql: `SELECT amount, account_id, branch_id, description FROM expenses ${timeWhere}`,
          args: timeArgs,
        })
      : Promise.resolve({ rows: [] }),
  ]);

  const accountBranchMap = new Map<number, string>();
  for (const r of accountsRes.rows) {
    accountBranchMap.set(toNum(r.id), toStr(r.branch_id, "all"));
  }

  let salesCount = 0;
  let salesTotal = 0;
  const saleBranchMap = new Map<number, string>();
  for (const r of salesRes.rows) {
    const accBranch = r.account_id ? accountBranchMap.get(toNum(r.account_id)) || "all" : "all";
    saleBranchMap.set(toNum(r.id), accBranch);
    if (!matchesBranch(accBranch, branchId)) continue;
    salesCount += 1;
    salesTotal += toNum(r.total);
  }

  let exchangeCount = 0;
  let exchangeVolume = 0;
  let exchangeFeeTotal = 0;
  for (const r of exchangesRes.rows) {
    if (isVoidedNote(toNullableStr(r.note))) continue;
    const digBranch = accountBranchMap.get(toNum(r.digital_account_id)) || "all";
    const cashBranch = accountBranchMap.get(toNum(r.cash_account_id)) || "all";
    const resolvedBranch = digBranch !== "all" ? digBranch : cashBranch;
    if (!matchesBranch(resolvedBranch, branchId)) continue;
    exchangeCount += 1;
    exchangeVolume += toNum(r.principal_amount);
    exchangeFeeTotal += toNum(r.admin_fee);
  }

  let salesProfitTotal = 0;
  let ppobCount = 0;
  let ppobProfitTotal = 0;
  let otherIncomeTotal = 0;
  for (const r of incomesRes.rows) {
    if (isVoidedNote(toNullableStr(r.description))) continue;
    const src = toStr(r.source_type);
    const rawIncBranch = toStr(r.branch_id, "all");
    const amt = toNum(r.amount);

    if (src === "retail_sale" && includeSales) {
      // Strictly attribute POS profit per store (never bleed another store's POS profit!)
      const saleBranch = saleBranchMap.get(toNum(r.source_id)) || "all";
      const resolvedBranch = rawIncBranch !== "all" ? rawIncBranch : saleBranch;
      if (branchId && branchId !== "all" && resolvedBranch !== branchId) continue;
      salesProfitTotal += amt;
    } else if (src === "ppob_profit" && includePpob) {
      if (!matchesBranch(rawIncBranch, branchId)) continue;
      ppobCount += 1;
      ppobProfitTotal += amt;
    } else if (src !== "exchange_admin" && src !== "retail_sale" && src !== "ppob_profit" && type === "all") {
      if (!matchesBranch(rawIncBranch, branchId)) continue;
      otherIncomeTotal += amt;
    }
  }

  let transferCount = 0;
  for (const r of transfersRes.rows) {
    if (isVoidedNote(toNullableStr(r.note))) continue;
    const fromBranch = accountBranchMap.get(toNum(r.from_account_id)) || "all";
    const toBranch = accountBranchMap.get(toNum(r.to_account_id)) || "all";
    const resolvedBranch = fromBranch !== "all" ? fromBranch : toBranch;
    if (!matchesBranch(resolvedBranch, branchId)) continue;
    transferCount += 1;
  }

  let expenseCount = 0;
  let expenseTotal = 0;
  for (const r of expensesRes.rows) {
    if (isVoidedNote(toNullableStr(r.description))) continue;
    const expBranch = toStr(r.branch_id, "all");
    const accBranch = r.account_id ? accountBranchMap.get(toNum(r.account_id)) || "all" : "all";
    const resolvedBranch = expBranch !== "all" ? expBranch : accBranch;
    if (!matchesBranch(resolvedBranch, branchId)) continue;
    expenseCount += 1;
    expenseTotal += toNum(r.amount);
  }

  const totalCount = salesCount + exchangeCount + ppobCount + transferCount + expenseCount;
  const netProfitTotal = exchangeFeeTotal + salesProfitTotal + ppobProfitTotal + otherIncomeTotal;

  return {
    totalCount,
    salesCount,
    salesTotal,
    salesProfitTotal,
    exchangeCount,
    exchangeVolume,
    exchangeFeeTotal,
    ppobCount,
    ppobProfitTotal,
    otherIncomeTotal,
    netProfitTotal,
    transferCount,
    expenseCount,
    expenseTotal,
  };
}

export const posModule = new Elysia({ prefix: "/pos" })
  .get("/history", async ({ query }) => {
    try {
      if (!isDbConfigured()) {
        return {
          success: true,
          data: {
            items: [] as TransactionLogItem[],
            latest: null as TransactionLogItem | null,
            summary: {
              totalCount: 0,
              salesCount: 0,
              salesTotal: 0,
              salesProfitTotal: 0,
              exchangeCount: 0,
              exchangeVolume: 0,
              exchangeFeeTotal: 0,
              ppobCount: 0,
              ppobProfitTotal: 0,
              otherIncomeTotal: 0,
              netProfitTotal: 0,
              transferCount: 0,
              expenseCount: 0,
              expenseTotal: 0,
            },
          },
        };
      }

      const branchId = String(query.branchId || "all");
      const type = String(query.type || "all");
      const periodParam = String(query.period || "30d") as
        | "today"
        | "yesterday"
        | "7d"
        | "30d"
        | "month"
        | "all";
      const limit = Math.min(Math.max(Number(query.limit) || 100, 10), 300);

      const useTimeRange = periodParam !== "all";
      const range = useTimeRange ? getWibRange(periodParam) : null;

      const [logs, latestPool, fullSummary] = await Promise.all([
        fetchTransactionLogs({
          branchId,
          type,
          startIso: range?.startIso,
          endIso: range?.endIso,
          perTableLimit: limit,
        }),
        // Always fetch the single most recent transaction across all time & types for the branch
        fetchTransactionLogs({
          branchId,
          type: "all",
          perTableLimit: 5,
        }),
        // Compute accurate full-period summary (never truncated by the feed's limit!)
        computeFullPeriodHistorySummary({
          branchId,
          type,
          startIso: range?.startIso,
          endIso: range?.endIso,
        }),
      ]);

      const items = logs.slice(0, limit);
      const latest = latestPool.find((item) => !item.isVoided) || latestPool[0] || null;

      return {
        success: true,
        data: {
          items,
          latest,
          summary: fullSummary,
        },
      };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })
  .post(
  "/checkout",
  async ({ body, headers }) => {
    try {
      if (!isDbConfigured()) {
        return { success: false, error: { code: "CONFIG_ERROR", message: "Database belum dikonfigurasi" } };
      }

      const { customerId, accountId, paymentMethod, payment, items, branchId = "cabang-1" } = body;
      if (!items || items.length === 0) {
        return { success: false, error: { code: "EMPTY_CART", message: "Keranjang belanja kosong" } };
      }

      let userId: string | null = null;
      try {
        const session = await getSession(headers?.authorization);
        if (session?.userId) userId = session.userId;
      } catch {
        // Non-blocking session lookup
      }

      const db = await getDb();
      const tx = await db.transaction("write");

      try {
        const productIds = Array.from(new Set(items.map((i) => Number(i.productId))));
        const placeholders = productIds.map(() => "?").join(", ");

        const [productsRes, branchStocksRes] = await Promise.all([
          tx.execute({
            sql: `SELECT id, name, price, cost_price, stock, stock_mode FROM products WHERE id IN (${placeholders})`,
            args: productIds,
          }),
          tx.execute({
            sql: `SELECT product_id, branch_id, stock FROM branch_stocks WHERE product_id IN (${placeholders})`,
            args: productIds,
          }),
        ]);

        const productMap = new Map<number, ProductRow>();
        for (const row of productsRes.rows) {
          const p: ProductRow = {
            id: toNum(row.id),
            name: toStr(row.name),
            price: toNum(row.price),
            cost_price: toNum(row.cost_price),
            stock: toNum(row.stock),
            stock_mode: toStr(row.stock_mode).toLowerCase() === "unlimited" ? "unlimited" : "tracked",
          };
          productMap.set(p.id, p);
        }

        const branchStockMap = new Map<string, number>();
        const hasBranchStockRow = new Set<number>();
        for (const row of branchStocksRes.rows) {
          const pid = toNum(row.product_id);
          const bid = toStr(row.branch_id);
          hasBranchStockRow.add(pid);
          branchStockMap.set(`${pid}:${bid}`, toNum(row.stock));
        }

        let totalAmount = 0;
        let totalProfit = 0;
        const saleItemsData: Array<{
          product_id: number;
          quantity: number;
          cost_price: number;
          price: number;
          profit: number;
          subtotal: number;
        }> = [];
        const stockUpdates: Array<{
          productId: number;
          newProductStock: number;
          newBranchStock: number;
        }> = [];

        for (const item of items) {
          const pid = Number(item.productId);
          const qty = Number(item.quantity);
          const prod = productMap.get(pid);
          if (!prod) {
            await tx.rollback();
            return {
              success: false,
              error: { code: "NOT_FOUND", message: `Produk ID ${pid} tidak ditemukan` },
            };
          }

          const isUnlimited = prod.stock_mode === "unlimited";
          const curBranchStock = hasBranchStockRow.has(pid)
            ? (branchStockMap.get(`${pid}:${branchId}`) ?? 0)
            : prod.stock;

          if (!isUnlimited && curBranchStock < qty) {
            await tx.rollback();
            return {
              success: false,
              error: {
                code: "OUT_OF_STOCK",
                message: `Stok ${prod.name} di cabang ini tidak mencukupi (sisa: ${curBranchStock})`,
              },
            };
          }

          const subtotal = prod.price * qty;
          const profit = (prod.price - prod.cost_price) * qty;
          totalAmount += subtotal;
          totalProfit += profit;

          saleItemsData.push({
            product_id: prod.id,
            quantity: qty,
            cost_price: prod.cost_price,
            price: prod.price,
            profit,
            subtotal,
          });

          if (!isUnlimited) {
            const nextBranchStock = Math.max(0, curBranchStock - qty);
            const nextProductStock = Math.max(0, prod.stock - qty);
            branchStockMap.set(`${pid}:${branchId}`, nextBranchStock);
            prod.stock = nextProductStock;

            stockUpdates.push({
              productId: prod.id,
              newProductStock: nextProductStock,
              newBranchStock: nextBranchStock,
            });
          }
        }

        const numPayment = Number(payment);
        if (numPayment < totalAmount) {
          await tx.rollback();
          return {
            success: false,
            error: { code: "INSUFFICIENT_PAYMENT", message: "Jumlah bayar kurang dari total belanja" },
          };
        }

        const change = numPayment - totalAmount;
        const invoice = `INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
        const now = new Date().toISOString();

        const saleInsert = await tx.execute({
          sql: `INSERT INTO sales (invoice, user_id, customer_id, account_id, total, payment, change, payment_method, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            invoice,
            userId,
            customerId ? Number(customerId) : null,
            Number(accountId),
            totalAmount,
            numPayment,
            change,
            paymentMethod,
            now,
          ],
        });
        const saleId = Number(saleInsert.lastInsertRowid);

        for (const item of saleItemsData) {
          await tx.execute({
            sql: `INSERT INTO sale_items (sale_id, product_id, quantity, cost_price, price, profit, subtotal)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`,
            args: [saleId, item.product_id, item.quantity, item.cost_price, item.price, item.profit, item.subtotal],
          });
        }

        for (const upd of stockUpdates) {
          await tx.execute({
            sql: "UPDATE products SET stock = ?, updated_at = ? WHERE id = ?",
            args: [upd.newProductStock, now, upd.productId],
          });
          if (branchId && branchId !== "all") {
            await tx.execute({
              sql: `INSERT INTO branch_stocks (product_id, branch_id, stock, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT (product_id, branch_id)
                    DO UPDATE SET stock = excluded.stock, updated_at = excluded.updated_at`,
              args: [upd.productId, branchId, upd.newBranchStock, now],
            });
          }
          await tx.execute({
            sql: "INSERT INTO inventory_logs (product_id, change_type, quantity, note) VALUES (?, 'sale', ?, ?)",
            args: [upd.productId, upd.newProductStock, `Penjualan kasir invoice ${invoice}`],
          });
        }

        const accRes = await tx.execute({
          sql: "SELECT id, balance, branch_id FROM accounts WHERE id = ? LIMIT 1",
          args: [Number(accountId)],
        });
        let saleBranchId = branchId && branchId !== "all" ? branchId : "all";
        if (accRes.rows[0]) {
          const accBranch = toStr(accRes.rows[0].branch_id, "all");
          if (accBranch !== "all") {
            saleBranchId = accBranch;
          }
          const newBal = toNum(accRes.rows[0].balance) + totalAmount;
          await tx.execute({
            sql: "UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?",
            args: [newBal, now, Number(accountId)],
          });
          await tx.execute({
            sql: `INSERT INTO account_mutations
                  (account_id, mutation_type, amount, balance_after, reference_type, reference_id, note)
                  VALUES (?, 'in', ?, ?, 'retail_sale', ?, ?)`,
            args: [Number(accountId), totalAmount, newBal, saleId, `Penjualan Ritel POS ${invoice}`],
          });
        }

        if (totalProfit > 0) {
          await tx.execute({
            sql: "INSERT INTO incomes (date, amount, source_type, source_id, description, branch_id) VALUES (?, ?, 'retail_sale', ?, ?, ?)",
            args: [now.split("T")[0], totalProfit, saleId, `Laba kotor penjualan ${invoice}`, saleBranchId],
          });
        }

        await tx.commit();

        return {
          success: true,
          data: {
            invoice,
            total: totalAmount,
            payment: numPayment,
            change,
            itemsCount: items.length,
            saleId,
          },
        };
      } catch (err) {
        await tx.rollback();
        throw err;
      }
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  },
  {
    body: CheckoutRequestSchema,
  }
);
