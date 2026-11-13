import { describe, expect, it } from "vitest";
import { generateSample } from "../../statements/sample";
import {
  WrongKeyError,
  authSecret,
  deriveMasterKey,
  newDataKey,
  newRecoveryKey,
  openState,
  parseRecoveryKey,
  recoveryWrappingKey,
  sealState,
  unwrapDataKey,
  wrapDataKey,
  wrappingKey,
} from "../crypto";

// Real iteration counts take ~a second each; the scheme is the same with fewer.
const FAST = 1_000;
const master = (pw: string, salt = "email:maya@example.com") => deriveMasterKey(pw, salt, FAST);
const state = { plan: generateSample("2026-11-11").plan, note: "made-up data" };

describe("the backup round-trip", () => {
  it("decrypts to exactly what was encrypted", async () => {
    const dk = await newDataKey();
    const sealed = await sealState(dk, state, "uid-1");
    expect(await openState(dk, sealed, "uid-1")).toEqual(state);
  });

  it("stores nothing readable", async () => {
    const dk = await newDataKey();
    const sealed = await sealState(dk, { secret: "Uniqlo Eaton Centre 49.90" }, "uid-1");
    const asText = new TextDecoder().decode(sealed.data);
    expect(asText).not.toContain("Uniqlo");
    expect(sealed.iv).toHaveLength(12);
  });

  it("can't be opened under a different account (the user id is bound in)", async () => {
    const dk = await newDataKey();
    const sealed = await sealState(dk, state, "uid-1");
    await expect(openState(dk, sealed, "uid-2")).rejects.toBeInstanceOf(WrongKeyError);
  });

  it("uses a fresh IV every time", async () => {
    const dk = await newDataKey();
    const a = await sealState(dk, state, "u");
    const b = await sealState(dk, state, "u");
    expect(Buffer.from(a.iv).equals(Buffer.from(b.iv))).toBe(false);
  });
});

describe("passwords", () => {
  it("unlocks with the right password", async () => {
    const dk = await newDataKey();
    const wrapped = await wrapDataKey(dk, await wrappingKey(await master("correct horse battery")));
    const back = await unwrapDataKey(wrapped, await wrappingKey(await master("correct horse battery")));
    const sealed = await sealState(dk, state, "u");
    expect(await openState(back, sealed, "u")).toEqual(state);
  });

  it("fails cleanly with the wrong password", async () => {
    const dk = await newDataKey();
    const wrapped = await wrapDataKey(dk, await wrappingKey(await master("correct horse battery")));
    await expect(unwrapDataKey(wrapped, await wrappingKey(await master("correct horse batterY")))).rejects.toBeInstanceOf(WrongKeyError);
  });

  it("salts per user, so the same password gives different keys", async () => {
    const a = await authSecret(await master("same password", "email:a@example.com"));
    const b = await authSecret(await master("same password", "email:b@example.com"));
    expect(a).not.toBe(b);
  });

  it("gives Firebase a derived secret, never the password", async () => {
    const secret = await authSecret(await master("correct horse battery"));
    expect(secret).not.toContain("correct");
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await authSecret(await master("correct horse battery"))).toBe(secret); // stable, so sign-in works
  });

  it("changing the password only re-wraps the key; the backup stays the same", async () => {
    const dk = await newDataKey();
    const sealed = await sealState(dk, state, "u");
    const oldWrap = await wrapDataKey(dk, await wrappingKey(await master("old password 1")));
    const unlocked = await unwrapDataKey(oldWrap, await wrappingKey(await master("old password 1")));
    const newWrap = await wrapDataKey(unlocked, await wrappingKey(await master("new password 2")));
    const again = await unwrapDataKey(newWrap, await wrappingKey(await master("new password 2")));
    expect(await openState(again, sealed, "u")).toEqual(state);
  });
});

describe("the recovery key", () => {
  it("looks like 8 groups of 4 and parses back", () => {
    const key = newRecoveryKey();
    expect(key).toMatch(/^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);
    expect(parseRecoveryKey(key)).toHaveLength(20);
  });

  it("forgives lowercase, missing dashes and look-alike digits", () => {
    const key = newRecoveryKey();
    const sloppy = key.toLowerCase().replace(/-/g, " ").replace(/o/g, "0").replace(/i/g, "1");
    expect(parseRecoveryKey(sloppy)).toEqual(parseRecoveryKey(key));
    expect(parseRecoveryKey("too-short")).toBeNull();
  });

  it("restores the backup after a forgotten password", async () => {
    const dk = await newDataKey();
    const sealed = await sealState(dk, state, "u");
    const key = newRecoveryKey();
    const recoveryWrap = await wrapDataKey(dk, await recoveryWrappingKey(parseRecoveryKey(key)!));
    // The password is gone. The recovery key still opens it:
    const restored = await unwrapDataKey(recoveryWrap, await recoveryWrappingKey(parseRecoveryKey(key)!));
    expect(await openState(restored, sealed, "u")).toEqual(state);
  });

  it("a wrong recovery key doesn't open it", async () => {
    const dk = await newDataKey();
    const recoveryWrap = await wrapDataKey(dk, await recoveryWrappingKey(parseRecoveryKey(newRecoveryKey())!));
    await expect(unwrapDataKey(recoveryWrap, await recoveryWrappingKey(parseRecoveryKey(newRecoveryKey())!))).rejects.toBeInstanceOf(WrongKeyError);
  });
});
