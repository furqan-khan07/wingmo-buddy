import { addDays, daysBetween, seasonOf, startOfWeek, toDate } from "../dates";
import type { PlanInput } from "../planner/plan";

/**
 * Fictional sample data for "try it with sample data".
 *
 * Nothing here is real: the student, the employer, the landlord, the friends
 * and every amount are made up. The files are generated relative to today so
 * the weekly check-in and the planner always have a "this week" to talk about,
 * and they're written as two different bank CSV layouts so the sample goes
 * through the exact same import code as a real export would.
 *
 * The random numbers come from a fixed seed, so the same day always produces
 * the same statements.
 */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Row = { date: string; text: string; amount: number; memo?: string }; // amount: + out, - in

export type SampleTimeline = {
  dataStart: string;
  workStart: string;
  workEnd: string;
  firstPayday: string;
  studyStart: string;
  studyEnd: string;
};

/** A 16-week work term about ten weeks in, then a 16-week study term. */
export function sampleTimeline(today: string): SampleTimeline {
  const workStart = startOfWeek(addDays(today, -70));
  const workEnd = addDays(workStart, 16 * 7 - 3); // a Friday
  const studyStart = startOfWeek(addDays(workEnd, 17)); // the Monday about two weeks later
  return {
    dataStart: addDays(workStart, -42),
    workStart,
    workEnd,
    firstPayday: addDays(workStart, 11), // Friday of week two
    studyStart,
    studyEnd: addDays(studyStart, 16 * 7 - 3),
  };
}

export const SAMPLE_NET_PAY = 1989.4;

