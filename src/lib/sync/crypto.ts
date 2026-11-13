/**
 * End-to-end encryption for the optional account backup. Web Crypto only.
 *
 * The scheme (the same shape as Bitwarden's):
 *
 *   password ──PBKDF2-SHA256 (600k, per-user salt)──▶ master key
 *   master key ──HKDF "auth"──▶ auth secret   → this is what Firebase Auth sees as the "password"
 *   master key ──HKDF "wrap"──▶ wrapping key  → never leaves the device
 *
 *   data key (random AES-256-GCM) encrypts the backup.
 *   The data key is stored twice, wrapped: once by the wrapping key, once by
 *   a one-time recovery key the user writes down.
 *
 * So Firebase (and Wingmo) only ever hold ciphertext plus wrapped keys, and
 * because Auth gets a one-way HKDF output instead of the password, even the
 * auth server can't recompute the wrapping key. Changing the password only
 * re-wraps the data key; the backup itself doesn't change.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export const KDF_ITERATIONS = 600_000; // OWASP's current guidance for PBKDF2-HMAC-SHA256

export type Sealed = { iv: Uint8Array; data: Uint8Array };

export class WrongKeyError extends Error {
  constructor(message = "That password or key doesn't unlock this backup.") {
    super(message);
    this.name = "WrongKeyError";
  }
}

const subtle = () => globalThis.crypto.subtle;
const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
// Web Crypto wants a plain ArrayBuffer-backed view.
const buf = (u: Uint8Array) => u as Uint8Array<ArrayBuffer>;

// ---------- key derivation ----------

/**
 * Stretches a password (or the Google-account passphrase) into a master key.
 * `saltLabel` is per user: "email:<address>" for email accounts (known before
 * sign-in, like Bitwarden) or "uid:<uid>" for Google accounts.
 */
export async function deriveMasterKey(secret: string, saltLabel: string, iterations = KDF_ITERATIONS): Promise<CryptoKey> {
  const material = await subtle().importKey("raw", enc.encode(secret.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle().deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(`wingmo-buddy/v1/${saltLabel}`), iterations },
    material,
    256,
  );
  return subtle().importKey("raw", bits, "HKDF", false, ["deriveBits", "deriveKey"]);
}

const hkdf = (info: string) => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode(info) });

/** What Firebase Auth gets instead of the real password. One-way: it can't be turned back into the wrapping key. */
export async function authSecret(master: CryptoKey): Promise<string> {
  const bits = await subtle().deriveBits(hkdf("wingmo-buddy/auth"), master, 256);
  return toBase64Url(new Uint8Array(bits));
}

export async function wrappingKey(master: CryptoKey): Promise<CryptoKey> {
  return subtle().deriveKey(hkdf("wingmo-buddy/wrap"), master, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// ---------- the data key ----------

export async function newDataKey(): Promise<CryptoKey> {
  return subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

export async function wrapDataKey(dataKey: CryptoKey, kek: CryptoKey): Promise<Sealed> {
  const raw = new Uint8Array(await subtle().exportKey("raw", dataKey));
  return seal(kek, raw, enc.encode("data-key"));
}

/** Throws WrongKeyError if `kek` isn't the key the data key was wrapped with. */
export async function unwrapDataKey(sealed: Sealed, kek: CryptoKey, extractable = true): Promise<CryptoKey> {
  const raw = await open(kek, sealed, enc.encode("data-key"));
  return subtle().importKey("raw", buf(raw), { name: "AES-GCM" }, extractable, ["encrypt", "decrypt"]);
}

/** A copy of the data key that can't be exported, for "keep me unlocked on this device". */
export async function nonExtractableCopy(dataKey: CryptoKey): Promise<CryptoKey> {
  const raw = await subtle().exportKey("raw", dataKey);
  return subtle().importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

// ---------- AES-GCM ----------

export async function seal(key: CryptoKey, plain: Uint8Array, aad?: Uint8Array): Promise<Sealed> {
  const iv = random(12);
  const data = await subtle().encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: aad ? buf(aad) : undefined }, key, buf(plain));
  return { iv, data: new Uint8Array(data) };
}

export async function open(key: CryptoKey, sealed: Sealed, aad?: Uint8Array): Promise<Uint8Array> {
  try {
    const plain = await subtle().decrypt(
      { name: "AES-GCM", iv: buf(sealed.iv), additionalData: aad ? buf(aad) : undefined },
      key,
      buf(sealed.data),
    );
    return new Uint8Array(plain);
  } catch {
    throw new WrongKeyError();
  }
}

// ---------- the recovery key ----------

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** 160 random bits, shown once as 8 groups of 4 letters/digits: "K7QX-M2PA-…". */
export function newRecoveryKey(): string {
  return toBase32(random(20)).match(/.{4}/g)!.join("-");
}

/** Forgiving parse: any case, any separators, and 0/1/8 read as O/I/B. Null if it can't be a key. */
export function parseRecoveryKey(input: string): Uint8Array | null {
  const clean = input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/0/g, "O")
    .replace(/1/g, "I")
    .replace(/8/g, "B");
  if (clean.length !== 32 || /[^A-Z2-7]/.test(clean)) return null;
  return fromBase32(clean);
}

/** The recovery key has full entropy, so HKDF is enough (no slow stretching needed). */
export async function recoveryWrappingKey(recoveryBytes: Uint8Array): Promise<CryptoKey> {
  const base = await subtle().importKey("raw", buf(recoveryBytes), "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey(hkdf("wingmo-buddy/recovery"), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// ---------- the backup itself ----------

/** JSON → gzip → AES-GCM. The user id is bound in as associated data, so a blob can't be swapped between accounts. */
export async function sealState(dataKey: CryptoKey, state: unknown, uid: string): Promise<Sealed> {
  const json = enc.encode(JSON.stringify(state));
  return seal(dataKey, await gzip(json), enc.encode(`vault:${uid}`));
}

export async function openState<T>(dataKey: CryptoKey, sealed: Sealed, uid: string): Promise<T> {
  const zipped = await open(dataKey, sealed, enc.encode(`vault:${uid}`));
  return JSON.parse(dec.decode(await gunzip(zipped))) as T;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([buf(bytes)]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
const gzip = (b: Uint8Array) => pipe(b, new CompressionStream("gzip"));
const gunzip = (b: Uint8Array) => pipe(b, new DecompressionStream("gzip"));

// ---------- encodings ----------

export function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function toBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function fromBase32(s: string): Uint8Array {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const c of s) {
    value = (value << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}
