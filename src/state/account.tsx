import type { User } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { demoEmail, firebaseConfigured } from "../lib/ai/firebase";
import {
  clearDeviceKey,
  deleteUserAccount,
  emailMaster,
  friendlyAuthError,
  hasAccountHint,
  loadDeviceKey,
  passphraseMaster,
  providerOf,
  resendVerification,
  saveDeviceKey,
  sendReset,
  setAccountHint,
  setAuthSecret,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
} from "../lib/sync/account";
import {
  KDF_ITERATIONS,
  WrongKeyError,
  newDataKey,
  newRecoveryKey,
  nonExtractableCopy,
  openState,
  parseRecoveryKey,
  recoveryWrappingKey,
  sealState,
  unwrapDataKey,
  wrapDataKey,
  wrappingKey,
} from "../lib/sync/crypto";
import { fingerprint, isEmptyData, mergeData, type SyncedData } from "../lib/sync/merge";
import { createVault, deleteVault, loadAuth, pushBlob, readVault, rewrapVault, watchVault, type Kdf, type VaultDoc } from "../lib/sync/vault";
import { buildSampleData, useApp } from "./app";

/**
 * Optional accounts with end-to-end encrypted backup.
 *
 * Guest mode is the default and never loads any of this. Signing in turns on
 * a backup that is encrypted here, before upload, with a key only your
 * devices have. See lib/sync/crypto.ts for the scheme.
 */

export type AccountStatus =
  | "off" // Firebase isn't configured in this build
  | "guest"
  | "loading"
  | "locked" // signed in, but this device doesn't have the key yet
  | "needs-passphrase" // Google account without a backup yet
  | "needs-recovery" // password was reset by email; the recovery key opens the old backup
  | "unlocked";

export type AccountUser = { uid: string; email: string | null; provider: "password" | "google"; verified: boolean; demo: boolean };

export type SyncState = { phase: "idle" | "saving" | "saved" | "error"; at?: number; error?: string; size?: number; rev?: number };

