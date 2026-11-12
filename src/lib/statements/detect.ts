/**
 * Pre-dates the hackathon: ported unchanged from the Wingmo check-up (wingmo.app).
 *
 * Turns the rows of a bank CSV into transactions, without knowing the bank.
 *
 * Canadian bank exports disagree on almost everything: some have headers and
 * some don't (TD, CIBC), some put junk lines above the table (BMO), some split
 * money out and money in into two columns, some use one signed column, and
 * credit card files flip the sign. So instead of hard-coding layouts we look at
 * what each column actually contains. The user confirms the result (and can
 * flip the sign) before anything is analysed.
 */

export type Transaction = {
  date: string; // YYYY-MM-DD
  description: string; // the main merchant/description text
  detail: string; // any extra description columns, used for categorising
  amount: number; // positive = money out, negative = money in
};

export type Detection =
  | {
      ok: true;
      transactions: Transaction[];
      columns: { date: number; description: number; amount?: number; out?: number; in?: number };
      hasHeader: boolean;
      flippedSign: boolean; // true if we inverted the file's signs so spending is positive
    }
  | { ok: false; reason: string };

// ---------- value parsing ----------

/** "$1,234.56", "(12.00)", "-12", "12.00-", "12.00 CR" → number; anything else → null. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/\s*CR$/i.test(s)) {
    negative = !negative;
    s = s.replace(/\s*CR$/i, "");
  }
  s = s.replace(/\s*DR$/i, "");
  if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  s = s.replace(/CAD|USD|\$|\s|,/gi, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  const n = Number(s);
  return negative ? -n : n;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

type DayOrder = "mdy" | "dmy";

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null; // e.g. Feb 31
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Parses the date formats Canadian banks actually use. Slashed dates follow `order`. */
export function parseDate(raw: string, order: DayOrder = "mdy"): string | null {
  const s = raw.trim().replace(/T.*$/, "");
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return order === "mdy" ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  m = s.match(/^([A-Za-z]{3,4})\.?\s+(\d{1,2}),?\s+(\d{4})$/); // Oct 3, 2026
  if (m && MONTHS[m[1].toLowerCase()]) return iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,4})\.?[\s-](\d{2,4})$/); // 3 Oct 2026, 03-Oct-26
  if (m && MONTHS[m[2].toLowerCase()]) return iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  return null;
}

/** If any slashed date has a first part above 12, the file is day-first. Banks here default to month-first. */
function dayOrder(values: string[]): DayOrder {
  for (const v of values) {
    const m = v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}$/);
    if (m && +m[1] > 12) return "dmy";
  }
  return "mdy";
}

// ---------- column analysis ----------

const HINTS = {
  date: /date/i,
  out: /debit|withdraw|funds out|money out|paid out/i,
  in: /credit|deposit|funds in|money in|paid in/i,
  amount: /amount|cad\$?|^value$/i,
  balance: /balance/i,
  description: /desc|detail|name|merchant|payee|memo|transaction$|narrative|particular/i,
  ignore: /usd|account|card|cheque|check|number|type|category|status|reference/i,
};

type ColumnStats = {
  index: number;
  header: string;
  dateRatio: number;
  numericRatio: number; // of non-empty cells
  fillRatio: number;
  distinct: number;
  avgLength: number;
  hasNegative: boolean;
};

function stats(rows: string[][], index: number, header: string): ColumnStats {
  const cells = rows.map((r) => r[index] ?? "");
  const filled = cells.filter((c) => c !== "");
  const order = dayOrder(filled);
  const dates = filled.filter((c) => parseDate(c, order) !== null).length;
  const nums = filled.map(parseAmount).filter((n): n is number => n !== null);
  return {
    index,
    header,
    dateRatio: filled.length ? dates / filled.length : 0,
    numericRatio: filled.length ? nums.length / filled.length : 0,
    fillRatio: cells.length ? filled.length / cells.length : 0,
    distinct: new Set(filled).size,
    avgLength: filled.length ? filled.reduce((a, c) => a + c.length, 0) / filled.length : 0,
    hasNegative: nums.some((n) => n < 0),
  };
}

/** The table is the run of rows sharing the most common column count (skips preamble lines). */
function tableRows(rows: string[][]): string[][] {
  const counts = new Map<number, number>();
  rows.forEach((r) => r.length >= 3 && counts.set(r.length, (counts.get(r.length) ?? 0) + 1));
  if (counts.size === 0) return [];
  const width = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return rows.filter((r) => r.length === width);
}

