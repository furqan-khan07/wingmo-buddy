import { useCallback, useState } from "react";
import type { View } from "../App";
import { AiAnswerView } from "../components/AiAnswerView";
import { WingmoAvatar } from "../components/Logo";
import { Timeline } from "../components/Timeline";
import { useTask } from "../components/useTask";
import { Bar, Button, Heading, Panel, Thinking } from "../components/ui";
import { monthlyRecap, weeklyCheckIn } from "../lib/ai/tasks";
import { monthName, shortDate } from "../lib/dates";
import { money } from "../lib/money";
import { useApp } from "../state/app";

export function Today({ go }: { go: (v: View, draft?: string) => void }) {
  const { plan, hasPlan, planInput, today, week, pastWeeks, month, flags, subs, context, prefs, txns } = useApp();
  const [q, setQ] = useState("");

  const checkin = useTask("checkin", useCallback(() => weeklyCheckIn(context, prefs.tone), [context, prefs.tone]), hasPlan && txns.length > 0);
  const recap = useTask("recap", useCallback(() => monthlyRecap(context, prefs.tone), [context, prefs.tone]), Boolean(month));

  const next = plan.studyTerm;
  const over = week.spent > week.planned;

  return (
    <div className="space-y-8">
      <section>
        <p className="text-[14px] text-muted">{new Date(`${today}T12:00:00`).toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" })}</p>
        {hasPlan ? (
          <PlanSentence />
        ) : (
          <div className="mt-2">
            <h1 className="font-display text-[34px] font-extrabold leading-tight tracking-tight">Add your terms to get a plan.</h1>
            <p className="mt-2 text-muted">Tell Wingmo when your work and study terms are, and it'll work out what to set aside from each paycheque.</p>
            <Button className="mt-4" onClick={() => go("plan")}>
              Set up my terms
            </Button>
          </div>
        )}
        {hasPlan && (
          <div className="mt-6 max-w-3xl">
            <Timeline terms={planInput.terms} today={today} />
            <p className="mt-3 text-[14px] text-muted">
              {plan.paydays.length > 0 && <>Next payday {shortDate(plan.paydays[0].date, today)}. </>}
              {next && next.start > today && <>{next.label} starts {shortDate(next.start, today)}. </>}
              <button type="button" onClick={() => go("plan")} className="font-medium text-ink underline underline-offset-2">
                See how this is worked out
              </button>
            </p>
          </div>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <Heading aside={<span className="text-[13px] text-muted">Day {week.daysIn} of 7</span>}>This week</Heading>
          {hasPlan ? (
            <>
              <p className="num font-display text-[28px] font-bold tracking-tight">
                {money(week.spent)} <span className="text-[17px] font-semibold text-muted">of {money(week.planned)}</span>
              </p>
              <div className="mt-3">
                <Bar value={week.spent} max={Math.max(week.planned, week.spent)} marker={week.pace} tone={over ? "amber" : "jade"} />
              </div>
              <p className="mt-2 text-[13px] text-muted">
                {over
                  ? `${money(week.spent - week.planned)} over this week's safe spend.`
                  : `${money(week.left)} left. The line shows where an even pace would put you today.`}{" "}
                Bills and rent aren't counted here, they're already in the plan.
              </p>
              {pastWeeks.length > 0 && (
                <div className="mt-4">
                  <p className="text-[12px] font-medium text-muted">Past check-ins, against today's {money(week.planned)}</p>
                  <ul className="mt-1.5 space-y-1">
                    {pastWeeks.map((w) => {
                      const overBy = w.spent - week.planned;
                      return (
                        <li key={w.weekStart} className="flex items-center gap-3 text-[13px]">
                          <span className="w-24 shrink-0 text-muted">Week of {shortDate(w.weekStart, today)}</span>
                          <span className="h-1.5 flex-1 rounded-full bg-[#eceeea]">
                            <span
                              className={`block h-full rounded-full ${overBy > 0 ? "bg-amber" : "bg-jade"}`}
                              style={{ width: `${Math.min(100, (w.spent / Math.max(week.planned, ...pastWeeks.map((p) => p.spent), 1)) * 100)}%` }}
                            />
                          </span>
                          <span className="num w-28 text-right">
                            {money(w.spent)} <span className={overBy > 0 ? "text-amber" : "text-jade-deep"}>{overBy > 0 ? `+${money(overBy)}` : "under"}</span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              <div className="mt-5">
                <AiSlot task={checkin} cta="Get Wingmo's check-in" />
              </div>
            </>
          ) : (
            <p className="text-muted">Once your terms are in, this shows what you've spent this week against what's safe.</p>
          )}
        </Panel>

        <Panel>
          <Heading aside={month?.partial ? <span className="text-[13px] text-muted">So far</span> : undefined}>
            {month ? monthName(month.month) : "This month"}
          </Heading>
          {month ? (
            <>
              <p className="num font-display text-[28px] font-bold tracking-tight">
                {money(month.spent)} <span className="text-[17px] font-semibold text-muted">spent</span>
              </p>
              <ul className="mt-3 space-y-1.5">
                {month.categories.slice(0, 4).map((c) => (
                  <li key={c.key} className="flex items-center gap-3 text-[14px]">
                    <span className="w-40 shrink-0 truncate text-muted">{c.label}</span>
                    <span className="h-1.5 flex-1 rounded-full bg-[#eceeea]">
                      <span className="block h-full rounded-full bg-ink/70" style={{ width: `${(c.total / month.categories[0].total) * 100}%` }} />
                    </span>
                    <span className="num w-16 text-right">{money(c.total)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-5">
                <AiSlot task={recap} cta="Get Wingmo's recap" />
              </div>
            </>
          ) : (
            <p className="text-muted">Import a statement to see where the money goes.</p>
          )}
        </Panel>
      </div>

      {(flags.length > 0 || subs.length > 0) && (
        <Panel>
          <Heading
            aside={
              <button type="button" onClick={() => go("spending")} className="text-[13px] font-medium text-muted hover:text-ink">
                All spending
              </button>
            }
          >
            Worth a look
          </Heading>
          <ul className="divide-y divide-line">
            {flags.slice(0, 4).map((f) => (
              <li key={`${f.kind}-${f.merchant}-${f.date}`} className="flex items-start justify-between gap-4 py-2.5">
                <span>
                  <span className="font-medium">{f.merchant}</span>
                  <span className="block text-[13px] text-muted">{f.why}</span>
                </span>
                <span className="num shrink-0 text-[14px]">{money(f.amount)}</span>
              </li>
            ))}
            {subs.length > 0 && (
              <li className="flex items-start justify-between gap-4 py-2.5">
                <span>
                  <span className="font-medium">{subs.length} subscriptions</span>
                  <span className="block text-[13px] text-muted">{subs.map((s) => s.merchant).join(", ")}</span>
                </span>
                <span className="num shrink-0 text-[14px]">{money(subs.reduce((a, s) => a + s.monthly, 0))}/mo</span>
              </li>
            )}
          </ul>
        </Panel>
      )}

      <form
        className="flex items-center gap-3 rounded-full border border-line bg-paper p-1.5 pl-2"
        onSubmit={(e) => {
          e.preventDefault();
          go("ask", q);
        }}
      >
        <WingmoAvatar />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ask Wingmo, like “can I afford a $60 concert this week?”"
          className="h-10 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          aria-label="Ask Wingmo"
        />
        <Button type="submit">Ask</Button>
      </form>
      {txns.length > 0 && month && month.categories.some((c) => c.key === "unsorted") && (
        <p className="text-[13px] text-muted">
          Some purchases aren't sorted into a category yet.{" "}
          <button type="button" className="font-medium text-ink underline underline-offset-2" onClick={() => go("spending")}>
            Sort them
          </button>
        </p>
      )}
    </div>
  );
}

function PlanSentence() {
  const { plan } = useApp();
  if (plan.status === "none") {
    return <h1 className="mt-2 font-display text-[34px] font-extrabold tracking-tight">Your terms are all in the past. Add the next ones.</h1>;
  }
  const studying = plan.status === "studying";
  return (
    <h1 className="num mt-2 max-w-[24ch] font-display text-[34px] font-extrabold leading-[1.08] tracking-[-0.02em] sm:text-[44px]">
      {studying ? (
        <>
          No paycheques this term. Up to {money(plan.safeWeekly)} a week keeps you covered until {shortDate(plan.horizon, plan.today)}.
        </>
      ) : plan.shortfall > 0 ? (
        <>
          Your plan is {money(plan.shortfall)} short. Every paycheque left needs to go to the study term.
        </>
      ) : (
        <>
          Put {money(plan.savePerPaycheque)} aside from each of your next {plan.paydays.length} paycheques. Up to {money(plan.safeWeekly)} a week is safe to
          spend.
        </>
      )}
    </h1>
  );
}

function AiSlot({ task, cta }: { task: ReturnType<typeof useTask>; cta: string }) {
  if (task.result) return <AiAnswerView answer={task.result.answer} allowed={task.result.allowed} />;
  if (task.loading) return <Thinking label="Wingmo is thinking" />;
  return (
    <Button variant="line" size="sm" onClick={task.run}>
      {cta}
    </Button>
  );
}
