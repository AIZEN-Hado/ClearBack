import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { env } from "./_generated/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { decryptSecret, hmacSha256Hex } from "./lib/crypto";
import { razorpay, RazorpayError } from "./lib/razorpay";

const RETRY = 60 * 60 * 1000;

async function creds(r: { keyId: string; keySecretEnc: string }) {
  return { keyId: r.keyId, keySecret: await decryptSecret(env.ENCRYPTION_KEY, r.keySecretEnc) };
}

/** Pay the cashback as a partial refund on the original payment. */
export const payout = internalAction({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.null(),
  handler: async (ctx, { cashbackId }) => {
    const data = await ctx.runQuery(internal.flow.forPayout, { cashbackId });
    if (!data) return null;
    const c = data.cashback as Doc<"cashbacks">;
    if (c.status !== "scheduled") return null;
    if (c.rail === "sandbox") {
      if (c.simulateBankDelay) {
        await ctx.runMutation(internal.flow.addEventInternal, { cashbackId, type: "bank_delay", message: "Sandbox: the bank didn't confirm the credit. Clearback will compensate at the deadline." });
        return null;
      }
      await ctx.runMutation(internal.flow.sandboxSettle, { cashbackId, purpose: "cashback" });
      return null;
    }
    if (!data.razorpay || !c.paymentId) {
      await ctx.runMutation(internal.flow.recordError, { cashbackId, message: "Razorpay isn't connected for this store, so the cashback can't be paid.", retryInMs: retryWindow(c), job: "payout" });
      return null;
    }
    try {
      const refund = await razorpay<{ id: string; status: string }>(await creds(data.razorpay), "POST", `/payments/${c.paymentId}/refund`, {
        amount: c.amount,
        speed: "normal",
        receipt: c.code.slice(0, 40),
        notes: { clearback_cashback: c.code, clearback_purpose: "cashback" },
      });
      await ctx.runMutation(internal.flow.recordRefundRequested, { cashbackId, refundId: refund.id, purpose: "cashback", amount: c.amount, processed: refund.status === "processed" });
    } catch (e) {
      const msg = e instanceof RazorpayError ? `Razorpay: ${e.message}` : `Couldn't reach Razorpay: ${(e as Error).message}`;
      await ctx.runMutation(internal.flow.recordError, { cashbackId, message: msg, retryInMs: retryWindow(c), job: "payout" });
    }
    return null;
  },
});

function retryWindow(c: Doc<"cashbacks">): number | null {
  // Retry hourly until the deadline; the deadline check takes over after that.
  return c.creditBy !== null && Date.now() + RETRY < c.creditBy ? RETRY : null;
}

/** After a missed deadline: pay whatever is still owed plus the late bonus. */
export const compensate = internalAction({
  args: { cashbackId: v.id("cashbacks") },
  returns: v.null(),
  handler: async (ctx, { cashbackId }) => {
    const data = await ctx.runQuery(internal.flow.forPayout, { cashbackId });
    if (!data) return null;
    const c = data.cashback as Doc<"cashbacks">;
    if (c.status !== "late") return null;
    if (c.rail === "sandbox") {
      await ctx.runMutation(internal.flow.sandboxSettle, { cashbackId, purpose: "compensation" });
      return null;
    }
    // If a cashback refund is already in flight, only the bonus is still owed.
    const owed = (c.refundIds.length === 0 ? c.amount : 0) + c.bonus;
    const due = Math.min(owed, c.chargeAmount);
    if (!data.razorpay || !c.paymentId || due <= 0) {
      await ctx.runMutation(internal.flow.recordError, { cashbackId, message: "Couldn't pay compensation: Razorpay isn't connected for this store.", retryInMs: null, job: "compensate" });
      return null;
    }
    try {
      const refund = await razorpay<{ id: string; status: string }>(await creds(data.razorpay), "POST", `/payments/${c.paymentId}/refund`, {
        amount: due,
        speed: "optimum",
        receipt: `${c.code}-late`.slice(0, 40),
        notes: { clearback_cashback: c.code, clearback_purpose: "compensation" },
      });
      await ctx.runMutation(internal.flow.recordRefundRequested, { cashbackId, refundId: refund.id, purpose: "compensation", amount: due, processed: refund.status === "processed" });
    } catch (e) {
      const msg = e instanceof RazorpayError ? `Razorpay: ${e.message}` : `Couldn't reach Razorpay: ${(e as Error).message}`;
      await ctx.runMutation(internal.flow.recordError, { cashbackId, message: msg, retryInMs: RETRY, job: "compensate" });
    }
    return null;
  },
});

/** POST a signed status update to the merchant's webhook URL, if set. */
export const notifyMerchant = internalAction({
  args: { cashbackId: v.id("cashbacks"), event: v.string() },
  returns: v.null(),
  handler: async (ctx, { cashbackId, event }) => {
    const target = await ctx.runQuery(internal.ledger.webhookTarget, { cashbackId });
    if (!target || !target.url) return null;
    const body = JSON.stringify({ event, created_at: Math.floor(Date.now() / 1000), data: target.payload });
    const t = Math.floor(Date.now() / 1000);
    const sig = await hmacSha256Hex(target.secret, `${t}.${body}`);
    try {
      const res = await fetch(target.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Clearback-Signature": `t=${t},v1=${sig}` },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      await ctx.runMutation(internal.flow.addEventInternal, { cashbackId, type: "webhook", message: `Webhook ${event} → HTTP ${res.status}` });
    } catch (e) {
      await ctx.runMutation(internal.flow.addEventInternal, { cashbackId, type: "webhook", message: `Webhook ${event} failed: ${(e as Error).message}` });
    }
    return null;
  },
});
