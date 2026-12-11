import { action, internalMutation, internalQuery, mutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { randomToken, sha256Hex } from "./lib/crypto";
import { limits } from "./lib/limits";
import { sandboxPay } from "./razorpay";
import { DAY } from "./lib/engine";

export const demoMerchant = internalQuery({
  args: {},
  returns: v.union(v.null(), v.object({ merchantId: v.id("merchants"), publishableKey: v.union(v.string(), v.null()) })),
  handler: async (ctx) => {
    const m = await ctx.db.query("merchants").withIndex("by_isDemo", (q) => q.eq("isDemo", true)).first();
    if (!m) return null;
    const k = await ctx.db
      .query("apiKeys")
      .withIndex("by_merchant_kind", (q) => q.eq("merchantId", m._id).eq("kind", "publishable"))
      .filter((q) => q.eq(q.field("revokedAt"), null))
      .first();
    return { merchantId: m._id, publishableKey: k?.publicValue ?? null };
  },
});

export const createSystemUser = internalMutation({
  args: {},
  returns: v.id("users"),
  handler: async (ctx) => await ctx.db.insert("users", {}),
});

/** Public: the demo store's publishable key, creating the demo store on first use. */
export const bootstrap = action({
  args: {},
  returns: v.object({ publishableKey: v.string() }),
  handler: async (ctx): Promise<{ publishableKey: string }> => {
    const found = await ctx.runQuery(internal.demo.demoMerchant, {});
    if (found?.publishableKey) return { publishableKey: found.publishableKey };
    const ownerId = await ctx.runMutation(internal.demo.createSystemUser, {});
    const pk = `cb_pk_${randomToken(24)}`;
    const sk = `cb_sk_${randomToken(32)}`;
    await ctx.runMutation(internal.merchants.insertMerchant, {
      ownerId,
      name: "Kettle & Kiln Coffee",
      handle: `demo-${randomToken(6).toLowerCase()}`,
      aov: 90000,
      pk,
      pkHash: await sha256Hex(pk),
      skHash: await sha256Hex(sk),
      skDisplay: `cb_sk_…${sk.slice(-4)}`,
      webhookSigningSecret: `whsec_${randomToken(32)}`,
      isDemo: true,
    });
    return { publishableKey: pk };
  },
});

/** Public: simulated payment on the demo store. */
export const pay = action({
  args: { quoteCode: v.string(), simulateBankDelay: v.boolean() },
  returns: v.object({ code: v.string() }),
  handler: async (ctx, a): Promise<{ code: string }> => {
    const ok = await limits.limit(ctx, "demoPay");
    if (!ok.ok) throw new ConvexError({ code: "rate_limited", message: "The demo is busy. Try again in a few seconds." });
    const found = await ctx.runQuery(internal.demo.demoMerchant, {});
    if (!found) throw new ConvexError({ code: "not_found", message: "Demo store isn't set up." });
    return { code: await sandboxPay(ctx, found.merchantId, a.quoteCode, a.simulateBankDelay) };
  },
});

/** Public: fast-forward a demo payment, by its tracking code. */
export const fastForward = mutation({
  args: { code: v.string(), step: v.union(v.literal("payout"), v.literal("deadline")) },
  returns: v.null(),
  handler: async (ctx, { code, step }) => {
    const c = await ctx.db.query("cashbacks").withIndex("by_code", (q) => q.eq("code", code)).unique();
    if (!c) throw new ConvexError({ code: "not_found", message: "Not found." });
    const m = await ctx.db.get(c.merchantId);
    if (!m?.isDemo || c.rail !== "sandbox") throw new ConvexError({ code: "forbidden", message: "Only demo payments can be fast-forwarded here." });
    if (step === "payout") await ctx.scheduler.runAfter(0, internal.payouts.payout, { cashbackId: c._id });
    else await ctx.scheduler.runAfter(0, internal.flow.deadlineCheck, { cashbackId: c._id });
    return null;
  },
});

/** Daily: keep the demo store's offers live and funded. */
export const refresh = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const m = await ctx.db.query("merchants").withIndex("by_isDemo", (q) => q.eq("isDemo", true)).first();
    if (!m) return null;
    const offers = await ctx.db.query("offers").withIndex("by_merchant_status", (q) => q.eq("merchantId", m._id).eq("status", "live")).take(20);
    for (const o of offers) await ctx.db.patch(o._id, { committed: 0, validTill: Date.now() + 90 * DAY });
    return null;
  },
});
