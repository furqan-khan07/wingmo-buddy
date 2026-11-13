import type { User } from "firebase/auth";
import { createStore, del, get, set } from "idb-keyval";
import { authSecret, deriveMasterKey } from "./crypto";
import { loadAuth } from "./vault";

/**
 * Sign-in flows (Firebase Auth) and the per-device key cache.
 *
 * Email accounts: the password never goes to Firebase. We derive the master
 * key on the device and give Auth a one-way secret derived from it instead.
 * If someone uses Firebase's "reset password" email, Auth ends up holding
 * their new raw password; we detect that on sign-in and walk them through
 * the recovery key, then switch Auth back to the derived secret.
 */

export const normEmail = (e: string) => e.trim().toLowerCase();

export const emailMaster = (email: string, password: string) => deriveMasterKey(password, `email:${normEmail(email)}`);
export const passphraseMaster = (uid: string, passphrase: string) => deriveMasterKey(passphrase, `uid:${uid}`);

export const MIN_PASSWORD = 10;

export type SignInResult = { user: User; master: CryptoKey; afterReset: boolean };

function code(e: unknown): string {
  return (e as { code?: string })?.code ?? "";
}

export function friendlyAuthError(e: unknown): string {
  switch (code(e)) {
    case "auth/email-already-in-use":
      return "There's already an account with that email. Try signing in.";
    case "auth/invalid-email":
      return "That email address doesn't look right.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match an account.";
    case "auth/too-many-requests":
      return "Too many tries. Wait a minute and try again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "The Google window was closed before signing in.";
    case "auth/popup-blocked":
      return "The browser blocked the Google window. Allow pop-ups for this site and try again.";
    case "auth/network-request-failed":
      return "No connection. Your data is still here on this device.";
    case "auth/requires-recent-login":
      return "For safety, sign out, sign back in, and try again.";
    case "auth/operation-not-allowed":
      return "This sign-in method isn't turned on for this app yet.";
    default:
      return e instanceof Error ? e.message : String(e);
  }
}

export async function signUpWithEmail(email: string, password: string): Promise<{ user: User; master: CryptoKey }> {
  const m = await import("firebase/auth");
  const auth = await loadAuth();
  const master = await emailMaster(email, password);
  const cred = await m.createUserWithEmailAndPassword(auth, normEmail(email), await authSecret(master));
  m.sendEmailVerification(cred.user).catch(() => {
    /* verification is a nice-to-have; the account works without it */
  });
  return { user: cred.user, master };
}

export async function signInWithEmail(email: string, password: string): Promise<SignInResult> {
  const m = await import("firebase/auth");
  const auth = await loadAuth();
  const master = await emailMaster(email, password);
  try {
    const cred = await m.signInWithEmailAndPassword(auth, normEmail(email), await authSecret(master));
    return { user: cred.user, master, afterReset: false };
  } catch (e) {
    if (code(e) !== "auth/invalid-credential" && code(e) !== "auth/wrong-password") throw e;
    // Maybe they reset their password by email, so Auth has the raw password now.
    try {
      const cred = await m.signInWithEmailAndPassword(auth, normEmail(email), password);
      return { user: cred.user, master, afterReset: true };
    } catch {
      throw e;
    }
  }
}

export async function signInWithGoogle(): Promise<User> {
  const m = await import("firebase/auth");
  const auth = await loadAuth();
  const cred = await m.signInWithPopup(auth, new m.GoogleAuthProvider());
  return cred.user;
}

/** Points Firebase Auth back at the derived secret (after a reset-by-email). */
export async function setAuthSecret(user: User, master: CryptoKey): Promise<void> {
  const m = await import("firebase/auth");
  await m.updatePassword(user, await authSecret(master));
}

export async function sendReset(email: string): Promise<void> {
  const m = await import("firebase/auth");
  await m.sendPasswordResetEmail(await loadAuth(), normEmail(email));
}

export async function resendVerification(user: User): Promise<void> {
  const m = await import("firebase/auth");
  await m.sendEmailVerification(user);
}

export async function signOutUser(): Promise<void> {
  const m = await import("firebase/auth");
  await m.signOut(await loadAuth());
}

export async function deleteUserAccount(user: User): Promise<void> {
  const m = await import("firebase/auth");
  await m.deleteUser(user);
}

export function providerOf(user: User): "password" | "google" {
  return user.providerData.some((p) => p.providerId === "google.com") ? "google" : "password";
}

// ---------- "keep me unlocked on this device" ----------
// A non-extractable copy of the data key, kept in this browser's IndexedDB.
// Scripts on this page can use it but can't read the key bytes out.

const keys = createStore("wingmo-buddy-keys", "keys");

export async function saveDeviceKey(uid: string, key: CryptoKey): Promise<void> {
  try {
    await set(uid, key, keys);
  } catch {
    /* no persistent storage: they'll just unlock again next time */
  }
}

export async function loadDeviceKey(uid: string): Promise<CryptoKey | null> {
  try {
    return (await get<CryptoKey>(uid, keys)) ?? null;
  } catch {
    return null;
  }
}

export async function clearDeviceKey(uid: string): Promise<void> {
  try {
    await del(uid, keys);
  } catch {
    /* nothing to clear */
  }
}

// A small hint so guests never even download the Auth SDK.
const HINT = "wingmo-buddy:account";

export function hasAccountHint(): boolean {
  try {
    return localStorage.getItem(HINT) === "1";
  } catch {
    return false;
  }
}

export function setAccountHint(on: boolean): void {
  try {
    if (on) localStorage.setItem(HINT, "1");
    else localStorage.removeItem(HINT);
  } catch {
    /* storage blocked */
  }
}
