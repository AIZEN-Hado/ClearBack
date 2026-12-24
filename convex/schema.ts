import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const vMethodType = v.union(v.literal("card"), v.literal("upi"), v.literal("wallet"), v.literal("netbanking"));
export const vCardType = v.union(v.literal("credit"), v.literal("debit"));
export const vMethod = v.object({
  type: vMethodType,
  issuer: v.union(v.string(), v.null()),
  cardType: v.union(vCardType, v.null()),
});
export const vOfferStatus = v.union(v.literal("live"), v.literal("paused"), v.literal("archived"));
export const vCashbackStatus = v.union(
  v.literal("awaiting_payment"), // order created, quote locked, not paid yet
  v.literal("scheduled"), // paid, cashback due by creditBy
  v.literal("crediting"), // refund requested from Razorpay, waiting for it to process
  v.literal("credited"), // paid on time
  v.literal("late"), // creditBy passed, compensation running
  v.literal("compensated"), // paid late, with bonus
  v.literal("released"), // order never paid; reservation returned to budget
  v.literal("failed"), // could not pay; needs attention
  v.literal("ineligible"), // paid with a method the offer doesn't cover, or over the per-customer limit
  v.literal("reversed"), // order returned before the cashback was paid
);
export const vEnv = v.union(v.literal("live"), v.literal("test"), v.literal("sandbox"));
export const vPurpose = v.union(v.literal("cashback"), v.literal("bonus"));
/** Roles below the owner. What each can do is in lib/access.ts. */
export const vRole = v.union(v.literal("admin"), v.literal("finance"), v.literal("viewer"));
export const vTerms = v.object({
  title: v.string(),
  valueType: v.union(v.literal("percent"), v.literal("flat")),
  value: v.number(),
  cap: v.number(),
  minOrder: v.number(),
  method: vMethodType,
  issuers: v.array(v.string()),
  cardType: v.union(vCardType, v.null()),
  slaDays: v.number(),
});

