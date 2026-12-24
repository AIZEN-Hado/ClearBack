// Pure offer logic shared by the Convex backend, the dashboard and the widget.
// All money is in paise (integer). No Convex imports here.

export type MethodType = "card" | "upi" | "wallet" | "netbanking";
export type CardType = "credit" | "debit";

export interface OfferRule {
  code: string;
  kind: "cashback" | "instant";
  valueType: "percent" | "flat";
  /** Percent (e.g. 7.5) or flat amount in paise. */
  value: number;
  /** Max per order in paise, 0 = no cap. Ignored for flat offers. */
  cap: number;
  minOrder: number;
  method: MethodType;
  /** Bank / provider codes. Empty = any. */
  issuers: string[];
  cardType: CardType | null;
  firstTimeOnly: boolean;
  perCustomerLimit: number;
  budget: number;
  committed: number;
  slaDays: number;
  validFrom: number;
  validTill: number;
  status: "live" | "paused" | "archived";
}

export interface PaymentMethod {
  type: MethodType;
  issuer?: string | null;
  cardType?: CardType | null;
}

export interface CustomerHistory {
  /** Method types this customer has already paid this merchant with. */
  methodsUsed: MethodType[];
  /** Times this customer has used this offer. */
  uses: number;
}

export type ConditionKey =
  | "method"
  | "min_order"
  | "first_time"
  | "per_customer_limit"
  | "validity"
  | "budget";

export interface Condition {
  key: ConditionKey;
  label: string;
  /** true = met, false = not met, null = can't tell yet (e.g. method not chosen). */
  passed: boolean | null;
  detail: string;
}

export interface Evaluation {
  offerCode: string;
  eligible: boolean;
  /** Exact amount this order gets, in paise. 0 when not eligible. */
  amount: number;
  /** Amount if every condition passes, at max(order, minOrder). */
  potential: number;
  conditions: Condition[];
  nudge: { addAmount: number; unlocksAmount: number } | null;
}

export const ISSUERS: Record<string, string> = {
  HDFC: "HDFC Bank",
  ICICI: "ICICI Bank",
  SBI: "SBI",
  AXIS: "Axis Bank",
  KOTAK: "Kotak Mahindra Bank",
  YES: "Yes Bank",
  IDFC: "IDFC FIRST Bank",
  INDUSIND: "IndusInd Bank",
  BOB: "Bank of Baroda",
  AU: "AU Small Finance Bank",
  RBL: "RBL Bank",
  AMEX: "American Express",
  PAYTM: "Paytm",
  PHONEPE: "PhonePe",
  AMAZONPAY: "Amazon Pay",
  MOBIKWIK: "MobiKwik",
  FREECHARGE: "Freecharge",
};

export const METHOD_LABEL: Record<MethodType, string> = {
  card: "Card",
  upi: "UPI",
  wallet: "Wallet",
  netbanking: "Netbanking",
};

export function rupees(paise: number): string {
  const r = paise / 100;
  const whole = Number.isInteger(r);
  return (
    "₹" +
    r.toLocaleString("en-IN", {
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    })
  );
}

export function issuerName(code: string): string {
  return ISSUERS[code] ?? code;
}

/** Amount the offer pays on an order of `orderAmount` paise, ignoring conditions. */
export function rawAmount(o: Pick<OfferRule, "valueType" | "value" | "cap">, orderAmount: number): number {
  if (o.valueType === "flat") return Math.max(0, Math.round(o.value));
  const r = Math.floor((orderAmount * o.value) / 100);
  return o.cap > 0 ? Math.min(r, o.cap) : r;
}

export function methodText(o: Pick<OfferRule, "method" | "issuers" | "cardType">): string {
  const who = o.issuers.length ? o.issuers.map(issuerName).join(" / ") + " " : "";
  if (o.method === "card") {
    return who + (o.cardType ? `${o.cardType} cards` : "cards");
  }
  if (o.method === "upi") return who ? `UPI on ${who.trim()}` : "UPI";
  if (o.method === "wallet") return who ? `${who.trim()} wallet` : "any wallet";
  return who ? `${who.trim()} netbanking` : "netbanking";
}

export function offerTitle(o: Pick<OfferRule, "kind" | "valueType" | "value" | "method" | "issuers" | "cardType">): string {
  const v = o.valueType === "flat" ? `Flat ${rupees(o.value)}` : `${o.value}%`;
  return `${v} ${o.kind === "instant" ? "instant discount" : "cashback"} on ${methodText(o)}`;
}

