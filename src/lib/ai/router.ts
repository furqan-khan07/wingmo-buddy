import {
  getGenerativeModel,
  InferenceMode,
  InferenceSource,
  Schema,
  type GenerativeModel,
  type ObjectSchema,
  type TypedSchema,
} from "firebase/ai";
import type { Privacy } from "../privacy/classify";
import { MODEL_CATEGORIES, type CategoryKey } from "../statements/merchants";
import { DEVICE_IO, deviceAvailability, type DeviceState } from "./device";
import { cloudModelName, getFirebaseAI } from "./firebase";
import { CLASSIFY_SYSTEM, SORT_SYSTEM, sortPrompt } from "./prompts";
import { tidy } from "./tidy";

/**
 * The privacy router.
 *
 * Every AI request is tagged private or general, and the tag decides which
 * Firebase AI Logic inference mode it gets:
 *
 *   private, full detail     -> ONLY_ON_DEVICE   (Gemini Nano in Chrome; never leaves the browser)
 *   private, can't run local -> redact first, show the user exactly what will be sent,
 *                               then PREFER_ON_DEVICE with only the rounded summary
 *   merchant names (opt-in)  -> PREFER_ON_DEVICE with names only, no amounts or dates
 *   general questions        -> PREFER_IN_CLOUD  (better answers online; Nano still answers offline)
 *
 * A plain PREFER_ON_DEVICE for everything would be simpler, but its cloud
 * fallback would send the full private prompt. Routing first is the point.
 */

export type AiTask = "sort" | "classify" | "recap" | "checkin" | "plan" | "afford" | "chat";
export type Route = "device" | "cloud" | "template";

export type AiAnswer = {
  text: string;
  route: Route;
  privacy: Privacy;
  /** True when the cloud only saw a redacted summary. */
  redacted: boolean;
  /** Exactly what left the device (cloud only). */
  sent?: string;
  mode?: InferenceMode;
  note?: string;
  ms: number;
};

export type AiEvent = AiAnswer & { id: string; at: string; task: AiTask; label: string };

export type ConsentRequest = {
  task: AiTask;
  label: string;
  /** The exact text that would be sent. */
  text: string;
  /** What stays behind, in plain words. */
  kept: string[];
};

export type RouterSettings = {
  /** Behave as if this device had no on-device model (to show the fallback on any machine). */
  simulateNoDevice: boolean;
  /** Show the "what will be sent" preview before any cloud request with your data in it. */
  askBeforeCloud: boolean;
  /** Allow sending merchant names (only names) to the cloud when they can't be sorted locally. */
  cloudMerchantNames: boolean;
};

// ---------- state shared with the UI ----------

let settings: RouterSettings = { simulateNoDevice: false, askBeforeCloud: true, cloudMerchantNames: false };
let device: DeviceState = "unsupported";
let consentHandler: ((req: ConsentRequest) => Promise<boolean>) | null = null;
let events: AiEvent[] = [];
const listeners = new Set<() => void>();

const makeSnapshot = () => ({ settings, device, events, cloud: Boolean(getFirebaseAI()) });
// useSyncExternalStore needs the same object back until something actually changes.
let snapshot = makeSnapshot();
const emit = () => {
  snapshot = makeSnapshot();
  listeners.forEach((l) => l());
};

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getRouterState() {
  return snapshot;
}

export function setSettings(next: Partial<RouterSettings>) {
  settings = { ...settings, ...next };
  emit();
}

export function setConsentHandler(fn: (req: ConsentRequest) => Promise<boolean>) {
  consentHandler = fn;
}

export function loadEvents(saved: AiEvent[]) {
  events = saved.slice(0, 100);
  emit();
}

export function clearEvents() {
  events = [];
  emit();
}

export async function refreshDevice(): Promise<DeviceState> {
  device = await deviceAvailability();
  emit();
  return device;
}

/** On-device inference is usable right now (and we're not pretending otherwise). */
export function deviceReady(): boolean {
  return device === "available" && !settings.simulateNoDevice;
}

function log(task: AiTask, label: string, a: AiAnswer): AiAnswer {
  events = [{ ...a, id: crypto.randomUUID(), at: new Date().toISOString(), task, label }, ...events].slice(0, 100);
  emit();
  return a;
}

// ---------- models ----------

const DEFAULT_CLOUD_MODEL = "gemini-3.5-flash-lite";
const cache = new Map<string, GenerativeModel>();

type ModelOpts = { system?: string; schema?: TypedSchema; maxTokens?: number };

