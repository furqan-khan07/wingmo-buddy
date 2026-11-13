import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Tone } from "../lib/ai/prompts";
import {
  getRouterState,
  loadEvents,
  refreshDevice,
  setSettings,
  subscribe,
  type RouterSettings,
} from "../lib/ai/router";
import type { TaskResult } from "../lib/ai/tasks";
import { todayIso } from "../lib/dates";
import {
  findFlags,
  findOverlaps,
  findSubscriptions,
  monthFacts,
  monthsWithData,
  pastWeeks,
  weekCheckIn,
  type Flag,
  type MonthFacts,
  type Overlap,
  type PastWeek,
  type Subscription,
  type WeekCheckIn,
} from "../lib/insights/insights";
import { computePlan, type Plan, type PlanInput } from "../lib/planner/plan";
import { peopleIn, type MoneyContext } from "../lib/privacy/redact";
import type { CategoryKey } from "../lib/statements/merchants";
import { generateSample } from "../lib/statements/sample";
import { applyCategories, importCsv, mergeTxns, type ImportResult, type SortSource, type Txn } from "../lib/statements/transactions";
import {
  DEFAULT_PREFS,
  loadAll,
  rememberSpace,
  rememberedSpace,
  save,
  wipe,
  type ImportedFile,
  type Prefs,
  type Saved,
  type Space,
} from "../lib/store/db";
import { isEmptyData, type SyncedData } from "../lib/sync/merge";

export const EMPTY_PLAN: PlanInput = { savings: 0, buffer: 500, terms: [], goals: [] };

/** The made-up student's statements and plan, run through the real import code. */
export function buildSampleData(today: string): { txns: Txn[]; files: ImportedFile[]; plan: PlanInput } {
  const sample = generateSample(today);
  let txns: Txn[] = [];
  const files: ImportedFile[] = [];
  for (const f of sample.files) {
    const r = importCsv(f.text, f.name);
    if (r.ok) {
      txns = mergeTxns(txns, r.txns);
      files.push({ name: f.name, rows: r.txns.length, at: new Date().toISOString(), sample: true });
    }
  }
  return { txns, files, plan: sample.plan };
}

/** `?demo` in the URL opens the demo straight away (the link judges get). */
function demoRequested(): boolean {
  try {
    return new URLSearchParams(window.location.search).has("demo");
  } catch {
    return false;
  }
}

function clearDemoParam() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("demo");
    window.history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
  } catch {
    /* nothing to clean */
  }
}

