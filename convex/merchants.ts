import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { actionUserId, audit, can, membershipFor, requireAccess, shortId } from "./lib/access";
import { safeWebhookUrl } from "./lib/urls";
import { randomToken, sha256Hex } from "./lib/crypto";
import { DAY } from "./lib/engine";
import type { Id } from "./_generated/dataModel";
import { vRole } from "./schema";

const vMerchantView = v.object({
  _id: v.id("merchants"),
  name: v.string(),
  handle: v.string(),
  aov: v.number(),
  lateBonus: v.number(),
  payoutDelayHours: v.number(),
  webhookUrl: v.union(v.string(), v.null()),
  /** Only for roles that manage the integration. */
  webhookSigningSecret: v.union(v.string(), v.null()),
  role: v.union(v.literal("owner"), vRole),
  publishableKey: v.union(v.string(), v.null()),
  secretKeyDisplay: v.union(v.string(), v.null()),
  razorpay: v.union(
    v.null(),
    v.object({ keyId: v.string(), mode: v.union(v.literal("test"), v.literal("live")), verifiedAt: v.number(), lastWebhookAt: v.union(v.number(), v.null()) }),
  ),
});

/** The signed-in user's business and their role in it, or null if they haven't onboarded. */
export const current = query({
  args: {},
  returns: v.union(v.null(), vMerchantView),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const found = await membershipFor(ctx, userId);
    if (!found) return null;
    const { merchant: m, role } = found;
    const pk = await ctx.db
      .query("apiKeys")
      .withIndex("by_merchant_kind", (q) => q.eq("merchantId", m._id).eq("kind", "publishable"))
      .filter((q) => q.eq(q.field("revokedAt"), null))
      .first();
    const sk = await ctx.db
      .query("apiKeys")
      .withIndex("by_merchant_kind", (q) => q.eq("merchantId", m._id).eq("kind", "secret"))
      .filter((q) => q.eq(q.field("revokedAt"), null))
      .first();
    const rzp = await ctx.db.query("razorpayAccounts").withIndex("by_merchant", (q) => q.eq("merchantId", m._id)).unique();
    return {
      _id: m._id,
      name: m.name,
      handle: m.handle,
      aov: m.aov,
      lateBonus: m.lateBonus,
      payoutDelayHours: m.payoutDelayHours,
      webhookUrl: m.webhookUrl,
      webhookSigningSecret: can(role, "developers") ? m.webhookSigningSecret : null,
      role,
      publishableKey: pk?.publicValue ?? null,
      secretKeyDisplay: sk?.display ?? null,
      razorpay: rzp ? { keyId: rzp.keyId, mode: rzp.mode, verifiedAt: rzp.verifiedAt, lastWebhookAt: rzp.lastWebhookAt } : null,
    };
  },
});

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "store"
  );
}

/**
 * Create the business for the signed-in user, with its API keys and two
 * paused starter offers. Returns the secret key once; it's never shown again.
 */
export const onboard = action({
  args: { name: v.string(), aovRupees: v.number() },
  returns: v.object({ secretKey: v.string() }),
  handler: async (ctx, args): Promise<{ secretKey: string }> => {
    const userId = await actionUserId(ctx);
    if (userId === null) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
    const name = args.name.trim();
    if (name.length < 2 || name.length > 60) throw new ConvexError({ code: "invalid", message: "Business name must be 2–60 characters." });
    if (!(args.aovRupees >= 10 && args.aovRupees <= 10_000_000)) throw new ConvexError({ code: "invalid", message: "Enter an average order value between ₹10 and ₹1,00,00,000." });
    const pk = `cb_pk_${randomToken(24)}`;
    const sk = `cb_sk_${randomToken(32)}`;
    await ctx.runMutation(internal.merchants.insertMerchant, {
      ownerId: userId,
      name,
      handle: `${slugify(name)}-${randomToken(5).toLowerCase()}`,
      aov: Math.round(args.aovRupees * 100),
      pk,
      pkHash: await sha256Hex(pk),
      skHash: await sha256Hex(sk),
      skDisplay: `cb_sk_…${sk.slice(-4)}`,
      webhookSigningSecret: `whsec_${randomToken(32)}`,
      isDemo: false,
    });
    return { secretKey: sk };
  },
});

