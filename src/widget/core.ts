// The Clearback checkout widget. Framework-free, renders in a Shadow DOM so a
// merchant's CSS can't break it. Used by the embed script and the dashboard.

export type WidgetMethod = { type: "card" | "upi" | "wallet" | "netbanking"; issuer: string | null; card_type: "credit" | "debit" | null };

export interface WidgetQuote {
  quote_id: string | null;
  expires_at: number | null;
  order_amount: number;
  merchant_name: string;
  method: WidgetMethod | null;
  best: ApiOffer | null;
  offers: ApiOffer[];
}
export interface ApiOffer {
  offer_id: string;
  title: string;
  type: "cashback" | "instant";
  value_type: "percent" | "flat";
  value: number;
  max_amount: number | null;
  min_order_amount: number;
  works_with: string;
  method: WidgetMethod["type"];
  issuers: string[];
  card_type: "credit" | "debit" | null;
  first_payment_only: boolean;
  per_customer_limit: number;
  credit_within_days: number;
  valid_till: number;
  eligible: boolean;
  amount: number;
  amount_with_method: number;
  potential_amount: number;
  conditions: { rule: string; label: string; passed: boolean | null; detail: string }[];
  nudge: { add_amount: number; unlocks_amount: number } | null;
}

export interface WidgetOptions {
  key: string;
  amount: number;
  customerId?: string;
  apiBase?: string;
  accent?: string;
  /** Called whenever the shopper's quote changes. quote_id is null when nothing is locked-in yet. */
  onQuote?: (q: WidgetQuote | null) => void;
  /** Called when the shopper taps "Add ₹X more" on a nudge. */
  onNudge?: (addAmount: number) => void;
}

const ISSUERS: Record<string, string> = {
  HDFC: "HDFC Bank", ICICI: "ICICI Bank", SBI: "SBI", AXIS: "Axis Bank", KOTAK: "Kotak Mahindra Bank", YES: "Yes Bank",
  IDFC: "IDFC FIRST Bank", INDUSIND: "IndusInd Bank", BOB: "Bank of Baroda", AU: "AU Small Finance Bank", RBL: "RBL Bank",
  AMEX: "American Express", PAYTM: "Paytm", PHONEPE: "PhonePe", AMAZONPAY: "Amazon Pay", MOBIKWIK: "MobiKwik", FREECHARGE: "Freecharge",
};
const CARD_BANKS = ["HDFC", "ICICI", "SBI", "AXIS", "KOTAK", "YES", "IDFC", "INDUSIND", "BOB", "AU", "RBL", "AMEX"];
const WALLETS = ["PAYTM", "PHONEPE", "AMAZONPAY", "MOBIKWIK", "FREECHARGE"];
const TABS: { type: WidgetMethod["type"]; label: string }[] = [
  { type: "card", label: "Card" },
  { type: "upi", label: "UPI" },
  { type: "wallet", label: "Wallet" },
  { type: "netbanking", label: "Netbanking" },
];

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const inr = (paise: number) => {
  const r = paise / 100;
  return "₹" + r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 });
};
const dateIn = (days: number) => new Date(Date.now() + days * 86400000).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const dateOf = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

