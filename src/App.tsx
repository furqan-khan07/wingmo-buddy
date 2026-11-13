import { useEffect, useState } from "react";
import { AccountButton, AccountDialog, AccountNotice, RecoveryKeyModal } from "./components/Account";
import { ConsentModal } from "./components/ConsentModal";
import { Logo } from "./components/Logo";
import { PrivacyPanel } from "./components/PrivacyPanel";
import { Segmented } from "./components/ui";
import { TONES, type Tone } from "./lib/ai/prompts";
import { deviceReady } from "./lib/ai/router";
import { useApp } from "./state/app";
import { Ask } from "./views/Ask";
import { Planner } from "./views/Planner";
import { Spending } from "./views/Spending";
import { Today } from "./views/Today";
import { Welcome } from "./views/Welcome";
import { DemoBanner } from "./components/DemoBanner";

export type View = "today" | "spending" | "plan" | "ask";

const NAV: { id: View; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "spending", label: "Spending" },
  { id: "plan", label: "Planner" },
  { id: "ask", label: "Ask" },
];

function viewFromHash(): View {
  const h = window.location.hash.replace("#", "");
  return (NAV.find((n) => n.id === h)?.id ?? "today") as View;
}

export function App() {
  const { ready, txns, hasPlan, prefs, setTone, router, space } = useApp();
  const [view, setView] = useState<View>(viewFromHash);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [askDraft, setAskDraft] = useState("");

  useEffect(() => {
    const onHash = () => {
      setView(viewFromHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = (v: View, draft?: string) => {
    if (draft !== undefined) setAskDraft(draft);
    window.location.hash = v;
    setView(v);
    window.scrollTo({ top: 0 });
  };

  if (!ready) return <div className="min-h-dvh" />;

  const empty = txns.length === 0 && !hasPlan;
  const local = deviceReady();
  const status = local ? "Nano on this device" : router.cloud ? "Cloud fallback" : "No AI set up";

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-ground/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <a href="#today" onClick={() => go("today")} aria-label="Wingmo Buddy home">
            <Logo />
          </a>
          {!empty && (
            <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
              {NAV.map((n) => (
                <a
                  key={n.id}
                  href={`#${n.id}`}
                  aria-current={view === n.id ? "page" : undefined}
                  className={`rounded-full px-3.5 py-1.5 text-[14px] font-medium transition-colors ${
                    view === n.id ? "bg-ink text-ground" : "text-muted hover:text-ink"
                  }`}
                >
                  {n.label}
                </a>
              ))}
            </nav>
          )}
          <div className="flex items-center gap-2">
            {!empty && (
              <div className="hidden lg:block">
                <Segmented<Tone> label="Wingmo's tone" value={prefs.tone} onChange={setTone} options={TONES.map((t) => ({ id: t.id, label: t.label }))} />
              </div>
            )}
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="inline-flex h-8 items-center gap-2 rounded-full border border-line bg-paper px-3 text-[13px] font-medium hover:border-[#c9cec8]"
            >
              <span className={`h-2 w-2 rounded-full ${local ? "bg-jade" : router.cloud ? "bg-slate" : "bg-faint"}`} />
              <span className="hidden sm:inline">{status}</span>
              <span className="sm:hidden">Privacy</span>
            </button>
            <AccountButton onOpen={() => setAccountOpen(true)} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6 md:pb-16">
        {space === "demo" && <DemoBanner onLeave={() => go("today")} />}
        {empty ? (
          <Welcome onOpenPrivacy={() => setPrivacyOpen(true)} onOpenAccount={() => setAccountOpen(true)} />
        ) : view === "today" ? (
          <Today go={go} />
        ) : view === "spending" ? (
          <Spending />
        ) : view === "plan" ? (
          <Planner />
        ) : (
          <Ask draft={askDraft} clearDraft={() => setAskDraft("")} />
        )}
      </main>

      {!empty && (
        <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ground/95 backdrop-blur md:hidden" aria-label="Main">
          <div className="mx-auto grid max-w-md grid-cols-4">
            {NAV.map((n) => (
              <a
                key={n.id}
                href={`#${n.id}`}
                aria-current={view === n.id ? "page" : undefined}
                className={`py-3 text-center text-[13px] font-medium ${view === n.id ? "text-ink" : "text-faint"}`}
              >
                {n.label}
              </a>
            ))}
          </div>
        </nav>
      )}

      <footer className="mx-auto hidden max-w-6xl px-6 pb-8 text-[12px] text-faint md:block">
        Wingmo Buddy is a planning tool, not financial advice. Your statements stay in this browser.
      </footer>

      <ConsentModal />
      <AccountDialog open={accountOpen} onClose={() => setAccountOpen(false)} />
      <RecoveryKeyModal />
      <AccountNotice />
      <PrivacyPanel open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </div>
  );
}
