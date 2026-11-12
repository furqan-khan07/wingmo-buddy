/**
 * Date helpers. Everything is a plain "YYYY-MM-DD" string and all arithmetic
 * happens in UTC, so a plan computed in Waterloo and one computed in Vancouver
 * give the same numbers.
 */

export const DAY_MS = 86_400_000;

/** Average month length, used to turn monthly costs into daily ones. */
export const DAYS_PER_MONTH = 365.25 / 12;

export function toDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

export function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayIso(now: Date = new Date()): string {
  // The user's calendar day, not UTC's: someone at 9pm in Toronto is still on "today".
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return toIso(new Date(toDate(iso).getTime() + days * DAY_MS));
}

/** Whole days from a to b (negative if b is earlier). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY_MS);
}

export function minIso(a: string, b: string): string {
  return a < b ? a : b;
}

export function maxIso(a: string, b: string): string {
  return a > b ? a : b;
}

/** Monday of the week containing `iso`. */
export function startOfWeek(iso: string): string {
  const dow = toDate(iso).getUTCDay(); // 0 = Sunday
  return addDays(iso, dow === 0 ? -6 : 1 - dow);
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function addMonths(iso: string, months: number): string {
  const d = toDate(iso);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return toIso(target);
}

export function lastDayOfMonth(iso: string): string {
  const d = toDate(iso);
  return toIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "Nov 9" (adds the year only if it isn't the current one). */
export function shortDate(iso: string, today?: string): string {
  const d = toDate(iso);
  const label = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  if (today && today.slice(0, 4) !== iso.slice(0, 4)) return `${label}, ${d.getUTCFullYear()}`;
  return label;
}

export function monthName(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

/** Fall / Winter / Spring, the way Canadian schools name terms. */
export function seasonOf(iso: string): string {
  const m = toDate(iso).getUTCMonth() + 1;
  if (m >= 9) return "Fall";
  if (m >= 5) return "Spring";
  return "Winter";
}
