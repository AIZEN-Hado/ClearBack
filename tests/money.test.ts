import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DAY, actualMethod, amountAfterReturn, methodVerdict } from "../convex/lib/engine";
import { hmacSha256Hex } from "../convex/lib/crypto";
import { api, call, committed, FakeRazorpay, get, HDFC, HDFC_PAID, hook, internal, order, paidOrder, SECRET, step, store } from "./helpers";
import { makeT } from "./setup";

const MIN = 60 * 1000;
let rz: FakeRazorpay;
beforeEach(() => {
  vi.useFakeTimers();
  rz = new FakeRazorpay().install();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("normal path", () => {
  test("order → capture → refund → credited, with one refund of the right amount", async () => {
    const t = makeT();
    const s = await store(t);
    const { code, paymentId } = await paidOrder(t, s);
    await step(t, 1000);
    expect((await get(t, code)).status).toBe("crediting");
    expect(rz.refunds).toMatchObject([{ amount: 8980, key: `${code}-cashback-1` }]);
    await hook(t, s, "refund.processed", { id: "rfnd_1", payment_id: paymentId, amount: 8980, notes: rz.refunds[0].notes });
    expect((await get(t, code)).status).toBe("credited");
    await step(t, 5 * DAY);
    expect(rz.paidOut).toBe(8980);
  });

  test("webhooks with a bad signature are rejected, and repeats change nothing", async () => {
    const t = makeT();
    const s = await store(t);
    const { code, paymentId, orderId } = await paidOrder(t, s);
    expect(await hook(t, s, "refund.processed", { id: "x" }, "wrong")).toBe(401);
    await hook(t, s, "payment.captured", { id: paymentId, order_id: orderId, ...HDFC_PAID });
    await step(t, 1000);
    expect(rz.refunds.length).toBe(1);
    expect((await get(t, code)).amount).toBe(8980);
  });
});

describe("never pays twice", () => {
  test("Razorpay's reply is lost: the retry finds the same refund", async () => {
    const t = makeT();
    const s = await store(t);
    rz.next = ["timeout"];
    const { code } = await paidOrder(t, s);
    await step(t, 1000);
    expect((await get(t, code)).lastError).toMatch(/Couldn't reach Razorpay/);
    await step(t, 61 * MIN);
    expect((await get(t, code)).cashbackRefundId).toBe("rfnd_1");
    expect(rz.refunds.length).toBe(1);
  });

  test("two payout jobs at once share an idempotency key", async () => {
    const t = makeT();
    const s = await store(t);
    const { code } = await paidOrder(t, s);
    const { _id } = await get(t, code);
    await Promise.all([t.action(internal.payouts.payout, { cashbackId: _id }), t.action(internal.payouts.payout, { cashbackId: _id })]);
    await step(t, 1000);
    expect(rz.refunds.length).toBe(1);
  });

  test("a refusal is retried with a new key", async () => {
    const t = makeT();
    const s = await store(t);
    rz.next = ["refuse"];
    const { code } = await paidOrder(t, s);
    await step(t, 1000);
    expect((await get(t, code)).lastError).toMatch(/enough balance/);
    await step(t, 61 * MIN);
    expect(rz.refunds.map((r) => r.key)).toEqual([`${code}-cashback-2`]);
  });

  test("the refund landed but its webhook was lost: no late bonus", async () => {
    const t = makeT();
    const s = await store(t);
    const { code } = await paidOrder(t, s);
    await step(t, 1000);
    rz.refunds[0].status = "processed";
    await step(t, 3 * DAY + MIN);
    expect((await get(t, code)).status).toBe("credited");
    expect(rz.paidOut).toBe(8980);
  });

  test("late: the cashback in flight isn't sent again, only the bonus is added", async () => {
    const t = makeT();
    const s = await store(t);
    const { code, paymentId } = await paidOrder(t, s);
    await step(t, 1000);
    await step(t, 3 * DAY + MIN);
    expect((await get(t, code)).status).toBe("late");
    expect(rz.refunds.map((r) => r.amount)).toEqual([8980, 2500]);
    await hook(t, s, "refund.processed", { id: "rfnd_2", payment_id: paymentId, amount: 2500, notes: rz.refunds[1].notes });
    expect((await get(t, code)).status).toBe("late"); // the cashback itself still hasn't landed
    await hook(t, s, "refund.failed", { id: "rfnd_1", payment_id: paymentId, notes: rz.refunds[0].notes });
    rz.refunds[0].status = "failed";
    await step(t, 61 * MIN);
    expect(rz.refunds[2]).toMatchObject({ amount: 8980, key: `${code}-cashback-2` });
    await hook(t, s, "refund.processed", { id: "rfnd_3", payment_id: paymentId, amount: 8980, notes: rz.refunds[2].notes });
    expect((await get(t, code)).status).toBe("compensated");
    expect(rz.paidOut).toBe(8980 + 2500);
  });

  test("gives up after repeated refusals, and a retry from the dashboard pays", async () => {
    const t = makeT();
    const s = await store(t);
    rz.next = new Array(200).fill("refuse");
    const { code } = await paidOrder(t, s);
    await step(t, 1000);
    for (let i = 0; i < 40; i++) await step(t, 12 * 60 * MIN);
    expect((await get(t, code)).status).toBe("failed");
    expect(rz.refunds.length).toBe(0);
    rz.next = [];
    rz.refundStatus = "processed";
    const c = await get(t, code);
    await t.run((ctx) => import("../convex/flow").then((f) => f.retryNow(ctx as any, c)));
    await step(t, 1000);
    expect((await get(t, code)).status).toBe("compensated");
    expect(rz.paidOut).toBe(8980 + 2500);
  });
});

describe("can't be cheated", () => {
  test("a quote for a smaller cart can't be used on a bigger order", async () => {
    const t = makeT();
    const s = await store(t);
    const q = await call(t, "/v1/quote", s.pk, { amount: 50000, method: HDFC });
    const bad = await call(t, "/v1/orders", SECRET + "Acme", { quote_id: q.json.quote_id, amount: 500000 });
    expect([bad.status, bad.json.error.code]).toEqual([409, "amount_mismatch"]);
    const missing = await call(t, "/v1/orders", SECRET + "Acme", { quote_id: q.json.quote_id });
    expect([missing.status, missing.json.error.code]).toEqual([400, "missing_amount"]);
  });

  test("claiming an HDFC card but paying with another bank earns nothing", async () => {
    const t = makeT();
    const s = await store(t);
    const { code } = await paidOrder(t, s, { method: "card", card: { issuer: "ICIC", type: "credit", network: "Visa" } });
    await step(t, 1000);
    expect((await get(t, code)).status).toBe("ineligible");
    expect(rz.refunds.length).toBe(0);
    expect(await committed(t, code)).toBe(0);
  });

  test("when Razorpay doesn't report the bank, the promise stands", async () => {
    const t = makeT();
    const s = await store(t);
    const { code } = await paidOrder(t, s, { method: "card", card: { issuer: null, type: "credit" } });
    expect((await get(t, code)).status).toBe("scheduled");
  });

  test("leaving out the customer id in the browser doesn't dodge the limit", async () => {
    const t = makeT();
    const s = await store(t);
    await paidOrder(t, s);
    const q = await call(t, "/v1/quote", s.pk, { amount: 89800, method: HDFC });
    const r = await call(t, "/v1/orders", SECRET + "Acme", { quote_id: q.json.quote_id, amount: 89800, customer_id: "cust_1" });
    expect(r.json.error.code).toBe("customer_not_eligible");
  });

  test("two unpaid orders at once can't both earn a once-per-customer offer", async () => {
    const t = makeT();
    const s = await store(t);
    const a = await order(t, s);
    const b = await order(t, s);
    for (const o of [a, b]) await hook(t, s, "payment.captured", { id: `pay_${o.json.razorpay_order_id}`, order_id: o.json.razorpay_order_id, ...HDFC_PAID });
    expect((await get(t, a.json.cashback.id)).status).toBe("scheduled");
    expect((await get(t, b.json.cashback.id)).status).toBe("ineligible");
  });

  test("an instant discount taken with the wrong card is flagged for review", async () => {
    const t = makeT();
    const s = await store(t);
    const { code } = await paidOrder(t, s, { method: "upi", vpa: "a@b" }, { amount: 120000, method: { type: "card", issuer: "ICICI", card_type: "debit" } });
    const c = await get(t, code);
    expect(c.status).toBe("credited");
    expect(c.flag).toMatch(/Paid with a UPI payment/);
  });

  test("one store can't touch another store's payments", async () => {
    const t = makeT();
    const s = await store(t);
    const other = await store(t, "Other");
    const { code, paymentId } = await paidOrder(t, s);
    expect((await call(t, `/v1/cashbacks/${code}`, SECRET + "Other")).status).toBe(404);
    await hook(t, other, "refund.processed", { id: "rfnd_evil", payment_id: paymentId, amount: 89800 });
    expect((await get(t, code)).status).toBe("scheduled");
  });
});

describe("returns", () => {
  async function delayed() {
    const t = makeT();
    const s = await store(t);
    await t.run((ctx) => ctx.db.patch(s.merchantId, { payoutDelayHours: 48 }));
    return { t, s };
  }
  test("full return before payout cancels the cashback and frees the budget and the use", async () => {
    const { t, s } = await delayed();
    const { code, paymentId } = await paidOrder(t, s);
    await hook(t, s, "refund.created", { id: "rfnd_store", payment_id: paymentId, amount: 89800, notes: [] });
    await step(t, 4 * DAY);
    expect((await get(t, code)).status).toBe("reversed");
    expect(rz.refunds.length).toBe(0);
    expect(await committed(t, code)).toBe(0);
    expect((await order(t, s)).status).toBe(200);
  });
  test("partial return pays cashback on what was kept", async () => {
    const { t, s } = await delayed();
    const { code, paymentId } = await paidOrder(t, s);
    await hook(t, s, "refund.processed", { id: "rfnd_store", payment_id: paymentId, amount: 29800, notes: {} });
    await hook(t, s, "refund.processed", { id: "rfnd_store", payment_id: paymentId, amount: 29800, notes: {} });
    expect((await get(t, code)).amount).toBe(6000);
    expect(await committed(t, code)).toBe(6000);
  });
  test("a return whose webhook never came is found before paying", async () => {
    const { t, s } = await delayed();
    const { code, paymentId } = await paidOrder(t, s);
    rz.refunds.push({ id: "rfnd_store", payment: paymentId, amount: 89800, status: "processed", notes: [], key: null });
    await step(t, 49 * 60 * MIN);
    expect((await get(t, code)).status).toBe("reversed");
    expect(rz.paidOut).toBe(0);
  });
  test("return after payout is flagged, not clawed back", async () => {
    const t = makeT();
    const s = await store(t);
    rz.refundStatus = "processed";
    const { code, paymentId } = await paidOrder(t, s);
    await step(t, 1000);
    await hook(t, s, "refund.processed", { id: "rfnd_store", payment_id: paymentId, amount: 80000, notes: [] });
    const c = await get(t, code);
    expect([c.status, c.amount]).toEqual(["credited", 8980]);
    expect(c.flag).toMatch(/after the cashback was sent/);
  });
});

describe("lost payment webhook", () => {
  test("a paid order isn't released", async () => {
    const t = makeT();
    const s = await store(t);
    const o = await order(t, s);
    rz.payments.pay_9 = { id: "pay_9", order_id: o.json.razorpay_order_id, status: "captured", ...HDFC_PAID };
    await step(t, 46 * MIN);
    expect(["scheduled", "crediting"]).toContain((await get(t, o.json.cashback.id)).status);
  });
  test("an unpaid order is released", async () => {
    const t = makeT();
    const s = await store(t);
    const o = await order(t, s);
    await step(t, 46 * MIN);
    expect((await get(t, o.json.cashback.id)).status).toBe("released");
  });
  test("verify checks the signature and the real card", async () => {
    const t = makeT();
    const s = await store(t);
    const o = await order(t, s);
    const id = o.json.razorpay_order_id;
    rz.payments.pay_9 = { id: "pay_9", order_id: id, status: "captured", method: "upi", vpa: "a@b" };
    const good = await hmacSha256Hex("rzp_secret_123", `${id}|pay_9`);
    const send = (sig: string) => call(t, "/v1/payments/verify", SECRET + "Acme", { razorpay_order_id: id, razorpay_payment_id: "pay_9", razorpay_signature: sig });
    expect((await send("nope")).json.error.code).toBe("bad_signature");
    expect((await send(good)).json.status).toBe("ineligible");
  });
});

describe("orders API", () => {
  test("repeating the request returns the same order", async () => {
    const t = makeT();
    const s = await store(t);
    const a = await order(t, s);
    const b = await call(t, "/v1/orders", SECRET + "Acme", { quote_id: a.quote.quote_id, amount: 89800, customer_id: "cust_1" });
    expect(b.json).toEqual(a.json);
    expect(rz.orders).toBe(1);
    expect(a.json.checkout_config.display.blocks.offer.instruments).toEqual([{ method: "card", issuers: ["HDFC"], types: ["credit"] }]);
  });
  test("editing the offer after lock doesn't change the promise", async () => {
    const t = makeT();
    const s = await store(t);
    const o = await order(t, s);
    await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("cashbacks").first())!.offerId, { slaDays: 60, issuers: ["SBI"] }));
    await hook(t, s, "payment.captured", { id: "pay_1", order_id: o.json.razorpay_order_id, ...HDFC_PAID });
    const c = await get(t, o.json.cashback.id);
    expect(c.status).toBe("scheduled");
    expect(c.creditBy! - c.capturedAt!).toBe(3 * DAY);
  });
});

