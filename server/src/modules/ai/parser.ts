import type { AccountRecord, BranchRecord } from "../../types/models";
import { isCashAccountName } from "../../config/accounting";
import type { AiPeriodKey, AiReportKind, ParsedIntentResult, RawAiAction } from "./types";

interface AmountToken {
  value: number;
  start: number;
  end: number;
  raw: string;
  role: "fee" | "principal" | "unknown";
  wasShorthand?: boolean;
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 2) return 3;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

const TYPO_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b(?:blii+|belli|belii)\b/gi, "beli"],
  [/\b(?:tark|tarikk+|trik|narikk+)\b/gi, "tarik"],
  [/\b(?:tuni|tuanai|tunaii+)\b/gi, "tunai"],
  [/\b(?:pengluaran|pngeluaran|pengeluran|pngeluran)\b/gi, "pengeluaran"],
  [/\b(?:trasnfer|trnsfer|tranfer|trnsf|trf)\b/gi, "transfer"],
  [/\b(?:untng|untungg+|utng)\b/gi, "untung"],
  [/\b(?:admn|admiin|adimn)\b/gi, "admin"],
  [/\b(?:penyesuian|sesuain|sesuaikn|opnme|opnam)\b/gi, "penyesuaian"],
  [/\b(?:laporann+|laporn|lpron)\b/gi, "laporan"],
  [/\b(?:sldo|saldoo+|slado)\b/gi, "saldo"],
  [/\b(?:selsih|selish|slish)\b/gi, "selisih"],
  [/\b(?:gopy|gopey|gpay|gpy|gp)\b/gi, "gopay"],
  [/\b(?:dna|danaa+)\b/gi, "dana"],
  [/\b(?:jula|jlia|jullia)\b/gi, "julia"],
  [/\b(?:mndiri|mandri|mndri)\b/gi, "mandiri"],
  [/\b(?:sebank|sbank|sbk)\b/gi, "seabank"],
  [/\b(?:suprbank|superbnk)\b/gi, "superbank"],
  [/\b(?:hnim|hanimm)\b/gi, "hanim"],
  [/\b(?:firdus|firdas|firdauz)\b/gi, "firdaus"],
  [/\b(?:bisns|bisnss)\b/gi, "bisnis"],
  [/\b(?:trs|trus)\b/gi, "terus"],
  [/\b(?:sma|sm)\b/gi, "sama"],
];

export function normalizeIndonesianTypos(text: string): string {
  let out = text.replace(/\u00a0/g, " ").trim();
  for (const [regex, rep] of TYPO_REPLACEMENTS) {
    out = out.replace(regex, rep);
  }
  return out;
}

const WORD_AMOUNTS: Array<{ regex: RegExp; value: number }> = [
  { regex: /\bsetengah\s+juta\b/gi, value: 500000 },
  { regex: /\bsejuta\b/gi, value: 1000000 },
  { regex: /\bsatu\s+juta\b/gi, value: 1000000 },
  { regex: /\bdua\s+juta\b/gi, value: 2000000 },
  { regex: /\btiga\s+juta\b/gi, value: 3000000 },
  { regex: /\blima\s+juta\b/gi, value: 5000000 },
  { regex: /\bseratus\s+(?:ribu|rb)\b/gi, value: 100000 },
  { regex: /\blima\s+puluh\s+(?:ribu|rb)\b/gi, value: 50000 },
  { regex: /\bdua\s+puluh\s+lima\s+(?:ribu|rb)\b/gi, value: 25000 },
  { regex: /\bdua\s+puluh\s+(?:ribu|rb)\b/gi, value: 20000 },
  { regex: /\btiga\s+puluh\s+(?:ribu|rb)\b/gi, value: 30000 },
  { regex: /\bsepuluh\s+(?:ribu|rb)\b/gi, value: 10000 },
  { regex: /\blima\s+(?:ribu|rb)\b/gi, value: 5000 },
  { regex: /\btiga\s+(?:ribu|rb)\b/gi, value: 3000 },
  { regex: /\bdua\s+(?:ribu|rb)\b/gi, value: 2000 },
  { regex: /\bseribu\b/gi, value: 1000 },
  { regex: /\bcepek\b/gi, value: 100000 },
  { regex: /\bgocap\b/gi, value: 50000 },
  { regex: /\bnoban\b/gi, value: 20000 },
  { regex: /\bgoceng\b/gi, value: 5000 },
  { regex: /\bseceng\b/gi, value: 1000 },
];

const FEE_KEYWORDS_BEFORE = /\b(?:untung(?:nya)?|laba(?:nya)?|profit|admin(?:nya)?|adm|fee|biaya(?:\s+admin|\s+tf|\s+transfer)?|jasa|cuan|margin|komisi|plus)\b\s*(?:rp\.?\s*)?$|\+\s*(?:rp\.?\s*)?$/i;
// Match trailing fee label like "10 ribu untung, dana julia" ONLY when NOT immediately followed by another amount (e.g. "100rb untung 10rb")
const FEE_KEYWORDS_AFTER = /^\s*(?:untung(?:nya)?|laba(?:nya)?|profit|admin(?:nya)?|adm|fee|biaya\s+admin|jasa|cuan)\b(?!\s*(?:rp\.?\s*)?(?:\d|seribu|dua|tiga|lima|sepuluh|seratus|setengah|sejuta|goceng|seceng|cepek|gocap|noban))/i;

function normalizeText(text: string): string {
  return normalizeIndonesianTypos(text)
    .replace(/\s+/g, " ")
    .trim();
}

