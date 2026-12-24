import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { apiCashback } from "./lib/records";
import { amountAfterReturn, DAY, evaluate, bestFor, lockTerms, methodText, methodVerdict, METHOD_LABEL, offerTitle, rupees, type CustomerHistory, type Evaluation, type LockedTerms } from "./lib/engine";
import { shortId, toRule } from "./lib/access";
import { vEnv, vMethod, vPurpose } from "./schema";

const HOUR = 60 * 60 * 1000;
export const QUOTE_TTL = 15 * 60 * 1000;
const UNPAID_RELEASE = 45 * 60 * 1000;
const REFUND_RECHECK = 6 * HOUR;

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

/** Queue a signed status update for the merchant, frozen as things stand now. */
async function notify(ctx: MutationCtx, cashbackId: Id<"cashbacks">, event: string) {
  const c = await ctx.db.get(cashbackId);
  const m = c ? await ctx.db.get(c.merchantId) : null;
  if (!c || !m?.webhookUrl) return;
  const eventId = shortId("evt");
  const body = JSON.stringify({ id: eventId, event, created_at: Math.floor(Date.now() / 1000), data: apiCashback(c, await ctx.db.get(c.offerId)) });
  const deliveryId = await ctx.db.insert("webhookDeliveries", { merchantId: m._id, cashbackId, eventId, event, body, status: "pending", attempts: 0, lastResult: null });
  await ctx.scheduler.runAfter(0, internal.webhooks.deliver, { deliveryId });
}

/** Terms frozen at lock, or the current offer for records made before terms were stored. */
async function termsOf(ctx: MutationCtx, c: Doc<"cashbacks">): Promise<LockedTerms | null> {
  if (c.terms) return c.terms;
  const o = await ctx.db.get(c.offerId);
  return o ? lockTerms(toRule(o)) : null;
}

/** Return money (or, when negative, take it again) from what the offer has committed. */
async function release(ctx: MutationCtx, offerId: Id<"offers">, amount: number) {
  const o = await ctx.db.get(offerId);
  if (o) await ctx.db.patch(offerId, { committed: Math.max(0, o.committed - amount) });
}

/**
 * Lock a quote against a new order: the amount is reserved from the offer's
 * budget and can't change. Returns the new cashback record.
 *
 * Quotes are requested from the shopper's browser, so nothing in them is
 * trusted here: the server's own order total and customer id are checked.
 */