/** A Firebase AI Logic hybrid model for one mode + system prompt (+ optional JSON schema). */
function model(mode: InferenceMode, opts: ModelOpts): GenerativeModel {
  const ai = getFirebaseAI();
  if (!ai) throw new Error("Firebase isn't configured");
  const key = `${mode}|${opts.system ?? ""}|${opts.schema ? JSON.stringify(opts.schema) : ""}|${opts.maxTokens ?? ""}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = getGenerativeModel(ai, {
    mode,
    inCloudParams: {
      model: cloudModelName ?? DEFAULT_CLOUD_MODEL,
      systemInstruction: opts.system,
      generationConfig: opts.schema
        ? {
            // Enums come back as plain text in the cloud; objects as JSON.
            responseMimeType: "enum" in opts.schema ? "text/x.enum" : "application/json",
            responseSchema: opts.schema,
            temperature: 0.1,
          }
        : { temperature: 0.6, maxOutputTokens: opts.maxTokens ?? 400 },
    },
    onDeviceParams: {
      createOptions: {
        ...DEVICE_IO,
        initialPrompts: opts.system ? [{ role: "system", content: [{ type: "text", value: opts.system }] }] : undefined,
      },
      // Chrome's Prompt API takes a plain JSON schema as the response constraint.
      promptOptions: opts.schema ? { responseConstraint: JSON.parse(JSON.stringify(opts.schema)) } : undefined,
    },
  });
  cache.set(key, m);
  return m;
}

// Gemini Nano works through one prompt at a time. Queueing on-device requests
// means the first answer arrives quickly instead of every answer arriving slowly.
let deviceQueue: Promise<unknown> = Promise.resolve();

async function generate(mode: InferenceMode, prompt: string, opts: ModelOpts) {
  const call = async () => {
    const result = await model(mode, opts).generateContent(prompt);
    const where: Route = result.response.inferenceSource === InferenceSource.ON_DEVICE ? "device" : "cloud";
    return { text: tidy(result.response.text()), where };
  };
  if (mode !== InferenceMode.ONLY_ON_DEVICE) return call();
  const run = deviceQueue.then(call, call);
  deviceQueue = run.catch(() => undefined);
  return run;
}

/**
 * Starts the Gemini Nano download. Chrome only allows this after a click
 * (user activation), so the UI calls it from a button.
 */
export async function prepareDevice(onProgress: (pct: number) => void): Promise<DeviceState> {
  const m = model(InferenceMode.PREFER_ON_DEVICE, {});
  await m.initializeDeviceModel((p) => onProgress(Math.round(p * 100)));
  return refreshDevice();
}

// ---------- the three routes ----------

type PrivateRequest = {
  task: AiTask;
  label: string;
  system: string;
  /** Full-detail prompt, for the on-device model only. */
  full: string;
  /** Redacted prompt, the only thing allowed to reach the cloud. */
  redacted: string;
  kept: string[];
  fallback: () => string;
};

export async function runPrivate(req: PrivateRequest): Promise<AiAnswer> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const base = { privacy: "private" as const, redacted: false };
  let note: string | undefined;

  if (!getFirebaseAI()) {
    return log(req.task, req.label, { ...base, text: req.fallback(), route: "template", note: "AI isn't set up, so this is a written summary.", ms: ms() });
  }

  if (deviceReady()) {
    try {
      const r = await generate(InferenceMode.ONLY_ON_DEVICE, req.full, { system: req.system });
      return log(req.task, req.label, { ...base, text: r.text, route: "device", mode: InferenceMode.ONLY_ON_DEVICE, ms: ms() });
    } catch (e) {
      note = `The on-device model didn't answer (${errorText(e)}).`;
    }
  }

  // No usable local model: only the redacted summary may leave, and only if you say so.
  const approved = await askConsent({ task: req.task, label: req.label, text: req.redacted, kept: req.kept });
  if (!approved) {
    return log(req.task, req.label, {
      ...base,
      text: req.fallback(),
      route: "template",
      note: "You kept this one on your device, so here's the written version.",
      ms: ms(),
    });
  }
  const mode = settings.simulateNoDevice ? InferenceMode.ONLY_IN_CLOUD : InferenceMode.PREFER_ON_DEVICE;
  const tModel = performance.now(); // time the model, not the seconds spent reading the preview
  try {
    const r = await generate(mode, req.redacted, { system: req.system });
    return log(req.task, req.label, {
      ...base,
      text: r.text,
      route: r.where,
      redacted: true,
      sent: r.where === "cloud" ? req.redacted : undefined,
      mode,
      note,
      ms: Math.round(performance.now() - tModel),
    });
  } catch (e) {
    return log(req.task, req.label, {
      ...base,
      text: req.fallback(),
      route: "template",
      note: `Couldn't reach the cloud model (${errorText(e)}), so here's the written version.`,
      ms: ms(),
    });
  }
}

export async function runGeneral(req: { label: string; system: string; prompt: string; fallback: () => string }): Promise<AiAnswer> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const base = { privacy: "general" as const, redacted: false };
  if (!getFirebaseAI()) {
    return log("chat", req.label, { ...base, text: req.fallback(), route: "template", note: "AI isn't set up.", ms: ms() });
  }
  const mode = settings.simulateNoDevice ? InferenceMode.ONLY_IN_CLOUD : InferenceMode.PREFER_IN_CLOUD;
  try {
    const r = await generate(mode, req.prompt, { system: req.system, maxTokens: 500 });
    return log("chat", req.label, {
      ...base,
      text: r.text,
      route: r.where,
      sent: r.where === "cloud" ? req.prompt : undefined,
      mode,
      note: r.where === "device" ? "You're offline, so Gemini Nano answered on your device." : undefined,
      ms: ms(),
    });
  } catch (e) {
    return log("chat", req.label, { ...base, text: req.fallback(), route: "template", note: errorText(e), ms: ms() });
  }
}

