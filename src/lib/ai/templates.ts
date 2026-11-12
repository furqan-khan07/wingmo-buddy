import type { MonthFacts, Subscription, WeekCheckIn, Flag } from "../insights/insights";
import { monthName } from "../dates";
import { money, moneyExact } from "../money";
import type { AffordResult } from "../planner/afford";
import type { Plan } from "../planner/plan";
import type { Tone } from "./prompts";

/**
 * Written fallbacks for when no model can run (offline, no on-device model and
 * you kept it local, or Firebase isn't configured). They only use computed
 * numbers, so they always pass the number guard.
 */

const lc = (s: string) => s.toLowerCase();

export function recapTemplate(m: MonthFacts, subs: Subscription[], flags: Flag[], tone: Tone): string {
  const top = m.categories.find((c) => c.key !== "housing" && c.key !== "unsorted") ?? m.categories[0];
  const flag = flags[0];
  const name = monthName(m.month).split(" ")[0];
  const look = flag ? `${flag.merchant}: ${lc(flag.why)}` : subs.length ? `${subs.length} subscriptions` : "";
  if (tone === "strict") {
    return `${name}${m.partial ? " so far" : ""}: ${money(m.spent)} spent.${top ? ` Biggest category: ${lc(top.label)}, ${money(top.total)}.` : ""}${look ? ` Check this: ${look}.` : ""}`;
  }
  if (tone === "roast") {
    return `${lc(name)}${m.partial ? " so far" : ""}: ${money(m.spent)} gone.${top ? ` ${lc(top.label)} is the main character at ${money(top.total)}.` : ""}${look ? ` also, ${look} 👀` : ""}`;
  }
  return `${lc(name)}${m.partial ? " so far" : ""} you've spent ${money(m.spent)}.${top ? ` biggest thing is ${lc(top.label)} at ${money(top.total)}.` : ""}${look ? ` worth a look: ${look}.` : ""}`;
}

export function checkinTemplate(w: WeekCheckIn, tone: Tone): string {
  const over = w.spent > w.planned;
  if (tone === "strict") {
    return over
      ? `You've spent ${money(w.spent)} this week against ${money(w.planned)}. Keep the rest of the week to essentials.`
      : `${money(w.spent)} spent of ${money(w.planned)}. ${money(w.left)} left for the week. Stay on it.`;
  }
  if (tone === "roast") {
    return over
      ? `${money(w.spent)} this week on a ${money(w.planned)} budget. bold strategy. groceries only till monday 😭`
      : `${money(w.spent)} of ${money(w.planned)} so far. ${money(w.left)} left, don't get cocky`;
  }
  return over
    ? `you're at ${money(w.spent)} this week, a bit past your ${money(w.planned)}. maybe cook the next couple days?`
    : `${money(w.spent)} of ${money(w.planned)} so far this week, ${money(w.left)} left. looking good`;
}

export function planTemplate(p: Plan, tone: Tone): string {
  if (p.status === "none") return "Add your next work and study terms and I'll work out the plan.";
  const study = p.studyTerm ? lc(p.studyTerm.label) : "the study term";
  const parts: string[] = [];
  if (p.savePerPaycheque) parts.push(`Set aside ${money(p.savePerPaycheque)} from each of your next ${p.paydays.length} paycheques so ${study} is covered.`);
  if (p.shortfall) parts.push(`Right now the plan is short by ${money(p.shortfall)}.`);
  else parts.push(`That leaves ${money(p.safeWeekly)} a week that's safe to spend.`);
  if (p.study.upfront) parts.push(`The biggest single cost is ${money(p.study.upfront)} in tuition and fees on day one.`);
  const text = parts.join(" ");
  return tone === "strict" ? text : lc(text);
}

export function affordTemplate(r: AffordResult, tone: Tone): string {
  const item = r.item;
  let text: string;
  switch (r.verdict) {
    case "yes":
      text = `Yes. ${moneyExact(r.price)} fits in what's left this week (${money(r.weeklyRoom)}).`;
      break;
    case "tradeoff":
      text = `You can, but it costs you: your safe weekly spend drops from ${money(r.safeWeekly)} to ${money(r.newSafeWeekly)} until the work term ends.`;
      break;
    case "not-yet":
      text = r.extraPerPaycheque
        ? `Not yet. You'd be ${money(r.gap)} short. Saving an extra ${money(r.extraPerPaycheque)} per paycheque would cover it.`
        : `Not yet. It would eat ${money(r.gap)} of the money your study term needs.`;
      break;
    default:
      text = "Add your terms in the planner first, then I can check.";
  }
  if (tone === "roast" && r.verdict === "not-yet") return `${lc(text)} the ${lc(item)} can wait 💀`;
  if (tone === "roast") return lc(text);
  return tone === "strict" ? text : lc(text);
}

export const CHAT_FALLBACK =
  "I can't reach a model right now, so I can't answer that one. Your plan, check-in and insights still work, they don't need AI.";

export const GENERAL_FALLBACK =
  "General questions need the cloud model, and it isn't reachable right now. Try again when you're online.";
