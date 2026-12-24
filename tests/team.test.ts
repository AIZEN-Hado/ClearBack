import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { safeWebhookUrl } from "../convex/lib/urls";
import { hmacSha256Hex, sha256Hex } from "../convex/lib/crypto";
import { DAY } from "../convex/lib/engine";
import { api, FakeRazorpay, get, HDFC_PAID, internal, order, paidOrder, SECRET, step, store, call } from "./helpers";
import { makeT, signedIn } from "./setup";

let rz: FakeRazorpay;
beforeEach(() => {
  vi.useFakeTimers();
  rz = new FakeRazorpay().install();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setup() {
  const t = makeT();
  const s = await store(t);
  const owner = (await signedIn(t, "owner-olly", s.ownerId)).as;
  const join = async (username: string, role: "admin" | "finance" | "viewer") => {
    const { token } = await owner.action(api.team.invite, { label: username, role });
    const { as } = await signedIn(t, username);
    await as.action(api.team.accept, { token });
    return { as, token };
  };
  return { t, s, owner, join };
}
const all = { env: "test" as const, paginationOpts: { numItems: 50, cursor: null } };

describe("team", () => {
  test("invites work once, and roles limit what each person can do", async () => {
    const { t, s, owner, join } = await setup();
    const admin = await join("ada-admin", "admin");
    const finance = await join("fin-finance", "finance");
    const viewer = await join("vic-viewer", "viewer");
    const late = await signedIn(t, "late-larry");
    await expect(late.as.action(api.team.accept, { token: admin.token })).rejects.toThrow(/already used/);
    await expect(viewer.as.action(api.team.accept, { token: "x" })).rejects.toThrow();

    const offer = (await owner.query(api.offers.list, {}))[0];
    await admin.as.mutation(api.offers.setStatus, { offerId: offer._id, status: "paused" });
    for (const p of [finance, viewer]) {
      expect((await p.as.query(api.offers.list, {})).length).toBe(3);
      await expect(p.as.mutation(api.offers.setStatus, { offerId: offer._id, status: "live" })).rejects.toThrow(/role/);
      await expect(p.as.mutation(api.razorpay.disconnect, {})).rejects.toThrow(/role/);
      await expect(p.as.action(api.merchants.rollSecretKey, {})).rejects.toThrow(/role/);
      await expect(p.as.query(api.team.list, {})).rejects.toThrow(/role/);
      await expect(p.as.query(api.webhooks.list, {})).rejects.toThrow(/role/);
      expect((await p.as.query(api.merchants.current, {}))!.webhookSigningSecret).toBeNull();
    }
    await finance.as.query(api.ledger.exportPage, { ...all, from: 0, to: Date.now() });
    await expect(viewer.as.query(api.ledger.exportPage, { ...all, from: 0, to: Date.now() })).rejects.toThrow(/role/);

    // Admins can't create or remove other admins.
    await expect(admin.as.action(api.team.invite, { label: "Mate", role: "admin" })).rejects.toThrow(/owner/);
    const members = (await owner.query(api.team.list, {})).members;
    const adaId = members.find((m) => m.username === "ada-admin")!.id!;
    const vicId = members.find((m) => m.username === "vic-viewer")!.id!;
    await expect(admin.as.mutation(api.team.setRole, { memberId: vicId, role: "admin" })).rejects.toThrow(/owner/);
    await owner.mutation(api.team.remove, { memberId: adaId });
    expect(await admin.as.query(api.merchants.current, {})).toBeNull();

    const log = await owner.query(api.team.activity, {});
    expect(log[0]).toMatchObject({ who: "owner-olly", action: "team.removed", summary: "Removed ada-admin" });
    expect(log.some((l) => l.who === "ada-admin" && l.action === "offer.paused")).toBe(true);
    void s;
  });

  test("invites expire", async () => {
    const { t, owner } = await setup();
    const { token } = await owner.action(api.team.invite, { label: "Slow Sam", role: "viewer" });
    expect(await t.query(api.team.peekInvite, { tokenHash: await sha256Hex(token) })).toEqual({ store: "Acme", role: "viewer" });
    vi.advanceTimersByTime(8 * DAY);
    const { as } = await signedIn(t, "slow-sam");
    await expect(as.action(api.team.accept, { token })).rejects.toThrow(/expired/);
  });

  test("stores can't see each other", async () => {
    const { t, s, owner } = await setup();
    const { code } = await paidOrder(t, s);
    const c = await get(t, code);
    const other = await store(t, "Other");
    const spy = (await signedIn(t, "other-owner", other.ownerId)).as;
    expect((await owner.query(api.ledger.list, all)).page.length).toBe(1);
    expect((await spy.query(api.ledger.list, all)).page.length).toBe(0);
    expect(await spy.query(api.ledger.search, { text: code })).toEqual([]);
    expect(await spy.query(api.ledger.detail, { cashbackId: c._id })).toBeNull();
    await expect(spy.mutation(api.dashboard.retryPayout, { cashbackId: c._id })).rejects.toThrow(/Not found/);
    await expect(t.query(api.ledger.list, all)).rejects.toThrow(/Sign in/);
  });
});

describe("ledger", () => {
  test("filter, search and totals keep sandbox and Razorpay apart", async () => {
    const { t, s, owner } = await setup();
    const { code, paymentId, orderId } = await paidOrder(t, s);
    await order(t, s, "Acme", { customer: "cust_2" });
    const q = await call(t, "/v1/quote", s.pk, { amount: 89800, method: { type: "upi" }, customer_id: "cust_3" });
    await owner.action(api.dashboard.testPay, { quoteCode: q.json.quote_id, simulateBankDelay: false });
    expect((await owner.query(api.ledger.list, all)).page.length).toBe(2);
    expect((await owner.query(api.ledger.list, { ...all, status: "awaiting_payment" })).page.length).toBe(1);
    expect((await owner.query(api.ledger.list, { ...all, env: "sandbox" })).page.length).toBe(1);
    for (const text of [code, paymentId, orderId, "cust_1"]) expect((await owner.query(api.ledger.search, { text: ` ${text} ` })).map((r) => r.code)).toEqual([code]);
    const st = await owner.query(api.ledger.stats, { env: "test", days: 14 });
    expect(st).toMatchObject({ payments: 1, promised: 8980, sales: 89800, complete: true });
    expect(st.daily.length).toBe(14);
    expect(st.daily.reduce((a, d) => a + d.promised, 0)).toBe(8980);
  });

  test("keys can't be disconnected or switched to live while cashback is owed", async () => {
    const { t, s, owner } = await setup();
    await paidOrder(t, s);
    await expect(owner.mutation(api.razorpay.disconnect, {})).rejects.toThrow(/hasn't been paid/);
    await expect(t.mutation(internal.razorpay.saveAccount, { merchantId: s.merchantId, keyId: "rzp_live_x", mode: "live", keySecretEnc: "a", webhookSecretEnc: "b" })).rejects.toThrow(/hasn't been paid/);
    await t.mutation(internal.razorpay.saveAccount, { merchantId: s.merchantId, keyId: "rzp_test_new", mode: "test", keySecretEnc: "a", webhookSecretEnc: "b" });
  });

  test("backfill puts older payments in the right place", async () => {
    const { t, s, owner } = await setup();
    const { code } = await paidOrder(t, s);
    const c = await get(t, code);
    await t.run((ctx) => ctx.db.patch(c._id, { env: undefined }));
    expect((await owner.query(api.ledger.list, all)).page.length).toBe(0);
    await t.mutation(internal.migrations.backfillEnv, { cursor: null });
    expect((await owner.query(api.ledger.list, all)).page.length).toBe(1);
  });
});

describe("webhooks to the store", () => {
  async function withHook() {
    const x = await setup();
    await x.owner.mutation(api.merchants.updateSettings, { name: "Acme", aovRupees: 900, lateBonusRupees: 25, payoutDelayHours: 0, webhookUrl: "https://acme.example/hooks" });
    return x;
  }
  test("are signed, and describe the moment they're about", async () => {
    const { t, s } = await withHook();
    rz.refundStatus = "processed";
    await paidOrder(t, s);
    await step(t, 1000);
    expect(rz.hooks.map((h) => [h.body.event, h.body.data.status])).toEqual([["cashback.scheduled", "scheduled"], ["cashback.credited", "credited"]]);
    const h = rz.hooks[0];
    const [ts, sig] = h.headers["Clearback-Signature"].split(",").map((p) => p.split("=")[1]);
    expect(sig).toBe(await hmacSha256Hex("whsec_x", `${ts}.${JSON.stringify(h.body)}`));
    expect(h.headers["Clearback-Event-Id"]).toBe(h.body.id);
  });
  test("retry with the same event id, then stop, then can be resent", async () => {
    const { t, owner } = await withHook();
    rz.hookStatus = 500;
    await owner.mutation(api.webhooks.sendTest, {});
    for (const m of [0, 1, 5, 30, 120, 720, 5000]) await step(t, m * 60_000 + 10);
    expect(rz.hooks.length).toBe(6);
    expect(new Set(rz.hooks.map((h) => h.body.id)).size).toBe(1);
    let [d] = await owner.query(api.webhooks.list, {});
    expect(d).toMatchObject({ status: "failed", attempts: 6, lastResult: "HTTP 500" });
    rz.hookStatus = 200;
    await owner.mutation(api.webhooks.resend, { deliveryId: d._id });
    await step(t, 10);
    [d] = await owner.query(api.webhooks.list, {});
    expect(d.status).toBe("delivered");
  });
  test("can't be aimed at internal addresses", () => {
    for (const bad of ["http://a.com", "https://localhost/x", "https://127.0.0.1/", "https://2130706433/", "https://[::1]/", "https://db.internal/", "https://u:p@a.com/", "https://intranet/", "nope"]) expect(safeWebhookUrl(bad), bad).toBe(false);
    expect(safeWebhookUrl("https://shop.example.com/hooks?x=1")).toBe(true);
  });
});

void SECRET; void HDFC_PAID;
