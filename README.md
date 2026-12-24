# Clearback

**Show the exact cashback before the shopper pays, lock it, and pay it on a deadline.**

Indian checkouts advertise "up to 10% cashback*" and hide the conditions in T&C. "Promised cashback/gift not provided" is the second-largest grievance category the National Consumer Helpline lists for NPCI's digital payment modes. Clearback replaces the "up to" banner with the real rupee amount for *this* cart, *this* customer and *this* card, and turns the promise into something enforced by software.

Live: **https://clearback.fizzmoth.dev** · Demo store: **https://clearback.fizzmoth.dev/demo** · API docs: **https://clearback.fizzmoth.dev/docs**

## What it does

| Step | What happens |
| --- | --- |
| **Quote** | A 5 KB widget on the checkout page asks `/v1/quote` for every live offer, evaluated against the cart total, customer history and chosen bank / card type / UPI / wallet. The shopper sees `₹89.80 cashback`, not `10%`. |
| **Check** | Every condition is a visible pass or fail. If only the minimum order is missing, the shopper sees "Add ₹102 more to get ₹50". |
| **Lock** | The merchant's server calls `/v1/orders` with its own order total, which must match the quote. The quote is locked, the amount is reserved from the offer's budget (so it can't run out mid-payment) and a Razorpay order is created for the right amount. |
| **Verify** | On `payment.captured`, the bank and card type Razorpay reports are compared with what the offer needs. A different card earns nothing. |
| **Pay out** | A credit-by deadline starts. The cashback is paid back as a partial Razorpay refund. If the deadline passes, a late bonus is added as a second refund, no support ticket needed. |
| **Returns** | If the store refunds the order before the cashback is sent, the cashback is recalculated on what the shopper kept, or cancelled. |
| **Honesty check** | When a merchant builds an offer, Clearback scores it: an "up to" headline far above what a typical order earns, a minimum above the store's average order, or slow credit times all lower the score. |

## Architecture

```
Browser ──► clearback.fizzmoth.dev (Cloudflare Worker + static assets)
              ├─ /            React app (landing, demo store, docs, dashboard)
              ├─ /widget.js   embeddable checkout widget (Shadow DOM, no deps)
              └─ /v1/*, /webhooks/*  ──proxy──► Convex HTTP actions
                                               │
Convex ── database, queries/mutations, scheduler, auth (passkeys), rate limiting
  ├─ flow.ts      quote → lock → capture → deadline (transactional state machine)
  ├─ payouts.ts   refunds via Razorpay, late bonus, checks for lost webhooks
  ├─ webhooks.ts  signed updates to the merchant, retries, resend
  ├─ team.ts      members, invite links, activity log (roles in lib/roles.ts)
  ├─ razorpay.ts  key verification, order creation, signature + webhook checks
  └─ lib/engine.ts  pure offer evaluation + honesty lint, shared with the UI
```

Design choices worth noting:

- **Money is integer paise everywhere.** No floats touch amounts.
- **Deadlines use Convex's scheduler** (`runAt(creditBy)`), so a missed promise is acted on at the exact time, not by a polling cron.
- **A refund is never sent blind.** Before paying, Clearback lists the payment's refunds at Razorpay, then sends an
  `X-Refund-Idempotency` key that only changes after Razorpay clearly refuses. The cashback and the late bonus are
  separate refunds with separate state.
- **Nothing from the browser is trusted.** Quotes pass through it, so the order total, customer and card are all checked again.
- **Promises are frozen.** Offer terms are copied onto the payment at lock; editing the offer later can't change them.
- **Lost webhooks don't cost money.** Razorpay is asked directly before an order is released or a cashback is called late.
- **Budget reservation is transactional.** Locking a quote and incrementing the offer's committed amount happen in one mutation; unpaid orders release their reservation after 45 minutes.
- **Razorpay secrets are encrypted at rest** with AES-GCM (`ENCRYPTION_KEY`), API keys are stored as SHA-256 hashes, and every incoming webhook is HMAC-verified.
- **The offer engine is one pure module** used by the API, the dashboard's live preview and the tests, so what the merchant previews is exactly what the shopper gets.

## Running locally

```bash
npm install
npx convex dev          # creates a dev deployment and writes .env.local
npm run dev             # http://localhost:5173
npm test                # backend tests (convex-test, in-memory)
```

## Deploying (Cloudflare + Convex)

1. **Convex:** create a project, then in *Settings → Environment variables* (production) set
   `SITE_URL=https://clearback.fizzmoth.dev`, `RP_ID=clearback.fizzmoth.dev` and `ENCRYPTION_KEY` (base64 of 32 random bytes).
   Generate a **production deploy key** in *Settings → URL & Deploy Key*.
2. **Cloudflare:** *Workers & Pages → Create → Import a repository*, choose this repo, then set
   - Build command: `npm run deploy:build`
   - Deploy command: `npx wrangler deploy`
   - Build variable (secret): `CONVEX_DEPLOY_KEY`
   `wrangler.jsonc` attaches the `clearback.fizzmoth.dev` custom domain on deploy.
3. **Razorpay:** sign in to the dashboard at `/app/developers`, paste test API keys and add the webhook URL shown there.

## Tests

`tests/money.test.ts` runs the money rules against a fake Razorpay: lost replies, refusals, duplicate jobs, late payouts,
wrong cards, tampered totals, limits, returns and missed webhooks. `tests/team.test.ts` covers roles, invites, store
isolation, the ledger and webhook retries. `tests/flow.test.ts` covers the offer engine, the HTTP API, the on-time path, the missed-deadline compensation path, instant discounts and reservation release for unpaid orders.

## Roles

| | Offers | Payments | Export, retry payouts | Keys, Razorpay, settings, team |
| --- | --- | --- | --- | --- |
| Owner, Admin | edit | view | yes | yes (only the owner manages admins) |
| Finance | view | view | yes | no |
| Viewer | view | view | no | no |

---

Clearback is an independent project built on Razorpay's public APIs. It is not affiliated with or endorsed by Razorpay.
