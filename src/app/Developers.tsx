import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { Button, Card, Code, CopyButton, ErrorNote, Eyebrow, Field, Input, Pill } from "../components/ui";
import { ago, errorText, PUBLIC_API } from "../lib";
import { PageTitle, type Merchant } from "./AppShell";

export default function Developers({ merchant, onSecret }: { merchant: Merchant; onSecret: (s: string) => void }) {
  const roll = useAction(api.merchants.rollSecretKey);
  const [err, setErr] = useState("");
  const pk = merchant.publishableKey ?? "cb_pk_…";
  const webhookUrl = `${PUBLIC_API}/webhooks/razorpay/${merchant.handle}`;
  const embed = `<div id="clearback-offers"></div>
<script src="${PUBLIC_API}/widget.js"></script>
<script>
  const offers = Clearback.mount("#clearback-offers", {
    key: "${pk}",
    amount: 89800,             // cart total in paise
    customerId: "cust_42",     // your customer's id, for first-time and per-customer rules
    onQuote: (q) => { window.clearbackQuoteId = q?.quote_id ?? null; },
  });
  // When the cart changes: offers.update({ amount: 120000 })
</script>`;
  const server = `// Your server, when the shopper clicks Pay:
const res = await fetch("${PUBLIC_API}/v1/orders", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + process.env.CLEARBACK_SECRET_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ quote_id: req.body.quoteId, receipt: "order_1042" }),
});
const order = await res.json();
// → { razorpay_order_id, razorpay_key_id, amount, cashback: { id, amount, ... } }
// Open Razorpay Checkout with order.razorpay_order_id as usual.

// In Razorpay Checkout's handler, verify and start the cashback clock:
await fetch("${PUBLIC_API}/v1/payments/verify", {
  method: "POST",
  headers: { Authorization: "Bearer " + process.env.CLEARBACK_SECRET_KEY, "Content-Type": "application/json" },
  body: JSON.stringify(response), // razorpay_order_id, razorpay_payment_id, razorpay_signature
});`;

  return (
    <>
      <PageTitle eyebrow="Developers" title="Keys and integration">
        <Link to="/docs" className="text-[0.875rem]">Full API reference →</Link>
      </PageTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="m-0 text-[1.125rem] font-bold">API keys</h2>
          <div className="mt-3 grid gap-3">
            <div>
              <Eyebrow>Publishable key, safe in browsers</Eyebrow>
              <div className="mt-1 flex flex-wrap items-center gap-2"><code className="break-all rounded-[0.5rem] bg-paper px-2 py-1 font-mono text-[0.8125rem]">{pk}</code><CopyButton text={pk} /></div>
            </div>
            <div>
              <Eyebrow>Secret key, server only</Eyebrow>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <code className="rounded-[0.5rem] bg-paper px-2 py-1 font-mono text-[0.8125rem]">{merchant.secretKeyDisplay ?? "—"}</code>
                <Button size="sm" onClick={async () => { setErr(""); try { onSecret((await roll({})).secretKey); } catch (e) { setErr(errorText(e)); } }}>Roll secret key</Button>
              </div>
              <p className="mb-0 mt-1 text-[0.75rem] text-muted">Rolling revokes the old key immediately.</p>
            </div>
            <ErrorNote>{err}</ErrorNote>
          </div>
        </Card>
        <RazorpayCard merchant={merchant} webhookUrl={webhookUrl} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-2 flex items-center justify-between"><h2 className="m-0 text-[1.125rem] font-bold">1. Add the widget to checkout</h2><CopyButton text={embed} /></div>
          <Code>{embed}</Code>
        </Card>
        <Card>
          <div className="mb-2 flex items-center justify-between"><h2 className="m-0 text-[1.125rem] font-bold">2. Lock the quote on your server</h2><CopyButton text={server} /></div>
          <Code>{server}</Code>
        </Card>
      </div>
      <Card className="mt-4">
        <h2 className="m-0 text-[1.125rem] font-bold">Webhooks from Clearback</h2>
        <p className="mb-0 mt-1 text-[0.875rem] text-muted">
          Set a URL in <Link to="/app/settings">Settings</Link> to get <span className="font-mono">cashback.scheduled</span>, <span className="font-mono">cashback.credited</span>, <span className="font-mono">cashback.sla_breached</span> and <span className="font-mono">cashback.compensated</span>. Each request has a <span className="font-mono">Clearback-Signature: t=…,v1=…</span> header: HMAC-SHA256 of <span className="font-mono">{"`${t}.${body}`"}</span> with this secret.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2"><code className="break-all rounded-[0.5rem] bg-paper px-2 py-1 font-mono text-[0.8125rem]">{merchant.webhookSigningSecret.slice(0, 12)}…</code><CopyButton text={merchant.webhookSigningSecret} label="Copy secret" /><span className="text-[0.8125rem] text-muted">{merchant.webhookUrl ? `Sending to ${merchant.webhookUrl}` : "No URL set"}</span></div>
      </Card>
    </>
  );
}

