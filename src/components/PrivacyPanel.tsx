import { useEffect, useRef, useState } from "react";
import { DEVICE_LABEL } from "../lib/ai/device";
import { appCheckEnabled } from "../lib/ai/firebase";
import { clearEvents, prepareDevice, refreshDevice, type AiEvent } from "../lib/ai/router";
import { useAccount } from "../state/account";
import { useApp } from "../state/app";
import { RouteBadge, routeLabel } from "./AiAnswerView";
import { Button, Toggle } from "./ui";

/** Everything about where your data goes, in one place. */
export function PrivacyPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) dialog.current.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      className="ml-auto mr-0 mt-0 h-dvh max-h-dvh w-[min(480px,100vw)] max-w-none border-l border-line bg-ground p-0 text-ink backdrop:bg-ink/25"
    >
      {open && <PanelBody onClose={onClose} />}
    </dialog>
  );
}

function PanelBody({ onClose }: { onClose: () => void }) {
  const { router, setRouter, txns, files, deleteEverything } = useApp();
  const account = useAccount();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const device = router.device;

  const download = async () => {
    setError(null);
    setProgress(0);
    try {
      await prepareDevice((p) => setProgress(p));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
      refreshDevice();
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-6 py-4">
        <h2 className="font-display text-[20px] font-bold tracking-tight">Privacy and AI</h2>
        <Button variant="quiet" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      <div className="flex-1 space-y-7 overflow-y-auto px-6 py-5">
        <section>
          <h3 className="text-[14px] font-semibold">Where answers come from</h3>
          <ul className="mt-2 space-y-2.5 text-[14px]">
            <li className="flex gap-3">
              <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-jade" />
              <span>
                <span className="font-medium">Questions about your money</span> run on Gemini Nano, inside this browser.{" "}
                <span className="text-muted">{DEVICE_LABEL[device]}.</span>
              </span>
            </li>
            <li className="flex gap-3">
              <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-slate" />
              <span>
                <span className="font-medium">If Nano can't run</span>, Gemini in the cloud gets a rounded summary instead (no merchants, dates, names or
                exact amounts), and you see it before it's sent.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-slate" />
              <span>
                <span className="font-medium">General questions</span> (TFSA vs FHSA and so on) go to the cloud as typed, since they're not about you.
              </span>
            </li>
          </ul>
          {(device === "downloadable" || device === "downloading") && (
            <div className="mt-4 rounded-2xl border border-line bg-paper p-4">
              <p className="text-[14px]">Gemini Nano can run on this computer. It's a one-time download that Chrome manages (a few GB).</p>
              <div className="mt-3 flex items-center gap-3">
                <Button size="sm" onClick={download} disabled={progress !== null}>
                  {progress !== null ? `Downloading ${progress}%` : "Set up on-device AI"}
                </Button>
              </div>
              {error && <p className="mt-2 text-[13px] text-amber">{error}</p>}
            </div>
          )}
          <p className="mt-3 text-[13px] text-muted">
            Cloud model: {router.cloud ? `connected through Firebase AI Logic${appCheckEnabled() ? ", protected by App Check" : ""}` : "not set up in this build"}.
          </p>
        </section>

        <section>
          <h3 className="text-[14px] font-semibold">Settings</h3>
          <div className="mt-1 divide-y divide-line">
            <Toggle
              checked={router.settings.askBeforeCloud}
              onChange={(v) => setRouter({ askBeforeCloud: v })}
              label="Show me what will be sent"
              hint="Preview every cloud request that's based on your data."
            />
            <Toggle
              checked={router.settings.cloudMerchantNames}
              onChange={(v) => setRouter({ cloudMerchantNames: v })}
              label="Sort unknown merchants in the cloud"
              hint="Only when Nano isn't available. Sends merchant names, nothing else."
            />
            <Toggle
              checked={router.settings.simulateNoDevice}
              onChange={(v) => setRouter({ simulateNoDevice: v })}
              label="Pretend there's no on-device model"
              hint="See exactly what happens on a computer without Gemini Nano."
            />
          </div>
        </section>

        <section>
          <div className="flex items-baseline justify-between">
            <h3 className="text-[14px] font-semibold">Activity</h3>
            {router.events.length > 0 && (
              <button type="button" className="text-[12px] text-muted hover:text-ink" onClick={clearEvents}>
                Clear
              </button>
            )}
          </div>
          {router.events.length === 0 ? (
            <p className="mt-2 text-[13px] text-muted">No AI requests yet. Each one shows up here with where it ran and, for the cloud, exactly what was sent.</p>
          ) : (
            <ol className="mt-2 space-y-2">
              {router.events.slice(0, 40).map((e) => (
                <EventRow key={e.id} e={e} />
              ))}
            </ol>
          )}
        </section>

        <section>
          <h3 className="text-[14px] font-semibold">Your data</h3>
          <p className="mt-1 text-[14px] text-muted">
            {txns.length
              ? `${txns.length} transactions from ${files.length} file${files.length === 1 ? "" : "s"}, stored in this browser (IndexedDB). ${
                  account.status === "unlocked"
                    ? `Backed up for ${account.user?.email}, encrypted on this device first, so the server only holds ciphertext.`
                    : "No account, no server copy."
                }`
              : "Nothing stored yet."}
          </p>
          {confirmDelete ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[13px]">
                {account.status === "unlocked" || account.status === "locked"
                  ? "Sign out and delete everything on this device? Your encrypted backup stays (delete it from your account if you want it gone)."
                  : "Delete all transactions, your plan and the activity log?"}
              </span>
              <Button
                variant="danger"
                size="sm"
                onClick={async () => {
                  // Signed in: sign out first, so the empty device doesn't sync over the backup.
                  if (account.status === "unlocked" || account.status === "locked") await account.signOut(true);
                  else await deleteEverything();
                  setConfirmDelete(false);
                  onClose();
                }}
              >
                Delete everything
              </Button>
              <Button variant="quiet" size="sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button variant="danger" size="sm" className="mt-3" onClick={() => setConfirmDelete(true)} disabled={!txns.length && !router.events.length}>
              Delete everything
            </Button>
          )}
        </section>
      </div>
    </div>
  );
}

function EventRow({ e }: { e: AiEvent }) {
  const [open, setOpen] = useState(false);
  const time = new Date(e.at).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
  return (
    <li className="rounded-2xl border border-line bg-paper px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[13px] font-medium">{e.label}</span>
        <span className="num shrink-0 text-[12px] text-faint">{time}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <RouteBadge route={e.route} label={e.task === "sort" && e.route === "cloud" ? "Cloud, merchant names only" : routeLabel(e)} />
        {e.mode && <span className="text-[11px] text-faint">{e.mode}</span>}
        {e.sent ? (
          <button type="button" className="text-[12px] font-medium text-slate hover:underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? "Hide" : "What was sent"}
          </button>
        ) : (
          <span className="text-[12px] text-muted">Nothing left this browser</span>
        )}
      </div>
      {open && e.sent && (
        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-wash/60 p-2.5 font-sans text-[12px] leading-relaxed text-slate">{e.sent}</pre>
      )}
    </li>
  );
}
