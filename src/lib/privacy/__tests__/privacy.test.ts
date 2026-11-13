import { describe, expect, it } from "vitest";
import { findFlags, findOverlaps, findSubscriptions, monthFacts, weekCheckIn } from "../../insights/insights";
import { computePlan } from "../../planner/plan";
import { generateSample } from "../../statements/sample";
import { importCsv, mergeTxns, type Txn } from "../../statements/transactions";
import { classifyQuestion } from "../classify";
import { checkFigures } from "../guard";
import { contextFigures, fullContext, peopleIn, redactText, redactedContext } from "../redact";

const today = "2026-11-11";
const sample = generateSample(today);
let txns: Txn[] = [];
for (const f of sample.files) {
  const r = importCsv(f.text, f.name);
  if (r.ok) txns = mergeTxns(txns, r.txns);
}
const plan = computePlan(sample.plan, today);
const subs = findSubscriptions(txns, today);
const ctx = {
  plan,
  week: weekCheckIn(txns, today, plan.safeWeekly),
  month: monthFacts(txns, "2026-11", today),
  subs,
  flags: findFlags(txns, subs, today),
};
const merchants = [...new Set(txns.map((t) => t.merchant))];

describe("tagging questions private or general", () => {
  const tag = (q: string) => classifyQuestion(q, merchants).privacy;

  it("keeps anything about your own money private", () => {
    expect(tag("can I afford new headphones?")).toBe("private");
    expect(tag("why is my spending so high this week")).toBe("private");
    expect(tag("is $40 a week on uber eats bad")).toBe("private");
    expect(tag("how much do I spend at freshco")).toBe("private");
    expect(tag("should I put my co-op money in a TFSA?")).toBe("private");
  });

  it("lets general money questions go to the cloud", () => {
    expect(tag("TFSA vs FHSA for students?")).toBe("general");
    expect(tag("what is a credit score")).toBe("general");
    expect(tag("how does compound interest work")).toBe("general");
  });

  it("stays private when it can't tell", () => {
    const c = classifyQuestion("hmm ok what now", merchants);
    expect(c.privacy).toBe("private");
    expect(c.sure).toBe(false);
  });
});

describe("what leaves the device", () => {
  const redacted = redactedContext(ctx);
  const full = fullContext(ctx);

  it("the on-device context has the real detail", () => {
    expect(full).toMatch(/Netflix/);
    expect(full).toContain(`$${plan.safeWeekly}`);
  });

  it("the cloud summary has no merchants, people, dates or account details", () => {
    for (const m of merchants) expect(redacted.toLowerCase()).not.toContain(m.toLowerCase());
    for (const p of peopleIn(txns)) expect(redacted).not.toContain(p);
    expect(redacted).not.toMatch(/\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}/);
    expect(redacted).not.toMatch(/\d{5,}/);
    expect(redacted).not.toMatch(/\.\d{2}\b/); // no exact cents
  });

  it("finds people's names in e-transfers so they can be scrubbed", () => {
    expect(peopleIn(txns)).toEqual(expect.arrayContaining(["Priya", "Dev"]));
  });

  it("scrubs a typed question before it can be sent", () => {
    const q = redactText("can I afford $349.99 headphones after paying Priya back? my card is 4500 1234 5678 9012, email me at a@b.ca, I shop at Freshco", {
      merchants,
      people: peopleIn(txns),
    });
    expect(q).not.toMatch(/Priya|Freshco|4500|a@b\.ca|349\.99/i);
    expect(q).toContain("about $350");
    expect(q).toContain("[a friend]");
    expect(q).toContain("[a store]");
  });
});

describe("the number guard", () => {
  const allowed = contextFigures(ctx);

  it("passes figures the app computed, exact or rounded", () => {
    expect(checkFigures(`you can spend $${plan.safeWeekly} a week`, allowed).ok).toBe(true);
    expect(checkFigures(`set aside $${plan.savePerPaycheque.toLocaleString("en-CA")} per paycheque`, allowed).ok).toBe(true);
  });

  it("flags made-up amounts and percentages", () => {
    const r = checkFigures("you could save $9,876 or 37% of your pay", allowed);
    expect(r.ok).toBe(false);
    expect(r.unverified).toEqual(["$9,876", "37%"]);
  });

  it("never matches a percentage against a dollar amount", () => {
    expect(checkFigures("that's 25% of it", [25]).unverified).toEqual(["25%"]);
    expect(checkFigures("about 78% take-home", [], [78]).ok).toBe(true);
  });

  it("accepts the same-days comparison figures the app computed", () => {
    const c = ctx.month.vsLastMonth?.changes[0];
    expect(c).toBeDefined();
    expect(checkFigures(`${c!.label} is ${c!.diff > 0 ? "up" : "down"} $${Math.round(Math.abs(c!.diff))}`, allowed).ok).toBe(true);
  });
});

describe("insights on the sample", () => {
  it("finds the subscriptions, the overlap, the price bump and the new trial", () => {
    expect(subs.map((s) => s.merchant)).toEqual(expect.arrayContaining(["Netflix", "Spotify", "Apple Music", "Crave"]));
    expect(findOverlaps(subs).map((o) => o.group)).toEqual(expect.arrayContaining(["music", "video streaming"]));
    expect(subs.find((s) => s.merchant === "Netflix")!.priceUp).toEqual({ from: 16.49, to: 18.99 });
    expect(subs.find((s) => s.merchant === "Crave")!.isNew).toBe(true);
  });

  it("flags the double charge and the big one-off", () => {
    const kinds = ctx.flags.map((f) => `${f.kind}:${f.merchant}`);
    expect(kinds).toContain("duplicate:Uniqlo Eaton Centre");
    expect(kinds).toContain("big:Best Buy");
  });

  it("never lists rent or people as top places", () => {
    expect(ctx.month.topMerchants.some((m) => /rent|e-transfer/i.test(m.merchant))).toBe(false);
  });
});
