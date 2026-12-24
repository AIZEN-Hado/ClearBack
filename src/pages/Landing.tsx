import type { ComponentProps } from "react";
import { SiteFooter, SiteHeader } from "../components/SiteHeader";
import { Code, LinkButton, Spinner } from "../components/ui";
import { ClearbackWidget, useDemoKey } from "../components/Widget";
import { OfferFacts } from "../components/OfferFacts";

// Footnotes, because the problem is literally the asterisk.
const STATS = [
  {
    mark: "*",
    big: "#2",
    text: "“Promised cashback / gift not provided” is the second-largest grievance category listed for NPCI's digital payment modes.",
    src: "National Consumer Helpline",
    href: "https://consumerhelpline.gov.in/public/dashboard/sectorcompanyNatureWise/50/903",
  },
  {
    mark: "**",
    big: "₹25–28k cr",
    text: "Estimated yearly loss to Indian online shoppers from dark patterns. 63% of online payment users reported hidden charges.",
    src: "Datum Intelligence, via Outlook Business",
    href: "https://www.outlookbusiness.com/news/inside-indias-dark-pattern-crackdown-why-zepto-bookmyshow-and-others-are-under-ccpa-scanner",
  },
  {
    mark: "***",
    big: "94%",
    text: "Share of India's most-used platforms still using deceptive design. The CCPA's 2023 guidelines ban drip pricing and bait-and-switch.",
    src: "LocalCircles, Nov 2026",
    href: "https://www.moneylife.in/article/94-percentage-of-indias-most-used-online-platforms-still-use-dark-patterns-localcircles/82267.html",
  },
];

const STEPS = [
  { h: "Quote the exact amount", p: "Every live offer is checked against this cart, this customer and their bank, card type, UPI app or wallet. The shopper sees rupees, not a percentage." },
  { h: "Show every condition", p: "Each rule is a visible pass or fail. If only the minimum is missing, the shopper sees “Add ₹102 to get ₹50”." },
  { h: "Lock it on the order", p: "Creating the Razorpay order locks the quote and reserves the money from the offer budget, so it can't run out mid-payment." },
  { h: "Pay it back on time", p: "Cashback goes back to the shopper's card or UPI as a Razorpay refund. If it isn't processed by the credit-by date, Clearback adds a late bonus." },
];

const CHECKS = [
  { h: "The right card", p: "After payment, Clearback compares the bank and card type Razorpay reports with what the offer requires. A different card doesn't earn the cashback." },
  { h: "The right total", p: "Your server confirms the order total, so a quote for a small cart can't be used on a big one." },
  { h: "Returned orders", p: "Refund an order before its cashback goes out and the cashback is recalculated on what the shopper kept." },
  { h: "One refund, once", p: "Every payout is checked against Razorpay first, so a timeout or a retry doesn't pay the same cashback twice." },
  { h: "The right people", p: "Give finance the ledger and exports without the API keys. Changes to offers, keys and settings are logged with a name." },
  { h: "The books", p: "Search any payment, filter by status, and export a CSV with Razorpay order, payment and refund IDs." },
];

const HDFC_OFFER: ComponentProps<typeof OfferFacts>["offer"] = {
  kind: "cashback", valueType: "percent", value: 10, cap: 15000, minOrder: 50000, method: "card", issuers: ["HDFC"], cardType: "credit",
  firstTimeOnly: false, perCustomerLimit: 1, slaDays: 3, validTill: Date.UTC(2027, 2, 31), code: "off_hdfc10",
};

const SNIPPET = `<!-- 1. Show exact offers on your checkout page -->
<div id="offers"></div>
<script src="https://clearback.fizzmoth.dev/widget.js"></script>
<script>
  const w = Clearback.mount("#offers", {
    key: "cb_pk_…", amount: 89800, customerId: "cust_42",
    onQuote: (q) => (window.quoteId = q?.quote_id),
  });
</script>

// 2. On your server: lock the quote and get a Razorpay order
const res = await fetch("https://clearback.fizzmoth.dev/v1/orders", {
  method: "POST",
  headers: { Authorization: "Bearer cb_sk_…" },
  body: JSON.stringify({ quote_id, amount: 89800 }), // your own order total
});
const { razorpay_order_id, checkout_config } = await res.json();
// 3. Open Razorpay Checkout with that order and config.`;

