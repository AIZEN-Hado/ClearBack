import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Button, Card, ErrorNote, Field, Input } from "../components/ui";
import { errorText } from "../lib";
import { PageTitle, type Merchant } from "./AppShell";

export default function Settings({ merchant }: { merchant: Merchant }) {
  const update = useMutation(api.merchants.updateSettings);
  const [name, setName] = useState(merchant.name);
  const [aov, setAov] = useState(String(merchant.aov / 100));
  const [bonus, setBonus] = useState(String(merchant.lateBonus / 100));
  const [delay, setDelay] = useState(String(merchant.payoutDelayHours));
  const [hook, setHook] = useState(merchant.webhookUrl ?? "");
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <>
      <PageTitle eyebrow="Settings" title="Store settings" />
      <Card className="max-w-[40rem]">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setErr("");
            setSaved(false);
            setBusy(true);
            try {
              await update({ name, aovRupees: Number(aov), lateBonusRupees: Number(bonus), payoutDelayHours: Number(delay), webhookUrl: hook.trim() || null });
              setSaved(true);
            } catch (x) {
              setErr(errorText(x));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Business name" htmlFor="s_name" hint="Shown to shoppers on the tracking page."><Input id="s_name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Average order value (₹)" htmlFor="s_aov" hint="The honesty check compares each offer's headline with what this order really earns."><Input id="s_aov" type="number" min={10} value={aov} onChange={(e) => setAov(e.target.value)} /></Field>
          <Field label="Late bonus (₹)" htmlFor="s_bonus" hint="Paid automatically on top of the cashback when a credit-by date is missed."><Input id="s_bonus" type="number" min={0} max={10000} value={bonus} onChange={(e) => setBonus(e.target.value)} /></Field>
          <Field label="Payout delay (hours)" htmlFor="s_delay" hint="Wait this long after payment before paying cashback, e.g. to cover a return window. Always before the credit-by date. If the order is returned in that time, the cashback is recalculated on what was kept."><Input id="s_delay" type="number" min={0} max={720} value={delay} onChange={(e) => setDelay(e.target.value)} /></Field>
          <Field label="Webhook URL (optional)" htmlFor="s_hook" hint="https:// endpoint that receives cashback status changes."><Input id="s_hook" type="url" value={hook} onChange={(e) => setHook(e.target.value)} placeholder="https://yourstore.in/webhooks/clearback" /></Field>
          <ErrorNote>{err}</ErrorNote>
          <div className="flex items-center gap-3"><Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>{saved ? <span role="status" className="text-[0.875rem] text-good">Saved</span> : null}</div>
        </form>
      </Card>
    </>
  );
}
