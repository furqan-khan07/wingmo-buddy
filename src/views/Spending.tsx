import { useMemo, useRef, useState } from "react";
import { RouteBadge } from "../components/AiAnswerView";
import { Button, Heading, Panel, TextInput, Thinking } from "../components/ui";
import { deviceReady, sortMerchants, type Route } from "../lib/ai/router";
import { shortDate } from "../lib/dates";
import { money, moneyExact } from "../lib/money";
import { CATEGORY_LABELS, type CategoryKey } from "../lib/statements/merchants";
import { unsortedMerchants, type ImportResult, type SortSource } from "../lib/statements/transactions";
import { useApp } from "../state/app";

const SOURCE_LABEL: Record<SortSource, string> = { rule: "rule", device: "Nano", cloud: "cloud", you: "you" };
const SOURCE_STYLE: Record<SortSource, string> = {
  rule: "text-faint",
  device: "text-jade-deep",
  cloud: "text-slate",
  you: "text-ink",
};

export function Spending() {
  const { txns, subs, overlaps, flags, files, importFiles, space } = useApp();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[34px] font-extrabold tracking-tight">Spending</h1>
          <p className="text-muted">
            {txns.length} transactions from {files.map((f) => f.name).join(" and ") || "your imports"}.
          </p>
        </div>
        {space === "main" ? (
          <ImportMore importFiles={importFiles} />
        ) : (
          <p className="max-w-[30ch] text-right text-[13px] text-muted">Leave the demo to import your own bank CSV. It stays separate from the demo.</p>
        )}
      </div>

      <SortBanner />

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <Heading aside={<span className="num text-[13px] text-muted">{money(subs.reduce((a, s) => a + s.monthly, 0))} a month</span>}>
            Subscriptions
          </Heading>
          {subs.length === 0 ? (
            <p className="text-muted">No repeating monthly charges found yet. They show up after two months of statements.</p>
          ) : (
            <ul className="divide-y divide-line">
              {subs.map((s) => (
                <li key={s.merchant} className="flex items-center justify-between gap-3 py-2.5">
                  <span>
                    <span className="font-medium">{s.merchant}</span>
                    {s.isNew && <span className="ml-2 rounded-full bg-amber-wash px-2 py-0.5 text-[11px] font-medium text-amber">new</span>}
                    {s.priceUp && <span className="ml-2 rounded-full bg-amber-wash px-2 py-0.5 text-[11px] font-medium text-amber">price went up</span>}
                    <span className="block text-[13px] text-muted">Last charged {shortDate(s.lastCharged)}</span>
                  </span>
                  <span className="num text-right text-[14px]">
                    {moneyExact(s.monthly)}
                    <span className="block text-[12px] text-faint">{money(s.yearly)} a year</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {overlaps.map((o) => (
            <p key={o.group} className="mt-3 rounded-2xl bg-jade-wash px-3.5 py-2.5 text-[14px] text-jade-deep">
              Two {o.group} subscriptions ({o.merchants.join(" and ")}). Dropping one keeps about {money(o.yearlySaving)} a year.
            </p>
          ))}
        </Panel>

        <Panel>
          <Heading>Worth a second look</Heading>
          {flags.length === 0 ? (
            <p className="text-muted">Nothing unusual in the last two months.</p>
          ) : (
            <ul className="divide-y divide-line">
              {flags.map((f) => (
                <li key={`${f.kind}-${f.merchant}-${f.date}`} className="flex items-start justify-between gap-3 py-2.5">
                  <span>
                    <span className="font-medium">{f.merchant}</span>
                    <span className="block text-[13px] text-muted">
                      {shortDate(f.date)}: {f.why}
                    </span>
                  </span>
                  <span className="num shrink-0 text-[14px]">{moneyExact(f.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <TransactionTable />
    </div>
  );
}

function ImportMore({ importFiles }: { importFiles: (f: File[]) => Promise<ImportResult[]> }) {
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="text-right">
      <Button variant="line" size="sm" onClick={() => input.current?.click()}>
        Import another CSV
      </Button>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        multiple
        className="hidden"
        onChange={async (e) => {
          if (!e.target.files?.length) return;
          const r = await importFiles([...e.target.files]);
          setMsg(r.map((x) => (x.ok ? `${x.file}: ${x.txns.length} rows` : `${x.file}: ${x.reason}`)).join(" "));
          e.target.value = "";
        }}
      />
      {msg && <p className="mt-1 text-[12px] text-muted">{msg}</p>}
    </div>
  );
}

/** Rules sorted the known merchants. This sorts the rest: Nano first, cloud names-only if you allow it. */
function SortBanner() {
  const { txns, setCategories, router, setRouter } = useApp();
  const unsorted = useMemo(() => unsortedMerchants(txns), [txns]);
  const [state, setState] = useState<{ busy: boolean; msg?: string; route?: Route; needsOptIn?: boolean }>({ busy: false });
  if (!unsorted.length && !state.msg) return null;

  const run = async () => {
    setState({ busy: true });
    let sorted = 0;
    let route: Route | undefined;
    // Small batches keep each prompt well inside the on-device model's context window.
    for (let i = 0; i < unsorted.length; i += 12) {
      const out = await sortMerchants(unsorted.slice(i, i + 12));
      if (out.status === "needs-opt-in") return setState({ busy: false, needsOptIn: true });
      if (out.status === "declined") return setState({ busy: false, msg: "Kept on your device. You can sort them by hand in the table below." });
      if (out.status === "failed") return setState({ busy: false, msg: `Couldn't sort them: ${out.reason}.` });
      setCategories(out.map, out.route === "device" ? "device" : "cloud");
      sorted += Object.keys(out.map).length;
      route = out.route;
    }
    setState({ busy: false, route, msg: `Sorted ${sorted} of ${unsorted.length} merchants.` });
  };

  const local = deviceReady();
  return (
    <div className={`settle flex flex-wrap items-center justify-between gap-3 rounded-[22px] border p-4 sm:px-5 ${local ? "border-jade/40 bg-jade-wash/50" : "border-line bg-paper"}`}>
      <div className="max-w-[62ch]">
        {state.msg ? (
          <p className="text-[14px]">
            {state.msg} {state.route && <RouteBadge route={state.route} label={state.route === "device" ? "On your device" : "Cloud, merchant names only"} />}
          </p>
        ) : state.needsOptIn ? (
          <>
            <p className="font-medium">Gemini Nano isn't available on this computer.</p>
            <p className="text-[14px] text-muted">
              You can let Gemini in the cloud sort just the {unsorted.length} merchant names (no amounts, dates or anything else, and you'll see the list
              first), or sort them by hand below.
            </p>
          </>
        ) : (
          <>
            <p className="font-medium">
              {unsorted.length} merchant{unsorted.length === 1 ? "" : "s"} the rules don't know yet
            </p>
            <p className="text-[14px] text-muted">
              {unsorted.slice(0, 5).join(", ")}
              {unsorted.length > 5 ? ` and ${unsorted.length - 5} more` : ""}.{" "}
              {local ? "Gemini Nano can sort them right here, nothing leaves your browser." : "Wingmo sorts them with Gemini Nano when this computer has it."}
            </p>
          </>
        )}
      </div>
      {state.busy ? (
        <Thinking label="Sorting" />
      ) : state.needsOptIn ? (
        <Button
          size="sm"
          onClick={() => {
            setRouter({ cloudMerchantNames: true });
            setTimeout(run, 0);
          }}
        >
          Send just the names
        </Button>
      ) : unsorted.length > 0 ? (
        <Button size="sm" onClick={run} disabled={!router.cloud}>
          {local ? "Sort on this device" : "Sort them"}
        </Button>
      ) : null}
    </div>
  );
}

const ALL_CATEGORIES = Object.keys(CATEGORY_LABELS) as CategoryKey[];

function TransactionTable() {
  const { txns, setCategories } = useApp();
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [limit, setLimit] = useState(40);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...txns]
      .reverse()
      .filter((t) => (cat === "all" ? true : cat === "unsorted" ? t.category === null && t.amount > 0 : t.category === cat))
      .filter((t) => !q || t.merchant.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));
  }, [txns, query, cat]);

  return (
    <Panel className="p-0 sm:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 pb-3 sm:px-6">
        <h2 className="font-display text-[19px] font-bold tracking-tight">Transactions</h2>
        <div className="flex flex-wrap gap-2">
          <TextInput placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="h-9 w-40" aria-label="Search transactions" />
          <select
            value={cat}
            onChange={(e) => setCat(e.target.value)}
            className="h-9 rounded-xl border border-line bg-paper px-2 text-[14px]"
            aria-label="Filter by category"
          >
            <option value="all">All categories</option>
            <option value="unsorted">Not sorted yet</option>
            {ALL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-[14px]">
          <thead>
            <tr className="border-y border-line text-left text-[12px] text-muted">
              <th className="px-5 py-2 font-medium sm:px-6">Date</th>
              <th className="py-2 font-medium">Merchant</th>
              <th className="py-2 font-medium">Category</th>
              <th className="px-5 py-2 text-right font-medium sm:px-6">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((t) => (
              <tr key={t.id} className="border-b border-line/70 last:border-0">
                <td className="num whitespace-nowrap px-5 py-2 text-muted sm:px-6">{shortDate(t.date)}</td>
                <td className="max-w-[260px] truncate py-2" title={t.description}>
                  {t.category === "transfers_people" ? "E-transfer" : t.merchant}
                </td>
                <td className="py-1.5">
                  {t.amount < 0 && !t.category ? (
                    <span className="text-[13px] text-muted">Money in</span>
                  ) : (
                  <span className="flex items-center gap-2">
                    <select
                      value={t.category ?? ""}
                      onChange={(e) => setCategories({ [t.merchant]: e.target.value as CategoryKey }, "you", true)}
                      className={`h-8 max-w-[180px] rounded-lg border bg-paper px-1.5 text-[13px] ${t.category ? "border-line" : "border-amber/50 text-amber"}`}
                      aria-label={`Category for ${t.merchant}`}
                    >
                      {!t.category && <option value="">Not sorted yet</option>}
                      {ALL_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_LABELS[c]}
                        </option>
                      ))}
                    </select>
                    {t.sortedBy && <span className={`text-[11px] font-medium ${SOURCE_STYLE[t.sortedBy]}`}>{SOURCE_LABEL[t.sortedBy]}</span>}
                  </span>
                  )}
                </td>
                <td className={`num whitespace-nowrap px-5 py-2 text-right sm:px-6 ${t.amount < 0 ? "text-jade-deep" : ""}`}>
                  {t.amount < 0 ? "+" : ""}
                  {moneyExact(Math.abs(t.amount))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <div className="p-4 text-center">
          <Button variant="quiet" size="sm" onClick={() => setLimit((l) => l + 60)}>
            Show more ({rows.length - limit} left)
          </Button>
        </div>
      )}
      {rows.length === 0 && <p className="p-6 text-center text-muted">No transactions match.</p>}
    </Panel>
  );
}