function parseNumericToken(numStr: string, unitStr: string): number {
  const unit = (unitStr || "").toLowerCase();
  const clean = numStr.trim();

  if (unit === "jt" || unit === "juta") {
    const normalized = clean.replace(/\./g, (m, offset, str) => {
      // If decimal like 1.5jt -> dot is decimal; if 1.000jt -> thousands
      const after = str.slice(offset + 1);
      return after.length === 3 ? "" : ".";
    }).replace(",", ".");
    return Math.round(Number(normalized) * 1_000_000);
  }

  if (unit === "rb" || unit === "ribu" || unit === "k") {
    const normalized = clean.replace(",", ".");
    return Math.round(Number(normalized) * 1_000);
  }

  // Raw number like 10.000 or 100,000 or 50000
  if (/^\d{1,3}(?:\.\d{3})+$/.test(clean)) {
    return Number(clean.replace(/\./g, ""));
  }
  if (/^\d{1,3}(?:,\d{3})+$/.test(clean)) {
    return Number(clean.replace(/,/g, ""));
  }
  const val = Number(clean.replace(/,/g, "."));
  return Number.isFinite(val) ? Math.round(val) : 0;
}

export function extractMoneyTokens(
  text: string,
  options?: { allowKonterShorthand?: boolean }
): AmountToken[] {
  const tokens: AmountToken[] = [];
  const occupied: Array<[number, number]> = [];
  const allowShorthand = options?.allowKonterShorthand ?? false;

  const isOccupied = (s: number, e: number) =>
    occupied.some(([os, oe]) => Math.max(s, os) < Math.min(e, oe));

  // 1. Numeric expressions: "Rp 50.000", "100rb", "10 ribu", "1.5jt", "1,5 juta", "50k", "50000", or konter shorthand ("90" -> 90.000)
  const numRegex = /(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(juta|jt|ribu|rb|k)?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = numRegex.exec(text)) !== null) {
    const raw = match[0];
    const numPart = match[1];
    const unitPart = match[2] || "";
    const start = match.index;
    const end = start + raw.length;

    // Skip standalone numbers that look like branch/date/count numbers ("toko 1", "cabang 2", "7 hari", "3 transaksi")
    const beforeSnippet = text.slice(Math.max(0, start - 22), start);
    const afterSnippet = text.slice(end, Math.min(text.length, end + 22));
    let wasShorthand = false;
    let value = parseNumericToken(numPart, unitPart);

    if (!unitPart && !raw.toLowerCase().startsWith("rp")) {
      if (/(?:toko|cabang|ponsel|hp|no\.?|nomor|tgl|tanggal|jam|catat|input|buat|tambah)\s*$/i.test(beforeSnippet)) {
        continue;
      }
      if (/^\s*(?:hari|minggu|bulan|tahun|jam|menit|detik|transaksi|trx|kali|orang|item|pcs|buah|unit|sekaligus|perintah|data|rekening|akun)\b/i.test(afterSnippet)) {
        continue;
      }
      // List numbering like "1." or "2)" at start of segment
      if (/^\s*[.)]\s/.test(afterSnippet) && value <= 25) {
        continue;
      }

      if (value < 500) {
        const isFeeAdjacent = FEE_KEYWORDS_BEFORE.test(beforeSnippet) || FEE_KEYWORDS_AFTER.test(afterSnippet);
        if (allowShorthand && value >= 1 && value <= 999) {
          // Indonesian konter shorthand: "dana julia 90" -> 90.000, "untung 5" -> 5.000
          value = value * 1000;
          wasShorthand = true;
        } else if (!isFeeAdjacent) {
          continue;
        }
      }
    }

    if (value <= 0) continue;

    occupied.push([start, end]);
    let role: "fee" | "principal" | "unknown" = "unknown";
    if (FEE_KEYWORDS_BEFORE.test(beforeSnippet) || FEE_KEYWORDS_AFTER.test(afterSnippet)) {
      role = "fee";
    }
    tokens.push({ value, start, end, raw, role, wasShorthand });
  }

  // 2. Spoken Indonesian word numbers ("seratus ribu", "lima puluh ribu", "goceng", "cepek", etc.)
  for (const item of WORD_AMOUNTS) {
    item.regex.lastIndex = 0;
    let wm: RegExpExecArray | null;
    while ((wm = item.regex.exec(text)) !== null) {
      const start = wm.index;
      const end = start + wm[0].length;
      if (isOccupied(start, end)) continue;
      occupied.push([start, end]);

      const beforeSnippet = text.slice(Math.max(0, start - 20), start);
      const afterSnippet = text.slice(end, Math.min(text.length, end + 20));
      let role: "fee" | "principal" | "unknown" = "unknown";
      if (FEE_KEYWORDS_BEFORE.test(beforeSnippet) || FEE_KEYWORDS_AFTER.test(afterSnippet)) {
        role = "fee";
      }
      tokens.push({ value: item.value, start, end, raw: wm[0], role });
    }
  }

  tokens.sort((a, b) => a.start - b.start);
  return tokens;
}