export default defineSchema({
  users: defineTable({}),

  merchants: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    /** Public handle used in webhook URLs. */
    handle: v.string(),
    /** Average order value in paise, used by the honesty check. */
    aov: v.number(),
    /** Late bonus in paise paid when a credit-by date is missed. */
    lateBonus: v.number(),
    /** Hours to wait after capture before paying cashback (return window). */
    payoutDelayHours: v.number(),
    /** Where Clearback POSTs cashback status changes. */
    webhookUrl: v.union(v.string(), v.null()),
    /** HMAC secret for outgoing webhooks (shown in the dashboard). */
    webhookSigningSecret: v.string(),
    isDemo: v.boolean(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_handle", ["handle"])
    .index("by_isDemo", ["isDemo"]),

  apiKeys: defineTable({
    merchantId: v.id("merchants"),
    kind: v.union(v.literal("publishable"), v.literal("secret")),
    /** Shown in the dashboard, e.g. cb_sk_live_…3f9a */
    display: v.string(),
    /** Full key for publishable keys only (they are public by design). */
    publicValue: v.union(v.string(), v.null()),
    /** SHA-256 hex of the full key. */
    hash: v.string(),
    revokedAt: v.union(v.number(), v.null()),
    lastUsedAt: v.union(v.number(), v.null()),
  })
    .index("by_hash", ["hash"])
    .index("by_merchant_kind", ["merchantId", "kind"]),

  razorpayAccounts: defineTable({
    merchantId: v.id("merchants"),
    keyId: v.string(),
    keySecretEnc: v.string(),
    webhookSecretEnc: v.string(),
    mode: v.union(v.literal("test"), v.literal("live")),
    verifiedAt: v.number(),
    lastWebhookAt: v.union(v.number(), v.null()),
  }).index("by_merchant", ["merchantId"]),

  offers: defineTable({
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
    /** Paise reserved by locked quotes plus paise already paid. */
    committed: v.number(),
    slaDays: v.number(),
    validFrom: v.number(),
    validTill: v.number(),
    status: vOfferStatus,
  })
    .index("by_merchant_status", ["merchantId", "status"])
    .index("by_code", ["code"]),

  customers: defineTable({
    merchantId: v.id("merchants"),
    ref: v.string(),
    methodsUsed: v.array(vMethodType),
  }).index("by_merchant_ref", ["merchantId", "ref"]),

  offerUsage: defineTable({
    offerId: v.id("offers"),
    customerRef: v.string(),
    count: v.number(),
  }).index("by_offer_customer", ["offerId", "customerRef"]),

  quotes: defineTable({
    merchantId: v.id("merchants"),
    code: v.string(),
    offerId: v.id("offers"),
    orderAmount: v.number(),
    amount: v.number(),
    method: vMethod,
    customerRef: v.string(),
    expiresAt: v.number(),
    status: v.union(v.literal("open"), v.literal("locked"), v.literal("expired")),
  })
    .index("by_code", ["code"])
    .index("by_status_expiry", ["status", "expiresAt"]),

  cashbacks: defineTable({
    merchantId: v.id("merchants"),
    code: v.string(),
    offerId: v.id("offers"),
    quoteId: v.id("quotes"),
    kind: v.union(v.literal("cashback"), v.literal("instant")),
    customerRef: v.string(),
    method: vMethod,
    orderAmount: v.number(),
    /** Amount the shopper actually pays (order minus instant discount). */
    chargeAmount: v.number(),
    amount: v.number(),
    bonus: v.number(),
    status: vCashbackStatus,
    /** "razorpay" = real Razorpay order; "sandbox" = simulated payment. */
    rail: v.union(v.literal("razorpay"), v.literal("sandbox")),
    orderId: v.string(),
    paymentId: v.union(v.string(), v.null()),
    refundIds: v.array(v.string()),
    capturedAt: v.union(v.number(), v.null()),
    payoutAt: v.union(v.number(), v.null()),
    creditBy: v.union(v.number(), v.null()),
    creditedAt: v.union(v.number(), v.null()),
    lastError: v.union(v.string(), v.null()),
    /** Sandbox only: simulate the bank failing so the deadline is missed. */
    simulateBankDelay: v.boolean(),

    // Everything below is optional because records made before it exist without it.
    /** live / test Razorpay keys, or sandbox. */
    env: v.optional(vEnv),
    /** Offer terms frozen at lock. */
    terms: v.optional(vTerms),
    /** The cashback and the late bonus are two separate refunds, each with its own state. */
    cashbackRefundId: v.optional(v.union(v.string(), v.null())),
    cashbackSettledAt: v.optional(v.number()),
    bonusRefundId: v.optional(v.union(v.string(), v.null())),
    bonusSettledAt: v.optional(v.number()),
    /** Part of each refund's idempotency key. Only moves on after a definite failure. */
    cashbackAttempt: v.optional(v.number()),
    bonusAttempt: v.optional(v.number()),
    /** Failures in a row since the last success or manual retry. */
    failures: v.optional(v.number()),
    /** Refunds the store itself made on this order. */
    storeRefunds: v.optional(v.array(v.object({ id: v.string(), amount: v.number() }))),
    /** Set when a person should look at this even though the money is settled. */
    flag: v.optional(v.string()),
  })
    .index("by_merchant", ["merchantId"])
    .index("by_merchant_env", ["merchantId", "env"])
    .index("by_merchant_env_status", ["merchantId", "env", "status"])
    .index("by_merchant_customer", ["merchantId", "customerRef"])
    .index("by_quote", ["quoteId"])
    .index("by_merchant_status", ["merchantId", "status"])
    .index("by_code", ["code"])
    .index("by_order", ["orderId"])
    .index("by_payment", ["paymentId"]),

  cashbackEvents: defineTable({
    cashbackId: v.id("cashbacks"),
    type: v.string(),
    message: v.string(),
  }).index("by_cashback", ["cashbackId"]),

  webhookLogs: defineTable({
    merchantId: v.id("merchants"),
    event: v.string(),
    ok: v.boolean(),
    note: v.string(),
  }).index("by_merchant", ["merchantId"]),

  /** Status updates sent to the merchant's webhook URL, kept for 30 days. */
  webhookDeliveries: defineTable({
    merchantId: v.id("merchants"),
    cashbackId: v.union(v.id("cashbacks"), v.null()),
    eventId: v.string(),
    event: v.string(),
    /** Exact JSON sent, frozen when the event happened. */
    body: v.string(),
    status: v.union(v.literal("pending"), v.literal("delivered"), v.literal("failed")),
    attempts: v.number(),
    lastResult: v.union(v.string(), v.null()),
  }).index("by_merchant", ["merchantId"]),

  members: defineTable({
    merchantId: v.id("merchants"),
    userId: v.id("users"),
    role: vRole,
  })
    .index("by_user", ["userId"])
    .index("by_merchant", ["merchantId"]),

  invites: defineTable({
    merchantId: v.id("merchants"),
    role: vRole,
    /** Who it's for, as typed by the person inviting. */
    label: v.string(),
    tokenHash: v.string(),
    expiresAt: v.number(),
  })
    .index("by_hash", ["tokenHash"])
    .index("by_merchant", ["merchantId"]),

  /** Who changed what. Never edited or shown outside the store. */
  auditLogs: defineTable({
    merchantId: v.id("merchants"),
    userId: v.union(v.id("users"), v.null()),
    action: v.string(),
    summary: v.string(),
  }).index("by_merchant", ["merchantId"]),
});