export function detectTransactions(rows: string[][]): Detection {
  const table = tableRows(rows);
  if (table.length < 2) {
    return { ok: false, reason: "This doesn't look like a transactions file. Try the CSV export from your bank." };
  }

  // A header row has no dates and no amounts in it, but the row below does.
  const first = table[0];
  const hasHeader =
    first.every((c) => parseDate(c) === null && parseAmount(c) === null) &&
    table[1].some((c) => parseDate(c) !== null || parseDate(c, "dmy") !== null);
  const header = hasHeader ? first : first.map(() => "");
  const body = hasHeader ? table.slice(1) : table;
  const cols = header.map((h, i) => stats(body, i, h));

  // Date: the most date-like column, preferring one whose header says "date" (and "transaction" over "posted").
  const dateCandidates = cols.filter((c) => c.dateRatio >= 0.8);
  if (dateCandidates.length === 0) return { ok: false, reason: "We couldn't find a date column in this file." };
  dateCandidates.sort(
    (a, b) =>
      Number(/trans/i.test(b.header)) - Number(/trans/i.test(a.header)) ||
      Number(HINTS.date.test(b.header)) - Number(HINTS.date.test(a.header)) ||
      b.dateRatio - a.dateRatio,
  );
  const dateCol = dateCandidates[0];

  const numeric = cols.filter(
    (c) =>
      c.index !== dateCol.index &&
      c.numericRatio >= 0.9 &&
      c.fillRatio > 0 &&
      // A fully filled column with one repeated value is an ID; a sparse one (one paycheque) is real.
      (c.distinct > 1 || c.fillRatio < 0.9) &&
      !HINTS.balance.test(c.header) &&
      !(HINTS.ignore.test(c.header) && !HINTS.out.test(c.header) && !HINTS.in.test(c.header)),
  );

  let outCol: ColumnStats | undefined;
  let inCol: ColumnStats | undefined;
  let amountCol: ColumnStats | undefined;

  if (hasHeader) {
    outCol = numeric.find((c) => HINTS.out.test(c.header));
    inCol = numeric.find((c) => HINTS.in.test(c.header) && c !== outCol);
    if (!outCol || !inCol) {
      outCol = inCol = undefined;
      amountCol = numeric.find((c) => HINTS.amount.test(c.header)) ?? numeric[0];
    }
  } else {
    // No header: look for two columns where each row fills exactly one (debit / credit, debit first).
    for (let i = 0; i < numeric.length && !outCol; i++) {
      for (let j = i + 1; j < numeric.length; j++) {
        const a = numeric[i].index;
        const b = numeric[j].index;
        const exclusive = body.filter((r) => (r[a] !== "") !== (r[b] !== "")).length / body.length;
        if (exclusive >= 0.9) {
          outCol = numeric[i];
          inCol = numeric[j];
          break;
        }
      }
    }
    // Otherwise one signed column: prefer a mostly-filled one with both signs (balances rarely go negative).
    if (!outCol) {
      amountCol =
        numeric.find((c) => c.fillRatio >= 0.9 && c.hasNegative) ?? numeric.find((c) => c.fillRatio >= 0.9) ?? numeric[0];
    }
  }
  if (!amountCol && !outCol) return { ok: false, reason: "We couldn't find the amounts in this file." };

  // Description: the longest, most varied text column. Extra text columns become the detail.
  const used = new Set([dateCol.index, outCol?.index, inCol?.index, amountCol?.index]);
  const textCols = cols
    .filter((c) => !used.has(c.index) && c.numericRatio < 0.5 && c.dateRatio < 0.5 && c.distinct > 1)
    .filter((c) => !HINTS.balance.test(c.header) && !/usd|account|card|cheque|number/i.test(c.header))
    .sort(
      (a, b) =>
        Number(HINTS.description.test(b.header)) - Number(HINTS.description.test(a.header)) ||
        b.avgLength * b.distinct - a.avgLength * a.distinct,
    );
  if (textCols.length === 0) return { ok: false, reason: "We couldn't find the transaction descriptions in this file." };
  const descCol = textCols[0];
  const detailCols = textCols.slice(1, 3);

  const order = dayOrder(body.map((r) => r[dateCol.index] ?? ""));
  const raw: Transaction[] = [];
  for (const r of body) {
    const date = parseDate(r[dateCol.index] ?? "", order);
    if (!date) continue;
    let amount: number | null;
    if (outCol && inCol) {
      const out = Math.abs(parseAmount(r[outCol.index] ?? "") ?? 0);
      const inn = Math.abs(parseAmount(r[inCol.index] ?? "") ?? 0);
      amount = out - inn;
    } else {
      amount = parseAmount(r[amountCol!.index] ?? "");
    }
    if (amount === null || amount === 0) continue;
    raw.push({
      date,
      description: (r[descCol.index] ?? "").replace(/\s+/g, " ").trim(),
      detail: detailCols.map((c) => r[c.index] ?? "").join(" ").replace(/\s+/g, " ").trim(),
      amount,
    });
  }
  if (raw.length === 0) return { ok: false, reason: "We found the columns but no transactions in them." };

  // With one signed column, spending is whichever sign most rows have. Make it positive.
  let flippedSign = false;
  if (!outCol) {
    const negatives = raw.filter((t) => t.amount < 0).length;
    if (negatives > raw.length / 2) {
      flippedSign = true;
      raw.forEach((t) => (t.amount = -t.amount));
    }
  }

  return {
    ok: true,
    transactions: raw,
    columns: {
      date: dateCol.index,
      description: descCol.index,
      ...(outCol && inCol ? { out: outCol.index, in: inCol.index } : { amount: amountCol!.index }),
    },
    hasHeader,
    flippedSign,
  };
}

/** Merges several files, dropping exact duplicates (same date, amount and description). */
export function mergeTransactions(lists: Transaction[][]): Transaction[] {
  const seen = new Set<string>();
  const out: Transaction[] = [];
  for (const t of lists.flat()) {
    const key = `${t.date}|${t.amount.toFixed(2)}|${t.description.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
