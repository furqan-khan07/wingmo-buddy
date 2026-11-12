import { useEffect, useMemo, useRef, useState } from "react";
import { AiAnswerView, ChipIcon, CloudIcon } from "../components/AiAnswerView";
import { WingmoAvatar } from "../components/Logo";
import { Button, Field, Heading, MoneyInput, Panel, Segmented, TextInput, Thinking } from "../components/ui";
import { TONES, type Tone } from "../lib/ai/prompts";
import { classifyOnDevice, deviceReady } from "../lib/ai/router";
import { askGeneral, askPrivate, explainAfford, type ChatTurn, type TaskResult } from "../lib/ai/tasks";
import { money, moneyExact } from "../lib/money";
import { canAfford, type AffordResult } from "../lib/planner/afford";
import { classifyQuestion, type Privacy } from "../lib/privacy/classify";
import { useApp } from "../state/app";

type Msg =
  | { id: string; role: "you"; text: string; privacy: Privacy; reason: string }
  | { id: string; role: "wingmo"; text: string; result: TaskResult; privacy: Privacy };

// Kept for the session so switching tabs doesn't wipe the conversation.
let saved: Msg[] = [];

const SUGGESTIONS = [
  "Can I afford a $60 concert this week?",
  "Why is my spending higher this month?",
  "TFSA vs FHSA for a student?",
  "What's a good first credit card habit?",
];

export function Ask({ draft, clearDraft }: { draft: string; clearDraft: () => void }) {
  const { prefs, setTone } = useApp();
  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-[34px] font-extrabold tracking-tight">Ask Wingmo</h1>
          <div className="lg:hidden">
            <Segmented<Tone> label="Wingmo's tone" value={prefs.tone} onChange={setTone} options={TONES.map((t) => ({ id: t.id, label: t.label }))} />
          </div>
        </div>
        <p className="max-w-[64ch] text-muted">
          Questions about your money stay on your device. General questions about how money works in Canada go to the cloud, since they're not about you.
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <AffordCard />
        <Chat draft={draft} clearDraft={clearDraft} />
      </div>
    </div>
  );
}

const VERDICT_TEXT: Record<AffordResult["verdict"], { title: string; style: string }> = {
  yes: { title: "Yes, it fits this week", style: "bg-jade-wash text-jade-deep" },
  tradeoff: { title: "Yes, with a trade-off", style: "bg-jade-wash text-jade-deep" },
  "not-yet": { title: "Not yet", style: "bg-amber-wash text-amber" },
  "no-plan": { title: "Set up your plan first", style: "bg-[#eceeea] text-muted" },
};