export function matchAccountInText(
  text: string,
  accounts: AccountRecord[],
  options?: { preferDigital?: boolean; preferCash?: boolean; excludeIds?: number[] }
): AccountRecord | null {
  if (!text || accounts.length === 0) return null;
  const lower = text.toLowerCase();
  const excluded = new Set(options?.excludeIds || []);

  const candidates = accounts.filter((a) => !excluded.has(a.id));
  if (candidates.length === 0) return null;

  let best: { account: AccountRecord; score: number } | null = null;

  for (const acc of candidates) {
    const nameLower = acc.account_name.toLowerCase().trim();
    let score = 0;

    // Exact full account name match (highest priority!)
    if (lower.includes(nameLower)) {
      score += 120 + nameLower.length;
    } else {
      // Token-based partial & typo-tolerant fuzzy match ("dana julia" -> "dana", "julia")
      const words = nameLower.split(/[\s\-_()/]+/).filter((w) => w.length >= 2);
      const inputTokens = lower.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
      let matchedWords = 0;
      for (const w of words) {
        const isGeneric = w === "kas" || w === "toko" || w === "tunai" || w === "rekening" || w === "annisa" || w === "ponsel";
        if (new RegExp(`\\b${escapeRegex(w)}\\b`, "i").test(lower)) {
          matchedWords++;
          score += isGeneric ? 20 : 48;
        } else if (!isGeneric && w.length >= 4) {
          const maxDist = w.length >= 6 ? 2 : 1;
          const fuzzyHit = inputTokens.some((tok) => Math.abs(tok.length - w.length) <= maxDist && levenshteinDistance(tok, w) <= maxDist);
          if (fuzzyHit) {
            matchedWords++;
            score += 34;
          }
        }
      }
      if (matchedWords === words.length && words.length > 0) {
        score += 42;
      }
    }

    // Synonym matching for cash accounts
    if (score === 0 && isCashAccountName(acc.account_name)) {
      if (/\b(?:kas|cash|tunai|laci|uang\s+fisik)\b/i.test(lower)) {
        score += 25;
      }
    }

    if (score > 0) {
      if (acc.is_active) score += 12;
      if (options?.preferDigital && !isCashAccountName(acc.account_name)) score += 10;
      if (options?.preferCash && isCashAccountName(acc.account_name)) score += 10;

      if (!best || score > best.score) {
        best = { account: acc, score };
      }
    }
  }

  return best ? best.account : null;
}

