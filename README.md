# Wingmo Buddy

A money planner and buddy for Canadian co-op students, built on Firebase AI Logic hybrid inference: Gemini Nano on your device when Chrome has it, Gemini in the cloud when it doesn't.

Co-op money works in bursts. You get four months of paycheques, then four months with none, and tuition is due on the first day of the study term. Most budgeting apps think in calendar months, which is the wrong shape for that. Wingmo Buddy plans across the whole cycle. It tells you how much of each paycheque to set aside so the next study term is covered, and what's actually safe to spend each week until then.

You can import your bank's CSV export, or press **Try the demo** to explore with a made-up student's statements, no login needed. You don't need an account: your statements are parsed and stored in your browser. If you want your plan on another device, you can create an optional account. Its backup is end-to-end encrypted, so the server only ever holds ciphertext.

**Live:** https://wingmo-buddy.web.app (soon https://buddy.wingmo.app). **Demo link:** https://wingmo-buddy.web.app/?demo opens the made-up student straight away.

## What it does

- **Import.** Reads CSV exports from Canadian banks without knowing which bank it is: with or without a header, split debit/credit columns or one signed column, junk lines on top. Stored in IndexedDB on your device.
- **Sort.** Rules handle merchants they know (Tim Hortons, Presto, Netflix…). Gemini Nano sorts the rest using structured JSON output. If there's no Nano, the merchant names (only the names) can go to the cloud, but only after you opt in and see the list.
- **Insights.** Subscriptions, two-of-the-same subscriptions (Spotify and Apple Music), price bumps, free trials that turned paid, double charges, big one-offs, bank fees, and a short monthly recap.
- **Co-op planner.** You enter your work and study terms, pay (hourly or take-home), bills, tuition and goals. It works out the per-paycheque savings, the weekly safe-to-spend number and a balance projection to the end of the study term.
- **Can I afford it?** The planner decides yes, "yes with a trade-off" or not yet. The model explains the verdict in the tone you pick: chill, strict or roast.
- **Buddy chat and weekly check-in.** Ask about your money, or about money in general (TFSA vs FHSA, credit scores). The check-in compares this week's spending to the plan.
- **Optional account, encrypted sync.** Email/password or Google. Everything is encrypted on your device before upload. See below.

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

## Optional accounts: encrypted before upload

Guest mode is the default and doesn't even load the account code. If you sign in, Wingmo backs your data up to Firestore, but only after encrypting it in the browser, the same way password managers do it:

- Your password is stretched with PBKDF2-SHA256 (600,000 iterations, salted per user) into a master key on your device.
- Firebase Auth never sees your password. It gets a one-way HKDF output of the master key instead, so even the auth server can't rebuild your encryption key.
- A random AES-256-GCM data key encrypts the backup (JSON, gzipped). That key is stored wrapped twice: once with a key from your password, and once with a recovery key you're shown exactly once at sign-up.
- Firestore holds one document per user: ciphertext, wrapped keys, a revision number. The security rules (`firestore.rules`) only let you touch your own document. They also reject anything that isn't ciphertext, and they require every write to bump the revision. Two devices merge instead of overwriting each other.
- With Google sign-in there's no password to build a key from, so you pick a separate encryption passphrase. It never leaves the device.
- If you forget your password, the reset email gets you back into the account, and the recovery key opens the old backup. Without either one, nobody can open it, us included. The app says so plainly before you need it.

The account menu has a "see what the server stores" view that shows the raw document: a revision, a timestamp, the KDF settings and base64 ciphertext.

### The demo

**Try the demo** (or any link with `?demo`) opens Maya, a made-up co-op student, with statements, a work and study term plan, goals and a few weeks of check-ins. Everything works on it, including the AI, the privacy preview and the device/cloud badges.