const H2 = "m-0 text-[clamp(2rem,3.4vw,3rem)] font-bold leading-[1.05]";

export function Landing() {
  const demoKey = useDemoKey();
  return (
    <>
      <SiteHeader />
      <main>
        <section className="wrap grid items-center gap-x-16 gap-y-12 pb-20 pt-14 lg:grid-cols-[1.15fr_.85fr] lg:pt-20">
          <div>
            <h1 className="m-0 font-extrabold leading-[0.92] tracking-[-0.04em]">
              <span className="strike text-[clamp(2.5rem,6vw,5.25rem)]">Up to 10%*</span>
              <span className="mt-2 block text-[clamp(3rem,7.6vw,6.75rem)]">₹89.80 back.</span>
            </h1>
            <p className="mb-0 mt-6 max-w-[34rem] text-[1.0625rem] font-medium text-ink">
              That's the whole offer, on a ₹898 cart with an HDFC credit card. No asterisk.
            </p>
            <p className="mb-0 mt-3 max-w-[34rem] text-[1.0625rem] text-muted">
              Clearback shows shoppers the exact cashback for their cart and payment method, locks it when the Razorpay order is created, and pays it back by a date you promise. If it's late, they get a bonus automatically.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <LinkButton to="/signin" variant="primary">Start free</LinkButton>
              <LinkButton to="/demo">Try the live store</LinkButton>
            </div>
            <p className="mb-0 mt-5 text-[0.875rem] text-muted">Works with your existing Razorpay account. Sandbox included, no keys needed to try it.</p>
          </div>
          <figure className="m-0">
            {demoKey ? (
              <ClearbackWidget publishableKey={demoKey} amount={89800} />
            ) : (
              <div className="grid h-[17rem] place-items-center rounded-[1rem] border border-line bg-surface"><Spinner /></div>
            )}
            <figcaption className="mt-3 text-[0.8125rem] text-muted">The real widget on a sample ₹898 cart. Switch payment methods to see each offer checked.</figcaption>
          </figure>
        </section>

        <section className="border-t border-line bg-surface">
          <div className="wrap py-20">
            <h2 className={`${H2} max-w-[18ch]`}>Shoppers read the asterisk after they pay.</h2>
            <div className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
              {STATS.map((s) => (
                <div key={s.mark} className="border-t-[3px] border-ink pt-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="font-display text-[clamp(2.5rem,4vw,3.5rem)] font-extrabold leading-none tracking-[-0.04em]">{s.big}</div>
                    <span className="num text-[1rem] text-muted" aria-hidden="true">{s.mark}</span>
                  </div>
                  <p className="mb-3 mt-4 text-[0.9375rem]">{s.text}</p>
                  <a className="text-[0.8125rem] text-muted underline hover:text-accent" href={s.href} target="_blank" rel="noreferrer">
                    <span aria-hidden="true">{s.mark} </span>{s.src}
                  </a>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="wrap py-20">
            <h2 className={H2}>From quote to payout</h2>
            <ol className="mt-12 grid list-none gap-10 p-0 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
              {STEPS.map((s, i) => (
                <li key={s.h} className="relative">
                  <div className="flex items-center gap-3">
                    <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-[0.9375rem] font-semibold text-paper">{i + 1}</span>
                    {i < STEPS.length - 1 ? <span className="hidden h-px flex-1 bg-line lg:block" aria-hidden="true" /> : null}
                  </div>
                  <h3 className="mb-2 mt-5 text-[1.375rem] font-bold leading-tight">{s.h}</h3>
                  <p className="m-0 text-[0.9375rem] text-muted">{s.p}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="border-t border-line bg-surface">
          <div className="wrap grid items-center gap-12 py-20 lg:grid-cols-[1fr_minmax(0,26rem)] lg:gap-20">
            <div>
              <h2 className={`${H2} max-w-[16ch]`}>Every offer carries its label.</h2>
              <p className="mb-0 mt-5 max-w-[36rem] text-[1.0625rem] text-muted">
                Like the facts panel on a food packet: the same rows, in the same order, for every offer you run. Shoppers open it from the widget before paying. Your team sees it while writing the offer, so a headline can't promise more than the rules allow.
              </p>
              <ul className="mt-6 grid gap-2 p-0 text-[0.9375rem] [list-style:none]">
                <li>Amount on this order, cap and minimum in rupees</li>
                <li>Which bank, card type, UPI or wallet qualifies</li>
                <li>The credit-by date, and that a late one earns a bonus</li>
              </ul>
            </div>
            <div className="text-[1rem]">
              <OfferFacts offer={HDFC_OFFER} heroLabel="You get on ₹898" heroAmount={8980} />
            </div>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="wrap py-20">
            <h2 className={`${H2} max-w-[20ch]`}>Checked at every step where money can leak.</h2>
            <dl className="mt-12 grid gap-x-12 gap-y-8 md:grid-cols-2">
              {CHECKS.map((c) => (
                <div key={c.h} className="border-t border-line pt-4">
                  <dt className="font-display text-[1.1875rem] font-bold">{c.h}</dt>
                  <dd className="m-0 mt-1.5 max-w-[34rem] text-[0.9375rem] text-muted">{c.p}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="border-t border-line bg-surface">
          <div className="wrap grid gap-12 py-20 lg:grid-cols-[.8fr_1.2fr]">
            <div>
              <h2 className={H2}>An afternoon to integrate</h2>
              <p className="mb-0 mt-5 max-w-[34rem] text-[1.0625rem] text-muted">
                Keep Razorpay Checkout exactly as it is. Clearback adds a widget before it and a quote ID to the order. Payments, webhooks and refunds stay in your Razorpay account.
              </p>
              <div className="mt-8"><LinkButton to="/docs">Read the API docs</LinkButton></div>
            </div>
            <Code className="text-[0.8125rem]">{SNIPPET}</Code>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="wrap py-20">
            <h2 className={H2}>Free while in beta</h2>
            <div className="mt-12 grid overflow-hidden rounded-[1rem] border border-line md:grid-cols-3">
              {[
                { h: "Sandbox", price: "₹0", p: "Offers, honesty checks, the widget and test checkout. No Razorpay keys needed." },
                { h: "Live", price: "₹0", note: "during beta", p: "Connect Razorpay for real orders, automatic refunds, credit-by deadlines and late-bonus compensation.", primary: true },
                { h: "Platforms and banks", price: "Let's talk", p: "Issuer-funded offers across many merchants, with one honest label everywhere." },
              ].map((t, i) => (
                <div key={t.h} className={`p-7 ${i ? "border-t border-line md:border-l md:border-t-0" : ""} ${t.primary ? "bg-paper" : ""}`}>
                  <h3 className="m-0 text-[1.125rem] font-bold">{t.h}</h3>
                  <div className="mt-3 font-display text-[2.5rem] font-extrabold leading-none tracking-[-0.03em]">
                    {t.price} {t.note ? <span className="text-[0.9375rem] font-semibold tracking-normal text-muted">{t.note}</span> : null}
                  </div>
                  <p className="mb-0 mt-4 text-[0.9375rem] text-muted">{t.p}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-ink text-paper">
          <div className="wrap flex flex-wrap items-end justify-between gap-8 py-20">
            <h2 className="m-0 max-w-[14ch] text-[clamp(2.25rem,4.4vw,4rem)] font-extrabold leading-[0.98]">Put a number on your next offer.</h2>
            <div className="flex flex-wrap gap-3">
              <LinkButton to="/signin" variant="primary">Start free</LinkButton>
              <LinkButton to="/demo" className="!border-paper/30 !bg-transparent !text-paper hover:!border-paper">Try the live store</LinkButton>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter flush />
    </>
  );
}
