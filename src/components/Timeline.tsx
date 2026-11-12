import { daysBetween, shortDate } from "../lib/dates";
import type { Term } from "../lib/planner/plan";

/**
 * The co-op rhythm as one band: work terms (paycheques) in jade, study terms
 * (no pay) in slate, with today marked. It's the shape of the whole problem.
 */
export function Timeline({ terms, today }: { terms: Term[]; today: string }) {
  const sorted = [...terms].filter((t) => t.start && t.end && t.start <= t.end).sort((a, b) => a.start.localeCompare(b.start));
  if (!sorted.length) return null;
  const start = sorted[0].start < today ? sorted[0].start : today;
  const end = sorted[sorted.length - 1].end > today ? sorted[sorted.length - 1].end : today;
  const total = Math.max(1, daysBetween(start, end));
  const pos = (d: string) => (daysBetween(start, d) / total) * 100;
  const todayPos = pos(today);

  return (
    <div className="w-full" role="img" aria-label={`Terms: ${sorted.map((t) => `${t.label}, ${shortDate(t.start)} to ${shortDate(t.end)}`).join("; ")}`}>
      <div className="relative h-11">
        {sorted.map((t) => {
          const left = pos(t.start);
          const width = Math.max(1.5, pos(t.end) - left);
          const work = t.kind === "work";
          return (
            <div
              key={t.id}
              className={`absolute top-0 flex h-11 items-center overflow-hidden rounded-xl px-3 text-[12px] font-medium ${
                work ? "bg-jade-wash text-jade-deep" : "bg-slate-wash text-slate"
              }`}
              style={{ left: `${left}%`, width: `${width}%` }}
            >
              <span className="truncate">{t.label}</span>
            </div>
          );
        })}
        <div className="absolute -top-1.5 bottom-[-6px] w-0.5 rounded bg-ink" style={{ left: `${todayPos}%` }} aria-hidden="true" />
      </div>
      <div className="relative mt-1.5 h-4 text-[11px] text-faint">
        <span className="absolute left-0">{shortDate(start, today)}</span>
        <span
          className="absolute -translate-x-1/2 font-medium text-ink"
          style={{ left: `${Math.min(92, Math.max(8, todayPos))}%` }}
        >
          today
        </span>
        <span className="absolute right-0">{shortDate(end, today)}</span>
      </div>
    </div>
  );
}
