import { internalQuery, query } from "./_generated/server";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { requireMerchant } from "./lib/access";
import { offerTitle } from "./lib/engine";
import { vCashbackStatus, vMethod } from "./schema";

const vRow = v.object({
  _id: v.id("cashbacks"),
  _creationTime: v.number(),
  code: v.string(),
  kind: v.union(v.literal("cashback"), v.literal("instant")),
  status: vCashbackStatus,
  rail: v.union(v.literal("razorpay"), v.literal("sandbox")),
  amount: v.number(),
  bonus: v.number(),
  orderAmount: v.number(),
  method: vMethod,
  customerRef: v.string(),
  orderId: v.string(),
  paymentId: v.union(v.string(), v.null()),
  creditBy: v.union(v.number(), v.null()),
  creditedAt: v.union(v.number(), v.null()),
  lastError: v.union(v.string(), v.null()),
  offerTitle: v.string(),
});

async function row(ctx: { db: any }, c: Doc<"cashbacks">) {
  const o = (await ctx.db.get(c.offerId)) as Doc<"offers"> | null;
  return {
    _id: c._id,
    _creationTime: c._creationTime,
    code: c.code,
    kind: c.kind,
    status: c.status,
    rail: c.rail,
    amount: c.amount,
    bonus: c.bonus,
    orderAmount: c.orderAmount,
    method: c.method,
    customerRef: c.customerRef,
    orderId: c.orderId,
    paymentId: c.paymentId,
    creditBy: c.creditBy,
    creditedAt: c.creditedAt,
    lastError: c.lastError,
    offerTitle: o ? offerTitle(o) : "Deleted offer",
  };
}

export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.object({ page: v.array(vRow), isDone: v.boolean(), continueCursor: v.string(), splitCursor: v.optional(v.union(v.string(), v.null())), pageStatus: v.optional(v.union(v.literal("SplitRecommended"), v.literal("SplitRequired"), v.null())) }),
  handler: async (ctx, { paginationOpts }) => {
    const m = await requireMerchant(ctx);
    const res = await ctx.db.query("cashbacks").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).order("desc").paginate(paginationOpts);
    return { ...res, page: await Promise.all(res.page.map((c) => row(ctx, c))) };
  },
});

/** Headline numbers over the latest 1,000 records. */
export const stats = query({
  args: {},
  returns: v.object({
    sample: v.number(),
    promised: v.number(),
    paid: v.number(),
    settled: v.number(),
    onTime: v.number(),
    compensated: v.number(),
    bonusPaid: v.number(),
    pending: v.number(),
    needsAttention: v.number(),
    daily: v.array(v.object({ day: v.string(), promised: v.number(), paid: v.number() })),
  }),
  handler: async (ctx) => {
    const m = await requireMerchant(ctx);
    const rows = await ctx.db.query("cashbacks").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).order("desc").take(1000);
    const real = rows.filter((r) => r.status !== "awaiting_payment" && r.status !== "released");
    const settled = real.filter((r) => r.status === "credited" || r.status === "compensated");
    const days: Record<string, { promised: number; paid: number }> = {};
    const now = Date.now();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now - i * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      days[d] = { promised: 0, paid: 0 };
    }
    for (const r of real) {
      const d = new Date(r._creationTime).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      if (days[d]) {
        days[d].promised += r.amount;
        if (r.status === "credited" || r.status === "compensated") days[d].paid += r.amount + r.bonus;
      }
    }
    return {
      sample: rows.length,
      promised: real.reduce((s, r) => s + r.amount, 0),
      paid: settled.reduce((s, r) => s + r.amount + r.bonus, 0),
      settled: settled.length,
      onTime: settled.filter((r) => r.status === "credited").length,
      compensated: settled.filter((r) => r.status === "compensated").length,
      bonusPaid: settled.reduce((s, r) => s + r.bonus, 0),
      pending: real.filter((r) => r.status === "scheduled" || r.status === "crediting" || r.status === "late").length,
      needsAttention: real.filter((r) => r.status === "failed").length,
      daily: Object.entries(days).map(([day, x]) => ({ day, ...x })),
    };
  },
});

const vEvent = v.object({ _creationTime: v.number(), type: v.string(), message: v.string() });

