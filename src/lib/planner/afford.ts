import { DAYS_PER_MONTH, daysBetween } from "../dates";
import { cents } from "../money";
import type { Plan } from "./plan";

/**
 * "Can I afford X?" Answered by code, against the plan. The model only gets
 * the verdict and these numbers, and explains them in your chosen tone.
 */

export type AffordInput = {
  item: string;
  price: number;
  kind: "once" | "monthly";
  /** Flexible spending so far this week (from your transactions). */
  spentThisWeek: number;
};

export type Verdict = "yes" | "tradeoff" | "not-yet" | "no-plan";

export type AffordResult = {
  verdict: Verdict;
  item: string;
  price: number;
  kind: "once" | "monthly";
  /** What it costs over the rest of the plan (price × months for monthly things). */
  cost: number;
  months: number;
  /** Safe-to-spend left this week before buying it. */
  weeklyRoom: number;
  safeWeekly: number;
  /** If you buy it anyway: the new weekly number and how much lower it is. */
  newSafeWeekly: number;
  weeklyCut: number;
  /** How much you're short, and the extra per paycheque that would close it. */
  gap: number;
  extraPerPaycheque: number;
  paydaysLeft: number;
};

export function canAfford(plan: Plan, input: AffordInput): AffordResult {
  const price = cents(Math.max(0, input.price));
  const months =
    input.kind === "monthly" ? Math.max(1, Math.round((daysBetween(plan.today, plan.horizon) / DAYS_PER_MONTH) * 10) / 10) : 0;
  const cost = input.kind === "monthly" ? cents(price * months) : price;
  const weeklyRoom = Math.max(0, Math.floor(plan.safeWeekly - input.spentThisWeek));
  const cushion = Math.max(0, plan.spendable);
  const base = {
    item: input.item.trim() || "it",
    price,
    kind: input.kind,
    cost,
    months,
    weeklyRoom,
    safeWeekly: plan.safeWeekly,
    newSafeWeekly: plan.safeWeekly,
    weeklyCut: 0,
    gap: 0,
    extraPerPaycheque: 0,
    paydaysLeft: plan.paydays.length,
  };

  if (plan.status === "none") return { ...base, verdict: "no-plan" };

  if (plan.shortfall > 0) {
    const gap = Math.ceil(plan.shortfall + cost);
    return {
      ...base,
      verdict: "not-yet",
      newSafeWeekly: 0,
      weeklyCut: plan.safeWeekly,
      gap,
      extraPerPaycheque: plan.paydays.length ? Math.ceil(gap / plan.paydays.length) : 0,
    };
  }

  if (input.kind === "once" && price <= weeklyRoom) return { ...base, verdict: "yes" };

  if (cost <= cushion) {
    const newSafeWeekly = Math.max(0, Math.floor((cushion - cost) / plan.weeksLeft));
    return { ...base, verdict: "tradeoff", newSafeWeekly, weeklyCut: plan.safeWeekly - newSafeWeekly };
  }

  const gap = Math.ceil(cost - cushion);
  return {
    ...base,
    verdict: "not-yet",
    newSafeWeekly: 0,
    weeklyCut: plan.safeWeekly,
    gap,
    extraPerPaycheque: plan.paydays.length ? Math.ceil(gap / plan.paydays.length) : 0,
  };
}

export function affordFigures(r: AffordResult): number[] {
  return [r.price, r.cost, r.weeklyRoom, r.safeWeekly, r.newSafeWeekly, r.weeklyCut, r.gap, r.extraPerPaycheque].map((n) =>
    Math.round(n),
  );
}
