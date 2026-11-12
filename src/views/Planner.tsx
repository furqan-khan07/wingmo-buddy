import { useCallback } from "react";
import { AiAnswerView } from "../components/AiAnswerView";
import { ProjectionChart } from "../components/ProjectionChart";
import { Timeline } from "../components/Timeline";
import { useTask } from "../components/useTask";
import { Button, Field, Heading, MoneyInput, Panel, Segmented, TextInput, Thinking } from "../components/ui";
import { explainPlan } from "../lib/ai/tasks";
import { addDays, seasonOf, shortDate } from "../lib/dates";
import { monthlyAverages } from "../lib/insights/insights";
import { money, moneyExact } from "../lib/money";
import { netPerPaycheque, type Goal, type PayFrequency, type PlanInput, type Term } from "../lib/planner/plan";
import { useApp } from "../state/app";

const uid = () => Math.random().toString(36).slice(2, 9);

export function Planner() {
  const { planInput, setPlan, plan, today, txns, context, prefs } = useApp();
  const update = (p: Partial<PlanInput>) => setPlan({ ...planInput, ...p });
  const setTerm = (id: string, t: Partial<Term>) => update({ terms: planInput.terms.map((x) => (x.id === id ? { ...x, ...t } : x)) });
  const explain = useTask("plan", useCallback(() => explainPlan(context, prefs.tone), [context, prefs.tone]), plan.status !== "none");

  const addTerm = (kind: Term["kind"]) => {
    const last = [...planInput.terms].sort((a, b) => a.end.localeCompare(b.end)).at(-1);
    const start = last ? addDays(last.end, 3) : today;
    const end = addDays(start, 16 * 7 - 3);
    const term: Term =
      kind === "work"
        ? {
            id: uid(),
            kind,
            label: `${seasonOf(addDays(start, 56))} co-op term`,
            start,
            end,
            monthlyFixed: 1000,
            pay: { mode: "hourly", hourly: 25, hoursPerWeek: 37.5, takeHomePct: 78, frequency: "biweekly", firstPayday: addDays(start, 11) },
          }
        : { id: uid(), kind, label: `${seasonOf(addDays(start, 56))} study term`, start, end, monthlyFixed: 900, upfront: 4000, monthlyFlexible: 400 };
    update({ terms: [...planInput.terms, term] });
  };

  const fillFromStatements = () => {
    const avg = monthlyAverages(txns);
    update({
      terms: planInput.terms.map((t) =>
        t.kind === "work" ? { ...t, monthlyFixed: avg.fixed } : { ...t, monthlyFixed: avg.fixed, monthlyFlexible: Math.round(avg.flexible * 0.6) },
      ),
    });
  };

  const sorted = [...planInput.terms].sort((a, b) => a.start.localeCompare(b.start));
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[34px] font-extrabold tracking-tight">Co-op planner</h1>
        <p className="max-w-[64ch] text-muted">
          Your terms, your pay and what the study term costs. Everything below is computed by code on your device and updates as you type.
        </p>
      </div>

      {sorted.length > 0 && (
        <div className="max-w-4xl">
          <Timeline terms={sorted} today={today} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.05fr]">
        <div className="space-y-5">
          <Panel>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Saved right now" hint="Chequing plus savings, minus anything already owed on cards.">
                <MoneyInput value={planInput.savings} onChange={(savings) => update({ savings })} />
              </Field>
              <Field label="Keep as a buffer" hint="Still there when the study term ends.">
                <MoneyInput value={planInput.buffer} onChange={(buffer) => update({ buffer })} />
              </Field>
            </div>
          </Panel>

          {sorted.map((t) => (
            <TermEditor key={t.id} term={t} onChange={(p) => setTerm(t.id, p)} onRemove={() => update({ terms: planInput.terms.filter((x) => x.id !== t.id) })} />
          ))}

          <div className="flex flex-wrap gap-2">
            <Button variant="line" size="sm" onClick={() => addTerm("work")}>
              Add a work term
            </Button>
            <Button variant="line" size="sm" onClick={() => addTerm("study")}>
              Add a study term
            </Button>
            {txns.length > 0 && planInput.terms.length > 0 && (
              <Button variant="quiet" size="sm" onClick={fillFromStatements} title="Uses your average monthly bills and spending from your statements">
                Fill bills from my statements
              </Button>
            )}
          </div>

          <GoalsEditor goals={planInput.goals} onChange={(goals) => update({ goals })} />
        </div>

        <div className="space-y-5 lg:sticky lg:top-20 lg:self-start">
          <Panel>
            {plan.status === "none" ? (
              <p className="text-muted">Add a work term and the study term after it, and the plan shows up here.</p>
            ) : (
              <>
                <div className="grid gap-5 sm:grid-cols-2">
                  {plan.paydays.length > 0 && (
                    <Big label="Set aside from each paycheque" value={money(plan.savePerPaycheque)} sub={`${plan.paydays.length} paydays left`} />
                  )}
                  <Big
                    label={plan.shortfall ? "Short by" : "Safe to spend each week"}
                    value={money(plan.shortfall || plan.safeWeekly)}
                    sub={plan.shortfall ? "Even with no spending at all" : `For the next ${plan.weeksLeft} weeks`}
                    warn={plan.shortfall > 0}
                  />
                </div>
                <div className="mt-5">
                  <ProjectionChart plan={plan} />
                </div>
              </>
            )}
          </Panel>

          {plan.status !== "none" && (
            <Panel>
              <Heading>How this is worked out</Heading>
              <Breakdown />
              <div className="mt-5 border-t border-line pt-4">
                {explain.result ? (
                  <AiAnswerView answer={explain.result.answer} allowed={explain.result.allowed} />
                ) : explain.loading ? (
                  <Thinking label="Wingmo is thinking" />
                ) : (
                  <Button variant="line" size="sm" onClick={explain.run}>
                    Explain it in plain words
                  </Button>
                )}
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function Big({ label, value, sub, warn }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div>
      <p className="text-[13px] font-medium text-muted">{label}</p>
      <p className={`num font-display text-[40px] font-extrabold leading-tight tracking-tight ${warn ? "text-amber" : ""}`}>{value}</p>
      <p className="text-[13px] text-muted">{sub}</p>
    </div>
  );
}

function Breakdown() {
  const { plan, planInput, today } = useApp();
  const earning = plan.status === "working" || plan.status === "before-work";
  const Row = ({ sign, label, value, strong }: { sign: string; label: string; value: number; strong?: boolean }) => (
    <li className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? "font-semibold" : ""}`}>
      <span>
        <span className="num inline-block w-4 text-faint">{sign}</span>
        {label}
      </span>
      <span className="num">{money(value)}</span>
    </li>
  );
  return (
    <div className="text-[14px]">
      <ul className="divide-y divide-line/70">
        <Row sign="" label="Saved right now" value={planInput.savings} />
        {plan.paydays.length > 0 && (
          <Row sign="+" label={`${plan.paydays.length} paycheques left × ${moneyExact(plan.netPerPaycheque)}`} value={plan.income} />
        )}
        {earning && plan.earnEnd && <Row sign="−" label={`Bills until ${shortDate(plan.earnEnd, today)}`} value={plan.workFixed} />}
        <Row sign="−" label={plan.studyTerm ? `${plan.studyTerm.label} needs` : "Goals and buffer"} value={plan.need} />
        <Row sign="=" label={plan.spendable >= 0 ? "Left for day-to-day spending" : "Short by"} value={Math.abs(plan.spendable)} strong />
      </ul>
      {plan.studyTerm && (
        <div className="mt-3 rounded-2xl bg-slate-wash/50 p-3.5 text-[13px]">
          <p className="mb-1.5 font-medium text-slate">
            What {plan.studyTerm.label.toLowerCase()} needs ({plan.study.months} months{earning ? ", counting the gap after work" : " left"})
          </p>
          <ul className="space-y-0.5 text-muted">
            {plan.study.upfront > 0 && <Line label="Tuition, fees and books on day one" value={plan.study.upfront} />}
            <Line label="Bills" value={plan.study.fixed} />
            {earning && <Line label="Planned day-to-day spending" value={plan.study.flexible} />}
            {plan.goals.map((g) => (
              <Line key={g.name} label={`Goal: ${g.name}`} value={g.amount} />
            ))}
            {plan.buffer > 0 && <Line label="Buffer left at the end" value={plan.buffer} />}
          </ul>
        </div>
      )}
      <p className="mt-3 text-[12px] text-faint">
        {earning
          ? `Per paycheque = (what the study term needs − what you've saved) ÷ paydays left, rounded up. Weekly = what's left ÷ ${plan.weeksLeft} weeks of work term, rounded down.`
          : `Weekly = what's left after bills, goals and the buffer ÷ ${plan.weeksLeft} weeks, rounded down.`}{" "}
        Today's paycheque is assumed to be in your balance already.
      </p>
    </div>
  );
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <li className="flex justify-between gap-3">
      <span>{label}</span>
      <span className="num">{money(value)}</span>
    </li>
  );
}

const FREQ: { id: PayFrequency; label: string }[] = [
  { id: "weekly", label: "Weekly" },
  { id: "biweekly", label: "Every 2 weeks" },
  { id: "semimonthly", label: "Twice a month" },
  { id: "monthly", label: "Monthly" },
];

function TermEditor({ term, onChange, onRemove }: { term: Term; onChange: (t: Partial<Term>) => void; onRemove: () => void }) {
  const work = term.kind === "work";
  const pay = term.pay ?? { mode: "hourly" as const, frequency: "biweekly" as const };
  const setPay = (p: Partial<NonNullable<Term["pay"]>>) => onChange({ pay: { ...pay, ...p } });
  return (
    <Panel className={`border-l-4 ${work ? "border-l-jade" : "border-l-slate"}`}>
      <div className="flex items-center justify-between gap-3">
        <TextInput
          value={term.label}
          onChange={(e) => onChange({ label: e.target.value })}
          className="h-9 max-w-xs border-transparent bg-transparent px-0 font-display text-[18px] font-bold focus:border-line focus:px-2"
          aria-label="Term name"
        />
        <div className="flex items-center gap-2">
          <Segmented<Term["kind"]>
            label="Term type"
            value={term.kind}
            onChange={(kind) =>
              onChange(
                kind === "work"
                  ? { kind, pay: term.pay ?? { mode: "hourly", hourly: 25, hoursPerWeek: 37.5, takeHomePct: 78, frequency: "biweekly" } }
                  : { kind, upfront: term.upfront ?? 4000, monthlyFlexible: term.monthlyFlexible ?? 400 },
              )
            }
            options={[
              { id: "work", label: "Work" },
              { id: "study", label: "Study" },
            ]}
          />
          <Button variant="quiet" size="sm" onClick={onRemove} aria-label={`Remove ${term.label}`}>
            Remove
          </Button>
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Field label="Starts">
          <TextInput type="date" value={term.start} onChange={(e) => onChange({ start: e.target.value })} />
        </Field>
        <Field label="Ends">
          <TextInput type="date" value={term.end} onChange={(e) => onChange({ end: e.target.value })} />
        </Field>
        <Field label="Bills per month" hint="Rent, phone, insurance">
          <MoneyInput value={term.monthlyFixed} onChange={(monthlyFixed) => onChange({ monthlyFixed })} />
        </Field>
      </div>
      {work ? (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Segmented
              label="How you enter pay"
              value={pay.mode}
              onChange={(mode) => setPay({ mode })}
              options={[
                { id: "hourly", label: "Hourly rate" },
                { id: "net", label: "Take-home pay" },
              ]}
            />
            <select
              value={pay.frequency}
              onChange={(e) => setPay({ frequency: e.target.value as PayFrequency })}
              className="h-8 rounded-full border border-line bg-paper px-3 text-[13px]"
              aria-label="Pay frequency"
            >
              {FREQ.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          {pay.mode === "hourly" ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Hourly rate">
                <MoneyInput value={pay.hourly ?? 0} step={0.5} onChange={(hourly) => setPay({ hourly })} />
              </Field>
              <Field label="Hours a week">
                <MoneyInput prefix="" value={pay.hoursPerWeek ?? 0} step={0.5} onChange={(hoursPerWeek) => setPay({ hoursPerWeek })} />
              </Field>
              <Field label="Take-home %" hint="After tax, CPP and EI. Check a paystub.">
                <MoneyInput prefix="" value={pay.takeHomePct ?? 0} onChange={(takeHomePct) => setPay({ takeHomePct: Math.min(100, takeHomePct) })} />
              </Field>
            </div>
          ) : (
            <Field label="Take-home per paycheque" hint="What actually lands in your account.">
              <MoneyInput value={pay.netPerPaycheque ?? 0} step={0.01} onChange={(netPerPaycheque) => setPay({ netPerPaycheque })} />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            {(pay.frequency === "weekly" || pay.frequency === "biweekly") && (
              <Field label="First payday">
                <TextInput type="date" value={pay.firstPayday ?? ""} onChange={(e) => setPay({ firstPayday: e.target.value })} />
              </Field>
            )}
            <p className="self-end pb-2 text-[13px] text-muted sm:col-span-2">
              About <span className="num font-medium text-ink">{moneyExact(netPerPaycheque(pay))}</span> per paycheque.
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Due on day one" hint="Tuition, fees, books">
            <MoneyInput value={term.upfront ?? 0} onChange={(upfront) => onChange({ upfront })} />
          </Field>
          <Field label="Day-to-day spending per month" hint="Food, fun, everything that isn't a bill">
            <MoneyInput value={term.monthlyFlexible ?? 0} onChange={(monthlyFlexible) => onChange({ monthlyFlexible })} />
          </Field>
        </div>
      )}
    </Panel>
  );
}

function GoalsEditor({ goals, onChange }: { goals: Goal[]; onChange: (g: Goal[]) => void }) {
  const set = (id: string, p: Partial<Goal>) => onChange(goals.map((g) => (g.id === id ? { ...g, ...p } : g)));
  return (
    <Panel>
      <Heading
        aside={
          <Button variant="quiet" size="sm" onClick={() => onChange([...goals, { id: uid(), name: "New goal", amount: 200 }])}>
            Add a goal
          </Button>
        }
      >
        Goals
      </Heading>
      {goals.length === 0 ? (
        <p className="text-[14px] text-muted">A trip, a laptop, a deposit. Goals due before the study term ends are saved for in the plan.</p>
      ) : (
        <ul className="space-y-3">
          {goals.map((g) => (
            <li key={g.id} className="grid grid-cols-[1fr_110px] gap-2 sm:grid-cols-[1fr_120px_150px_auto]">
              <TextInput value={g.name} onChange={(e) => set(g.id, { name: e.target.value })} aria-label="Goal name" />
              <MoneyInput value={g.amount} onChange={(amount) => set(g.id, { amount })} aria-label="Goal amount" />
              <TextInput type="date" value={g.by ?? ""} onChange={(e) => set(g.id, { by: e.target.value || undefined })} aria-label="Needed by" />
              <Button variant="quiet" size="sm" onClick={() => onChange(goals.filter((x) => x.id !== g.id))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
