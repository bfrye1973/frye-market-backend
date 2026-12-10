// Engine 25 Cross Markets — isolated historical research, not live trading.
// Events become known only at the close of the bar confirming them.
// This utility measures historical lead/lag; it NEVER emits permissions or orders.
import {calculateSMI,completedBars,swingStructure} from "./crossMarketsV1.js";

const ok=x=>typeof x==="number"&&Number.isFinite(x);
const DIRECTIONS=Object.freeze({SMI_CROSS_UP:"UP",SMI_CROSS_DOWN:"DOWN",
  SWING_HH:"UP",SWING_HL:"UP",SWING_LH:"DOWN",SWING_LL:"DOWN"});
const family=type=>typeof type==="string"&&type.startsWith("SMI_")?"SMI":
  typeof type==="string"&&type.startsWith("SWING_")?"SWING":null;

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
      if(delta<minimumLeadMs||delta>maximumLeadMs||lead.direction!==follow.direction||
        !family(lead.type)||family(lead.type)!==family(follow.type)||used.has(i))continue;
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


// Separate hindsight-only outcome grader. Event generation above NEVER calls this.
// We grade future ES behavior only in research, and retain data-availability failures.
export function gradeHistoricalEsResponse({leaderEvents=[],esBars=[],nowMs,
  timeframeMs=14400000,horizonMs=2*14400000,maxBaselineAgeMs=14400000,
  maxFollowupDelayMs=14400000,minAbsoluteMovePct=0.1}={}){
  if(!ok(nowMs)||!ok(timeframeMs)||!ok(horizonMs)||!ok(maxBaselineAgeMs)||
    !ok(maxFollowupDelayMs)||!ok(minAbsoluteMovePct)||horizonMs<=0||
    timeframeMs<=0||maxBaselineAgeMs<0||maxFollowupDelayMs<0||minAbsoluteMovePct<0)
    throw Error("INVALID_OUTCOME_WINDOW");
  const bars=completedBars(esBars,nowMs,timeframeMs);
  const records=[];
  for(const e of leaderEvents){
    if(!e||!ok(e.knownAt)||!["UP","DOWN"].includes(e.direction)||e.symbol==="ES")continue;
    const baseline=[...bars].reverse().find(b=>b.endTime<=e.knownAt);
    if(!baseline||e.knownAt-baseline.endTime>maxBaselineAgeMs){
      records.push({eventId:e.id,status:"UNGRADABLE",reason:"NO_FRESH_ES_BASELINE"});continue;
    }
    const target=e.knownAt+horizonMs;
    // An unfinished future window cannot be scored, even if the last price looks favorable.
    if(nowMs<target){
      records.push({eventId:e.id,status:"UNGRADABLE",reason:"HORIZON_INCOMPLETE"});continue;
    }
    const end=bars.find(b=>b.endTime>=target&&b.endTime<=target+maxFollowupDelayMs);
    if(!end){
      records.push({eventId:e.id,status:"UNGRADABLE",reason:"NO_COMPLETED_ES_FOLLOWUP"});continue;
    }
    const window=bars.filter(b=>b.endTime>baseline.endTime&&b.endTime<=end.endTime);
    const pct=100*(end.close/baseline.close-1);
    if(!ok(pct)||baseline.close<=0){
      records.push({eventId:e.id,status:"UNGRADABLE",reason:"INVALID_PRICE"});continue;
    }
    const side=e.direction==="UP"?1:-1,sidePct=side*pct;
    const result=sidePct>=minAbsoluteMovePct?"DIRECTIONAL_FOLLOW_THROUGH":
      sidePct<=-minAbsoluteMovePct?"OPPOSITE_DIRECTION":"INCONCLUSIVE";
    const favorable=window.map(b=>100*side*((side>0?b.high:b.low)/baseline.close-1));
    const adverse=window.map(b=>100*side*((side>0?b.low:b.high)/baseline.close-1));
    records.push({eventId:e.id,status:"GRADED",direction:e.direction,
      baselineAt:baseline.endTime,baselineClose:baseline.close,
      evaluatedAt:end.endTime,evaluationClose:end.close,horizonMs,
      esChangePct:pct,directionalChangePct:sidePct,
      favorableExcursionPct:favorable.length?Math.max(0,...favorable):null,
      adverseExcursionPct:adverse.length?Math.min(0,...adverse):null,
      outcome:result});
  }
  const graded=records.filter(x=>x.status==="GRADED");
  return {schema:"engine25.crossMarkets.historicalOutcomes.v1",mode:"RESEARCH_ONLY",
    total:records.length,graded:graded.length,ungradable:records.length-graded.length,
    directionalFollowThrough:graded.filter(x=>x.outcome==="DIRECTIONAL_FOLLOW_THROUGH").length,
    oppositeDirection:graded.filter(x=>x.outcome==="OPPOSITE_DIRECTION").length,
    inconclusive:graded.filter(x=>x.outcome==="INCONCLUSIVE").length,
    records,warning:"Retrospective grading; overlapping events, sessions and selection bias must be audited. No predictive probability inferred.",
    noExecution:true,noPermissionCreated:true};
}
