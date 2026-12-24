import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";

/**
 * Run once after deploying the version that added `env`:
 *   npx convex run --prod migrations:backfillEnv '{"cursor": null}'
 * Older payments don't show in the dashboard until this has run.
 */
export const backfillEnv = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.object({ updated: v.number(), done: v.boolean() }),
  handler: async (ctx, { cursor }) => {
    const res = await ctx.db.query("cashbacks").paginate({ numItems: 200, cursor });
    let updated = 0;
    for (const c of res.page) {
      if (c.env) continue;
      const acct = c.rail === "razorpay" ? await ctx.db.query("razorpayAccounts").withIndex("by_merchant", (q) => q.eq("merchantId", c.merchantId)).unique() : null;
      await ctx.db.patch(c._id, { env: c.rail === "sandbox" ? "sandbox" : (acct?.mode ?? "test") });
      updated++;
    }
    if (!res.isDone) await ctx.scheduler.runAfter(0, internal.migrations.backfillEnv, { cursor: res.continueCursor });
    return { updated, done: res.isDone };
  },
});
