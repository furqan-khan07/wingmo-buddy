import { addDays, daysBetween, monthKey, startOfWeek } from "../dates";
import { cents } from "../money";
import { CATEGORY_LABELS, FIXED_CATEGORIES, OVERLAP_GROUPS, type CategoryKey } from "../statements/merchants";
import { isIncome, isSpending, type Txn } from "../statements/transactions";

/**
 * Insights from your transactions: subscriptions, odd charges, the monthly
 * picture and this week's check-in. Plain code on the device. Parts of the
 * subscription logic come from the Wingmo check-up (pre-dates the hackathon);
 * the unusual-charge checks, monthly facts and check-in are new.
 */

const median = (values: number[]) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export type Subscription = {
  merchant: string;
  monthly: number;
  yearly: number;
  lastCharged: string;
  seen: number;
  /** First charged within the last 35 days (a trial that just turned paid, often). */
  isNew: boolean;
  /** The latest charge is higher than the usual one. */
  priceUp?: { from: number; to: number };
};

export type Overlap = { group: string; merchants: string[]; yearlySaving: number };

const BILL_LIKE: (CategoryKey | null)[] = ["subscriptions", "phone_internet", "health", "other", null];

/** Bill-like merchants that charge about the same amount about once a month. */
export function findSubscriptions(txns: Txn[], today: string): Subscription[] {
  const byMerchant = new Map<string, Txn[]>();
  for (const t of txns) {
    if (!isSpending(t) || !BILL_LIKE.includes(t.category)) continue;
    const list = byMerchant.get(t.merchant) ?? [];
    list.push(t);
    byMerchant.set(t.merchant, list);
  }
  const subs: Subscription[] = [];
  for (const [merchant, list] of byMerchant) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const last = list[list.length - 1];
    const typical = median(list.slice(0, -1).map((t) => t.amount)) || last.amount;
    const known = list[0].category === "subscriptions";
    // Known services drift a little (tax, price bumps); bills match to the dollar; anything unsorted must match exactly.
    const tolerance = known ? Math.max(1, typical * 0.25) : list[0].category === null || list[0].category === "other" ? 0.01 : 1;
    const similar = list.filter((t) => Math.abs(t.amount - typical) <= tolerance);
    const gaps = similar.slice(1).map((t, i) => daysBetween(similar[i].date, t.date));
    const monthly = gaps.length > 0 && median(gaps) >= 25 && median(gaps) <= 35;
    const firstSeen = list[0].date;
    const isNew = daysBetween(firstSeen, today) <= 35;
    // A known subscription service charged once, recently, is almost certainly a new monthly charge.
    if ((similar.length >= 2 && monthly) || (known && list.length === 1 && isNew)) {
      const priceUp = list.length >= 2 && last.amount > typical + 0.5 ? { from: cents(typical), to: last.amount } : undefined;
      subs.push({
        merchant,
        monthly: last.amount,
        yearly: Math.round(last.amount * 12),
        lastCharged: last.date,
        seen: list.length,
        isNew: isNew && list.length === 1,
        priceUp,
      });
    }
  }
  return subs.sort((a, b) => b.yearly - a.yearly);
}

export function findOverlaps(subs: Subscription[]): Overlap[] {
  const out: Overlap[] = [];
  for (const g of OVERLAP_GROUPS) {
    const members = subs.filter((s) => g.re.test(s.merchant));
    if (members.length >= 2) {
      out.push({
        group: g.label,
        merchants: members.map((m) => m.merchant),
        yearlySaving: Math.min(...members.map((m) => m.yearly)),
      });
    }
  }
  return out;
}

export type Flag = {
  kind: "big" | "duplicate" | "price-up" | "new-sub" | "fee";
  txnIds: string[];
  date: string;
  merchant: string;
  amount: number;
  why: string;
};

