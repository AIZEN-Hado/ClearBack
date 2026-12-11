import { useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Button, Card, ErrorNote, Eyebrow, Pill, Spinner } from "../components/ui";
import { ago, dateText, errorText, inr } from "../lib";
import { PageTitle } from "./AppShell";

const STATUS: Record<string, { tone: "good" | "warn" | "bad" | "info" | "plain"; label: string }> = {
  awaiting_payment: { tone: "plain", label: "Awaiting payment" },
  scheduled: { tone: "info", label: "Scheduled" },
  crediting: { tone: "info", label: "Refund processing" },
  credited: { tone: "good", label: "Credited" },
  late: { tone: "warn", label: "Late · compensating" },
  compensated: { tone: "warn", label: "Compensated" },
  released: { tone: "plain", label: "Released" },
  failed: { tone: "bad", label: "Failed" },
};

export function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? { tone: "plain" as const, label: status };
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

function methodLabel(m: { type: string; issuer: string | null; cardType: string | null }) {
  return [m.issuer, m.cardType, m.type.toUpperCase() === "UPI" ? "UPI" : m.type].filter(Boolean).join(" ");
}

export default function Payments() {
  const { results, status, loadMore } = usePaginatedQuery(api.ledger.list, {}, { initialNumItems: 25 });
  const [sp, setSp] = useSearchParams();
  const selected = sp.get("id") as Id<"cashbacks"> | null;

  return (
    <>
      <PageTitle eyebrow="Payments" title="Cashback ledger" />
      <div className={`grid items-start gap-4 ${selected ? "lg:grid-cols-[1.3fr_.7fr]" : ""}`}>
        <Card className="overflow-x-auto">
          {status === "LoadingFirstPage" ? (
            <Spinner />
          ) : results.length === 0 ? (
            <p className="m-0 text-muted">No payments yet. <Link to="/app/test">Run a test checkout</Link>.</p>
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
                  <tr key={r._id} tabIndex={0} onClick={() => setSp({ id: r._id })} onKeyDown={(e) => (e.key === "Enter" ? setSp({ id: r._id }) : null)} className={`cursor-pointer ${selected === r._id ? "bg-accent-soft" : "hover:bg-paper"}`}>
                    <td className="border-b border-line px-2 py-2.5">
                      <div className="num text-[0.8125rem]">{r.code.slice(0, 14)}…</div>
                      <div className="text-[0.75rem] text-muted">{ago(r._creationTime)}{r.rail === "sandbox" ? " · sandbox" : ""}</div>
                    </td>
                    <td className="border-b border-line px-2 py-2.5 capitalize">{methodLabel(r.method)}</td>
                    <td className="num border-b border-line px-2 py-2.5">{inr(r.amount)}{r.bonus ? <span className="text-warn"> +{inr(r.bonus)}</span> : null}<div className="text-[0.75rem] text-muted">on {inr(r.orderAmount)}</div></td>
                    <td className="border-b border-line px-2 py-2.5">{r.kind === "instant" ? "Instant" : r.creditBy ? dateText(r.creditBy) : "—"}</td>
                    <td className="border-b border-line px-2 py-2.5"><StatusPill status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {status === "CanLoadMore" ? <div className="mt-3"><Button size="sm" onClick={() => loadMore(25)}>Load more</Button></div> : null}
        </Card>
        {selected ? <Detail id={selected} onClose={() => setSp({})} /> : null}
      </div>
    </>
  );
}

export function Detail({ id, onClose }: { id: Id<"cashbacks">; onClose?: () => void }) {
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
        {d.refundIds.length ? (<><dt className="text-muted">Refunds</dt><dd className="num m-0 break-all">{d.refundIds.join(", ")}</dd></>) : null}
        <dt className="text-muted">Customer</dt><dd className="m-0">{r.customerRef || "Guest"}</dd>
        {r.creditBy && r.kind === "cashback" ? (<><dt className="text-muted">Credit by</dt><dd className="m-0">{dateText(r.creditBy, true)}</dd></>) : null}
        {r.lastError ? (<><dt className="text-bad">Last error</dt><dd className="m-0 text-bad">{r.lastError}</dd></>) : null}
      </dl>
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
          <ErrorNote>{err}</ErrorNote>
        </div>
      ) : null}
      <div className="mt-4 text-[0.8125rem]"><a href={`/track/${r.code}`} target="_blank" rel="noreferrer">Shopper's tracking page ↗</a></div>
    </Card>
  );
}
