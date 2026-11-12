import { useEffect, useRef, useState } from "react";
import { shortDate } from "../lib/dates";
import { money } from "../lib/money";
import type { Plan } from "../lib/planner/plan";

/**
 * Your balance if you follow the plan: it climbs with each paycheque, drops
 * when tuition hits, and drains slowly through the study term to the buffer.
 */
export function ProjectionChart({ plan }: { plan: Plan }) {
  const pts = plan.projection;
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLElement>(null);
  const [W, setW] = useState(320);
  // Draw at the real pixel width so the labels stay readable at any size.
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  if (pts.length < 2) return null;

  const H = 190;
  const pad = { l: 8, r: 8, t: 16, b: 22 };
  const values = pts.map((p) => p.balance);
  const max = Math.max(...values, plan.buffer) * 1.08;
  const min = Math.min(0, ...values);
  const x = (i: number) => pad.l + (i / (pts.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min || 1)) * (H - pad.t - pad.b);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join("");
  const area = `${line}L${x(pts.length - 1)},${y(min)}L${x(0)},${y(min)}Z`;
  const studyIdx = plan.studyTerm ? pts.findIndex((p) => p.date >= plan.studyTerm!.start) : -1;
  const h = hover !== null ? pts[hover] : null;

  return (
    <figure ref={box} className="w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block touch-none"
        role="img"
        aria-label={`Projected balance from ${money(pts[0].balance)} today to ${money(pts[pts.length - 1].balance)} on ${shortDate(pts[pts.length - 1].date)}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const rel = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((rel - pad.l) / (W - pad.l - pad.r)) * (pts.length - 1));
          setHover(Math.max(0, Math.min(pts.length - 1, i)));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {studyIdx > 0 && (
          <rect x={x(studyIdx)} y={pad.t - 8} width={x(pts.length - 1) - x(studyIdx)} height={H - pad.b - pad.t + 8} fill="var(--slate-wash)" opacity="0.55" rx="8" />
        )}
        <line x1={pad.l} x2={W - pad.r} y1={y(plan.buffer)} y2={y(plan.buffer)} stroke="var(--faint)" strokeDasharray="3 4" strokeWidth="1" />
        {min < 0 && <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--amber)" strokeWidth="1" />}
        <path d={area} fill="var(--jade)" opacity="0.10" />
        <path d={line} fill="none" stroke="var(--jade-deep)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
        {h && hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t - 6} y2={H - pad.b} stroke="var(--ink)" strokeWidth="1" opacity="0.25" />
            <circle cx={x(hover)} cy={y(h.balance)} r="4.5" fill="var(--paper)" stroke="var(--jade-deep)" strokeWidth="2" />
          </g>
        )}
        <text x={pad.l} y={H - 6} fontSize="11" fill="var(--faint)">
          {shortDate(pts[0].date)}
        </text>
        {studyIdx > 0 && (
          <text x={x(studyIdx) + 6} y={pad.t + 4} fontSize="11" fill="var(--slate)">
            study term
          </text>
        )}
        <text x={W - pad.r} y={H - 6} fontSize="11" fill="var(--faint)" textAnchor="end">
          {shortDate(pts[pts.length - 1].date, pts[0].date)}
        </text>
        <text x={W - pad.r} y={y(plan.buffer) - 5} fontSize="11" fill="var(--muted)" textAnchor="end">
          buffer {money(plan.buffer)}
        </text>
      </svg>
      <figcaption className="num mt-1 h-5 text-[13px] text-muted">
        {h ? (
          <>
            {shortDate(h.date, plan.today)}: <span className="font-medium text-ink">{money(h.balance)}</span>
          </>
        ) : (
          "Balance if you stick to the plan. Hover to see a week."
        )}
      </figcaption>
    </figure>
  );
}
