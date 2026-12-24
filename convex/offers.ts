import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { audit, requireAccess, shortId } from "./lib/access";
import { offerTitle } from "./lib/engine";
import { vCardType, vMethodType, vOfferStatus } from "./schema";

const vOffer = v.object({
  _id: v.id("offers"),
  _creationTime: v.number(),
  merchantId: v.id("merchants"),
  code: v.string(),
  kind: v.union(v.literal("cashback"), v.literal("instant")),
  valueType: v.union(v.literal("percent"), v.literal("flat")),
  value: v.number(),
  cap: v.number(),
  minOrder: v.number(),
  method: vMethodType,
  issuers: v.array(v.string()),
  cardType: v.union(vCardType, v.null()),
  firstTimeOnly: v.boolean(),
  perCustomerLimit: v.number(),
  budget: v.number(),
  committed: v.number(),
  slaDays: v.number(),
  validFrom: v.number(),
  validTill: v.number(),
  status: vOfferStatus,
});

export const list = query({
  args: {},
  returns: v.array(vOffer),
  handler: async (ctx) => {
    const { merchant: m } = await requireAccess(ctx, "view");
    const live = await ctx.db.query("offers").withIndex("by_merchant_status", (q) => q.eq("merchantId", m._id).eq("status", "live")).take(100);
    const paused = await ctx.db.query("offers").withIndex("by_merchant_status", (q) => q.eq("merchantId", m._id).eq("status", "paused")).take(100);
    return [...live, ...paused].sort((a, b) => b._creationTime - a._creationTime);
  },
});

export const vOfferInput = v.object({
  kind: v.union(v.literal("cashback"), v.literal("instant")),
  valueType: v.union(v.literal("percent"), v.literal("flat")),
  /** Percent, or flat amount in paise. */
  value: v.number(),
  cap: v.number(),
  minOrder: v.number(),
  method: vMethodType,
  issuers: v.array(v.string()),
  cardType: v.union(vCardType, v.null()),
  firstTimeOnly: v.boolean(),
  perCustomerLimit: v.number(),
  budget: v.number(),
  slaDays: v.number(),
  validTill: v.number(),
});

function check(cond: boolean, message: string) {
  if (!cond) throw new ConvexError({ code: "invalid", message });
}

export const save = mutation({
  args: { offerId: v.union(v.id("offers"), v.null()), input: vOfferInput, status: v.union(v.literal("live"), v.literal("paused")) },
  returns: v.id("offers"),
  handler: async (ctx, { offerId, input: i, status }) => {
    const { merchant: m, userId } = await requireAccess(ctx, "offers");
    const int = (n: number) => Number.isFinite(n) && Math.round(n) === n;
    if (i.valueType === "percent") check(i.value > 0 && i.value <= 100, "Percent must be between 0 and 100.");
    else check(int(i.value) && i.value >= 100, "Flat amount must be at least ₹1.");
    check(int(i.cap) && i.cap >= 0, "Max per order must be ₹0 or more.");
    check(int(i.minOrder) && i.minOrder >= 0, "Minimum order must be ₹0 or more.");
    check(int(i.budget) && i.budget >= 100, "Budget must be at least ₹1.");
    check(int(i.perCustomerLimit) && i.perCustomerLimit >= 1 && i.perCustomerLimit <= 100, "Uses per customer must be 1–100.");
    check(i.kind === "instant" || (int(i.slaDays) && i.slaDays >= 1 && i.slaDays <= 90), "Cashback must be credited within 1–90 days.");
    check(i.issuers.length <= 10, "Pick at most 10 banks or providers.");
    check(i.validTill > Date.now(), "Valid-till date must be in the future.");
    if (i.valueType === "flat" && i.minOrder > 0) check(i.value <= i.minOrder, "A flat offer can't be bigger than its minimum order.");
    const clean = {
      ...i,
      cap: i.valueType === "flat" ? 0 : i.cap,
      cardType: i.method === "card" ? i.cardType : null,
      slaDays: i.kind === "instant" ? 0 : i.slaDays,
      issuers: [...new Set(i.issuers.map((s) => s.trim().toUpperCase()).filter(Boolean))],
    };
    if (offerId) {
      const o = await ctx.db.get(offerId);
      if (!o || o.merchantId !== m._id) throw new ConvexError({ code: "not_found", message: "Offer not found." });
      check(clean.budget >= o.committed, "Budget can't be lower than what's already reserved or paid.");
      await ctx.db.patch(offerId, { ...clean, status });
      await audit(ctx, m._id, userId, "offer.edited", `Edited ${offerTitle(clean)} (${o.code}), now ${status}`);
      return offerId;
    }
    const code = shortId("off");
    await audit(ctx, m._id, userId, "offer.created", `Created ${offerTitle(clean)} (${code}), ${status}`);
    return await ctx.db.insert("offers", {
      ...clean,
      merchantId: m._id,
      code,
      committed: 0,
      validFrom: Date.now() - 60_000,
      status,
    });
  },
});

export const setStatus = mutation({
  args: { offerId: v.id("offers"), status: vOfferStatus },
  returns: v.null(),
  handler: async (ctx, { offerId, status }) => {
    const { merchant: m, userId } = await requireAccess(ctx, "offers");
    const o = await ctx.db.get(offerId);
    if (!o || o.merchantId !== m._id) throw new ConvexError({ code: "not_found", message: "Offer not found." });
    if (status === "live") check(o.validTill > Date.now(), "This offer has expired. Edit its valid-till date first.");
    await ctx.db.patch(offerId, { status });
    await audit(ctx, m._id, userId, `offer.${status}`, `${status === "live" ? "Put live" : status === "paused" ? "Paused" : "Archived"}: ${offerTitle(o)} (${o.code})`);
    return null;
  },
});

