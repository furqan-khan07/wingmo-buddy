import { useRef, useState } from "react";
import { Timeline } from "../components/Timeline";
import { Button } from "../components/ui";
import { firebaseConfigured } from "../lib/ai/firebase";
import { addDays } from "../lib/dates";
import type { Term } from "../lib/planner/plan";
import type { ImportResult } from "../lib/statements/transactions";
import { useApp } from "../state/app";

/** First screen: what this is, and two ways in. No sign-up. */
export function Welcome({ onOpenPrivacy, onOpenAccount }: { onOpenPrivacy: () => void; onOpenAccount: () => void }) {
  const { startDemo, importFiles, today } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [results, setResults] = useState<ImportResult[]>([]);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);

  const handle = async (files: FileList | null) => {
    if (!files?.length) return;
    setResults(await importFiles([...files]));
  };

  // An illustration of the co-op rhythm, around today's date.
  const t0 = addDays(today, -60);
  const example: Term[] = [
    { id: "a", kind: "work", label: "Work term", start: t0, end: addDays(t0, 112), monthlyFixed: 0 },
    { id: "b", kind: "study", label: "Study term", start: addDays(t0, 126), end: addDays(t0, 238), monthlyFixed: 0 },
    { id: "c", kind: "work", label: "Work term", start: addDays(t0, 252), end: addDays(t0, 364), monthlyFixed: 0 },
  ];
  const failed = results.filter((r) => !r.ok);

  return (
    <div
      className={`rounded-[28px] transition-colors ${dragging ? "bg-jade-wash/60" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handle(e.dataTransfer.files);
      }}
    >
      <section className="grid gap-10 pt-6 md:grid-cols-[1.1fr_1fr] md:items-center md:pt-14">
        <div>
          <h1 className="max-w-[16ch] font-display text-[40px] font-extrabold leading-[1.02] tracking-[-0.025em] sm:text-[56px]">
            Make work-term pay last the whole study term.
          </h1>
          <p className="mt-5 max-w-[52ch] text-[17px] leading-relaxed text-muted">
            Wingmo Buddy is a money planner for co-op students. It works out how much of each paycheque to set aside, what's safe to spend every week,
            and answers money questions. It reads your bank's CSV export right here in your browser.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button
              onClick={async () => {
                setLoading(true);
                await startDemo();
              }}
              disabled={loading}
              className="h-12 px-6 text-[15px]"
            >
              {loading ? "Opening the demo" : "Try the demo"}
            </Button>
            <Button variant="line" onClick={() => input.current?.click()}>
              Import a bank CSV
            </Button>
            <input ref={input} type="file" accept=".csv,text/csv" multiple className="hidden" onChange={(e) => handle(e.target.files)} />
          </div>
          <p className="mt-3 text-[13px] text-faint">
            No login. The demo is a made-up co-op student with made-up statements, ready to explore.
            {firebaseConfigured && (
              <>
                {" "}
                <button type="button" onClick={onOpenAccount} className="font-medium text-muted underline underline-offset-2 hover:text-ink">
                  Have an account? Sign in
                </button>
              </>
            )}
          </p>
          {failed.length > 0 && (
            <div className="mt-4 rounded-2xl bg-amber-wash p-3 text-[13px] text-amber" role="alert">
              {failed.map((r) => (
                <p key={r.file}>
                  <span className="font-medium">{r.file}:</span> {!r.ok && r.reason}
                </p>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-[24px] border border-line bg-paper p-6">
          <Timeline terms={example} today={today} />
          <p className="mt-5 text-[15px] leading-relaxed">
            Four months of paycheques, then four months with none, and tuition is due on the first day. Wingmo plans across the whole cycle, not just this
            month.
          </p>
        </div>
      </section>

      <section className="mt-16 grid gap-8 border-t border-line pt-10 md:grid-cols-3">
        <Point color="bg-jade" title="Your money stays on your device">
          Statements are parsed and stored in this browser. Questions about your money run on Gemini Nano, built into Chrome, when your computer has it.
        </Point>
        <Point color="bg-slate" title="The cloud sees only what you approve">
          No Nano? Gemini in the cloud gets a rounded summary instead, with no merchants, dates or names, and you see the exact text first.
        </Point>
        <Point color="bg-faint" title="The math never comes from a model">
          Every number is computed by tested code. The AI only explains it, and any figure it makes up gets marked.
        </Point>
      </section>
      <p className="mt-8 text-[13px] text-muted">
        Drop CSV files anywhere on this page.{" "}
        <button type="button" onClick={onOpenPrivacy} className="font-medium text-ink underline underline-offset-2">
          How privacy works
        </button>
      </p>
    </div>
  );
}

function Point({ color, title, children }: { color: string; title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2.5">
        <span className={`h-2.5 w-2.5 rounded-full ${color}`} />
        <h2 className="font-display text-[17px] font-bold tracking-tight">{title}</h2>
      </div>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">{children}</p>
    </div>
  );
}
