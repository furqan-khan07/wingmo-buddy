import { useState } from "react";
import type { AiAnswer, Route } from "../lib/ai/router";
import { checkFigures, findFigures } from "../lib/privacy/guard";

/**
 * Where an answer came from, said plainly. Jade = on your device, slate =
 * cloud, grey = the app wrote it without a model.
 */

export function routeLabel(a: Pick<AiAnswer, "route" | "privacy" | "redacted"> & { sortedNames?: boolean }): string {
  if (a.route === "device") return "On your device";
  if (a.route === "template") return "Written by the app, no AI";
  if (a.sortedNames) return "Cloud, merchant names only";
  if (a.redacted) return "Cloud, rounded summary only";
  return "Cloud, no personal data";
}

const EDGE: Record<Route, string> = {
  device: "border-l-jade",
  cloud: "border-l-slate",
  template: "border-l-[#c9cec8]",
};

export function RouteBadge({ route, label }: { route: Route; label: string }) {
  const style =
    route === "device" ? "bg-jade-wash text-jade-deep" : route === "cloud" ? "bg-slate-wash text-slate" : "bg-[#eceeea] text-muted";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium ${style}`}>
      {route === "device" ? <ChipIcon /> : route === "cloud" ? <CloudIcon /> : <PenIcon />}
      {label}
    </span>
  );
}

/** Highlights any dollar figure or percentage the app didn't compute. */
export function GuardedText({ text, allowed }: { text: string; allowed?: number[] }) {
  if (!allowed) return <>{text}</>;
  const { unverified } = checkFigures(text, allowed);
  if (!unverified.length) return <>{text}</>;
  const bad = new Set(unverified);
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const f of findFigures(text)) {
    if (!bad.has(f.token.trim())) continue;
    parts.push(text.slice(last, f.index));
    parts.push(
      <mark
        key={f.index}
        className="rounded bg-amber-wash px-0.5 text-amber underline decoration-dotted underline-offset-2"
        title="Not one of your numbers. The model was told not to make these up, so it's marked."
      >
        {f.token}
      </mark>,
    );
    last = f.index + f.token.length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

export function AiAnswerView({ answer, allowed, footnote }: { answer: AiAnswer; allowed?: number[]; footnote?: string }) {
  const [open, setOpen] = useState(false);
  // Cloud answers saw rounded numbers; the guard accepts those too.
  const guard = answer.privacy === "private" && answer.route !== "template" ? allowed : undefined;
  const flagged = guard ? checkFigures(answer.text, guard).unverified.length : 0;
  return (
    <div className={`settle border-l-[3px] pl-4 ${EDGE[answer.route]}`}>
      <p className="whitespace-pre-line text-[15px] leading-relaxed">
        <GuardedText text={answer.text} allowed={guard} />
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-muted">
        <RouteBadge route={answer.route} label={routeLabel(answer)} />
        {answer.route !== "template" && <span className="num">{(answer.ms / 1000).toFixed(1)}s</span>}
        {answer.sent && (
          <button type="button" onClick={() => setOpen((o) => !o)} className="font-medium text-slate underline-offset-2 hover:underline" aria-expanded={open}>
            {open ? "Hide what was sent" : "See what was sent"}
          </button>
        )}
      </div>
      {flagged > 0 && (
        <p className="mt-1.5 text-[12px] text-amber">
          {flagged === 1 ? "One number here isn't" : `${flagged} numbers here aren't`} from your data, so {flagged === 1 ? "it's" : "they're"} marked.
        </p>
      )}
      {answer.note && <p className="mt-1.5 text-[12px] text-muted">{answer.note}</p>}
      {footnote && <p className="mt-1.5 text-[12px] text-faint">{footnote}</p>}
      {open && answer.sent && (
        <pre className="settle mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-wash/60 p-3 font-sans text-[12px] leading-relaxed text-slate">
          {answer.sent}
        </pre>
      )}
    </div>
  );
}

export function ChipIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="4" y="4" width="8" height="8" rx="1.5" />
      <path d="M6.5 1.5v2M9.5 1.5v2M6.5 12.5v2M9.5 12.5v2M1.5 6.5h2M1.5 9.5h2M12.5 6.5h2M12.5 9.5h2" strokeLinecap="round" />
    </svg>
  );
}

export function CloudIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M4.5 12.5h7a3 3 0 0 0 .4-5.97A4 4 0 0 0 4.2 7.6 2.5 2.5 0 0 0 4.5 12.5Z" strokeLinejoin="round" />
    </svg>
  );
}

function PenIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M3 13l1-3.5L10.5 3a1.4 1.4 0 0 1 2 2L6 11.5 3 13Z" strokeLinejoin="round" />
    </svg>
  );
}
