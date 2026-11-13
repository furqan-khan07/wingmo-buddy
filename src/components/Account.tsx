import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MIN_PASSWORD } from "../lib/sync/account";
import { describeVault } from "../lib/sync/vault";
import { useAccount } from "../state/account";
import { Button, Field, TextInput, Thinking } from "./ui";

/** Header button: "Sign in" for guests, your initial plus a sync dot once signed in. */
export function AccountButton({ onOpen }: { onOpen: () => void }) {
  const { status, user, sync } = useAccount();
  if (status === "off") return null;
  if (status === "guest" || status === "loading") {
    return (
      <button type="button" onClick={onOpen} className="h-8 rounded-full px-3 text-[13px] font-medium text-muted hover:text-ink">
        {status === "loading" ? "…" : "Sign in"}
      </button>
    );
  }
  const dot = status !== "unlocked" ? "bg-amber" : sync.phase === "error" ? "bg-amber" : sync.phase === "saving" ? "bg-slate" : "bg-jade";
  const initial = (user?.email ?? "?").slice(0, 1).toUpperCase();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="relative grid h-8 w-8 place-items-center rounded-full bg-ink text-[13px] font-semibold text-ground"
      aria-label={status === "unlocked" ? `Account, ${sync.phase === "saving" ? "saving" : "backed up"}` : "Account, locked"}
    >
      {initial}
      <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-ground ${dot}`} />
    </button>
  );
}

export function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { status } = useAccount();
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) dialog.current.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      className="m-auto w-[min(500px,calc(100vw-32px))] rounded-[22px] border border-line bg-paper p-0 text-ink shadow-[0_24px_80px_-20px_rgba(18,20,26,0.35)] backdrop:bg-ink/30"
    >
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-3">
            <h2 className="font-display text-[22px] font-bold leading-tight tracking-tight">{TITLES[status]}</h2>
            <Button variant="quiet" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
          {status === "guest" && <GuestForms />}
          {status === "loading" && <Thinking label="Checking your account" />}
          {status === "locked" && <UnlockForm />}
          {status === "needs-passphrase" && <PassphraseForm />}
          {status === "needs-recovery" && <RecoveryForm />}
          {status === "unlocked" && <Manage onClose={onClose} />}
        </div>
      )}
    </dialog>
  );
}

const TITLES: Record<string, string> = {
  off: "",
  guest: "Back up and sync, encrypted",
  loading: "Your account",
  locked: "Unlock your backup",
  "needs-passphrase": "Set an encryption passphrase",
  "needs-recovery": "Open your backup with the recovery key",
  unlocked: "Your account",
};

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (fn: () => Promise<void>) => async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit, setError };
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p className="rounded-xl bg-amber-wash px-3 py-2 text-[13px] text-amber" role="alert">
      {error}
    </p>
  ) : null;
}

function Promise3() {
  return (
    <ul className="mb-5 space-y-2 text-[14px]">
      <Dot>Optional. Wingmo works fully without an account, and your data stays in this browser either way.</Dot>
      <Dot>An account adds a backup you can open on your other devices. It's encrypted here, before it's uploaded, with a key made from your password.</Dot>
      <Dot>The server only stores scrambled data. Not Wingmo, not Google, nobody can read it without your password or recovery key.</Dot>
    </ul>
  );
}

function Dot({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-jade" />
      <span className="text-muted">{children}</span>
    </li>
  );
}

function GuestForms() {
  const account = useAccount();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, submit, setError } = useSubmit();

  const signUp = submit(async () => {
    if (password.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters. This password is also your encryption key.`);
    if (password !== confirm) throw new Error("The passwords don't match.");
    await account.signUp(email, password);
  });
  const signIn = submit(() => account.signIn(email, password));
  const forgot = submit(async () => {
    await account.resetPassword(email);
    setSent(true);
  });

  return (
    <div>
      {mode !== "forgot" && <Promise3 />}
      {mode !== "forgot" && (
        <div className="mb-4 inline-flex rounded-full border border-line p-0.5" role="tablist">
          {(["signin", "signup"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={`h-8 rounded-full px-4 text-[13px] font-medium ${mode === m ? "bg-ink text-ground" : "text-muted"}`}
            >
              {m === "signin" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
      )}

      {mode === "forgot" ? (
        sent ? (
          <div className="space-y-3 text-[14px]">
            <p>Check your inbox for a reset link.</p>
            <p className="text-muted">
              After you set a new password, come back and sign in with it. Because your backup is encrypted with your old password, Wingmo will ask for
              your recovery key once to open it.
            </p>
            <Button variant="line" size="sm" onClick={() => setMode("signin")}>
              Back to sign in
            </Button>
          </div>
        ) : (
          <form onSubmit={forgot} className="space-y-3">
            <p className="text-[14px] text-muted">
              We'll email you a reset link. Your encrypted backup can then only be opened with your recovery key, since nobody else has your old key.
            </p>
            <Field label="Email">
              <TextInput type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <ErrorLine error={error} />
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>
                {busy ? "Sending" : "Send reset email"}
              </Button>
              <Button variant="quiet" onClick={() => setMode("signin")}>
                Back
              </Button>
            </div>
          </form>
        )
      ) : (
        <form onSubmit={mode === "signup" ? signUp : signIn} className="space-y-3">
          <Field label="Email">
            <TextInput type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Password" hint={mode === "signup" ? `At least ${MIN_PASSWORD} characters. It never leaves this device; it's turned into your key here.` : undefined}>
            <TextInput
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
          {mode === "signup" && (
            <Field label="Password again">
              <TextInput type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </Field>
          )}
          <ErrorLine error={error} />
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? (mode === "signup" ? "Creating your encrypted backup" : "Signing in") : mode === "signup" ? "Create account" : "Sign in"}
          </Button>
          {mode === "signin" && (
            <button type="button" className="text-[13px] text-muted underline-offset-2 hover:underline" onClick={() => setMode("forgot")}>
              Forgot your password?
            </button>
          )}
        </form>
      )}

      {mode !== "forgot" && (
        <>
          <div className="my-4 flex items-center gap-3 text-[12px] text-faint">
            <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
          </div>
          <Button variant="line" className="w-full" disabled={busy} onClick={() => submit(() => account.signInGoogle())()}>
            Continue with Google
          </Button>
          <p className="mt-2 text-[12px] text-faint">With Google you'll pick a separate passphrase for the encryption, since we never see a password.</p>
        </>
      )}
    </div>
  );
}

function UnlockForm() {
  const account = useAccount();
  const [secret, setSecret] = useState("");
  const [forgot, setForgot] = useState(false);
  const { busy, error, submit } = useSubmit();
  const google = account.user?.provider === "google";

  if (forgot) return google ? <RecoveryForm /> : <EmailForgot />;
  return (
    <form onSubmit={submit(() => account.unlock(secret))} className="space-y-3">
      <p className="text-[14px] text-muted">
        You're signed in as <span className="font-medium text-ink">{account.user?.email}</span>. This device doesn't have your key yet. Enter your{" "}
        {google ? "encryption passphrase" : "password"} to unlock the backup here.
      </p>
      <Field label={google ? "Encryption passphrase" : "Password"}>
        <TextInput type="password" autoComplete="current-password" value={secret} onChange={(e) => setSecret(e.target.value)} required autoFocus />
      </Field>
      <ErrorLine error={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Unlocking" : "Unlock"}
        </Button>
        <Button variant="quiet" onClick={() => setForgot(true)}>
          Forgot it?
        </Button>
        <Button variant="quiet" onClick={() => account.signOut(false)}>
          Sign out
        </Button>
      </div>
    </form>
  );
}

function EmailForgot() {
  const account = useAccount();
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit();
  return sent ? (
    <p className="text-[14px]">
      Reset email sent. Set a new password from the link, then sign in again here. You'll need your recovery key once.
    </p>
  ) : (
    <div className="space-y-3 text-[14px]">
      <p className="text-muted">
        Reset it by email. Afterwards, sign in with the new password and enter your recovery key to open the backup. Your data on this device stays.
      </p>
      <ErrorLine error={error} />
      <Button
        disabled={busy}
        onClick={submit(async () => {
          await account.resetPassword(account.user?.email ?? "");
          await account.signOut(false);
          setSent(true);
        })}
      >
        Email me a reset link
      </Button>
    </div>
  );
}

function PassphraseForm() {
  const account = useAccount();
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const { busy, error, submit } = useSubmit();
  return (
    <form
      onSubmit={submit(async () => {
        if (a.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters.`);
        if (a !== b) throw new Error("The passphrases don't match.");
        await account.createWithPassphrase(a);
      })}
      className="space-y-3"
    >
      <p className="text-[14px] text-muted">
        Google signs you in, but it doesn't give us a password to build a key from. Pick a passphrase that encrypts your backup. It's never sent anywhere,
        and you'll get a recovery key in case you forget it.
      </p>
      <Field label="Encryption passphrase" hint={`At least ${MIN_PASSWORD} characters.`}>
        <TextInput type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} required autoFocus />
      </Field>
      <Field label="Passphrase again">
        <TextInput type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} required />
      </Field>
      <ErrorLine error={error} />
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? "Creating your encrypted backup" : "Create my encrypted backup"}
      </Button>
    </form>
  );
}

function RecoveryForm() {
  const account = useAccount();
  const google = account.user?.provider === "google";
  const [key, setKey] = useState("");
  const [pass, setPass] = useState("");
  const [confirmStart, setConfirmStart] = useState(false);
  const { busy, error, submit } = useSubmit();
  return (
    <div className="space-y-3">
      <form
        onSubmit={submit(async () => {
          if (google && pass.length < MIN_PASSWORD) throw new Error(`Pick a new passphrase of at least ${MIN_PASSWORD} characters.`);
          await account.recover(key, google ? pass : undefined);
        })}
        className="space-y-3"
      >
        <p className="text-[14px] text-muted">
          {google
            ? "Enter the recovery key you saved when you made your backup, and pick a new passphrase."
            : "Your password was reset, so the backup can't be opened with it. Enter the recovery key you saved when you made your account."}
        </p>
        <Field label="Recovery key">
          <TextInput value={key} onChange={(e) => setKey(e.target.value)} placeholder="ABCD-EFGH-…" autoComplete="off" spellCheck={false} required autoFocus />
        </Field>
        {google && (
          <Field label="New encryption passphrase">
            <TextInput type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} required />
          </Field>
        )}
        <ErrorLine error={error} />
        <Button type="submit" disabled={busy}>
          {busy ? "Opening" : "Open my backup"}
        </Button>
      </form>
      <div className="border-t border-line pt-3 text-[13px]">
        {confirmStart ? (
          <div className="space-y-2">
            <p className="text-muted">
              This deletes the old backup for good and starts a new one from what's on this device. Nobody can recover the old one without the key.
            </p>
            <Button variant="danger" size="sm" disabled={busy} onClick={submit(() => account.startOver(google ? pass : undefined))}>
              Delete the old backup and start fresh
            </Button>
          </div>
        ) : (
          <button type="button" className="text-muted underline-offset-2 hover:underline" onClick={() => setConfirmStart(true)}>
            I don't have my recovery key
          </button>
        )}
      </div>
    </div>
  );
}

function ago(ms?: number): string {
  if (!ms) return "";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}

function Manage({ onClose }: { onClose: () => void }) {
  const account = useAccount();
  const { user, sync, vault } = account;
  const [showStored, setShowStored] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { busy, error, submit } = useSubmit();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!user) return null;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[15px] font-medium">{user.email}</p>
        <p className="text-[13px] text-muted">
          {user.demo
            ? "Demo account. Its made-up data resets every time someone signs in."
            : user.provider === "google"
              ? "Signed in with Google."
              : user.verified
                ? "Email verified."
                : "Email not verified yet."}
          {!user.demo && user.provider === "password" && !user.verified && (
            <button type="button" className="ml-1 font-medium text-ink underline underline-offset-2" onClick={() => account.resendVerification()}>
              Send it again
            </button>
          )}
        </p>
      </div>

      <div className="rounded-2xl border border-line p-4">
        <p className="flex items-center gap-2 text-[14px] font-medium">
          <span className={`h-2.5 w-2.5 rounded-full ${sync.phase === "error" ? "bg-amber" : sync.phase === "saving" ? "bg-slate" : "bg-jade"}`} />
          {sync.phase === "saving" ? "Encrypting and saving" : sync.phase === "error" ? "Couldn't save the backup" : `Backed up ${ago(sync.at)}`}
        </p>
        {sync.phase === "error" && <p className="mt-1 text-[13px] text-amber">{sync.error}</p>}
        <p className="mt-1 text-[13px] text-muted">
          Encrypted on this device with AES-256-GCM before upload. Changes sync a second after you make them.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="line" size="sm" onClick={() => account.syncNow()}>
            Sync now
          </Button>
          <Button
            variant="quiet"
            size="sm"
            onClick={async () => {
              await account.refreshVault();
              setShowStored((s) => !s);
            }}
            aria-expanded={showStored}
          >
            {showStored ? "Hide what the server stores" : "See what the server stores"}
          </Button>
          {user.demo && (
            <Button variant="quiet" size="sm" onClick={() => account.resetDemo()}>
              Reset demo data
            </Button>
          )}
        </div>
        {showStored && vault && (
          <dl className="settle mt-3 space-y-1.5 rounded-xl bg-[#f1f3ef] p-3 text-[12px]">
            {describeVault(vault).map((r) => (
              <div key={r.label} className="grid grid-cols-[88px_1fr] gap-2">
                <dt className="text-muted">{r.label}</dt>
                <dd className="break-all font-mono text-[11px] leading-relaxed">{r.value}</dd>
              </div>
            ))}
            <p className="pt-1 text-muted">That's everything. No merchants, amounts or dates exist on the server in readable form.</p>
          </dl>
        )}
      </div>

      <ErrorLine error={error} />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy}
          onClick={submit(async () => {
            await account.signOut(true);
            onClose();
          })}
        >
          Sign out and clear this device
        </Button>
        <Button
          variant="quiet"
          disabled={busy}
          onClick={submit(async () => {
            await account.signOut(false);
            onClose();
          })}
        >
          Sign out, keep a copy here
        </Button>
      </div>

      {!user.demo && (
        <div className="border-t border-line pt-4">
          {confirmDelete ? (
            <div className="space-y-2 text-[13px]">
              <p>Delete your account and the encrypted backup? Your data stays on this device as a guest.</p>
              <div className="flex gap-2">
                <Button variant="danger" size="sm" disabled={busy} onClick={submit(() => account.deleteAccount())}>
                  Delete account and backup
                </Button>
                <Button variant="quiet" size="sm" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <button type="button" className="text-[13px] text-muted underline-offset-2 hover:underline" onClick={() => setConfirmDelete(true)}>
              Delete my account
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The one-time recovery key. Can't be closed until you say you've saved it. */
export function RecoveryKeyModal() {
  const { recoveryKey, dismissRecoveryKey } = useAccount();
  const dialog = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (recoveryKey && !dialog.current?.open) dialog.current?.showModal();
    if (!recoveryKey && dialog.current?.open) dialog.current.close();
    setSaved(false);
    setCopied(false);
  }, [recoveryKey]);

  const download = () => {
    const text = `Wingmo Buddy recovery key\n\n${recoveryKey}\n\nThis key opens your encrypted backup if you forget your password. Keep it somewhere safe and private.\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "wingmo-buddy-recovery-key.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <dialog
      ref={dialog}
      onCancel={(e) => e.preventDefault()}
      className="m-auto w-[min(520px,calc(100vw-32px))] rounded-[22px] border border-line bg-paper p-0 text-ink shadow-[0_24px_80px_-20px_rgba(18,20,26,0.35)] backdrop:bg-ink/40"
    >
      {recoveryKey && (
        <div className="p-6">
          <h2 className="font-display text-[22px] font-bold tracking-tight">Save your recovery key</h2>
          <p className="mt-2 text-[14px] text-muted">
            Your backup is encrypted with a key made from your password, and we never see it. If you forget the password, this recovery key is the only
            way to open the backup. We can't reset it for you. You'll only see it once.
          </p>
          <p className="mt-4 select-all rounded-2xl border border-line bg-[#f1f3ef] px-4 py-4 text-center font-mono text-[17px] font-semibold tracking-wide">
            {recoveryKey}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="line"
              size="sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(recoveryKey);
                  setCopied(true);
                } catch {
                  /* clipboard blocked; they can select it */
                }
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button variant="line" size="sm" onClick={download}>
              Download as a text file
            </Button>
          </div>
          <label className="mt-5 flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="accent-[var(--jade-deep)]" />
            I saved it somewhere safe (a password manager is ideal)
          </label>
          <div className="mt-5 flex justify-end">
            <Button disabled={!saved} onClick={dismissRecoveryKey}>
              Done
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function AccountNotice() {
  const { notice, dismissNotice } = useAccount();
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(dismissNotice, 7000);
    return () => clearTimeout(t);
  }, [notice, dismissNotice]);
  if (!notice) return null;
  return (
    <div className="settle fixed inset-x-0 bottom-20 z-30 mx-auto w-fit max-w-[calc(100vw-32px)] rounded-full bg-ink px-4 py-2 text-[13px] text-ground shadow-lg md:bottom-6" role="status">
      {notice}
    </div>
  );
}
