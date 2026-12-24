import { SiteFooter, SiteHeader } from "../components/SiteHeader";
import { Card, Code, Eyebrow } from "../components/ui";
import { PUBLIC_API } from "../lib";

const B = PUBLIC_API;

const SECTIONS: { id: string; title: string }[] = [
  { id: "overview", title: "How it fits" },
  { id: "auth", title: "Authentication" },
  { id: "widget", title: "Checkout widget" },
  { id: "quote", title: "POST /v1/quote" },
  { id: "orders", title: "POST /v1/orders" },
  { id: "verify", title: "POST /v1/payments/verify" },
  { id: "cashbacks", title: "GET /v1/cashbacks/:id" },
  { id: "razorpay-webhooks", title: "Razorpay webhooks" },
  { id: "webhooks", title: "Clearback webhooks" },
  { id: "statuses", title: "Cashback statuses" },
  { id: "errors", title: "Errors" },
];

function H({ id, children }: { id: string; children: React.ReactNode }) {
  return <h2 id={id} className="mb-3 mt-10 scroll-mt-24 text-[1.5rem] font-bold first:mt-0">{children}</h2>;
}
function P({ children }: { children: React.ReactNode }) {
  return <p className="my-3 max-w-[70ch] text-[0.9375rem] leading-[1.65]">{children}</p>;
}
function M({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-paper px-1 py-0.5 font-mono text-[0.8125rem] ring-1 ring-line">{children}</code>;
}

export default function Docs() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid max-w-[var(--wrap)] gap-8 px-[var(--gutter)] py-8 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="On this page" className="lg:sticky lg:top-[5rem] lg:self-start">
          <Eyebrow>API reference</Eyebrow>
          <ul className="m-0 mt-3 grid gap-1 p-0 text-[0.875rem] [list-style:none]">
            {SECTIONS.map((s) => (
              <li key={s.id}><a href={`#${s.id}`} className="text-muted no-underline hover:text-ink">{s.title}</a></li>
            ))}
          </ul>
        </nav>
        <article className="min-w-0">
          <h1 className="m-0 text-[clamp(1.875rem,4vw,2.5rem)] font-extrabold">Clearback API</h1>
          <P>Base URL <M>{B}</M>. All amounts are integers in paise (₹1 = 100). Requests and responses are JSON.</P>

          <H id="overview">How it fits</H>
          <Card>
            <ol className="m-0 grid gap-2 pl-5 text-[0.9375rem]">
              <li>Your checkout page shows the <b>widget</b> with your publishable key. It calls <M>/v1/quote</M> and gives you a <M>quote_id</M> when the shopper's choice gets an offer.</li>
              <li>When the shopper pays, your server calls <M>/v1/orders</M> with your secret key. Clearback locks the quote, reserves the amount and creates the Razorpay order for the right amount (minus any instant discount). Send your own order total so the two can be compared.</li>
              <li>Open Razorpay Checkout with that order, exactly as you do today.</li>
              <li>Razorpay's <M>payment.captured</M> webhook (or your call to <M>/v1/payments/verify</M>) starts the clock. Clearback pays the cashback as a partial refund on that payment before the credit-by date, and adds your late bonus automatically if the date is missed.</li>
            </ol>
          </Card>

          <H id="auth">Authentication</H>
          <P>Send <M>Authorization: Bearer &lt;key&gt;</M>. Publishable keys (<M>cb_pk_…</M>) can only request quotes and are safe in browsers. Secret keys (<M>cb_sk_…</M>) create orders and read cashbacks; keep them on your server. Find both under Dashboard → Developers.</P>

          <H id="widget">Checkout widget</H>
          <Code>{`<div id="offers"></div>
<script src="${B}/widget.js"></script>
<script>
  const w = Clearback.mount("#offers", {
    key: "cb_pk_…",          // required
    amount: 89800,           // required, paise
    customerId: "cust_42",   // optional; enables first-time and per-customer rules
    accent: "#1D3FE0",       // optional
    onQuote(q) {},           // q.quote_id is set when the chosen method gets an offer
    onNudge(addAmount) {},   // shopper tapped "Add ₹X more"
  });
  w.update({ amount: 120000 }); // when the cart changes
</script>

<!-- Or without JavaScript: -->
<div data-clearback-key="cb_pk_…" data-clearback-amount="89800"></div>`}</Code>
          <P>The widget renders inside a Shadow DOM, so your CSS can't break it. Without a <M>customerId</M>, first-time and per-customer rules are treated as met.</P>

          <H id="quote">POST /v1/quote</H>
          <P>Exact amounts for one cart. Without <M>method</M>, you get every live offer with <M>amount_with_method</M> (what this cart gets if paid that way). With <M>method</M>, you also get <M>best</M> and, if it's eligible, a <M>quote_id</M> valid for 15 minutes.</P>
          <Code>{`curl ${B}/v1/quote \\
  -H "Authorization: Bearer cb_pk_…" \\
  -d '{ "amount": 89800, "customer_id": "cust_42",
        "method": { "type": "card", "issuer": "HDFC", "card_type": "credit" } }'`}</Code>
          <Code className="mt-3">{`{
  "object": "quote",
  "quote_id": "qt_8xQm…",
  "expires_at": 1797000000000,
  "order_amount": 89800,
  "best": {
    "offer_id": "off_k3…",
    "title": "10% cashback on HDFC Bank credit cards",
    "type": "cashback",
    "eligible": true,
    "amount": 8980,
    "credit_within_days": 3,
    "conditions": [
      { "rule": "method", "label": "Pay with HDFC Bank credit cards", "passed": true, "detail": "…" },
      { "rule": "min_order", "label": "Order of ₹500 or more", "passed": true, "detail": "Your order: ₹898" }
    ],
    "nudge": null
  },
  "offers": [ … ]
}`}</Code>
          <P><M>method.type</M> is <M>card</M>, <M>upi</M>, <M>wallet</M> or <M>netbanking</M>. <M>issuer</M> is a bank or provider code such as <M>HDFC</M>, <M>ICICI</M>, <M>SBI</M>, <M>AXIS</M>, <M>PAYTM</M>. When the only failing condition is the minimum order, <M>nudge</M> says how much to add and what it unlocks.</P>

          <H id="orders">POST /v1/orders</H>
          <P>Secret key. Locks the quote (it can't change or be reused), reserves the amount from the offer budget, and creates a Razorpay order on your connected account. Unpaid orders release their reservation after 45 minutes.</P>
          <P><M>amount</M> is required: your order total in paise, from your own database. The quote passes through the shopper's browser, so Clearback refuses the order if the two differ. Send <M>customer_id</M> too; per-customer and first-payment rules are checked again against it. Repeating the call with the same quote returns the same order, so it's safe to retry.</P>
          <Code>{`curl ${B}/v1/orders \\
  -H "Authorization: Bearer cb_sk_…" \\
  -d '{ "quote_id": "qt_8xQm…", "amount": 89800, "customer_id": "cust_42", "receipt": "order_1042" }'

{
  "object": "order",
  "razorpay_order_id": "order_PZ…",
  "razorpay_key_id": "rzp_test_…",
  "amount": 89800,            // charge this (instant discounts already taken off)
  "order_amount": 89800,
  "currency": "INR",
  "cashback": { "id": "cb_…", "type": "cashback", "amount": 8980, "credit_within_days": 3 },
  "checkout_config": { "display": { … } }
}`}</Code>
          <P>Pass <M>checkout_config</M> to Razorpay Checkout as <M>config</M>. It limits checkout to the method the quote is for, so a shopper can't lose the offer by picking another card.</P>

          <H id="verify">POST /v1/payments/verify</H>
          <P>Secret key. Pass the three fields from Razorpay Checkout's <M>handler</M>. Clearback checks the signature, asks Razorpay which card or bank was used, and starts the credit-by clock. If it wasn't the method the offer needs, the status is <M>ineligible</M>. Optional if you've set up the Razorpay webhook, but it makes the update instant.</P>
          <Code>{`{ "razorpay_order_id": "order_PZ…", "razorpay_payment_id": "pay_PZ…", "razorpay_signature": "…" }`}</Code>

          <H id="cashbacks">GET /v1/cashbacks/:id</H>
          <Code>{`{
  "id": "cb_…", "object": "cashback", "offer_id": "off_k3…", "type": "cashback",
  "status": "credited", "amount": 8980, "late_bonus": 0, "currency": "INR",
  "order_amount": 89800, "charge_amount": 89800, "customer_id": "cust_42",
  "razorpay_order_id": "order_PZ…", "razorpay_payment_id": "pay_PZ…", "refund_ids": ["rfnd_…"], "needs_review": null,
  "captured_at": 1797000000000, "credit_by": 1797259200000, "credited_at": 1797000005000
}`}</Code>
          <P>Shoppers can follow any cashback at <M>{B}/track/&lt;id&gt;</M>.</P>

          <H id="razorpay-webhooks">Razorpay webhooks</H>
          <P>In the Razorpay Dashboard, add a webhook to the URL shown under Dashboard → Developers, with the events <M>payment.captured</M>, <M>refund.created</M>, <M>refund.processed</M> and <M>refund.failed</M>. Every request is checked against your webhook secret with HMAC-SHA256. If one goes missing, Clearback asks Razorpay directly before it releases an order or marks a cashback late.</P>
          <P>Refunding an order yourself is fine. If its cashback hasn't been sent yet, it's recalculated on what the shopper kept, or cancelled if that no longer meets the minimum. Set a payout delay in Settings to cover your return window.</P>

          <H id="webhooks">Clearback webhooks</H>
          <P>Set a URL in Settings to receive <M>cashback.scheduled</M>, <M>cashback.credited</M>, <M>cashback.sla_breached</M>, <M>cashback.compensated</M>, <M>cashback.adjusted</M>, <M>cashback.reversed</M>, <M>cashback.ineligible</M> and <M>cashback.failed</M>. The body is <M>{"{ id, event, created_at, data }"}</M> where <M>data</M> is the cashback object above, as it was at that moment.</P>
          <P>Answer with any 2xx within 10 seconds. Otherwise it's sent again after 1 minute, 5 minutes, 30 minutes, 2 hours and 12 hours, always with the same <M>id</M>, so skip ids you've already handled. You can resend any delivery from Dashboard → Developers.</P>
          <Code>{`// Node: verify Clearback-Signature: t=<unix>,v1=<hex>
import crypto from "node:crypto";
const [t, v1] = header.split(",").map((p) => p.split("=")[1]);
const expected = crypto.createHmac("sha256", process.env.CLEARBACK_WEBHOOK_SECRET)
  .update(\`\${t}.\${rawBody}\`).digest("hex");
const ok = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));`}</Code>

          <H id="statuses">Cashback statuses</H>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[32.5rem] border-collapse text-[0.875rem]">
              <tbody>
                {[
                  ["awaiting_payment", "Order created, quote locked, not paid yet."],
                  ["scheduled", "Paid. Cashback will be refunded to the shopper before credit_by."],
                  ["crediting", "Refund requested from Razorpay, waiting for it to process."],
                  ["credited", "Razorpay processed the refund on time. The shopper's bank usually shows it in 5–7 working days. Instant discounts go straight here at capture."],
                  ["late", "credit_by passed. Clearback is paying the cashback plus the late bonus."],
                  ["compensated", "Paid after the deadline, with the bonus."],
                  ["released", "The order wasn't paid; the reservation went back to the budget."],
                  ["failed", "Couldn't pay after repeated tries. Retry it from your dashboard."],
                  ["ineligible", "Paid with a method the offer doesn't cover, or over the per-customer limit. Nothing is due."],
                  ["reversed", "The order was returned before the cashback was sent."],
                ].map(([s, d]) => (
                  <tr key={s}><td className="border-b border-line px-2 py-2 font-mono">{s}</td><td className="border-b border-line px-2 py-2">{d}</td></tr>
                ))}
              </tbody>
            </table>
          </Card>

          <H id="errors">Errors</H>
          <Code>{`HTTP 409
{ "error": { "code": "quote_expired", "message": "This quote expired. Request a new one." } }`}</Code>
          <P>Codes: <M>missing_key</M>, <M>invalid_key</M>, <M>secret_key_required</M>, <M>invalid_amount</M>, <M>missing_amount</M>, <M>amount_mismatch</M>, <M>customer_not_eligible</M>, <M>invalid_method</M>, <M>quote_not_found</M>, <M>quote_used</M>, <M>quote_expired</M>, <M>budget_exhausted</M>, <M>offer_unavailable</M>, <M>razorpay_not_connected</M>, <M>razorpay_error</M>, <M>bad_signature</M>, <M>rate_limited</M> (with <M>Retry-After</M>).</P>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
