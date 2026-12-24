import { useState } from "react";
import type { FunctionReturnType } from "convex/server";
import { useConvex, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Button, Card, ErrorNote, Eyebrow, Field, Input, Pill, Select, Spinner } from "../components/ui";
import { ago, dateText, errorText, inr } from "../lib";
import { can } from "../../convex/lib/roles";
import { download, toCsv } from "../csv";
import { PageTitle, type Merchant } from "./AppShell";
import { EnvSwitch, useEnv, type Env } from "./env";

const STATUS: Record<string, { tone: "good" | "warn" | "bad" | "info" | "plain"; label: string }> = {
  awaiting_payment: { tone: "plain", label: "Awaiting payment" },
  scheduled: { tone: "info", label: "Scheduled" },
  crediting: { tone: "info", label: "Refund processing" },
  credited: { tone: "good", label: "Paid on time" },
  late: { tone: "warn", label: "Late · compensating" },
  compensated: { tone: "warn", label: "Paid late with bonus" },
  released: { tone: "plain", label: "Released" },
  failed: { tone: "bad", label: "Failed" },
  ineligible: { tone: "plain", label: "Not eligible" },
  reversed: { tone: "plain", label: "Order returned" },
};
type Status = "awaiting_payment" | "scheduled" | "crediting" | "credited" | "late" | "compensated" | "released" | "failed" | "ineligible" | "reversed";

export function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? { tone: "plain" as const, label: status };
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

function methodLabel(m: { type: string; issuer: string | null; cardType: string | null }) {
  return [m.issuer, m.cardType, m.type.toUpperCase() === "UPI" ? "UPI" : m.type].filter(Boolean).join(" ");
}

