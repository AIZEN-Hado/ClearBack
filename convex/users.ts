import { internalMutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { components } from "./_generated/api";

export const createUser = internalMutation({
  args: {
    method: v.object({ name: v.literal("usernamePasskey"), profile: v.object({}) }),
  },
  returns: v.id("users"),
  handler: async (ctx) => {
    return await ctx.db.insert("users", {});
  },
});

/** Ops only (`npx convex run users:deleteAccount`): removes a user, their stores and everything under them. */
export const deleteAccount = internalMutation({
  args: { userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const merchants = await ctx.db.query("merchants").withIndex("by_owner", (q) => q.eq("ownerId", userId)).collect();
    if (merchants.some((m) => m.isDemo)) throw new Error("Refusing to delete the demo store's owner.");
    for (const m of merchants) {
      for (const c of await ctx.db.query("cashbacks").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).collect()) {
        for (const e of await ctx.db.query("cashbackEvents").withIndex("by_cashback", (q) => q.eq("cashbackId", c._id)).collect()) await ctx.db.delete(e._id);
        if (await ctx.db.get(c.quoteId)) await ctx.db.delete(c.quoteId);
        await ctx.db.delete(c._id);
      }
      for (const o of await ctx.db.query("offers").withIndex("by_merchant_status", (q) => q.eq("merchantId", m._id)).collect()) {
        for (const u of await ctx.db.query("offerUsage").withIndex("by_offer_customer", (q) => q.eq("offerId", o._id)).collect()) await ctx.db.delete(u._id);
        await ctx.db.delete(o._id);
      }
      // Open quotes need no handling here: the hourly cleanupQuotes cron removes them.
      for (const r of await ctx.db.query("apiKeys").withIndex("by_merchant_kind", (q) => q.eq("merchantId", m._id)).collect()) await ctx.db.delete(r._id);
      for (const r of await ctx.db.query("razorpayAccounts").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).collect()) await ctx.db.delete(r._id);
      for (const r of await ctx.db.query("customers").withIndex("by_merchant_ref", (q) => q.eq("merchantId", m._id)).collect()) await ctx.db.delete(r._id);
      for (const r of await ctx.db.query("webhookLogs").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).collect()) await ctx.db.delete(r._id);
      for (const r of await ctx.db.query("webhookDeliveries").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).collect()) await ctx.db.delete(r._id);
      for (const r of await ctx.db.query("members").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).collect()) await ctx.db.delete(r._id);
      for (const r of await ctx.db.query("invites").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).collect()) await ctx.db.delete(r._id);
      for (const r of await ctx.db.query("auditLogs").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).collect()) await ctx.db.delete(r._id);
      await ctx.db.delete(m._id);
    }
    for (const r of await ctx.db.query("members").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) await ctx.db.delete(r._id);
    const sessions = await ctx.runQuery(components.auth.public.listSessions, { userId });
    if (sessions.length) await ctx.runMutation(components.auth.public.revokeSessions, { sessionIds: sessions.map((s) => s.sessionId) });
    await ctx.runMutation(components.authPasskey.registration.deleteUser, { userId });
    await ctx.runMutation(components.authUsername.public.deleteUsername, { userId });
    await ctx.db.delete(userId);
    return null;
  },
});

export const viewer = query({
  args: {},
  returns: v.union(v.null(), v.object({ userId: v.id("users"), username: v.union(v.string(), v.null()) })),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId });
    return { userId, username: username ?? null };
  },
});
