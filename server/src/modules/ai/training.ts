import { getDb, isDbConfigured, toNum, toStr, toNullableStr } from "../../config/db";
import type { AccountRecord } from "../../types/models";
import { extractMoneyTokens, matchAccountInText, normalizeIndonesianTypos } from "./parser";
import type { ActionPlanDraft, AiMessagePayload, RawAiAction, TransactionDraft } from "./types";

export interface PatternExtraction {
  normalizedText: string;
  patternTemplate: string;
  accounts: AccountRecord[];
  amounts: Array<{ value: number; raw: string; wasShorthand: boolean }>;
}

export interface LearnedPlanMatch {
  actions: RawAiAction[];
  exampleId: number;
  matchedRawText: string;
  score: number;
  shorthandNotes: string[];
}

export interface TrainingStats {
  totalExamples: number;
  verifiedCount: number;
  voidedCount: number;
  totalHits: number;
  bySource: Record<string, number>;
  recentExamples: Array<{
    id: number;
    rawText: string;
    patternTemplate: string;
    actionCount: number;
    source: string;
    modelUsed: string | null;
    hitCount: number;
    createdAt: string;
  }>;
}

interface StoredTrainingBundle {
  actions: RawAiAction[];
  templateActions?: Array<Record<string, unknown>>;
}

interface CachedTrainingRow {
  raw_text: string;
  normalized_text: string;
  pattern_template: string;
  actions_json: string;
}

const TRAINING_CACHE_TTL_MS = 60_000;
let cachedTrainingRows: { rows: CachedTrainingRow[]; expiresAt: number } | null = null;

function invalidateTrainingCache() {
  cachedTrainingRows = null;
}

