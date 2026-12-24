import type { Doc } from "../_generated/dataModel";

/** The cashback object in GET /v1/cashbacks/:id and in webhooks. */
export function apiCashback(c: Doc<"cashbacks">, o: Doc<"offers"> | null) {
  return {
    id: c.code,
    object: "cashback",
    offer_id: o?.code ?? null,
    type: c.kind,
    status: c.status,
    amount: c.amount,
    late_bonus: c.bonus,
    currency: "INR",
    order_amount: c.orderAmount,
    charge_amount: c.chargeAmount,
    customer_id: c.customerRef || null,
    razorpay_order_id: c.rail === "razorpay" ? c.orderId : null,
    razorpay_payment_id: c.paymentId,
    refund_ids: c.refundIds,
    sandbox: c.rail === "sandbox",
    captured_at: c.capturedAt,
    credit_by: c.creditBy,
    credited_at: c.creditedAt,
    last_error: c.lastError,
    needs_review: c.flag ?? null,
  };
}