export const insertMerchant = internalMutation({
  args: {
    ownerId: v.id("users"),
    name: v.string(),
    handle: v.string(),
    aov: v.number(),
    pk: v.string(),
    pkHash: v.string(),
    skHash: v.string(),
    skDisplay: v.string(),
    webhookSigningSecret: v.string(),
    isDemo: v.boolean(),
  },
  returns: v.id("merchants"),
  handler: async (ctx, a) => {
    if (await membershipFor(ctx, a.ownerId)) throw new ConvexError({ code: "exists", message: "You already belong to a store." });
    const merchantId = await ctx.db.insert("merchants", {
      ownerId: a.ownerId,
      name: a.name,
      handle: a.handle,
      aov: a.aov,
      lateBonus: 2500,
      payoutDelayHours: 0,
      webhookUrl: null,
      webhookSigningSecret: a.webhookSigningSecret,
      isDemo: a.isDemo,
    });
    await ctx.db.insert("apiKeys", { merchantId, kind: "publishable", display: `${a.pk.slice(0, 10)}…${a.pk.slice(-4)}`, publicValue: a.pk, hash: a.pkHash, revokedAt: null, lastUsedAt: null });
    await ctx.db.insert("apiKeys", { merchantId, kind: "secret", display: a.skDisplay, publicValue: null, hash: a.skHash, revokedAt: null, lastUsedAt: null });
    await seedStarterOffers(ctx, merchantId, a.isDemo ? "live" : "paused");
    return merchantId;
  },
});

async function seedStarterOffers(
  ctx: { db: import("./_generated/server").MutationCtx["db"] },
  merchantId: Id<"merchants">,
  status: "live" | "paused",
) {
  const now = Date.now();
  const till = now + 90 * DAY;
  const base = { merchantId, committed: 0, validFrom: now, validTill: till, status, firstTimeOnly: false, perCustomerLimit: 1 } as const;
  await ctx.db.insert("offers", { ...base, code: shortId("off"), kind: "cashback", valueType: "percent", value: 10, cap: 15000, minOrder: 50000, method: "card", issuers: ["HDFC"], cardType: "credit", budget: 20000000, slaDays: 3 });
  await ctx.db.insert("offers", { ...base, code: shortId("off"), kind: "cashback", valueType: "flat", value: 5000, cap: 0, minOrder: 29900, method: "upi", issuers: [], cardType: null, firstTimeOnly: true, budget: 10000000, slaDays: 1 });
  await ctx.db.insert("offers", { ...base, code: shortId("off"), kind: "instant", valueType: "percent", value: 5, cap: 10000, minOrder: 100000, method: "card", issuers: ["ICICI"], cardType: "debit", perCustomerLimit: 3, budget: 8000000, slaDays: 0 });
}