type AccountApi = {
  status: AccountStatus;
  user: AccountUser | null;
  sync: SyncState;
  /** Shown once after a backup is created. */
  recoveryKey: string | null;
  notice: string | null;
  vault: VaultDoc | null;
  signUp: (email: string, password: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  unlock: (secret: string) => Promise<void>;
  createWithPassphrase: (passphrase: string) => Promise<void>;
  recover: (recoveryKey: string, newPassphrase?: string) => Promise<void>;
  startOver: (newPassphrase?: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  syncNow: () => Promise<void>;
  refreshVault: () => Promise<void>;
  signOut: (clearDevice: boolean) => Promise<void>;
  deleteAccount: () => Promise<void>;
  resetDemo: () => Promise<void>;
  dismissRecoveryKey: () => void;
  dismissNotice: () => void;
};

const Ctx = createContext<AccountApi | null>(null);

const KDF_EMAIL: Kdf = { alg: "PBKDF2-SHA256", iterations: KDF_ITERATIONS, salt: "email" };
const KDF_UID: Kdf = { alg: "PBKDF2-SHA256", iterations: KDF_ITERATIONS, salt: "uid" };

export function AccountProvider({ children }: { children: ReactNode }) {
  const app = useApp();
  // These three are stable callbacks/values, so effects below don't re-run on every render.
  const { replaceData, deleteEverything, today, enterMain } = app;
  const spaceRef = useRef(app.space);
  spaceRef.current = app.space;
  const [status, setStatus] = useState<AccountStatus>(firebaseConfigured ? (hasAccountHint() ? "loading" : "guest") : "off");
  const [user, setUser] = useState<AccountUser | null>(null);
  const [sync, setSync] = useState<SyncState>({ phase: "idle" });
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [vault, setVault] = useState<VaultDoc | null>(null);

  const fbUser = useRef<User | null>(null);
  const dataKey = useRef<CryptoKey | null>(null);
  const rev = useRef(0);
  const synced = useRef<string>(""); // fingerprint of the data as last synced
  const pendingMaster = useRef<CryptoKey | null>(null); // new-password master during recovery
  const busyFlow = useRef(false); // a sign-in flow is running; don't let the auth listener race it
  const dataRef = useRef(app.data);
  dataRef.current = app.data;
  const stopWatch = useRef<(() => void) | null>(null);

  const describe = (u: User): AccountUser => ({
    uid: u.uid,
    email: u.email,
    provider: providerOf(u),
    verified: u.emailVerified,
    demo: Boolean(demoEmail && u.email?.toLowerCase() === demoEmail),
  });

  // ---------- applying data ----------

  const apply = useCallback(
    (d: SyncedData) => {
      synced.current = fingerprint(d);
      replaceData(d);
    },
    [replaceData],
  );

  const startWatching = useCallback(
    async (uid: string) => {
      stopWatch.current?.();
      stopWatch.current = await watchVault(uid, async (doc) => {
        setVault(doc);
        if (!doc || !dataKey.current || doc.rev <= rev.current) return;
        if (spaceRef.current !== "main") return; // never pour account data into the demo
        // Another device saved. Take it if nothing is waiting to upload here; otherwise the next push merges.
        if (fingerprint(dataRef.current) !== synced.current) return;
        try {
          const remote = await openState<SyncedData>(dataKey.current, doc.blob, uid);
          rev.current = doc.rev;
          apply(remote);
          setSync({ phase: "saved", at: Date.now(), size: doc.size, rev: doc.rev });
        } catch {
          /* a blob we can't open isn't ours to apply */
        }
      });
    },
    [apply],
  );

  /** Finishes any successful unlock: remember the key on this device, load the backup, start syncing. */
  const finishUnlock = useCallback(
    async (u: User, key: CryptoKey, doc: VaultDoc, mergeLocal: boolean) => {
      dataKey.current = key;
      rev.current = doc.rev;
      // Keys restored from this device are already non-extractable; fresh ones get a locked-down copy.
      await saveDeviceKey(u.uid, key.extractable ? await nonExtractableCopy(key) : key);
      const remote = await openState<SyncedData>(key, doc.blob, u.uid);
      const info = describe(u);
      if (info.demo) {
        // The demo account always starts from fresh made-up data, whatever a previous visitor did.
        const seed = buildSampleData(today);
        apply({ v: 1, ...seed, tone: remote.tone ?? "chill" });
        synced.current = ""; // force an upload of the fresh seed
      } else if (mergeLocal && !isEmptyData(dataRef.current)) {
        const merged = mergeData(remote, dataRef.current);
        const added = merged.txns.length - remote.txns.length;
        apply(merged);
        synced.current = fingerprint(remote); // the merged copy still needs uploading
        if (added > 0) setNotice(`Added ${added} transactions from this browser to your backup.`);
      } else {
        apply(remote);
      }
      setVault(doc);
      setUser(info);
      setStatus("unlocked");
      setSync({ phase: "saved", at: doc.updatedAt?.getTime() ?? Date.now(), size: doc.size, rev: doc.rev });
      setAccountHint(true);
      startWatching(u.uid);
    },
    [today, apply, startWatching],
  );

  /** Creates the backup from whatever is on this device right now, and shows the recovery key. */
  const createFromDevice = useCallback(
    async (u: User, master: CryptoKey, kdf: Kdf) => {
      const key = await newDataKey();
      const rk = newRecoveryKey();
      const info = describe(u);
      const initial = info.demo ? { v: 1 as const, ...buildSampleData(today), tone: dataRef.current.tone } : dataRef.current;
      const blob = await sealState(key, initial, u.uid);
      await createVault(u.uid, {
        kdf,
        wrappedKey: await wrapDataKey(key, await wrappingKey(master)),
        recoveryKey: await wrapDataKey(key, await recoveryWrappingKey(parseRecoveryKey(rk)!)),
        blob,
      });
      const doc = await readVault(u.uid);
      if (!doc) throw new Error("The backup didn't save. Check your connection and try again.");
      await finishUnlock(u, key, doc, false);
      if (!info.demo) setRecoveryKey(rk);
    },
    [today, finishUnlock],
  );

  // ---------- restoring a session on load ----------

  const onAuthUser = useCallback(
    async (u: User | null) => {
      fbUser.current = u;
      if (busyFlow.current) return;
      if (!u) {
        dataKey.current = null;
        setUser(null);
        setStatus("guest");
        return;
      }
      setUser(describe(u));
      try {
        const doc = await readVault(u.uid);
        if (!doc) {
          setStatus(providerOf(u) === "google" ? "needs-passphrase" : "locked");
          return;
        }
        const saved = await loadDeviceKey(u.uid);
        if (saved) {
          try {
            await finishUnlock(u, saved, doc, false);
            return;
          } catch {
            /* the saved key no longer matches (password changed elsewhere); ask again */
          }
        }
        setVault(doc);
        setStatus("locked");
      } catch (e) {
        setNotice(friendlyAuthError(e));
        setStatus("locked");
      }
    },
    [finishUnlock],
  );

  const listen = useCallback(async () => {
    const [{ onAuthStateChanged }, auth] = await Promise.all([import("firebase/auth"), loadAuth()]);
    onAuthStateChanged(auth, (u) => void onAuthUser(u));
  }, [onAuthUser]);

  const listening = useRef(false);
  const ensureListening = useCallback(async () => {
    if (listening.current) return;
    listening.current = true;
    await listen();
  }, [listen]);

  useEffect(() => {
    if (status === "loading") void ensureListening();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- flows ----------

  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    busyFlow.current = true;
    try {
      await ensureListening();
      return await fn();
    } catch (e) {
      throw new Error(e instanceof WrongKeyError ? e.message : friendlyAuthError(e));
    } finally {
      busyFlow.current = false;
    }
  }, [ensureListening]);

  const signUp = useCallback(
    (email: string, password: string) =>
      run(async () => {
        // From the demo with nothing of your own yet, the new account starts with the demo student.
        dataRef.current = await enterMain(true);
        const { user: u, master } = await signUpWithEmail(email, password);
        fbUser.current = u;
        await createFromDevice(u, master, KDF_EMAIL);
      }),
    [run, createFromDevice],
  );

  const signIn = useCallback(
    (email: string, password: string) =>
      run(async () => {
        dataRef.current = await enterMain(false);
        const { user: u, master, afterReset } = await signInWithEmail(email, password);
        fbUser.current = u;
        setUser(describe(u));
        const doc = await readVault(u.uid);
        if (afterReset) {
          pendingMaster.current = master;
          if (!doc) {
            await setAuthSecret(u, master);
            await createFromDevice(u, master, KDF_EMAIL);
            return;
          }
          setVault(doc);
          setStatus("needs-recovery");
          return;
        }
        if (!doc) {
          await createFromDevice(u, master, KDF_EMAIL);
          return;
        }
        const key = await unwrapDataKey(doc.wrappedKey, await wrappingKey(master));
        await finishUnlock(u, key, doc, true);
      }),
    [run, createFromDevice, finishUnlock],
  );

  const signInGoogle = useCallback(
    () =>
      run(async () => {
        dataRef.current = await enterMain(true);
        const u = await signInWithGoogle();
        fbUser.current = u;
        setUser(describe(u));
        const doc = await readVault(u.uid);
        setVault(doc);
        setStatus(doc ? "locked" : "needs-passphrase");
      }),
    [run],
  );

  const unlock = useCallback(
    (secret: string) =>
      run(async () => {
        const u = fbUser.current;
        if (!u) throw new Error("You're signed out. Sign in again.");
        dataRef.current = await enterMain(false);
        const master = providerOf(u) === "google" ? await passphraseMaster(u.uid, secret) : await emailMaster(u.email ?? "", secret);
        const doc = await readVault(u.uid);
        if (!doc) {
          await createFromDevice(u, master, providerOf(u) === "google" ? KDF_UID : KDF_EMAIL);
          return;
        }
        const key = await unwrapDataKey(doc.wrappedKey, await wrappingKey(master));
        await finishUnlock(u, key, doc, true);
      }),
    [run, createFromDevice, finishUnlock],
  );

  const createWithPassphrase = useCallback(
    (passphrase: string) =>
      run(async () => {
        const u = fbUser.current;
        if (!u) throw new Error("You're signed out. Sign in again.");
        await createFromDevice(u, await passphraseMaster(u.uid, passphrase), KDF_UID);
      }),
    [run, createFromDevice],
  );

  const recover = useCallback(
    (input: string, newPassphrase?: string) =>
      run(async () => {
        const u = fbUser.current;
        if (!u) throw new Error("You're signed out. Sign in again.");
        const bytes = parseRecoveryKey(input);
        if (!bytes) throw new Error("A recovery key is 32 letters and numbers, like ABCD-EFGH-….");
        const doc = await readVault(u.uid);
        if (!doc) throw new Error("There's no backup on this account.");
        let key: CryptoKey;
        try {
          key = await unwrapDataKey(doc.recoveryKey, await recoveryWrappingKey(bytes));
        } catch {
          throw new Error("That recovery key doesn't match this backup.");
        }
        const google = providerOf(u) === "google";
        const master = google ? await passphraseMaster(u.uid, newPassphrase ?? "") : pendingMaster.current;
        if (!master) throw new Error("Sign in again with your new password first.");
        if (!google) await setAuthSecret(u, master); // Auth goes back to the derived secret, not the raw password
        await rewrapVault(u.uid, await wrapDataKey(key, await wrappingKey(master)), google ? KDF_UID : KDF_EMAIL);
        pendingMaster.current = null;
        const fresh = await readVault(u.uid);
        await finishUnlock(u, key, fresh!, true);
        setNotice("Backup recovered. Your recovery key still works, keep it safe.");
      }),
    [run, finishUnlock],
  );

  const startOver = useCallback(
    (newPassphrase?: string) =>
      run(async () => {
        const u = fbUser.current;
        if (!u) throw new Error("You're signed out. Sign in again.");
        const google = providerOf(u) === "google";
        const master = google ? await passphraseMaster(u.uid, newPassphrase ?? "") : pendingMaster.current;
        if (!master) throw new Error("Sign in again with your new password first.");
        if (!google) await setAuthSecret(u, master);
        await deleteVault(u.uid);
        pendingMaster.current = null;
        await createFromDevice(u, master, google ? KDF_UID : KDF_EMAIL);
      }),
    [run, createFromDevice],
  );

  // ---------- syncing ----------

  const push = useCallback(async () => {
    const u = fbUser.current;
    const key = dataKey.current;
    if (!u || !key || spaceRef.current !== "main") return;
    const local = dataRef.current;
    const print = fingerprint(local);
    if (print === synced.current) return;
    setSync((s) => ({ ...s, phase: "saving" }));
    try {
      let blob = await sealState(key, local, u.uid);
      let result = await pushBlob(u.uid, blob, rev.current);
      if (!result.ok) {
        // Another device saved first: merge, then try once more on top of theirs.
        const remote = await openState<SyncedData>(key, result.remote.blob, u.uid);
        const merged = mergeData(local, remote);
        rev.current = result.remote.rev;
        apply(merged);
        synced.current = "";
        blob = await sealState(key, merged, u.uid);
        result = await pushBlob(u.uid, blob, rev.current);
        if (!result.ok) throw new Error("Another device keeps saving at the same time. Try again in a moment.");
        synced.current = fingerprint(merged);
      } else {
        synced.current = print;
      }
      rev.current = result.rev;
      setSync({ phase: "saved", at: Date.now(), rev: result.rev, size: blob.data.length });
    } catch (e) {
      setSync((s) => ({ ...s, phase: "error", error: friendlyAuthError(e) }));
    }
  }, [apply]);

  // Upload a moment after anything changes.
  useEffect(() => {
    if (status !== "unlocked" || app.space !== "main") return; // sync pauses while you're in the demo
    if (fingerprint(app.data) === synced.current) return;
    const t = setTimeout(() => void push(), 1200);
    return () => clearTimeout(t);
  }, [app.data, app.space, status, push]);

  // Coming back from the demo while signed in: take the backup if another device changed it meanwhile.
  const lastSpace = useRef(app.space);
  useEffect(() => {
    const was = lastSpace.current;
    lastSpace.current = app.space;
    if (was === "demo" && app.space === "main" && status === "unlocked" && fbUser.current && dataKey.current) {
      const u = fbUser.current;
      const key = dataKey.current;
      readVault(u.uid)
        .then(async (doc) => {
          if (!doc || doc.rev <= rev.current) return;
          const remote = await openState<SyncedData>(key, doc.blob, u.uid);
          rev.current = doc.rev;
          apply(remote);
        })
        .catch(() => undefined);
    }
  }, [app.space, status, apply]);

  const refreshVault = useCallback(async () => {
    if (fbUser.current) setVault(await readVault(fbUser.current.uid));
  }, []);

  const syncNow = useCallback(async () => {
    await push();
    await refreshVault();
  }, [push, refreshVault]);

  // ---------- leaving ----------

  const signOut = useCallback(
    async (clearDevice: boolean) => {
      const u = fbUser.current;
      if (status === "unlocked" && fingerprint(dataRef.current) !== synced.current) await push();
      stopWatch.current?.();
      stopWatch.current = null;
      if (u) await clearDeviceKey(u.uid);
      dataKey.current = null;
      await signOutUser();
      setAccountHint(false);
      setUser(null);
      setVault(null);
      setSync({ phase: "idle" });
      setStatus("guest");
      if (clearDevice) await deleteEverything();
    },
    [status, push, deleteEverything],
  );

  const deleteAccount = useCallback(
    () =>
      run(async () => {
        const u = fbUser.current;
        if (!u) return;
        stopWatch.current?.();
        await deleteVault(u.uid);
        await clearDeviceKey(u.uid);
        await deleteUserAccount(u);
        dataKey.current = null;
        setAccountHint(false);
        setUser(null);
        setVault(null);
        setStatus("guest");
        setNotice("Account and backup deleted. Your data is still on this device as a guest.");
      }),
    [run],
  );

  const resetDemo = useCallback(async () => {
    const seed = buildSampleData(today);
    replaceData({ v: 1, ...seed, tone: dataRef.current.tone });
    synced.current = ""; // the push effect uploads it
  }, [today, replaceData]);

  const value: AccountApi = {
    status,
    user,
    sync,
    recoveryKey,
    notice,
    vault,
    signUp,
    signIn,
    signInGoogle,
    unlock,
    createWithPassphrase,
    recover,
    startOver,
    resetPassword: (email) => run(() => sendReset(email)),
    resendVerification: async () => {
      if (fbUser.current) await resendVerification(fbUser.current);
    },
    syncNow,
    refreshVault,
    signOut,
    deleteAccount,
    resetDemo,
    dismissRecoveryKey: () => setRecoveryKey(null),
    dismissNotice: () => setNotice(null),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAccount(): AccountApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAccount outside AccountProvider");
  return v;
}
