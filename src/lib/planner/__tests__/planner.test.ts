import { describe, expect, it } from "vitest";
import { canAfford } from "../afford";
import { computePlan, netPerPaycheque, paydays, planFigures, type PlanInput, type Term } from "../plan";

/**
 * A simple, hand-checkable plan:
 * work term Jan 1 – Apr 30 paying $2,000 net every two weeks from Jan 9,
 * $1,000/month bills while working, then a study term May 1 – Aug 31 with
 * $5,000 tuition up front, $900/month bills and $400/month planned spending.
 */
const work: Term = {
  id: "w",
  kind: "work",
  label: "Winter co-op",
  start: "2027-01-01",
  end: "2027-04-30",
  monthlyFixed: 1000,
  pay: { mode: "net", netPerPaycheque: 2000, frequency: "biweekly", firstPayday: "2027-01-09" },
};
const study: Term = {
  id: "s",
  kind: "study",
  label: "Spring study term",
  start: "2027-05-01",
  end: "2027-08-31",
  monthlyFixed: 900,
  upfront: 5000,
  monthlyFlexible: 400,
};
const base: PlanInput = { savings: 1000, buffer: 500, terms: [work, study], goals: [] };

describe("pay", () => {
  it("turns hourly pay into take-home per paycheque", () => {
    // $30 × 40 h × 2 weeks = $2,400 gross, 80% take-home
    expect(netPerPaycheque({ mode: "hourly", hourly: 30, hoursPerWeek: 40, takeHomePct: 80, frequency: "biweekly" })).toBe(1920);
    expect(netPerPaycheque({ mode: "net", netPerPaycheque: 1500.555, frequency: "biweekly" })).toBe(1500.56);
    expect(netPerPaycheque(undefined)).toBe(0);
  });

  it("lists biweekly paydays inside the term, after today only", () => {
    const all = paydays(work, "2026-12-31");
    expect(all[0]).toBe("2027-01-09");
    expect(all).toHaveLength(8); // Jan 9 … Apr 17
    expect(all.at(-1)).toBe("2027-04-17");
    expect(paydays(work, "2027-01-09")[0]).toBe("2027-01-23"); // today's pay is assumed to be in your balance already
  });

  it("handles semimonthly and monthly pay", () => {
    const semi = paydays({ ...work, pay: { mode: "net", netPerPaycheque: 1, frequency: "semimonthly" } }, "2026-12-31");
    expect(semi.slice(0, 3)).toEqual(["2027-01-15", "2027-01-31", "2027-02-15"]);
    expect(semi).toHaveLength(8);
    const monthly = paydays({ ...work, pay: { mode: "net", netPerPaycheque: 1, frequency: "monthly" } }, "2026-12-31");
    expect(monthly).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });
});

describe("working: saving for the next study term", () => {
  const plan = computePlan(base, "2027-03-31");

  it("knows where you are", () => {
    expect(plan.status).toBe("working");
    expect(plan.studyTerm?.id).toBe("s");
    expect(plan.paydays.map((p) => p.date)).toEqual(["2027-04-03", "2027-04-17"]);
    expect(plan.income).toBe(4000);
  });

  it("adds up what the study term needs", () => {
    // 123 study days (May 1 – Aug 31) at $900 + $400 a month
    expect(plan.study.days).toBe(123);
    expect(plan.study.upfront).toBe(5000);
    expect(plan.study.fixed).toBeCloseTo((900 * 123) / (365.25 / 12), 1);
    expect(plan.need).toBeCloseTo(5000 + (1300 * 123) / (365.25 / 12) + 500, 1);
  });

  it("splits what's missing evenly over the paycheques left, rounded up", () => {
    expect(plan.savePerPaycheque).toBe(Math.ceil((plan.need - 1000) / 2));
  });

  it("is short when two paycheques can't cover it, and says by how much", () => {
    const expected = 1000 + 4000 - (1000 * 30) / (365.25 / 12) - plan.need;
    expect(plan.spendable).toBeCloseTo(expected, 1);
    expect(plan.shortfall).toBe(Math.ceil(-expected));
    expect(plan.safeWeekly).toBe(0);
  });

  it("gives a weekly number when there's enough", () => {
    const rich = computePlan({ ...base, savings: 9000 }, "2027-03-31");
    expect(rich.shortfall).toBe(0);
    expect(rich.savePerPaycheque).toBe(Math.ceil((rich.need - 9000) / 2));
    expect(rich.safeWeekly).toBe(Math.floor(rich.spendable / (30 / 7)));
  });

  it("never rounds in your favour", () => {
    const rich = computePlan({ ...base, savings: 9000 }, "2027-03-31");
    expect(rich.safeWeekly * (30 / 7)).toBeLessThanOrEqual(rich.spendable);
    expect(rich.savePerPaycheque * 2).toBeGreaterThanOrEqual(rich.need - 9000);
  });

  it("follows the plan to exactly the buffer by the end of the study term", () => {
    const rich = computePlan({ ...base, savings: 9000 }, "2027-03-31");
    const end = rich.projection.at(-1)!;
    expect(end.date).toBe("2027-08-31");
    expect(Math.abs(end.balance - 500)).toBeLessThan(10); // only the round-down slack is left over
  });

  it("counts goals due before the study term ends, and skips later ones", () => {
    const withGoals = computePlan(
      {
        ...base,
        goals: [
          { id: "a", name: "Laptop", amount: 1200, by: "2027-06-01" },
          { id: "b", name: "Car", amount: 9000, by: "2028-01-01" },
        ],
      },
      "2027-03-31",
    );
    expect(withGoals.goals.map((g) => g.name)).toEqual(["Laptop"]);
    expect(withGoals.need - plan.need).toBeCloseTo(1200, 5);
  });
});