export const lockQuote = internalMutation({
  args: {
    merchantId: v.id("merchants"),
    quoteCode: v.string(),
    cashbackCode: v.string(),
    rail: v.union(v.literal("razorpay"), v.literal("sandbox")),
    env: v.optional(vEnv),
    orderId: v.string(),
    simulateBankDelay: v.boolean(),
    /** Order total according to the merchant's server. */
    expectedAmount: v.optional(v.number()),
    /** Customer according to the merchant's server. Replaces the one in the quote. */
    customerRef: v.optional(v.string()),
  },
  returns: v.object({
    cashbackId: v.id("cashbacks"),
    code: v.string(),
    kind: v.union(v.literal("cashback"), v.literal("instant")),
    amount: v.number(),
    orderAmount: v.number(),
    chargeAmount: v.number(),
    slaDays: v.number(),
    method: vMethod,
  }),
  handler: async (ctx, a) => {
    const now = Date.now();
    const q = await ctx.db.query("quotes").withIndex("by_code", (x) => x.eq("code", a.quoteCode)).unique();
    if (!q || q.merchantId !== a.merchantId) throw new ConvexError({ code: "quote_not_found", message: "Quote not found." });
    if (a.expectedAmount !== undefined && a.expectedAmount !== q.orderAmount) {
      throw new ConvexError({ code: "amount_mismatch", message: `This quote is for ${q.orderAmount} paise but the order is ${a.expectedAmount}. Request a new quote for the current cart.` });
    }
    if (q.status !== "open") throw new ConvexError({ code: "quote_used", message: "This quote was already used. Request a new one." });
    if (q.expiresAt < now) throw new ConvexError({ code: "quote_expired", message: "This quote expired. Request a new one." });
    const o = await ctx.db.get(q.offerId);
    if (!o || o.status !== "live") throw new ConvexError({ code: "offer_unavailable", message: "This offer is no longer live." });
    if (o.budget - o.committed < q.amount) throw new ConvexError({ code: "budget_exhausted", message: "This offer just ran out of budget." });
    const customerRef = a.customerRef || q.customerRef;
    const customer: CustomerHistory = { ...(await customerHistory(ctx, a.merchantId, customerRef)), uses: await usesOf(ctx, o._id, customerRef) };
    const failed = evaluate(toRule(o), q.method, q.orderAmount, customer, now).conditions.find((c) => c.passed === false && (c.key === "first_time" || c.key === "per_customer_limit"));
    if (failed) throw new ConvexError({ code: "customer_not_eligible", message: `This customer doesn't qualify: ${failed.label}. ${failed.detail}.` });

    await ctx.db.patch(o._id, { committed: o.committed + q.amount });
    await ctx.db.patch(q._id, { status: "locked" });
    const chargeAmount = o.kind === "instant" ? q.orderAmount - q.amount : q.orderAmount;
    const cashbackId = await ctx.db.insert("cashbacks", {
      merchantId: a.merchantId,
      code: a.cashbackCode,
      offerId: o._id,
      quoteId: q._id,
      kind: o.kind,
      customerRef,
      method: q.method,
      orderAmount: q.orderAmount,
      chargeAmount,
      amount: q.amount,
      bonus: 0,
      status: "awaiting_payment",
      rail: a.rail,
      env: a.env ?? (a.rail === "sandbox" ? "sandbox" : "test"),
      terms: lockTerms(toRule(o)),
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
    await addEvent(ctx, cashbackId, "locked", `Quote locked: ${rupees(q.amount)} ${o.kind === "instant" ? "discount" : "cashback"} reserved from the offer budget.`);
    await ctx.scheduler.runAfter(UNPAID_RELEASE, internal.flow.releaseIfUnpaid, { cashbackId });
    return { cashbackId, code: a.cashbackCode, kind: o.kind, amount: q.amount, orderAmount: q.orderAmount, chargeAmount, slaDays: o.slaDays, method: q.method };
  },
});

/** The order already made for this quote, so a merchant can safely repeat POST /v1/orders after a timeout. */
export const orderForQuote = internalQuery({
  args: { merchantId: v.id("merchants"), quoteCode: v.string() },
  returns: v.union(v.null(), v.object({ code: v.string(), orderId: v.string(), kind: v.union(v.literal("cashback"), v.literal("instant")), amount: v.number(), orderAmount: v.number(), chargeAmount: v.number(), slaDays: v.number(), method: vMethod })),
  handler: async (ctx, { merchantId, quoteCode }) => {
    const q = await ctx.db.query("quotes").withIndex("by_code", (x) => x.eq("code", quoteCode)).unique();
    if (!q || q.merchantId !== merchantId || q.status !== "locked") return null;
    const c = await ctx.db.query("cashbacks").withIndex("by_quote", (x) => x.eq("quoteId", q._id)).unique();
    if (!c || c.status !== "awaiting_payment" || c.rail !== "razorpay" || c.orderId.startsWith("pending_")) return null;
    return { code: c.code, orderId: c.orderId, kind: c.kind, amount: c.amount, orderAmount: c.orderAmount, chargeAmount: c.chargeAmount, slaDays: c.terms?.slaDays ?? 0, method: c.method };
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

/**
 * Give an unpaid order's reservation back. For real orders Razorpay is asked
 * first (`checked`), in case the payment went through but its webhook was lost.
 */
export const releaseIfUnpaid = internalMutation({
  args: { cashbackId: v.id("cashbacks"), reason: v.optional(v.string()), checked: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { cashbackId, reason, checked }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c || c.status !== "awaiting_payment") return null;
    if (c.rail === "razorpay" && !checked && !c.orderId.startsWith("pending_")) {
      await ctx.scheduler.runAfter(0, internal.payouts.checkOrder, { cashbackId, tries: 0 });
      return null;
    }
    await release(ctx, c.offerId, c.amount);
    await ctx.db.patch(cashbackId, { status: "released", lastError: reason ?? null });
    await ctx.db.patch(c.quoteId, { status: "expired" });
    await addEvent(ctx, cashbackId, "released", reason ?? "Order wasn't paid in time. The reservation went back to the offer budget.");
    return null;
  },
});

const vActual = v.union(v.null(), v.object({ type: v.string(), issuer: v.union(v.string(), v.null()), cardType: v.union(v.string(), v.null()) }));

/**
 * Payment captured: check it was paid the way the offer requires, then start
 * the clock on the credit-by date. Idempotent.
 */
export const markCaptured = internalMutation({
  args: { cashbackId: v.id("cashbacks"), paymentId: v.string(), actual: v.optional(vActual) },
  returns: v.null(),
  handler: async (ctx, { cashbackId, paymentId, actual }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c || (c.status !== "awaiting_payment" && c.status !== "released")) return null;
    const m = await ctx.db.get(c.merchantId);
    const terms = await termsOf(ctx, c);
    const o = await ctx.db.get(c.offerId);
    if (!m || !terms || !o) return null;
    const now = Date.now();
    // Paid after the reservation lapsed: the shopper saw the promise, so honour it.
    if (c.status === "released") await release(ctx, o._id, -c.amount);

    // Sandbox payments are simulated with the quoted method.
    const verdict = c.rail === "sandbox" ? "match" : methodVerdict(terms, actual ?? null);
    const uses = await usesOf(ctx, o._id, c.customerRef);
    const problem =
      verdict === "mismatch"
        ? `Paid with ${describe(actual!)}, but this offer needs ${methodText(terms)}.`
        : c.customerRef && uses >= o.perCustomerLimit
          ? `This customer had already used the offer ${uses} time${uses === 1 ? "" : "s"} when this payment arrived.`
          : null;

    if (c.customerRef) {
      const paidWith = (c.rail === "razorpay" && actual && actual.type in METHOD_LABEL ? actual.type : c.method.type) as Doc<"customers">["methodsUsed"][number];
      const cust = await ctx.db.query("customers").withIndex("by_merchant_ref", (q) => q.eq("merchantId", c.merchantId).eq("ref", c.customerRef)).unique();
      if (!cust) await ctx.db.insert("customers", { merchantId: c.merchantId, ref: c.customerRef, methodsUsed: [paidWith] });
      else if (!cust.methodsUsed.includes(paidWith)) await ctx.db.patch(cust._id, { methodsUsed: [...cust.methodsUsed, paidWith] });
    }

    if (problem && c.kind === "cashback") {
      await release(ctx, o._id, c.amount);
      await ctx.db.patch(cashbackId, { status: "ineligible", paymentId, capturedAt: now, lastError: problem });
      await addEvent(ctx, cashbackId, "ineligible", `${problem} No cashback is due.`);
      await notify(ctx, cashbackId, "cashback.ineligible");
      return null;
    }

    if (c.customerRef) await changeUses(ctx, o._id, c.customerRef, 1);
    if (c.kind === "instant") {
      // The discount is already off the bill, so all we can do is tell the merchant.
      await ctx.db.patch(cashbackId, { status: "credited", paymentId, capturedAt: now, creditedAt: now, creditBy: now, ...(problem ? { flag: problem } : {}) });
      await addEvent(ctx, cashbackId, "captured", `Payment ${paymentId} captured with the discount applied.`);
      if (problem) await addEvent(ctx, cashbackId, "review", `${problem} The discount had already been given.`);
      await notify(ctx, cashbackId, "cashback.credited");
      return null;
    }
    const creditBy = now + Math.max(1, terms.slaDays) * DAY;
    const payoutAt = Math.min(now + m.payoutDelayHours * HOUR, creditBy - HOUR);
    await ctx.db.patch(cashbackId, { status: "scheduled", paymentId, capturedAt: now, creditBy, payoutAt, lastError: null });
    await addEvent(ctx, cashbackId, "captured", `Payment ${paymentId} captured. Cashback due by the credit-by date.`);
    if (verdict === "unknown" && (terms.issuers.length || terms.cardType)) {
      await addEvent(ctx, cashbackId, "unverified", "Razorpay didn't report the bank or card type, so this couldn't be checked. The promise stands.");
    }
    await ctx.scheduler.runAt(payoutAt, internal.payouts.payout, { cashbackId });
    await ctx.scheduler.runAt(creditBy, internal.flow.deadlineCheck, { cashbackId });
    await notify(ctx, cashbackId, "cashback.scheduled");
    return null;
  },
});

function describe(a: { type: string; issuer: string | null; cardType: string | null }) {
  const type = a.type === "upi" ? "UPI" : a.type;
  return ["a", a.issuer, a.cardType, type, "payment"].filter(Boolean).join(" ").replace(/^a (?=[AEIOaeio])/, "an ");
}

async function changeUses(ctx: MutationCtx, offerId: Id<"offers">, customerRef: string, by: 1 | -1) {
  const u = await ctx.db.query("offerUsage").withIndex("by_offer_customer", (q) => q.eq("offerId", offerId).eq("customerRef", customerRef)).unique();
  if (u) await ctx.db.patch(u._id, { count: Math.max(0, u.count + by) });
  else if (by > 0) await ctx.db.insert("offerUsage", { offerId, customerRef, count: 1 });
}

/** Runs at the credit-by date. Razorpay is asked first, in case the refund landed but its webhook was lost. */
export const deadlineCheck = internalMutation({
  args: { cashbackId: v.id("cashbacks"), checked: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { cashbackId, checked }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c || (c.status !== "scheduled" && c.status !== "crediting")) return null;
    if (c.rail === "razorpay" && c.cashbackRefundId && !checked) {
      await ctx.scheduler.runAfter(0, internal.payouts.checkBeforeDeadline, { cashbackId });
      return null;
    }
    const m = await ctx.db.get(c.merchantId);
    // Razorpay can't refund more than was paid, so the bonus is limited to what's left of the payment.
    const returned = (c.storeRefunds ?? []).reduce((s, r) => s + r.amount, 0);
    const bonus = Math.max(0, Math.min(m?.lateBonus ?? 2500, c.chargeAmount - returned - c.amount));
    await ctx.db.patch(cashbackId, { status: "late", bonus, failures: 0 });
    await addEvent(ctx, cashbackId, "late", bonus ? `Credit-by date missed. Paying the cashback plus a ${rupees(bonus)} late bonus automatically.` : "Credit-by date missed. Paying the cashback now.");
    if (!c.cashbackRefundId) await ctx.scheduler.runAfter(0, internal.payouts.payout, { cashbackId });
    if (bonus) await ctx.scheduler.runAfter(0, internal.payouts.compensate, { cashbackId });
    await notify(ctx, cashbackId, "cashback.sla_breached");
    return null;
  },
});

const vRazorpay = v.union(v.null(), v.object({ keyId: v.string(), keySecretEnc: v.string() }));

export const forPayout = internalQuery({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.union(v.null(), v.object({ cashback: v.any(), razorpay: vRazorpay })),
  handler: async (ctx, { cashbackId }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c) return null;
    const r = await ctx.db.query("razorpayAccounts").withIndex("by_merchant", (q) => q.eq("merchantId", c.merchantId)).unique();
    return { cashback: c, razorpay: r ? { keyId: r.keyId, keySecretEnc: r.keySecretEnc } : null };
  },
});

/**
 * Decide, in one transaction, whether a refund should be sent now and with
 * which idempotency key. Returns null when nothing is owed or it's in flight.
 */
export const claimRefund = internalMutation({
  args: { cashbackId: v.id("cashbacks"), purpose: vPurpose },
  returns: v.union(v.null(), v.object({ amount: v.number(), key: v.string(), late: v.boolean() })),
  handler: async (ctx, { cashbackId, purpose }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c) return null;
    const late = c.status === "late";
    if (purpose === "cashback") {
      if (!["scheduled", "crediting", "late"].includes(c.status) || c.cashbackRefundId || c.cashbackSettledAt) return null;
      if (c.status === "scheduled") await ctx.db.patch(c._id, { status: "crediting" });
      return { amount: c.amount, key: `${c.code}-cashback-${c.cashbackAttempt ?? 1}`, late };
    }
    if (!late || c.bonus <= 0 || c.bonusRefundId || c.bonusSettledAt) return null;
    return { amount: c.bonus, key: `${c.code}-bonus-${c.bonusAttempt ?? 1}`, late };
  },
});

