import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { internal, api } from "../convex/_generated/api";
import { makeT } from "./setup";
import { hmacSha256Hex } from "../convex/lib/crypto";
import { evaluate, lint, rawAmount, DAY } from "../convex/lib/engine";

process.env.ENCRYPTION_KEY = btoa(String.fromCharCode(...new Array(32).fill(7)));

async function demoStore(t: ReturnType<typeof makeT>) {
  const { publishableKey } = await t.action(api.demo.bootstrap, {});
  return publishableKey;
}

async function step(t: ReturnType<typeof makeT>, ms: number) {
  for (let i = 0; i < 4; i++) {
    vi.advanceTimersByTime(i === 0 ? ms : 1);
    await t.finishInProgressScheduledFunctions();
  }
}

async function quote(t: ReturnType<typeof makeT>, key: string, body: unknown) {
  const res = await t.fetch("/v1/quote", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as any };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("engine", () => {
  const base = {
    code: "off_x", kind: "cashback" as const, valueType: "percent" as const, value: 10, cap: 15000, minOrder: 50000,
    method: "card" as const, issuers: ["HDFC"], cardType: "credit" as const, firstTimeOnly: false, perCustomerLimit: 1,
    budget: 1_000_000, committed: 0, slaDays: 3, validFrom: 0, validTill: Date.now() + DAY, status: "live" as const,
  };
  test("exact amount, capped", () => {
    expect(rawAmount(base, 89800)).toBe(8980);
    expect(rawAmount(base, 500000)).toBe(15000);
  });
  test("wrong card fails only the method check", () => {
    const r = evaluate(base, { type: "card", issuer: "HDFC", cardType: "debit" }, 89800, { methodsUsed: [], uses: 0 }, Date.now());
    expect(r.eligible).toBe(false);
    expect(r.conditions.filter((c) => c.passed === false).map((c) => c.key)).toEqual(["method"]);
  });
  test("nudge when only the minimum fails", () => {
    const r = evaluate(base, { type: "card", issuer: "HDFC", cardType: "credit" }, 40000, { methodsUsed: [], uses: 0 }, Date.now());
    expect(r.nudge).toEqual({ addAmount: 10000, unlocksAmount: 5000 });
  });
  test("lint flags an overstated 'up to' headline and slow credit", () => {
    const l = lint({ ...base, slaDays: 45 }, 60000, Date.now());
    expect(l.issues.map((i) => i.code).sort()).toEqual(["headline_overstates", "many_conditions", "slow_credit"]);
    expect(l.score).toBe(50);
  });
});

describe("HTTP API + sandbox flow", () => {
  test("quote → pay → credited on time", async () => {
    const t = makeT();
    const pk = await demoStore(t);
    const noKey = await t.fetch("/v1/quote", { method: "POST", body: "{}" });
    expect(noKey.status).toBe(401);

    const overview = await quote(t, pk, { amount: 89800 });
    expect(overview.status).toBe(200);
    expect(overview.json.quote_id).toBeNull();
    expect(overview.json.offers.length).toBe(3);

    const q = await quote(t, pk, { amount: 89800, method: { type: "card", issuer: "hdfc", card_type: "credit" } });
    expect(q.json.best.eligible).toBe(true);
    expect(q.json.best.amount).toBe(8980);
    expect(q.json.quote_id).toMatch(/^qt_/);

    const { code } = await t.action(api.demo.pay, { quoteCode: q.json.quote_id, simulateBankDelay: false });
    let tr = await t.query(api.ledger.track, { code });
    expect(tr?.status).toBe("scheduled");
    expect(tr?.amount).toBe(8980);

    await step(t, 1000);
    tr = await t.query(api.ledger.track, { code });
    expect(tr?.status).toBe("credited");
    await step(t, 4 * DAY); // the deadline passes harmlessly
    expect((await t.query(api.ledger.track, { code }))?.status).toBe("credited");

    // A quote can't be used twice.
    await expect(t.action(api.demo.pay, { quoteCode: q.json.quote_id, simulateBankDelay: false })).rejects.toThrow(/already used/);
  });

  test("bank misses the deadline → auto-compensated with bonus", async () => {
    const t = makeT();
    const pk = await demoStore(t);
    const q = await quote(t, pk, { amount: 89800, method: { type: "upi" } });
    expect(q.json.best.amount).toBe(5000);
    const { code } = await t.action(api.demo.pay, { quoteCode: q.json.quote_id, simulateBankDelay: true });
    await step(t, 1000);
    expect((await t.query(api.ledger.track, { code }))?.status).toBe("scheduled");
    await step(t, 2 * DAY);
    const tr = await t.query(api.ledger.track, { code });
    expect(tr?.status).toBe("compensated");
    expect(tr?.bonus).toBe(2500);
  });

  test("instant discount is applied at capture", async () => {
    const t = makeT();
    const pk = await demoStore(t);
    const miss = await quote(t, pk, { amount: 89800, method: { type: "card", issuer: "ICICI", card_type: "debit" } });
    expect(miss.json.quote_id).toBeNull();
    expect(miss.json.best.nudge).toEqual({ add_amount: 10200, unlocks_amount: 5000 });
    const hit = await quote(t, pk, { amount: 120000, method: { type: "card", issuer: "ICICI", card_type: "debit" } });
    const { code } = await t.action(api.demo.pay, { quoteCode: hit.json.quote_id, simulateBankDelay: false });
    const tr = await t.query(api.ledger.track, { code });
    expect(tr?.status).toBe("credited");
    expect(tr?.amount).toBe(6000);
  });

  test("unpaid orders release their reservation", async () => {
    const t = makeT();
    const pk = await demoStore(t);
    const q = await quote(t, pk, { amount: 89800, method: { type: "card", issuer: "HDFC", card_type: "credit" } });
    const merchant = await t.query(internal.demo.demoMerchant, {});
    const lock = await t.mutation(internal.flow.lockQuote, { merchantId: merchant!.merchantId, quoteCode: q.json.quote_id, cashbackCode: "cb_testtesttesttesttest1", rail: "razorpay", orderId: "order_1", simulateBankDelay: false });
    const before = await t.run(async (ctx) => (await ctx.db.get((await ctx.db.get(lock.cashbackId))!.offerId))!.committed);
    expect(before).toBe(8980);
    await step(t, 46 * 60 * 1000);
    const after = await t.run(async (ctx) => {
      const c = (await ctx.db.get(lock.cashbackId))!;
      return { status: c.status, committed: (await ctx.db.get(c.offerId))!.committed };
    });
    expect(after).toEqual({ status: "released", committed: 0 });
  });
});
