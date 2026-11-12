import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { parseCsv } from "../csv";
import { detectTransactions, parseAmount, parseDate } from "../detect";
import { categorize, cleanMerchant } from "../merchants";
import { generateSample, sampleTimeline } from "../sample";
import { applyCategories, importCsv, mergeTxns, unsortedMerchants } from "../transactions";

// The parsing tests below came over with the parser from the Wingmo check-up.
const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8");

function detect(name: string) {
  const result = detectTransactions(parseCsv(fixture(name)));
  if (!result.ok) throw new Error(`${name}: ${result.reason}`);
  return result;
}

describe("parsing values", () => {
  it("reads the amount formats banks use", () => {
    expect(parseAmount("$1,234.56")).toBe(1234.56);
    expect(parseAmount("(12.00)")).toBe(-12);
    expect(parseAmount("12.00-")).toBe(-12);
    expect(parseAmount("01234-5678901")).toBeNull();
  });

  it("reads the date formats banks use", () => {
    expect(parseDate("20260703")).toBe("2026-07-03");
    expect(parseDate("7/3/2026")).toBe("2026-07-03");
    expect(parseDate("7/3/2026", "dmy")).toBe("2026-03-07");
    expect(parseDate("Oct 3, 2026")).toBe("2026-10-03");
    expect(parseDate("2/31/2026")).toBeNull();
  });
});

describe("detecting columns across bank layouts", () => {
  it("signed amount with a header", () => {
    const r = detect("rbc-like.csv");
    expect(r.flippedSign).toBe(true);
    expect(r.transactions.find((t) => t.description.includes("TIM HORTONS"))!.amount).toBe(3.45);
  });

  it("no header, separate debit and credit columns", () => {
    const r = detect("td-like.csv");
    expect(r.hasHeader).toBe(false);
    expect(r.transactions.find((t) => t.description === "PAYROLL")!.amount).toBe(-900);
  });

  it("skips preamble lines", () => {
    expect(detect("bmo-like.csv").transactions).toHaveLength(5);
  });

  it("rejects files that aren't transactions", () => {
    expect(detectTransactions(parseCsv("hello\nworld")).ok).toBe(false);
  });
});

describe("rules first, then the model", () => {
  it("sorts known Canadian merchants with rules", () => {
    expect(categorize("UBER EATS")).toBe("delivery");
    expect(categorize("UBER *TRIP")).toBe("transport");
    expect(categorize("INTERAC e-Transfer To: Alex")).toBe("transfers_people");
    expect(categorize("PAYMENT - THANK YOU")).toBe("internal");
    expect(categorize("OSMOW'S SHAWARMA")).toBe("eating_out"); // not Shaw the cable company
    expect(categorize("SHAW CABLE")).toBe("phone_internet");
  });

  it("leaves unknown merchants unsorted instead of guessing", () => {
    expect(categorize("SQ *HAPPY LEMON")).toBeNull();
    expect(categorize("MAGPIE BREAD BAR")).toBeNull();
  });

  it("cleans messy descriptions", () => {
    expect(cleanMerchant("SQ *TIM HORTONS #4521 WATERLOO ON")).toBe("Tim Hortons");
    expect(cleanMerchant("T&T SUPERMARKET #017")).toBe("T&T Supermarket");
    expect(cleanMerchant("TRANSFER TO SAVINGS")).toBe("Transfer To Savings");
  });

  it("applies model categories only to rows nobody sorted yet", () => {
    const r = importCsv("2026-07-03,SQ *HAPPY LEMON,7.50,,\n2026-07-04,UBER EATS,20.00,,\n2026-07-05,SQ *HAPPY LEMON,6.50,,", "card.csv");
    if (!r.ok) throw new Error(r.reason);
    expect(unsortedMerchants(r.txns)).toEqual(["Happy Lemon"]);
    const sorted = applyCategories(r.txns, { "Happy Lemon": "eating_out", "Uber Eats": "groceries" }, "device");
    expect(sorted.filter((t) => t.merchant === "Happy Lemon").every((t) => t.category === "eating_out" && t.sortedBy === "device")).toBe(true);
    expect(sorted.find((t) => t.merchant === "Uber Eats")!.category).toBe("delivery"); // rule wins
  });

  it("doesn't duplicate rows when the same file is imported twice", () => {
    const text = "2026-07-03,COFFEE,4.00,,\n2026-07-03,COFFEE,4.00,,\n2026-07-04,BAGEL,3.25,,";
    const a = importCsv(text, "a.csv");
    const b = importCsv(text, "a.csv");
    if (!a.ok || !b.ok) throw new Error("parse");
    expect(mergeTxns(a.txns, b.txns)).toHaveLength(3); // two real coffees and a bagel, not six rows
  });
});

describe("sample data", () => {
  const today = "2026-11-11";
  const sample = generateSample(today);

  it("goes through the real import code", () => {
    for (const f of sample.files) {
      const r = importCsv(f.text, f.name);
      expect(r.ok).toBe(true);
    }
  });

  it("is the same every time for the same day", () => {
    expect(generateSample(today).files[1].text).toBe(sample.files[1].text);
  });

  it("puts today ten-ish weeks into a work term, with a study term after it", () => {
    const tl = sampleTimeline(today);
    expect(tl.workStart < today && today < tl.workEnd).toBe(true);
    expect(tl.studyStart > tl.workEnd).toBe(true);
    expect(sample.plan.terms.map((t) => t.label)).toEqual(["Fall co-op term", "Winter study term"]);
  });

  it("contains no account numbers or emails", () => {
    const all = sample.files.map((f) => f.text).join("\n");
    expect(all).not.toMatch(/\d{7,}/);
    expect(all).not.toMatch(/@/);
  });
});