describe("rules", () => {
  test("method verdicts", () => {
    const hdfc = { method: "card" as const, issuers: ["HDFC"], cardType: "credit" as const };
    expect(methodVerdict(hdfc, actualMethod(HDFC_PAID))).toBe("match");
    expect(methodVerdict(hdfc, actualMethod({ method: "emi", card: { issuer: "HDFC", type: "credit" } }))).toBe("match");
    expect(methodVerdict(hdfc, actualMethod({ method: "card", card: { issuer: "HDFC", type: "debit" } }))).toBe("mismatch");
    expect(methodVerdict({ method: "card", issuers: ["AMEX"], cardType: null }, actualMethod({ method: "card", card: { issuer: null, network: "American Express" } }))).toBe("match");
    expect(methodVerdict({ method: "netbanking", issuers: ["SBI"], cardType: null }, actualMethod({ method: "netbanking", bank: "SBIN" }))).toBe("match");
    expect(methodVerdict(hdfc, null)).toBe("unknown");
  });
  test("returns never raise the amount", () => {
    const pct = { valueType: "percent" as const, value: 10, cap: 15000, minOrder: 50000 };
    expect(amountAfterReturn(pct, 500000, 100000, 15000)).toBe(15000);
    expect(amountAfterReturn(pct, 89800, 39801, 8980)).toBe(0);
    expect(amountAfterReturn({ valueType: "flat", value: 5000, cap: 0, minOrder: 0 }, 10000, 8000, 5000)).toBe(2000);
  });
});

void api;
