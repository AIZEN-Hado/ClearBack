import { useState } from "react";
import { useAction } from "convex/react";
import { useNavigate } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { SiteFooter, SiteHeader } from "../components/SiteHeader";
import { Button, Card, ErrorNote, Eyebrow, Pill, Spinner } from "../components/ui";
import { ClearbackWidget, useDemoKey } from "../components/Widget";
import type { WidgetQuote } from "../widget/core";
import { errorText, inr } from "../lib";

const ITEMS = [
  { id: "beans", name: "Single-origin beans, 250 g", price: 64900 },
  { id: "cold", name: "Cold brew concentrate, 500 ml", price: 24900 },
  { id: "kit", name: "Pour-over kit", price: 129900 },
  { id: "mug", name: "Stoneware mug", price: 39900 },
];

export default function Demo() {
  const key = useDemoKey();
  const pay = useAction(api.demo.pay);
  const nav = useNavigate();
  const [qty, setQty] = useState<Record<string, number>>({ beans: 1, cold: 1, kit: 0, mug: 0 });
  const [quote, setQuote] = useState<WidgetQuote | null>(null);
  const [late, setLate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [paidNoOffer, setPaidNoOffer] = useState(false);
  const total = ITEMS.reduce((s, i) => s + i.price * (qty[i.id] ?? 0), 0);
  const best = quote?.best?.eligible ? quote.best : null;
  const charge = best?.type === "instant" ? total - best.amount : total;

  function addCheapestFor(add: number) {
    const pick = [...ITEMS].sort((a, b) => a.price - b.price).find((i) => i.price >= add) ?? ITEMS[2];
    setQty((q) => ({ ...q, [pick.id]: (q[pick.id] ?? 0) + 1 }));
  }

  async function onPay() {
    setErr("");
    if (!quote?.quote_id) {
      setPaidNoOffer(true);
      return;
    }
    setBusy(true);
    try {
      const { code } = await pay({ quoteCode: quote.quote_id, simulateBankDelay: late });
      nav(`/track/${code}?demo=1`);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-[var(--wrap)] px-[var(--gutter)] py-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
          <div>
            <Eyebrow>A sample store on the real API. Payments are simulated, so no money moves.</Eyebrow>
            <h1 className="mt-2 text-[clamp(1.75rem,4vw,2.375rem)] font-extrabold">Kettle &amp; Kiln Coffee</h1>
          </div>
          <Pill tone="info">Sandbox payments</Pill>
        </div>
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Card>
            <Eyebrow>Your cart</Eyebrow>
            <div className="mt-2">
              {ITEMS.map((i) => (
                <div key={i.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b border-line py-2.5">
                  <div>
                    <div className="font-semibold">{i.name}</div>
                    <div className="num text-[0.8125rem] text-muted">{inr(i.price)}</div>
                  </div>
                  <div className="inline-flex items-center rounded-[0.5625rem] border border-line">
                    <button className="h-8 w-8 cursor-pointer text-[1.125rem]" aria-label={`Remove one ${i.name}`} onClick={() => setQty((q) => ({ ...q, [i.id]: Math.max(0, (q[i.id] ?? 0) - 1) }))}>−</button>
                    <span className="num min-w-[1.375rem] text-center">{qty[i.id] ?? 0}</span>
                    <button className="h-8 w-8 cursor-pointer text-[1.125rem]" aria-label={`Add one ${i.name}`} onClick={() => setQty((q) => ({ ...q, [i.id]: (q[i.id] ?? 0) + 1 }))}>+</button>
                  </div>
                  <div className="num min-w-[4.5rem] text-right">{inr(i.price * (qty[i.id] ?? 0))}</div>
                </div>
              ))}
            </div>
            <div className="flex justify-between pt-3 font-semibold"><span>Order total</span><span className="num">{inr(total)}</span></div>
            <p className="mb-0 mt-4 text-[0.8125rem] text-muted">This store runs three offers: 10% cashback on HDFC credit cards (min ₹500), ₹50 on a first UPI payment, and 5% off instantly on ICICI debit cards (min ₹1,000). Switch methods in the widget to see each one checked.</p>
          </Card>
          <div className="grid gap-3.5 md:sticky md:top-[4.75rem]">
            {key && total > 0 ? (
              <ClearbackWidget publishableKey={key} amount={total} onQuote={setQuote} onNudge={addCheapestFor} />
            ) : total === 0 ? (
              <Card><p className="m-0 text-muted">Add an item to see offers.</p></Card>
            ) : (
              <Card className="grid h-[13.75rem] place-items-center"><Spinner /></Card>
            )}
            <label className="flex items-center gap-2 text-[0.875rem] text-muted">
              <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} />
              Simulate the bank missing the credit date
            </label>
            <ErrorNote>{err}</ErrorNote>
            {paidNoOffer ? (
              <Card><b>Payment successful.</b> <span className="text-muted">No offer applied, and the shopper knew that before paying.</span></Card>
            ) : (
              <Button variant="primary" className="w-full py-3.5 text-[1rem]" disabled={busy || total === 0} onClick={onPay}>
                {busy ? "Paying…" : best ? (best.type === "instant" ? `Pay ${inr(charge)} · ${inr(best.amount)} off` : `Pay ${inr(total)} · lock ${inr(best.amount)} cashback`) : `Pay ${inr(total)}`}
              </Button>
            )}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
