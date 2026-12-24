import { useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { Card, Eyebrow, Pill, Spinner } from "../components/ui";
import { inr } from "../lib";
import { PageTitle, type Merchant } from "./AppShell";
import { StatusPill } from "./Payments";
import { can } from "../../convex/lib/roles";
import { EnvSwitch, Segmented, useEnv } from "./env";

export default function Overview({ merchant }: { merchant: Merchant }) {
  const [env, setEnv] = useEnv(merchant);
  const [days, setDays] = useState<14 | 30 | 90>(30);
  const stats = useQuery(api.ledger.stats, { env, days });
  const tried = useQuery(api.ledger.list, { env: "sandbox", paginationOpts: { numItems: 1, cursor: null } });
  const offers = useQuery(api.offers.list);
  const recent = useQuery(api.ledger.list, { env, paginationOpts: { numItems: 6, cursor: null } });
  const liveOffers = offers?.filter((o) => o.status === "live").length ?? 0;
  const steps = [
    { done: (offers?.length ?? 0) > 0 && liveOffers > 0, label: "Put an offer live", to: "/app/offers" },
    { done: (tried?.page.length ?? 0) > 0 || !!merchant.razorpay?.lastWebhookAt, label: "Run a test checkout", to: "/app/test" },
    { done: !!merchant.razorpay, label: "Connect Razorpay", to: "/app/developers" },
    { done: !!merchant.razorpay?.lastWebhookAt, label: "Receive your first Razorpay webhook", to: "/app/developers" },
  ];
  const remaining = steps.filter((s) => !s.done).length;

  return (
    <>
      <PageTitle eyebrow="Overview" title={merchant.name}>
        <div className="flex flex-wrap gap-2">
          <EnvSwitch value={env} onChange={setEnv} />
          <Segmented label="Period" options={[{ value: 14, label: "14 d" }, { value: 30, label: "30 d" }, { value: 90, label: "90 d" }]} value={days} onChange={setDays} />
        </div>
      </PageTitle>
      {remaining && can(merchant.role, "developers") ? (
        <Card className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-[1.125rem] font-bold">Get to live</h2>
            <Pill tone="info">{steps.length - remaining} of {steps.length} done</Pill>
          </div>
          <ol className="m-0 mt-3 grid gap-2 p-0 [list-style:none] sm:grid-cols-2">
            {steps.map((s, i) => (
              <li key={s.label}>
                <Link to={s.to} className={`flex items-center gap-2.5 rounded-[0.625rem] border px-3 py-2.5 text-[0.875rem] no-underline ${s.done ? "border-line text-muted" : "border-accent text-ink"}`}>
                  <span className={`grid h-[1.375rem] w-[1.375rem] place-items-center rounded-full text-[0.75rem] ${s.done ? "bg-good text-white" : "border-2 border-line text-muted"}`}>{s.done ? "✓" : i + 1}</span>
                  {s.label}
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      ) : null}

      {stats === undefined ? (
        <div className="grid place-items-center py-10"><Spinner /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Cashback promised" value={inr(stats.promised)} sub={`${stats.payments} payments, ${inr(stats.sales)} in sales`} />
            <Kpi label="Paid on time" value={stats.settled ? `${Math.round((stats.onTime / stats.settled) * 100)}%` : "—"} sub={`${stats.onTime} of ${stats.settled} settled`} />
            <Kpi label="Auto-compensated" value={String(stats.compensated)} sub={`${inr(stats.bonusPaid)} in late bonuses`} />
            <Kpi label="In progress" value={String(stats.pending)} sub={stats.needsAttention ? `${stats.needsAttention} need attention` : "None need attention"} tone={stats.needsAttention ? "bad" : undefined} />
          </div>
          <Card className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 text-[1.125rem] font-bold">Last {days} days</h2>
              <div className="flex gap-3 text-[0.75rem] text-muted">
                <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-line" />Promised</span>
                <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-accent" />Paid</span>
              </div>
            </div>
            {stats.complete ? null : <p className="mb-0 mt-1 text-[0.8125rem] text-warn">More payments than this page can add up. These figures cover the latest 4,000; export the ledger for the full period.</p>}
            <Chart data={stats.daily} />
          </Card>
        </>
      )}

      <Card className="mt-4">
        <div className="flex items-center justify-between">
          <h2 className="m-0 text-[1.125rem] font-bold">Recent payments</h2>
          <Link to="/app/payments" className="text-[0.875rem]">All payments →</Link>
        </div>
        {recent === undefined ? (
          <div className="py-6"><Spinner /></div>
        ) : recent.page.length === 0 ? (
          <p className="mb-0 text-muted">No payments yet. {can(merchant.role, "test") ? <><Link to="/app/test">Run a test checkout</Link> to see one here.</> : null}</p>
        ) : (
          <div className="mt-2 divide-y divide-line">
            {recent.page.map((r) => (
              <div key={r._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[0.875rem]">
                <div className="min-w-0">
                  <div className="truncate font-semibold">{r.offerTitle}</div>
                  <div className="text-[0.75rem] text-muted">{r.rail === "sandbox" ? "Sandbox · " : ""}{inr(r.orderAmount)} order</div>
                </div>
                <div className="flex items-center gap-3"><span className="num">{inr(r.amount + r.bonus)}</span><StatusPill status={r.status} /></div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "bad" }) {
  return (
    <Card>
      <Eyebrow>{label}</Eyebrow>
      <div className={`num mt-2 font-display text-[1.625rem] font-extrabold ${tone === "bad" ? "text-bad" : ""}`}>{value}</div>
      <div className="mt-1 text-[0.75rem] text-muted">{sub}</div>
    </Card>
  );
}

function Chart({ data }: { data: { day: string; promised: number; paid: number }[] }) {
  const max = Math.max(100, ...data.map((d) => d.promised), ...data.map((d) => d.paid));
  // On a phone the chart scrolls sideways: start at today, not a month ago.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [data.length]);
  const W = 700, H = 160, pad = 24, bw = (W - pad) / data.length;
  return (
    <div ref={box} className="mt-3 overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H + 22}`} className="min-w-[32.5rem] w-full" role="img" aria-label="Cashback promised and paid per day">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad} x2={W} y1={H - f * (H - 10)} y2={H - f * (H - 10)} stroke="var(--line)" strokeDasharray={f ? "3 4" : undefined} />
            <text x={0} y={H - f * (H - 10) + 4} fontSize="10" fill="var(--muted)" fontFamily="var(--font-mono)">{f ? inr(Math.round((max * f) / 100) * 100).replace("₹", "") : "0"}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = pad + i * bw + bw * 0.1;
          const hp = (d.promised / max) * (H - 10);
          const hd = (d.paid / max) * (H - 10);
          return (
            <g key={d.day}>
              <rect x={x} y={H - hp} width={bw * 0.38} height={hp} rx="2" fill="var(--line)"><title>{`${d.day}: promised ${inr(d.promised)}`}</title></rect>
              <rect x={x + bw * 0.42} y={H - hd} width={bw * 0.38} height={hd} rx="2" fill="var(--accent)"><title>{`${d.day}: paid ${inr(d.paid)}`}</title></rect>
              {i % Math.ceil(data.length / 7) === 0 ? <text x={x} y={H + 16} fontSize="10" fill="var(--muted)" fontFamily="var(--font-mono)">{d.day.slice(5)}</text> : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
