import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { ActionCtx, QueryCtx, MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { OfferRule } from "./engine";
import { can, type Permission, type Role } from "./roles";

export { can, type Role };

export async function requireUser(ctx: QueryCtx | MutationCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
  return userId;
}

/** The store this user owns or has joined, with their role. A user belongs to one store. */
export async function membershipFor(ctx: QueryCtx | MutationCtx, userId: Id<"users">): Promise<{ merchant: Doc<"merchants">; role: Role } | null> {
  const owned = await ctx.db
    .query("merchants")
    .withIndex("by_owner", (q) => q.eq("ownerId", userId))
    .unique();
  if (owned) return { merchant: owned, role: "owner" };
  const m = await ctx.db
    .query("members")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const merchant = m ? await ctx.db.get(m.merchantId) : null;
  return m && merchant ? { merchant, role: m.role } : null;
}

export async function requireAccess(ctx: QueryCtx | MutationCtx, permission: Permission): Promise<{ merchant: Doc<"merchants">; userId: Id<"users">; role: Role }> {
  const userId = await requireUser(ctx);
  const found = await membershipFor(ctx, userId);
  if (!found) throw new ConvexError({ code: "no_merchant", message: "Finish setting up your business first." });
  if (!can(found.role, permission)) throw new ConvexError({ code: "forbidden", message: "Your role doesn't allow this. Ask the store's owner or an admin." });
  return { ...found, userId };
}

export async function audit(ctx: MutationCtx, merchantId: Id<"merchants">, userId: Id<"users"> | null, action: string, summary: string) {
  await ctx.db.insert("auditLogs", { merchantId, userId, action, summary });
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