export function generateSample(today: string): { files: { name: string; text: string }[]; plan: PlanInput } {
  const tl = sampleTimeline(today);
  const rand = rng(Number(today.replace(/-/g, "")));
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const between = (lo: number, hi: number) => Math.round((lo + rand() * (hi - lo)) * 100) / 100;

  const chequing: Row[] = [];
  const card: Row[] = [];
  const inWork = (d: string) => d >= tl.workStart && d <= tl.workEnd;

  // Walk day by day from the start of the data to today.
  const days = daysBetween(tl.dataStart, today);
  const latestMonth = today.slice(0, 7);
  for (let i = 0; i <= days; i++) {
    const d = addDays(tl.dataStart, i);
    const dt = toDate(d);
    const dom = dt.getUTCDate();
    const dow = dt.getUTCDay(); // 0 Sun … 6 Sat
    const working = inWork(d);
    const weekend = dow === 0 || dow === 6;

    // ---- chequing: pay, rent, phone, fees, e-transfers ----
    if (working && d >= tl.firstPayday && daysBetween(tl.firstPayday, d) % 14 === 0) {
      chequing.push({ date: d, text: "PAYROLL DEPOSIT NORTHWIND ROBOTICS", amount: -SAMPLE_NET_PAY });
      chequing.push({ date: d, text: "TRANSFER TO SAVINGS", amount: 900, memo: "auto" });
    }
    if (dom === 1) chequing.push({ date: d, text: "PAD RENT MAPLE HOUSE", amount: 925, memo: "rent" });
    if (dom === 14) chequing.push({ date: d, text: "FREEDOM MOBILE", amount: 45.2 });
    if (dom === 28) chequing.push({ date: d, text: "MONTHLY ACCOUNT FEE", amount: 4.95 });
    if (dow === 5 && rand() < 0.22) chequing.push({ date: d, text: "INTERAC e-Transfer To: Priya S.", amount: between(12, 26), memo: "pizza split" });
    if (dow === 2 && rand() < 0.12) chequing.push({ date: d, text: "INTERAC e-Transfer From: Dev P.", amount: -between(15, 40), memo: "concert" });

    // ---- credit card: subscriptions ----
    if (dom === 2) card.push({ date: d, text: "NETFLIX.COM", amount: d.slice(0, 7) === latestMonth ? 18.99 : 16.49 });
    if (dom === 6) card.push({ date: d, text: "SPOTIFY P1A2B3C4", amount: 11.99 });
    if (dom === 12) card.push({ date: d, text: "APPLE MUSIC", amount: 10.99 });
    if (dom === 9) card.push({ date: d, text: "GOODLIFE FITNESS", amount: 32.99 });
    if (dom === 4 && d.slice(0, 7) === latestMonth) card.push({ date: d, text: "CRAVE", amount: 9.99 }); // the free trial just ended

    // ---- credit card: day-to-day ----
    if (dow === 6 || (dow === 3 && rand() < 0.35)) card.push({ date: d, text: "FRESHCO #2241", amount: between(32, 78) });
    if (dow === 0 && rand() < 0.3) card.push({ date: d, text: "T&T SUPERMARKET #017", amount: between(41, 88) });
    if (!weekend && rand() < (working ? 0.55 : 0.35)) card.push({ date: d, text: "TIM HORTONS #4521", amount: between(2.1, 6.8) });
    if (working && !weekend && rand() < 0.2) card.push({ date: d, text: "STARBUCKS #10392", amount: between(5.5, 8.4) });
    if (working && (dow === 4 || dow === 5) && rand() < 0.55) card.push({ date: d, text: "UBER EATS", amount: between(23, 41) });
    if (!working && dow === 5 && rand() < 0.3) card.push({ date: d, text: "UBER EATS", amount: between(19, 30) });
    if (working && dow === 1 && rand() < 0.8) card.push({ date: d, text: "PRESTO AUTOLOAD", amount: 40 });
    if (weekend && rand() < 0.18) card.push({ date: d, text: pick(["SQ *DUMPLING DYNASTY", "OSMOW'S SHAWARMA", "PIZZA NOVA #88"]), amount: between(14, 32) });
    if (rand() < 0.08) card.push({ date: d, text: "MAGPIE BREAD BAR", amount: between(4.5, 11) });
    if (rand() < 0.07) card.push({ date: d, text: "SQ *HAPPY LEMON", amount: between(6.2, 8.9) });
    if (rand() < 0.05) card.push({ date: d, text: "THE DAILY GRIND HOUSE", amount: between(4.2, 7.9) });
    if (rand() < 0.06) card.push({ date: d, text: "AMZN Mktp CA*2X8Y7", amount: between(14, 58) });
    if (weekend && rand() < 0.07) card.push({ date: d, text: "CINEPLEX 7123", amount: 18.5 });
    if (dow === 3 && i % 14 < 7) card.push({ date: d, text: "MAPLE COIN LAUNDRY", amount: 6.5 });
    if (weekend && rand() < 0.06) card.push({ date: d, text: "NORTHSTAR CLIMBING", amount: 22 });
    if (rand() < 0.03) card.push({ date: d, text: "GAMEDAY COMICS", amount: between(9, 24) });
    if (!working && !weekend && rand() < 0.1) card.push({ date: d, text: "CAMPUS PRINT SHOP", amount: between(2.4, 6.6) });
  }

  // One-offs that the insights should catch.
  const at = (offset: number) => addDays(today, -offset);
  card.push({ date: at(24), text: "BEST BUY #941", amount: 389.99 }); // big one-off
  card.push({ date: at(9), text: "UNIQLO EATON CENTRE", amount: 49.9 }); // charged twice
  card.push({ date: at(9), text: "UNIQLO EATON CENTRE", amount: 49.9 });
  card.push({ date: at(31), text: "LUCKY'S BIKE REPAIR", amount: 64.5 });
  card.push({ date: at(17), text: "STEAM PURCHASE", amount: 21.49 });
  card.push({ date: at(17), text: "FOREIGN TRANSACTION FEE", amount: 0.54 });
  card.push({ date: at(45), text: "COSTCO WHOLESALE #535", amount: 138.62 });

  // Pay the card off from chequing on the 3rd of each month (last month's purchases).
  const byMonth = new Map<string, number>();
  for (const r of card) byMonth.set(r.date.slice(0, 7), (byMonth.get(r.date.slice(0, 7)) ?? 0) + r.amount);
  for (let i = 0; i <= days; i++) {
    const d = addDays(tl.dataStart, i);
    if (toDate(d).getUTCDate() !== 3) continue;
    const prev = addDays(d, -5).slice(0, 7);
    const owed = Math.round((byMonth.get(prev) ?? 0) * 100) / 100;
    if (owed <= 0) continue;
    chequing.push({ date: d, text: "CREDIT CARD PAYMENT VISA", amount: owed });
    card.push({ date: d, text: "PAYMENT - THANK YOU", amount: -owed });
  }

  const sortRows = (rows: Row[]) => rows.sort((a, b) => a.date.localeCompare(b.date));

  // Chequing: a header row, M/D/YYYY dates, one signed column (spending negative). Like a Tangerine export.
  const mdy = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}/${iso.slice(0, 4)}`;
  const chequingCsv = [
    "Transaction date,Transaction,Name,Memo,Amount",
    ...sortRows(chequing).map(
      (r) => `${mdy(r.date)},${r.amount > 0 ? "DEBIT" : "CREDIT"},${csvField(r.text)},${csvField(r.memo ?? "")},${(-r.amount).toFixed(2)}`,
    ),
  ].join("\n");

  // Card: no header, MM/DD/YYYY, separate debit and credit columns, then a running balance. Like a TD export.
  let balance = 0;
  const pad = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
  const cardCsv = sortRows(card)
    .map((r) => {
      balance = Math.round((balance + r.amount) * 100) / 100;
      const debit = r.amount > 0 ? r.amount.toFixed(2) : "";
      const credit = r.amount < 0 ? (-r.amount).toFixed(2) : "";
      return `${pad(r.date)},${csvField(r.text)},${debit},${credit},${balance.toFixed(2)}`;
    })
    .join("\n");

  const plan: PlanInput = {
    savings: 7600,
    buffer: 500,
    terms: [
      {
        id: "sample-work",
        kind: "work",
        label: `${seasonOf(addDays(tl.workStart, 56))} co-op term`,
        start: tl.workStart,
        end: tl.workEnd,
        pay: { mode: "hourly", hourly: 34, hoursPerWeek: 37.5, takeHomePct: 78, frequency: "biweekly", firstPayday: tl.firstPayday },
        monthlyFixed: 1100,
      },
      {
        id: "sample-study",
        kind: "study",
        label: `${seasonOf(addDays(tl.studyStart, 56))} study term`,
        start: tl.studyStart,
        end: tl.studyEnd,
        upfront: 4200,
        monthlyFixed: 1050,
        monthlyFlexible: 420,
      },
    ],
    goals: [{ id: "sample-goal", name: "Reading week trip", amount: 350, by: addDays(tl.studyStart, 45) }],
  };

  return {
    files: [
      { name: "sample-chequing.csv", text: chequingCsv },
      { name: "sample-credit-card.csv", text: cardCsv },
    ],
    plan,
  };
}

function csvField(s: string): string {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
