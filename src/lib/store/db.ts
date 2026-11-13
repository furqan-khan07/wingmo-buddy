import { clear, createStore, del, get, set } from "idb-keyval";
import type { AiEvent, RouterSettings } from "../ai/router";
import type { Tone } from "../ai/prompts";
import type { PlanInput } from "../planner/plan";
import type { Txn } from "../statements/transactions";

/**
 * Everything the app keeps lives in this browser's IndexedDB. Guest mode has
 * no server copy at all; with an account, an encrypted copy is synced (see
 * lib/sync). "Delete everything" clears this store.
 *
 * There are two spaces: "main" (your own data) and "demo" (the made-up
 * student). They never share data, so opening the demo can't touch yours.
 * Settings (tone, privacy switches) are shared.
 */

export type Space = "main" | "demo";

export type ImportedFile = { name: string; rows: number; at: string; sample: boolean };

export type Prefs = { tone: Tone; router: RouterSettings };

export type Saved = {
  txns: Txn[];
  files: ImportedFile[];
  plan: PlanInput | null;
  prefs: Prefs;
  events: AiEvent[];
};

type SpaceKey = Exclude<keyof Saved, "prefs">;

export const DEFAULT_PREFS: Prefs = {
  tone: "chill",
  router: { simulateNoDevice: false, askBeforeCloud: true, cloudMerchantNames: false },
};

const store = createStore("wingmo-buddy", "kv");

const keyFor = (key: keyof Saved, space: Space) => (key === "prefs" || space === "main" ? key : `demo:${key}`);

export async function loadAll(space: Space = "main"): Promise<Saved> {
  try {
    const [txns, files, plan, prefs, events] = await Promise.all([
      get<Txn[]>(keyFor("txns", space), store),
      get<ImportedFile[]>(keyFor("files", space), store),
      get<PlanInput>(keyFor("plan", space), store),
      get<Prefs>("prefs", store),
      get<AiEvent[]>(keyFor("events", space), store),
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

export async function save<K extends keyof Saved>(key: K, value: Saved[K], space: Space = "main"): Promise<void> {
  try {
    await set(keyFor(key, space), value, store);
  } catch {
    // Storage unavailable; the session keeps working in memory.
  }
}

/** Clears one space (the demo), or everything. */
export async function wipe(space?: Space): Promise<void> {
  try {
    if (!space) await clear(store);
    else await Promise.all((["txns", "files", "plan", "events"] as SpaceKey[]).map((k) => del(keyFor(k, space), store)));
  } catch {
    /* nothing stored to clear */
  }
}

// Which space this browser was last in, so a reload stays in the demo.
const SPACE_KEY = "wingmo-buddy:space";

export function rememberedSpace(): Space {
  try {
    return localStorage.getItem(SPACE_KEY) === "demo" ? "demo" : "main";
  } catch {
    return "main";
  }
}

export function rememberSpace(space: Space): void {
  try {
    if (space === "demo") localStorage.setItem(SPACE_KEY, "demo");
    else localStorage.removeItem(SPACE_KEY);
  } catch {
    /* storage blocked */
  }
}