export const updateSettings = mutation({
  args: {
    name: v.string(),
    aovRupees: v.number(),
    lateBonusRupees: v.number(),
    payoutDelayHours: v.number(),
    webhookUrl: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, a) => {
    const { merchant: m, userId } = await requireAccess(ctx, "settings");
    const name = a.name.trim();
    if (name.length < 2 || name.length > 60) throw new ConvexError({ code: "invalid", message: "Business name must be 2–60 characters." });
    if (!(a.aovRupees >= 10)) throw new ConvexError({ code: "invalid", message: "Average order value must be at least ₹10." });
    if (!(a.lateBonusRupees >= 0 && a.lateBonusRupees <= 10000)) throw new ConvexError({ code: "invalid", message: "Late bonus must be between ₹0 and ₹10,000." });
    if (!(a.payoutDelayHours >= 0 && a.payoutDelayHours <= 24 * 30)) throw new ConvexError({ code: "invalid", message: "Payout delay must be between 0 and 720 hours." });
    const url = a.webhookUrl?.trim() || null;
    if (url && !safeWebhookUrl(url)) throw new ConvexError({ code: "invalid", message: "Webhook URL must be a public https:// address." });
    await ctx.db.patch(m._id, {
      name,
      aov: Math.round(a.aovRupees * 100),
      lateBonus: Math.round(a.lateBonusRupees * 100),
      payoutDelayHours: Math.round(a.payoutDelayHours),
      webhookUrl: url,
    });
    const changed = [
      name !== m.name && "name",
      Math.round(a.aovRupees * 100) !== m.aov && "average order value",
      Math.round(a.lateBonusRupees * 100) !== m.lateBonus && `late bonus to ₹${a.lateBonusRupees}`,
      Math.round(a.payoutDelayHours) !== m.payoutDelayHours && `payout delay to ${a.payoutDelayHours} h`,
      url !== m.webhookUrl && "webhook URL",
    ].filter(Boolean);
    if (changed.length) await audit(ctx, m._id, userId, "settings.updated", `Changed ${changed.join(", ")}`);
    return null;
  },
});

/** Replace the secret key. Returns the new key once. */
export const rollSecretKey = action({
  args: {},
  returns: v.object({ secretKey: v.string() }),
  handler: async (ctx): Promise<{ secretKey: string }> => {
    const userId = await actionUserId(ctx);
    if (userId === null) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
    const sk = `cb_sk_${randomToken(32)}`;
    await ctx.runMutation(internal.merchants.replaceSecretKey, { hash: await sha256Hex(sk), display: `cb_sk_…${sk.slice(-4)}` });
    return { secretKey: sk };
  },
});

export const replaceSecretKey = internalMutation({
  args: { hash: v.string(), display: v.string() },
  returns: v.null(),
  handler: async (ctx, a) => {
    const { merchant: m, userId } = await requireAccess(ctx, "developers");
    const old = await ctx.db
      .query("apiKeys")
      .withIndex("by_merchant_kind", (q) => q.eq("merchantId", m._id).eq("kind", "secret"))
      .filter((q) => q.eq(q.field("revokedAt"), null))
      .collect();
    for (const k of old) await ctx.db.patch(k._id, { revokedAt: Date.now() });
    await ctx.db.insert("apiKeys", { merchantId: m._id, kind: "secret", display: a.display, publicValue: null, hash: a.hash, revokedAt: null, lastUsedAt: null });
    await audit(ctx, m._id, userId, "api_key.rolled", `Replaced the secret API key (now ${a.display})`);
    return null;
  },
});

/** Resolve an API key (by its hash) to a merchant. */
export const resolveKey = internalQuery({
  args: { hash: v.string() },
  returns: v.union(v.null(), v.object({ merchantId: v.id("merchants"), kind: v.union(v.literal("publishable"), v.literal("secret")) })),
  handler: async (ctx, { hash }) => {
    const k = await ctx.db.query("apiKeys").withIndex("by_hash", (q) => q.eq("hash", hash)).unique();
    if (!k || k.revokedAt !== null) return null;
    return { merchantId: k.merchantId, kind: k.kind };
  },
});

export const byHandle = internalQuery({
  args: { handle: v.string() },
  returns: v.union(v.null(), v.id("merchants")),
  handler: async (ctx, { handle }) => {
    const m = await ctx.db.query("merchants").withIndex("by_handle", (q) => q.eq("handle", handle)).unique();
    return m?._id ?? null;
  },
});

const vPermission = v.union(v.literal("test"), v.literal("developers"));

/** For actions: the user's store, if their role allows `permission`. */
export const storeFor = internalQuery({
  args: { userId: v.id("users"), permission: vPermission },
  returns: v.union(v.null(), v.id("merchants")),
  handler: async (ctx, { userId, permission }) => {
    const found = await membershipFor(ctx, userId);
    if (!found) return null;
    if (!can(found.role, permission)) throw new ConvexError({ code: "forbidden", message: "Your role doesn't allow this. Ask the store's owner or an admin." });
    return found.merchant._id;
  },
});