export const recordRefundRequested = internalMutation({
  args: { cashbackId: v.id("cashbacks"), refundId: v.string(), purpose: vPurpose, amount: v.number(), processed: v.boolean() },
  returns: v.null(),
  handler: async (ctx, a) => {
    const c = await ctx.db.get(a.cashbackId);
    if (!c) return null;
    if ((a.purpose === "cashback" ? c.cashbackRefundId : c.bonusRefundId) !== a.refundId) {
      await ctx.db.patch(c._id, {
        refundIds: [...new Set([...c.refundIds, a.refundId])],
        ...(a.purpose === "cashback" ? { cashbackRefundId: a.refundId } : { bonusRefundId: a.refundId }),
        lastError: null,
        failures: 0,
      });
      await addEvent(ctx, c._id, "refund_requested", `Razorpay refund ${a.refundId} for ${rupees(a.amount)} requested (${a.purpose === "bonus" ? "late bonus" : "cashback"}).`);
    }
    if (a.purpose === "cashback" && a.amount !== c.amount) {
      // A return was recorded while this refund was already on its way. Record what was really sent.
      await release(ctx, c.offerId, c.amount - a.amount);
      await ctx.db.patch(c._id, { amount: a.amount, flag: "The store refunded this order while the cashback was being sent.", ...(c.status === "reversed" ? { status: "crediting" as const } : {}) });
    }
    if (a.processed) await settleRefund(ctx, c._id, a.purpose);
    else await ctx.scheduler.runAfter(REFUND_RECHECK, internal.payouts.checkRefund, { cashbackId: c._id, purpose: a.purpose });
    return null;
  },
});