const CSS = `
:host{all:initial;display:block;font:400 14px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0D1724;--cb-accent:#2347E8}
*{box-sizing:border-box}
.w{border:1px solid #D8DFE7;border-radius:14px;background:#fff;padding:14px;display:grid;gap:12px}
.hd{display:flex;justify-content:space-between;align-items:center;gap:8px}
.hd b{font-size:15px}
.badge{font-size:11px;color:#5A6879;display:inline-flex;gap:5px;align-items:center}
.badge i{width:14px;height:14px;border-radius:50%;background:var(--cb-accent);display:inline-grid;place-items:center;color:#fff;font-style:normal;font-size:9px}
.tabs{display:flex;gap:4px;background:#F3F5F8;border-radius:10px;padding:3px;overflow-x:auto}
.tabs button{flex:1;border:0;background:none;padding:7px 8px;border-radius:8px;font:600 13px/1 inherit;color:#5A6879;cursor:pointer;white-space:nowrap;font-family:inherit}
.tabs button[aria-pressed=true]{background:#fff;color:#0D1724;box-shadow:0 1px 2px rgba(13,23,36,.12)}
.tabs .n{display:inline-block;min-width:16px;margin-left:4px;padding:1px 4px;border-radius:6px;background:var(--cb-accent);color:#fff;font-size:10px}
.row{display:flex;gap:8px;flex-wrap:wrap}
select{flex:1;min-width:140px;border:1px solid #D8DFE7;border-radius:9px;padding:8px 10px;font:inherit;background:#fff;color:inherit}
.seg{display:inline-flex;border:1px solid #D8DFE7;border-radius:9px;overflow:hidden}
.seg button{border:0;background:#fff;padding:8px 12px;font:600 13px inherit;font-family:inherit;cursor:pointer;color:#5A6879}
.seg button[aria-pressed=true]{background:#0D1724;color:#fff}
.ans{border-radius:12px;padding:12px;border:1px solid #D8DFE7}
.ans.yes{background:#E3F4EA;border-color:#14804A}
.k{font:600 11px/1 ui-monospace,Menlo,monospace;letter-spacing:.06em;text-transform:uppercase;color:#5A6879}
.amt{font:800 30px/1.1 ui-sans-serif,system-ui,sans-serif;letter-spacing:-.02em;margin:6px 0 2px;font-variant-numeric:tabular-nums}
.yes .amt{color:#14804A}
.sub{color:#33404F}
ul{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:6px}
li{display:grid;grid-template-columns:18px 1fr;gap:6px}
li .i{font-weight:700}li.p .i{color:#14804A}li.f .i{color:#C0322A}li.u .i{color:#5A6879}
li small{display:block;color:#5A6879;font-size:12px}
.nudge{margin-top:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;background:#E7ECFF;color:var(--cb-accent);border-radius:10px;padding:9px 11px;font-weight:600}
.nudge button,.link{border:0;background:none;color:var(--cb-accent);font:600 13px inherit;font-family:inherit;cursor:pointer;padding:0;text-decoration:underline}
.others{display:grid;gap:6px}
.other{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border:1px dashed #D8DFE7;border-radius:10px;font-size:13px}
.other b{font-variant-numeric:tabular-nums}
.fact{border:3px solid #0D1724;padding:8px 10px 6px;font-size:12px}
.fact h4{margin:0;font:800 20px/1 ui-sans-serif,system-ui,sans-serif;padding-bottom:4px;border-bottom:7px solid #0D1724}
.fr{display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px solid #0D1724}
.fr span:last-child{text-align:right}
.fr.big{border-bottom-width:4px;font-weight:700}
.fine{font-size:11px;color:#5A6879;padding-top:5px}
.sk{height:64px;border-radius:12px;background:linear-gradient(90deg,#F3F5F8,#E9EDF2,#F3F5F8);background-size:200% 100%;animation:sh 1.2s infinite}
@keyframes sh{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.sk{animation:none}}
.err{color:#C0322A;font-size:13px}
.ft{font-size:11px;color:#5A6879;text-align:center}
button:focus-visible,select:focus-visible{outline:2px solid var(--cb-accent);outline-offset:2px}
`;

export interface WidgetHandle {
  update(next: { amount?: number; customerId?: string }): void;
  getQuote(): WidgetQuote | null;
  destroy(): void;
}