async function loadVerifiedTrainingRows(): Promise<CachedTrainingRow[]> {
  const now = Date.now();
  if (cachedTrainingRows && cachedTrainingRows.expiresAt > now) {
    return cachedTrainingRows.rows;
  }
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT raw_text, normalized_text, pattern_template, actions_json
          FROM ai_training_examples
          WHERE verified = 1 AND voided = 0
          ORDER BY hit_count DESC, updated_at DESC
          LIMIT 80`,
    args: [],
  });
  const rows: CachedTrainingRow[] = res.rows.map((r) => ({
    raw_text: toStr(r.raw_text),
    normalized_text: toStr(r.normalized_text),
    pattern_template: toStr(r.pattern_template),
    actions_json: toStr(r.actions_json),
  }));
  cachedTrainingRows = { rows, expiresAt: now + TRAINING_CACHE_TTL_MS };
  return rows;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extracts ordered account mentions & money tokens from a message and builds
 * a slot-templated pattern signature (e.g. "beli <ACC_0> <NUM_0> dan <ACC_1> <NUM_1>")
 * so the Local AI can generalize verified examples to new accounts and amounts!
 */
export function extractPatternSignature(
  rawText: string,
  accounts: AccountRecord[]
): PatternExtraction {
  const normalized = normalizeIndonesianTypos(rawText).toLowerCase().replace(/\s+/g, " ").trim();
  const matchedAccSpans: Array<{ start: number; end: number; account: AccountRecord }> = [];

  // Sort accounts longest-name first so "Dana Bisnis" matches before "Dana"
  const sortedAccounts = [...accounts].sort((a, b) => b.account_name.length - a.account_name.length);
  const occupied: Array<[number, number]> = [];
  const isOccupied = (s: number, e: number) =>
    occupied.some(([os, oe]) => Math.max(s, os) < Math.min(e, oe));

  for (const acc of sortedAccounts) {
    const nameLower = acc.account_name.toLowerCase().trim();
    if (!nameLower) continue;
    const exactRx = new RegExp(`\\b${escapeRegex(nameLower)}\\b`, "gi");
    let m: RegExpExecArray | null;
    while ((m = exactRx.exec(normalized)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (!isOccupied(start, end)) {
        occupied.push([start, end]);
        matchedAccSpans.push({ start, end, account: acc });
      }
    }
  }

  // Fallback token match for accounts like "Kas Tunai - Annisa Ponsel 2" when user just writes "kas" or "dana julia"
  const words = normalized.split(/\s+/);
  if (matchedAccSpans.length === 0 && words.length > 0) {
    const fuzzy = matchAccountInText(normalized, accounts);
    if (fuzzy) {
      const keyWord = fuzzy.account_name
        .toLowerCase()
        .split(/[\s\-_()/]+/)
        .find((w) => w.length >= 3 && normalized.includes(w));
      if (keyWord) {
        const idx = normalized.indexOf(keyWord);
        if (idx >= 0 && !isOccupied(idx, idx + keyWord.length)) {
          occupied.push([idx, idx + keyWord.length]);
          matchedAccSpans.push({ start: idx, end: idx + keyWord.length, account: fuzzy });
        }
      }
    }
  }

  matchedAccSpans.sort((a, b) => a.start - b.start);

  const moneyTokens = extractMoneyTokens(normalized, { allowKonterShorthand: matchedAccSpans.length > 0 });
  const spans: Array<{ start: number; end: number; replacement: string }> = [];
  const orderedAccounts: AccountRecord[] = [];
  const orderedAmounts: Array<{ value: number; raw: string; wasShorthand: boolean }> = [];

  for (const accSpan of matchedAccSpans) {
    const idx = orderedAccounts.length;
    orderedAccounts.push(accSpan.account);
    spans.push({ start: accSpan.start, end: accSpan.end, replacement: `<ACC_${idx}>` });
  }

  for (const tok of moneyTokens) {
    if (isOccupied(tok.start, tok.end)) continue;
    occupied.push([tok.start, tok.end]);
    const idx = orderedAmounts.length;
    orderedAmounts.push({ value: tok.value, raw: tok.raw, wasShorthand: Boolean(tok.wasShorthand) });
    spans.push({ start: tok.start, end: tok.end, replacement: `<NUM_${idx}>` });
  }

  spans.sort((a, b) => b.start - a.start);
  let pattern = normalized;
  for (const sp of spans) {
    pattern = pattern.slice(0, sp.start) + sp.replacement + pattern.slice(sp.end);
  }
  pattern = pattern.replace(/\s+/g, " ").trim();

  return {
    normalizedText: normalized,
    patternTemplate: pattern,
    accounts: orderedAccounts,
    amounts: orderedAmounts,
  };
}

function templatizeActions(
  actions: RawAiAction[],
  sig: PatternExtraction
): Array<Record<string, unknown>> {
  return actions.map((act) => {
    const copy: Record<string, unknown> = { ...act };

    // Replace account references with <ACC_i> slot placeholders when they match extracted accounts
    const accFields: Array<[string, string]> = [
      ["digitalAccountId", "digitalAccountHint"],
      ["cashAccountId", "cashAccountHint"],
      ["fromAccountId", "fromAccountHint"],
      ["toAccountId", "toAccountHint"],
      ["accountId", "accountHint"],
    ];

    for (const [idKey, hintKey] of accFields) {
      const idVal = Number(copy[idKey]);
      const hintVal = typeof copy[hintKey] === "string" ? String(copy[hintKey]).toLowerCase().trim() : "";
      const slotIdx = sig.accounts.findIndex(
        (a) => (Number.isFinite(idVal) && a.id === idVal) || (hintVal && a.account_name.toLowerCase().trim() === hintVal)
      );
      if (slotIdx >= 0) {
        copy[idKey] = null;
        copy[hintKey] = `<ACC_${slotIdx}>`;
      }
    }

    // Replace numeric amounts with <NUM_i> slot placeholders when they match extracted amounts
    const numFields = ["principalAmount", "amount", "adminFee", "targetBalance", "initialBalance"];
    for (const nf of numFields) {
      const val = Number(copy[nf]);
      if (Number.isFinite(val) && val > 0) {
        const slotIdx = sig.amounts.findIndex((a) => a.value === Math.round(val));
        if (slotIdx >= 0) {
          copy[nf] = `<NUM_${slotIdx}>`;
        }
      }
    }

    return copy;
  });
}

function hydrateTemplateActions(
  templateActions: Array<Record<string, unknown>>,
  sig: PatternExtraction
): RawAiAction[] | null {
  const result: RawAiAction[] = [];

  for (const tpl of templateActions) {
    const copy: Record<string, unknown> = { ...tpl };
    for (const [k, v] of Object.entries(copy)) {
      if (typeof v !== "string") continue;

      const accMatch = v.match(/^<ACC_(\d+)>$/);
      if (accMatch) {
        const idx = Number(accMatch[1]);
        const acc = sig.accounts[idx];
        if (!acc) return null;
        copy[k] = acc.account_name;
        const idKey = k.replace(/Hint$/, "Id");
        if (idKey !== k && idKey in copy) {
          copy[idKey] = acc.id;
        }
        continue;
      }

      const numMatch = v.match(/^<NUM_(\d+)>$/);
      if (numMatch) {
        const idx = Number(numMatch[1]);
        const amt = sig.amounts[idx];
        if (!amt) return null;
        copy[k] = amt.value;
      }
    }
    copy.note = sig.normalizedText;
    result.push(copy as unknown as RawAiAction);
  }

  return result.length > 0 ? result : null;
}

function tokenSimilarity(a: string, b: string): number {
  const sa = new Set(a.split(/\s+/).filter(Boolean));
  const sb = new Set(b.split(/\s+/).filter(Boolean));
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const w of sa) {
    if (sb.has(w)) inter++;
  }
  const union = sa.size + sb.size - inter;
  return union > 0 ? inter / union : 0;
}

export async function recordVerifiedTrainingExample(params: {
  rawText: string;
  actions: RawAiAction[];
  accounts: AccountRecord[];
  source: "gemini_confirmed" | "gemini_auto" | "builtin_confirmed" | "history_sync";
  modelUsed?: string | null;
  sourceMessageId?: number | null;
}): Promise<void> {
  if (!isDbConfigured()) return;
  const cleanRaw = (params.rawText || "").trim();
  if (!cleanRaw || cleanRaw.length < 3 || !params.actions || params.actions.length === 0) return;

  try {
    const db = await getDb();
    invalidateTrainingCache();
    const sig = extractPatternSignature(cleanRaw, params.accounts);
    const templateActions = templatizeActions(params.actions, sig);
    const bundle: StoredTrainingBundle = {
      actions: params.actions,
      templateActions,
    };
    const now = new Date().toISOString();

    const existing = await db.execute({
      sql: "SELECT id FROM ai_training_examples WHERE normalized_text = ? LIMIT 1",
      args: [sig.normalizedText],
    });

    if (existing.rows[0]) {
      await db.execute({
        sql: `UPDATE ai_training_examples
              SET pattern_template = ?, actions_json = ?, source = ?, model_used = COALESCE(?, model_used),
                  verified = 1, voided = 0, source_message_id = COALESCE(?, source_message_id), updated_at = ?
              WHERE id = ?`,
        args: [
          sig.patternTemplate,
          JSON.stringify(bundle),
          params.source,
          params.modelUsed ?? null,
          params.sourceMessageId ?? null,
          now,
          toNum(existing.rows[0].id),
        ],
      });
    } else {
      await db.execute({
        sql: `INSERT INTO ai_training_examples
              (raw_text, normalized_text, pattern_template, mode, actions_json, source, model_used, verified, voided, hit_count, source_message_id, created_at, updated_at)
              VALUES (?, ?, ?, 'action_plan', ?, ?, ?, 1, 0, 0, ?, ?, ?)`,
        args: [
          cleanRaw,
          sig.normalizedText,
          sig.patternTemplate,
          JSON.stringify(bundle),
          params.source,
          params.modelUsed ?? null,
          params.sourceMessageId ?? null,
          now,
          now,
        ],
      });
    }
  } catch {
    // Non-blocking: training recording must never break transaction commits
  }
}

export async function markTrainingExampleVoided(params: {
  sourceMessageId?: number | null;
  rawText?: string | null;
}): Promise<void> {
  if (!isDbConfigured()) return;
  try {
    const db = await getDb();
    invalidateTrainingCache();
    const now = new Date().toISOString();
    if (params.sourceMessageId) {
      await db.execute({
        sql: "UPDATE ai_training_examples SET voided = 1, updated_at = ? WHERE source_message_id = ?",
        args: [now, Number(params.sourceMessageId)],
      });
    }
    if (params.rawText) {
      const norm = normalizeIndonesianTypos(params.rawText).toLowerCase().replace(/\s+/g, " ").trim();
      await db.execute({
        sql: "UPDATE ai_training_examples SET voided = 1, updated_at = ? WHERE normalized_text = ?",
        args: [now, norm],
      });
    }
  } catch {
    // non-blocking
  }
}

export async function findPrecedingUserMessage(
  assistantMessageId: number
): Promise<{ id: number; content: string } | null> {
  if (!isDbConfigured() || !assistantMessageId) return null;
  try {
    const db = await getDb();
    const cur = await db.execute({
      sql: "SELECT session_id FROM ai_chat_messages WHERE id = ? LIMIT 1",
      args: [assistantMessageId],
    });
    const sessionId = toNullableStr(cur.rows[0]?.session_id);
    if (!sessionId) return null;

    const prev = await db.execute({
      sql: `SELECT id, content FROM ai_chat_messages
            WHERE session_id = ? AND id < ? AND role = 'user'
            ORDER BY id DESC LIMIT 1`,
      args: [sessionId, assistantMessageId],
    });
    if (!prev.rows[0]) return null;
    return { id: toNum(prev.rows[0].id), content: toStr(prev.rows[0].content) };
  } catch {
    return null;
  }
}

/**
 * Retrieves top relevant verified examples from past store chats to inject as
 * few-shot learning memory into Gemini's prompt!
 */
export async function getFewShotTrainingExamples(
  rawText: string,
  accounts: AccountRecord[],
  limit = 4
): Promise<Array<{ input: string; actions: RawAiAction[] }>> {
  if (!isDbConfigured()) return [];
  try {
    const rows = await loadVerifiedTrainingRows();
    if (rows.length === 0) return [];

    const sig = extractPatternSignature(rawText, accounts);
    const scored = rows
      .map((r) => {
        const pat = r.pattern_template;
        const norm = r.normalized_text;
        const score = Math.max(
          tokenSimilarity(sig.patternTemplate, pat),
          tokenSimilarity(sig.normalizedText, norm)
        );
        let actions: RawAiAction[] = [];
        try {
          const parsed = JSON.parse(r.actions_json) as StoredTrainingBundle;
          actions = Array.isArray(parsed.actions) ? parsed.actions : [];
        } catch {
          actions = [];
        }
        return { input: r.raw_text, actions, score };
      })
      .filter((x) => x.actions.length > 0);

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(({ input, actions }) => ({ input, actions }));
  } catch {
    return [];
  }
}

/**
 * Offline / API-down Local AI Inference:
 * Matches the incoming user message against verified learned patterns in `ai_training_examples`
 * and hydrates slots (<ACC_i>, <NUM_i>) with the current message's accounts & amounts!
 */
export async function matchLearnedLocalPlan(
  rawText: string,
  accounts: AccountRecord[]
): Promise<LearnedPlanMatch | null> {
  if (!isDbConfigured()) return null;
  try {
    const db = await getDb();
    const res = await db.execute({
      sql: `SELECT id, raw_text, normalized_text, pattern_template, actions_json
            FROM ai_training_examples
            WHERE verified = 1 AND voided = 0
            ORDER BY hit_count DESC, updated_at DESC
            LIMIT 250`,
      args: [],
    });
    if (res.rows.length === 0) return null;

    const sig = extractPatternSignature(rawText, accounts);
    const shorthandNotes = sig.amounts
      .filter((a) => a.wasShorthand)
      .map((a) => `"${a.raw}" dibaca sebagai Rp ${a.value.toLocaleString("id-ID")}`);

    let best: LearnedPlanMatch | null = null;

    for (const row of res.rows) {
      const id = toNum(row.id);
      const storedRaw = toStr(row.raw_text);
      const storedNorm = toStr(row.normalized_text);
      const storedPat = toStr(row.pattern_template);

      let bundle: StoredTrainingBundle | null = null;
      try {
        bundle = JSON.parse(toStr(row.actions_json)) as StoredTrainingBundle;
      } catch {
        continue;
      }
      if (!bundle || !Array.isArray(bundle.actions) || bundle.actions.length === 0) continue;

      // 1. Exact normalized match
      if (sig.normalizedText === storedNorm) {
        best = {
          actions: bundle.actions,
          exampleId: id,
          matchedRawText: storedRaw,
          score: 1.0,
          shorthandNotes,
        };
        break;
      }

      // 2. Exact or high-similarity slot template match
      const patScore = sig.patternTemplate === storedPat ? 0.96 : tokenSimilarity(sig.patternTemplate, storedPat);
      if (patScore >= 0.78 && Array.isArray(bundle.templateActions) && bundle.templateActions.length > 0) {
        const hydrated = hydrateTemplateActions(bundle.templateActions, sig);
        if (hydrated && hydrated.length > 0 && (!best || patScore > best.score)) {
          best = {
            actions: hydrated,
            exampleId: id,
            matchedRawText: storedRaw,
            score: patScore,
            shorthandNotes,
          };
        }
      }
    }

    if (best) {
      void db
        .execute({
          sql: "UPDATE ai_training_examples SET hit_count = hit_count + 1, updated_at = ? WHERE id = ?",
          args: [new Date().toISOString(), best.exampleId],
        })
        .catch(() => {});
    }

    return best;
  } catch {
    return null;
  }
}

export function extractRawActionsFromLegacyDraft(draft: TransactionDraft): RawAiAction[] {
  return [
    {
      type: draft.kind,
      principalAmount: draft.principalAmount,
      adminFee: draft.adminFee,
      feeExplicit: true,
      feeSettlement: draft.feeSettlement,
      digitalAccountId: draft.digitalAccountId,
      cashAccountId: draft.cashAccountId,
      fromAccountId: draft.fromAccountId,
      toAccountId: draft.toAccountId,
      accountId: draft.accountId,
      category: draft.category,
      customerName: draft.customerName,
      note: draft.note,
      branchId: draft.branchId,
    },
  ];
}

export function extractRawActionsFromPlan(plan: ActionPlanDraft): RawAiAction[] {
  return (plan.items || [])
    .filter((it) => it.enabled && it.status === "committed")
    .map((it) => it.rawAction)
    .filter((x): x is RawAiAction => Boolean(x && x.type));
}

/**
 * Backfills & trains the Local AI memory from ALL committed (non-voided) conversations
 * already stored in `ai_chat_messages`!
 */
export async function syncTrainingFromChatHistory(
  accounts: AccountRecord[]
): Promise<{ scanned: number; synced: number; totalVerified: number }> {
  if (!isDbConfigured()) return { scanned: 0, synced: 0, totalVerified: 0 };
  const db = await getDb();
  const res = await db.execute(
    `SELECT id, session_id, role, content, payload_json
     FROM ai_chat_messages
     ORDER BY session_id ASC, id ASC`
  );

  let scanned = 0;
  let synced = 0;
  const lastUserBySession = new Map<string, string>();

  for (const row of res.rows) {
    const sid = toStr(row.session_id);
    const role = toStr(row.role);
    const content = toStr(row.content);
    if (role === "user") {
      lastUserBySession.set(sid, content);
      continue;
    }

    scanned++;
    const rawPayload = toNullableStr(row.payload_json);
    const userPrompt = lastUserBySession.get(sid);
    if (!rawPayload || !userPrompt) continue;

    try {
      const payload = JSON.parse(rawPayload) as AiMessagePayload;
      if (payload.kind === "plan" && payload.plan && payload.plan.status === "committed") {
        const actions = extractRawActionsFromPlan(payload.plan);
        if (actions.length > 0) {
          await recordVerifiedTrainingExample({
            rawText: userPrompt,
            actions,
            accounts,
            source: "history_sync",
            modelUsed: payload.modelUsed || null,
            sourceMessageId: toNum(row.id),
          });
          synced++;
        }
      } else if (payload.kind === "draft" && payload.draft && payload.draft.status === "committed") {
        const actions = extractRawActionsFromLegacyDraft(payload.draft);
        await recordVerifiedTrainingExample({
          rawText: userPrompt,
          actions,
          accounts,
          source: "history_sync",
          modelUsed: payload.modelUsed || null,
          sourceMessageId: toNum(row.id),
        });
        synced++;
      }
    } catch {
      // skip malformed historical payload
    }
  }

  const cntRes = await db.execute("SELECT COUNT(*) AS cnt FROM ai_training_examples WHERE verified = 1 AND voided = 0");
  return { scanned, synced, totalVerified: toNum(cntRes.rows[0]?.cnt) };
}

export async function getTrainingStats(): Promise<TrainingStats> {
  if (!isDbConfigured()) {
    return { totalExamples: 0, verifiedCount: 0, voidedCount: 0, totalHits: 0, bySource: {}, recentExamples: [] };
  }
  const db = await getDb();
  const [aggRes, srcRes, recentRes] = await Promise.all([
    db.execute(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN verified = 1 AND voided = 0 THEN 1 ELSE 0 END) AS verified_cnt,
              SUM(CASE WHEN voided = 1 THEN 1 ELSE 0 END) AS voided_cnt,
              COALESCE(SUM(hit_count), 0) AS total_hits
       FROM ai_training_examples`
    ),
    db.execute(
      `SELECT source, COUNT(*) AS cnt FROM ai_training_examples WHERE verified = 1 AND voided = 0 GROUP BY source`
    ),
    db.execute(
      `SELECT id, raw_text, pattern_template, actions_json, source, model_used, hit_count, created_at
       FROM ai_training_examples
       WHERE verified = 1 AND voided = 0
       ORDER BY updated_at DESC, id DESC
       LIMIT 15`
    ),
  ]);

  const bySource: Record<string, number> = {};
  for (const r of srcRes.rows) {
    bySource[toStr(r.source)] = toNum(r.cnt);
  }

  const recentExamples = recentRes.rows.map((r) => {
    let actionCount = 1;
    try {
      const b = JSON.parse(toStr(r.actions_json)) as StoredTrainingBundle;
      actionCount = Array.isArray(b.actions) ? b.actions.length : 1;
    } catch {
      actionCount = 1;
    }
    return {
      id: toNum(r.id),
      rawText: toStr(r.raw_text),
      patternTemplate: toStr(r.pattern_template),
      actionCount,
      source: toStr(r.source),
      modelUsed: toNullableStr(r.model_used),
      hitCount: toNum(r.hit_count),
      createdAt: toStr(r.created_at),
    };
  });

  const agg = aggRes.rows[0];
  return {
    totalExamples: toNum(agg?.total),
    verifiedCount: toNum(agg?.verified_cnt),
    voidedCount: toNum(agg?.voided_cnt),
    totalHits: toNum(agg?.total_hits),
    bySource,
    recentExamples,
  };
}