export function matchBranchInText(text: string, branches: BranchRecord[]): BranchRecord | null {
  const lower = text.toLowerCase();
  if (/\bsemua\s+cabang\b|\bkonsolidasi\b|\bgabungan\b/i.test(lower)) {
    return null;
  }
  for (const br of branches) {
    const nameLower = br.name.toLowerCase();
    const codeLower = br.code.toLowerCase();
    if (lower.includes(nameLower) || lower.includes(codeLower)) {
      return br;
    }
  }
  if (/\bcabang\s*2\b|\btoko\s*2\b/i.test(lower)) {
    return branches.find((b) => b.id === "cabang-2" || b.name.includes("2")) || null;
  }
  if (/\bcabang\s*1\b|\btoko\s*1\b|\bpusat\b/i.test(lower)) {
    return branches.find((b) => b.id === "cabang-1" || !b.name.includes("2")) || null;
  }
  return null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function detectPeriod(lower: string): AiPeriodKey {
  if (/\bkemarin\b|\byesterday\b/i.test(lower)) return "yesterday";
  if (/\bminggu\s+ini\b|\b7\s*hari\b|\bseminggu\b|\bpekan\b/i.test(lower)) return "7d";
  if (/\bbulan\s+ini\b|\bper\s+bulan\b|\bbulanan\b/i.test(lower)) return "month";
  if (/\b30\s*hari\b|\bsebulan\b/i.test(lower)) return "30d";
  if (/\bsemua\s+waktu\b|\bkeseluruhan\b|\ball\s*time\b|\btotal\s+semua\b/i.test(lower)) return "all";
  return "today";
}

function detectExpenseCategory(lower: string): string {
  if (/\blistrik\b|\btoken\b|\bpln\b|\bwifi\b|\binternet\b|\bkuota\b|\bpulsa\s+operasional\b/i.test(lower)) {
    return "Listrik & Internet";
  }
  if (/\bmakan\b|\bminum\b|\bkopi\b|\bjajan\b|\bsnack\b|\bnasi\b|\bkonsumsi\b/i.test(lower)) {
    return "Makan Kasir";
  }
  if (/\bsewa\b|\bkontrak\b|\bruko\b|\btempat\b/i.test(lower)) {
    return "Sewa Tempat";
  }
  if (/\bstok\b|\bkulakan\b|\bbelanja\s+barang\b|\bmodal\s+barang\b|\bkartu\s+perdana\b|\baksesoris\b/i.test(lower)) {
    return "Belanja Stok";
  }
  if (/\bbiaya\s+transfer\b|\badmin\s+bank\b/i.test(lower)) {
    return "Biaya Transfer Antar Bank";
  }
  return "Operasional Toko";
}

function extractCustomerName(text: string): string | null {
  const m = text.match(/\b(?:a\.?n\.?|atas\s+nama|pelanggan|pembeli|dari\s+ibu|dari\s+pak|untuk\s+ibu|untuk\s+pak)\s+([a-zA-Z][a-zA-Z\s]{1,24})/i);
  if (!m) return null;
  // Stop before trailing punctuation or keywords
  const candidate = m[1].split(/(?:,|dana|gopay|ovo|bri|bca|seabank|untung|admin|fee|pakai|ke|dari|\d)/i)[0].trim();
  return candidate.length >= 2 ? candidate : null;
}

function detectReportIntent(lower: string, accounts: AccountRecord[], branches: BranchRecord[]): ParsedIntentResult | null {
  const isReportQuery =
    /\b(?:laporan|rekap|ringkasan|summary|omzet|omset|penghasilan|pendapatan|laba|untung\s+hari|untung\s+bulan|untung\s+minggu|untung\s+kemarin|profit|cek\s+saldo|berapa\s+saldo|saldo\s+sekarang|saldo\s+semua|saldo\s+rekening|cek\s+selisih|selisih|audit|rekonsiliasi|mutasi|riwayat|history|daftar\s+pengeluaran|total\s+pengeluaran|cek\s+pengeluaran|cek\s+hutang|daftar\s+hutang|hutang\s+pelanggan|cek\s+titipan|daftar\s+titipan|titipan\s+uang|laporan\s+keuangan|keuangan\s+hari|keuangan\s+bulan|keuangan\s+minggu)\b/i.test(
      lower
    );

  // Also catch questions like "saldo dana julia berapa?" or "dana julia sisa berapa"
  const isBalanceQuestion = /\b(?:saldo|sisa|duit|uang)\b.*\b(?:berapa|brp|cek|lihat|tampil|total)\b|\b(?:berapa|brp|cek|lihat)\b.*\b(?:saldo|sisa|kas|uang|laba|untung|omzet)\b/i.test(
    lower
  );

  if (!isReportQuery && !isBalanceQuestion) return null;

  // Avoid false positive when user says "orang beli dana 100rb untung 5rb" (has action verb + numbers)
  const hasTxVerb = /\b(?:orang\s+beli|pelanggan\s+beli|pembeli|topup|top\s*up|isi\s+saldo|tarik\s+tunai|narik|setor\s+tunai|bayar\s+listrik|beli\s+makan|transfer\s+ke|pindah\s+saldo|tambah\s+modal)\b/i.test(
    lower
  );
  if (hasTxVerb && !/\b(?:laporan|rekap|audit|cek\s+selisih|mutasi|riwayat)\b/i.test(lower)) {
    return null;
  }

  let reportType: AiReportKind = "summary";
  if (/\b(?:selisih|audit|rekonsiliasi|cocok|seimbang|balance\s+check)\b/i.test(lower)) {
    reportType = "audit";
  } else if (/\b(?:mutasi|riwayat|history|log\s+transaksi)\b/i.test(lower)) {
    reportType = "mutations";
  } else if (/\b(?:hutang|piutang|titipan|deposit)\b/i.test(lower)) {
    reportType = "debts_deposits";
  } else if (/\b(?:pengeluaran|belanja|beban|biaya\s+operasional)\b/i.test(lower) && !/\b(?:laporan\s+keuangan|laba\s+rugi|rekap)\b/i.test(lower)) {
    reportType = "expenses";
  } else if (
    /\b(?:cek\s+saldo|saldo\s+semua|saldo\s+rekening|saldo\s+sekarang|sisa\s+saldo)\b/i.test(lower) ||
    isBalanceQuestion
  ) {
    reportType = "balances";
  }

  const matchedAcc = matchAccountInText(lower, accounts);
  const matchedBranch = matchBranchInText(lower, branches);

  return {
    intent: "report",
    confidence: 0.94,
    engine: "builtin",
    reportType,
    period: detectPeriod(lower),
    accountHint: matchedAcc ? matchedAcc.account_name : null,
    branchHint: matchedBranch ? matchedBranch.id : /\bsemua\s+cabang\b/i.test(lower) ? "all" : null,
    rawText: lower,
  };
}

/**
 * Deterministic Indonesian POS & Agency Financial NLP Parser.
 * Zero external dependencies, sub-5ms latency, designed specifically for
 * konter HP / agen BRILink / DANA / multi-branch POS terminology.
 */
export function parseIndonesianPosIntent(
  rawMessage: string,
  accounts: AccountRecord[],
  branches: BranchRecord[],
  pendingSlot?: ParsedIntentResult | null
): ParsedIntentResult {
  const text = normalizeText(rawMessage);
  const lower = text.toLowerCase();

  // 0. Check special quick-reply directive when user clarifies an ambiguous single-number profit phrase
  if (pendingSlot && /^__use_fee_as_principal__$/i.test(text)) {
    return {
      ...pendingSlot,
      principalAmount: pendingSlot.adminFee || 10000,
      adminFee: null,
      feeExplicit: false,
      missingFields: [],
      clarificationHint: undefined,
      rawText: `${pendingSlot.rawText} (nominal ${pendingSlot.adminFee})`,
    };
  }

  // 1. Handle multi-turn follow-up when a previous turn asked for a missing field (e.g. principalAmount)
  if (pendingSlot && pendingSlot.missingFields && pendingSlot.missingFields.length > 0) {
    const isCancel = /^(?:batal|cancel|gak\s+jadi|nggak\s+jadi|ga\s+jadi|tidak\s+jadi|stop)$/i.test(lower);
    if (isCancel) {
      return { intent: "help", confidence: 1, engine: "builtin", rawText: text, note: "CANCELLED" };
    }

    const reportCheck = detectReportIntent(lower, accounts, branches);
    if (!reportCheck) {
      const followTokens = extractMoneyTokens(text);
      const missing = pendingSlot.missingFields[0];

      if (missing === "principalAmount" && followTokens.length > 0) {
        // User answered with nominal pokok (e.g. "100rb" or "nominal 50rb")
        const chosenVal = followTokens[0].value;
        const secondFee = followTokens.length > 1 ? followTokens[1].value : pendingSlot.adminFee;
        return {
          ...pendingSlot,
          principalAmount: chosenVal,
          adminFee: secondFee,
          missingFields: [],
          clarificationHint: undefined,
          rawText: `${pendingSlot.rawText} | nominal ${text}`,
        };
      }

      if (missing === "digitalAccount" || missing === "sourceAccount" || missing === "targetAccount") {
        const matched = matchAccountInText(text, accounts);
        if (matched) {
          const updated: ParsedIntentResult = { ...pendingSlot, missingFields: [], clarificationHint: undefined };
          if (missing === "digitalAccount") updated.digitalAccountHint = matched.account_name;
          if (missing === "sourceAccount") updated.fromAccountHint = matched.account_name;
          if (missing === "targetAccount") updated.toAccountHint = matched.account_name;
          return updated;
        }
      }
    }
  }

  // 2. Greetings / Help
  if (
    /^(?:halo|hai|hi|hello|pagi|siang|sore|malam|assalamualaikum|help|bantuan|menu|contoh|cara\s+pakai|\?)$/i.test(
      lower
    )
  ) {
    return { intent: "help", confidence: 1, engine: "builtin", rawText: text };
  }

  // 3. Report queries
  const reportResult = detectReportIntent(lower, accounts, branches);
  if (reportResult) {
    return reportResult;
  }

  const hasAccountMention = Boolean(matchAccountInText(text, accounts));
  const tokens = extractMoneyTokens(text, {
    allowKonterShorthand: hasAccountMention || hasOwnActionVerb(text),
  });
  const feeTokens = tokens.filter((t) => t.role === "fee");
  const nonFeeTokens = tokens.filter((t) => t.role !== "fee");

  // 4. Transfer between internal accounts: "transfer 200rb dari kas ke dana julia" / "pindah saldo ... ke ..."
  const isInternalTransfer =
    /\b(?:pindah(?:\s+saldo|\s+dana|\s+kas)?|geser\s+saldo|mutasi\s+antar|transfer\s+(?:antar|internal|likuiditas|dari))\b/i.test(
      lower
    ) ||
    (/\b(?:transfer|tf|kirim)\b/i.test(lower) && /\bdari\b.*\bke\b/i.test(lower) && !/\b(?:orang|pelanggan|pembeli|nasabah)\b/i.test(lower));

  if (isInternalTransfer) {
    const dariKeMatch = text.match(/\bdari\s+([^,]+?)\s+ke\s+([^,]+)/i);
    const fromHint = dariKeMatch
      ? matchAccountInText(dariKeMatch[1], accounts)?.account_name || dariKeMatch[1].trim()
      : null;
    const toHint = dariKeMatch
      ? matchAccountInText(dariKeMatch[2], accounts)?.account_name || dariKeMatch[2].trim()
      : null;

    const amount = nonFeeTokens[0]?.value ?? tokens[0]?.value ?? null;
    const transferFee = feeTokens[0]?.value ?? 0;

    return {
      intent: "transfer",
      confidence: 0.9,
      engine: "builtin",
      principalAmount: amount,
      adminFee: transferFee,
      feeExplicit: feeTokens.length > 0,
      fromAccountHint: fromHint,
      toAccountHint: toHint,
      note: text,
      rawText: text,
      missingFields: !amount ? ["principalAmount"] : [],
    };
  }

  // 5. Capital Top-Up: "tambah modal 1jt ke dana julia" / "isi modal kas 500rb"
  const isCapitalTopUp =
    /\b(?:tambah\s+modal|modal\s+awal|top\s*up\s+modal|isi\s+modal|setor\s+modal|suntik\s+dana|modal\s+toko)\b/i.test(
      lower
    );
  if (isCapitalTopUp) {
    const matchedAcc = matchAccountInText(text, accounts);
    const amount = nonFeeTokens[0]?.value ?? tokens[0]?.value ?? null;
    return {
      intent: "cash_in_capital",
      confidence: 0.92,
      engine: "builtin",
      principalAmount: amount,
      adminFee: 0,
      accountHint: matchedAcc?.account_name ?? null,
      note: text,
      rawText: text,
      missingFields: !amount ? ["principalAmount"] : [],
    };
  }

  // 6. Other Income: "pemasukan lain 50rb masuk kas" / "dapat komisi 25rb" / "servis hp 75rb"
  const isOtherIncome =
    /\b(?:pemasukan\s+lain|pemasukan|income|dapat\s+komisi|terima\s+komisi|jasa\s+servis|servis\s+hp|service\s+hp|uang\s+masuk\s+lain)\b/i.test(
      lower
    ) && !/\b(?:beli\s+dana|top\s*up|tarik\s+tunai)\b/i.test(lower);

  if (isOtherIncome) {
    const matchedAcc = matchAccountInText(text, accounts, { preferCash: true });
    const amount = nonFeeTokens[0]?.value ?? tokens[0]?.value ?? null;
    return {
      intent: "cash_in_income",
      confidence: 0.88,
      engine: "builtin",
      principalAmount: amount,
      adminFee: 0,
      accountHint: matchedAcc?.account_name ?? null,
      note: text,
      rawText: text,
      missingFields: !amount ? ["principalAmount"] : [],
    };
  }

  // 7. Expense: "pengeluaran 50rb bayar listrik" / "beli makan kasir 20rb" / "bayar wifi 150rb"
  const isExpense =
    /\b(?:pengeluaran|keluar\s+uang|bayar\s+listrik|bayar\s+wifi|bayar\s+internet|bayar\s+sewa|beli\s+makan|makan\s+kasir|beli\s+kopi|beli\s+kertas|beli\s+galon|beli\s+token|ongkos|bensin|beban|biaya\s+operasional|belanja\s+stok|kulakan)\b/i.test(
      lower
    );

  if (isExpense) {
    const matchedAcc = matchAccountInText(text, accounts, { preferCash: true });
    const amount = nonFeeTokens[0]?.value ?? tokens[0]?.value ?? null;
    return {
      intent: "expense",
      confidence: 0.91,
      engine: "builtin",
      principalAmount: amount,
      adminFee: 0,
      accountHint: matchedAcc?.account_name ?? null,
      category: detectExpenseCategory(lower),
      note: text,
      rawText: text,
      missingFields: !amount ? ["principalAmount"] : [],
    };
  }

  // 8. Agency Exchange: Digital to Cash (Tarik Tunai / Orang Narik Duit)
  const isTarikTunai =
    /\b(?:tarik\s+tunai|tarik\s+dana|tarik\s+saldo|tarik\s+uang|tarik\s+cash|narik|pencairan|cairkan|cairin|gestun|ambil\s+tunai|ambil\s+cash|digital\s+ke\s+tunai|digital_to_cash)\b/i.test(
      lower
    );

  // 9. Agency Exchange: Cash to Digital (Orang Beli Saldo / Topup / Setor Tunai / Transfer ke Orang)
  const isBeliSaldo =
    /\b(?:beli\s+(?:dana|saldo|gopay|ovo|shopeepay|spay|linkaja|pulsa|e-?wallet|tf|transfer)|orang\s+beli|pelanggan\s+beli|isi\s+(?:dana|saldo|gopay|ovo|shopeepay)|top\s*up|setor\s+tunai|kirim\s+(?:dana|saldo|uang)|tf\s+(?:ke\s+orang|pelanggan|dana|bca|bri|bni|mandiri|seabank|superbank)|cash_to_digital)\b/i.test(
      lower
    ) ||
    // Implicit konter shortcut: mentions a digital account (e.g. "dana julia") + money + ("untung"/"admin"/"cash")
    (Boolean(matchAccountInText(text, accounts, { preferDigital: true })) &&
      tokens.length > 0 &&
      /\b(?:dana|gopay|ovo|shopeepay|seabank|superbank|bri|bca|bni|mandiri|untung|admin|fee|beli|isi|kirim|cash|tunai)\b/i.test(
        lower
      ));

  if (isTarikTunai || isBeliSaldo) {
    const kind = isTarikTunai ? "exchange_digital_to_cash" : "exchange_cash_to_digital";
    const digitalAcc = matchAccountInText(text, accounts, { preferDigital: true });
    const cashAcc = matchAccountInText(text, accounts, {
      preferCash: true,
      excludeIds: digitalAcc ? [digitalAcc.id] : [],
    });

    // Resolve principal vs adminFee intelligently
    let principalAmount: number | null = null;
    let adminFee: number | null = null;
    let feeExplicit = false;

    if (nonFeeTokens.length >= 1 && feeTokens.length >= 1) {
      // Best case: both explicit! e.g. "orang beli dana 100rb untung 10rb, dana julia"
      principalAmount = nonFeeTokens[0].value;
      adminFee = feeTokens[0].value;
      feeExplicit = true;
    } else if (nonFeeTokens.length >= 2 && feeTokens.length === 0) {
      // Two unmarked numbers: larger (or first) is principal, smaller (second) is fee if <= 25% of principal
      const [first, second] = nonFeeTokens;
      if (second.value < first.value && second.value <= 100000) {
        principalAmount = first.value;
        adminFee = second.value;
        feeExplicit = true;
      } else {
        principalAmount = first.value;
        adminFee = null;
      }
    } else if (nonFeeTokens.length === 1 && feeTokens.length === 0) {
      // Single unmarked number: e.g. "orang beli dana 50rb, dana julia" -> principal = 50rb, fee = auto tier
      principalAmount = nonFeeTokens[0].value;
      adminFee = null;
      feeExplicit = false;
    } else if (nonFeeTokens.length === 0 && feeTokens.length >= 1) {
      // CRITICAL ANTI-SELISIH CASE:
      // User wrote e.g. "orang beli dana 10 ribu untung, dana julia"
      // The ONLY number mentioned is explicitly labeled "untung" (adminFee = 10.000), principal is missing!
      // NEVER guess principal blindly — ask user so Dana Julia & Kas Tunai have ZERO selisih!
      principalAmount = null;
      adminFee = feeTokens[0].value;
      feeExplicit = true;
    }

    // Detect Tarik Tunai fee settlement mode
    let feeSettlement: "add_cash" | "deduct_cash" | "add_digital" =
      kind === "exchange_cash_to_digital" ? "add_cash" : "deduct_cash";
    if (
      kind === "exchange_digital_to_cash" &&
      /\b(?:tambah\s+(?:ke\s+)?(?:digital|transfer|tf)|admin\s+ikut\s+(?:tf|transfer)|transfer\s+lebih|terima\s+cash\s+penuh|cash\s+utuh|tanpa\s+potong)\b/i.test(
        lower
      )
    ) {
      feeSettlement = "add_digital";
    }

    const missingFields: string[] = [];
    if (!principalAmount || principalAmount <= 0) {
      missingFields.push("principalAmount");
    }

    const customerName = extractCustomerName(text);

    return {
      intent: kind,
      confidence: missingFields.length === 0 ? 0.93 : 0.85,
      engine: "builtin",
      principalAmount,
      adminFee,
      feeExplicit,
      feeSettlement,
      digitalAccountHint: digitalAcc ? digitalAcc.account_name : null,
      cashAccountHint: cashAcc && isCashAccountName(cashAcc.account_name) ? cashAcc.account_name : null,
      customerName,
      note: text,
      rawText: text,
      missingFields,
      clarificationHint:
        !principalAmount && feeExplicit && adminFee
          ? `Untung/admin Rp ${adminFee.toLocaleString("id-ID")} sudah terdeteksi, namun nominal saldo pokok yang dikirim/ditarik belum disebutkan.`
          : undefined,
    };
  }

  return {
    intent: "unknown",
    confidence: 0.2,
    engine: "builtin",
    rawText: text,
  };
}

function detectLeadingVerbPrefix(clause: string): string | null {
  const lower = clause.toLowerCase().trim();
  if (/^(?:orang\s+beli|pelanggan\s+beli|beli|top\s*up|isi\s+saldo|setor\s+tunai)\b/.test(lower)) {
    return "beli";
  }
  if (/^(?:tarik\s+tunai|tarik\s+saldo|tarik\s+uang|tarik|narik|cairkan|cairin)\b/.test(lower)) {
    return "tarik tunai";
  }
  if (/^(?:pengeluaran|keluar\s+uang|bayar)\b/.test(lower)) {
    return "pengeluaran";
  }
  if (/^(?:penyesuaian|sesuaikan|opname|ubah\s+saldo|set\s+saldo|koreksi\s+saldo)\b/.test(lower)) {
    return "penyesuaian saldo";
  }
  if (/^(?:tambah\s+modal|isi\s+modal|setor\s+modal)\b/.test(lower)) {
    return "tambah modal";
  }
  if (/^(?:pemasukan|income)\b/.test(lower)) {
    return "pemasukan";
  }
  return null;
}

function hasOwnActionVerb(clause: string): boolean {
  return /\b(?:beli|top\s*up|isi\s+saldo|setor|tarik|narik|cair|pengeluaran|bayar|transfer|pindah|geser|penyesuaian|sesuaikan|opname|ubah\s+saldo|set\s+saldo|tambah\s+modal|pemasukan|sinkron|nolkan|hapus|tambah\s+produk|catat\s+hutang|hutang|titipan)\b/i.test(
    clause
  );
}

/**
 * Splits compound Indonesian kasir prompts like:
 * - "beli dana julia 90 dan gopay 10rb" -> ["beli dana julia 90", "beli gopay 10rb"]
 * - "1. beli dana 50rb untung 3rb dana julia\n2. pengeluaran makan 20rb"
 * Preserves phrases like "transfer 100rb dari kas ke dana julia" or "cek selisih dan saldo".
 */
export function splitMultiCommandClauses(
  rawMessage: string,
  accounts: AccountRecord[]
): string[] {
  const cleanedRoot = normalizeIndonesianTypos(rawMessage)
    .replace(/^(?:tolong\s+)?(?:catat|input(?:kan)?|masukkan|proses|lakukan)\s+(?:\d+\s+)?(?:transaksi|perintah|aksi|data)?\s*(?:sekaligus)?\s*[:,-]?\s*/i, "")
    .trim();

  // Step 1: Split by hard delimiters (newlines, semicolons, numbered list prefixes)
  const hardParts = cleanedRoot
    .split(/[\r\n;]+|(?:\s+(?=\d+[.)]\s+))/)
    .map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((s) => s.length >= 3);

  // Step 2: Smart conjunction split ("dan", "sama", "lalu", "terus", "+", "&", or ", ") when BOTH sides look like independent clauses
  const expanded: string[] = [];
  for (const part of hardParts) {
    // Don't split internal transfer "dari X ke Y" unless there's another connector outside
    const connectorRegex = /\s+(?:dan|sama|lalu|terus|serta|\+|&)\s+|,\s+(?=(?:orang\s+beli|beli|tarik|narik|pengeluaran|bayar|transfer|pindah|tambah|penyesuaian|sesuaikan|opname|pemasukan|catat)\b)/i;
    const candidateParts = part.split(connectorRegex).map((s) => s.trim()).filter(Boolean);

    if (candidateParts.length <= 1) {
      expanded.push(part);
      continue;
    }

    // Only keep a split if at least 2 sub-parts contain a money amount (including konter shorthand) OR an account/verb!
    const validSplitParts = candidateParts.filter((cp) => {
      const hasAcc = Boolean(matchAccountInText(cp, accounts));
      const toks = extractMoneyTokens(cp, { allowKonterShorthand: true });
      return toks.length > 0 || (hasAcc && hasOwnActionVerb(cp));
    });

    if (validSplitParts.length >= 2) {
      expanded.push(...candidateParts);
    } else {
      expanded.push(part);
    }
  }

  // Step 3: Inherit shared verb from previous clause ("beli dana julia 90" + "gopay 10rb" -> "beli gopay 10rb")
  let lastVerb: string | null = null;
  return expanded.map((clause) => {
    const ownVerb = detectLeadingVerbPrefix(clause);
    if (ownVerb) {
      lastVerb = ownVerb;
      return clause;
    }
    if (lastVerb && !hasOwnActionVerb(clause)) {
      const hasAcc = Boolean(matchAccountInText(clause, accounts));
      const toks = extractMoneyTokens(clause, { allowKonterShorthand: true });
      if (hasAcc && toks.length > 0) {
        return `${lastVerb} ${clause}`;
      }
    }
    return clause;
  });
}

