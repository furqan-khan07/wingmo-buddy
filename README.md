# Wingmo Buddy

A money planner and buddy for Canadian co-op students, built on Firebase AI Logic hybrid inference: Gemini Nano on your device when Chrome has it, Gemini in the cloud when it doesn't.

Co-op money works in bursts. You get four months of paycheques, then four months with none, and tuition is due on the first day of the study term. Most budgeting apps think in calendar months, which is the wrong shape for that. Wingmo Buddy plans across the whole cycle. It tells you how much of each paycheque to set aside so the next study term is covered, and what's actually safe to spend each week until then.

You can import your bank's CSV export, or try it with a made-up student's statements. There's no account and no login. Your statements are parsed and stored in your browser, and they never go to a server.

**Live:** _hosted link goes here once deployed_

## What it does

- **Import.** Reads CSV exports from Canadian banks without knowing which bank it is: with or without a header, split debit/credit columns or one signed column, junk lines on top. Stored in IndexedDB on your device.
- **Sort.** Rules handle merchants they know (Tim Hortons, Presto, Netflix…). Gemini Nano sorts the rest using structured JSON output. If there's no Nano, the merchant names (only the names) can go to the cloud, but only after you opt in and see the list.
- **Insights.** Subscriptions, two-of-the-same subscriptions (Spotify and Apple Music), price bumps, free trials that turned paid, double charges, big one-offs, bank fees, and a short monthly recap.
- **Co-op planner.** You enter your work and study terms, pay (hourly or take-home), bills, tuition and goals. It works out the per-paycheque savings, the weekly safe-to-spend number and a balance projection to the end of the study term.
- **Can I afford it?** The planner decides yes, "yes with a trade-off" or not yet. The model explains the verdict in the tone you pick: chill, strict or roast.
- **Buddy chat and weekly check-in.** Ask about your money, or about money in general (TFSA vs FHSA, credit scores). The check-in compares this week's spending to the plan.

## How the hybrid AI is used

The core idea is a privacy router. Every AI request gets tagged before it runs, and the tag picks the Firebase AI Logic inference mode:

| Request | Example | Mode | What can leave the browser |
| --- | --- | --- | --- |
| Private, full detail | "why is my spending high this week?" | `ONLY_ON_DEVICE` | Nothing |
| Private, no Nano available | same question on a laptop without Nano | `PREFER_ON_DEVICE` with a redacted prompt | A rounded summary you've seen and approved |
| Unknown merchants (opt-in) | "Magpie Bread Bar" | `ONLY_ON_DEVICE`, or `PREFER_ON_DEVICE` with names only | Merchant names, nothing else |
| General | "TFSA vs FHSA for a student?" | `PREFER_IN_CLOUD` | The question as typed. Offline, Nano answers it instead |
| Ambiguous question | "hmm ok what now" | rules first, then Nano as a second opinion (`ONLY_ON_DEVICE`, enum output) | Nothing |

Why not just use `PREFER_ON_DEVICE` for everything? Because its cloud fallback would send the full private prompt. So the router checks Nano availability first (the same `LanguageModel.availability()` check the SDK makes). Then it builds two prompts: a full one for the device, and a redacted one for the cloud. The redacted one has category totals rounded to $5/$10/$50, and no merchants, dates, people's names, account numbers or term dates. Before anything goes, you see the exact text in a preview.

Every answer shows where it ran: **on your device** (jade), **cloud, rounded summary only** or **cloud, no personal data** (slate), or **written by the app** when no model ran. The Privacy panel keeps a log of every request, and for cloud requests it shows exactly what was sent.

The app also works fully without any model. The planner, insights and check-in are plain code, and every AI feature has a written fallback. There's a "pretend there's no on-device model" switch in the Privacy panel, so you can see the fallback on a machine that does have Nano.

## The model never does the math