/** One of the two refunds has gone through. */
async function settleRefund(ctx: MutationCtx, cashbackId: Id<"cashbacks">, purpose: "cashback" | "bonus") {
  const c = await ctx.db.get(cashbackId);
  if (!c) return;
  const now = Date.now();
  if (purpose === "cashback" ? c.cashbackSettledAt : c.bonusSettledAt) return;
  await ctx.db.patch(cashbackId, purpose === "cashback" ? { cashbackSettledAt: now } : { bonusSettledAt: now });
  if (purpose === "cashback" && (c.status === "crediting" || c.status === "scheduled")) {
    await ctx.db.patch(cashbackId, { status: "credited", creditedAt: now, lastError: null });
    await addEvent(ctx, cashbackId, "credited", "Cashback paid on time.");
    await notify(ctx, cashbackId, "cashback.credited");
    return;
  }
  if (c.status !== "late" && c.status !== "failed") return;
  const cashbackDone = purpose === "cashback" || !!c.cashbackSettledAt;
  const bonusDone = purpose === "bonus" || !!c.bonusSettledAt || c.bonus <= 0;
  if (cashbackDone && bonusDone) {
    await ctx.db.patch(cashbackId, { status: "compensated", creditedAt: now, lastError: null });
    await addEvent(ctx, cashbackId, "compensated", c.bonus > 0 ? "Late cashback and bonus paid. No ticket needed." : "Late cashback paid. No ticket needed.");
    await notify(ctx, cashbackId, "cashback.compensated");
  } else {
    await addEvent(ctx, cashbackId, "part_paid", purpose === "cashback" ? "Cashback paid after the deadline. The late bonus is still on its way." : "Late bonus paid. The cashback is still on its way.");
  }
}

