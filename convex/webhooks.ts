import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { actionUserId, audit, requireAccess } from "./lib/access";
import { hmacSha256Hex, randomToken } from "./lib/crypto";

const MINUTE = 60 * 1000;
/** Waits between tries. After the last one the delivery is marked failed and can be resent by hand. */
const BACKOFF = [1 * MINUTE, 5 * MINUTE, 30 * MINUTE, 120 * MINUTE, 720 * MINUTE];

export const forDelivery = internalQuery({
  args: { deliveryId: v.id("webhookDeliveries") },
  returns: v.union(v.null(), v.object({ url: v.string(), secret: v.string(), body: v.string(), eventId: v.string() })),
  handler: async (ctx, { deliveryId }) => {
    const d = await ctx.db.get(deliveryId);
    const m = d ? await ctx.db.get(d.merchantId) : null;
    if (!d || d.status === "delivered" || !m?.webhookUrl) return null;
    return { url: m.webhookUrl, secret: m.webhookSigningSecret, body: d.body, eventId: d.eventId };
  },
});

export const deliver = internalAction({
  args: { deliveryId: v.id("webhookDeliveries") },
  returns: v.null(),
  handler: async (ctx, { deliveryId }) => {
    const d = await ctx.runQuery(internal.webhooks.forDelivery, { deliveryId });
    if (!d) return null;
    const t = Math.floor(Date.now() / 1000);
    const sig = await hmacSha256Hex(d.secret, `${t}.${d.body}`);
    let ok = false;
    let result: string;
    try {
      const res = await fetch(d.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Clearback-Signature": `t=${t},v1=${sig}`, "Clearback-Event-Id": d.eventId },
        body: d.body,
        // A redirect could point anywhere, including somewhere the URL check wouldn't allow.
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      ok = res.status >= 200 && res.status < 300;
      result = `HTTP ${res.status}`;
    } catch (e) {
      result = (e as Error).name === "TimeoutError" ? "No reply in 10 seconds" : "Couldn't connect";
    }
    await ctx.runMutation(internal.webhooks.recordAttempt, { deliveryId, ok, result });
    return null;
  },
});

export const recordAttempt = internalMutation({
  args: { deliveryId: v.id("webhookDeliveries"), ok: v.boolean(), result: v.string() },
  returns: v.null(),
  handler: async (ctx, { deliveryId, ok, result }) => {
    const d = await ctx.db.get(deliveryId);
    if (!d || d.status === "delivered") return null;
    const attempts = d.attempts + 1;
    const wait = BACKOFF[attempts - 1];
    const status = ok ? "delivered" : wait === undefined ? "failed" : "pending";
    await ctx.db.patch(deliveryId, { attempts, status, lastResult: result });
    if (status === "pending") await ctx.scheduler.runAfter(wait, internal.webhooks.deliver, { deliveryId });
    return null;
  },
});

export const list = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("webhookDeliveries"),
      _creationTime: v.number(),
      event: v.string(),
      status: v.union(v.literal("pending"), v.literal("delivered"), v.literal("failed")),
      attempts: v.number(),
      lastResult: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    const { merchant } = await requireAccess(ctx, "developers");
    const rows = await ctx.db.query("webhookDeliveries").withIndex("by_merchant", (q) => q.eq("merchantId", merchant._id)).order("desc").take(20);
    return rows.map(({ _id, _creationTime, event, status, attempts, lastResult }) => ({ _id, _creationTime, event, status, attempts, lastResult }));
  },
});

export const resend = mutation({
  args: { deliveryId: v.id("webhookDeliveries") },
  returns: v.null(),
  handler: async (ctx, { deliveryId }) => {
    const { merchant } = await requireAccess(ctx, "developers");
    const d = await ctx.db.get(deliveryId);
    if (!d || d.merchantId !== merchant._id) throw new ConvexError({ code: "not_found", message: "Not found." });
    if (!merchant.webhookUrl) throw new ConvexError({ code: "invalid", message: "Set a webhook URL in Settings first." });
    await ctx.db.patch(deliveryId, { status: "pending", attempts: 0, lastResult: null });
    await ctx.scheduler.runAfter(0, internal.webhooks.deliver, { deliveryId });
    return null;
  },
});

/** Send a `ping` so a merchant can check their endpoint and signature code. */
export const sendTest = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const { merchant } = await requireAccess(ctx, "developers");
    if (!merchant.webhookUrl) throw new ConvexError({ code: "invalid", message: "Set a webhook URL in Settings first." });
    const eventId = `evt_test_${Date.now()}`;
    const body = JSON.stringify({ id: eventId, event: "ping", created_at: Math.floor(Date.now() / 1000), data: { store: merchant.name } });
    const deliveryId = await ctx.db.insert("webhookDeliveries", { merchantId: merchant._id, cashbackId: null, eventId, event: "ping", body, status: "pending", attempts: 0, lastResult: null });
    await ctx.scheduler.runAfter(0, internal.webhooks.deliver, { deliveryId });
    return null;
  },
});

/** Replace the signing secret. Requests sent from now on use the new one. */
export const rollSigningSecret = action({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const userId = await actionUserId(ctx);
    if (userId === null) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
    await ctx.runMutation(internal.webhooks.saveSigningSecret, { secret: `whsec_${randomToken(32)}` });
    return null;
  },
});

export const saveSigningSecret = internalMutation({
  args: { secret: v.string() },
  returns: v.null(),
  handler: async (ctx, { secret }) => {
    const { merchant, userId } = await requireAccess(ctx, "developers");
    await ctx.db.patch(merchant._id, { webhookSigningSecret: secret });
    await audit(ctx, merchant._id, userId, "webhook.secret_rolled", "Replaced the webhook signing secret");
    return null;
  },
});