/**
 * Built-in typo-tolerant multi-clause parser supporting balance opname, ledger sync,
 * shorthand konter numbers (e.g. "90" -> 90.000), and batched financial transactions
 * even when external AI API is offline or rate-limited!
 */
export function parseBuiltinMultiActions(
  rawMessage: string,
  accounts: AccountRecord[],
  branches: BranchRecord[]
): { actions: RawAiAction[]; shorthandNotes: string[]; clauseCount: number } {
  const segments = splitMultiCommandClauses(rawMessage, accounts);
  const actions: RawAiAction[] = [];
  const shorthandNotes: string[] = [];

  for (const seg of segments) {
    const normalizedSeg = normalizeText(seg);
    const lower = normalizedSeg.toLowerCase();
    const matchedAccForShort = matchAccountInText(normalizedSeg, accounts);
    const segTokens = extractMoneyTokens(normalizedSeg, {
      allowKonterShorthand: Boolean(matchedAccForShort) || hasOwnActionVerb(normalizedSeg),
    });

    for (const tk of segTokens) {
      if (tk.wasShorthand) {
        shorthandNotes.push(`"${tk.raw}" dibaca sebagai Rp ${tk.value.toLocaleString("id-ID")}`);
      }
    }

    // 1. Balance adjustment / opname: "sesuaikan saldo dana julia jadi 525434" / "penyesuaian saldo dana julia real 525434"
    const isAdjustBalance =
      /\b(?:penyesuaian|sesuaikan|opname|ubah\s+saldo|set\s+saldo|koreksi\s+saldo|update\s+saldo|samakan\s+saldo|saldo\s+real|saldo\s+riil|saldo\s+asli|saldo\s+sebenarnya)\b/i.test(
        lower
      );
    if (isAdjustBalance) {
      const matchedAcc = matchAccountInText(normalizedSeg, accounts);
      const targetVal = segTokens.length > 0 ? segTokens[segTokens.length - 1].value : null;
      if (matchedAcc && targetVal !== null && targetVal >= 0) {
        actions.push({
          type: "adjust_balance",
          accountId: matchedAcc.id,
          accountHint: matchedAcc.account_name,
          targetBalance: targetVal,
          syncHistoricalDiscrepancy: /\b(?:nolkan|sinkron|hilangkan\s+selisih|hapus\s+selisih)\b/i.test(lower),
          reason: seg,
        });
        continue;
      }
    }

    // 2. Historical ledger sync: "sinkronkan buku mutasi" / "nolkan selisih historis"
    if (/\b(?:sinkron(?:kan)?\s+(?:buku|mutasi|selisih|audit)|nolkan\s+selisih|rapikan\s+selisih)\b/i.test(lower)) {
      const matchedAcc = matchAccountInText(normalizedSeg, accounts);
      actions.push({
        type: "sync_ledger",
        accountId: matchedAcc?.id ?? null,
        accountHint: matchedAcc ? matchedAcc.account_name : "all",
      });
      continue;
    }

    // 2B. PPOB / Tagihan profit-only: "untung bayar listrik 2rb", "bayar pln 48771 jual 50rb", "listrik untung 3rb", "pdam untung 2rb"
    const isPpobTagihan =
      /\b(?:tagihan\s+listrik|bayar\s+listrik|bayar\s+pln|pln\s+bulanan|token\s+listrik|token\s+pln|pdam|bpjs|ppob|(?:untung|laba|fee|admin|cuan)\s+(?:bayar\s+)?(?:listrik|pln|pdam|bpjs|pulsa|token|tagihan)|(?:listrik|pln|pdam|bpjs|pulsa|token|tagihan)\s+(?:untung|laba|fee|admin|cuan|rate))\b/i.test(
        lower
      ) && !/\b(?:pengeluaran|beban|operasional)\b/i.test(lower);

    if (isPpobTagihan && segTokens.length > 0) {
      let serviceName = "Bayar Tagihan / PPOB";
      if (/\btoken\b/i.test(lower)) serviceName = "Token Listrik PLN";
      else if (/\blistrik\b|\bpln\b/i.test(lower)) serviceName = "Bayar Tagihan Listrik PLN";
      else if (/\bpdam\b/i.test(lower)) serviceName = "Bayar Tagihan PDAM";
      else if (/\bbpjs\b/i.test(lower)) serviceName = "Bayar Tagihan BPJS";
      else if (/\bpulsa\b|\bkuota\b/i.test(lower)) serviceName = "Pulsa / Paket Data";

      let profitVal = 0;
      let billVal: number | null = null;
      let sellVal: number | null = null;

      const feeTok = segTokens.find((t) => t.role === "fee");
      if (feeTok) {
        profitVal = feeTok.value;
        const otherTok = segTokens.find((t) => t !== feeTok);
        if (otherTok) billVal = otherTok.value;
      } else if (segTokens.length >= 2 && /\b(?:jual|bayar|digenapkan|bulat)\b/i.test(lower)) {
        const sorted = [...segTokens].sort((a, b) => a.value - b.value);
        billVal = sorted[0].value;
        sellVal = sorted[sorted.length - 1].value;
        profitVal = Math.max(0, sellVal - billVal);
      } else {
        profitVal = segTokens[segTokens.length - 1].value;
      }

      if (profitVal > 0) {
        actions.push({
          type: "record_ppob_profit",
          serviceName,
          amount: profitVal,
          billAmount: billVal,
          sellingPrice: sellVal,
          customerName: extractCustomerName(normalizedSeg),
          accountId: null,
          note: seg,
        });
        continue;
      }
    }

    // 3. Standard built-in financial transactions (with typo normalization & shorthand support!)
    const parsed = parseIndonesianPosIntent(normalizedSeg, accounts, branches, null);
    if (
      (parsed.intent === "exchange_cash_to_digital" ||
        parsed.intent === "exchange_digital_to_cash" ||
        parsed.intent === "transfer" ||
        parsed.intent === "expense" ||
        parsed.intent === "cash_in_income" ||
        parsed.intent === "cash_in_capital") &&
      (!parsed.missingFields || parsed.missingFields.length === 0) &&
      parsed.principalAmount &&
      parsed.principalAmount > 0
    ) {
      actions.push({
        type: parsed.intent,
        principalAmount: parsed.principalAmount,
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
        note: parsed.note || seg,
      });
    }
  }

  return { actions, shorthandNotes, clauseCount: segments.length };
}