/** Charges worth a second look. Each one says why it was flagged. */
export function findFlags(txns: Txn[], subs: Subscription[], today: string): Flag[] {
  const flags: Flag[] = [];
  const spending = txns.filter(isSpending);
  const recent = (t: Txn) => daysBetween(t.date, today) <= 60;

  // Big one-offs: well above what you usually spend in that category.
  const byCat = new Map<string, number[]>();
  for (const t of spending) {
    const k = t.category ?? "unsorted";
    byCat.set(k, [...(byCat.get(k) ?? []), t.amount]);
  }
  for (const t of spending) {
    if (!recent(t) || t.category === "housing") continue;
    const typical = median(byCat.get(t.category ?? "unsorted") ?? []);
    if (t.amount >= 150 && t.amount >= typical * 4) {
      flags.push({
        kind: "big",
        txnIds: [t.id],
        date: t.date,
        merchant: t.merchant,
        amount: t.amount,
        why: `About ${Math.round(t.amount / Math.max(1, typical))}× your usual ${t.category ? CATEGORY_LABELS[t.category].toLowerCase() : "purchase"}`,
      });
    }
  }

  // Possible double charges: same merchant, same amount, within two days.
  const seen = new Map<string, Txn>();
  for (const t of [...spending].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!recent(t) || t.category === "subscriptions") continue;
    const key = `${t.merchant}|${t.amount.toFixed(2)}`;
    const prev = seen.get(key);
    if (prev && daysBetween(prev.date, t.date) <= 2 && t.amount >= 10) {
      flags.push({
        kind: "duplicate",
        txnIds: [prev.id, t.id],
        date: t.date,
        merchant: t.merchant,
        amount: t.amount,
        why: prev.date === t.date ? "Charged twice on the same day" : "Same amount charged twice in two days",
      });
    }
    seen.set(key, t);
  }

  for (const s of subs) {
    if (s.priceUp && daysBetween(s.lastCharged, today) <= 40) {
      flags.push({
        kind: "price-up",
        txnIds: [],
        date: s.lastCharged,
        merchant: s.merchant,
        amount: s.priceUp.to,
        why: `Went up from $${s.priceUp.from.toFixed(2)} to $${s.priceUp.to.toFixed(2)} a month`,
      });
    }
    if (s.isNew) {
      flags.push({
        kind: "new-sub",
        txnIds: [],
        date: s.lastCharged,
        merchant: s.merchant,
        amount: s.monthly,
        why: "New monthly charge. A free trial that turned paid?",
      });
    }
  }

  // Fees you could avoid (bank fees, foreign exchange).
  const fees = spending.filter((t) => t.category === "fees" && recent(t));
  if (fees.length) {
    const total = cents(fees.reduce((a, t) => a + t.amount, 0));
    flags.push({
      kind: "fee",
      txnIds: fees.map((t) => t.id),
      date: fees[fees.length - 1].date,
      merchant: "Bank fees",
      amount: total,
      why: `${fees.length} fee${fees.length === 1 ? "" : "s"} in the last two months`,
    });
  }

  const order = { duplicate: 0, big: 1, "price-up": 2, "new-sub": 3, fee: 4 };
  return flags.sort((a, b) => order[a.kind] - order[b.kind] || b.date.localeCompare(a.date));
}

export type CategoryTotal = { key: CategoryKey | "unsorted"; label: string; total: number; count: number };

export type MonthFacts = {
  month: string; // YYYY-MM
  partial: boolean;
  days: number;
  spent: number;
  income: number;
  categories: CategoryTotal[];
  topMerchants: { merchant: string; total: number; count: number }[];
  prev?: { month: string; spent: number; categories: CategoryTotal[] };
  /** Same days of last month (1…days), so a partial month compares fairly. Diffs are computed here, not by the model. */
  vsLastMonth?: { days: number; now: number; before: number; changes: { label: string; now: number; before: number; diff: number }[] };
};

function categoryTotals(txns: Txn[]): CategoryTotal[] {
  const m = new Map<CategoryKey | "unsorted", { total: number; count: number }>();
  for (const t of txns) {
    const k = t.category ?? "unsorted";
    const c = m.get(k) ?? { total: 0, count: 0 };
    c.total += t.amount;
    c.count++;
    m.set(k, c);
  }
  return [...m.entries()]
    .map(([key, v]) => ({ key, label: key === "unsorted" ? "Not sorted yet" : CATEGORY_LABELS[key], total: cents(v.total), count: v.count }))
    .sort((a, b) => b.total - a.total);
}