async function askConsent(req: ConsentRequest): Promise<boolean> {
  if (!settings.askBeforeCloud) return true;
  if (!consentHandler) return false;
  return consentHandler(req);
}

// ---------- structured output: sorting merchants ----------

const sortSchema: ObjectSchema = Schema.object({
  properties: {
    items: Schema.array({
      items: Schema.object({
        properties: {
          merchant: Schema.string(),
          category: Schema.enumString({ enum: [...MODEL_CATEGORIES] }),
        },
      }),
    }),
  },
});

export type SortOutcome =
  | { status: "done"; map: Record<string, CategoryKey>; route: Route; answer: AiAnswer }
  | { status: "needs-opt-in" }
  | { status: "declined" }
  | { status: "failed"; reason: string };

/**
 * Sorts merchants the rules didn't know. On the device when possible; the
 * cloud only gets the names (never amounts, dates or anything else), and only
 * after you've opted in.
 */
export async function sortMerchants(merchants: string[]): Promise<SortOutcome> {
  const t0 = performance.now();
  if (!merchants.length) return { status: "failed", reason: "Nothing to sort" };
  if (!getFirebaseAI()) return { status: "failed", reason: "AI isn't set up" };

  const local = deviceReady();
  if (!local && !settings.cloudMerchantNames) return { status: "needs-opt-in" };
  const prompt = sortPrompt(merchants);
  if (!local) {
    const ok = await askConsent({
      task: "sort",
      label: "Sort merchants",
      text: prompt,
      kept: ["Amounts", "Dates", "How often you shop there", "Everything else in your statements"],
    });
    if (!ok) return { status: "declined" };
  }
  const tModel = performance.now();
  const mode = local
    ? InferenceMode.ONLY_ON_DEVICE
    : settings.simulateNoDevice
      ? InferenceMode.ONLY_IN_CLOUD
      : InferenceMode.PREFER_ON_DEVICE;
  try {
    const r = await generate(mode, prompt, { system: SORT_SYSTEM, schema: sortSchema });
    const map = parseSort(r.text, merchants);
    const answer = log("sort", `Sorted ${Object.keys(map).length} of ${merchants.length} merchants`, {
      text: Object.entries(map)
        .map(([m, c]) => `${m} → ${c}`)
        .join("\n"),
      route: r.where,
      privacy: "private",
      redacted: false,
      sent: r.where === "cloud" ? prompt : undefined,
      mode,
      note: r.where === "cloud" ? "Merchant names only." : undefined,
      ms: Math.round(performance.now() - (local ? t0 : tModel)),
    });
    return { status: "done", map, route: r.where, answer };
  } catch (e) {
    return { status: "failed", reason: errorText(e) };
  }
}

/** Keeps only answers for merchants we asked about, with a category we allow. */
export function parseSort(text: string, asked: string[]): Record<string, CategoryKey> {
  const allowed = new Set<string>(MODEL_CATEGORIES);
  const byLower = new Map(asked.map((m) => [m.toLowerCase(), m]));
  const out: Record<string, CategoryKey> = {};
  try {
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    for (const item of json.items ?? []) {
      const name = byLower.get(String(item?.merchant ?? "").toLowerCase().trim());
      if (name && allowed.has(item.category)) out[name] = item.category as CategoryKey;
    }
  } catch {
    // A malformed answer just sorts nothing; the merchants stay unsorted.
  }
  return out;
}

// ---------- structured output: second opinion on ambiguous questions ----------

const classifySchema = Schema.enumString({ enum: ["private", "general"] });

/**
 * When the rules can't tell whether a question is personal, Gemini Nano takes
 * a look, on the device. There's no cloud version of this on purpose: asking
 * the cloud "is this private?" would already send it.
 */
export async function classifyOnDevice(question: string): Promise<Privacy | null> {
  if (!getFirebaseAI() || !deviceReady()) return null;
  try {
    const r = await generate(InferenceMode.ONLY_ON_DEVICE, `Question: ${question}`, { system: CLASSIFY_SYSTEM, schema: classifySchema });
    const v = r.text.replace(/["\s]/g, "").toLowerCase();
    return v === "general" ? "general" : v === "private" ? "private" : null;
  } catch {
    return null;
  }
}

function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/app.?check/i.test(msg)) return "App Check rejected the request";
  if (/quota|429|resource.?exhausted/i.test(msg)) return "the free quota is used up for now";
  if (/network|fetch|offline/i.test(msg)) return "no connection";
  return msg.length > 90 ? `${msg.slice(0, 90)}…` : msg;
}
