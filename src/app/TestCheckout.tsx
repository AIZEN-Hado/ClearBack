import { useState } from "react";
import { useAction, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Button, Card, ErrorNote, Eyebrow, Field, Input, Pill } from "../components/ui";
import { ClearbackWidget } from "../components/Widget";
import type { WidgetQuote } from "../widget/core";
import { errorText, inr } from "../lib";
import { PageTitle, type Merchant } from "./AppShell";
import { Detail } from "./Payments";

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open(): void; on(ev: string, cb: (r: any) => void): void };
  }
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => res();
    s.onerror = () => rej(new Error("Couldn't load Razorpay Checkout."));
    document.head.appendChild(s);
  });
}

export default function TestCheckout({ merchant }: { merchant: Merchant }) {
  const offers = useQuery(api.offers.list);
  const testPay = useAction(api.dashboard.testPay);
  const createOrder = useAction(api.dashboard.testCreateOrder);
  const verify = useAction(api.dashboard.testVerify);
  const [amount, setAmount] = useState("898");
  const [customer, setCustomer] = useState("cust_test_1");
  const [quote, setQuote] = useState<WidgetQuote | null>(null);
  const [late, setLate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [lastId, setLastId] = useState<string | null>(null);
  const paise = Math.round((Number(amount) || 0) * 100);
  const liveCount = offers?.filter((o) => o.status === "live").length ?? 0;
  const best = quote?.best?.eligible ? quote.best : null;

  async function run(kind: "sandbox" | "razorpay") {
    if (!quote?.quote_id) return;
    setErr("");
    setBusy(true);
    try {
      if (kind === "sandbox") {
        const { code } = await testPay({ quoteCode: quote.quote_id, simulateBankDelay: late });
        setLastId(code);
      } else {
        const order = await createOrder({ quoteCode: quote.quote_id });
        await loadRazorpay();
        const rzp = new window.Razorpay!({
          key: order.keyId,
          order_id: order.orderId,
          amount: order.amount,
          currency: "INR",
          name: merchant.name,
          description: "Clearback test checkout",
          handler: async (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
            try {
              const { code } = await verify({ orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature });
              setLastId(code);
            } catch (e) {
              setErr(errorText(e));
            }
          },
          theme: { color: "#2347E8" },
        });
        rzp.on("payment.failed", (r) => setErr(r?.error?.description ?? "Payment failed."));
        rzp.open();
      }
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle eyebrow="Test checkout" title="Try your offers like a shopper" />
      {offers && liveCount === 0 ? (
        <Card className="mb-4 border-warn"><b>No live offers.</b> <span className="text-muted">Shoppers won't see anything yet. <Link to="/app/offers">Put an offer live</Link> first.</span></Card>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <Card>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cart total (₹)" htmlFor="tc_amt"><Input id="tc_amt" type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
              <Field label="Customer ID" htmlFor="tc_cust" hint="Use a new ID to test first-time offers."><Input id="tc_cust" value={customer} onChange={(e) => setCustomer(e.target.value)} /></Field>
            </div>
          </Card>
          {merchant.publishableKey && paise >= 100 ? (
            <ClearbackWidget publishableKey={merchant.publishableKey} amount={paise} customerId={customer} onQuote={setQuote} />
          ) : (
            <Card><p className="m-0 text-muted">Enter a cart total of at least ₹1.</p></Card>
          )}
        </div>
        <div className="grid gap-4">
          <Card>
            <Eyebrow>Pay</Eyebrow>
            <div className="mt-2 text-[0.9375rem]">
              {best ? (
                <>Locks <b>{inr(best.amount)}</b> {best.type === "instant" ? "off this order" : `cashback, due within ${best.credit_within_days} day${best.credit_within_days === 1 ? "" : "s"}`}.</>
              ) : (
                <span className="text-muted">Pick a payment method that gets an offer to enable payment.</span>
              )}
            </div>
            <label className="mt-3 flex items-center gap-2 text-[0.875rem] text-muted"><input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} /> Sandbox: simulate the bank missing the credit date</label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" disabled={!best || busy} onClick={() => run("sandbox")}>Pay in sandbox</Button>
              <Button disabled={!best || busy || !merchant.razorpay} onClick={() => run("razorpay")}>
                Pay with Razorpay Checkout {merchant.razorpay ? <Pill tone={merchant.razorpay.mode === "live" ? "bad" : "warn"}>{merchant.razorpay.mode}</Pill> : null}
              </Button>
            </div>
            {!merchant.razorpay ? <p className="mb-0 mt-2 text-[0.8125rem] text-muted"><Link to="/app/developers">Connect Razorpay test keys</Link> to pay through real Razorpay Checkout.</p> : merchant.razorpay.mode === "live" ? <p className="mb-0 mt-2 text-[0.8125rem] text-bad">Live keys: this charges a real card.</p> : null}
            <div className="mt-2"><ErrorNote>{err}</ErrorNote></div>
          </Card>
          {lastId ? <LastPayment code={lastId} /> : null}
        </div>
      </div>
    </>
  );
}

function LastPayment({ code }: { code: string }) {
  const rows = useQuery(api.ledger.list, { paginationOpts: { numItems: 10, cursor: null } });
  const row = rows?.page.find((r) => r.code === code);
  if (!row) return null;
  return <Detail id={row._id as Id<"cashbacks">} />;
}
