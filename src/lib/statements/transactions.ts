import { parseCsv } from "./csv";
import { detectTransactions, type Transaction } from "./detect";
import { categorize, cleanMerchant, type CategoryKey } from "./merchants";

/**
 * The app's transaction record. Built in the browser from a bank CSV and kept
 * in IndexedDB on this device only.
 */
export type Txn = Transaction & {
  id: string;
  merchant: string; // cleaned display name, e.g. "Tim Hortons"
  category: CategoryKey | null; // null = nobody has sorted it yet
  sortedBy: SortSource | null;
  file: string; // which import it came from, e.g. "chequing.csv"
};

/** Who put a transaction in its category. Shown as a tiny label in the table. */
export type SortSource = "rule" | "device" | "cloud" | "you";

/** Cheap stable hash so re-importing the same file doesn't duplicate rows. */
function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function toTxns(transactions: Transaction[], file: string): Txn[] {
  const seen = new Map<string, number>();
  return transactions.map((t) => {
    const key = `${t.date}|${t.amount.toFixed(2)}|${t.description.toLowerCase()}`;
    const n = seen.get(key) ?? 0; // two identical coffees on the same day are both real
    seen.set(key, n + 1);
    const rule = categorize(t.description, t.detail);
    return {
      ...t,
      id: hash(`${key}|${n}`),
      merchant: cleanMerchant(t.description),
      category: rule,
      sortedBy: rule ? "rule" : null,
      file,
    };
  });
}

export type ImportResult =
  | { ok: true; file: string; txns: Txn[]; flippedSign: boolean; hasHeader: boolean }
  | { ok: false; file: string; reason: string };

export function importCsv(text: string, file: string): ImportResult {
  const detection = detectTransactions(parseCsv(text));
  if (!detection.ok) return { ok: false, file, reason: detection.reason };
  return {
    ok: true,
    file,
    txns: toTxns(detection.transactions, file),
    flippedSign: detection.flippedSign,
    hasHeader: detection.hasHeader,
  };
}

/** Adds new transactions, skipping ones already stored. Keeps whatever category the stored copy has. */
export function mergeTxns(existing: Txn[], incoming: Txn[]): Txn[] {
  const ids = new Set(existing.map((t) => t.id));
  const merged = [...existing, ...incoming.filter((t) => !ids.has(t.id))];
  return merged.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** Money out that counts as spending (not card payments or moves between your own accounts). */
export function isSpending(t: Txn): boolean {
  return t.amount > 0 && t.category !== "internal";
}

/** Money in that counts as income (paycheques, refunds, e-transfers from friends). */
export function isIncome(t: Txn): boolean {
  return t.amount < 0 && t.category !== "internal";
}

/** Merchants nobody has sorted yet, most frequent first. Never includes people (e-transfers). */
export function unsortedMerchants(txns: Txn[]): string[] {
  const counts = new Map<string, number>();
  for (const t of txns) {
    if (t.category !== null || t.amount <= 0) continue;
    counts.set(t.merchant, (counts.get(t.merchant) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m);
}

/** Applies a merchant → category map (from the model or from you) to every matching unsorted row. */
export function applyCategories(
  txns: Txn[],
  map: Record<string, CategoryKey>,
  source: SortSource,
  overwrite = false,
): Txn[] {
  return txns.map((t) => {
    const cat = map[t.merchant];
    if (!cat) return t;
    if (!overwrite && t.category !== null) return t;
    return { ...t, category: cat, sortedBy: source };
  });
}
