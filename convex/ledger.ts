import { internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { audit, requireAccess } from "./lib/access";
import { apiCashback } from "./lib/records";
import { offerTitle } from "./lib/engine";
import { vCashbackStatus, vEnv, vMethod } from "./schema";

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
  chargeAmount: v.number(),
  capturedAt: v.union(v.number(), v.null()),
  refundIds: v.array(v.string()),
  flag: v.union(v.string(), v.null()),
});

async function titleOf(ctx: QueryCtx, c: Doc<"cashbacks">) {
  if (c.terms) return c.terms.title;
  const o = await ctx.db.get(c.offerId);
  return o ? offerTitle(o) : "Deleted offer";
}

async function row(ctx: QueryCtx, c: Doc<"cashbacks">) {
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
    offerTitle: await titleOf(ctx, c),
    chargeAmount: c.chargeAmount,
    capturedAt: c.capturedAt,
    refundIds: c.refundIds,
    flag: c.flag ?? null,
  };
}

const vPage = v.object({ page: v.array(vRow), isDone: v.boolean(), continueCursor: v.string(), splitCursor: v.optional(v.union(v.string(), v.null())), pageStatus: v.optional(v.union(v.literal("SplitRecommended"), v.literal("SplitRequired"), v.null())) });

export const list = query({
  args: { paginationOpts: paginationOptsValidator, env: vEnv, status: v.optional(vCashbackStatus) },
  returns: vPage,
  handler: async (ctx, { paginationOpts, env, status }) => {
    const { merchant: m } = await requireAccess(ctx, "view");
    const res = status
      ? await ctx.db.query("cashbacks").withIndex("by_merchant_env_status", (q) => q.eq("merchantId", m._id).eq("env", env).eq("status", status)).order("desc").paginate(paginationOpts)
      : await ctx.db.query("cashbacks").withIndex("by_merchant_env", (q) => q.eq("merchantId", m._id).eq("env", env)).order("desc").paginate(paginationOpts);
    return { ...res, page: await Promise.all(res.page.map((c) => row(ctx, c))) };
  },
});

/** Exact match on a cashback, order, payment or customer id. */
export const search = query({
  args: { text: v.string() },
  returns: v.array(vRow),
  handler: async (ctx, args) => {
    const { merchant: m } = await requireAccess(ctx, "view");
    const text = args.text.trim();
    if (!text) return [];
    const one =
      (await ctx.db.query("cashbacks").withIndex("by_code", (q) => q.eq("code", text)).unique()) ??
      (await ctx.db.query("cashbacks").withIndex("by_order", (q) => q.eq("orderId", text)).first()) ??
      (await ctx.db.query("cashbacks").withIndex("by_payment", (q) => q.eq("paymentId", text)).first());
    if (one) return one.merchantId === m._id ? [await row(ctx, one)] : [];
    const theirs = await ctx.db.query("cashbacks").withIndex("by_merchant_customer", (q) => q.eq("merchantId", m._id).eq("customerRef", text)).order("desc").take(50);
    return await Promise.all(theirs.map((c) => row(ctx, c)));
  },
});

/** Rows for a CSV export between two times, oldest first. */
export const exportPage = query({
  args: { paginationOpts: paginationOptsValidator, env: vEnv, from: v.number(), to: v.number() },
  returns: vPage,
  handler: async (ctx, { paginationOpts, env, from, to }) => {
    const { merchant: m } = await requireAccess(ctx, "export");
    const res = await ctx.db
      .query("cashbacks")
      .withIndex("by_merchant_env", (q) => q.eq("merchantId", m._id).eq("env", env).gte("_creationTime", from).lt("_creationTime", to))
      .paginate(paginationOpts);
    return { ...res, page: await Promise.all(res.page.map((c) => row(ctx, c))) };
  },
});

export const recordExport = mutation({
  args: { env: vEnv, from: v.number(), to: v.number(), rows: v.number() },
  returns: v.null(),
  handler: async (ctx, a) => {
    const { merchant, userId } = await requireAccess(ctx, "export");
    const d = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    await audit(ctx, merchant._id, userId, "ledger.exported", `Exported ${a.rows} ${a.env} payments from ${d(a.from)} to ${d(a.to - 1)}`);
    return null;
  },
});

