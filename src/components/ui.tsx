import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

/** Small shared building blocks. Kept plain on purpose. */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "quiet" | "line" | "danger"; size?: "sm" | "md" };

export function Button({ variant = "primary", size = "md", className = "", ...rest }: ButtonProps) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-full font-medium transition-[background,color,box-shadow] duration-150 disabled:cursor-not-allowed disabled:opacity-50";
  const sizes = { sm: "h-8 px-3.5 text-[13px]", md: "h-10 px-5 text-[14px]" };
  const variants = {
    primary: "bg-ink text-ground hover:bg-[#2a2e37]",
    quiet: "text-ink hover:bg-ink/[0.06]",
    line: "border border-line bg-paper text-ink hover:border-[#c9cec8]",
    danger: "border border-[#e7c9c3] bg-paper text-[#9b2c1d] hover:bg-[#fbecea]",
  };
  return <button type="button" className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...rest} />;
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[22px] border border-line bg-paper p-5 sm:p-6 ${className}`}>{children}</section>;
}

export function Heading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="font-display text-[19px] font-bold tracking-tight">{children}</h2>
      {aside}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-faint">{hint}</span>}
    </label>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const extra = props.className ?? "";
  // Callers can override the default size without fighting class order.
  const width = /(^|\s)(max-)?w-/.test(extra) ? "" : "w-full";
  const height = /(^|\s)h-/.test(extra) ? "" : "h-10";
  return (
    <input
      {...props}
      className={`${height} ${width} rounded-xl border border-line bg-paper px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-jade-deep ${extra}`}
    />
  );
}

/** A number input with an optional "$" prefix. Empty means 0. */
export function MoneyInput({
  value,
  onChange,
  prefix = "$",
  step = 1,
  ...rest
}: { value: number; onChange: (n: number) => void; prefix?: string; step?: number } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <div className="flex h-10 items-center rounded-xl border border-line bg-paper px-3 focus-within:border-jade-deep">
      {prefix && <span className="mr-1 text-faint">{prefix}</span>}
      <input
        {...rest}
        type="number"
        inputMode="decimal"
        step={step}
        min={0}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))}
        className="num h-full w-full bg-transparent text-[14px] outline-none"
      />
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full border border-line bg-paper p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`h-7 rounded-full px-3 text-[13px] font-medium transition-colors ${
            value === o.id ? "bg-ink text-ground" : "text-muted hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-[14px] font-medium">{label}</span>
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-6 w-10 rounded-full bg-line transition-colors peer-checked:bg-jade-deep peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-jade-deep" />
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-paper shadow-sm transition-transform peer-checked:translate-x-4" />
      </span>
    </label>
  );
}

export function Thinking({ label = "Thinking" }: { label?: string }) {
  return (
    <span className="thinking inline-flex items-center gap-1 text-[13px] text-muted" role="status">
      {label}
      <span>.</span>
      <span>.</span>
      <span>.</span>
    </span>
  );
}

export function Bar({ value, max, marker, tone = "jade" }: { value: number; max: number; marker?: number; tone?: "jade" | "amber" }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const m = marker !== undefined && max > 0 ? Math.min(100, (marker / max) * 100) : undefined;
  return (
    <div className="relative h-2.5 w-full rounded-full bg-[#eceeea]">
      <div
        className={`h-full rounded-full transition-[width] duration-500 ${tone === "amber" ? "bg-amber" : "bg-jade"}`}
        style={{ width: `${pct}%` }}
      />
      {m !== undefined && <div className="absolute -top-1 h-4.5 w-0.5 rounded bg-ink/60" style={{ left: `${m}%` }} title="Where you'd be at an even pace" />}
    </div>
  );
}
