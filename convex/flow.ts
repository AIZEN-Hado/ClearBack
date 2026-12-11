import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { toRule } from "./lib/access";
import { DAY, evaluate, bestFor, methodText, offerTitle, type CustomerHistory, type Evaluation } from "./lib/engine";
import { vMethod } from "./schema";

const HOUR = 60 * 60 * 1000;
export const QUOTE_TTL = 15 * 60 * 1000;
const UNPAID_RELEASE = 45 * 60 * 1000;

const vCondition = v.object({
  key: v.string(),
  label: v.string(),
  passed: v.union(v.boolean(), v.null()),
  detail: v.string(),
});

export const vOfferQuote = v.object({
  code: v.string(),
  title: v.string(),
  kind: v.union(v.literal("cashback"), v.literal("instant")),
  valueType: v.union(v.literal("percent"), v.literal("flat")),
  value: v.number(),
  cap: v.number(),
  minOrder: v.number(),
  worksWith: v.string(),
  method: v.string(),
  issuers: v.array(v.string()),
  cardType: v.union(v.string(), v.null()),
  firstTimeOnly: v.boolean(),
  perCustomerLimit: v.number(),
  slaDays: v.number(),
  validTill: v.number(),
  eligible: v.boolean(),
  amount: v.number(),
  /** What this order gets if paid with a method the offer accepts (other conditions as they stand). */
  amountWithMethod: v.number(),
  potential: v.number(),
  conditions: v.array(vCondition),
  nudge: v.union(v.null(), v.object({ addAmount: v.number(), unlocksAmount: v.number() })),
});
export type OfferQuote = Infer<typeof vOfferQuote>;

export const vQuoteResult = v.object({
  merchantName: v.string(),
  quoteId: v.union(v.string(), v.null()),
  expiresAt: v.union(v.number(), v.null()),
  orderAmount: v.number(),
  method: v.union(vMethod, v.null()),
  best: v.union(v.null(), vOfferQuote),
  offers: v.array(vOfferQuote),
});
export type QuoteResult = Infer<typeof vQuoteResult>;

async function customerHistory(ctx: MutationCtx, merchantId: Id<"merchants">, ref: string) {
  if (!ref) return { methodsUsed: [] as Doc<"customers">["methodsUsed"] };
  const c = await ctx.db.query("customers").withIndex("by_merchant_ref", (q) => q.eq("merchantId", merchantId).eq("ref", ref)).unique();
  return { methodsUsed: c?.methodsUsed ?? [] };
}

async function usesOf(ctx: MutationCtx, offerId: Id<"offers">, ref: string) {
  if (!ref) return 0;
  const u = await ctx.db.query("offerUsage").withIndex("by_offer_customer", (q) => q.eq("offerId", offerId).eq("customerRef", ref)).unique();
  return u?.count ?? 0;
}

function view(o: Doc<"offers">, r: Evaluation, withMethod: Evaluation): OfferQuote {
  return {
    code: o.code,
    title: offerTitle(o),
    kind: o.kind,
    valueType: o.valueType,
    value: o.value,
    cap: o.cap,
    minOrder: o.minOrder,
    worksWith: methodText(o),
    method: o.method,
    issuers: o.issuers,
    cardType: o.cardType,
    firstTimeOnly: o.firstTimeOnly,
    perCustomerLimit: o.perCustomerLimit,
    slaDays: o.slaDays,
    validTill: o.validTill,
    eligible: r.eligible,
    amount: r.amount,
    amountWithMethod: withMethod.eligible ? withMethod.amount : 0,
    potential: r.potential,
    conditions: r.conditions,
    nudge: r.nudge,
  };
}

/**
 * Evaluate every live offer for this order and, when one is eligible, create
 * a quote the merchant can lock for 15 minutes.
 */