The demo lives in its own storage space in the browser, so opening it can't touch anyone's own data, and sync is paused while you're in it. The link gives a fresh copy every time it's opened, and "Start the demo over" resets it. If you create an account from inside the demo with nothing else on the device, the new account starts with the demo student, which is the quickest way to see the encrypted sync. There's also code for an optional shared demo login (`VITE_DEMO_EMAIL`) whose data re-seeds on every sign-in, but nobody needs it.

## Privacy, concretely

- Statements are parsed in the browser and kept in IndexedDB. There's no backend of our own, and "Delete everything" in the Privacy panel clears it.
- If you have an account, the backup is encrypted before it leaves (see above). Nothing readable about your money is ever stored on a server.
- The production build ships a Content-Security-Policy that only allows network requests to Firebase (AI Logic, App Check, Auth, Firestore) and reCAPTCHA (Fraud Defense). Even a bug couldn't send your data somewhere else.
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

Then open http://localhost:5173 and press "Try the demo" (or open http://localhost:5173/?demo).

### Firebase setup (free Spark plan, no billing)

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com). Google Analytics isn't needed.
2. Go to **AI Services > AI Logic > Get started** and choose the **Gemini Developer API**. This also turns on App Check enforcement for AI Logic.
3. Register a **web app** (Project settings > Your apps). Copy `apiKey`, `authDomain`, `projectId` and `appId` into `.env.local`.
4. **App Check:** create a Fraud Defense (formerly reCAPTCHA Enterprise) key for your hosting domains (not `localhost`). In Security > App Check, register the web app with that provider and put the site key in `VITE_RECAPTCHA_SITE_KEY`. It runs on the free tier (10,000 assessments a month) without billing.
5. **Local development:** set `VITE_APPCHECK_DEBUG=true`, open the app and copy the debug token from the browser console. Register it under App Check > Apps > Manage debug tokens. Debug mode is only ever turned on in dev builds.
6. **Accounts (optional):** in Authentication, turn on Email/Password and Google. In Firestore, create a database (any region; Toronto, `northamerica-northeast2`, keeps it in Canada) and deploy the rules with `npm run deploy`.

### Try accounts without a Firebase project

The Auth and Firestore emulators run locally against a fake project (they need Java):

```bash
npm run emulators        # terminal 1
npm run dev:emulators    # terminal 2, uses .env.emulator (fake values)
npm run test:rules       # Firestore security-rule tests (starts and stops the emulators)
```

### On-device AI (Gemini Nano)

You need Chrome on desktop, version 139 or newer, with enough disk space for the model. Open `chrome://on-device-internals` to check the model's status. If Wingmo says Nano can be downloaded, use **Privacy > Set up on-device AI**. Chrome only allows the download after a click. More detail is in Firebase's [hybrid web guide](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started).

### Commands

```bash
npm test          # unit tests: planner math, afford check, redaction, number guard, CSV parsing, encryption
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
src/lib/sync         encryption (Web Crypto), the Firestore vault, sign-in flows, merging
firestore.rules      who can touch which vault (only you, only ciphertext)
src/views            Today, Spending, Planner, Ask
```

## What existed before the hackathon

I built this during #BuildHybridAI (from Nov 11, 2026). A few pieces came from my own earlier project, the Wingmo money check-up on wingmo.app:

- The bank CSV parser and merchant rules: `src/lib/statements/csv.ts`, `detect.ts`, `merchants.ts` and the test fixtures. They're ported as-is, except that unknown merchants now stay unsorted (so Nano can sort them) instead of going into "Other", and I fixed a rule that filed shawarma shops under phone and internet.
- The idea of the recurring-charge detection in `src/lib/insights/insights.ts`, which I rewrote here.
- The chill/strict/roast tone wording and the Wingmo logo.

That check-up used a different AI provider through a server route. None of that came over: all AI in this app goes through Firebase AI Logic in the browser. Everything else is new: the planner, the afford check, the privacy router, redaction, the number guard, the flags, the check-in, the encrypted accounts and sync, the sample data and the whole UI.

## License

Apache-2.0. See [LICENSE](LICENSE).

Wingmo Buddy is a planning tool, not financial advice.
