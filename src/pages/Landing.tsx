import { SiteFooter, SiteHeader } from "../components/SiteHeader";
import { Card, Code, Eyebrow, LinkButton, Pill, Spinner } from "../components/ui";
import { ClearbackWidget, useDemoKey } from "../components/Widget";

const STATS = [
  {
    src: "National Consumer Helpline",
    big: "#2",
    text: "“Promised cashback / gift not provided” is the second-largest grievance category listed for NPCI's digital payment modes.",
    href: "https://consumerhelpline.gov.in/public/dashboard/sectorcompanyNatureWise/50/903",
    host: "consumerhelpline.gov.in",
  },
  {
    src: "Datum Intelligence, via Outlook Business",
    big: "₹25–28k cr",
    text: "Estimated yearly loss to Indian online shoppers from dark patterns. 63% of online payment users reported hidden charges.",
    href: "https://www.outlookbusiness.com/news/inside-indias-dark-pattern-crackdown-why-zepto-bookmyshow-and-others-are-under-ccpa-scanner",
    host: "outlookbusiness.com",
  },
  {
    src: "LocalCircles, Nov 2026",
    big: "94%",
    text: "Share of India's most-used platforms still using deceptive design. The CCPA's 2023 guidelines name drip pricing and bait-and-switch among 13 banned patterns.",
    href: "https://www.moneylife.in/article/94-percentage-of-indias-most-used-online-platforms-still-use-dark-patterns-localcircles/82267.html",
    host: "moneylife.in",
  },
];

const STEPS = [
  { n: "1 · Quote", h: "Exact amount", p: "Every live offer is checked against this cart, this customer and the chosen bank, card type, UPI or wallet. The shopper sees rupees, not a percentage." },
  { n: "2 · Check", h: "No fine print", p: "Each condition is a visible pass or fail. If only the minimum is missing, the shopper sees “Add ₹102 to get ₹50”." },
  { n: "3 · Lock", h: "Reserved on order", p: "Creating the Razorpay order locks the quote and reserves the amount from the offer budget, so it can't run out mid-payment." },
  { n: "4 · Pay out", h: "On a deadline", p: "Cashback goes back to the shopper's card or UPI as a Razorpay refund. Miss the credit-by date and Clearback pays it plus a late bonus, automatically." },
];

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
  body: JSON.stringify({ quote_id }),
});
const { razorpay_order_id, amount } = await res.json();
// 3. Open Razorpay Checkout with that order as usual.`;

export function Landing() {
  const demoKey = useDemoKey();
  return (
    <>
      <SiteHeader />
      <main>
        <section className="mx-auto grid max-w-[1120px] items-center gap-10 px-[18px] pb-12 pt-10 md:grid-cols-[1.1fr_.9fr]">
          <div>
            <h1 className="m-0 text-[clamp(38px,6vw,64px)] font-extrabold leading-[0.98]">
              Show the <span className="text-accent">exact</span> cashback before they pay.
            </h1>
            <p className="my-5 max-w-[52ch] text-[18px] text-muted">
              Clearback replaces “up to 10%*” with the real rupee amount for this cart and this card, locks it when the order is created, and pays it back through Razorpay on a deadline you promise.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <LinkButton to="/signin" variant="primary">Start free</LinkButton>
              <LinkButton to="/demo">Try the live store</LinkButton>
            </div>
            <ul className="mt-6 grid gap-1.5 p-0 text-[14px] text-muted [list-style:none]">
              <li>✓ Works with your existing Razorpay account</li>
              <li>✓ One script tag on checkout, two API calls on your server</li>
              <li>✓ Sandbox included, no Razorpay keys needed to try it</li>
            </ul>
          </div>
          <div className="grid gap-3">
            <div className="flex items-center justify-between">
              <Eyebrow>Live · ₹898 cart at a sample store</Eyebrow>
              <Pill tone="good">Real API</Pill>
            </div>
            {demoKey ? <ClearbackWidget publishableKey={demoKey} amount={89800} /> : <Card className="grid h-[260px] place-items-center"><Spinner /></Card>}
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-[1120px] px-[18px] py-10">
            <Eyebrow>The problem</Eyebrow>
            <h2 className="mb-5 mt-2 max-w-[24ch] text-[clamp(26px,3.6vw,36px)] font-bold">Shoppers find the real terms after they pay</h2>
            <div className="grid gap-3.5 md:grid-cols-3">
              {STATS.map((s) => (
                <Card key={s.big}>
                  <Eyebrow>{s.src}</Eyebrow>
                  <div className="my-2 font-display text-[34px] font-extrabold leading-none tracking-[-0.03em]">{s.big}</div>
                  <p className="m-0 mb-2.5 text-[14px]">{s.text}</p>
                  <a className="text-[12px] text-accent" href={s.href} target="_blank" rel="noreferrer">{s.host} ↗</a>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-[1120px] px-[18px] py-10">
            <Eyebrow>How it works</Eyebrow>
            <h2 className="mb-5 mt-2 text-[clamp(26px,3.6vw,36px)] font-bold">Quote, check, lock, pay out</h2>
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s) => (
                <Card key={s.n}>
                  <div className="font-mono text-[13px] font-semibold text-accent">{s.n}</div>
                  <h3 className="mb-1.5 mt-2 text-[20px] font-bold">{s.h}</h3>
                  <p className="m-0 text-[14px] text-muted">{s.p}</p>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto grid max-w-[1120px] gap-6 px-[18px] py-10 md:grid-cols-[.8fr_1.2fr]">
            <div>
              <Eyebrow>For developers</Eyebrow>
              <h2 className="mb-3 mt-2 text-[clamp(26px,3.6vw,36px)] font-bold">An afternoon to integrate</h2>
              <p className="m-0 text-muted">Keep Razorpay Checkout exactly as it is. Clearback adds a widget before it and a quote ID to the order. Payments, webhooks and refunds stay in your Razorpay account.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <LinkButton to="/docs">Read the API docs</LinkButton>
              </div>
            </div>
            <Code>{SNIPPET}</Code>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-[1120px] px-[18px] py-10">
            <Eyebrow>Pricing</Eyebrow>
            <h2 className="mb-5 mt-2 text-[clamp(26px,3.6vw,36px)] font-bold">Free while in beta</h2>
            <div className="grid gap-3.5 md:grid-cols-3">
              <Card>
                <h3 className="m-0 text-[20px] font-bold">Sandbox</h3>
                <div className="my-2 font-display text-[30px] font-extrabold">₹0</div>
                <p className="m-0 text-[14px] text-muted">Offers, honesty checks, widget and test checkout. No Razorpay keys needed.</p>
              </Card>
              <Card className="border-accent">
                <div className="flex items-center justify-between"><h3 className="m-0 text-[20px] font-bold">Live</h3><Pill>Beta</Pill></div>
                <div className="my-2 font-display text-[30px] font-extrabold">₹0 <span className="text-[15px] font-semibold text-muted">during beta</span></div>
                <p className="m-0 text-[14px] text-muted">Connect Razorpay, real orders, automatic refunds, credit-by deadlines and late-bonus compensation.</p>
              </Card>
              <Card>
                <h3 className="m-0 text-[20px] font-bold">Platforms &amp; banks</h3>
                <div className="my-2 font-display text-[30px] font-extrabold">Talk to us</div>
                <p className="m-0 text-[14px] text-muted">Issuer-funded offers across many merchants, with one honest label everywhere.</p>
              </Card>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