export const issueQuote = internalMutation({
  args: {
    merchantId: v.id("merchants"),
    orderAmount: v.number(),
    method: v.union(vMethod, v.null()),
    customerRef: v.string(),
    quoteCode: v.string(),
  },
  returns: vQuoteResult,
  handler: async (ctx, a) => {
    const m = await ctx.db.get(a.merchantId);
    if (!m) throw new ConvexError({ code: "not_found", message: "Merchant not found." });
    const now = Date.now();
    const offers = await ctx.db.query("offers").withIndex("by_merchant_status", (q) => q.eq("merchantId", a.merchantId).eq("status", "live")).take(50);
    const hist = await customerHistory(ctx, a.merchantId, a.customerRef);
    const rows: { o: Doc<"offers">; r: Evaluation; view: OfferQuote }[] = [];
    for (const o of offers) {
      const rule = toRule(o);
      const customer: CustomerHistory = { methodsUsed: hist.methodsUsed, uses: await usesOf(ctx, o._id, a.customerRef) };
      const r = evaluate(rule, a.method, a.orderAmount, customer, now);
      const canonical = { type: o.method, issuer: o.issuers[0] ?? null, cardType: o.cardType };
      const wm = evaluate(rule, canonical, a.orderAmount, customer, now);
      rows.push({ o, r, view: view(o, r, wm) });
    }
    // When a method is chosen, only offers for that method type compete for "best".
    const candidates = a.method ? rows.filter((x) => x.o.method === a.method!.type) : [];
    const best = bestFor(candidates.map((x) => x.r));
    const bestRow = best ? candidates.find((x) => x.r === best)! : null;
    let quoteId: string | null = null;
    let expiresAt: number | null = null;
    if (bestRow && bestRow.r.eligible && a.method) {
      expiresAt = now + QUOTE_TTL;
      await ctx.db.insert("quotes", {
        merchantId: a.merchantId,
        code: a.quoteCode,
        offerId: bestRow.o._id,
        orderAmount: a.orderAmount,
        amount: bestRow.r.amount,
        method: a.method,
        customerRef: a.customerRef,
        expiresAt,
        status: "open",
      });
      quoteId = a.quoteCode;
    }
    rows.sort((x, y) => y.view.amountWithMethod - x.view.amountWithMethod);
    return {
      merchantName: m.name,
      quoteId,
      expiresAt,
      orderAmount: a.orderAmount,
      method: a.method,
      best: bestRow?.view ?? null,
      offers: rows.map((x) => x.view),
    };
  },
});

async function addEvent(ctx: MutationCtx, cashbackId: Id<"cashbacks">, type: string, message: string) {
  await ctx.db.insert("cashbackEvents", { cashbackId, type, message });
}

async function notify(ctx: MutationCtx, cashbackId: Id<"cashbacks">, event: string) {
  await ctx.scheduler.runAfter(0, internal.payouts.notifyMerchant, { cashbackId, event });
}

/**
 * Lock a quote against a new order: the amount is reserved from the offer's
 * budget and can't change. Returns the new cashback record.
 */
