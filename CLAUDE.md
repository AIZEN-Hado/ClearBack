# Clearback: notes for Claude Code

Clearback shows shoppers the exact cashback before they pay, locks it when the
Razorpay order is created, and pays it back (as a partial Razorpay refund) by a
credit-by deadline, with automatic late compensation. See README.md.

## Stack

- **Backend:** Convex (`convex/`). Convex Auth v2 with username + passkey, `@convex-dev/rate-limiter`.
  Env vars are declared in `convex/convex.config.ts` and read via `env` from `./_generated/server`.
- **Frontend:** Vite + React 18 + Tailwind v4 (`src/`). Widget: `src/widget/core.ts`, built to `dist/widget.js`.
- **Hosting:** Cloudflare Worker with static assets (`wrangler.jsonc`, `worker/index.ts`). The Worker proxies
  `/v1/*` and `/webhooks/*` to the Convex `.convex.site` URL, written at build time to `worker/convex-site.gen.ts`.
- Money is integer paise everywhere. Offer logic lives only in `convex/lib/engine.ts`.

## State when handed off

- Written in a sandbox that could not reach Convex or Cloudflare. `convex/_generated/` was generated
  offline with Convex's own templates; the first `npx convex dev` will regenerate it. Commit the result.
- Verified: `npm test` (43 passing, convex-test), `npm run typecheck`, `npm run build`, widget rendering.
- Not yet verified: running against a real Convex deployment, passkey sign-in in a browser, the
  Cloudflare deploy, a real Razorpay test-mode payment.

## Deploy to clearback.fizzmoth.dev (production)

1. `npm install`
2. `npx convex dev` — log in, create the project `clearback`, let it push and regenerate `_generated/`.
   Fix anything it reports, run `npm test`, then stop it.
3. Set production env vars **before anyone signs up** (passkeys are bound to RP_ID):
   ```
   npx convex env set --prod SITE_URL https://clearback.fizzmoth.dev
   npx convex env set --prod RP_ID clearback.fizzmoth.dev
   npx convex env set --prod ENCRYPTION_KEY "$(openssl rand -base64 32)"
   ```
   (On Windows without openssl: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.)
   Never change ENCRYPTION_KEY later: it decrypts stored Razorpay secrets.
4. `npm run deploy:build` — pushes Convex to prod and builds `dist/` with the prod URL.
5. `npx wrangler login`, then `npx wrangler deploy`. `wrangler.jsonc` attaches the custom domain
   `clearback.fizzmoth.dev`; if the zone already has a DNS record for `clearback`, remove it first.
6. Smoke test: `curl https://clearback.fizzmoth.dev/v1/health`, open `/demo`, pay in the sandbox, check `/track/...`.
   Sign up at `/signin`, onboard, run Test checkout.

Optional auto-deploy: in Cloudflare, Workers & Pages → the `clearback` Worker → Settings → Builds → connect
this repo. Build command `npm run deploy:build`, deploy command `npx wrangler deploy`, secret build variable
`CONVEX_DEPLOY_KEY` (Convex dashboard → Settings → generate a production deploy key).

## Releasing the "company-ready" version over an existing deployment

1. `npx convex dev` once, to regenerate `_generated/` (it was edited by hand offline), then `npm test`.
2. Deploy as above. New schema fields are optional, so existing data stays valid.
3. Run `npx convex run --prod migrations:backfillEnv '{"cursor": null}'` once. Older payments don't show in the dashboard until then.
4. Breaking API change: `POST /v1/orders` now requires `amount` (the merchant's own order total). Tell anyone already integrated.
5. In each connected Razorpay account, add `refund.created` to the webhook's events.
6. Make one real test-mode payment and refund. Razorpay's docs say refund idempotency keys aren't confirmed to work in
   test mode, so this has only been tested against a fake Razorpay.

## Local development

`npx convex dev` in one terminal, `npm run dev` in another (http://localhost:5173). Passkeys work on
localhost with the default `SITE_URL`/`RP_ID`.

## Conventions

- Every public Convex function has `args` and `returns` validators; reads go through indexes.
- External calls (Razorpay, merchant webhooks) live in actions; state changes in internal mutations (`convex/flow.ts`).
- Permissions: call `requireAccess(ctx, permission)` first; roles are in `convex/lib/roles.ts`. Log changes with `audit(...)`.
- Never POST a refund outside `pay()` in `convex/payouts.ts`.
- Errors to clients are `ConvexError({ code, message })`; the HTTP API maps them in `convex/http.ts`.
- `getAuthUserId` in actions goes through `actionUserId` (`convex/lib/access.ts`) because of a typing mismatch.

<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

`node_modules/convex/docs/index.md` lists every page.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->
