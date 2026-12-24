import { action, internalMutation, mutation, query } from "./_generated/server";
import { components, internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { audit, membershipFor, requireAccess, requireUser, type Role } from "./lib/access";
import { randomToken, sha256Hex } from "./lib/crypto";
import { DAY } from "./lib/engine";
import { vRole } from "./schema";

const INVITE_TTL = 7 * DAY;

async function username(ctx: QueryCtx, userId: Id<"users"> | null): Promise<string> {
  if (!userId) return "Clearback";
  return (await ctx.runQuery(components.authUsername.public.getUsername, { userId })) ?? "Former member";
}

/** Admins manage finance and viewer roles. Only the owner can add, change or remove admins. */
function checkRank(actor: Role, target: Role) {
  if (target === "admin" && actor !== "owner") throw new ConvexError({ code: "forbidden", message: "Only the owner can manage admins." });
}

export const list = query({
  args: {},
  returns: v.object({
    members: v.array(v.object({ id: v.union(v.id("members"), v.null()), username: v.string(), role: v.union(v.literal("owner"), vRole), you: v.boolean() })),
    invites: v.array(v.object({ id: v.id("invites"), label: v.string(), role: vRole, expiresAt: v.number() })),
  }),
  handler: async (ctx) => {
    const { merchant, userId } = await requireAccess(ctx, "team");
    const rows = await ctx.db.query("members").withIndex("by_merchant", (q) => q.eq("merchantId", merchant._id)).take(200);
    const invites = await ctx.db.query("invites").withIndex("by_merchant", (q) => q.eq("merchantId", merchant._id)).take(200);
    return {
      members: [
        { id: null, username: await username(ctx, merchant.ownerId), role: "owner" as const, you: merchant.ownerId === userId },
        ...(await Promise.all(rows.map(async (r) => ({ id: r._id, username: await username(ctx, r.userId), role: r.role, you: r.userId === userId })))),
      ],
      invites: invites.filter((i) => i.expiresAt > Date.now()).map((i) => ({ id: i._id, label: i.label, role: i.role, expiresAt: i.expiresAt })),
    };
  },
});

/** Returns a one-time token for the invite link. Only its hash is stored. */
export const invite = action({
  args: { label: v.string(), role: vRole },
  returns: v.object({ token: v.string() }),
  handler: async (ctx, { label, role }): Promise<{ token: string }> => {
    const token = randomToken(32);
    await ctx.runMutation(internal.team.insertInvite, { label, role, tokenHash: await sha256Hex(token) });
    return { token };
  },
});

export const insertInvite = internalMutation({
  args: { label: v.string(), role: vRole, tokenHash: v.string() },
  returns: v.null(),
  handler: async (ctx, a) => {
    const { merchant, userId, role } = await requireAccess(ctx, "team");
    checkRank(role, a.role);
    const label = a.label.trim();
    if (label.length < 2 || label.length > 60) throw new ConvexError({ code: "invalid", message: "Say who the invite is for, in 2–60 characters." });
    const open = await ctx.db.query("invites").withIndex("by_merchant", (q) => q.eq("merchantId", merchant._id)).take(50);
    if (open.length >= 50) throw new ConvexError({ code: "invalid", message: "Too many open invites. Cancel some first." });
    await ctx.db.insert("invites", { merchantId: merchant._id, role: a.role, label, tokenHash: a.tokenHash, expiresAt: Date.now() + INVITE_TTL });
    await audit(ctx, merchant._id, userId, "team.invited", `Invited ${label} as ${a.role}`);
    return null;
  },
});

export const cancelInvite = mutation({
  args: { inviteId: v.id("invites") },
  returns: v.null(),
  handler: async (ctx, { inviteId }) => {
    const { merchant, userId, role } = await requireAccess(ctx, "team");
    const i = await ctx.db.get(inviteId);
    if (!i || i.merchantId !== merchant._id) throw new ConvexError({ code: "not_found", message: "Invite not found." });
    checkRank(role, i.role);
    await ctx.db.delete(inviteId);
    await audit(ctx, merchant._id, userId, "team.invite_cancelled", `Cancelled the invite for ${i.label}`);
    return null;
  },
});

/** What an invite link leads to, shown before signing in. */
export const peekInvite = query({
  args: { tokenHash: v.string() },
  returns: v.union(v.null(), v.object({ store: v.string(), role: vRole })),
  handler: async (ctx, { tokenHash }) => {
    const i = await ctx.db.query("invites").withIndex("by_hash", (q) => q.eq("tokenHash", tokenHash)).unique();
    const m = i && i.expiresAt > Date.now() ? await ctx.db.get(i.merchantId) : null;
    return i && m ? { store: m.name, role: i.role } : null;
  },
});

export const accept = action({
  args: { token: v.string() },
  returns: v.null(),
  handler: async (ctx, { token }) => {
    await ctx.runMutation(internal.team.join, { tokenHash: await sha256Hex(token) });
    return null;
  },
});

export const join = internalMutation({
  args: { tokenHash: v.string() },
  returns: v.null(),
  handler: async (ctx, { tokenHash }) => {
    const userId = await requireUser(ctx);
    const i = await ctx.db.query("invites").withIndex("by_hash", (q) => q.eq("tokenHash", tokenHash)).unique();
    if (!i || i.expiresAt < Date.now()) throw new ConvexError({ code: "not_found", message: "This invite has expired or was already used. Ask for a new one." });
    if (await membershipFor(ctx, userId)) throw new ConvexError({ code: "exists", message: "This account already belongs to a store. Sign out and use a new username to join this one." });
    await ctx.db.insert("members", { merchantId: i.merchantId, userId, role: i.role });
    await ctx.db.delete(i._id);
    await audit(ctx, i.merchantId, userId, "team.joined", `Joined as ${i.role} (invited as ${i.label})`);
    return null;
  },
});

export const setRole = mutation({
  args: { memberId: v.id("members"), role: vRole },
  returns: v.null(),
  handler: async (ctx, a) => {
    const { merchant, userId, role } = await requireAccess(ctx, "team");
    const m = await ctx.db.get(a.memberId);
    if (!m || m.merchantId !== merchant._id) throw new ConvexError({ code: "not_found", message: "Member not found." });
    checkRank(role, m.role);
    checkRank(role, a.role);
    if (m.role === a.role) return null;
    await ctx.db.patch(a.memberId, { role: a.role });
    await audit(ctx, merchant._id, userId, "team.role_changed", `Changed ${await username(ctx, m.userId)} from ${m.role} to ${a.role}`);
    return null;
  },
});

export const remove = mutation({
  args: { memberId: v.id("members") },
  returns: v.null(),
  handler: async (ctx, { memberId }) => {
    const { merchant, userId, role } = await requireAccess(ctx, "team");
    const m = await ctx.db.get(memberId);
    if (!m || m.merchantId !== merchant._id) throw new ConvexError({ code: "not_found", message: "Member not found." });
    if (m.userId !== userId) checkRank(role, m.role);
    await ctx.db.delete(memberId);
    await audit(ctx, merchant._id, userId, "team.removed", `Removed ${await username(ctx, m.userId)}`);
    return null;
  },
});

/** The activity log, newest first. */
export const activity = query({
  args: {},
  returns: v.array(v.object({ _id: v.id("auditLogs"), _creationTime: v.number(), who: v.string(), action: v.string(), summary: v.string() })),
  handler: async (ctx) => {
    const { merchant } = await requireAccess(ctx, "team");
    const rows = await ctx.db.query("auditLogs").withIndex("by_merchant", (q) => q.eq("merchantId", merchant._id)).order("desc").take(100);
    const names = new Map<string, string>();
    for (const r of rows) if (!names.has(String(r.userId))) names.set(String(r.userId), await username(ctx, r.userId));
    return rows.map((r) => ({ _id: r._id, _creationTime: r._creationTime, who: names.get(String(r.userId))!, action: r.action, summary: r.summary }));
  },
});