describe("before a work term starts", () => {
  it("counts every payday of the coming term", () => {
    const plan = computePlan(base, "2026-12-15");
    expect(plan.status).toBe("before-work");
    expect(plan.paydays).toHaveLength(8);
    expect(plan.income).toBe(16000);
  });
});

describe("studying: living off savings", () => {
  it("spreads what's left over the weeks left", () => {
    const plan = computePlan({ ...base, savings: 4000 }, "2027-07-02");
    expect(plan.status).toBe("studying");
    expect(plan.paydays).toHaveLength(0);
    expect(plan.study.upfront).toBe(0); // already paid
    const days = 60; // Jul 3 … Aug 31
    const fixed = (900 * days) / (365.25 / 12);
    expect(plan.spendable).toBeCloseTo(4000 - fixed - 500, 1);
    expect(plan.safeWeekly).toBe(Math.floor((4000 - fixed - 500) / (days / 7)));
  });

  it("includes tuition when the study term hasn't started yet and there's no work before it", () => {
    const plan = computePlan({ ...base, terms: [study], savings: 12000 }, "2027-04-15");
    expect(plan.status).toBe("studying");
    expect(plan.study.upfront).toBe(5000);
  });
});

describe("no plan yet", () => {
  it("returns a calm empty state", () => {
    const plan = computePlan({ savings: 100, buffer: 0, terms: [], goals: [] }, "2027-01-01");
    expect(plan.status).toBe("none");
    expect(plan.safeWeekly).toBe(0);
    expect(plan.savePerPaycheque).toBe(0);
  });
});

describe("can I afford it?", () => {
  const plan = computePlan({ ...base, savings: 9000 }, "2027-03-31"); // safe weekly is positive here

  it("says yes when it fits in this week's room", () => {
    const r = canAfford(plan, { item: "concert", price: 40, kind: "once", spentThisWeek: 0 });
    expect(r.verdict).toBe("yes");
    expect(r.weeklyRoom).toBe(plan.safeWeekly);
  });

  it("shows the trade-off when it fits the plan but not the week", () => {
    const price = plan.safeWeekly + 100;
    const r = canAfford(plan, { item: "headphones", price, kind: "once", spentThisWeek: 0 });
    expect(r.verdict).toBe("tradeoff");
    expect(r.newSafeWeekly).toBe(Math.floor((plan.spendable - price) / plan.weeksLeft));
    expect(r.weeklyCut).toBe(plan.safeWeekly - r.newSafeWeekly);
  });

  it("says not yet when it doesn't fit, with the extra per paycheque that would fix it", () => {
    const r = canAfford(plan, { item: "trip", price: plan.spendable + 300, kind: "once", spentThisWeek: 0 });
    expect(r.verdict).toBe("not-yet");
    expect(r.gap).toBe(300);
    expect(r.extraPerPaycheque).toBe(150);
  });

  it("prices monthly things over the rest of the plan", () => {
    const r = canAfford(plan, { item: "gym", price: 30, kind: "monthly", spentThisWeek: 0 });
    expect(r.months).toBeCloseTo(5.0, 0);
    expect(r.cost).toBeCloseTo(30 * r.months, 2);
  });

  it("is honest when the plan is already short", () => {
    const short = computePlan(base, "2027-03-31");
    const r = canAfford(short, { item: "coffee", price: 5, kind: "once", spentThisWeek: 0 });
    expect(r.verdict).toBe("not-yet");
    expect(r.gap).toBe(Math.ceil(short.shortfall + 5));
  });

  it("exposes its figures for the number guard", () => {
    expect(planFigures(plan)).toContain(plan.safeWeekly);
  });
});
