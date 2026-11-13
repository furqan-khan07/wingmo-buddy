import { coarse } from "../money";

/**
 * The number guard. The model is told never to compute numbers, but telling
 * isn't checking: every dollar figure and percentage in a reply has to match a
 * number the app computed (or its rounded, privacy-safe version). Anything
 * else is flagged in the UI as "not from your numbers".
 */

export type GuardResult = { ok: boolean; unverified: string[] };

const FIGURE = /(-?\$\s?\d[\d,]*(?:\.\d+)?k?)|(\b\d+(?:\.\d+)?\s?%)/gi;

function value(token: string): number {
  const t = token.replace(/[$,\s]/g, "").toLowerCase();
  if (t.endsWith("%")) return Number(t.slice(0, -1));
  if (t.endsWith("k")) return Number(t.slice(0, -1)) * 1000;
  return Number(t);
}

export function findFigures(text: string): { token: string; index: number }[] {
  return [...text.matchAll(FIGURE)].map((m) => ({ token: m[0], index: m.index ?? 0 }));
}

/**
 * `allowed` is every number the app computed for this answer. A figure passes
 * if it's within a dollar of one of them, or equals its coarse (rounded) form.
 */
export function checkFigures(text: string, allowed: number[], allowedPercents: number[] = []): GuardResult {
  const ok = new Set<number>();
  for (const n of allowed) {
    if (!Number.isFinite(n)) continue;
    const r = Math.round(Math.abs(n));
    ok.add(r);
    ok.add(Math.abs(coarse(r)));
  }
  const unverified: string[] = [];
  for (const { token } of findFigures(text)) {
    const v = Math.abs(value(token));
    if (!Number.isFinite(v)) continue;
    // A percentage passes only if the app computed that exact percentage; it's never matched against dollar amounts.
    if (token.trim().endsWith("%")) {
      if (!allowedPercents.some((p) => Math.abs(p - v) < 0.5)) unverified.push(token.trim());
      continue;
    }
    const r = Math.round(v);
    const pass = ok.has(r) || ok.has(r - 1) || ok.has(r + 1) || ok.has(Math.floor(v)) || ok.has(Math.ceil(v));
    if (!pass) unverified.push(token.trim());
  }
  return { ok: unverified.length === 0, unverified };
}
