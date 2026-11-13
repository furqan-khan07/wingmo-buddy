import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { loadAll, save, wipe } from "../db";
import type { Txn } from "../../statements/transactions";

const txn = (id: string): Txn => ({
  id,
  date: "2026-11-01",
  description: "MY OWN COFFEE",
  detail: "",
  amount: 4.5,
  merchant: "My Own Coffee",
  category: "eating_out",
  sortedBy: "rule",
  file: "mine.csv",
});

describe("the demo has its own space", () => {
  beforeEach(async () => {
    await wipe();
  });

  it("opening and resetting the demo never touches your own data", async () => {
    await save("txns", [txn("mine")], "main");
    await save("txns", [txn("demo-1"), txn("demo-2")], "demo");
    await wipe("demo"); // "Start the demo over"
    await save("txns", [txn("demo-3")], "demo");
    expect((await loadAll("main")).txns.map((t) => t.id)).toEqual(["mine"]);
    expect((await loadAll("demo")).txns.map((t) => t.id)).toEqual(["demo-3"]);
  });

  it("shares settings like the tone between spaces", async () => {
    await save("prefs", { tone: "roast", router: { simulateNoDevice: false, askBeforeCloud: true, cloudMerchantNames: false } }, "demo");
    expect((await loadAll("main")).prefs.tone).toBe("roast");
  });

  it("Delete everything clears both", async () => {
    await save("txns", [txn("mine")], "main");
    await save("txns", [txn("demo-1")], "demo");
    await wipe();
    expect((await loadAll("main")).txns).toEqual([]);
    expect((await loadAll("demo")).txns).toEqual([]);
  });
});
