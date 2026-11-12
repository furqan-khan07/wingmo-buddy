import { DAYS_PER_MONTH, addDays, daysBetween, lastDayOfMonth, toDate } from "../dates";
import { cents } from "../money";

/**
 * The co-op term planner.
 *
 * Co-op pay arrives in bursts: a work term of paycheques, then a study term
 * with none, plus tuition due on day one. This works out how much of each
 * paycheque has to be set aside so the next study term is covered, and what's
 * actually safe to spend each week until then.
 *
 * All of it is plain arithmetic, unit-tested, and run on the device. The AI
 * never computes any of these numbers; it only gets to explain them.
 *
 * Rounding is always in the careful direction: amounts to save round up,
 * amounts you can spend round down.
 */

export type PayFrequency = "weekly" | "biweekly" | "semimonthly" | "monthly";

export type Pay = {
  mode: "hourly" | "net";
  hourly?: number;
  hoursPerWeek?: number;
  /** Share of gross pay that lands in your account after tax, CPP and EI. An estimate you can edit. */
  takeHomePct?: number;
  netPerPaycheque?: number;
  frequency: PayFrequency;
  firstPayday?: string;
};

export type Term = {
  id: string;
  kind: "work" | "study";
  label: string;
  start: string;
  end: string;
  /** Rent, phone, insurance: the bills you pay every month during this term. */
  monthlyFixed: number;
  /** Work terms only. */
  pay?: Pay;
  /** Study terms only: tuition, fees and books due when the term starts. */
  upfront?: number;
  /** Study terms only: food, fun and everything else you plan to spend per month. */
  monthlyFlexible?: number;
};

export type Goal = { id: string; name: string; amount: number; by?: string };

export type PlanInput = {
  /** What you have saved right now. */
  savings: number;
  /** Money that should still be there when the study term ends. */
  buffer: number;
  terms: Term[];
  goals: Goal[];
};

export type PlanStatus = "working" | "before-work" | "studying" | "none";

export type Plan = {
  status: PlanStatus;
  today: string;
  /** The study term this plan is funding (or living through). */
  studyTerm?: Term;
  /** Work terms with paydays still to come before the study term. */
  workTerms: Term[];
  /** Last day of the earning stretch (end of the last work term before the study term). */
  earnEnd?: string;
  /** Last day the plan covers. */
  horizon: string;
  paydays: { date: string; net: number }[];
  netPerPaycheque: number;
  income: number;
  /** Bills during the rest of the work stretch. */
  workFixed: number;
  study: { upfront: number; fixed: number; flexible: number; days: number; months: number };
  goals: { name: string; amount: number }[];
  goalsTotal: number;
  buffer: number;
  /** Everything the study term needs, buffer and goals included. */
  need: number;
  /** Money left for day-to-day spending until the stretch ends (negative = short). */
  spendable: number;
  savePerPaycheque: number;
  safeWeekly: number;
  /** Planned flexible spending per week during the study term, for comparison. */
  plannedStudyWeekly: number;
  weeksLeft: number;
  shortfall: number;
  projection: { date: string; balance: number }[];
};

const WEEKS_PER: Record<PayFrequency, number> = { weekly: 1, biweekly: 2, semimonthly: 52 / 24, monthly: 52 / 12 };

export function netPerPaycheque(pay: Pay | undefined): number {
  if (!pay) return 0;
  if (pay.mode === "net") return cents(Math.max(0, pay.netPerPaycheque ?? 0));
  const gross = (pay.hourly ?? 0) * (pay.hoursPerWeek ?? 0) * WEEKS_PER[pay.frequency];
  return cents(Math.max(0, (gross * (pay.takeHomePct ?? 0)) / 100));
}

