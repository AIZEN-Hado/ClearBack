import { action, internalMutation, internalQuery, mutation, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { env } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireMerchant, actionUserId } from "./lib/access";
import { decryptSecret, encryptSecret, hmacSha256Hex, randomToken, safeEqual } from "./lib/crypto";
import { razorpay, RazorpayError } from "./lib/razorpay";

/** Save the merchant's Razorpay API keys after checking them with Razorpay. */
export const connect = action({
  args: { keyId: v.string(), keySecret: v.string(), webhookSecret: v.string() },
  returns: v.object({ mode: v.union(v.literal("test"), v.literal("live")) }),
  handler: async (ctx, a): Promise<{ mode: "test" | "live" }> => {
    const userId = await actionUserId(ctx);
    if (userId === null) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
    const merchantId = await ctx.runQuery(internal.merchants.ownerMerchantId, { ownerId: userId });
    if (!merchantId) throw new ConvexError({ code: "no_merchant", message: "Finish setting up your business first." });
    const keyId = a.keyId.trim();
    const keySecret = a.keySecret.trim();
    const webhookSecret = a.webhookSecret.trim();
    const mode = keyId.startsWith("rzp_live_") ? "live" : keyId.startsWith("rzp_test_") ? "test" : null;
    if (!mode) throw new ConvexError({ code: "invalid", message: "Key ID should start with rzp_test_ or rzp_live_." });
    if (keySecret.length < 10) throw new ConvexError({ code: "invalid", message: "Paste the full key secret." });
    if (webhookSecret.length < 6) throw new ConvexError({ code: "invalid", message: "Enter the webhook secret you set in Razorpay (at least 6 characters)." });
    if (!env.ENCRYPTION_KEY) throw new ConvexError({ code: "server_config", message: "This Clearback server has no ENCRYPTION_KEY set, so it can't store Razorpay secrets safely." });
    try {
      await razorpay({ keyId, keySecret }, "GET", "/orders?count=1");
    } catch (e) {
      if (e instanceof RazorpayError && (e.status === 401 || e.status === 403)) {
        throw new ConvexError({ code: "razorpay_auth", message: "Razorpay rejected these keys. Check the key ID and secret." });
      }
      throw new ConvexError({ code: "razorpay_unreachable", message: `Couldn't verify with Razorpay: ${(e as Error).message}` });
    }
    await ctx.runMutation(internal.razorpay.saveAccount, {
      merchantId,
      keyId,
      mode,
      keySecretEnc: await encryptSecret(env.ENCRYPTION_KEY, keySecret),
      webhookSecretEnc: await encryptSecret(env.ENCRYPTION_KEY, webhookSecret),
    });
    return { mode };
  },
});

export const saveAccount = internalMutation({
  args: { merchantId: v.id("merchants"), keyId: v.string(), mode: v.union(v.literal("test"), v.literal("live")), keySecretEnc: v.string(), webhookSecretEnc: v.string() },
  returns: v.null(),
  handler: async (ctx, a) => {
    const old = await ctx.db.query("razorpayAccounts").withIndex("by_merchant", (q) => q.eq("merchantId", a.merchantId)).unique();
    if (old) await ctx.db.delete(old._id);
    await ctx.db.insert("razorpayAccounts", { ...a, verifiedAt: Date.now(), lastWebhookAt: null });
    return null;
  },
});

export const disconnect = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const m = await requireMerchant(ctx);
    const old = await ctx.db.query("razorpayAccounts").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).unique();
    if (old) await ctx.db.delete(old._id);
    return null;
  },
});

export const accountFor = internalQuery({
  args: { merchantId: v.id("merchants") },
  returns: v.union(v.null(), v.object({ keyId: v.string(), keySecretEnc: v.string(), webhookSecretEnc: v.string() })),
  handler: async (ctx, { merchantId }) => {
    const r = await ctx.db.query("razorpayAccounts").withIndex("by_merchant", (q) => q.eq("merchantId", merchantId)).unique();
    return r ? { keyId: r.keyId, keySecretEnc: r.keySecretEnc, webhookSecretEnc: r.webhookSecretEnc } : null;
  },
});

