import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { grade, ISSUERS, lint, offerTitle, rawAmount, type OfferRule } from "../../convex/lib/engine";
import { OfferFacts } from "../components/OfferFacts";
import { Button, Card, ErrorNote, Eyebrow, Field, Input, Pill, Select, Spinner } from "../components/ui";
import { errorText, inr } from "../lib";
import { PageTitle, type Merchant } from "./AppShell";
import { can } from "../../convex/lib/roles";

type Offer = Doc<"offers">;
const CARD_BANKS = ["HDFC", "ICICI", "SBI", "AXIS", "KOTAK", "YES", "IDFC", "INDUSIND", "BOB", "AU", "RBL", "AMEX"];
const WALLETS = ["PAYTM", "PHONEPE", "AMAZONPAY", "MOBIKWIK", "FREECHARGE"];

type Form = {
  kind: "cashback" | "instant";
  valueType: "percent" | "flat";
  value: string;
  cap: string;
  minOrder: string;
  method: "card" | "upi" | "wallet" | "netbanking";
  issuers: string[];
  cardType: "" | "credit" | "debit";
  firstTimeOnly: boolean;
  perCustomerLimit: string;
  budget: string;
  slaDays: string;
  validTill: string;
};

const blank: Form = { kind: "cashback", valueType: "percent", value: "10", cap: "150", minOrder: "500", method: "card", issuers: ["HDFC"], cardType: "credit", firstTimeOnly: false, perCustomerLimit: "1", budget: "50000", slaDays: "3", validTill: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) };

function toForm(o: Offer): Form {
  return {
    kind: o.kind,
    valueType: o.valueType,
    value: String(o.valueType === "flat" ? o.value / 100 : o.value),
    cap: String(o.cap / 100),
    minOrder: String(o.minOrder / 100),
    method: o.method,
    issuers: o.issuers,
    cardType: o.cardType ?? "",
    firstTimeOnly: o.firstTimeOnly,
    perCustomerLimit: String(o.perCustomerLimit),
    budget: String(o.budget / 100),
    slaDays: String(o.slaDays || 3),
    validTill: new Date(o.validTill).toISOString().slice(0, 10),
  };
}

const paise = (s: string) => Math.round((Number(s) || 0) * 100);

function toInput(f: Form) {
  return {
    kind: f.kind,
    valueType: f.valueType,
    value: f.valueType === "flat" ? paise(f.value) : Number(f.value) || 0,
    cap: paise(f.cap),
    minOrder: paise(f.minOrder),
    method: f.method,
    issuers: f.method === "upi" || f.method === "netbanking" ? f.issuers : f.issuers,
    cardType: f.method === "card" && f.cardType ? f.cardType : null,
    firstTimeOnly: f.firstTimeOnly,
    perCustomerLimit: Math.round(Number(f.perCustomerLimit) || 1),
    budget: paise(f.budget),
    slaDays: Math.round(Number(f.slaDays) || 0),
    validTill: new Date(f.validTill + "T23:59:59+05:30").getTime(),
  };
}

