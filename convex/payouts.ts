import { env, internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { decryptSecret } from "./lib/crypto";
import { actualMethod } from "./lib/engine";
import { definitelyRefused, razorpay, RazorpayError } from "./lib/razorpay";
import { vPurpose } from "./schema";

type Creds = { keyId: string; keySecret: string };
type Purpose = "cashback" | "bonus";
type Refund = { id: string; amount: number; status: string; notes?: Record<string, string> | unknown[] };

const HOUR = 60 * 60 * 1000;

const why = (e: unknown) => (e instanceof RazorpayError ? `Razorpay: ${e.message}` : `Couldn't reach Razorpay: ${(e as Error).message}`).replace(/\.$/, "");
const note = (r: Refund, k: string) => (r.notes && !Array.isArray(r.notes) ? (r.notes as Record<string, string>)[k] : undefined);

async function load(ctx: ActionCtx, cashbackId: Id<"cashbacks">): Promise<{ c: Doc<"cashbacks">; creds: Creds | null } | null> {
  const data = await ctx.runQuery(internal.flow.forPayout, { cashbackId });
  if (!data) return null;
  const creds = data.razorpay ? { keyId: data.razorpay.keyId, keySecret: await decryptSecret(env.ENCRYPTION_KEY, data.razorpay.keySecretEnc) } : null;
  return { c: data.cashback as Doc<"cashbacks">, creds };
}

/** Send one refund: the cashback, or the late bonus. Safe to run more than once. */
async function pay(ctx: ActionCtx, cashbackId: Id<"cashbacks">, purpose: Purpose) {
  const first = await load(ctx, cashbackId);
  if (!first) return;
  const { c, creds } = first;
  if (c.rail === "sandbox") {
    const claim = await ctx.runMutation(internal.flow.claimRefund, { cashbackId, purpose });
    if (!claim) return;
    if (c.simulateBankDelay && !claim.late) await ctx.runMutation(internal.flow.sandboxDelay, { cashbackId });
    else await ctx.runMutation(internal.flow.sandboxSettle, { cashbackId, purpose });
    return;
  }
  const fail = (message: string, definite: boolean) => ctx.runMutation(internal.flow.recordError, { cashbackId, purpose, message, definite });
  if (!["scheduled", "crediting", "late"].includes(c.status)) return;
  if (!creds || !c.paymentId) {
    await fail("Razorpay isn't connected for this store, so this can't be paid", false);
    return;
  }

  // Look at what has already been refunded on this payment. It catches returns
  // whose webhook never arrived, and a refund of ours whose reply we never got.
  let refunds: Refund[];
  try {
    refunds = (await razorpay<{ items: Refund[] }>(creds, "GET", `/payments/${c.paymentId}/refunds?count=100`)).items ?? [];
  } catch (e) {
    await fail(why(e), false);
    return;
  }
  const live = refunds.filter((r) => r.status !== "failed");
  const ours = live.find((r) => note(r, "clearback_cashback") === c.code && note(r, "clearback_purpose") === purpose);
  if (ours) {
    await ctx.runMutation(internal.flow.recordRefundRequested, { cashbackId, refundId: ours.id, purpose, amount: ours.amount, processed: ours.status === "processed" });
    return;
  }
  const theirs = live.filter((r) => note(r, "clearback_cashback") === undefined).map((r) => ({ id: r.id, amount: r.amount }));
  if (theirs.length) await ctx.runMutation(internal.flow.storeRefunded, { paymentId: c.paymentId, refunds: theirs });

  const claim = await ctx.runMutation(internal.flow.claimRefund, { cashbackId, purpose });
  if (!claim) return;
  try {
    const refund = await razorpay<Refund>(
      creds,
      "POST",
      `/payments/${c.paymentId}/refund`,
      { amount: claim.amount, speed: "normal", receipt: claim.key.slice(-40), notes: { clearback_cashback: c.code, clearback_purpose: purpose } },
      claim.key,
    );
    await ctx.runMutation(internal.flow.recordRefundRequested, { cashbackId, refundId: refund.id, purpose, amount: claim.amount, processed: refund.status === "processed" });
  } catch (e) {
    await fail(why(e), definitelyRefused(e));
  }
}

/** Pay the cashback as a partial refund on the original payment. */
export const payout = internalAction({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.null(),
  handler: async (ctx, { cashbackId }) => {
    await pay(ctx, cashbackId, "cashback");
    return null;
  },
});

/** Pay the late bonus as its own refund. */
export const compensate = internalAction({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.null(),
  handler: async (ctx, { cashbackId }) => {
    await pay(ctx, cashbackId, "bonus");
    return null;
  },
});

/** Ask Razorpay what became of a refund. Returns false if it couldn't be asked. */
async function syncRefund(ctx: ActionCtx, cashbackId: Id<"cashbacks">, purpose: Purpose): Promise<boolean> {
  const found = await load(ctx, cashbackId);
  const refundId = purpose === "cashback" ? found?.c.cashbackRefundId : found?.c.bonusRefundId;
  if (!found?.creds || !found.c.paymentId || !refundId) return false;
  try {
    const r = await razorpay<Refund>(found.creds, "GET", `/refunds/${refundId}`);
    if (r.status === "processed") await ctx.runMutation(internal.flow.refundSettled, { paymentId: found.c.paymentId, refundId });
    else if (r.status === "failed") await ctx.runMutation(internal.flow.refundFailed, { paymentId: found.c.paymentId, refundId, reason: "Razorpay reported it as failed" });
    return true;
  } catch (e) {
    console.error("refund check failed", e);
    return false;
  }
}

/** Backstop for lost refund webhooks: look again until the refund is settled. */
export const checkRefund = internalAction({
  args: { cashbackId: v.id("cashbacks"), purpose: vPurpose },
  returns: v.null(),
  handler: async (ctx, { cashbackId, purpose }) => {
    const open = (c: Doc<"cashbacks">) => (purpose === "cashback" ? c.cashbackRefundId && !c.cashbackSettledAt : c.bonusRefundId && !c.bonusSettledAt);
    const before = await load(ctx, cashbackId);
    if (!before || !open(before.c)) return null;
    await syncRefund(ctx, cashbackId, purpose);
    const after = await load(ctx, cashbackId);
    if (after && open(after.c)) await ctx.scheduler.runAfter(24 * HOUR, internal.payouts.checkRefund, { cashbackId, purpose });
    return null;
  },
});

export const checkBeforeDeadline = internalAction({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.null(),
  handler: async (ctx, { cashbackId }) => {
    await syncRefund(ctx, cashbackId, "cashback");
    await ctx.runMutation(internal.flow.deadlineCheck, { cashbackId, checked: true });
    return null;
  },
});

/** Before an unpaid order's reservation is given back: was it paid after all? */
export const checkOrder = internalAction({
  args: { cashbackId: v.id("cashbacks"), tries: v.number() },
  returns: v.null(),
  handler: async (ctx, { cashbackId, tries }) => {
    const found = await load(ctx, cashbackId);
    if (!found || found.c.status !== "awaiting_payment") return null;
    if (found.creds) {
      try {
        const res = await razorpay<{ items: any[] }>(found.creds, "GET", `/orders/${found.c.orderId}/payments?expand[]=card`);
        const paid = (res.items ?? []).find((p) => p.status === "captured" || p.status === "refunded");
        if (paid) {
          await ctx.runMutation(internal.flow.markCaptured, { cashbackId, paymentId: paid.id, actual: actualMethod(paid) });
          return null;
        }
      } catch (e) {
        if (tries < 5) {
          await ctx.scheduler.runAfter(HOUR / 2, internal.payouts.checkOrder, { cashbackId, tries: tries + 1 });
          return null;
        }
        console.error("order check failed", e);
      }
    }
    await ctx.runMutation(internal.flow.releaseIfUnpaid, { cashbackId, checked: true });
    return null;
  },
});