export const lockQuote = internalMutation({
  args: {
    merchantId: v.id("merchants"),
    quoteCode: v.string(),
    cashbackCode: v.string(),
    rail: v.union(v.literal("razorpay"), v.literal("sandbox")),
    orderId: v.string(),
    simulateBankDelay: v.boolean(),
  },
  returns: v.object({
    cashbackId: v.id("cashbacks"),
    code: v.string(),
    kind: v.union(v.literal("cashback"), v.literal("instant")),
    amount: v.number(),
    orderAmount: v.number(),
    chargeAmount: v.number(),
    slaDays: v.number(),
  }),
  handler: async (ctx, a) => {
    const q = await ctx.db.query("quotes").withIndex("by_code", (x) => x.eq("code", a.quoteCode)).unique();
    if (!q || q.merchantId !== a.merchantId) throw new ConvexError({ code: "quote_not_found", message: "Quote not found." });
    if (q.status !== "open") throw new ConvexError({ code: "quote_used", message: "This quote was already used. Request a new one." });
    if (q.expiresAt < Date.now()) throw new ConvexError({ code: "quote_expired", message: "This quote expired. Request a new one." });
    const o = await ctx.db.get(q.offerId);
    if (!o || o.status !== "live") throw new ConvexError({ code: "offer_unavailable", message: "This offer is no longer live." });
    if (o.budget - o.committed < q.amount) throw new ConvexError({ code: "budget_exhausted", message: "This offer just ran out of budget." });
    await ctx.db.patch(o._id, { committed: o.committed + q.amount });
    await ctx.db.patch(q._id, { status: "locked" });
    const chargeAmount = o.kind === "instant" ? q.orderAmount - q.amount : q.orderAmount;
    const cashbackId = await ctx.db.insert("cashbacks", {
      merchantId: a.merchantId,
      code: a.cashbackCode,
      offerId: o._id,
      quoteId: q._id,
      kind: o.kind,
      customerRef: q.customerRef,
      method: q.method,
      orderAmount: q.orderAmount,
      chargeAmount,
      amount: q.amount,
      bonus: 0,
      status: "awaiting_payment",
      rail: a.rail,
      orderId: a.orderId,
      paymentId: null,
      refundIds: [],
      capturedAt: null,
      payoutAt: null,
      creditBy: null,
      creditedAt: null,
      lastError: null,
      simulateBankDelay: a.simulateBankDelay,
    });
    await addEvent(ctx, cashbackId, "locked", `Quote ${q.code} locked: ${o.kind === "instant" ? "discount" : "cashback"} reserved from the offer budget.`);
    await ctx.scheduler.runAfter(UNPAID_RELEASE, internal.flow.releaseIfUnpaid, { cashbackId });
    return { cashbackId, code: a.cashbackCode, kind: o.kind, amount: q.amount, orderAmount: q.orderAmount, chargeAmount, slaDays: o.slaDays };
  },
});

export const setOrderId = internalMutation({
  args: { cashbackId: v.id("cashbacks"), orderId: v.string() },
  returns: v.null(),
  handler: async (ctx, { cashbackId, orderId }) => {
    await ctx.db.patch(cashbackId, { orderId });
    return null;
  },
});

export const releaseIfUnpaid = internalMutation({
  args: { cashbackId: v.id("cashbacks"), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { cashbackId, reason }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c || c.status !== "awaiting_payment") return null;
    const o = await ctx.db.get(c.offerId);
    if (o) await ctx.db.patch(o._id, { committed: Math.max(0, o.committed - c.amount) });
    await ctx.db.patch(cashbackId, { status: "released", lastError: reason ?? null });
    await ctx.db.patch(c.quoteId, { status: "expired" });
    await addEvent(ctx, cashbackId, "released", reason ?? "Order wasn't paid in time. The reservation went back to the offer budget.");
    return null;
  },
});

/** Payment captured: start the clock on the credit-by date. Idempotent. */
export const markCaptured = internalMutation({
  args: { cashbackId: v.id("cashbacks"), paymentId: v.string() },
  returns: v.null(),
  handler: async (ctx, { cashbackId, paymentId }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c) return null;
    if (c.status !== "awaiting_payment" && c.status !== "released") return null;
    const o = await ctx.db.get(c.offerId);
    const m = await ctx.db.get(c.merchantId);
    if (!o || !m) return null;
    if (c.status === "released") {
      // Paid after the reservation lapsed: the shopper saw the promise, so honour it.
      await ctx.db.patch(o._id, { committed: o.committed + c.amount });
    }
    const now = Date.now();
    if (c.customerRef) {
      const cust = await ctx.db.query("customers").withIndex("by_merchant_ref", (q) => q.eq("merchantId", c.merchantId).eq("ref", c.customerRef)).unique();
      if (!cust) await ctx.db.insert("customers", { merchantId: c.merchantId, ref: c.customerRef, methodsUsed: [c.method.type] });
      else if (!cust.methodsUsed.includes(c.method.type)) await ctx.db.patch(cust._id, { methodsUsed: [...cust.methodsUsed, c.method.type] });
      const u = await ctx.db.query("offerUsage").withIndex("by_offer_customer", (q) => q.eq("offerId", o._id).eq("customerRef", c.customerRef)).unique();
      if (u) await ctx.db.patch(u._id, { count: u.count + 1 });
      else await ctx.db.insert("offerUsage", { offerId: o._id, customerRef: c.customerRef, count: 1 });
    }
    if (c.kind === "instant") {
      await ctx.db.patch(cashbackId, { status: "credited", paymentId, capturedAt: now, creditedAt: now, creditBy: now });
      await addEvent(ctx, cashbackId, "captured", `Payment ${paymentId} captured with the discount applied.`);
      await notify(ctx, cashbackId, "cashback.credited");
      return null;
    }
    const creditBy = now + Math.max(1, o.slaDays) * DAY;
    const payoutAt = Math.min(now + m.payoutDelayHours * HOUR, creditBy - HOUR);
    await ctx.db.patch(cashbackId, { status: "scheduled", paymentId, capturedAt: now, creditBy, payoutAt });
    await addEvent(ctx, cashbackId, "captured", `Payment ${paymentId} captured. Cashback due by the credit-by date.`);
    await ctx.scheduler.runAt(payoutAt, internal.payouts.payout, { cashbackId });
    await ctx.scheduler.runAt(creditBy, internal.flow.deadlineCheck, { cashbackId });
    await notify(ctx, cashbackId, "cashback.scheduled");
    return null;
  },
});

