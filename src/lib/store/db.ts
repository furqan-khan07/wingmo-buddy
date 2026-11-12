import { clear, createStore, get, set } from "idb-keyval";
import type { AiEvent, RouterSettings } from "../ai/router";
import type { Tone } from "../ai/prompts";
import type { PlanInput } from "../planner/plan";
import type { Txn } from "../statements/transactions";

/**
 * Everything the app keeps lives in this browser's IndexedDB. There is no
 * server, no account and no sync. "Delete everything" clears this store.
 */

export type ImportedFile = { name: string; rows: number; at: string; sample: boolean };

export type Prefs = { tone: Tone; router: RouterSettings };

export type Saved = {
  txns: Txn[];
  files: ImportedFile[];
  plan: PlanInput | null;
  prefs: Prefs;
  events: AiEvent[];
};

export const DEFAULT_PREFS: Prefs = {
  tone: "chill",
  router: { simulateNoDevice: false, askBeforeCloud: true, cloudMerchantNames: false },
};

const store = createStore("wingmo-buddy", "kv");

export async function loadAll(): Promise<Saved> {
  try {
    const [txns, files, plan, prefs, events] = await Promise.all([
      get<Txn[]>("txns", store),
      get<ImportedFile[]>("files", store),
      get<PlanInput>("plan", store),
      get<Prefs>("prefs", store),
      get<AiEvent[]>("events", store),
    ]);
    return {
      txns: txns ?? [],
      files: files ?? [],
      plan: plan ?? null,
      prefs: { ...DEFAULT_PREFS, ...prefs, router: { ...DEFAULT_PREFS.router, ...prefs?.router } },
      events: events ?? [],
    };
  } catch {
    // Private windows or blocked storage: run in memory only.
    return { txns: [], files: [], plan: null, prefs: DEFAULT_PREFS, events: [] };
  }
}

export async function save<K extends keyof Saved>(key: K, value: Saved[K]): Promise<void> {
  try {
    await set(key, value, store);
  } catch {
    // Storage unavailable; the session keeps working in memory.
  }
}

export async function wipe(): Promise<void> {
  try {
    await clear(store);
  } catch {
    /* nothing stored to clear */
  }
}