export const detail = query({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.union(v.null(), v.object({ row: vRow, events: v.array(vEvent), refundIds: v.array(v.string()), payoutAt: v.union(v.number(), v.null()), simulateBankDelay: v.boolean() })),
  handler: async (ctx, { cashbackId }) => {
    const m = await requireMerchant(ctx);
    const c = await ctx.db.get(cashbackId);
    if (!c || c.merchantId !== m._id) return null;
    const events = await ctx.db.query("cashbackEvents").withIndex("by_cashback", (q) => q.eq("cashbackId", c._id)).take(100);
    return {
      row: await row(ctx, c),
      events: events.map((e) => ({ _creationTime: e._creationTime, type: e.type, message: e.message })),
      refundIds: c.refundIds,
      payoutAt: c.payoutAt,
      simulateBankDelay: c.simulateBankDelay,
    };
  },
});

/** Shopper-facing tracking page. The code is an unguessable random id. */
export const track = query({
  args: { code: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      merchantName: v.string(),
      kind: v.union(v.literal("cashback"), v.literal("instant")),
      status: vCashbackStatus,
      amount: v.number(),
      bonus: v.number(),
      orderAmount: v.number(),
      capturedAt: v.union(v.number(), v.null()),
      creditBy: v.union(v.number(), v.null()),
      creditedAt: v.union(v.number(), v.null()),
      offerTitle: v.string(),
      sandbox: v.boolean(),
      steps: v.array(vEvent),
    }),
  ),
  handler: async (ctx, { code }) => {
    if (!code.startsWith("cb_") || code.length < 20) return null;
    const c = await ctx.db.query("cashbacks").withIndex("by_code", (q) => q.eq("code", code)).unique();
    if (!c) return null;
    const m = await ctx.db.get(c.merchantId);
    const o = await ctx.db.get(c.offerId);
    const shown = new Set(["locked", "captured", "credited", "late", "compensated", "credited_late", "bank_delay", "released"]);
    const events = await ctx.db.query("cashbackEvents").withIndex("by_cashback", (q) => q.eq("cashbackId", c._id)).take(100);
    return {
      merchantName: m?.name ?? "Store",
      kind: c.kind,
      status: c.status,
      amount: c.amount,
      bonus: c.bonus,
      orderAmount: c.orderAmount,
      capturedAt: c.capturedAt,
      creditBy: c.creditBy,
      creditedAt: c.creditedAt,
      offerTitle: o ? offerTitle(o) : "Offer",
      sandbox: c.rail === "sandbox",
      steps: events.filter((e) => shown.has(e.type)).map((e) => ({ _creationTime: e._creationTime, type: e.type, message: e.message })),
    };
  },
});

/** Same shape as GET /v1/cashbacks/:id. */
export function apiCashback(c: Doc<"cashbacks">, o: Doc<"offers"> | null) {
  return {
    id: c.code,
    object: "cashback",
    offer_id: o?.code ?? null,
    type: c.kind,
    status: c.status,
    amount: c.amount,
    late_bonus: c.bonus,
    currency: "INR",
    order_amount: c.orderAmount,
    charge_amount: c.chargeAmount,
    customer_id: c.customerRef || null,
    razorpay_order_id: c.rail === "razorpay" ? c.orderId : null,
    razorpay_payment_id: c.paymentId,
    refund_ids: c.refundIds,
    sandbox: c.rail === "sandbox",
    captured_at: c.capturedAt,
    credit_by: c.creditBy,
    credited_at: c.creditedAt,
    last_error: c.lastError,
  };
}

export const apiGet = internalQuery({
  args: { merchantId: v.id("merchants"), code: v.string() },
  returns: v.any(),
  handler: async (ctx, { merchantId, code }) => {
    const c = await ctx.db.query("cashbacks").withIndex("by_code", (q) => q.eq("code", code)).unique();
    if (!c || c.merchantId !== merchantId) return null;
    return apiCashback(c, await ctx.db.get(c.offerId));
  },
});

export const webhookTarget = internalQuery({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.union(v.null(), v.object({ url: v.union(v.string(), v.null()), secret: v.string(), payload: v.any() })),
  handler: async (ctx, { cashbackId }) => {
    const c = await ctx.db.get(cashbackId);
    if (!c) return null;
    const m = await ctx.db.get(c.merchantId);
    if (!m) return null;
    return { url: m.webhookUrl, secret: m.webhookSigningSecret, payload: apiCashback(c, await ctx.db.get(c.offerId)) };
  },
});
