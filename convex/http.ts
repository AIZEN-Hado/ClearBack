import { httpRouter } from "convex/server";
import { httpAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { randomToken, sha256Hex } from "./lib/crypto";
import { limits } from "./lib/limits";
import { createOrder, handleWebhook, verifyPayment } from "./razorpay";
import type { OfferQuote, QuoteResult } from "./flow";

const http = httpRouter();

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(status: number, body: unknown, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json", ...CORS, ...extra },
  });
}

function apiError(status: number, code: string, message: string, extra: Record<string, string> = {}) {
  return json(status, { error: { code, message } }, extra);
}

function fromConvexError(e: unknown) {
  if (e instanceof ConvexError) {
    const d = e.data as { code?: string; message?: string };
    const status = d.code === "razorpay_not_connected" ? 409 : d.code?.startsWith("quote_") || ["budget_exhausted", "offer_unavailable", "amount_mismatch", "customer_not_eligible"].includes(d.code ?? "") ? 409 : 400;
    return apiError(status, d.code ?? "error", d.message ?? "Request failed");
  }
  console.error(e);
  return apiError(500, "internal_error", "Something went wrong on our side.");
}

type Auth = { merchantId: Id<"merchants">; kind: "publishable" | "secret"; keyHash: string };

async function authenticate(ctx: ActionCtx, req: Request, need: "any" | "secret"): Promise<Auth | Response> {
  const h = req.headers.get("Authorization") ?? "";
  const key = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (!key.startsWith("cb_pk_") && !key.startsWith("cb_sk_")) {
    return apiError(401, "missing_key", "Send your API key as `Authorization: Bearer cb_pk_…` (or cb_sk_… from your server).");
  }
  const keyHash = await sha256Hex(key);
  const found = await ctx.runQuery(internal.merchants.resolveKey, { hash: keyHash });
  if (!found) return apiError(401, "invalid_key", "This API key is invalid or was revoked.");
  if (need === "secret" && found.kind !== "secret") {
    return apiError(403, "secret_key_required", "This endpoint needs your secret key (cb_sk_…), from your server only.");
  }
  return { ...found, keyHash };
}

const tooMany = (retryAfter: number) => apiError(429, "rate_limited", "Too many requests.", { "Retry-After": String(Math.ceil(retryAfter / 1000)) });

async function readJson(req: Request): Promise<any | Response> {
  try {
    const body = await req.json();
    if (body === null || typeof body !== "object") throw new Error();
    return body;
  } catch {
    return apiError(400, "invalid_json", "Request body must be a JSON object.");
  }
}

function snakeOffer(o: OfferQuote) {
  return {
    offer_id: o.code,
    title: o.title,
    type: o.kind,
    value_type: o.valueType,
    value: o.value,
    max_amount: o.cap || null,
    min_order_amount: o.minOrder,
    works_with: o.worksWith,
    method: o.method,
    issuers: o.issuers,
    card_type: o.cardType,
    first_payment_only: o.firstTimeOnly,
    per_customer_limit: o.perCustomerLimit,
    credit_within_days: o.kind === "cashback" ? o.slaDays : 0,
    valid_till: o.validTill,
    eligible: o.eligible,
    amount: o.amount,
    amount_with_method: o.amountWithMethod,
    potential_amount: o.potential,
    conditions: o.conditions.map((c) => ({ rule: c.key, label: c.label, passed: c.passed, detail: c.detail })),
    nudge: o.nudge ? { add_amount: o.nudge.addAmount, unlocks_amount: o.nudge.unlocksAmount } : null,
  };
}

function snakeQuote(q: QuoteResult) {
  return {
    object: "quote",
    merchant_name: q.merchantName,
    quote_id: q.quoteId,
    expires_at: q.expiresAt,
    currency: "INR",
    order_amount: q.orderAmount,
    method: q.method ? { type: q.method.type, issuer: q.method.issuer, card_type: q.method.cardType } : null,
    best: q.best ? snakeOffer(q.best) : null,
    offers: q.offers.map(snakeOffer),
  };
}

const METHOD_TYPES = ["card", "upi", "wallet", "netbanking"] as const;

for (const path of ["/v1/quote", "/v1/orders", "/v1/payments/verify"]) {
  http.route({ path, method: "OPTIONS", handler: httpAction(async () => new Response(null, { status: 204, headers: CORS })) });
}
http.route({ pathPrefix: "/v1/cashbacks/", method: "OPTIONS", handler: httpAction(async () => new Response(null, { status: 204, headers: CORS })) });

http.route({
  path: "/v1/health",
  method: "GET",
  handler: httpAction(async () => json(200, { ok: true, service: "clearback", time: Date.now() })),
});

/**
 * POST /v1/quote — exact offer amounts for a cart. Publishable or secret key.
 * Body: { amount: paise, customer_id?: string, method?: { type, issuer?, card_type? } }
 */
