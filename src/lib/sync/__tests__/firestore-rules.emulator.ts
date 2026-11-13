/**
 * Security-rule checks against the local Firebase emulators.
 * Run with `npm run test:rules` (starts the emulators, runs this, stops them).
 */
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut } from "firebase/auth";
import { Bytes, connectFirestoreEmulator, doc, getDoc, getFirestore, serverTimestamp, setDoc, updateDoc, type Firestore } from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PROJECT = "demo-wingmo-buddy";
const bytes = (n: number) => Bytes.fromUint8Array(crypto.getRandomValues(new Uint8Array(n)));
const sealed = () => ({ iv: bytes(12), data: bytes(64) });
const vault = (rev: number) => ({
  v: 1,
  kdf: { alg: "PBKDF2-SHA256", iterations: 600000, salt: "email" },
  wrappedKey: sealed(),
  recoveryKey: sealed(),
  blob: sealed(),
  rev,
  size: 64,
  updatedAt: serverTimestamp(),
});

type Client = { app: FirebaseApp; db: Firestore; uid: string };

/** Resolves if Firestore refused the operation with permission-denied, fails otherwise. */
async function denied(op: Promise<unknown>): Promise<void> {
  const err = await op.then(
    () => null,
    (e: { code?: string }) => e,
  );
  expect(err?.code).toBe("permission-denied");
}

async function client(name: string): Promise<Client> {
  const app = initializeApp({ apiKey: "demo-api-key", projectId: PROJECT, appId: "1:0:web:0" }, name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  const cred = await createUserWithEmailAndPassword(auth, `${name}-${Date.now()}@rules.test`, "derived-secret-for-tests");
  return { app, db, uid: cred.user.uid };
}

let alice: Client;
let bob: Client;

beforeAll(async () => {
  alice = await client("alice");
  bob = await client("bob");
  await setDoc(doc(alice.db, "vaults", alice.uid), vault(1));
});

afterAll(async () => {
  await Promise.all([deleteApp(alice.app), deleteApp(bob.app)]);
});

describe("vault security rules", () => {
  it("lets you read your own vault", async () => {
    const snap = await getDoc(doc(alice.db, "vaults", alice.uid));
    expect(snap.data()?.rev).toBe(1);
  });

  it("doesn't let anyone read someone else's vault", async () => {
    await denied(getDoc(doc(bob.db, "vaults", alice.uid)));
  });

  it("doesn't let anyone write someone else's vault", async () => {
    await denied(setDoc(doc(bob.db, "vaults", alice.uid), vault(1)));
  });

  it("requires every update to bump the revision by exactly one", async () => {
    const ref = doc(alice.db, "vaults", alice.uid);
    await denied(updateDoc(ref, { blob: sealed(), rev: 1, updatedAt: serverTimestamp() }));
    await denied(updateDoc(ref, { blob: sealed(), rev: 3, updatedAt: serverTimestamp() }));
    await updateDoc(ref, { blob: sealed(), rev: 2, updatedAt: serverTimestamp() });
  });

  it("refuses anything that isn't ciphertext (no plaintext fields can be added)", async () => {
    const ref = doc(alice.db, "vaults", alice.uid);
    await denied(updateDoc(ref, { txns: [{ merchant: "Tim Hortons" }], rev: 3, updatedAt: serverTimestamp() }));
    await denied(updateDoc(ref, { blob: { iv: "not-bytes", data: "plain text" }, rev: 3, updatedAt: serverTimestamp() }));
  });

  it("only allows the vaults collection", async () => {
    await denied(setDoc(doc(alice.db, "anything", alice.uid), { hello: "world" }));
  });

  it("locks everything for signed-out visitors", async () => {
    await signOut(getAuth(bob.app));
    await denied(getDoc(doc(bob.db, "vaults", alice.uid)));
  });
});