export const cashbackByOrder = internalQuery({
  args: { orderId: v.string() },
  returns: v.union(v.null(), v.object({ cashbackId: v.id("cashbacks"), merchantId: v.id("merchants"), code: v.string() })),
  handler: async (ctx, { orderId }) => {
    const c = await ctx.db.query("cashbacks").withIndex("by_order", (q) => q.eq("orderId", orderId)).unique();
    return c ? { cashbackId: c._id, merchantId: c.merchantId, code: c.code } : null;
  },
});

export const logWebhook = internalMutation({
  args: { merchantId: v.id("merchants"), event: v.string(), ok: v.boolean(), note: v.string() },
  returns: v.null(),
  handler: async (ctx, a) => {
    await ctx.db.insert("webhookLogs", a);
    if (a.ok) {
      const r = await ctx.db.query("razorpayAccounts").withIndex("by_merchant", (q) => q.eq("merchantId", a.merchantId)).unique();
      if (r) await ctx.db.patch(r._id, { lastWebhookAt: Date.now() });
    }
    return null;
  },
});

// ---------- shared helpers used by the HTTP API and the dashboard ----------

export type OrderResult = {
  orderId: string;
  keyId: string;
  amount: number;
  orderAmount: number;
  currency: "INR";
  cashback: { id: string; type: "cashback" | "instant"; amount: number; slaDays: number };
};

/** Lock a quote and create the matching Razorpay order. */
export async function createOrder(ctx: ActionCtx, merchantId: Id<"merchants">, quoteCode: string, receipt: string | null): Promise<OrderResult> {
  const acct = await ctx.runQuery(internal.razorpay.accountFor, { merchantId });
  if (!acct) throw new ConvexError({ code: "razorpay_not_connected", message: "Connect Razorpay in the dashboard before creating orders." });
  const code = `cb_${randomToken(22)}`;
  const lock = await ctx.runMutation(internal.flow.lockQuote, { merchantId, quoteCode, cashbackCode: code, rail: "razorpay", orderId: `pending_${code}`, simulateBankDelay: false });
  try {
    const keySecret = await decryptSecret(env.ENCRYPTION_KEY, acct.keySecretEnc);
    const order = await razorpay<{ id: string }>({ keyId: acct.keyId, keySecret }, "POST", "/orders", {
      amount: lock.chargeAmount,
      currency: "INR",
      receipt: (receipt ?? code).slice(0, 40),
      notes: { clearback_quote: quoteCode, clearback_cashback: code },
    });
    await ctx.runMutation(internal.flow.setOrderId, { cashbackId: lock.cashbackId, orderId: order.id });
    return {
      orderId: order.id,
      keyId: acct.keyId,
      amount: lock.chargeAmount,
      orderAmount: lock.orderAmount,
      currency: "INR",
      cashback: { id: code, type: lock.kind, amount: lock.amount, slaDays: lock.slaDays },
    };
  } catch (e) {
    await ctx.runMutation(internal.flow.releaseIfUnpaid, { cashbackId: lock.cashbackId, reason: "Razorpay order couldn't be created." });
    if (e instanceof RazorpayError) throw new ConvexError({ code: "razorpay_error", message: `Razorpay: ${e.message}` });
    throw e;
  }
}

