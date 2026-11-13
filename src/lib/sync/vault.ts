import type { Auth } from "firebase/auth";
import type { Bytes, Firestore } from "firebase/firestore";
import { getFirebaseApp, useEmulators } from "../ai/firebase";
import { toBase64Url, type Sealed } from "./crypto";

/**
 * The encrypted vault in Firestore: one document per user at vaults/{uid}.
 * It holds ciphertext, wrapped keys and a revision number. Nothing in it is
 * readable without a key that only exists on the user's devices. The security
 * rules (firestore.rules) only let a signed-in user touch their own document,
 * and every update has to bump the revision by exactly one.
 *
 * Auth and Firestore are imported lazily so guests never download them.
 */

export type Kdf = { alg: "PBKDF2-SHA256"; iterations: number; salt: "email" | "uid" };

export type VaultDoc = {
  v: 1;
  kdf: Kdf;
  wrappedKey: Sealed;
  recoveryKey: Sealed;
  blob: Sealed;
  rev: number;
  size: number;
  updatedAt: Date | null;
};

let authP: Promise<Auth> | null = null;
let dbP: Promise<Firestore> | null = null;

export function loadAuth(): Promise<Auth> {
  authP ??= (async () => {
    const m = await import("firebase/auth");
    const app = getFirebaseApp();
    if (!app) throw new Error("Firebase isn't configured");
    const auth = m.initializeAuth(app, {
      persistence: [m.indexedDBLocalPersistence, m.browserLocalPersistence],
      popupRedirectResolver: m.browserPopupRedirectResolver,
    });
    if (useEmulators) m.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    return auth;
  })();
  return authP;
}

async function loadDb(): Promise<{ db: Firestore; fs: typeof import("firebase/firestore") }> {
  const fs = await import("firebase/firestore");
  dbP ??= (async () => {
    const app = getFirebaseApp();
    if (!app) throw new Error("Firebase isn't configured");
    // No offline cache: the local copy of your data already lives in IndexedDB.
    const db = fs.initializeFirestore(app, { localCache: fs.memoryLocalCache() });
    if (useEmulators) fs.connectFirestoreEmulator(db, "127.0.0.1", 8080);
    return db;
  })();
  return { db: await dbP, fs };
}

type Wire = { iv: Bytes; data: Bytes };

function toWire(fs: typeof import("firebase/firestore"), s: Sealed): Wire {
  return { iv: fs.Bytes.fromUint8Array(s.iv), data: fs.Bytes.fromUint8Array(s.data) };
}

function fromWire(w: Wire): Sealed {
  return { iv: w.iv.toUint8Array(), data: w.data.toUint8Array() };
}

function parse(raw: Record<string, unknown> | undefined): VaultDoc | null {
  if (!raw) return null;
  const ts = raw.updatedAt as { toDate?: () => Date } | null;
  return {
    v: 1,
    kdf: raw.kdf as Kdf,
    wrappedKey: fromWire(raw.wrappedKey as Wire),
    recoveryKey: fromWire(raw.recoveryKey as Wire),
    blob: fromWire(raw.blob as Wire),
    rev: raw.rev as number,
    size: raw.size as number,
    updatedAt: ts?.toDate ? ts.toDate() : null,
  };
}

export async function readVault(uid: string): Promise<VaultDoc | null> {
  const { db, fs } = await loadDb();
  const snap = await fs.getDoc(fs.doc(db, "vaults", uid));
  return snap.exists() ? parse(snap.data()) : null;
}

export async function createVault(uid: string, v: { kdf: Kdf; wrappedKey: Sealed; recoveryKey: Sealed; blob: Sealed }): Promise<number> {
  const { db, fs } = await loadDb();
  await fs.setDoc(fs.doc(db, "vaults", uid), {
    v: 1,
    kdf: v.kdf,
    wrappedKey: toWire(fs, v.wrappedKey),
    recoveryKey: toWire(fs, v.recoveryKey),
    blob: toWire(fs, v.blob),
    rev: 1,
    size: v.blob.data.length,
    updatedAt: fs.serverTimestamp(),
  });
  return 1;
}

export type PushResult = { ok: true; rev: number } | { ok: false; remote: VaultDoc };

/**
 * Uploads a new encrypted blob if nobody else has written since `baseRev`.
 * If another device got there first, hands back its version to merge.
 */
export async function pushBlob(uid: string, blob: Sealed, baseRev: number): Promise<PushResult> {
  const { db, fs } = await loadDb();
  const ref = fs.doc(db, "vaults", uid);
  return fs.runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const current = parse(snap.data());
    if (!current) throw new Error("Your backup was deleted on another device.");
    if (current.rev !== baseRev) return { ok: false as const, remote: current };
    tx.update(ref, { blob: toWire(fs, blob), rev: current.rev + 1, size: blob.data.length, updatedAt: fs.serverTimestamp() });
    return { ok: true as const, rev: current.rev + 1 };
  });
}

/** Swaps in a newly wrapped data key (after a password change or recovery). The backup itself is untouched. */
export async function rewrapVault(uid: string, wrappedKey: Sealed, kdf: Kdf): Promise<number> {
  const { db, fs } = await loadDb();
  const ref = fs.doc(db, "vaults", uid);
  return fs.runTransaction(db, async (tx) => {
    const current = parse((await tx.get(ref)).data());
    if (!current) throw new Error("No backup to update.");
    tx.update(ref, { wrappedKey: toWire(fs, wrappedKey), kdf, rev: current.rev + 1, updatedAt: fs.serverTimestamp() });
    return current.rev + 1;
  });
}

export async function deleteVault(uid: string): Promise<void> {
  const { db, fs } = await loadDb();
  await fs.deleteDoc(fs.doc(db, "vaults", uid));
}

export async function watchVault(uid: string, onChange: (v: VaultDoc | null) => void): Promise<() => void> {
  const { db, fs } = await loadDb();
  return fs.onSnapshot(fs.doc(db, "vaults", uid), (snap) => onChange(snap.exists() ? parse(snap.data()) : null));
}

/** What the server actually has, for the "see what's stored" view. */
export function describeVault(v: VaultDoc): { label: string; value: string }[] {
  const peek = (u: Uint8Array, n = 40) => `${toBase64Url(u).slice(0, n)}…`;
  return [
    { label: "rev", value: String(v.rev) },
    { label: "updatedAt", value: v.updatedAt ? v.updatedAt.toISOString() : "pending" },
    { label: "kdf", value: `${v.kdf.alg}, ${v.kdf.iterations.toLocaleString("en-CA")} iterations, salt from ${v.kdf.salt}` },
    { label: "blob", value: `${v.size.toLocaleString("en-CA")} bytes of AES-GCM ciphertext: ${peek(v.blob.data)}` },
    { label: "blob.iv", value: toBase64Url(v.blob.iv) },
    { label: "wrappedKey", value: peek(v.wrappedKey.data, 28) },
    { label: "recoveryKey", value: `${peek(v.recoveryKey.data, 28)} (the data key, wrapped by your recovery key)` },
  ];
}
