import { monthName } from "../dates";
import { coarse, money, moneyExact } from "../money";
import type { Flag, MonthFacts, Subscription, WeekCheckIn } from "../insights/insights";
import type { Plan } from "../planner/plan";
import type { Txn } from "../statements/transactions";

/**
 * What the model gets to see.
 *
 * `fullContext` is for the on-device model only: exact amounts and the places
 * you shop, because none of it leaves the browser.
 *
 * `redactedContext` is the cloud version: category totals rounded so they
 * can't be matched to a single purchase, and no merchants, dates, people,
 * account numbers or term dates. The UI shows this exact text before anything
 * is sent.
 */

export type MoneyContext = {
  plan?: Plan;
  week?: WeekCheckIn;
  month?: MonthFacts;
  subs: Subscription[];
  flags?: Flag[];
};

const STATUS_TEXT: Record<Plan["status"], string> = {
  working: "in a co-op work term",
  "before-work": "about to start a co-op work term",
  studying: "in a study term (no paycheques)",
  none: "no terms planned yet",
};

export function fullContext(ctx: MoneyContext): string {
  const lines: string[] = [];
  const p = ctx.plan;
  if (p && p.status !== "none") {
    lines.push("PLAN (computed by the app, exact):");
    lines.push(`- Status: ${STATUS_TEXT[p.status]}. ${p.weeksLeft} weeks left in this stretch.`);
    if (p.paydays.length) lines.push(`- ${p.paydays.length} paydays left, ${moneyExact(p.netPerPaycheque)} each after deductions.`);
    if (p.savePerPaycheque) lines.push(`- Set aside per paycheque for the study term: ${money(p.savePerPaycheque)}.`);
    lines.push(`- Safe to spend per week: ${money(p.safeWeekly)}.`);
    if (p.shortfall) lines.push(`- The plan is short by ${money(p.shortfall)}.`);
    if (p.studyTerm) {
      lines.push(
        `- ${p.studyTerm.label} needs ${money(p.need)} in total: tuition and fees ${money(p.study.upfront)}, bills ${money(p.study.fixed)}, planned spending ${money(p.study.flexible)}, goals ${money(p.goalsTotal)}, buffer ${money(p.buffer)}.`,
      );
    }
  }
  if (ctx.week) {
    const w = ctx.week;
    const top = w.topCategories.map((c) => `${c.label} ${money(c.total)}`).join(", ");
    lines.push(`THIS WEEK: spent ${money(w.spent)} of ${money(w.planned)} (day ${w.daysIn} of 7). Last week: ${money(w.lastWeekSpent)}.${top ? ` Biggest: ${top}.` : ""}`);
  }
  if (ctx.month) {
    const m = ctx.month;
    // A partial month is only compared with the same days of last month (below), never with a whole month.
    const prevTotal = m.prev && !(m.partial && m.vsLastMonth) ? ` All of last month: ${money(m.prev.spent)}.` : "";
    lines.push(`${monthName(m.month).toUpperCase()}${m.partial ? ` SO FAR (first ${m.days} days)` : ""}: spent ${money(m.spent)}.${prevTotal}`);
    lines.push(`- By category: ${m.categories.slice(0, 6).map((c) => `${c.label} ${money(c.total)}`).join(", ")}.`);
    if (m.topMerchants.length) lines.push(`- Top places: ${m.topMerchants.map((t) => `${t.merchant} ${money(t.total)} (${t.count}x)`).join(", ")}.`);
    const v = m.vsLastMonth;
    if (v) {
      lines.push(
        `- Compared with the same ${v.days} days last month: ${money(v.now)} now vs ${money(v.before)} then. Biggest changes: ${v.changes
          .map((c) => `${c.label} ${money(c.now)} vs ${money(c.before)} (${c.diff > 0 ? "up" : "down"} ${money(Math.abs(c.diff))})`)
          .join(", ")}.`,
      );
    }
  }
  if (ctx.subs.length) {
    lines.push(
      `SUBSCRIPTIONS: ${ctx.subs
        .map((s) => `${s.merchant} ${moneyExact(s.monthly)}/mo${s.isNew ? " (new)" : ""}${s.priceUp ? " (price went up)" : ""}`)
        .join(", ")}.`,
    );
  }
  if (ctx.flags?.length) lines.push(`FLAGGED: ${ctx.flags.slice(0, 4).map((f) => `${f.merchant}: ${f.why}`).join("; ")}.`);
  return lines.join("\n");
}