export default function Offers({ merchant }: { merchant: Merchant }) {
  const offers = useQuery(api.offers.list);
  const setStatus = useMutation(api.offers.setStatus);
  const [editing, setEditing] = useState<Offer | "new" | null>(null);
  const [err, setErr] = useState("");
  const now = Date.now();
  const edit = can(merchant.role, "offers");

  return (
    <>
      <PageTitle eyebrow="Offers" title="Offers you can stand behind">
        {edit ? <Button variant="primary" onClick={() => setEditing("new")}>New offer</Button> : null}
      </PageTitle>
      <ErrorNote>{err}</ErrorNote>
      {editing ? <Editor key={editing === "new" ? "new" : editing._id} merchant={merchant} offer={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      <Card className="mt-4 overflow-x-auto">
        {offers === undefined ? (
          <Spinner />
        ) : offers.length === 0 ? (
          <p className="m-0 text-muted">No offers yet. Create one to show shoppers an exact amount at checkout.</p>
        ) : (
          <table className="w-full min-w-[45rem] border-collapse text-[0.875rem]">
            <thead>
              <tr className="text-left font-mono text-[0.75rem] uppercase tracking-[0.06em] text-muted">
                <th className="border-b border-line px-2 py-2.5">Offer</th>
                <th className="border-b border-line px-2 py-2.5">At your avg order</th>
                <th className="border-b border-line px-2 py-2.5">Budget used</th>
                <th className="border-b border-line px-2 py-2.5">Credit</th>
                <th className="border-b border-line px-2 py-2.5">Honesty</th>
                <th className="border-b border-line px-2 py-2.5">Status</th>
                <th className="border-b border-line px-2 py-2.5"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {offers.map((o) => {
                const l = lint(o as OfferRule, merchant.aov, now);
                const g = grade(l.score);
                return (
                  <tr key={o._id} className="align-top">
                    <td className="border-b border-line px-2 py-2.5">
                      <div className="font-semibold">{offerTitle(o)}</div>
                      <div className="text-[0.75rem] text-muted">Min {inr(o.minOrder)}{o.cap ? ` · max ${inr(o.cap)}` : ""}{o.firstTimeOnly ? " · first-time" : ""} · <span className="num">{o.code}</span></div>
                    </td>
                    <td className="num border-b border-line px-2 py-2.5">{l.typical ? inr(l.typical) : <span className="text-muted">₹0</span>}</td>
                    <td className="border-b border-line px-2 py-2.5">
                      <div className="num">{inr(o.committed)} <span className="text-muted">/ {inr(o.budget)}</span></div>
                      <div className="mt-1 h-1.5 w-28 overflow-hidden rounded bg-paper"><div className="h-full bg-accent" style={{ width: `${Math.min(100, (o.committed / Math.max(1, o.budget)) * 100)}%` }} /></div>
                    </td>
                    <td className="num border-b border-line px-2 py-2.5">{o.kind === "instant" ? "Instant" : `${o.slaDays}d`}</td>
                    <td className="border-b border-line px-2 py-2.5"><Pill tone={g.tone}><span className="num">{l.score}</span> {g.label}</Pill></td>
                    <td className="border-b border-line px-2 py-2.5">{o.status === "live" ? <Pill tone="good">Live</Pill> : <Pill tone="plain">Paused</Pill>}</td>
                    <td className="border-b border-line px-2 py-2.5">
                      {edit ? <div className="flex flex-wrap justify-end gap-1.5">
                        <Button size="sm" onClick={() => setEditing(o)}>Edit</Button>
                        <Button size="sm" onClick={() => setStatus({ offerId: o._id, status: o.status === "live" ? "paused" : "live" }).catch((e) => setErr(errorText(e)))}>{o.status === "live" ? "Pause" : "Go live"}</Button>
                        <Button size="sm" variant="ghost" onClick={() => setStatus({ offerId: o._id as Id<"offers">, status: "archived" }).catch((e) => setErr(errorText(e)))}>Archive</Button>
                      </div> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

function Editor({ merchant, offer, onClose }: { merchant: Merchant; offer: Offer | null; onClose: () => void }) {
  const save = useMutation(api.offers.save);
  const [f, setF] = useState<Form>(offer ? toForm(offer) : blank);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const input = toInput(f);
  const rule: OfferRule = useMemo(
    () => ({ ...input, code: offer?.code ?? "off_new", committed: offer?.committed ?? 0, validFrom: 0, status: "live" }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(input), offer?._id],
  );
  const l = lint(rule, merchant.aov, Date.now());
  const g = grade(l.score);
  const issuerChoices = f.method === "card" ? CARD_BANKS : f.method === "wallet" ? WALLETS : [...CARD_BANKS.filter((b) => b !== "AMEX")];

  async function submit(status: "live" | "paused") {
    setErr("");
    setBusy(true);
    try {
      await save({ offerId: offer?._id ?? null, input, status });
      onClose();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.2fr_.8fr]">
      <Card>
        <div className="mb-3 flex items-center justify-between"><h2 className="m-0 text-[1.1875rem] font-bold">{offer ? "Edit offer" : "New offer"}</h2><Button size="sm" variant="ghost" onClick={onClose}>Close</Button></div>
        <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void submit("live"); }} noValidate>
          <Field label="Type" htmlFor="f_kind"><Select id="f_kind" value={f.kind} onChange={(e) => set("kind", e.target.value as Form["kind"])}><option value="cashback">Cashback (paid back later)</option><option value="instant">Instant discount</option></Select></Field>
          <Field label="Value" htmlFor="f_vt"><Select id="f_vt" value={f.valueType} onChange={(e) => set("valueType", e.target.value as Form["valueType"])}><option value="percent">Percent of order</option><option value="flat">Flat amount</option></Select></Field>
          <Field label={f.valueType === "flat" ? "Amount (₹)" : "Percent (%)"} htmlFor="f_v"><Input id="f_v" type="number" min={0} step="0.5" value={f.value} onChange={(e) => set("value", e.target.value)} /></Field>
          <Field label="Max per order (₹)" htmlFor="f_cap" hint={f.valueType === "flat" ? "Not used for flat offers" : "0 means no cap"}><Input id="f_cap" type="number" min={0} value={f.cap} disabled={f.valueType === "flat"} onChange={(e) => set("cap", e.target.value)} /></Field>
          <Field label="Minimum order (₹)" htmlFor="f_min"><Input id="f_min" type="number" min={0} value={f.minOrder} onChange={(e) => set("minOrder", e.target.value)} /></Field>
          <Field label="Payment method" htmlFor="f_m"><Select id="f_m" value={f.method} onChange={(e) => setF((x) => ({ ...x, method: e.target.value as Form["method"], issuers: [], cardType: e.target.value === "card" ? x.cardType : "" }))}><option value="card">Card</option><option value="upi">UPI</option><option value="wallet">Wallet</option><option value="netbanking">Netbanking</option></Select></Field>
          {f.method === "card" ? (
            <Field label="Card type" htmlFor="f_ct"><Select id="f_ct" value={f.cardType} onChange={(e) => set("cardType", e.target.value as Form["cardType"])}><option value="">Credit or debit</option><option value="credit">Credit only</option><option value="debit">Debit only</option></Select></Field>
          ) : null}
          <div className="sm:col-span-2">
            <div className="mb-1 text-[0.75rem] font-semibold text-muted">{f.method === "wallet" ? "Wallets" : "Banks"} <span className="font-normal">(none selected = any)</span></div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Issuers">
              {issuerChoices.map((b) => {
                const on = f.issuers.includes(b);
                return (
                  <button type="button" key={b} aria-pressed={on} onClick={() => set("issuers", on ? f.issuers.filter((x) => x !== b) : [...f.issuers, b])} className={`cursor-pointer rounded-full border px-2.5 py-1 text-[0.75rem] font-semibold ${on ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface text-muted"}`}>
                    {ISSUERS[b]}
                  </button>
                );
              })}
            </div>
          </div>
          <Field label="Uses per customer" htmlFor="f_lim"><Input id="f_lim" type="number" min={1} value={f.perCustomerLimit} onChange={(e) => set("perCustomerLimit", e.target.value)} /></Field>
          <Field label="Total budget (₹)" htmlFor="f_b"><Input id="f_b" type="number" min={1} value={f.budget} onChange={(e) => set("budget", e.target.value)} /></Field>
          <Field label="Credit within (days)" htmlFor="f_sla" hint={f.kind === "instant" ? "Instant discounts apply at payment" : "Your promise to the shopper"}><Input id="f_sla" type="number" min={1} max={90} value={f.slaDays} disabled={f.kind === "instant"} onChange={(e) => set("slaDays", e.target.value)} /></Field>
          <Field label="Valid till" htmlFor="f_till"><Input id="f_till" type="date" value={f.validTill} onChange={(e) => set("validTill", e.target.value)} /></Field>
          <label className="flex items-center gap-2 text-[0.875rem] sm:col-span-2"><input type="checkbox" checked={f.firstTimeOnly} onChange={(e) => set("firstTimeOnly", e.target.checked)} /> Only for a customer's first payment with this method at your store</label>
          <div className="sm:col-span-2"><ErrorNote>{err}</ErrorNote></div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : offer?.status === "live" ? "Save" : "Save and go live"}</Button>
            <Button type="button" disabled={busy} onClick={() => void submit("paused")}>Save as paused</Button>
          </div>
        </form>
      </Card>
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><Eyebrow>What shoppers see</Eyebrow><Pill tone={g.tone}><span className="num">{l.score}</span> · {g.label}</Pill></div>
        <OfferFacts offer={rule} heroLabel={`On a typical ${inr(merchant.aov)} order`} heroAmount={merchant.aov >= rule.minOrder ? rawAmount(rule, merchant.aov) : 0} />
        <Eyebrow className="mt-4">Honesty check</Eyebrow>
        {l.issues.length ? (
          <ul className="m-0 mt-2 grid gap-2 p-0 [list-style:none]">
            {l.issues.map((i) => (
              <li key={i.code} className="grid grid-cols-[auto_1fr] items-start gap-2.5 text-[0.8125rem]"><Pill tone={i.level === "fix" ? "bad" : i.level === "warn" ? "warn" : "info"}>{i.level === "fix" ? "Fix" : i.level === "warn" ? "Warn" : "Info"}</Pill><span>{i.message}</span></li>
            ))}
          </ul>
        ) : (
          <p className="mb-0 mt-2 text-[0.875rem] text-muted">No issues. This offer says what it pays.</p>
        )}
      </Card>
    </div>
  );
}
