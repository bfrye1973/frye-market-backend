/**
 * Engine 8 issue #425: PURE PAPER futures limit-order price eligibility.
 * Does not authorize trades, place orders, write fills, or contact Engine 10.
 * The adapter supplies executable bid/ask quotes, 1m bars and futures session end.
 */
const ms=v=>{const n=Date.parse(v);return Number.isFinite(n)?n:null};
const price=n=>typeof n==="number"&&Number.isFinite(n)&&n>0;
const validSide=s=>s==="BUY"||s==="SELL";
export function assessMarketablePaperLimit({side,limitPrice,quote,decisionAt,maxQuoteAgeMs=5000}){
 const t=ms(decisionAt),q=ms(quote?.observedAt);
 if(!validSide(side)||!price(limitPrice))return {state:"UNKNOWN",reason:"INVALID_LIMIT_ORDER"};
 if(t===null||q===null||q>t||!Number.isFinite(maxQuoteAgeMs)||maxQuoteAgeMs<0||t-q>maxQuoteAgeMs||
    !price(quote?.bid)||!price(quote?.ask)||quote.bid>quote.ask)
   return {state:"UNKNOWN",reason:"FRESH_EXECUTABLE_QUOTE_UNAVAILABLE"};
 const executable=side==="BUY"?quote.ask:quote.bid;
 const marketable=side==="BUY"?executable<=limitPrice:executable>=limitPrice;
 return marketable
  ?{state:"FILLED",reason:"MARKETABLE_LIMIT",fillPrice:executable,filledAt:quote.observedAt}
  :{state:"WORKING",reason:"LIMIT_NOT_MARKETABLE"};
}
/**
 * Require contiguous, fully closed 1-minute candles whose entire intervals
 * begin after order submission. We intentionally ignore the submission minute:
 * OHLC alone cannot prove when within that minute the price was touched.
 * Any coverage gap returns UNKNOWN (never infer an expiry).
 * sessionEndAt must come from an authoritative futures session calendar.
 */
export function assessWorkingPaperLimit({side,limitPrice,submittedAt,sessionEndAt,evaluatedAt,bars}){
 const start=ms(submittedAt),end=ms(sessionEndAt),now=ms(evaluatedAt);
 if(!validSide(side)||!price(limitPrice)||start===null||end===null||now===null||end<=start||!Array.isArray(bars))
  return {state:"UNKNOWN",reason:"INVALID_WORKING_ORDER_INPUT"};
 const first=Math.ceil(start/60000)*60000;
 const window=Math.min(now,end);
 const last=Math.floor(window/60000)*60000-60000;
 const map=new Map();
 for(const bar of bars){
  const a=ms(bar?.startAt),b=ms(bar?.endAt);
  if(a===null||b!==a+60000||a%60000!==0||!price(bar?.low)||!price(bar?.high)||
     bar.low>bar.high||b>now||a>=end)
   return {state:"UNKNOWN",reason:"INVALID_OR_UNCLOSED_MINUTE_BAR"};
  if(map.has(a))return {state:"UNKNOWN",reason:"DUPLICATE_MINUTE_BAR"};
  map.set(a,bar);
 }
 for(let t=first;t<=last;t+=60000){
  const bar=map.get(t);
  if(!bar)return {state:"UNKNOWN",reason:"MINUTE_BAR_COVERAGE_GAP",missingAt:new Date(t).toISOString()};
  if(side==="BUY"?bar.low<=limitPrice:bar.high>=limitPrice)
   return {state:"FILLED",reason:"CLOSED_MINUTE_LIMIT_TOUCHED",fillPrice:limitPrice,
     filledAt:bar.endAt,sourceBarStartAt:bar.startAt};
 }
 if(now>=end){
  if(end%60000!==0)return {state:"UNKNOWN",reason:"SESSION_END_NOT_MINUTE_ALIGNED"};
  return {state:"EXPIRED",reason:"DAY_SESSION_ENDED_UNFILLED",expiredAt:sessionEndAt};
 }
 return {state:"WORKING",reason:"PRICE_NOT_YET_REACHED"};
}