export function redactedContext(ctx: MoneyContext): string {
  const lines: string[] = ["Rounded summary. No names, merchants, dates or account details."];
  const p = ctx.plan;
  if (p && p.status !== "none") {
    lines.push(`- Status: ${STATUS_TEXT[p.status]}, about ${Math.round(p.weeksLeft)} weeks left in this stretch.`);
    if (p.paydays.length) lines.push(`- ${p.paydays.length} paydays left.`);
    if (p.savePerPaycheque) lines.push(`- Plan: set aside about ${money(coarse(p.savePerPaycheque))} per paycheque for the next study term.`);
    lines.push(`- Safe to spend: about ${money(coarse(p.safeWeekly))} per week.`);
    if (p.shortfall) lines.push(`- The plan is short by about ${money(coarse(p.shortfall))}.`);
    if (p.studyTerm) {
      lines.push(
        `- The study term needs about ${money(coarse(p.need))} in total: tuition and fees about ${money(coarse(p.study.upfront))}, bills about ${money(coarse(p.study.fixed))}, planned spending about ${money(coarse(p.study.flexible))}, plus goals and a buffer.`,
      );
    }
  }
  if (ctx.week) lines.push(`- This week so far: about ${money(coarse(ctx.week.spent))} of ${money(coarse(ctx.week.planned))}.`);
  if (ctx.month) {
    const cats = ctx.month.categories
      .filter((c) => c.key !== "transfers_people" && c.key !== "unsorted")
      .slice(0, 5)
      .map((c) => `${c.label} ~${money(coarse(c.total))}`);
    lines.push(`- Spending this month by category: ${cats.join(", ")}.`);
    const v = ctx.month.vsLastMonth;
    if (v) {
      lines.push(
        `- Compared with the same ${v.days} days last month: about ${money(coarse(v.now))} now vs about ${money(coarse(v.before))} then. Biggest changes: ${v.changes
          .map((c) => `${c.label} ${c.diff > 0 ? "up" : "down"} about ${money(Math.abs(coarse(c.diff)))}`)
          .join(", ")}.`,
      );
    }
  }
  if (ctx.subs.length) {
    const total = ctx.subs.reduce((a, s) => a + s.monthly, 0);
    lines.push(`- ${ctx.subs.length} subscriptions, about ${money(coarse(total))} a month in total.`);
  }
  return lines.join("\n");
}

/** Every exact figure in the full context, for the number guard. */
export function contextFigures(ctx: MoneyContext): number[] {
  const out: number[] = [];
  const p = ctx.plan;
  if (p) out.push(p.savePerPaycheque, p.safeWeekly, p.shortfall, p.netPerPaycheque, p.need, p.buffer, p.goalsTotal, p.study.upfront, p.study.fixed, p.study.flexible, p.income);
  if (ctx.week) out.push(ctx.week.spent, ctx.week.planned, ctx.week.left, ctx.week.lastWeekSpent, ...ctx.week.topCategories.map((c) => c.total));
  if (ctx.month) {
    out.push(ctx.month.spent, ctx.month.income, ...ctx.month.categories.map((c) => c.total), ...ctx.month.topMerchants.map((t) => t.total));
    if (ctx.month.prev) out.push(ctx.month.prev.spent);
    const v = ctx.month.vsLastMonth;
    if (v) out.push(v.now, v.before, ...v.changes.flatMap((c) => [c.now, c.before, Math.abs(c.diff)]));
  }
  for (const s of ctx.subs) out.push(s.monthly, s.yearly, ...(s.priceUp ? [s.priceUp.from, s.priceUp.to] : []));
  for (const f of ctx.flags ?? []) out.push(f.amount);
  return out;
}

/** First names from e-transfer descriptions ("e-Transfer To: Priya S."), so they can be scrubbed. */
export function peopleIn(txns: Txn[]): string[] {
  const names = new Set<string>();
  for (const t of txns) {
    if (t.category !== "transfers_people") continue;
    const m = `${t.description} ${t.detail}`.match(/(?:[Tt]o|[Ff]rom)\s*:?\s*([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]*\.?)?)/);
    if (m) {
      names.add(m[1].trim());
      names.add(m[1].split(/\s+/)[0]);
    }
  }
  return [...names].filter((n) => n.length >= 2);
}

/**
 * Scrubs a typed question before it can go to the cloud: merchants you shop at,
 * people from your e-transfers, emails, phone and account-like numbers, and
 * exact dollar amounts (rounded instead).
 */
export function redactText(text: string, sensitive: { merchants: string[]; people: string[] }): string {
  let s = text;
  s = s.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]");
  s = s.replace(/\+?1?[\s-]?\(?\d{3}\)?[\s-]\d{3}[\s-]\d{4}\b/g, "[phone]");
  s = s.replace(/\b(?:\d[ -]?){8,}\d\b|\*{2,}\d{2,}|\b\d{5,}\b/g, "[number]");
  const byLength = (a: string, b: string) => b.length - a.length;
  for (const m of [...sensitive.merchants].filter((m) => m.length >= 3).sort(byLength)) {
    s = s.replace(new RegExp(`\\b${escape(m)}\\b`, "gi"), "[a store]");
  }
  for (const p of [...sensitive.people].sort(byLength)) {
    s = s.replace(new RegExp(`\\b${escape(p)}\\b`, "gi"), "[a friend]");
  }
  s = s.replace(/\$\s?(\d[\d,]*(?:\.\d+)?)/g, (_, n: string) => `about ${money(coarse(Number(n.replace(/,/g, ""))))}`);
  return s;
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