async function byRefund(ctx: MutationCtx, paymentId: string, refundId: string) {
  const c = await ctx.db.query("cashbacks").withIndex("by_payment", (q) => q.eq("paymentId", paymentId)).unique();
  if (!c) return null;
  if (c.bonusRefundId === refundId) return { c, purpose: "bonus" as const };
  if (c.cashbackRefundId === refundId || c.refundIds.includes(refundId)) return { c, purpose: "cashback" as const };
  return null;
}

/**
 * `combined` is for refunds requested by the first version of Clearback, which
 * paid the cashback and the bonus in one refund.
 */
export const refundSettled = internalMutation({
  args: { paymentId: v.string(), refundId: v.string(), combined: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, a) => {
    const hit = await byRefund(ctx, a.paymentId, a.refundId);
    if (!hit) return null;
    await settleRefund(ctx, hit.c._id, hit.purpose);
    if (a.combined) await settleRefund(ctx, hit.c._id, "bonus");
    return null;
  },
});

export const refundFailed = internalMutation({
  args: { paymentId: v.string(), refundId: v.string(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, a) => {
    const hit = await byRefund(ctx, a.paymentId, a.refundId);
    if (!hit) return null;
    const { c, purpose } = hit;
    if (purpose === "cashback" ? c.cashbackSettledAt : c.bonusSettledAt) return null;
    await ctx.db.patch(c._id, {
      refundIds: c.refundIds.filter((r) => r !== a.refundId),
      ...(purpose === "cashback" ? { cashbackRefundId: null } : { bonusRefundId: null }),
    });
    await failAttempt(ctx, c._id, purpose, `Refund ${a.refundId} failed: ${a.reason}`, true);
    return null;
  },
});

/** Sandbox rail: mark money as moved without calling Razorpay. */
export const sandboxSettle = internalMutation({
  args: { cashbackId: v.id("cashbacks"), purpose: vPurpose },
  returns: v.null(),
  handler: async (ctx, { cashbackId, purpose }) => {
    await settleRefund(ctx, cashbackId, purpose);
    return null;
  },
});

/** Sandbox rail: the payout ran but the "bank" never confirmed it. */
export const sandboxDelay = internalMutation({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.null(),
  handler: async (ctx, { cashbackId }) => {
    const c = await ctx.db.get(cashbackId);
    if (c?.status !== "crediting") return null;
    await ctx.db.patch(cashbackId, { status: "scheduled" });
    await addEvent(ctx, cashbackId, "bank_delay", "Sandbox: the bank didn't confirm the credit. Clearback will compensate at the deadline.");
    return null;
  },
});

const MAX_FAILURES = 10;

/**
 * A refund attempt didn't work. Retries hourly at first, then more slowly, and
 * gives up to a person after MAX_FAILURES. `definite` means Razorpay refused, so
 * the next try needs a new idempotency key; otherwise the same key is kept.
 */
async function failAttempt(ctx: MutationCtx, cashbackId: Id<"cashbacks">, purpose: "cashback" | "bonus", message: string, definite: boolean) {
  const c = await ctx.db.get(cashbackId);
  if (!c) return;
  const failures = (c.failures ?? 0) + 1;
  const attempt = !definite ? {} : purpose === "cashback" ? { cashbackAttempt: (c.cashbackAttempt ?? 1) + 1 } : { bonusAttempt: (c.bonusAttempt ?? 1) + 1 };
  // Before the deadline the deadline check takes over, so only give up once late.
  const giveUp = failures >= MAX_FAILURES && c.status === "late";
  await ctx.db.patch(cashbackId, { ...attempt, failures, lastError: message, status: giveUp ? "failed" : c.status === "crediting" ? "scheduled" : c.status });
  await addEvent(ctx, cashbackId, "refund_failed", giveUp ? `${message}. Stopped after ${failures} tries: retry it from the dashboard.` : `${message}. Trying again automatically.`);
  if (giveUp) {
    await notify(ctx, cashbackId, "cashback.failed");
    return;
  }
  const wait = Math.min(24, 2 ** Math.max(0, failures - 3)) * HOUR;
  if (c.status !== "late" && c.creditBy !== null && Date.now() + wait >= c.creditBy) return;
  await ctx.scheduler.runAfter(wait, purpose === "cashback" ? internal.payouts.payout : internal.payouts.compensate, { cashbackId });
}

export const recordError = internalMutation({
  args: { cashbackId: v.id("cashbacks"), purpose: vPurpose, message: v.string(), definite: v.boolean() },
  returns: v.null(),
  handler: async (ctx, a) => {
    await failAttempt(ctx, a.cashbackId, a.purpose, a.message, a.definite);
    return null;
  },
});

/** Pay whatever is still owed, now. Used by "Retry now" in the dashboard. */
export async function retryNow(ctx: MutationCtx, c: Doc<"cashbacks">) {
  const status = c.status === "failed" ? "late" : c.status;
  await ctx.db.patch(c._id, { status, failures: 0, lastError: null });
  await addEvent(ctx, c._id, "retry", "Retried from the dashboard.");
  if (!c.cashbackRefundId && !c.cashbackSettledAt) await ctx.scheduler.runAfter(0, internal.payouts.payout, { cashbackId: c._id });
  if (status === "late" && c.bonus > 0 && !c.bonusRefundId && !c.bonusSettledAt) await ctx.scheduler.runAfter(0, internal.payouts.compensate, { cashbackId: c._id });
}

/**
 * The store refunded some or all of the order itself. Cashback that hasn't been
 * sent yet is recalculated on what the shopper kept; money already sent stays.
 */
export const storeRefunded = internalMutation({
  args: { paymentId: v.string(), refunds: v.array(v.object({ id: v.string(), amount: v.number() })) },
  returns: v.null(),
  handler: async (ctx, { paymentId, refunds }) => {
    const c = await ctx.db.query("cashbacks").withIndex("by_payment", (q) => q.eq("paymentId", paymentId)).unique();
    if (!c) return null;
    const known = c.storeRefunds ?? [];
    const fresh = refunds.filter((r) => !known.some((k) => k.id === r.id) && !c.refundIds.includes(r.id));
    if (!fresh.length) return null;
    const all = [...known, ...fresh];
    const returned = all.reduce((s, r) => s + r.amount, 0);
    await ctx.db.patch(c._id, { storeRefunds: all });
    const what = `The store refunded ${rupees(fresh.reduce((s, r) => s + r.amount, 0))} of this order`;
    const terms = await termsOf(ctx, c);
    const unsent = c.kind === "cashback" && ["scheduled", "crediting", "late", "failed"].includes(c.status) && !c.cashbackRefundId && !c.cashbackSettledAt;
    if (!unsent || !terms) {
      const paid = c.status === "credited" || c.status === "compensated" || c.status === "crediting";
      if (paid) await ctx.db.patch(c._id, { flag: `${what} after the ${c.kind === "instant" ? "discount was given" : "cashback was sent"}.` });
      await addEvent(ctx, c._id, "store_refund", `${what}.${paid ? " Nothing is taken back from the shopper." : ""}`);
      return null;
    }
    const next = amountAfterReturn(terms, c.orderAmount, returned, c.amount);
    await release(ctx, c.offerId, c.amount - next);
    if (next === 0) {
      await ctx.db.patch(c._id, { status: "reversed", amount: 0, bonus: 0, lastError: null });
      if (c.customerRef) await changeUses(ctx, c.offerId, c.customerRef, -1);
      await addEvent(ctx, c._id, "reversed", `${what}, so the rest no longer earns cashback.`);
      await notify(ctx, c._id, "cashback.reversed");
    } else if (next !== c.amount) {
      await ctx.db.patch(c._id, { amount: next });
      await addEvent(ctx, c._id, "adjusted", `${what}. Cashback on what was kept is ${rupees(next)}.`);
      await notify(ctx, c._id, "cashback.adjusted");
    } else {
      await addEvent(ctx, c._id, "store_refund", `${what}. The cashback doesn't change.`);
    }
    return null;
  },
});

export const cleanup = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const quotes = await ctx.db
      .query("quotes")
      .withIndex("by_status_expiry", (q) => q.eq("status", "open").lt("expiresAt", now - HOUR))
      .take(500);
    for (const q of quotes) await ctx.db.delete(q._id);
    const deliveries = await ctx.db.query("webhookDeliveries").withIndex("by_creation_time", (q) => q.lt("_creationTime", now - 30 * DAY)).take(500);
    for (const d of deliveries) await ctx.db.delete(d._id);
    const invites = await ctx.db.query("invites").withIndex("by_creation_time", (q) => q.lt("_creationTime", now - 30 * DAY)).take(100);
    for (const i of invites) await ctx.db.delete(i._id);
    return null;
  },
});
