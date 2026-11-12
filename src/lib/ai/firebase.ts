import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";

/**
 * Firebase setup: the app, App Check (required by Firebase AI Logic) and the
 * AI Logic service with the Gemini Developer API backend.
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

let app: FirebaseApp | null = null;
let ai: AI | null = null;
let appCheckOn = false;

declare global {
  // eslint-disable-next-line no-var
  var FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string | undefined;
}

export function getFirebaseAI(): AI | null {
  if (ai || !firebaseConfigured) return ai;
  app = initializeApp(config);

  // Local development: the SDK prints a debug token to the console, which you
  // register in the Firebase console. Never enabled in a production build.
  if (env.DEV && env.VITE_APPCHECK_DEBUG === "true") self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;

  if (appCheckSiteKey || self.FIREBASE_APPCHECK_DEBUG_TOKEN) {
    initializeAppCheck(app, {
      // With the debug token set, the provider is bypassed; a placeholder key keeps the SDK happy.
      provider: new ReCaptchaV3Provider(appCheckSiteKey ?? "debug-only"),
      isTokenAutoRefreshEnabled: true,
    });
    appCheckOn = true;
  }

  ai = getAI(app, { backend: new GoogleAIBackend() });
  return ai;
}

export function appCheckEnabled(): boolean {
  return appCheckOn;
}