http.route({
  path: "/v1/quote",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const auth = await authenticate(ctx, req, "any");
    if (auth instanceof Response) return auth;
    const rl = await limits.limit(ctx, "quote", { key: auth.keyHash });
    if (!rl.ok) return apiError(429, "rate_limited", "Too many quote requests.", { "Retry-After": String(Math.ceil(rl.retryAfter / 1000)) });
    const body = await readJson(req);
    if (body instanceof Response) return body;
    const amount = body?.amount;
    if (!Number.isInteger(amount) || amount < 100 || amount > 1_000_000_000) {
      return apiError(400, "invalid_amount", "`amount` must be an integer in paise, between 100 and 1000000000.");
    }
    const customerRef = typeof body.customer_id === "string" ? body.customer_id.slice(0, 120) : "";
    let method: { type: (typeof METHOD_TYPES)[number]; issuer: string | null; cardType: "credit" | "debit" | null } | null = null;
    if (body.method != null) {
      const m = body.method;
      if (!METHOD_TYPES.includes(m.type)) return apiError(400, "invalid_method", "`method.type` must be one of card, upi, wallet, netbanking.");
      const cardType = m.card_type === "credit" || m.card_type === "debit" ? m.card_type : null;
      method = { type: m.type, issuer: typeof m.issuer === "string" && m.issuer ? m.issuer.toUpperCase().slice(0, 20) : null, cardType: m.type === "card" ? cardType : null };
    }
    try {
      const q = await ctx.runMutation(internal.flow.issueQuote, {
        merchantId: auth.merchantId,
        orderAmount: amount,
        method,
        customerRef,
        quoteCode: `qt_${randomToken(20)}`,
      });
      return json(200, snakeQuote(q));
    } catch (e) {
      return fromConvexError(e);
    }
  }),
});

/**
 * POST /v1/orders — lock a quote and create the Razorpay order. Secret key.
 * Body: { quote_id, amount, customer_id?, receipt? }
 * `amount` is the order total from the merchant's own records. The quote came
 * through the shopper's browser, so the two must match.
 */
http.route({
  path: "/v1/orders",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const auth = await authenticate(ctx, req, "secret");
    if (auth instanceof Response) return auth;
    const rl = await limits.limit(ctx, "orders", { key: auth.keyHash });
    if (!rl.ok) return apiError(429, "rate_limited", "Too many order requests.", { "Retry-After": String(Math.ceil(rl.retryAfter / 1000)) });
    const body = await readJson(req);
    if (body instanceof Response) return body;
    if (typeof body?.quote_id !== "string") return apiError(400, "missing_quote_id", "`quote_id` is required.");
    if (!Number.isInteger(body.amount)) return apiError(400, "missing_amount", "`amount` is required: your order total in paise, from your own server. It must match the quote.");
    try {
      const o = await createOrder(ctx, auth.merchantId, body.quote_id, typeof body.receipt === "string" ? body.receipt : null, {
        amount: body.amount,
        ...(typeof body.customer_id === "string" && body.customer_id ? { customerRef: body.customer_id.slice(0, 120) } : {}),
      });
      return json(200, {
        object: "order",
        razorpay_order_id: o.orderId,
        razorpay_key_id: o.keyId,
        amount: o.amount,
        order_amount: o.orderAmount,
        currency: o.currency,
        cashback: { id: o.cashback.id, type: o.cashback.type, amount: o.cashback.amount, credit_within_days: o.cashback.type === "cashback" ? o.cashback.slaDays : 0 },
        checkout_config: o.checkoutConfig,
      });
    } catch (e) {
      return fromConvexError(e);
    }
  }),
});

/**
 * POST /v1/payments/verify — verify Razorpay Checkout's handler response and
 * start the cashback clock. Secret key.
 */
http.route({
  path: "/v1/payments/verify",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const auth = await authenticate(ctx, req, "secret");
    if (auth instanceof Response) return auth;
    const rl = await limits.limit(ctx, "read", { key: auth.keyHash });
    if (!rl.ok) return tooMany(rl.retryAfter);
    const body = await readJson(req);
    if (body instanceof Response) return body;
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body ?? {};
    if (![razorpay_order_id, razorpay_payment_id, razorpay_signature].every((x) => typeof x === "string" && x.length > 0)) {
      return apiError(400, "missing_fields", "Send razorpay_order_id, razorpay_payment_id and razorpay_signature.");
    }
    try {
      const code = await verifyPayment(ctx, auth.merchantId, razorpay_order_id, razorpay_payment_id, razorpay_signature);
      const c = await ctx.runQuery(internal.ledger.apiGet, { merchantId: auth.merchantId, code });
      return json(200, c);
    } catch (e) {
      return fromConvexError(e);
    }
  }),
});

/** GET /v1/cashbacks/:id — status of one cashback. Secret key. */
http.route({
  pathPrefix: "/v1/cashbacks/",
  method: "GET",
  handler: httpAction(async (ctx, req) => {
    const auth = await authenticate(ctx, req, "secret");
    if (auth instanceof Response) return auth;
    const rl = await limits.limit(ctx, "read", { key: auth.keyHash });
    if (!rl.ok) return tooMany(rl.retryAfter);
    const code = decodeURIComponent(new URL(req.url).pathname.split("/").pop() ?? "");
    const c = await ctx.runQuery(internal.ledger.apiGet, { merchantId: auth.merchantId, code });
    if (!c) return apiError(404, "not_found", "No cashback with that id.");
    return json(200, c);
  }),
});

/** POST /webhooks/razorpay/:handle — Razorpay → Clearback. */
http.route({
  pathPrefix: "/webhooks/razorpay/",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const handle = new URL(req.url).pathname.split("/").pop() ?? "";
    const raw = await req.text();
    try {
      const status = await handleWebhook(ctx, handle, raw, req.headers.get("X-Razorpay-Signature"));
      return new Response(status === 200 ? "ok" : "rejected", { status });
    } catch (e) {
      console.error("webhook error", e);
      return new Response("error", { status: 500 });
    }
  }),
});

export default http;