function AffordCard() {
  const { plan, week, context, prefs, merchants, people } = useApp();
  const [item, setItem] = useState("Noise-cancelling headphones");
  const [price, setPrice] = useState(349);
  const [kind, setKind] = useState<"once" | "monthly">("once");
  const [result, setResult] = useState<AffordResult | null>(null);
  const [explain, setExplain] = useState<TaskResult | null>(null);
  const [loading, setLoading] = useState(false);

  const check = async () => {
    const r = canAfford(plan, { item, price, kind, spentThisWeek: week.spent });
    setResult(r);
    setExplain(null);
    if (r.verdict === "no-plan") return;
    setLoading(true);
    try {
      setExplain(await explainAfford(context, r, prefs.tone, { merchants, people }));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Panel className="self-start">
      <Heading>Can I afford it?</Heading>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
      >
        <Field label="What is it">
          <TextInput value={item} onChange={(e) => setItem(e.target.value)} />
        </Field>
        <div className="grid grid-cols-[1fr_auto] items-end gap-3">
          <Field label="Price">
            <MoneyInput value={price} step={0.01} onChange={setPrice} />
          </Field>
          <Segmented
            label="One-time or monthly"
            value={kind}
            onChange={setKind}
            options={[
              { id: "once", label: "Once" },
              { id: "monthly", label: "Monthly" },
            ]}
          />
        </div>
        <Button type="submit" className="w-full" disabled={loading}>
          Check against my plan
        </Button>
      </form>
      {result && (
        <div className="settle mt-5 space-y-4">
          <div className={`rounded-2xl px-4 py-3 ${VERDICT_TEXT[result.verdict].style}`}>
            <p className="font-display text-[20px] font-bold tracking-tight">{VERDICT_TEXT[result.verdict].title}</p>
            <ul className="num mt-1 space-y-0.5 text-[14px]">
              {result.kind === "monthly" && (
                <li>
                  {moneyExact(result.price)} a month is {money(result.cost)} over the next {result.months} months
                </li>
              )}
              <li>Left to spend this week: {money(result.weeklyRoom)}</li>
              {result.verdict === "tradeoff" && (
                <li>
                  Weekly safe spend goes from {money(result.safeWeekly)} to {money(result.newSafeWeekly)}
                </li>
              )}
              {result.verdict === "not-yet" && <li>Short by {money(result.gap)}</li>}
              {result.verdict === "not-yet" && result.extraPerPaycheque > 0 && <li>Or save {money(result.extraPerPaycheque)} more per paycheque</li>}
            </ul>
            <p className="mt-1.5 text-[12px] opacity-80">Decided by the planner's math, not by AI.</p>
          </div>
          {loading ? <Thinking label="Wingmo is thinking" /> : explain && <AiAnswerView answer={explain.answer} allowed={explain.allowed} />}
        </div>
      )}
    </Panel>
  );
}

function Chat({ draft, clearDraft }: { draft: string; clearDraft: () => void }) {
  const { context, prefs, merchants, people, router } = useApp();
  const [msgs, setMsgs] = useState<Msg[]>(saved);
  const [text, setText] = useState("");
  const [override, setOverride] = useState<Privacy | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const sentDraft = useRef(false);

  useEffect(() => {
    saved = msgs;
    end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs]);

  const live = useMemo(() => classifyQuestion(text, merchants), [text, merchants]);
  const tag: Privacy = override ?? live.privacy;

  const send = async (q: string, forced: Privacy | null = override) => {
    const question = q.trim();
    if (!question || busy) return;
    setBusy(true);
    setText("");
    setOverride(null);
    let { privacy, reason } = classifyQuestion(question, merchants);
    if (forced) {
      privacy = forced;
      reason = "You chose this";
    } else if (!classifyQuestion(question, merchants).sure) {
      const second = await classifyOnDevice(question);
      if (second) {
        privacy = second;
        reason = "Gemini Nano tagged it, on your device";
      }
    }
    const you: Msg = { id: crypto.randomUUID(), role: "you", text: question, privacy, reason };
    const history: ChatTurn[] = msgs.map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m, you]);
    try {
      const sensitive = { merchants, people };
      const result =
        privacy === "private" ? await askPrivate(context, question, history, prefs.tone, sensitive) : await askGeneral(question, prefs.tone, sensitive);
      setMsgs((m) => [...m, { id: crypto.randomUUID(), role: "wingmo", text: result.answer.text, result, privacy }]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (draft && !sentDraft.current) {
      sentDraft.current = true;
      clearDraft();
      send(draft);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const local = deviceReady();
  const hint =
    tag === "private"
      ? local
        ? "Private: answered by Gemini Nano on your device."
        : router.cloud
          ? "Private: Nano isn't available, so only a rounded summary can go to the cloud. You'll see it first."
          : "Private: stays on your device."
      : "General: goes to Gemini in the cloud as typed. Nothing about you is attached.";

  return (
    <Panel className="flex min-h-[520px] flex-col">
      <Heading
        aside={
          msgs.length > 0 && (
            <button type="button" className="text-[13px] text-muted hover:text-ink" onClick={() => setMsgs([])}>
              Clear
            </button>
          )
        }
      >
        Chat
      </Heading>
      <div className="flex-1 space-y-4 overflow-y-auto pb-2" aria-live="polite">
        {msgs.length === 0 && (
          <div className="py-4">
            <p className="text-[14px] text-muted">Try one of these:</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s, null)}
                  className="rounded-full border border-line bg-ground px-3 py-1.5 text-left text-[13px] hover:border-[#c9cec8]"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m) =>
          m.role === "you" ? (
            <div key={m.id} className="settle flex flex-col items-end">
              <p className="max-w-[85%] rounded-[18px] rounded-br-md bg-ink px-4 py-2.5 text-[15px] text-ground">{m.text}</p>
              <span className={`mt-1 inline-flex items-center gap-1 text-[11px] ${m.privacy === "private" ? "text-jade-deep" : "text-slate"}`}>
                {m.privacy === "private" ? <ChipIcon /> : <CloudIcon />}
                {m.privacy === "private" ? "Private" : "General"}, {m.reason.toLowerCase()}
              </span>
            </div>
          ) : (
            <div key={m.id} className="flex gap-3">
              <WingmoAvatar className="mt-0.5 h-7 w-7" />
              <div className="min-w-0 flex-1">
                <AiAnswerView
                  answer={m.result.answer}
                  allowed={m.result.allowed}
                  footnote={m.privacy === "general" && m.result.answer.route !== "template" ? "General info, not advice. Yearly limits change, check canada.ca." : undefined}
                />
              </div>
            </div>
          ),
        )}
        {busy && (
          <div className="flex gap-3">
            <WingmoAvatar className="h-7 w-7" />
            <Thinking label="Wingmo is thinking" />
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="mt-3 border-t border-line pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <div className="flex gap-2">
          <TextInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about your money, or about money in general" aria-label="Your question" />
          <Button type="submit" disabled={busy || !text.trim()}>
            Send
          </Button>
        </div>
        {text.trim() && (
          <p className={`mt-2 flex flex-wrap items-center gap-x-2 text-[12px] ${tag === "private" ? "text-jade-deep" : "text-slate"}`}>
            {tag === "private" ? <ChipIcon /> : <CloudIcon />}
            <span>{hint}</span>
            <button
              type="button"
              className="font-medium text-ink underline underline-offset-2"
              onClick={() => setOverride(tag === "private" ? "general" : "private")}
            >
              {tag === "private" ? "It's a general question" : "Keep it private"}
            </button>
          </p>
        )}
      </form>
    </Panel>
  );
}