export function mountWidget(target: HTMLElement, opts: WidgetOptions): WidgetHandle {
  const host = document.createElement("div");
  target.innerHTML = "";
  target.appendChild(host);
  const root = host.attachShadow({ mode: "open" });
  if (opts.accent) host.style.setProperty("--cb-accent", opts.accent);
  const apiBase = (opts.apiBase ?? "").replace(/\/$/, "");
  const state = {
    amount: opts.amount,
    customerId: opts.customerId ?? "",
    tab: "card" as WidgetMethod["type"],
    issuer: "" as string,
    cardType: "credit" as "credit" | "debit",
    overview: null as WidgetQuote | null,
    quote: null as WidgetQuote | null,
    loading: true,
    error: "" as string,
    showFacts: false,
  };
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;

  async function call(method: WidgetMethod | null): Promise<WidgetQuote> {
    const res = await fetch(`${apiBase}/v1/quote`, {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount: state.amount, customer_id: state.customerId || undefined, method }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message ?? `Offers unavailable (HTTP ${res.status})`);
    return data as WidgetQuote;
  }

  function currentMethod(): WidgetMethod | null {
    if (state.tab === "card") return state.issuer ? { type: "card", issuer: state.issuer === "OTHER" ? null : state.issuer, card_type: state.cardType } : null;
    if (state.tab === "wallet") return state.issuer ? { type: "wallet", issuer: state.issuer === "OTHER" ? null : state.issuer, card_type: null } : null;
    return { type: state.tab, issuer: state.issuer && state.issuer !== "OTHER" ? state.issuer : null, card_type: null };
  }

  async function refresh() {
    const my = ++seq;
    state.loading = true;
    state.error = "";
    render();
    try {
      const m = currentMethod();
      const [ov, q] = await Promise.all([call(null), m ? call(m) : Promise.resolve(null)]);
      if (my !== seq || destroyed) return;
      state.overview = ov;
      state.quote = q;
      if (!state.issuer && state.tab === "card") {
        // Preselect the bank of the best card offer so shoppers see a real number first.
        const top = ov.offers.find((o) => o.method === "card" && o.issuers.length);
        if (top) {
          state.issuer = top.issuers[0];
          state.cardType = top.card_type ?? "credit";
          return refresh();
        }
      }
    } catch (e) {
      if (my !== seq || destroyed) return;
      state.error = (e as Error).message;
      state.quote = null;
    }
    state.loading = false;
    render();
    opts.onQuote?.(state.quote);
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(refresh, 250);
  }

  function issuerOptions(): string[] {
    const fromOffers = new Set<string>();
    for (const o of state.overview?.offers ?? []) if (o.method === state.tab) o.issuers.forEach((i) => fromOffers.add(i));
    const base = state.tab === "card" ? CARD_BANKS : state.tab === "wallet" ? WALLETS : [];
    return [...new Set([...fromOffers, ...base])];
  }

  function factsHtml(o: ApiOffer, amount: number) {
    const credit = o.type === "instant" ? "Off your bill, instantly" : `By ${dateIn(o.credit_within_days)} (${o.credit_within_days} day${o.credit_within_days === 1 ? "" : "s"})`;
    return `<div class="fact" role="group" aria-label="Offer facts">
      <h4>Offer Facts</h4>
      <div class="fr"><span>${o.type === "instant" ? "Instant discount" : "Cashback"}</span><span>${o.value_type === "flat" ? "Flat " + inr(o.value) : o.value + "% of order"}</span></div>
      <div class="fr big"><span>You get on this order</span><span>${inr(amount)}</span></div>
      <div class="fr"><span>Max per order</span><span>${o.max_amount ? inr(o.max_amount) : "No cap"}</span></div>
      <div class="fr"><span>Minimum order</span><span>${inr(o.min_order_amount)}</span></div>
      <div class="fr"><span>Works with</span><span>${esc(o.works_with)}</span></div>
      ${o.first_payment_only ? `<div class="fr"><span>Who</span><span>First payment with this method here</span></div>` : ""}
      <div class="fr"><span>Limit</span><span>${o.per_customer_limit} per customer</span></div>
      <div class="fr"><span>Credited</span><span>${esc(credit)}</span></div>
      <div class="fr"><span>Valid till</span><span>${dateOf(o.valid_till)}</span></div>
      <div class="fine">${o.type === "instant" ? "Locked when you pay and taken off your bill." : "Locked when you pay. If it's late, it's paid automatically with a bonus."}</div>
    </div>`;
  }

  function render() {
    const ov = state.overview;
    const counts: Record<string, number> = {};
    for (const o of ov?.offers ?? []) counts[o.method] = (counts[o.method] ?? 0) + 1;
    const tabs = TABS.map((t) => `<button data-tab="${t.type}" aria-pressed="${state.tab === t.type}">${t.label}${counts[t.type] ? `<span class="n">${counts[t.type]}</span>` : ""}</button>`).join("");
    const opts2 = issuerOptions();
    let pickers = "";
    if (state.tab === "card" || state.tab === "wallet" || opts2.length) {
      const label = state.tab === "card" ? "Your card's bank" : state.tab === "wallet" ? "Your wallet" : "Your bank";
      pickers = `<div class="row"><select aria-label="${label}" data-issuer>
        <option value="" ${state.issuer ? "" : "selected"} disabled>${label}</option>
        ${opts2.map((i) => `<option value="${esc(i)}" ${state.issuer === i ? "selected" : ""}>${esc(ISSUERS[i] ?? i)}</option>`).join("")}
        <option value="OTHER" ${state.issuer === "OTHER" ? "selected" : ""}>${state.tab === "wallet" ? "Another wallet" : "Another bank"}</option>
      </select>${
        state.tab === "card"
          ? `<div class="seg" role="group" aria-label="Card type"><button data-ct="credit" aria-pressed="${state.cardType === "credit"}">Credit</button><button data-ct="debit" aria-pressed="${state.cardType === "debit"}">Debit</button></div>`
          : ""
      }</div>`;
    }
    let body = "";
    if (state.error) body = `<div class="err" role="alert">${esc(state.error)}</div>`;
    else if (state.loading && !state.quote) body = `<div class="sk" aria-label="Checking offers"></div>`;
    else {
      const q = state.quote;
      const b = q?.best ?? null;
      if (!currentMethod()) {
        body = `<div class="ans"><div class="sub">Choose your ${state.tab === "wallet" ? "wallet" : "bank"} to see your exact amount.</div></div>`;
      } else if (b && b.eligible) {
        const word = b.type === "instant" ? "off now" : "cashback";
        body = `<div class="ans yes"><div class="k">${b.type === "instant" ? "Instant discount" : "Guaranteed cashback"}</div>
          <div class="amt">${inr(b.amount)} <span style="font-size:15px;font-weight:600">${word}</span></div>
          <div class="sub">${b.type === "instant" ? `You pay ${inr(q!.order_amount - b.amount)} instead of ${inr(q!.order_amount)}.` : `Credited to your payment method by <b>${dateIn(b.credit_within_days)}</b>.`}</div>
          <ul>${b.conditions.map((c) => `<li class="p"><span class="i">✓</span><span>${esc(c.label)}</span></li>`).join("")}</ul></div>`;
      } else if (b) {
        body = `<div class="ans"><div class="k">${esc(b.title)}</div>
          <div class="amt">₹0 <span style="font-size:15px;font-weight:600;color:#5A6879">on this order</span></div>
          <div class="sub">You'd get ${inr(b.potential_amount)} if every condition below passes.</div>
          <ul>${b.conditions.map((c) => `<li class="${c.passed === true ? "p" : c.passed === false ? "f" : "u"}"><span class="i">${c.passed === true ? "✓" : c.passed === false ? "✕" : "?"}</span><span>${esc(c.label)}<small>${esc(c.detail)}</small></span></li>`).join("")}</ul>
          ${b.nudge ? `<div class="nudge"><span>Add ${inr(b.nudge.add_amount)} more to get ${inr(b.nudge.unlocks_amount)}</span>${opts.onNudge ? `<button data-nudge="${b.nudge.add_amount}">Add items</button>` : ""}</div>` : ""}
        </div>`;
      } else {
        body = `<div class="ans"><div class="sub">No offer on this payment method.</div></div>`;
      }
      const others = (ov?.offers ?? []).filter((o) => o.amount_with_method > 0 && o.offer_id !== b?.offer_id).slice(0, 3);
      if (others.length) {
        body += `<div class="others"><div class="k">${b?.eligible ? "Other offers on this order" : "Pay another way to get"}</div>${others
          .map((o) => `<div class="other"><span>${esc(o.works_with)}</span><b>${inr(o.amount_with_method)}</b></div>`)
          .join("")}</div>`;
      }
      if (b) {
        body += `<div><button class="link" data-facts aria-expanded="${state.showFacts}">${state.showFacts ? "Hide" : "Show"} offer facts</button></div>${state.showFacts ? factsHtml(b, b.eligible ? b.amount : 0) : ""}`;
      }
    }
    root.innerHTML = `<style>${CSS}</style><div class="w" aria-live="polite">
      <div class="hd"><b>Offers on this order</b><span class="badge"><i>✓</i>Exact amounts by Clearback</span></div>
      <div class="tabs" role="group" aria-label="Payment method">${tabs}</div>
      ${pickers}
      ${body}
    </div>`;
  }

  root.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest("button");
    if (!el) return;
    if (el.dataset.tab) {
      state.tab = el.dataset.tab as WidgetMethod["type"];
      state.issuer = "";
      const top = state.overview?.offers.find((o) => o.method === state.tab && o.issuers.length);
      if (top) state.issuer = top.issuers[0];
      if (state.tab === "card" && top?.card_type) state.cardType = top.card_type;
      schedule();
      render();
    } else if (el.dataset.ct) {
      state.cardType = el.dataset.ct as "credit" | "debit";
      schedule();
      render();
    } else if (el.dataset.nudge) {
      opts.onNudge?.(Number(el.dataset.nudge));
    } else if (el.hasAttribute("data-facts")) {
      state.showFacts = !state.showFacts;
      render();
    }
  });
  root.addEventListener("change", (e) => {
    const el = e.target as HTMLSelectElement;
    if (el.hasAttribute("data-issuer")) {
      state.issuer = el.value;
      schedule();
    }
  });

  render();
  refresh();

  return {
    update(next) {
      if (next.amount !== undefined) state.amount = next.amount;
      if (next.customerId !== undefined) state.customerId = next.customerId;
      schedule();
    },
    getQuote: () => state.quote,
    destroy() {
      destroyed = true;
      clearTimeout(timer);
      host.remove();
    },
  };
}
