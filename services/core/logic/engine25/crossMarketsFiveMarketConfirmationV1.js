// Engine25 — five-market directional agreement watcher (read-only).
// Uses PRICE movement, NOT SMI. Five displayed instruments are ES, CME BTC,
// QQQ, NVDA and direct I:VIX, with VIX's direction inverted.
// QQQ/NVDA are correlated observations, not statistically independent votes.
// No permissions, alerts, orders, notification sends or scheduled monitoring.
const H=3600000;
const SYMBOLS=Object.freeze(["ES","BTC","QQQ","NVDA","VIX"]);
const valid=x=>typeof x==="number"&&Number.isFinite(x);
function normalize(raw){
 const items=(Array.isArray(raw)?raw:[]).map(b=>({
  time:valid(b?.time)?(b.time>1e12?b.time:b.time*1000):NaN,
  close:b?.close
 })).filter(b=>valid(b.time)&&valid(b.close)&&b.close>0)
  .sort((a,b)=>a.time-b.time);
 const freq=new Map();items.forEach(b=>freq.set(b.time,(freq.get(b.time)||0)+1));
 return items.filter(b=>freq.get(b.time)===1);
}
function observation(raw,asOfMs,maxAgeMs,requiredBars){
 const b=normalize(raw).filter(x=>x.time+H<=asOfMs);
 if(b.length<requiredBars+1)return {status:"INSUFFICIENT_BARS"};
 const segment=b.slice(-requiredBars-1),last=segment.at(-1);
 if(asOfMs-(last.time+H)>maxAgeMs)return {status:"STALE",lastBarOpen:last.time};
 for(let i=1;i<segment.length;i++){
  if(segment[i].time!==segment[i-1].time+H)
   return {status:"SESSION_GAP",lastBarOpen:last.time};
 }
 const pct=[];
 for(let i=1;i<segment.length;i++){
  const v=100*(segment[i].close/segment[i-1].close-1);
  pct.push(v);
 }
 const allUp=pct.every(v=>v>0),allDown=pct.every(v=>v<0);
 return {status:"CURRENT",lastBarOpen:last.time,
  availableAt:last.time+H,
  direction:allUp?"UP":allDown?"DOWN":"MIXED",
  changesPct:pct.map(x=>Number(x.toFixed(3))),
  totalChangePct:Number((100*(last.close/segment[0].close-1)).toFixed(3))};
}
export function describeFiveMarketDirection({
 series={},asOfMs,nowMs=asOfMs,requiredConsecutiveHours=2,
 maxAgeMs=H,verifiedSessions=false,sourceErrors={}
}={}){
 if(!valid(asOfMs)||!valid(nowMs)||asOfMs>nowMs||
   !Number.isInteger(requiredConsecutiveHours)||
   requiredConsecutiveHours<1||requiredConsecutiveHours>6||
   !valid(maxAgeMs)||maxAgeMs<0||maxAgeMs>2*H)
  throw Error("INVALID_FIVE_MARKET_SETTINGS");
 const members=Object.fromEntries(SYMBOLS.map(k=>[
  k,sourceErrors[k]?
    {status:"UNAVAILABLE",reason:sourceErrors[k]}:
    observation(series[k],asOfMs,maxAgeMs,requiredConsecutiveHours)
 ]));
 // Need ALL five current and independently within common as-of window.
 const ready=SYMBOLS.every(k=>members[k].status==="CURRENT");
 const alignedBull=ready&&SYMBOLS.slice(0,4).every(k=>members[k].direction==="UP")&&
   members.VIX.direction==="DOWN";
 const alignedBear=ready&&SYMBOLS.slice(0,4).every(k=>members[k].direction==="DOWN")&&
   members.VIX.direction==="UP";
 const direction=alignedBull?"BULLISH":alignedBear?"BEARISH":"NONE";
 const eligible=ready&&direction!=="NONE";
 const status=!ready?"UNAVAILABLE":!eligible?"MIXED":
  verifiedSessions===true?"CONFIRMED":"PROVISIONAL";
 return {schema:"engine25.crossMarkets.fiveMarketDirection.v1",
  mode:"READ_ONLY_RESEARCH",usesSMI:false,
  asOf:asOfMs,requiredConsecutiveHours,
  direction,status,
  state:status==="CONFIRMED"?"FIVE_MARKETS_"+direction+"_CONFIRMED":
   status==="PROVISIONAL"?"FIVE_MARKETS_"+direction+"_PROVISIONAL":
   status==="MIXED"?"NO_UNANIMOUS_CONFIRMATION":"DATA_INSUFFICIENT",
  members,allFiveObserved:ready,
  notificationEligible:status==="CONFIRMED",
  notificationSent:false,
  warning:"Same-direction market movement is confirmation of current co-movement, NOT a guarantee of the next ES price move.",
  correlatedTech:"QQQ contains NVDA; five visual checks are not five independent signals.",
  noExecution:true,noPermissionCreated:true,noJournalWrite:true};
}