export async function exportTrainingDatasetJsonl(): Promise<{ count: number; jsonl: string }> {
  if (!isDbConfigured()) return { count: 0, jsonl: "" };
  const db = await getDb();
  const res = await db.execute(
    `SELECT raw_text, mode, actions_json, source, model_used, created_at
     FROM ai_training_examples
     WHERE verified = 1 AND voided = 0
     ORDER BY id ASC`
  );

  const lines: string[] = [];
  for (const row of res.rows) {
    let actions: RawAiAction[] = [];
    try {
      const b = JSON.parse(toStr(row.actions_json)) as StoredTrainingBundle;
      actions = Array.isArray(b.actions) ? b.actions : [];
    } catch {
      continue;
    }
    if (actions.length === 0) continue;

    const record = {
      messages: [
        {
          role: "system",
          content:
            "Kamu adalah Copilot AI Kasir POS-Annisa. Ubah pesan Bahasa Indonesia (termasuk singkatan & typo) menjadi JSON action_plan terstruktur yang akurat.",
        },
        {
          role: "user",
          content: toStr(row.raw_text),
        },
        {
          role: "assistant",
          content: JSON.stringify({
            mode: toStr(row.mode, "action_plan"),
            actions,
          }),
        },
      ],
      metadata: {
        source: toStr(row.source),
        modelUsed: toNullableStr(row.model_used),
        createdAt: toStr(row.created_at),
      },
    };
    lines.push(JSON.stringify(record));
  }

  return { count: lines.length, jsonl: lines.join("\n") };
}