/** Paydays that fall strictly after `after` and on or before the end of the term. */
export function paydays(term: Term, after: string): string[] {
  const pay = term.pay;
  if (!pay || term.kind !== "work") return [];
  const out: string[] = [];
  const keep = (d: string) => {
    if (d > after && d >= term.start && d <= term.end) out.push(d);
  };
  if (pay.frequency === "weekly" || pay.frequency === "biweekly") {
    const step = pay.frequency === "weekly" ? 7 : 14;
    let d = pay.firstPayday && pay.firstPayday >= term.start ? pay.firstPayday : addDays(term.start, step === 7 ? 4 : 11);
    for (let guard = 0; d <= term.end && guard < 200; guard++, d = addDays(d, step)) keep(d);
  } else {
    let d = term.start.slice(0, 8) + "01";
    for (let guard = 0; d <= term.end && guard < 60; guard++) {
      if (pay.frequency === "semimonthly") keep(d.slice(0, 8) + "15");
      keep(lastDayOfMonth(d));
      const next = toDate(d);
      next.setUTCMonth(next.getUTCMonth() + 1);
      d = next.toISOString().slice(0, 10);
    }
  }
  return out;
}

function sortTerms(terms: Term[]): Term[] {
  return [...terms].filter((t) => t.start && t.end && t.start <= t.end).sort((a, b) => a.start.localeCompare(b.start));
}

/** Which term a day belongs to; days in a gap belong to the term that comes next. */
function termOn(terms: Term[], day: string): Term | undefined {
  return terms.find((t) => t.start <= day && day <= t.end) ?? terms.find((t) => t.start > day);
}

export function computePlan(input: PlanInput, today: string): Plan {
  const terms = sortTerms(input.terms);
  const current = terms.find((t) => t.start <= today && today <= t.end);
  const studyTerm =
    current?.kind === "study" ? current : terms.find((t) => t.kind === "study" && t.start > today);

  // Work terms that still pay out before the study term starts.
  const workTerms = terms.filter(
    (t) => t.kind === "work" && t.end > today && (!studyTerm || t.start < studyTerm.start),
  );
  const earnEnd = workTerms.length ? workTerms[workTerms.length - 1].end : undefined;
  const horizon = studyTerm?.end ?? earnEnd ?? today;

  let status: PlanStatus;
  if (current?.kind === "work") status = "working";
  else if (workTerms.length) status = "before-work";
  else if (studyTerm) status = "studying";
  else status = "none";

  const pays = workTerms.flatMap((t) => paydays(t, today).map((date) => ({ date, net: netPerPaycheque(t.pay) })));
  const income = cents(pays.reduce((a, p) => a + p.net, 0));
  const earning = status === "working" || status === "before-work";
  const stretchEnd = earning ? earnEnd! : today; // day-to-day spending we solve for happens until here

  // Walk the days once, splitting costs into the work stretch and the study stretch.
  let workFixed = 0;
  let studyFixed = 0;
  let studyFlexible = 0;
  let studyDays = 0;
  const horizonDays = Math.max(0, daysBetween(today, horizon));
  for (let i = 1; i <= horizonDays; i++) {
    const d = addDays(today, i);
    const term = termOn(terms, d);
    const fixedPerDay = (term?.monthlyFixed ?? 0) / DAYS_PER_MONTH;
    if (earning && d <= stretchEnd) {
      workFixed += fixedPerDay;
    } else {
      studyFixed += fixedPerDay;
      studyFlexible += (studyTerm?.monthlyFlexible ?? 0) / DAYS_PER_MONTH;
      studyDays++;
    }
  }

  const upfront = studyTerm && studyTerm.start > today ? studyTerm.upfront ?? 0 : 0;
  const goals = input.goals
    .filter((g) => g.amount > 0 && (!g.by || g.by <= horizon))
    .map((g) => ({ name: g.name, amount: g.amount }));
  const goalsTotal = goals.reduce((a, g) => a + g.amount, 0);
  const buffer = Math.max(0, input.buffer);

  // In a study term the flexible spending is what we solve for, so it isn't part of the need.
  const studyFlexInNeed = earning ? studyFlexible : 0;
  const need = cents(upfront + studyFixed + studyFlexInNeed + goalsTotal + buffer);
  const spendable = cents(input.savings + income - (earning ? workFixed : 0) - need);

  const daysLeft = Math.max(1, daysBetween(today, earning ? stretchEnd : horizon));
  const weeksLeft = daysLeft / 7;
  const safeWeekly = status === "none" ? 0 : Math.max(0, Math.floor(spendable / weeksLeft));
  const shortfall = spendable < 0 ? Math.ceil(-spendable) : 0;
  const savePerPaycheque = pays.length ? Math.ceil(Math.max(0, need - input.savings) / pays.length) : 0;

  const plan: Plan = {
    status,
    today,
    studyTerm,
    workTerms,
    earnEnd,
    horizon,
    paydays: pays,
    netPerPaycheque: pays[0]?.net ?? netPerPaycheque(workTerms[0]?.pay),
    income,
    workFixed: cents(workFixed),
    study: {
      upfront,
      fixed: cents(studyFixed),
      flexible: cents(studyFlexible),
      days: studyDays,
      months: Math.round((studyDays / DAYS_PER_MONTH) * 10) / 10,
    },
    goals,
    goalsTotal,
    buffer,
    need,
    spendable,
    savePerPaycheque,
    safeWeekly,
    plannedStudyWeekly: Math.floor(((studyTerm?.monthlyFlexible ?? 0) * 12) / 52),
    weeksLeft: Math.round(weeksLeft * 10) / 10,
    shortfall,
    projection: [],
  };
  plan.projection = project(plan, input, terms);
  return plan;
}