Every number comes from deterministic code with unit tests (`src/lib/planner`, `src/lib/insights`). The model gets the numbers it's allowed to use, and a number guard checks its reply afterwards. Any dollar figure or percentage that the app didn't compute (or that isn't the rounded version of one) gets highlighted as "not one of your numbers". Rounding always goes the careful way: amounts to save round up, amounts you can spend round down.

## Privacy, concretely

- Statements are parsed in the browser and kept in IndexedDB. There's no backend, and "Delete everything" in the Privacy panel clears it.
- The production build ships a Content-Security-Policy that only allows network requests to Firebase AI Logic, App Check and reCAPTCHA. Even a bug couldn't send your data somewhere else.
- The cloud model only sees what the table above says, and only after you've seen it.
- People's names from e-transfers are never shown as merchants and are scrubbed from anything you type before it can be sent.
- Fonts are self-hosted, and there's no analytics.

## Run it locally

You need Node 20.19+ (or 22.12+) and a Firebase project. The app runs without Firebase too, just with written answers instead of AI.

```bash
git clone https://github.com/furqan-khan07/wingmo-buddy.git
cd wingmo-buddy
npm install
cp .env.example .env.local   # then fill it in, see below
npm run dev
```

Then open http://localhost:5173 and press "Try it with sample data".

### Firebase setup (free Spark plan, no billing)

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com). Google Analytics isn't needed.
2. Go to **AI Services > AI Logic > Get started** and choose the **Gemini Developer API**. This also turns on App Check enforcement for AI Logic.
3. Register a **web app** (Project settings > Your apps). Copy `apiKey`, `authDomain`, `projectId` and `appId` into `.env.local`.
4. **App Check:** in Security > App Check, register the web app with the reCAPTCHA provider and put the site key in `VITE_RECAPTCHA_SITE_KEY`. Add your hosting domain to the key's allowed domains, but not `localhost`.
5. **Local development:** set `VITE_APPCHECK_DEBUG=true`, open the app and copy the debug token from the browser console. Register it under App Check > Apps > Manage debug tokens. Debug mode is only ever turned on in dev builds.

### On-device AI (Gemini Nano)

You need Chrome on desktop, version 139 or newer, with enough disk space for the model. Open `chrome://on-device-internals` to check the model's status. If Wingmo says Nano can be downloaded, use **Privacy > Set up on-device AI**. Chrome only allows the download after a click. More detail is in Firebase's [hybrid web guide](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started).

### Commands

```bash
npm test          # unit tests: planner math, afford check, redaction, number guard, CSV parsing
npm run build     # type-check and production build
npm run preview   # serve the build with the production security headers
```

### Deploy

It's a static site. `firebase.json` is set up for Firebase Hosting (SPA rewrites plus the security headers):

```bash
npx firebase-tools login
npx firebase-tools use --add   # pick your Firebase project
npm run deploy                 # builds, then deploys to Firebase Hosting
```

## Code map

```
src/lib/statements   CSV parsing, merchant rules, fictional sample data
src/lib/planner      co-op term planner and the afford check (pure functions, tested)
src/lib/insights     subscriptions, flags, monthly facts, weekly check-in
src/lib/privacy      question tagging, redaction, number guard
src/lib/ai           Firebase + App Check setup, the privacy router, prompts, written fallbacks
src/views            Today, Spending, Planner, Ask
```

## What existed before the hackathon

I built this during #BuildHybridAI (from Nov 11, 2026). A few pieces came from my own earlier project, the Wingmo money check-up on wingmo.app:

- The bank CSV parser and merchant rules: `src/lib/statements/csv.ts`, `detect.ts`, `merchants.ts` and the test fixtures. They're ported as-is, except that unknown merchants now stay unsorted (so Nano can sort them) instead of going into "Other", and I fixed a rule that filed shawarma shops under phone and internet.
- The idea of the recurring-charge detection in `src/lib/insights/insights.ts`, which I rewrote here.
- The chill/strict/roast tone wording and the Wingmo logo.

That check-up used a different AI provider through a server route. None of that came over: all AI in this app goes through Firebase AI Logic in the browser. Everything else is new: the planner, the afford check, the privacy router, redaction, the number guard, the flags, the check-in, the sample data and the whole UI.

## License

Apache-2.0. See [LICENSE](LICENSE).

Wingmo Buddy is a planning tool, not financial advice.
