// Engine 25 Cross Markets — isolated historical research, not live trading.
// Events become known only at the close of the bar confirming them.
// This utility measures historical lead/lag; it NEVER emits permissions or orders.
import {calculateSMI,completedBars,swingStructure} from "./crossMarketsV1.js";

const ok=x=>typeof x==="number"&&Number.isFinite(x);
const DIRECTIONS=Object.freeze({SMI_CROSS_UP:"UP",SMI_CROSS_DOWN:"DOWN",
  SWING_HH:"UP",SWING_HL:"UP",SWING_LH:"DOWN",SWING_LL:"DOWN"});

export function extractClosedBarEvents({symbol,bars=[],timeframeMs=14400000,nowMs,
  settings={kLength:50,dLength:5,emaLength:5},pivotLeft=2,pivotRight=2}={}){
  if(!symbol||!ok(nowMs))throw Error("INVALID_REPLAY_INPUT");
  const closed=completedBars(bars,nowMs,timeframeMs);
  if(!closed.length)return [];
  const smi=calculateSMI(closed,settings);
  const events=[];
  const dedupe=new Set();
  const push=(type,knownAt,price,details={})=>{
    if(!ok(knownAt)||knownAt>nowMs)return;
    const key=`${symbol}:${type}:${knownAt}`;
    if(dedupe.has(key))return;
    dedupe.add(key);
    events.push({id:key,symbol,type,direction:DIRECTIONS[type],knownAt,price,...details});
  };
  for(let i=0;i<closed.length;i++){
    const end=closed[i].endTime,now=smi[i],prev=smi[i-1];
    if(ok(now?.main)&&ok(now?.signal)&&ok(prev?.main)&&ok(prev?.signal)){
      if(prev.main<=prev.signal&&now.main>now.signal)push("SMI_CROSS_UP",end,closed[i].close,
        {smiMain:now.main,smiSignal:now.signal});
      else if(prev.main>=prev.signal&&now.main<now.signal)push("SMI_CROSS_DOWN",end,closed[i].close,
        {smiMain:now.main,smiSignal:now.signal});
    }
    // Avoid pivot lookahead: at current close only the candidate right bars
    // behind this close can be considered. Use the same structure engine as live.
    if(i<pivotLeft+pivotRight)continue;
    const structure=swingStructure(closed.slice(0,i+1),{left:pivotLeft,right:pivotRight});
    for(const [side,label] of [["lastHigh","high"],["lastLow","low"]]){
      const pivot=structure[side];
      if(pivot?.confirmedAt!==end)continue;
      const kind=structure[label];
      if(!["HH","HL","LH","LL"].includes(kind))continue;
      push(`SWING_${kind}`,end,closed[i].close,
        {pivotTime:pivot.time,pivotPrice:pivot.value,pivotConfirmedAt:pivot.confirmedAt});
    }
  }
  return events.sort((a,b)=>a.knownAt-b.knownAt||a.id.localeCompare(b.id));
}

export function measureCrossMarketLeadLag({leaderEvents=[],esEvents=[],
  minimumLeadMs=0,maximumLeadMs=6*3600000}={}){
  if(!ok(minimumLeadMs)||!ok(maximumLeadMs)||minimumLeadMs<0||
     maximumLeadMs<minimumLeadMs)throw Error("INVALID_LEAD_WINDOW");
  // Match only direction-consistent, past-to-present observations. This is
  // descriptive historical matching, NOT a predictive hit rate.
  const leader=leaderEvents.filter(e=>e&&ok(e.knownAt)&&["UP","DOWN"].includes(e.direction))
    .sort((a,b)=>a.knownAt-b.knownAt||String(a.id).localeCompare(String(b.id)));
  const es=esEvents.filter(e=>e&&e.symbol==="ES"&&ok(e.knownAt)&&["UP","DOWN"].includes(e.direction))
    .sort((a,b)=>a.knownAt-b.knownAt||String(a.id).localeCompare(String(b.id)));
  const used=new Set(),matched=[];
  for(const follow of es){
    for(let i=leader.length-1;i>=0;i--){
      const lead=leader[i],delta=follow.knownAt-lead.knownAt;
      if(delta<minimumLeadMs||delta>maximumLeadMs||lead.direction!==follow.direction||used.has(i))continue;
      // Do not match ES to itself, or inflate evidence by reusing a lead event.
      if(lead.symbol==="ES")continue;
      used.add(i);
      matched.push({leaderId:lead.id,esId:follow.id,leaderSymbol:lead.symbol,
        direction:follow.direction,leaderKnownAt:lead.knownAt,esKnownAt:follow.knownAt,
        leadMs:delta,leadMinutes:delta/60000});
      break;
    }
  }
  const minutes=matched.map(m=>m.leadMinutes).sort((a,b)=>a-b);
  const median=minutes.length?minutes[Math.floor((minutes.length-1)/2)]:null;
  return {schema:"engine25.crossMarkets.leadLagStudy.v1",mode:"RESEARCH_ONLY",
    leaderEvents:leader.length,esEvents:es.length,matchedEvents:matched.length,
    unmatchedEsEvents:es.length-matched.length,medianLeadMinutes:median,matched,
    caution:"Historical event alignment is not a causal or predictive success rate.",
    noExecution:true,noPermissionCreated:true};
}
