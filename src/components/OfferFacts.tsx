import type { OfferRule } from "../../convex/lib/engine";
import { methodText } from "../../convex/lib/engine";
import { dateText, inr } from "../lib";

export function OfferFacts({ offer, heroLabel, heroAmount }: { offer: Pick<OfferRule, "kind" | "valueType" | "value" | "cap" | "minOrder" | "method" | "issuers" | "cardType" | "firstTimeOnly" | "perCustomerLimit" | "slaDays" | "validTill" | "code">; heroLabel: string; heroAmount: number }) {
  const o = offer;
  return (
    <div className="fact" role="group" aria-label="Offer facts">
      <h4>Offer Facts</h4>
      <div className="r">
        <b>{o.kind === "instant" ? "Instant discount" : "Cashback"}</b>
        <span>{o.valueType === "flat" ? `Flat ${inr(o.value)}` : `${o.value}% of order`}</span>
      </div>
      <div className="r big">
        <b>{heroLabel}</b>
        <span className="v num">{inr(heroAmount)}</span>
      </div>
      <div className="r"><span>Max per order</span><span className="num">{o.valueType === "flat" ? inr(o.value) : o.cap ? inr(o.cap) : "No cap"}</span></div>
      <div className="r"><span>Minimum order</span><span className="num">{inr(o.minOrder)}</span></div>
      <div className="r"><span>Works with</span><span>{methodText(o)}</span></div>
      {o.firstTimeOnly ? <div className="r"><span>Who</span><span>First payment with this method here</span></div> : null}
      <div className="r"><span>Limit</span><span>{o.perCustomerLimit} per customer</span></div>
      <div className="r"><span>Credited</span><span>{o.kind === "instant" ? "Off the bill, instantly" : `Within ${o.slaDays} day${o.slaDays === 1 ? "" : "s"}`}</span></div>
      <div className="r"><span>Valid till</span><span>{dateText(o.validTill)}</span></div>
      <div className="fine">
        {o.kind === "instant" ? "Locked when the shopper pays." : "Locked when the shopper pays. Paid automatically with a bonus if late."} <span className="num">{o.code}</span>
      </div>
    </div>
  );
}