function RazorpayCard({ merchant, webhookUrl }: { merchant: Merchant; webhookUrl: string }) {
  const connect = useAction(api.razorpay.connect);
  const disconnect = useMutation(api.razorpay.disconnect);
  const logs = useQuery(api.dashboard.webhookLogs);
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [whSecret, setWhSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(!merchant.razorpay);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-[1.125rem] font-bold">Razorpay</h2>
        {merchant.razorpay ? <Pill tone={merchant.razorpay.mode === "live" ? "good" : "warn"}>Connected · {merchant.razorpay.mode} · {merchant.razorpay.keyId}</Pill> : <Pill tone="plain">Not connected</Pill>}
      </div>
      <ol className="mb-0 mt-3 grid gap-1.5 pl-5 text-[0.875rem]">
        <li>In the Razorpay Dashboard, go to <b>Account &amp; Settings → API Keys</b> and generate a key (start with <b>Test mode</b>).</li>
        <li>Go to <b>Webhooks → Add new webhook</b>. Use this URL, choose a secret, and tick <span className="font-mono">payment.captured</span>, <span className="font-mono">refund.processed</span> and <span className="font-mono">refund.failed</span>.</li>
      </ol>
      <div className="mt-2 flex flex-wrap items-center gap-2"><code className="break-all rounded-[0.5rem] bg-paper px-2 py-1 font-mono text-[0.7813rem]">{webhookUrl}</code><CopyButton text={webhookUrl} /></div>
      {editing ? (
        <form
          className="mt-3 grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setErr("");
            setBusy(true);
            try {
              await connect({ keyId, keySecret, webhookSecret: whSecret });
              setKeySecret("");
              setWhSecret("");
              setEditing(false);
            } catch (x) {
              setErr(errorText(x));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Key ID" htmlFor="rz_id"><Input id="rz_id" value={keyId} onChange={(e) => setKeyId(e.target.value)} placeholder="rzp_test_…" autoComplete="off" required /></Field>
          <Field label="Key secret" htmlFor="rz_sec" hint="Encrypted before it's stored. Used only to create orders and refunds."><Input id="rz_sec" type="password" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} autoComplete="off" required /></Field>
          <Field label="Webhook secret" htmlFor="rz_wh"><Input id="rz_wh" type="password" value={whSecret} onChange={(e) => setWhSecret(e.target.value)} autoComplete="off" required /></Field>
          <ErrorNote>{err}</ErrorNote>
          <div className="flex gap-2"><Button type="submit" variant="primary" disabled={busy}>{busy ? "Checking with Razorpay…" : "Verify and connect"}</Button>{merchant.razorpay ? <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button> : null}</div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setEditing(true)}>Replace keys</Button>
          <Button size="sm" variant="danger" onClick={() => void disconnect({})}>Disconnect</Button>
        </div>
      )}
      {merchant.razorpay ? (
        <div className="mt-4">
          <Eyebrow>Recent webhooks</Eyebrow>
          {logs === undefined ? null : logs.length === 0 ? (
            <p className="mb-0 mt-1 text-[0.8125rem] text-muted">None yet. Make a test payment to check the webhook is set up.</p>
          ) : (
            <ul className="m-0 mt-2 grid gap-1 p-0 text-[0.8125rem] [list-style:none]">
              {logs.map((l, i) => (
                <li key={i} className="flex flex-wrap gap-2"><Pill tone={l.ok ? "good" : "bad"}>{l.ok ? "OK" : "Rejected"}</Pill><span className="font-mono">{l.event}</span><span className="text-muted">{l.note} · {ago(l._creationTime)}</span></li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </Card>
  );
}