/** Runs at the credit-by date. If the cashback hasn't landed, compensate. */
export const deadlineCheck = internalMutation({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.null(),
  handler: async (ctx, { cashbackId }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c || (c.status !== "scheduled" && c.status !== "crediting")) return null;
    const m = await ctx.db.get(c.merchantId);
    await ctx.db.patch(cashbackId, { status: "late", bonus: m?.lateBonus ?? 2500 });
    await addEvent(ctx, cashbackId, "late", "Credit-by date missed. Paying the cashback plus the late bonus automatically.");
    await ctx.scheduler.runAfter(0, internal.payouts.compensate, { cashbackId });
    await notify(ctx, cashbackId, "cashback.sla_breached");
    return null;
  },
});

export const forPayout = internalQuery({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.union(
    v.null(),
    v.object({
      cashback: v.any(),
      razorpay: v.union(v.null(), v.object({ keyId: v.string(), keySecretEnc: v.string() })),
    }),
  ),
  handler: async (ctx, { cashbackId }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c) return null;
    const r = await ctx.db.query("razorpayAccounts").withIndex("by_merchant", (q) => q.eq("merchantId", c.merchantId)).unique();
    return { cashback: c, razorpay: r ? { keyId: r.keyId, keySecretEnc: r.keySecretEnc } : null };
  },
});

export const recordRefundRequested = internalMutation({
  args: {
    cashbackId: v.id("cashbacks"),
    refundId: v.string(),
    purpose: v.union(v.literal("cashback"), v.literal("compensation")),
    amount: v.number(),
    processed: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, a) => {
    const c = await ctx.db.get(a.cashbackId);
    if (!c) return null;
    if (!c.refundIds.includes(a.refundId)) await ctx.db.patch(c._id, { refundIds: [...c.refundIds, a.refundId], lastError: null });
    if (a.purpose === "cashback" && c.status === "scheduled") await ctx.db.patch(c._id, { status: "crediting" });
    await addEvent(ctx, c._id, "refund_requested", `Razorpay refund ${a.refundId} for ${a.amount / 100} INR requested (${a.purpose}).`);
    if (a.processed) await settleRefund(ctx, c._id, a.purpose);
    return null;
  },
});

