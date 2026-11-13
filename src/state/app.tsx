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
  weekCheckIn,
  type Flag,
  type MonthFacts,
  type Overlap,
  type Subscription,
  type WeekCheckIn,
} from "../lib/insights/insights";
import { computePlan, type Plan, type PlanInput } from "../lib/planner/plan";
import { peopleIn, type MoneyContext } from "../lib/privacy/redact";
import type { CategoryKey } from "../lib/statements/merchants";
import { generateSample } from "../lib/statements/sample";
import { applyCategories, importCsv, mergeTxns, type ImportResult, type SortSource, type Txn } from "../lib/statements/transactions";
import { DEFAULT_PREFS, loadAll, save, wipe, type ImportedFile, type Prefs } from "../lib/store/db";
import type { SyncedData } from "../lib/sync/merge";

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

type AppState = {
  ready: boolean;
  today: string;
  txns: Txn[];
  files: ImportedFile[];
  planInput: PlanInput;
  hasPlan: boolean;
  plan: Plan;
  subs: Subscription[];
  overlaps: Overlap[];
  flags: Flag[];
  week: WeekCheckIn;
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
  loadSample: () => Promise<void>;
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
  const [txns, setTxns] = useState<Txn[]>([]);
  const [files, setFiles] = useState<ImportedFile[]>([]);
  const [planInput, setPlanInput] = useState<PlanInput | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [answers, setAnswers] = useState<Record<string, TaskResult>>({});
  const today = useMemo(() => todayIso(), []);
  const router = useSyncExternalStore(subscribe, getRouterState);
  const loaded = useRef(false);

  // Load what this browser has saved, then check for Gemini Nano.
  useEffect(() => {
    loadAll().then((s) => {
      setTxns(s.txns);
      setFiles(s.files);
      setPlanInput(s.plan);
      setPrefs(s.prefs);
      setSettings(s.prefs.router);
      loadEvents(s.events);
      loaded.current = true;
      setReady(true);
    });
    refreshDevice();
  }, []);

  // Keep the activity log saved alongside everything else.
  useEffect(() => {
    if (loaded.current) save("events", router.events);
  }, [router.events]);

  const persistTxns = useCallback((next: Txn[]) => {
    setTxns(next);
    save("txns", next);
  }, []);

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
        save("files", nf);
      }
      return results;
    },
    [txns, files, persistTxns],
  );

  const loadSample = useCallback(async () => {
    const sample = buildSampleData(today);
    persistTxns(sample.txns);
    setFiles(sample.files);
    save("files", sample.files);
    setPlanInput(sample.plan);
    save("plan", sample.plan);
    setAnswers({});
  }, [today, persistTxns]);

  const replaceData = useCallback((d: SyncedData) => {
    setTxns(d.txns);
    save("txns", d.txns);
    setFiles(d.files);
    save("files", d.files);
    setPlanInput(d.plan);
    save("plan", d.plan);
    setPrefs((p) => {
      const next = { ...p, tone: d.tone };
      save("prefs", next);
      return next;
    });
    setAnswers({});
  }, []);

  const setCategories = useCallback(
    (map: Record<string, CategoryKey>, source: SortSource, overwrite = false) => {
      setTxns((prev) => {
        const next = applyCategories(prev, map, source, overwrite);
        save("txns", next);
        return next;
      });
    },
    [],
  );

  const setPlan = useCallback((p: PlanInput) => {
    setPlanInput(p);
    save("plan", p);
  }, []);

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
    setTxns([]);
    setFiles([]);
    setPlanInput(null);
    setPrefs(DEFAULT_PREFS);
    setSettings(DEFAULT_PREFS.router);
    loadEvents([]);
    setAnswers({});
  }, []);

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
    return { planInput: input, hasPlan: input.terms.length > 0, plan, subs, overlaps, flags, week, months, month, merchants, people, context };
  }, [planInput, txns, today]);

  const value: AppState = {
    ready,
    today,
    txns,
    files,
    ...derived,
    prefs,
    router,
    answers,
    setAnswer,
    importFiles,
    loadSample,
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
