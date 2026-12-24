import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { SiteHeader } from "../components/SiteHeader";
import { Button, Card, ErrorNote, Eyebrow, Pill, Spinner } from "../components/ui";
import { dateText, errorText, inr } from "../lib";

const STATUS: Record<string, { tone: "good" | "warn" | "bad" | "info" | "plain"; label: string }> = {
  awaiting_payment: { tone: "plain", label: "Waiting for payment" },
  scheduled: { tone: "info", label: "On its way" },
  crediting: { tone: "info", label: "Bank is processing" },
  credited: { tone: "good", label: "Sent to you" },
  late: { tone: "warn", label: "Late, paying now" },
  compensated: { tone: "good", label: "Paid with late bonus" },
  released: { tone: "plain", label: "Order not paid" },
  failed: { tone: "bad", label: "Delayed, the store has been told" },
  ineligible: { tone: "plain", label: "Not eligible" },
  reversed: { tone: "plain", label: "Order returned" },
};

const WARN = new Set(["late", "bank_delay", "ineligible", "reversed", "released"]);

export default function Track() {
  const { code = "" } = useParams();
  const [sp] = useSearchParams();
  const isDemo = sp.get("demo") === "1";
  const data = useQuery(api.ledger.track, { code });
  const ff = useMutation(api.demo.fastForward);
  const [err, setErr] = useState("");

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid max-w-[35rem] gap-4 px-[var(--gutter)] py-8">
        {data === undefined ? (
          <div className="grid place-items-center py-20"><Spinner /></div>
        ) : data === null ? (
          <Card><h1 className="m-0 text-[1.5rem] font-bold">Tracking link not found</h1><p className="mb-0 text-muted">Check the link from your order confirmation.</p></Card>
        ) : (
          <>
            <div>
              <Eyebrow>{data.merchantName}{data.sandbox ? " (sandbox, no real money)" : ""}</Eyebrow>
              <h1 className="mb-1 mt-2 text-[2rem] font-extrabold">
                {data.status === "ineligible" || data.status === "reversed" ? "No cashback on this order" : `${inr(data.amount + data.bonus)} ${data.kind === "instant" ? "saved" : "cashback"}`}
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone={STATUS[data.status].tone}>{STATUS[data.status].label}</Pill>
                <span className="text-[0.875rem] text-muted">{data.offerTitle}</span>
              </div>
            </div>
            <Card>
              <dl className="m-0 grid grid-cols-2 gap-y-2 text-[0.875rem]">
                <dt className="text-muted">Order</dt><dd className="num m-0 text-right">{inr(data.orderAmount)}</dd>
                <dt className="text-muted">{data.kind === "instant" ? "Discount" : "Cashback"}</dt><dd className="num m-0 text-right">{inr(data.amount)}</dd>
                {data.bonus ? (<><dt className="text-muted">Late bonus</dt><dd className="num m-0 text-right">{inr(data.bonus)}</dd></>) : null}
                {data.kind === "cashback" && data.creditBy ? (<><dt className="text-muted">Promised by</dt><dd className="m-0 text-right">{dateText(data.creditBy)}</dd></>) : null}
                {data.creditedAt ? (<><dt className="text-muted">Paid</dt><dd className="m-0 text-right">{dateText(data.creditedAt, true)}</dd></>) : null}
              </dl>
            </Card>
            {data.kind === "cashback" && !data.sandbox && (data.status === "credited" || data.status === "compensated" || data.status === "crediting") ? (
              <p className="m-0 text-[0.875rem] text-muted">It goes back to the card, bank account or wallet you paid with. Banks usually take 5–7 working days to show it.</p>
            ) : null}
            <Card>
              <Eyebrow>Timeline</Eyebrow>
              <ol className="m-0 mt-3 grid gap-3 p-0 [list-style:none]">
                {data.steps.map((s, i) => (
                  <li key={i} className="grid grid-cols-[1.375rem_1fr] gap-2.5">
                    <span className={`grid h-[1.375rem] w-[1.375rem] place-items-center rounded-full text-[0.75rem] text-white ${WARN.has(s.type) ? "bg-warn" : "bg-good"}`}>{WARN.has(s.type) ? "!" : "✓"}</span>
                    <div><div className="text-[0.875rem]">{s.message}</div><div className="text-[0.75rem] text-muted">{dateText(s._creationTime, true)}</div></div>
                  </li>
                ))}
              </ol>
            </Card>
            {isDemo && data.sandbox && (data.status === "scheduled" || data.status === "crediting") ? (
              <Card>
                <Eyebrow>Fast-forward the demo</Eyebrow>
                <p className="my-2 text-[0.875rem] text-muted">In real life this waits for the payout time and the credit-by date. Skip ahead:</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => ff({ code, step: "payout" }).catch((e) => setErr(errorText(e)))}>Run the payout now</Button>
                  <Button size="sm" onClick={() => ff({ code, step: "deadline" }).catch((e) => setErr(errorText(e)))}>Jump to the credit-by date</Button>
                </div>
                <div className="mt-2"><ErrorNote>{err}</ErrorNote></div>
              </Card>
            ) : null}
            {isDemo ? <Link to="/demo" className="text-[0.875rem]">← Back to the store</Link> : null}
          </>
        )}
      </main>
    </>
  );
}
