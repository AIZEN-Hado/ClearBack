import { action, mutation, query, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireMerchant, actionUserId } from "./lib/access";
import { createOrder, sandboxPay, verifyPayment } from "./razorpay";

async function merchantIdOf(ctx: ActionCtx): Promise<Id<"merchants">> {
  const userId = await actionUserId(ctx);
  if (userId === null) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
  const id = await ctx.runQuery(internal.merchants.ownerMerchantId, { ownerId: userId });
  if (!id) throw new ConvexError({ code: "no_merchant", message: "Finish setting up your business first." });
  return id;
}

/** Test checkout: simulated payment, no money moves. */
export const testPay = action({
  args: { quoteCode: v.string(), simulateBankDelay: v.boolean() },
  returns: v.object({ code: v.string() }),
  handler: async (ctx, a): Promise<{ code: string }> => {
    const merchantId = await merchantIdOf(ctx);
    return { code: await sandboxPay(ctx, merchantId, a.quoteCode, a.simulateBankDelay) };
  },
});

/** Test checkout through real Razorpay Checkout (test or live keys). */
export const testCreateOrder = action({
  args: { quoteCode: v.string() },
  returns: v.object({ orderId: v.string(), keyId: v.string(), amount: v.number(), cashbackId: v.string() }),
  handler: async (ctx, a): Promise<{ orderId: string; keyId: string; amount: number; cashbackId: string }> => {
    const merchantId = await merchantIdOf(ctx);
    const o = await createOrder(ctx, merchantId, a.quoteCode, null);
    return { orderId: o.orderId, keyId: o.keyId, amount: o.amount, cashbackId: o.cashback.id };
  },
});

export const testVerify = action({
  args: { orderId: v.string(), paymentId: v.string(), signature: v.string() },
  returns: v.object({ code: v.string() }),
  handler: async (ctx, a): Promise<{ code: string }> => {
    const merchantId = await merchantIdOf(ctx);
    return { code: await verifyPayment(ctx, merchantId, a.orderId, a.paymentId, a.signature) };
  },
});

/** Sandbox only: run the next scheduled step now instead of waiting days. */
export const fastForward = mutation({
  args: { cashbackId: v.id("cashbacks"), step: v.union(v.literal("payout"), v.literal("deadline")) },
  returns: v.null(),
  handler: async (ctx, { cashbackId, step }) => {
    const m = await requireMerchant(ctx);
    const c = await ctx.db.get(cashbackId);
    if (!c || c.merchantId !== m._id) throw new ConvexError({ code: "not_found", message: "Not found." });
    if (c.rail !== "sandbox") throw new ConvexError({ code: "not_sandbox", message: "Only sandbox payments can be fast-forwarded." });
    if (step === "payout") await ctx.scheduler.runAfter(0, internal.payouts.payout, { cashbackId });
    else await ctx.scheduler.runAfter(0, internal.flow.deadlineCheck, { cashbackId });
    return null;
  },
});

export const webhookLogs = query({
  args: {},
  returns: v.array(v.object({ _creationTime: v.number(), event: v.string(), ok: v.boolean(), note: v.string() })),
  handler: async (ctx) => {
    const m = await requireMerchant(ctx);
    const rows = await ctx.db.query("webhookLogs").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).order("desc").take(20);
    return rows.map((r) => ({ _creationTime: r._creationTime, event: r.event, ok: r.ok, note: r.note }));
  },
});
