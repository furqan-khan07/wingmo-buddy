import { useEffect, useRef, useState } from "react";
import { setConsentHandler, type ConsentRequest } from "../lib/ai/router";
import { useApp } from "../state/app";
import { CloudIcon } from "./AiAnswerView";
import { Button } from "./ui";

/**
 * The "what will be sent" preview. Shown before any cloud request that
 * carries something derived from your data. Nothing is sent until you press
 * the button; the text shown is exactly the text that goes.
 */
export function ConsentModal() {
  const { setRouter } = useApp();
  const [req, setReq] = useState<ConsentRequest | null>(null);
  const [dontAsk, setDontAsk] = useState(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    setConsentHandler(
      (r) =>
        new Promise<boolean>((resolve) => {
          resolver.current = resolve;
          setDontAsk(false);
          setReq(r);
        }),
    );
  }, []);

  useEffect(() => {
    if (req && !dialog.current?.open) dialog.current?.showModal();
  }, [req]);

  const finish = (ok: boolean) => {
    if (ok && dontAsk) setRouter({ askBeforeCloud: false });
    resolver.current?.(ok);
    resolver.current = null;
    dialog.current?.close();
    setReq(null);
  };

  const sorting = req?.task === "sort";
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        finish(false);
      }}
      className="m-auto w-[min(560px,calc(100vw-32px))] rounded-[22px] border border-line bg-paper p-0 text-ink shadow-[0_24px_80px_-20px_rgba(18,20,26,0.35)] backdrop:bg-ink/30"
    >
      {req && (
        <div className="p-6">
          <div className="mb-1 flex items-center gap-2 text-[13px] font-medium text-slate">
            <CloudIcon /> {sorting ? "Sorting needs the cloud" : "This one needs the cloud"}
          </div>
          <h2 className="font-display text-[22px] font-bold leading-tight tracking-tight">
            {sorting ? "Send just these merchant names?" : "Send this rounded summary?"}
          </h2>
          <p className="mt-2 text-[14px] text-muted">
            Gemini Nano isn't available on this device, so Wingmo can ask Gemini in the cloud instead. This is the exact text that would be sent:
          </p>
          <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-2xl border border-slate-wash bg-slate-wash/50 p-4 font-sans text-[13px] leading-relaxed text-ink">
            {req.text}
          </pre>
          <div className="mt-4">
            <p className="text-[13px] font-medium">Stays on your device</p>
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {req.kept.map((k) => (
                <li key={k} className="rounded-full bg-jade-wash px-2.5 py-0.5 text-[12px] text-jade-deep">
                  {k}
                </li>
              ))}
            </ul>
          </div>
          <label className="mt-5 flex items-center gap-2 text-[13px] text-muted">
            <input type="checkbox" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} className="accent-[var(--jade-deep)]" />
            Don't ask again (you can turn this back on in Privacy)
          </label>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="line" onClick={() => finish(false)}>
              Keep it on my device
            </Button>
            <Button onClick={() => finish(true)} autoFocus>
              {sorting ? "Send the names" : "Send the summary"}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