export function monthFacts(txns: Txn[], month: string, today: string): MonthFacts {
  const inMonth = txns.filter((t) => monthKey(t.date) === month);
  const spending = inMonth.filter(isSpending);
  const merchants = new Map<string, { total: number; count: number }>();
  for (const t of spending) {
    if (t.category === "transfers_people" || t.category === "housing") continue; // people and landlords stay out of it
    const m = merchants.get(t.merchant) ?? { total: 0, count: 0 };
    m.total += t.amount;
    m.count++;
    merchants.set(t.merchant, m);
  }
  const [y, mo] = month.split("-").map(Number);
  const prevKey = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
  const prevTxns = txns.filter((t) => monthKey(t.date) === prevKey && isSpending(t));
  const partial = monthKey(today) === month;
  return {
    month,
    partial,
    days: partial ? Number(today.slice(8, 10)) : new Date(Date.UTC(y, mo, 0)).getUTCDate(),
    spent: cents(spending.reduce((a, t) => a + t.amount, 0)),
    income: cents(inMonth.filter(isIncome).reduce((a, t) => a - t.amount, 0)),
    categories: categoryTotals(spending),
    topMerchants: [...merchants.entries()]
      .map(([merchant, v]) => ({ merchant, total: cents(v.total), count: v.count }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5),
    prev: prevTxns.length
      ? { month: prevKey, spent: cents(prevTxns.reduce((a, t) => a + t.amount, 0)), categories: categoryTotals(prevTxns) }
      : undefined,
    vsLastMonth: compareSameDays(spending, prevTxns, partial ? Number(today.slice(8, 10)) : 31),
  };
}

function compareSameDays(now: Txn[], prev: Txn[], days: number): MonthFacts["vsLastMonth"] {
  const before = prev.filter((t) => Number(t.date.slice(8, 10)) <= days);
  if (!before.length) return undefined;
  const a = new Map(categoryTotals(now).map((c) => [c.label, c.total]));
  const b = new Map(categoryTotals(before).map((c) => [c.label, c.total]));
  const changes = [...new Set([...a.keys(), ...b.keys()])]
    .filter((label) => label !== "Not sorted yet")
    .map((label) => ({ label, now: a.get(label) ?? 0, before: b.get(label) ?? 0, diff: cents((a.get(label) ?? 0) - (b.get(label) ?? 0)) }))
    .filter((c) => Math.abs(c.diff) >= 5)
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff))
    .slice(0, 4);
  return {
    days,
    now: cents(now.reduce((s, t) => s + t.amount, 0)),
    before: cents(before.reduce((s, t) => s + t.amount, 0)),
    changes,
  };
}

/** Months that have data, newest first. */
export function monthsWithData(txns: Txn[]): string[] {
  return [...new Set(txns.map((t) => monthKey(t.date)))].sort().reverse();
}

/** Flexible spending = everything except bills, fees and moves between your own accounts. */
export function isFlexible(t: Txn): boolean {
  return isSpending(t) && !(t.category && FIXED_CATEGORIES.includes(t.category));
}

export type WeekCheckIn = {
  weekStart: string;
  weekEnd: string;
  daysIn: number; // 1..7 (today counts)
  spent: number;
  planned: number;
  /** Where spending "should" be by today if spread evenly over the week. */
  pace: number;
  left: number;
  status: "under" | "on-track" | "over";
  topCategories: CategoryTotal[];
  lastWeekSpent: number;
};

/** This week's flexible spending against the plan's safe weekly number. */
export function weekCheckIn(txns: Txn[], today: string, safeWeekly: number): WeekCheckIn {
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);
  const thisWeek = txns.filter((t) => t.date >= weekStart && t.date <= today && isFlexible(t));
  const lastStart = addDays(weekStart, -7);
  const lastWeek = txns.filter((t) => t.date >= lastStart && t.date < weekStart && isFlexible(t));
  const spent = cents(thisWeek.reduce((a, t) => a + t.amount, 0));
  const daysIn = daysBetween(weekStart, today) + 1;
  const pace = Math.round((safeWeekly * daysIn) / 7);
  return {
    weekStart,
    weekEnd,
    daysIn,
    spent,
    planned: safeWeekly,
    pace,
    left: Math.max(0, Math.floor(safeWeekly - spent)),
    status: spent > safeWeekly ? "over" : spent > pace * 1.1 ? "on-track" : "under",
    topCategories: categoryTotals(thisWeek).slice(0, 3),
    lastWeekSpent: cents(lastWeek.reduce((a, t) => a + t.amount, 0)),
  };
}

export type PastWeek = { weekStart: string; spent: number };

/** Flexible spending in each of the last few full weeks (newest first), for the check-in history. */
export function pastWeeks(txns: Txn[], today: string, count = 3): PastWeek[] {
  const thisWeek = startOfWeek(today);
  const out: PastWeek[] = [];
  for (let i = 1; i <= count; i++) {
    const start = addDays(thisWeek, -7 * i);
    const end = addDays(start, 6);
    const inWeek = txns.filter((t) => t.date >= start && t.date <= end && isFlexible(t));
    if (!txns.some((t) => t.date <= end)) break; // no data that far back
    out.push({ weekStart: start, spent: cents(inWeek.reduce((a, t) => a + t.amount, 0)) });
  }
  return out;
}

/** Average monthly bills and flexible spending, to pre-fill the planner from your statements. */
export function monthlyAverages(txns: Txn[]): { fixed: number; flexible: number; months: number } {
  const spending = txns.filter(isSpending);
  if (!spending.length) return { fixed: 0, flexible: 0, months: 0 };
  const first = spending[0].date;
  const last = spending[spending.length - 1].date;
  const months = Math.max(1, (daysBetween(first, last) + 1) / (365.25 / 12));
  const fixed = spending.filter((t) => !isFlexible(t)).reduce((a, t) => a + t.amount, 0);
  const flexible = spending.filter(isFlexible).reduce((a, t) => a + t.amount, 0);
  return { fixed: Math.round(fixed / months), flexible: Math.round(flexible / months), months: Math.round(months * 10) / 10 };
}