const STATS_LIMIT = 4000;
const DAY_MS = 86400000;

/** Headline numbers for one period. `complete` is false when there were more payments than one query can add up. */
export const stats = query({
  args: { env: vEnv, days: v.union(v.literal(14), v.literal(30), v.literal(90)) },
  returns: v.object({
    payments: v.number(),
    complete: v.boolean(),
    sales: v.number(),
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
  handler: async (ctx, { env, days: span }) => {
    const { merchant: m } = await requireAccess(ctx, "view");
    const now = Date.now();
    const ist = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const from = Date.parse(`${ist(now - (span - 1) * DAY_MS)}T00:00:00+05:30`);
    const found = await ctx.db
      .query("cashbacks")
      .withIndex("by_merchant_env", (q) => q.eq("merchantId", m._id).eq("env", env).gte("_creationTime", from))
      .order("desc")
      .take(STATS_LIMIT + 1);
    const rows = found.slice(0, STATS_LIMIT);
    const real = rows.filter((r) => !["awaiting_payment", "released", "ineligible", "reversed"].includes(r.status));
    const settled = real.filter((r) => r.status === "credited" || r.status === "compensated");
    const days: Record<string, { promised: number; paid: number }> = {};
    for (let i = span - 1; i >= 0; i--) days[ist(now - i * DAY_MS)] = { promised: 0, paid: 0 };
    for (const r of real) {
      const d = days[ist(r._creationTime)];
      if (!d) continue;
      d.promised += r.amount;
      if (r.status === "credited" || r.status === "compensated") d.paid += r.amount + r.bonus;
    }
    return {
      payments: real.length,
      complete: found.length <= STATS_LIMIT,
      sales: real.reduce((s, r) => s + r.chargeAmount, 0),
      promised: real.reduce((s, r) => s + r.amount, 0),
      paid: settled.reduce((s, r) => s + r.amount + r.bonus, 0),
      settled: settled.length,
      onTime: settled.filter((r) => r.status === "credited").length,
      compensated: settled.filter((r) => r.status === "compensated").length,
      bonusPaid: settled.reduce((s, r) => s + r.bonus, 0),
      pending: real.filter((r) => r.status === "scheduled" || r.status === "crediting" || r.status === "late").length,
      needsAttention: rows.filter((r) => r.status === "failed" || r.flag || (r.lastError && ["scheduled", "crediting", "late"].includes(r.status))).length,
      daily: Object.entries(days).map(([day, x]) => ({ day, ...x })),
    };
  },
});

const vEvent = v.object({ _creationTime: v.number(), type: v.string(), message: v.string() });

export const detail = query({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.union(v.null(), v.object({ row: vRow, events: v.array(vEvent), payoutAt: v.union(v.number(), v.null()), simulateBankDelay: v.boolean() })),
  handler: async (ctx, { cashbackId }) => {
    const { merchant: m } = await requireAccess(ctx, "view");
    const c = await ctx.db.get(cashbackId);
    if (!c || c.merchantId !== m._id) return null;
    const events = await ctx.db.query("cashbackEvents").withIndex("by_cashback", (q) => q.eq("cashbackId", c._id)).take(100);
    return {
      row: await row(ctx, c),
      events: events.map((e) => ({ _creationTime: e._creationTime, type: e.type, message: e.message })),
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
    const shown = new Set(["locked", "captured", "credited", "late", "part_paid", "compensated", "credited_late", "bank_delay", "released", "ineligible", "adjusted", "reversed"]);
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
      offerTitle: await titleOf(ctx, c),
      sandbox: c.rail === "sandbox",
      steps: events.filter((e) => shown.has(e.type)).map((e) => ({ _creationTime: e._creationTime, type: e.type, message: e.message })),
    };
  },
});

export const apiGet = internalQuery({
  args: { merchantId: v.id("merchants"), code: v.string() },
  returns: v.any(),
  handler: async (ctx, { merchantId, code }) => {
    const c = await ctx.db.query("cashbacks").withIndex("by_code", (q) => q.eq("code", code)).unique();
    if (!c || c.merchantId !== merchantId) return null;
    return apiCashback(c, await ctx.db.get(c.offerId));
  },
});