function dateText(ms: number): string {
  return new Date(ms).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export function methodMatches(o: OfferRule, m: PaymentMethod): boolean {
  if (o.method !== m.type) return false;
  if (o.issuers.length && !(m.issuer && o.issuers.includes(m.issuer))) return false;
  if (o.method === "card" && o.cardType && o.cardType !== m.cardType) return false;
  return true;
}

/**
 * Evaluate one offer for one order. `method` may be null when the shopper
 * hasn't chosen yet: the method condition is then `null` (unknown).
 */
export function evaluate(
  o: OfferRule,
  method: PaymentMethod | null,
  orderAmount: number,
  customer: CustomerHistory,
  now: number,
): Evaluation {
  const conditions: Condition[] = [];
  const mOk = method ? methodMatches(o, method) : null;
  conditions.push({
    key: "method",
    label: `Pay with ${methodText(o)}`,
    passed: mOk,
    detail:
      mOk === null
        ? "Choose a payment method to check"
        : mOk
          ? "Your payment method qualifies"
          : "Your payment method doesn't qualify",
  });
  if (o.minOrder > 0) {
    conditions.push({
      key: "min_order",
      label: `Order of ${rupees(o.minOrder)} or more`,
      passed: orderAmount >= o.minOrder,
      detail: `Your order: ${rupees(orderAmount)}`,
    });
  }
  if (o.firstTimeOnly) {
    const ok = !customer.methodsUsed.includes(o.method);
    conditions.push({
      key: "first_time",
      label: `First ${METHOD_LABEL[o.method]} payment at this store`,
      passed: ok,
      detail: ok ? "No earlier payment found" : `You've paid here with ${METHOD_LABEL[o.method]} before`,
    });
  }
  conditions.push({
    key: "per_customer_limit",
    label: `${o.perCustomerLimit} use${o.perCustomerLimit === 1 ? "" : "s"} per customer`,
    passed: customer.uses < o.perCustomerLimit,
    detail: customer.uses ? `Used ${customer.uses} time${customer.uses === 1 ? "" : "s"}` : "Not used yet",
  });
  const live = o.status === "live" && now >= o.validFrom && now <= o.validTill;
  conditions.push({
    key: "validity",
    label: `Valid till ${dateText(o.validTill)}`,
    passed: live,
    detail: live ? "Active" : o.status !== "live" ? "Paused by the store" : now < o.validFrom ? "Not started yet" : "Expired",
  });
  const potential = rawAmount(o, Math.max(orderAmount, o.minOrder));
  const left = Math.max(0, o.budget - o.committed);
  conditions.push({
    key: "budget",
    label: "Offer budget available",
    passed: left >= potential,
    detail: left >= potential ? "Your amount is reserved when you pay" : "This offer has run out",
  });

  const eligible = conditions.every((c) => c.passed === true);
  const failing = conditions.filter((c) => c.passed === false);
  const nudge =
    failing.length === 1 && failing[0].key === "min_order"
      ? { addAmount: o.minOrder - orderAmount, unlocksAmount: rawAmount(o, o.minOrder) }
      : null;
  return {
    offerCode: o.code,
    eligible,
    amount: eligible ? rawAmount(o, orderAmount) : 0,
    potential,
    conditions,
    nudge,
  };
}

/** Best result for a method: highest eligible amount, else the closest miss. */
export function bestFor(results: Evaluation[]): Evaluation | null {
  const eligible = results.filter((r) => r.eligible).sort((a, b) => b.amount - a.amount);
  if (eligible.length) return eligible[0];
  const misses = [...results].sort((a, b) => {
    const fa = a.conditions.filter((c) => c.passed === false).length;
    const fb = b.conditions.filter((c) => c.passed === false).length;
    if (fa !== fb) return fa - fb;
    return (b.nudge ? 1 : 0) - (a.nudge ? 1 : 0);
  });
  return misses[0] ?? null;
}

export type LintLevel = "fix" | "warn" | "info";
export interface LintIssue {
  level: LintLevel;
  code: string;
  message: string;
  penalty: number;
}

/**
 * Honesty check: flags offer designs that usually lead to "where is my
 * cashback" complaints. `aov` is the store's average order value in paise.
 */
export function lint(o: OfferRule, aov: number, now: number): { score: number; typical: number; issues: LintIssue[] } {
  const issues: LintIssue[] = [];
  const typical = aov >= o.minOrder ? rawAmount(o, aov) : 0;
  if (o.valueType === "percent" && o.cap > 0 && aov >= o.minOrder && typical < o.cap * 0.5) {
    issues.push({
      level: "warn",
      code: "headline_overstates",
      penalty: 15,
      message: `"Up to ${rupees(o.cap)}" overstates it: a typical ${rupees(aov)} order earns ${rupees(typical)}. Clearback shows shoppers the exact amount, so don't use "up to" in banners.`,
    });
  }
  if (aov < o.minOrder) {
    issues.push({
      level: "warn",
      code: "min_above_aov",
      penalty: 15,
      message: `Your average order (${rupees(aov)}) is below the ${rupees(o.minOrder)} minimum, so most shoppers who see this offer won't qualify.`,
    });
  }
  if (o.kind === "cashback" && o.slaDays > 30) {
    issues.push({
      level: "fix",
      code: "slow_credit",
      penalty: 30,
      message: `Credit takes ${o.slaDays} days. Long delays lead to forgotten and disputed cashback. Aim for 7 days or less.`,
    });
  } else if (o.kind === "cashback" && o.slaDays > 7) {
    issues.push({ level: "warn", code: "slow_credit", penalty: 15, message: `Credit takes ${o.slaDays} days. Aim for 7 days or less.` });
  }
  const nCond = 1 + (o.issuers.length ? 1 : 0) + (o.cardType ? 1 : 0) + (o.firstTimeOnly ? 1 : 0) + (o.minOrder ? 1 : 0);
  if (nCond >= 4) {
    issues.push({
      level: "info",
      code: "many_conditions",
      penalty: 5,
      message: `${nCond} conditions. Each one is shown to the shopper as a pass/fail check before paying, never hidden in T&C.`,
    });
  }
  const left = o.budget - o.committed;
  if (o.budget > 0 && left < o.budget * 0.1) {
    issues.push({
      level: "warn",
      code: "budget_low",
      penalty: 10,
      message: `Only ${rupees(Math.max(0, left))} of budget left. Locked quotes are honoured; new shoppers see "offer ended" before paying, never after.`,
    });
  }
  if (o.validTill < now) {
    issues.push({ level: "info", code: "expired", penalty: 0, message: "This offer has expired." });
  }
  const score = Math.max(0, 100 - issues.reduce((s, i) => s + i.penalty, 0));
  return { score, typical, issues };
}

export function grade(score: number): { tone: "good" | "warn" | "bad"; label: string } {
  if (score >= 85) return { tone: "good", label: "Clear" };
  if (score >= 60) return { tone: "warn", label: "Needs work" };
  return { tone: "bad", label: "Misleading risk" };
}

export const DAY = 24 * 60 * 60 * 1000;

// ---------- after payment ----------

/** The parts of an offer frozen when a quote is locked, so later edits can't change a promise already made. */
export interface LockedTerms {
  title: string;
  valueType: "percent" | "flat";
  value: number;
  cap: number;
  minOrder: number;
  method: MethodType;
  issuers: string[];
  cardType: CardType | null;
  slaDays: number;
}

export function lockTerms(o: OfferRule): LockedTerms {
  const { valueType, value, cap, minOrder, method, issuers, cardType, slaDays } = o;
  return { title: offerTitle(o), valueType, value, cap, minOrder, method, issuers, cardType, slaDays };
}

/** Razorpay reports banks as 4-character codes; offers use the readable codes in ISSUERS. */
export const RAZORPAY_BANK: Record<string, string> = {
  HDFC: "HDFC",
  ICIC: "ICICI",
  SBIN: "SBI",
  UTIB: "AXIS",
  KKBK: "KOTAK",
  YESB: "YES",
  IDFB: "IDFC",
  INDB: "INDUSIND",
  BARB: "BOB",
  AUBL: "AU",
  RATN: "RBL",
};

/** What the shopper really paid with, from a Razorpay payment. `null` fields were not reported. */
export interface ActualMethod {
  type: string;
  issuer: string | null;
  cardType: string | null;
}

export function actualMethod(p: any): ActualMethod | null {
  if (!p || typeof p.method !== "string") return null;
  const bank = (code: unknown) => (typeof code === "string" && code ? (RAZORPAY_BANK[code.toUpperCase().slice(0, 4)] ?? code.toUpperCase()) : null);
  if (p.method === "card" || p.method === "emi") {
    const amex = /american express|amex/i.test(String(p.card?.network ?? ""));
    const t = p.card?.type;
    return { type: "card", issuer: amex ? "AMEX" : bank(p.card?.issuer), cardType: t === "credit" || t === "debit" || t === "prepaid" ? t : null };
  }
  if (p.method === "netbanking") return { type: "netbanking", issuer: bank(p.bank), cardType: null };
  if (p.method === "wallet") return { type: "wallet", issuer: typeof p.wallet === "string" && p.wallet ? p.wallet.toUpperCase() : null, cardType: null };
  // The bank behind a UPI ID isn't reported reliably, so it stays unknown.
  return { type: p.method, issuer: null, cardType: null };
}

/**
 * Did the shopper pay the way the offer required? "unknown" means Razorpay
 * didn't report a detail we needed: the promise is honoured in that case.
 */
export function methodVerdict(t: Pick<LockedTerms, "method" | "issuers" | "cardType">, a: ActualMethod | null): "match" | "mismatch" | "unknown" {
  if (!a) return "unknown";
  if (a.type !== t.method) return "mismatch";
  let unknown = false;
  if (t.issuers.length) {
    if (!a.issuer) unknown = true;
    else if (!t.issuers.includes(a.issuer)) return "mismatch";
  }
  if (t.method === "card" && t.cardType) {
    if (!a.cardType) unknown = true;
    else if (a.cardType !== t.cardType) return "mismatch";
  }
  return unknown ? "unknown" : "match";
}

/** Cashback still owed once `returned` paise of the order has been refunded. Never more than was promised. */
export function amountAfterReturn(t: Pick<LockedTerms, "valueType" | "value" | "cap" | "minOrder">, orderAmount: number, returned: number, promised: number): number {
  const kept = orderAmount - returned;
  if (kept <= 0 || kept < t.minOrder) return 0;
  return Math.min(promised, kept, rawAmount(t, kept));
}
