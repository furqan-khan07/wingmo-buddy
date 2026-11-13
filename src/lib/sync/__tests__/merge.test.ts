import { describe, expect, it } from "vitest";
import { generateSample } from "../../statements/sample";
import { importCsv, type Txn } from "../../statements/transactions";
import { fingerprint, isEmptyData, mergeData, type SyncedData } from "../merge";

const sample = generateSample("2026-11-11");
const r = importCsv(sample.files[1].text, "card.csv");
if (!r.ok) throw new Error(r.reason);
const txns: Txn[] = r.txns;

const data = (over: Partial<SyncedData>): SyncedData => ({ v: 1, txns: [], files: [], plan: null, tone: "chill", ...over });

describe("merging two copies of your data", () => {
  it("unions transactions without duplicates", () => {
    const a = data({ txns: txns.slice(0, 60) });
    const b = data({ txns: txns.slice(40, 100) });
    expect(mergeData(a, b).txns).toHaveLength(100);
  });

  it("keeps this device's category when both copies have the row", () => {
    const fixed = txns.map((t, i) => (i === 0 ? { ...t, category: "groceries" as const, sortedBy: "you" as const } : t));
    const merged = mergeData(data({ txns: fixed }), data({ txns }));
    expect(merged.txns.find((t) => t.id === txns[0].id)!.category).toBe("groceries");
  });

  it("keeps the plan from the side that has one", () => {
    expect(mergeData(data({}), data({ plan: sample.plan })).plan).toEqual(sample.plan);
    expect(mergeData(data({ plan: sample.plan }), data({})).plan).toEqual(sample.plan);
  });

  it("knows an empty guest session from a real one", () => {
    expect(isEmptyData(data({}))).toBe(true);
    expect(isEmptyData(data({ txns }))).toBe(false);
  });

  it("fingerprints change when anything changes", () => {
    expect(fingerprint(data({ txns }))).not.toBe(fingerprint(data({ txns: txns.slice(1) })));
  });
});
