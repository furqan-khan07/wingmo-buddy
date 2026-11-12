/** Money formatting and the rounding rules the planner promises. */

export const cents = (n: number) => Math.round(n * 100) / 100;

/** "$1,234" (whole dollars). */
export function money(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.round(Math.abs(n)).toLocaleString("en-CA")}`;
}

/** "$12.99" (always two decimals). */
export function moneyExact(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Coarse rounding for anything that might leave the device. Small amounts go to
 * the nearest $5, mid-size to $10, big ones to $50, so a summary can't be
 * matched back to a single transaction.
 */
export function coarse(n: number): number {
  const a = Math.abs(n);
  const step = a < 100 ? 5 : a < 1000 ? 10 : 50;
  return Math.sign(n) * Math.round(a / step) * step;
}
