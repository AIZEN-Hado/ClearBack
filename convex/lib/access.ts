import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { ActionCtx, QueryCtx, MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { OfferRule } from "./engine";

export async function requireUser(ctx: QueryCtx | MutationCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
  return userId;
}

export async function merchantFor(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return await ctx.db
    .query("merchants")
    .withIndex("by_owner", (q) => q.eq("ownerId", userId))
    .unique();
}

export async function requireMerchant(ctx: QueryCtx | MutationCtx): Promise<Doc<"merchants">> {
  const userId = await requireUser(ctx);
  const m = await merchantFor(ctx, userId);
  if (!m) throw new ConvexError({ code: "no_merchant", message: "Finish setting up your business first." });
  return m;
}

export function toRule(o: Doc<"offers">): OfferRule {
  return {
    code: o.code,
    kind: o.kind,
    valueType: o.valueType,
    value: o.value,
    cap: o.cap,
    minOrder: o.minOrder,
    method: o.method,
    issuers: o.issuers,
    cardType: o.cardType,
    firstTimeOnly: o.firstTimeOnly,
    perCustomerLimit: o.perCustomerLimit,
    budget: o.budget,
    committed: o.committed,
    slaDays: o.slaDays,
    validFrom: o.validFrom,
    validTill: o.validTill,
    status: o.status,
  };
}

/** Non-secret short id for records created inside mutations. */
export function shortId(prefix: string): string {
  let s = "";
  const a = "abcdefghijkmnopqrstuvwxyz23456789";
  for (let i = 0; i < 10; i++) s += a[Math.floor(Math.random() * a.length)];
  return `${prefix}_${s}`;
}

/** getAuthUserId for actions (its types only accept query/mutation ctx today). */
export async function actionUserId(ctx: ActionCtx): Promise<Id<"users"> | null> {
  return (await getAuthUserId(ctx as any)) as Id<"users"> | null;
}
