/**
 * The Wingmo mark (a lopsided "w" with a jade coin on the middle peak).
 * Brand asset from wingmo.app, pre-dates the hackathon.
 */

const W_PATH =
  "M2 6C4 22 10 34 18 34C23 34 26.5 30 29 25C31 30 34 33 39 33C47 33 53 23 58 9C54 12 51 13 48 12C47 18 45 23 41 23C38 23 36.5 20 35.5 15C37.5 13 38.5 10.5 38 8C36.5 4 31 3.5 28.5 7C27.5 8.5 27.3 10.5 28 12.5C27 19 24 24 20 24C15 24 12 16 11 8C8 9 5 8.5 2 6Z";

export function WingmoMark({ className = "", ink = "#12141a", gap = "#f6f7f4" }: { className?: string; ink?: string; gap?: string }) {
  const c = { cx: 33.2, cy: 9.6, r: 5.6, edge: 1.3 };
  return (
    <svg viewBox="0 0 60 36" className={className} aria-hidden="true">
      <path d={W_PATH} fill={ink} />
      <circle cx={c.cx} cy={c.cy + c.edge} r={c.r} fill="#1b9a7c" stroke={gap} strokeWidth="1.6" />
      <rect x={c.cx - c.r} y={c.cy} width={c.r * 2} height={c.edge} fill="#1b9a7c" />
      <circle cx={c.cx} cy={c.cy} r={c.r} fill="#2ec4a0" />
      <circle cx={c.cx} cy={c.cy} r={c.r - 1.5} fill="none" stroke="#1b9a7c" strokeWidth="0.9" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <WingmoMark className="h-6 w-10" />
      <span className="font-display text-[19px] font-extrabold tracking-tight">
        wingmo <span className="font-semibold text-muted">buddy</span>
      </span>
    </span>
  );
}

export function WingmoAvatar({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full bg-ink ${className}`}>
      <WingmoMark className="w-[70%]" ink="#f6f7f4" gap="#12141a" />
    </span>
  );
}