export default function Payments({ merchant }: { merchant: Merchant }) {
  const [env, setEnv] = useEnv(merchant);
  const [status, setStatus] = useState<Status | "">("");
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const paged = usePaginatedQuery(api.ledger.list, { env, ...(status ? { status } : {}) }, { initialNumItems: 25 });
  const found = useQuery(api.ledger.search, query ? { text: query } : "skip");
  const results = query ? (found ?? []) : paged.results;
  const loading = query ? found === undefined : paged.status === "LoadingFirstPage";
  const [sp, setSp] = useSearchParams();
  const selected = sp.get("id") as Id<"cashbacks"> | null;
  const select = (id: string | null) => setSp((p) => { if (id) p.set("id", id); else p.delete("id"); return p; });
  const [exporting, setExporting] = useState(false);

  return (
    <>
      <PageTitle eyebrow="Payments" title="Cashback ledger">
        <div className="flex flex-wrap gap-2">
          <EnvSwitch value={env} onChange={setEnv} />
          {can(merchant.role, "export") ? <Button size="sm" aria-expanded={exporting} onClick={() => setExporting((x) => !x)}>Export CSV</Button> : null}
        </div>
      </PageTitle>
      {exporting ? <Export env={env} store={merchant.handle} /> : null}
      <form className="mb-4 flex flex-wrap gap-2" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(text.trim()); }}>
        <div className="min-w-[14rem] flex-1"><Input aria-label="Search payments" value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) setQuery(""); }} placeholder="Cashback, order, payment or customer ID" type="search" /></div>
        <Button size="sm" type="submit">Search</Button>
        <Select aria-label="Status" className="!w-auto" value={status} disabled={!!query} onChange={(e) => setStatus(e.target.value as Status | "")}>
          <option value="">All statuses</option>
          {Object.entries(STATUS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}
        </Select>
      </form>
      <div className={`grid items-start gap-4 ${selected ? "lg:grid-cols-[1.3fr_.7fr]" : ""}`}>
        <Card className="overflow-x-auto">
          {loading ? (
            <Spinner />
          ) : results.length === 0 ? (
            <p className="m-0 text-muted">{query ? `Nothing matches “${query}”. Search needs the full ID.` : status ? "No payments with this status." : <>No payments here yet.{can(merchant.role, "test") ? <> <Link to="/app/test">Run a test checkout</Link>.</> : null}</>}</p>
          ) : (
            <table className="w-full min-w-[42.5rem] border-collapse text-[0.875rem]">
              <thead>
                <tr className="text-left font-mono text-[0.75rem] uppercase tracking-[0.06em] text-muted">
                  <th className="border-b border-line px-2 py-2.5">Payment</th>
                  <th className="border-b border-line px-2 py-2.5">Method</th>
                  <th className="border-b border-line px-2 py-2.5">Amount</th>
                  <th className="border-b border-line px-2 py-2.5">Credit by</th>
                  <th className="border-b border-line px-2 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r._id} tabIndex={0} onClick={() => select(r._id)} onKeyDown={(e) => (e.key === "Enter" ? select(r._id) : null)} className={`cursor-pointer ${selected === r._id ? "bg-accent-soft" : "hover:bg-paper"}`}>
                    <td className="border-b border-line px-2 py-2.5">
                      <div className="num text-[0.8125rem]">{r.code.slice(0, 14)}…</div>
                      <div className="text-[0.75rem] text-muted">{ago(r._creationTime)}{r.rail === "sandbox" ? " · sandbox" : ""}</div>
                    </td>
                    <td className="border-b border-line px-2 py-2.5 capitalize">{methodLabel(r.method)}</td>
                    <td className="num border-b border-line px-2 py-2.5">{inr(r.amount)}{r.bonus ? <span className="text-warn"> +{inr(r.bonus)}</span> : null}<div className="text-[0.75rem] text-muted">on {inr(r.orderAmount)}</div></td>
                    <td className="border-b border-line px-2 py-2.5">{r.kind === "instant" ? "Instant" : r.creditBy ? dateText(r.creditBy) : "—"}</td>
                    <td className="border-b border-line px-2 py-2.5"><StatusPill status={r.status} />{r.flag ? <div className="mt-1 text-[0.75rem] text-warn">Needs review</div> : r.lastError && ["scheduled", "late"].includes(r.status) ? <div className="mt-1 text-[0.75rem] text-bad">Retrying</div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!query && paged.status === "CanLoadMore" ? <div className="mt-3"><Button size="sm" onClick={() => paged.loadMore(25)}>Load more</Button></div> : null}
        </Card>
        {selected ? <Detail id={selected} canPay={can(merchant.role, "payouts")} onClose={() => select(null)} /> : null}
      </div>
    </>
  );
}

const today = (offset = 0) => new Date(Date.now() - offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function Export({ env, store }: { env: Env; store: string }) {
  const convex = useConvex();
  const record = useMutation(api.ledger.recordExport);
  const [from, setFrom] = useState(today(29));
  const [to, setTo] = useState(today());
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function run() {
    setErr("");
    setNote("");
    const start = Date.parse(`${from}T00:00:00+05:30`);
    const end = Date.parse(`${to}T00:00:00+05:30`) + 86400000;
    if (!(start < end)) return setErr("The first date must be before the last one.");
    setBusy(true);
    try {
      const rows: (string | number | null)[][] = [];
      const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" }) : "");
      let cursor: string | null = null;
      for (;;) {
        const res: FunctionReturnType<typeof api.ledger.exportPage> = await convex.query(api.ledger.exportPage, { env, from: start, to: end, paginationOpts: { numItems: 200, cursor } });
        for (const r of res.page) {
          rows.push([r.code, when(r._creationTime), r.offerTitle, STATUS[r.status].label, methodLabel(r.method), r.customerRef, r.orderAmount / 100, r.chargeAmount / 100, r.kind === "instant" ? "Instant discount" : "Cashback", r.amount / 100, r.bonus / 100, r.orderId, r.paymentId, r.refundIds.join(" "), when(r.capturedAt), when(r.creditBy), when(r.creditedAt), r.flag ?? r.lastError]);
        }
        setNote(`${rows.length} payments…`);
        if (res.isDone) break;
        cursor = res.continueCursor;
      }
      download(`clearback-${store}-${env}-${from}-to-${to}.csv`, toCsv(["Cashback ID", "Created (IST)", "Offer", "Status", "Quoted method", "Customer", "Order (INR)", "Charged (INR)", "Type", "Amount (INR)", "Late bonus (INR)", "Order ID", "Payment ID", "Refund IDs", "Captured (IST)", "Credit by (IST)", "Paid (IST)", "Note"], rows));
      setNote(`Exported ${rows.length} payments.`);
      await record({ env, from: start, to: end, rows: rows.length });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="From" htmlFor="x_from"><Input id="x_from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To" htmlFor="x_to"><Input id="x_to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
        <Button variant="primary" size="sm" disabled={busy || !from || !to} onClick={() => void run()}>{busy ? "Exporting…" : "Download"}</Button>
        <span role="status" className="text-[0.8125rem] text-muted">{note}</span>
      </div>
      <ErrorNote>{err}</ErrorNote>
    </Card>
  );
}

export function Detail({ id, onClose, canPay }: { id: Id<"cashbacks">; onClose?: () => void; canPay?: boolean }) {
  const retry = useMutation(api.dashboard.retryPayout);
  const reviewed = useMutation(api.dashboard.clearFlag);
  const d = useQuery(api.ledger.detail, { cashbackId: id });
  const ff = useMutation(api.dashboard.fastForward);
  const [err, setErr] = useState("");
  if (d === undefined) return <Card><Spinner /></Card>;
  if (d === null) return <Card><p className="m-0 text-muted">Not found.</p></Card>;
  const r = d.row;
  const sandboxActive = r.rail === "sandbox" && (r.status === "scheduled" || r.status === "crediting");
  return (
    <Card className="lg:sticky lg:top-[7.5rem]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <Eyebrow>{r.rail === "sandbox" ? "Sandbox payment" : "Razorpay payment"}</Eyebrow>
          <h2 className="m-0 mt-1 text-[1.5rem] font-extrabold">{inr(r.amount + r.bonus)}</h2>
          <div className="text-[0.8125rem] text-muted">{r.offerTitle}</div>
        </div>
        {onClose ? <Button size="sm" variant="ghost" onClick={onClose}>Close</Button> : null}
      </div>
      <div className="mt-2"><StatusPill status={r.status} /></div>
      <dl className="mb-0 mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[0.8125rem]">
        <dt className="text-muted">Cashback ID</dt><dd className="num m-0 break-all">{r.code}</dd>
        <dt className="text-muted">Order</dt><dd className="num m-0 break-all">{r.orderId}</dd>
        <dt className="text-muted">Payment</dt><dd className="num m-0 break-all">{r.paymentId ?? "—"}</dd>
        {r.refundIds.length ? (<><dt className="text-muted">Refunds</dt><dd className="num m-0 break-all">{r.refundIds.join(", ")}</dd></>) : null}
        <dt className="text-muted">Customer</dt><dd className="m-0">{r.customerRef || "Guest"}</dd>
        {r.creditBy && r.kind === "cashback" ? (<><dt className="text-muted">Credit by</dt><dd className="m-0">{dateText(r.creditBy, true)}</dd></>) : null}
        {r.lastError ? (<><dt className="text-bad">Last error</dt><dd className="m-0 text-bad">{r.lastError}</dd></>) : null}
      </dl>
      {r.flag ? (
        <div className="mt-3 grid gap-2 rounded-[0.625rem] bg-warn-soft p-3 text-[0.8125rem] text-warn">
          <span><b>Needs review.</b> {r.flag}</span>
          {canPay ? <div><Button size="sm" onClick={() => reviewed({ cashbackId: id }).catch((e) => setErr(errorText(e)))}>Mark as reviewed</Button></div> : null}
        </div>
      ) : null}
      {canPay && (r.status === "failed" || (r.lastError && (r.status === "scheduled" || r.status === "late"))) ? (
        <div className="mt-3"><Button size="sm" variant="primary" onClick={() => retry({ cashbackId: id }).catch((e) => setErr(errorText(e)))}>Retry now</Button></div>
      ) : null}
      <div className="mt-2"><ErrorNote>{err}</ErrorNote></div>
      <Eyebrow className="mt-4">Events</Eyebrow>
      <ol className="m-0 mt-2 grid gap-2 p-0 [list-style:none]">
        {d.events.map((e, i) => (
          <li key={i} className="text-[0.8125rem]"><span className="text-muted">{dateText(e._creationTime, true)} · </span>{e.message}</li>
        ))}
      </ol>
      {sandboxActive ? (
        <div className="mt-4 grid gap-2">
          <Eyebrow>Sandbox: skip ahead</Eyebrow>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => ff({ cashbackId: id, step: "payout" }).catch((e) => setErr(errorText(e)))}>Run payout now</Button>
            <Button size="sm" onClick={() => ff({ cashbackId: id, step: "deadline" }).catch((e) => setErr(errorText(e)))}>Jump to credit-by date</Button>
          </div>
        </div>
      ) : null}
      <div className="mt-4 text-[0.8125rem]"><a href={`/track/${r.code}`} target="_blank" rel="noreferrer">Shopper's tracking page ↗</a></div>
    </Card>
  );
}