async function settleRefund(ctx: MutationCtx, cashbackId: Id<"cashbacks">, purpose: "cashback" | "compensation") {
  const c = await ctx.db.get(cashbackId);
  if (!c) return;
  const now = Date.now();
  if (purpose === "cashback" && (c.status === "crediting" || c.status === "scheduled")) {
    await ctx.db.patch(cashbackId, { status: "credited", creditedAt: now });
    await addEvent(ctx, cashbackId, "credited", "Cashback credited on time.");
    await notify(ctx, cashbackId, "cashback.credited");
  } else if (purpose === "compensation" && c.status === "late") {
    await ctx.db.patch(cashbackId, { status: "compensated", creditedAt: now });
    await addEvent(ctx, cashbackId, "compensated", "Late cashback and bonus paid. No ticket needed.");
    await notify(ctx, cashbackId, "cashback.compensated");
  } else if (purpose === "cashback" && c.status === "late") {
    await addEvent(ctx, cashbackId, "credited_late", "The original cashback landed after the deadline. The bonus is paid separately.");
  }
}

export const refundSettled = internalMutation({
  args: { paymentId: v.string(), refundId: v.string(), purpose: v.union(v.literal("cashback"), v.literal("compensation")) },
  returns: v.null(),
  handler: async (ctx, a) => {
    const c = await ctx.db.query("cashbacks").withIndex("by_payment", (q) => q.eq("paymentId", a.paymentId)).unique();
    if (!c || !c.refundIds.includes(a.refundId)) return null;
    await settleRefund(ctx, c._id, a.purpose);
    return null;
  },
});

export const refundFailed = internalMutation({
  args: { paymentId: v.string(), refundId: v.string(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, a) => {
    const c = await ctx.db.query("cashbacks").withIndex("by_payment", (q) => q.eq("paymentId", a.paymentId)).unique();
    if (!c || !c.refundIds.includes(a.refundId)) return null;
    const refundIds = c.refundIds.filter((r) => r !== a.refundId);
    const status = c.status === "crediting" ? "scheduled" : c.status;
    await ctx.db.patch(c._id, { refundIds, status, lastError: a.reason });
    await addEvent(ctx, c._id, "refund_failed", `Refund ${a.refundId} failed: ${a.reason}. Retrying.`);
    if (status === "scheduled") await ctx.scheduler.runAfter(15 * 60 * 1000, internal.payouts.payout, { cashbackId: c._id });
    if (status === "late") await ctx.scheduler.runAfter(15 * 60 * 1000, internal.payouts.compensate, { cashbackId: c._id });
    return null;
  },
});

/** Sandbox rail: mark money as moved without calling Razorpay. */
export const sandboxSettle = internalMutation({
  args: { cashbackId: v.id("cashbacks"), purpose: v.union(v.literal("cashback"), v.literal("compensation")) },
  returns: v.null(),
  handler: async (ctx, { cashbackId, purpose }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c) return null;
    if (purpose === "cashback" && c.status === "scheduled") await ctx.db.patch(cashbackId, { status: "crediting" });
    await settleRefund(ctx, cashbackId, purpose);
    return null;
  },
});

export const recordError = internalMutation({
  args: { cashbackId: v.id("cashbacks"), message: v.string(), retryInMs: v.union(v.number(), v.null()), job: v.union(v.literal("payout"), v.literal("compensate")) },
  returns: v.null(),
  handler: async (ctx, a) => {
    const c = await ctx.db.get(a.cashbackId);
    if (!c) return null;
    await ctx.db.patch(c._id, { lastError: a.message });
    await addEvent(ctx, c._id, "error", a.message);
    if (a.retryInMs !== null) {
      await ctx.scheduler.runAfter(a.retryInMs, a.job === "payout" ? internal.payouts.payout : internal.payouts.compensate, { cashbackId: c._id });
    } else if (a.job === "compensate") {
      await ctx.db.patch(c._id, { status: "failed" });
    }
    return null;
  },
});

export const addEventInternal = internalMutation({
  args: { cashbackId: v.id("cashbacks"), type: v.string(), message: v.string() },
  returns: v.null(),
  handler: async (ctx, a) => {
    await addEvent(ctx, a.cashbackId, a.type, a.message);
    return null;
  },
});

export const cleanupQuotes = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const old = await ctx.db
      .query("quotes")
      .withIndex("by_status_expiry", (q) => q.eq("status", "open").lt("expiresAt", Date.now() - HOUR))
      .take(500);
    for (const q of old) await ctx.db.delete(q._id);
    return null;
  },
});

