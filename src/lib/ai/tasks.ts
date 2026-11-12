import { coarse, money, moneyExact } from "../money";
import { affordFigures, type AffordResult } from "../planner/afford";
import { contextFigures, fullContext, redactText, redactedContext, type MoneyContext } from "../privacy/redact";
import { TASKS, generalSystem, privateSystem, type Tone } from "./prompts";
import { runGeneral, runPrivate, type AiAnswer } from "./router";
import { CHAT_FALLBACK, GENERAL_FALLBACK, affordTemplate, checkinTemplate, planTemplate, recapTemplate } from "./templates";

/**
 * The app's AI features, each built the same way: computed facts in, a full
 * prompt for the device, a redacted prompt for the cloud, and a written
 * fallback that needs no model at all.
 */

export const KEPT_ON_DEVICE = ["Merchant names", "Exact amounts", "Dates", "People's names", "Account details", "Your statements"];

export type TaskResult = { answer: AiAnswer; allowed: number[] };

export async function monthlyRecap(ctx: MoneyContext, tone: Tone): Promise<TaskResult> {
  const c: MoneyContext = { month: ctx.month, subs: ctx.subs, flags: ctx.flags };
  const answer = await runPrivate({
    task: "recap",
    label: "Monthly recap",
    system: privateSystem(tone, "2 or 3 short sentences"),
    full: TASKS.recap(fullContext(c)),
    redacted: TASKS.recap(redactedContext(c)),
    kept: KEPT_ON_DEVICE,
    fallback: () => recapTemplate(ctx.month!, ctx.subs, ctx.flags ?? [], tone),
  });
  return { answer, allowed: contextFigures(c) };
}

export async function weeklyCheckIn(ctx: MoneyContext, tone: Tone): Promise<TaskResult> {
  const c: MoneyContext = { plan: ctx.plan, week: ctx.week, subs: [] };
  const answer = await runPrivate({
    task: "checkin",
    label: "Weekly check-in",
    system: privateSystem(tone, "1 or 2 short sentences"),
    full: TASKS.checkin(fullContext(c)),
    redacted: TASKS.checkin(redactedContext(c)),
    kept: KEPT_ON_DEVICE,
    fallback: () => checkinTemplate(ctx.week!, tone),
  });
  return { answer, allowed: contextFigures(c) };
}

export async function explainPlan(ctx: MoneyContext, tone: Tone): Promise<TaskResult> {
  const c: MoneyContext = { plan: ctx.plan, subs: [] };
  const answer = await runPrivate({
    task: "plan",
    label: "Explain my plan",
    system: privateSystem(tone, "3 short sentences"),
    full: TASKS.plan(fullContext(c)),
    redacted: TASKS.plan(redactedContext(c)),
    kept: [...KEPT_ON_DEVICE.slice(0, 5), "Term dates"],
    fallback: () => planTemplate(ctx.plan!, tone),
  });
  return { answer, allowed: contextFigures(c) };
}

const VERDICT_WORDS: Record<AffordResult["verdict"], string> = {
  yes: "YES, it fits this week",
  tradeoff: "YES, BUT it lowers the weekly safe-to-spend",
  "not-yet": "NOT YET, it doesn't fit the plan",
  "no-plan": "NO PLAN YET",
};

function affordFacts(r: AffordResult, exact: boolean): string {
  const m = (n: number) => (exact ? money(n) : `about ${money(coarse(n))}`);
  const lines = [
    `Item: ${r.item}, ${exact ? moneyExact(r.price) : m(r.price)}${r.kind === "monthly" ? ` a month (${m(r.cost)} over the rest of the plan)` : ""}.`,
    `Safe to spend per week: ${m(r.safeWeekly)}. Left this week: ${m(r.weeklyRoom)}.`,
  ];
  if (r.verdict === "tradeoff") lines.push(`If bought: safe to spend per week becomes ${m(r.newSafeWeekly)}, which is ${m(r.weeklyCut)} less each week.`);
  if (r.verdict === "not-yet") {
    lines.push(`Short by ${m(r.gap)}.${r.extraPerPaycheque ? ` Saving ${m(r.extraPerPaycheque)} more per paycheque would cover it.` : ""}`);
  }
  return lines.join("\n");
}

export async function explainAfford(
  ctx: MoneyContext,
  r: AffordResult,
  tone: Tone,
  sensitive: { merchants: string[]; people: string[] },
): Promise<TaskResult> {
  const c: MoneyContext = { plan: ctx.plan, subs: [] };
  const safeItem = { ...r, item: redactText(r.item, sensitive) };
  const answer = await runPrivate({
    task: "afford",
    label: `Can I afford ${r.item}?`,
    system: privateSystem(tone, "2 short sentences"),
    full: TASKS.afford(`${affordFacts(r, true)}\n${fullContext(c)}`, VERDICT_WORDS[r.verdict]),
    redacted: TASKS.afford(`${affordFacts(safeItem, false)}\n${redactedContext(c)}`, VERDICT_WORDS[r.verdict]),
    kept: KEPT_ON_DEVICE,
    fallback: () => affordTemplate(r, tone),
  });
  return { answer, allowed: [...affordFigures(r), ...contextFigures(c)] };
}

export type ChatTurn = { role: "you" | "wingmo"; text: string };

export async function askPrivate(
  ctx: MoneyContext,
  question: string,
  history: ChatTurn[],
  tone: Tone,
  sensitive: { merchants: string[]; people: string[] },
): Promise<TaskResult> {
  // Gemini Nano is single-turn, so the last few messages ride along in the prompt (on the device only).
  const recent = history
    .slice(-4)
    .map((t) => `${t.role === "you" ? "Them" : "You"}: ${t.text}`)
    .join("\n");
  const answer = await runPrivate({
    task: "chat",
    label: question.length > 60 ? `${question.slice(0, 57)}…` : question,
    system: privateSystem(tone, "at most 4 short sentences"),
    full: TASKS.chat(fullContext(ctx), recent, question),
    redacted: TASKS.chat(redactedContext(ctx), "", redactText(question, sensitive)),
    kept: KEPT_ON_DEVICE,
    fallback: () => CHAT_FALLBACK,
  });
  return { answer, allowed: contextFigures(ctx) };
}

export async function askGeneral(question: string, tone: Tone, sensitive: { merchants: string[]; people: string[] }): Promise<TaskResult> {
  const answer = await runGeneral({
    label: question.length > 60 ? `${question.slice(0, 57)}…` : question,
    system: generalSystem(tone),
    prompt: redactText(question, sensitive),
    fallback: () => GENERAL_FALLBACK,
  });
  return { answer, allowed: [] };
}
