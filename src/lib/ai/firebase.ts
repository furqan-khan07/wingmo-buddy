import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";

/**
 * Firebase setup: the app, App Check (required by Firebase AI Logic, using
 * Fraud Defense, formerly reCAPTCHA Enterprise, on its free tier) and the
 * AI Logic service with the Gemini Developer API backend. Auth and Firestore
 * (only for the optional encrypted backup) are loaded lazily in lib/sync.
 *
 * The config comes from Vite env vars (see .env.example). If it's missing the
 * app still works: the planner, insights and check-in are plain code, and every
 * AI feature falls back to a written template.
 */

const env = import.meta.env;

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Boolean(config.apiKey && config.projectId && config.appId);
export const appCheckSiteKey: string | undefined = env.VITE_RECAPTCHA_SITE_KEY || undefined;
export const cloudModelName: string | undefined = env.VITE_CLOUD_MODEL || undefined;
/** Local development against the Auth + Firestore emulators (`npm run dev:emulators`). */
export const useEmulators = Boolean(env.DEV && env.VITE_USE_EMULATORS === "true");
/** The judges' demo account. Its data is regenerated from code on every sign-in, so it can't be wiped for good. */
export const demoEmail: string | undefined = (env.VITE_DEMO_EMAIL as string | undefined)?.trim().toLowerCase() || undefined;

let app: FirebaseApp | null = null;
let ai: AI | null = null;
let appCheckOn = false;

declare global {
  // eslint-disable-next-line no-var
  var FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string | undefined;
}

export function getFirebaseApp(): FirebaseApp | null {
  if (app || !firebaseConfigured) return app;
  app = initializeApp(config);

  // Local development: the SDK prints a debug token to the console, which you
  // register in the Firebase console. Never enabled in a production build.
  if (env.DEV && env.VITE_APPCHECK_DEBUG === "true") self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;

  if (appCheckSiteKey || self.FIREBASE_APPCHECK_DEBUG_TOKEN) {
    initializeAppCheck(app, {
      // With the debug token set, the provider is bypassed; a placeholder key keeps the SDK happy.
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey ?? "debug-only"),
      isTokenAutoRefreshEnabled: true,
    });
    appCheckOn = true;
  }
  return app;
}

export function getFirebaseAI(): AI | null {
  if (ai) return ai;
  const a = getFirebaseApp();
  if (!a) return null;
  ai = getAI(a, { backend: new GoogleAIBackend() });
  return ai;
}

export function appCheckEnabled(): boolean {
  return appCheckOn;
}