/** Day-by-day balance if you follow the plan, sampled weekly. Used for the chart. */
function project(plan: Plan, input: PlanInput, terms: Term[]): { date: string; balance: number }[] {
  const { today, horizon, studyTerm } = plan;
  const earning = plan.status === "working" || plan.status === "before-work";
  const payByDay = new Map(plan.paydays.map((p) => [p.date, p.net]));
  const goalDay = new Map<string, number>();
  for (const g of input.goals) {
    if (g.amount <= 0 || (g.by && g.by > horizon)) continue;
    const day = g.by && g.by > today ? g.by : horizon;
    goalDay.set(day, (goalDay.get(day) ?? 0) + g.amount);
  }
  let balance = input.savings;
  const points = [{ date: today, balance: Math.round(balance) }];
  const days = Math.max(0, daysBetween(today, horizon));
  for (let i = 1; i <= days; i++) {
    const d = addDays(today, i);
    const term = termOn(terms, d);
    balance += payByDay.get(d) ?? 0;
    balance -= (term?.monthlyFixed ?? 0) / DAYS_PER_MONTH;
    if (earning && plan.earnEnd && d <= plan.earnEnd) balance -= plan.safeWeekly / 7;
    else if (earning) balance -= (studyTerm?.monthlyFlexible ?? 0) / DAYS_PER_MONTH;
    else balance -= plan.safeWeekly / 7;
    if (studyTerm && d === studyTerm.start && studyTerm.start > today) balance -= studyTerm.upfront ?? 0;
    balance -= goalDay.get(d) ?? 0;
    if (i % 7 === 0 || i === days) points.push({ date: d, balance: Math.round(balance) });
  }
  return points;
}

/** Every dollar figure the plan produced, so AI explanations can be checked against them. */
export function planFigures(plan: Plan): number[] {
  return [
    plan.savePerPaycheque,
    plan.safeWeekly,
    plan.shortfall,
    plan.income,
    plan.netPerPaycheque,
    plan.workFixed,
    plan.need,
    plan.spendable,
    plan.buffer,
    plan.goalsTotal,
    plan.plannedStudyWeekly,
    plan.study.upfront,
    plan.study.fixed,
    plan.study.flexible,
    ...plan.goals.map((g) => g.amount),
  ].map((n) => Math.round(n));
}