/** Verify Razorpay Checkout's signature and mark the payment captured. */
export async function verifyPayment(ctx: ActionCtx, merchantId: Id<"merchants">, orderId: string, paymentId: string, signature: string): Promise<string> {
  const acct = await ctx.runQuery(internal.razorpay.accountFor, { merchantId });
  if (!acct) throw new ConvexError({ code: "razorpay_not_connected", message: "Razorpay isn't connected." });
  const keySecret = await decryptSecret(env.ENCRYPTION_KEY, acct.keySecretEnc);
  const expected = await hmacSha256Hex(keySecret, `${orderId}|${paymentId}`);
  if (!safeEqual(expected, signature)) throw new ConvexError({ code: "bad_signature", message: "Payment signature didn't match." });
  const c = await ctx.runQuery(internal.razorpay.cashbackByOrder, { orderId });
  if (!c || c.merchantId !== merchantId) throw new ConvexError({ code: "order_not_found", message: "No Clearback quote is attached to this order." });
  await ctx.runMutation(internal.flow.markCaptured, { cashbackId: c.cashbackId, paymentId });
  return c.code;
}

/** Simulated payment for sandbox testing. No money moves. */
export async function sandboxPay(ctx: ActionCtx, merchantId: Id<"merchants">, quoteCode: string, simulateBankDelay: boolean): Promise<string> {
  const code = `cb_${randomToken(22)}`;
  const lock = await ctx.runMutation(internal.flow.lockQuote, {
    merchantId,
    quoteCode,
    cashbackCode: code,
    rail: "sandbox",
    orderId: `order_sbx_${randomToken(12)}`,
    simulateBankDelay,
  });
  await ctx.runMutation(internal.flow.markCaptured, { cashbackId: lock.cashbackId, paymentId: `pay_sbx_${randomToken(12)}` });
  return code;
}

/** Handle a Razorpay webhook for one merchant. Returns an HTTP status. */
export async function handleWebhook(ctx: ActionCtx, handle: string, raw: string, signature: string | null): Promise<number> {
  const merchantId = await ctx.runQuery(internal.merchants.byHandle, { handle });
  if (!merchantId) return 404;
  const acct = await ctx.runQuery(internal.razorpay.accountFor, { merchantId });
  if (!acct) {
    await ctx.runMutation(internal.razorpay.logWebhook, { merchantId, event: "unknown", ok: false, note: "Razorpay isn't connected" });
    return 409;
  }
  const secret = await decryptSecret(env.ENCRYPTION_KEY, acct.webhookSecretEnc);
  const expected = await hmacSha256Hex(secret, raw);
  if (!signature || !safeEqual(expected, signature)) {
    await ctx.runMutation(internal.razorpay.logWebhook, { merchantId, event: "unknown", ok: false, note: "Signature didn't match the webhook secret" });
    return 401;
  }
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return 400;
  }
  const event: string = body?.event ?? "unknown";
  let note = "Ignored";
  if (event === "payment.captured" || event === "order.paid") {
    const p = body?.payload?.payment?.entity;
    if (p?.order_id && p?.id) {
      const c = await ctx.runQuery(internal.razorpay.cashbackByOrder, { orderId: p.order_id });
      if (c && c.merchantId === merchantId) {
        await ctx.runMutation(internal.flow.markCaptured, { cashbackId: c.cashbackId, paymentId: p.id });
        note = `Captured ${c.code}`;
      } else note = "No Clearback quote on this order";
    }
  } else if (event === "refund.processed" || event === "refund.failed") {
    const r = body?.payload?.refund?.entity;
    const purpose = r?.notes?.clearback_purpose;
    if (r?.id && r?.payment_id && (purpose === "cashback" || purpose === "compensation")) {
      if (event === "refund.processed") await ctx.runMutation(internal.flow.refundSettled, { paymentId: r.payment_id, refundId: r.id, purpose });
      else await ctx.runMutation(internal.flow.refundFailed, { paymentId: r.payment_id, refundId: r.id, reason: r?.error_description ?? "Refund failed" });
      note = `${event} for ${r.id}`;
    } else note = "Not a Clearback refund";
  }
  await ctx.runMutation(internal.razorpay.logWebhook, { merchantId, event, ok: true, note });
  return 200;
}
