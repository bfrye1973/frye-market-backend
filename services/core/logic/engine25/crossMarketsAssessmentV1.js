import {describeInverseVixConfirmation} from "./crossMarketsVixConfirmationV1.js";
// Engine 25 Cross Markets — non-scoring diagnostic assessment.
// This module never grants/blocks trading and never claims one market CAUSED ES.
const current=x=>x?.status==="CURRENT";
const trend=x=>x?.structure?.state??"UNAVAILABLE";
const momentum=x=>x?.smi?.direction??"UNAVAILABLE";
const evidence=(items)=>items.every(current)?"COMPLETE":
  items.some(current)?"PARTIAL":"UNAVAILABLE";
function riskAssetSummary(x){
  if(!current(x))return "UNAVAILABLE";
  if(trend(x)==="UPTREND")return "UPTREND";
  if(trend(x)==="DOWNTREND"&&momentum(x)==="RISING")
    return "MOMENTUM_IMPROVING_WITHIN_DOWNTREND";
  if(trend(x)==="DOWNTREND")return "DOWNTREND";
  if(momentum(x)==="RISING")return "RISING_MOMENTUM_UNCONFIRMED";
  if(momentum(x)==="FALLING")return "FALLING_MOMENTUM_UNCONFIRMED";
  return "MIXED_OR_UNCONFIRMED";
}
export function describeCrossMarkets({snapshot}={}){
  const i=snapshot?.instruments??{};
  const tech=[i.QQQ,i.NVDA],oils=[i.WTI,i.BRENT],
    rates=[i.US10Y,i.US30Y,i.TLT];
  const techEvidence=evidence(tech),oilEvidence=evidence(oils),
    ratesEvidence=evidence(rates);
  const technology=techEvidence!=="COMPLETE"?"PARTIAL_OR_UNAVAILABLE":
    tech.every(x=>trend(x)==="UPTREND")?"BOTH_UPTREND":
    tech.every(x=>trend(x)==="DOWNTREND"&&momentum(x)==="RISING")?
      "BOTH_MOMENTUM_RECOVERING_WITHIN_DOWNTREND":
    tech.every(x=>trend(x)==="DOWNTREND")?"BOTH_DOWNTREND":"MIXED_OR_UNCONFIRMED";
  const oil=oilEvidence!=="COMPLETE"?"PARTIAL_OR_UNAVAILABLE":
    oils.every(x=>trend(x)==="UPTREND")?"BOTH_CRUDE_UPTREND":
    oils.every(x=>trend(x)==="DOWNTREND")?"BOTH_CRUDE_DOWNTREND":"MIXED_OR_UNCONFIRMED";
  const rate=ratesEvidence!=="COMPLETE"?"PARTIAL_OR_UNAVAILABLE":
    trend(i.US10Y)==="DOWNTREND"&&trend(i.US30Y)==="DOWNTREND"&&trend(i.TLT)==="UPTREND"?
      "YIELDS_DOWN_DURATION_UP":
    trend(i.US10Y)==="UPTREND"&&trend(i.US30Y)==="UPTREND"&&trend(i.TLT)==="DOWNTREND"?
      "YIELDS_UP_DURATION_DOWN":"MIXED_OR_UNCONFIRMED";
  const vix=!current(i.VIX)?"UNAVAILABLE":
    trend(i.VIX)==="DOWNTREND"&&momentum(i.VIX)==="FALLING"?"VOLATILITY_EASING":
    trend(i.VIX)==="UPTREND"&&momentum(i.VIX)==="RISING"?"VOLATILITY_EXPANDING":
    "MIXED_OR_UNCONFIRMED";
  const bitcoin=riskAssetSummary(i.BTC),es=riskAssetSummary(i.ES);
  const groups={
    technology:{status:techEvidence,assessment:technology,members:["QQQ","NVDA"],
      independentVotes:1,reason:"NVDA is a QQQ constituent; do not count as independent evidence."},
    bitcoin:{status:current(i.BTC)?"COMPLETE":"UNAVAILABLE",assessment:bitcoin,members:["BTC"]},
    volatility:{status:current(i.VIX)?"COMPLETE":"UNAVAILABLE",assessment:vix,members:["VIX"]},
    energy:{status:oilEvidence,assessment:oil,members:["WTI","BRENT"],
      context:"Falling oil may mean weaker inflation pressure OR weaker demand; not automatically favorable for ES."},
    rates:{status:ratesEvidence,assessment:rate,members:["US10Y","US30Y","TLT"],
      context:"Treasury bond prices and yields generally move in opposite directions. Daily FRED yields do not count as fresh 4h confirmation."}
  };
  const riskLeadershipWeak=technology==="BOTH_DOWNTREND"&&bitcoin==="DOWNTREND";
  const improving=technology==="BOTH_UPTREND"&&bitcoin==="UPTREND"&&vix==="VOLATILITY_EASING";
  const esConfirmed=es==="UPTREND";
  const overview=improving&&esConfirmed?"BROAD_RECOVERY_EVIDENCE_PRESENT":
    riskLeadershipWeak?"RISK_LEADERSHIP_STILL_WEAK":
    technology==="BOTH_MOMENTUM_RECOVERING_WITHIN_DOWNTREND"?
      "TECH_MOMENTUM_EARLY_UNCONFIRMED":"MIXED_OR_INSUFFICIENT_EVIDENCE";
  return {schema:"engine25.crossMarkets.assessment.v1",mode:"READ_ONLY",
    asOf:snapshot?.asOf??null,esReference:{status:current(i.ES)?"CURRENT":"UNAVAILABLE",assessment:es},
    overview,groups,esVixConfirmation:describeInverseVixConfirmation({es:i.ES,vix:i.VIX}),interpretation:"Descriptive evidence only, without causal attribution, ranking, signals or execution.",
    noExecution:true,noPermissionCreated:true,noJournalWrite:true};
}