type AppState = {
  ready: boolean;
  today: string;
  /** "demo" while looking at the made-up student; "main" is your own data. */
  space: Space;
  txns: Txn[];
  files: ImportedFile[];
  planInput: PlanInput;
  hasPlan: boolean;
  plan: Plan;
  subs: Subscription[];
  overlaps: Overlap[];
  flags: Flag[];
  week: WeekCheckIn;
  pastWeeks: PastWeek[];
  months: string[];
  month: MonthFacts | null;
  merchants: string[];
  people: string[];
  context: MoneyContext;
  prefs: Prefs;
  router: ReturnType<typeof getRouterState>;
  /** Answers the AI already gave this session, so switching tabs doesn't re-ask. */
  answers: Record<string, TaskResult>;
  setAnswer: (key: string, a: TaskResult) => void;
  importFiles: (files: File[]) => Promise<ImportResult[]>;
  /** Opens the demo with a fresh copy of the made-up student. Never touches your own data. */
  startDemo: () => Promise<void>;
  leaveDemo: () => Promise<void>;
  /**
   * Switches to your own data (used before signing in). With `adoptDemo`, an
   * empty main space takes the demo's data, so a new account starts with it.
   * Returns the data now active.
   */
  enterMain: (adoptDemo: boolean) => Promise<SyncedData>;
  setCategories: (map: Record<string, CategoryKey>, source: SortSource, overwrite?: boolean) => void;
  setPlan: (p: PlanInput) => void;
  setTone: (t: Tone) => void;
  setRouter: (s: Partial<RouterSettings>) => void;
  deleteEverything: () => Promise<void>;
  /** Everything the encrypted backup holds. */
  data: SyncedData;
  /** Replaces local data with a copy from the backup (or the demo seed). */
  replaceData: (d: SyncedData) => void;
};

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [space, setSpace] = useState<Space>("main");
  const [txns, setTxns] = useState<Txn[]>([]);
  const [files, setFiles] = useState<ImportedFile[]>([]);
  const [planInput, setPlanInput] = useState<PlanInput | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [answers, setAnswers] = useState<Record<string, TaskResult>>({});
  const today = useMemo(() => todayIso(), []);
  const router = useSyncExternalStore(subscribe, getRouterState);
  const loaded = useRef(false);
  const spaceRef = useRef<Space>("main");
  const prefsRef = useRef<Prefs>(DEFAULT_PREFS);
  prefsRef.current = prefs;

  /** Saves into whichever space is active. Prefs are shared. */
  const put = useCallback(<K extends keyof Saved>(key: K, value: Saved[K]) => save(key, value, spaceRef.current), []);

  const show = useCallback((s: Pick<Saved, "txns" | "files" | "plan" | "events">) => {
    setTxns(s.txns);
    setFiles(s.files);
    setPlanInput(s.plan);
    loadEvents(s.events);
    setAnswers({});
  }, []);

  const switchTo = useCallback((next: Space) => {
    spaceRef.current = next;
    setSpace(next);
    rememberSpace(next);
  }, []);

  /** Writes a fresh made-up student into the demo space and shows it. */
  const seedDemo = useCallback(async () => {
    switchTo("demo");
    const seed = buildSampleData(today);
    await Promise.all([save("txns", seed.txns, "demo"), save("files", seed.files, "demo"), save("plan", seed.plan, "demo"), save("events", [], "demo")]);
    show({ ...seed, events: [] });
  }, [today, show, switchTo]);

  // Load what this browser has saved (or open the demo from a ?demo link), then check for Gemini Nano.
  useEffect(() => {
    (async () => {
      const wantsDemo = demoRequested();
      const start: Space = wantsDemo ? "demo" : rememberedSpace();
      const s = await loadAll(start);
      setPrefs(s.prefs);
      setSettings(s.prefs.router);
      if (wantsDemo || (start === "demo" && !s.txns.length)) {
        await seedDemo(); // the link always gives a fresh copy; it's safe to open again and again
        clearDemoParam();
      } else {
        switchTo(start);
        show(s);
      }
      loaded.current = true;
      setReady(true);
    })();
    refreshDevice();
  }, [seedDemo, show, switchTo]);

  // Keep the activity log saved alongside everything else (per space).
  useEffect(() => {
    if (loaded.current) put("events", router.events);
  }, [router.events, put]);

  const startDemo = useCallback(async () => {
    await seedDemo();
  }, [seedDemo]);

  const leaveDemo = useCallback(async () => {
    switchTo("main");
    show(await loadAll("main"));
  }, [show, switchTo]);

  const enterMain = useCallback(
    async (adoptDemo: boolean): Promise<SyncedData> => {
      const tone = prefsRef.current.tone;
      if (spaceRef.current === "main") {
        const s = await loadAll("main");
        return { v: 1, txns: s.txns, files: s.files, plan: s.plan, tone };
      }
      const demo = await loadAll("demo");
      const main = await loadAll("main");
      const mainData: SyncedData = { v: 1, txns: main.txns, files: main.files, plan: main.plan, tone };
      switchTo("main");
      if (adoptDemo && isEmptyData(mainData)) {
        // Nothing of your own here yet: the new account starts with the demo student.
        await Promise.all([save("txns", demo.txns, "main"), save("files", demo.files, "main"), save("plan", demo.plan, "main")]);
        show({ txns: demo.txns, files: demo.files, plan: demo.plan, events: main.events });
        return { v: 1, txns: demo.txns, files: demo.files, plan: demo.plan, tone };
      }
      show(main);
      return mainData;
    },
    [show, switchTo],
  );

  const persistTxns = useCallback(
    (next: Txn[]) => {
      setTxns(next);
      put("txns", next);
    },
    [put],
  );

  const importFiles = useCallback(
    async (list: File[]) => {
      const results: ImportResult[] = [];
      let next = txns;
      const added: ImportedFile[] = [];
      for (const f of list) {
        const r = importCsv(await f.text(), f.name);
        results.push(r);
        if (r.ok) {
          next = mergeTxns(next, r.txns);
          added.push({ name: f.name, rows: r.txns.length, at: new Date().toISOString(), sample: false });
        }
      }
      if (added.length) {
        persistTxns(next);
        const nf = [...files.filter((f) => !added.some((a) => a.name === f.name)), ...added];
        setFiles(nf);
        put("files", nf);
      }
      return results;
    },
    [txns, files, persistTxns, put],
  );

  const replaceData = useCallback(
    (d: SyncedData) => {
      setTxns(d.txns);
      put("txns", d.txns);
      setFiles(d.files);
      put("files", d.files);
      setPlanInput(d.plan);
      put("plan", d.plan);
      setPrefs((p) => {
        const next = { ...p, tone: d.tone };
        save("prefs", next);
        return next;
      });
      setAnswers({});
    },
    [put],
  );

  const setCategories = useCallback(
    (map: Record<string, CategoryKey>, source: SortSource, overwrite = false) => {
      setTxns((prev) => {
        const next = applyCategories(prev, map, source, overwrite);
        put("txns", next);
        return next;
      });
    },
    [put],
  );

  const setPlan = useCallback(
    (p: PlanInput) => {
      setPlanInput(p);
      put("plan", p);
    },
    [put],
  );

  const setTone = useCallback((tone: Tone) => {
    setPrefs((p) => {
      const next = { ...p, tone };
      save("prefs", next);
      return next;
    });
  }, []);

  const setRouter = useCallback((s: Partial<RouterSettings>) => {
    setSettings(s);
    setPrefs((p) => {
      const next = { ...p, router: { ...p.router, ...s } };
      save("prefs", next);
      return next;
    });
  }, []);

  const deleteEverything = useCallback(async () => {
    await wipe();
    switchTo("main");
    setPrefs(DEFAULT_PREFS);
    setSettings(DEFAULT_PREFS.router);
    show({ txns: [], files: [], plan: null, events: [] });
  }, [show, switchTo]);

  const setAnswer = useCallback((key: string, a: TaskResult) => setAnswers((prev) => ({ ...prev, [key]: a })), []);

  const data = useMemo<SyncedData>(() => ({ v: 1, txns, files, plan: planInput, tone: prefs.tone }), [txns, files, planInput, prefs.tone]);

  const derived = useMemo(() => {
    const input = planInput ?? EMPTY_PLAN;
    const plan = computePlan(input, today);
    const subs = findSubscriptions(txns, today);
    const overlaps = findOverlaps(subs);
    const flags = findFlags(txns, subs, today);
    const week = weekCheckIn(txns, today, plan.safeWeekly);
    const months = monthsWithData(txns);
    const month = months.length ? monthFacts(txns, months[0], today) : null;
    const merchants = [...new Set(txns.filter((t) => t.category !== "transfers_people").map((t) => t.merchant))];
    const people = peopleIn(txns);
    const context: MoneyContext = { plan: input.terms.length ? plan : undefined, week, month: month ?? undefined, subs, flags };
    return {
      planInput: input,
      hasPlan: input.terms.length > 0,
      plan,
      subs,
      overlaps,
      flags,
      week,
      pastWeeks: pastWeeks(txns, today),
      months,
      month,
      merchants,
      people,
      context,
    };
  }, [planInput, txns, today]);

  const value: AppState = {
    ready,
    today,
    space,
    txns,
    files,
    ...derived,
    prefs,
    router,
    answers,
    setAnswer,
    importFiles,
    startDemo,
    leaveDemo,
    enterMain,
    setCategories,
    setPlan,
    setTone,
    setRouter,
    deleteEverything,
    data,
    replaceData,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
