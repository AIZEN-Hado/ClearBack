import { vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { encryptSecret, hmacSha256Hex, sha256Hex } from "../convex/lib/crypto";
import { makeT } from "./setup";

process.env.ENCRYPTION_KEY = btoa(String.fromCharCode(...new Array(32).fill(7)));
export type T = ReturnType<typeof makeT>;
export const SECRET = "cb_sk_testsecret";
export const HDFC = { type: "card", issuer: "HDFC", card_type: "credit" };
export const HDFC_PAID = { method: "card", card: { issuer: "HDFC", type: "credit", network: "Visa" } };

export async function step(t: T, ms: number) {
  for (let i = 0; i < 8; i++) {
    vi.advanceTimersByTime(i === 0 ? ms : 1);
    await t.finishInProgressScheduledFunctions();
  }
}

/** A stand-in for Razorpay's API that behaves like the documented one: idempotent refunds, listable by payment. */
export class FakeRazorpay {
  refunds: { id: string; payment: string; amount: number; status: string; notes: any; key: string | null }[] = [];
  payments: Record<string, any> = {};
  orders = 0;
  /** Failures to serve for the next refund POSTs. "timeout" creates the refund, then loses the reply. */
  next: ("timeout" | "refuse" | "down")[] = [];
  refundStatus = "pending";
  offline = false;
  hooks: { url: string; body: any; headers: Record<string, string> }[] = [];
  hookStatus = 200;

  install() {
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      const headers = init.headers as Record<string, string>;
      const body = init.body ? JSON.parse(String(init.body)) : null;
      if (!url.startsWith("https://api.razorpay.com")) {
        this.hooks.push({ url, body, headers });
        return new Response("", { status: this.hookStatus });
      }
      if (this.offline) throw new Error("network down");
      const path = url.replace("https://api.razorpay.com/v1", "").split("?")[0];
      const ok = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });
      if (path === "/orders") return ok({ id: `order_${++this.orders}`, ...body });
      let m = path.match(/^\/orders\/(.+)\/payments$/);
      if (m) return ok({ items: Object.values(this.payments).filter((p) => p.order_id === m![1]) });
      m = path.match(/^\/payments\/(.+)\/refunds$/);
      if (m) return ok({ items: this.refunds.filter((r) => r.payment === m![1]) });
      m = path.match(/^\/refunds\/(.+)$/);
      if (m) return ok(this.refunds.find((r) => r.id === m![1]));
      m = path.match(/^\/payments\/([^/]+)\/refund$/);
      if (m) {
        const mode = this.next.shift();
        if (mode === "refuse") return new Response(JSON.stringify({ error: { code: "BAD_REQUEST_ERROR", description: "Your account does not have enough balance" } }), { status: 400 });
        if (mode === "down") return new Response("", { status: 502 });
        const key = headers["X-Refund-Idempotency"] ?? null;
        let r = this.refunds.find((x) => key && x.key === key);
        if (!r) this.refunds.push((r = { id: `rfnd_${this.refunds.length + 1}`, payment: m[1], amount: body.amount, status: this.refundStatus, notes: body.notes, key }));
        if (mode === "timeout") throw new Error("socket hang up");
        return ok(r);
      }
      m = path.match(/^\/payments\/([^/]+)$/);
      if (m && this.payments[m[1]]) return ok(this.payments[m[1]]);
      return new Response("{}", { status: 404 });
    });
    return this;
  }
  get paidOut() {
    return this.refunds.filter((r) => r.status !== "failed" && r.notes?.clearback_purpose).reduce((s, r) => s + r.amount, 0);
  }
}

export type Store = { merchantId: Id<"merchants">; ownerId: Id<"users">; pk: string; handle: string };

/** A store with Razorpay test keys and one live HDFC credit card offer (10%, max ₹150, min ₹500, 3 days, once per customer). */
export async function store(t: T, name = "Acme"): Promise<Store> {
  const ownerId = await t.run((ctx) => ctx.db.insert("users", {}));
  const pk = `cb_pk_${name}`;
  const merchantId = await t.mutation(internal.merchants.insertMerchant, {
    ownerId, name, handle: `${name}-h`, aov: 90000, pk, pkHash: await sha256Hex(pk), skHash: await sha256Hex(SECRET + name), skDisplay: "cb_sk_…", webhookSigningSecret: "whsec_x", isDemo: true,
  });
  // insertMerchant's demo flag gives live starter offers; from here on it's an ordinary store.
  await t.run((ctx) => ctx.db.patch(merchantId, { isDemo: false }));
  await t.mutation(internal.razorpay.saveAccount, {
    merchantId, keyId: "rzp_test_abc", mode: "test",
    keySecretEnc: await encryptSecret(process.env.ENCRYPTION_KEY, "rzp_secret_123"),
    webhookSecretEnc: await encryptSecret(process.env.ENCRYPTION_KEY, "whsecret"),
  });
  return { merchantId, ownerId, pk, handle: `${name}-h` };
}

export async function call(t: T, path: string, key: string, body?: unknown) {
  const res = await t.fetch(path, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, json: (await res.json()) as any };
}

export async function hook(t: T, s: Store, event: string, entity: Record<string, unknown>, secret = "whsecret") {
  const kind = event.startsWith("refund") ? "refund" : "payment";
  const raw = JSON.stringify({ event, payload: { [kind]: { entity } } });
  return (await t.fetch(`/webhooks/razorpay/${s.handle}`, { method: "POST", headers: { "X-Razorpay-Signature": await hmacSha256Hex(secret, raw) }, body: raw })).status;
}

/** Quote and lock an order for `amount` paise. */
export async function order(t: T, s: Store, name = "Acme", o: { amount?: number; customer?: string; method?: unknown } = {}) {
  const amount = o.amount ?? 89800;
  const q = await call(t, "/v1/quote", s.pk, { amount, method: o.method ?? HDFC, customer_id: o.customer ?? "cust_1" });
  const r = await call(t, "/v1/orders", SECRET + name, { quote_id: q.json.quote_id, amount, customer_id: o.customer ?? "cust_1" });
  return { quote: q.json, ...r };
}

/** Order, then a captured payment. Returns the cashback code. */
export async function paidOrder(t: T, s: Store, paid: Record<string, unknown> = HDFC_PAID, o: { amount?: number; customer?: string; method?: unknown } = {}) {
  const r = await order(t, s, "Acme", o);
  if (r.status !== 200) throw new Error(JSON.stringify(r.json));
  const paymentId = `pay_${r.json.razorpay_order_id}`;
  await hook(t, s, "payment.captured", { id: paymentId, order_id: r.json.razorpay_order_id, status: "captured", ...paid });
  return { code: r.json.cashback.id as string, paymentId, orderId: r.json.razorpay_order_id as string };
}

export const get = (t: T, code: string) => t.run(async (ctx) => (await ctx.db.query("cashbacks").withIndex("by_code", (q) => q.eq("code", code)).unique())!);
export const committed = (t: T, code: string) => t.run(async (ctx) => (await ctx.db.get((await ctx.db.query("cashbacks").withIndex("by_code", (q) => q.eq("code", code)).unique())!.offerId))!.committed);
export { api, internal };
