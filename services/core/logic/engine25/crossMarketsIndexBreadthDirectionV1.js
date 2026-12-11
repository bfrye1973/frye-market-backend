// Engine25 candidate cross-index direction confirmation, price only (no SMI).
// Owner-selected: ES, NDX, QQQ, NVDA, VIX, DJI, MDY, IWM; SPX optional.
// All 8 displayed choices must agree for a unanimous message.
// Distinct breadth groups avoid counting NDX/QQQ/NVDA or ES/SPX as independent.
// Works strictly on known, completed, consecutive 1h candles;
// exchange-calendar finality is an external gate, never assumed in production.
const H=3600000;
const CORE=Object.freeze(["ES","NDX","QQQ","NVDA","VIX","DJI","MDY","IWM"]);
const REQUIRED_GROUPS=Object.freeze({SP:["ES"],NASDAQ:["NDX","QQQ","NVDA"],VOLATILITY:["VIX"],BLUECHIP:["DJI"],MIDCAP:["MDY"],SMALLCAP:["IWM"]});
const valid=x=>typeof x==="number"&&Number.isFinite(x);
const parse=bars=>{
 const ordered=(Array.isArray(bars)?bars:[]).map(x=>({
   time:valid(x?.time)?(x.time>1e12?x.time:x.time*1000):NaN,
   close:x?.close
 })).filter(x=>valid(x.time)&&valid(x.close)&&x.close>0)
 .sort((a,b)=>a.time-b.time);
 const count=new Map();
 ordered.forEach(b=>count.set(b.time,(count.get(b.time)||0)+1));
 return ordered.filter(x=>count.get(x.time)===1);
};
function directionAt(bars,asOfMs,needed,maxAgeMs){
 const completed=parse(bars).filter(b=>b.time+H<=asOfMs);
 if(completed.length<needed+1)return {status:"INSUFFICIENT_HISTORY"};
 const section=completed.slice(-needed-1);
 const last=section.at(-1),availableAt=last.time+H;
 if(asOfMs-availableAt>maxAgeMs)return {status:"STALE",availableAt};
 if(section.some((b,i)=>i>0&&b.time-section[i-1].time!==H))
   return {status:"SESSION_GAP",availableAt};
 const changes=section.slice(1).map((b,i)=>b.close/section[i].close-1);
 const up=changes.every(n=>n>0),down=changes.every(n=>n<0);
 return {status:"CURRENT",availableAt,
  direction:up?"UP":down?"DOWN":"MIXED",
  changePct:+(100*(last.close/section[0].close-1)).toFixed(3)};
}
export function describeIndexBreadthDirection({
 series={},asOfMs,requiredConsecutiveHours=2,maxAgeMs=H,
 verifiedSessions=false,includeSPX=false,sourceErrors={}
}={}){
 if(!valid(asOfMs)||!Number.isInteger(requiredConsecutiveHours)||
  requiredConsecutiveHours<1||requiredConsecutiveHours>6||
  !valid(maxAgeMs)||maxAgeMs<0||maxAgeMs>2*H)
  throw Error("INVALID_BREADTH_SETTINGS");
 const instruments=[...CORE,...includeSPX?["SPX"]:[]];
 const members=Object.fromEntries(instruments.map(id=>[id,
  sourceErrors[id]?{status:"UNAVAILABLE",reason:sourceErrors[id]}:
  directionAt(series[id],asOfMs,requiredConsecutiveHours,maxAgeMs)
 ]));
 const groups=Object.fromEntries(Object.entries(REQUIRED_GROUPS).map(([group,names])=>{
   const missing=names.some(id=>members[id].status!=="CURRENT");
   const dirs=names.map(id=>members[id].direction==="MIXED"?"MIXED":
      id==="VIX"?members[id].direction==="UP"?"DOWN":"UP":members[id].direction);
   return [group,{symbols:names,status:missing?"UNAVAILABLE":"CURRENT",
    direction:missing?"UNAVAILABLE":dirs.every(d=>d==="UP")?"UP":
      dirs.every(d=>d==="DOWN")?"DOWN":"MIXED"}];
 }));
 const missing=instruments.filter(id=>members[id].status!=="CURRENT");
 const effective=Object.values(groups).map(g=>g.direction);
 const aligned=missing.length===0&&effective.every(d=>d==="UP")?"BULLISH":
   missing.length===0&&effective.every(d=>d==="DOWN")?"BEARISH":"NONE";
 // SPX is optional confirmation of the SAME S&P complex, not an extra vote.
 const optionalSpSupports=!includeSPX||(
  members.SPX?.status==="CURRENT"&&
  members.SPX.direction===(aligned==="BULLISH"?"UP":aligned==="BEARISH"?"DOWN":null));
 const result=aligned!=="NONE"&&optionalSpSupports;
 const status=missing.length?"UNAVAILABLE":result?
   verifiedSessions?"CONFIRMED":"PROVISIONAL":"MIXED";
 return {schema:"engine25.crossMarkets.indexBreadthDirection.v1",
  mode:"READ_ONLY_RESEARCH",usesSMI:false,
  asOf:asOfMs,requiredConsecutiveHours,
  watched:instruments,members,groups,missing,
  direction:result?aligned:"NONE",status,
  state:status==="CONFIRMED"?aligned+"_BROAD_MARKET_CONFIRMATION":
   status==="PROVISIONAL"?aligned+"_BROAD_MARKET_PROVISIONAL":
    status==="MIXED"?"MARKETS_NOT_UNANIMOUS":"SOURCE_UNAVAILABLE",
  optionalSPX:includeSPX,
  confirmationGroups:6,
  correlationNote:"ES/SPX are the same S&P complex; NDX/QQQ/NVDA are correlated Nasdaq/technology evidence counted as one group.",
  noTradingAction:true,noNotificationSent:true,noOrders:true,
  noPermissionCreated:true,noJournalWrite:true,
  warning:"Agreement describes currently observed breadth, not certainty about future ES direction."};
}
