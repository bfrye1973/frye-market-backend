// Engine 25: read-only 1h LEAD study, no SMI, no "alignment" scoring.
// Tests whether a market's completed hourly price move precedes ES hourly
// selloffs, comparing the frequency with ordinary eligible ES hours.
// This cannot establish causality; lagged association ≠ cause.
// Signals formed from bars with source close (assumed open+1h) <= ES
// forecast decision time. No current/future ES bar used in predictors.
const H=3600000;
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const MARKETS=Object.freeze(["BTC","QQQ","NVDA","VIX","TLT"]);
const DIRECTION=Object.freeze({BTC:-1,QQQ:-1,NVDA:-1,VIX:1,TLT:1});
const round=(n,p=3)=>finite(n)?Number(n.toFixed(p)):null;
function cleaned(rows){
 const data=(Array.isArray(rows)?rows:[]).map(b=>({
   time:b?.time>1e12?b.time:b?.time*1000,close:b?.close,
   high:b?.high,low:b?.low
 })).filter(b=>[b.time,b.close,b.high,b.low].every(finite)&&
   b.close>0&&b.high>=b.close&&b.low<=b.close&&b.high>=b.low)
   .sort((a,b)=>a.time-b.time);
 const counts=new Map();
 data.forEach(b=>counts.set(b.time,(counts.get(b.time)||0)+1));
 return data.filter(b=>counts.get(b.time)===1);
}
function pct(a,b){return 100*(a/b-1)}
function stats(rows){
 const events=rows.filter(r=>r.drop).length;
 return {eligibleHours:rows.length,esSelloffs:events,
  selloffRatePct:rows.length?round(events*100/rows.length,1):null};
}
const rateRatio=(a,b)=>a?.selloffRatePct!==null&&b?.selloffRatePct>0?
  round(a.selloffRatePct/b.selloffRatePct,2):null;
const severity=rows=>rows.length?round(rows.reduce((s,r)=>s+r.esReturnPct,0)/rows.length,3):null;
export function studyHourlyCrossMarketLeads({
 series={},esDropThresholdPct=0.30,
 leadHours=[1,2,3],leaderMoveThresholdPct=0.3,
 splitFraction=0.7,maxLeaderAgeHours=2
}={}){
 if(!finite(esDropThresholdPct)||esDropThresholdPct<=0||
   !finite(leaderMoveThresholdPct)||leaderMoveThresholdPct<=0||
   !Array.isArray(leadHours)||leadHours.some(x=>![1,2,3,4,6].includes(x))||
   !finite(splitFraction)||splitFraction<.5||splitFraction>.85||
   !finite(maxLeaderAgeHours)||maxLeaderAgeHours<0||maxLeaderAgeHours>3)
   throw Error("INVALID_LEAD_STUDY_SETTINGS");
 const bars=Object.fromEntries(["ES",...MARKETS].map(id=>[id,cleaned(series[id])]));
 const samples={},coverage={};
 for(const id of ["ES",...MARKETS]){
  const b=bars[id];samples[id]=b.length;
  coverage[id]={first:b[0]?.time??null,last:b.at(-1)?.time??null};
 }
 const state={};
 for(const id of MARKETS){
  state[id]=bars[id].map((b,i)=>{
   const prev=bars[id][i-1];
   // Look back 1h within the provider's independent sessions only.
   return {end:b.time+H,returnPct:prev&&b.time-prev.time===H?
     pct(b.close,prev.close):null};
  }).filter(r=>finite(r.returnPct));
 }
 const rows=[];
 for(let i=1;i<bars.ES.length;i++){
  const previous=bars.ES[i-1],target=bars.ES[i];
  if(target.time-previous.time!==H)continue;
  const decisionAt=previous.time+H;
  const nextEsMovePct=pct(target.close,previous.close);
  const row={t:decisionAt,utcDate:new Date(decisionAt).toISOString().slice(0,10),
   drop:nextEsMovePct<=-esDropThresholdPct,esReturnPct:nextEsMovePct,
   predictors:{}};
  // For each requested lag, use a market bar completed at least lag hours
  // before target ES close; independent exchange sessions are respected by
  // requiring contiguous 1h source movement and bounded age.
  for(const id of MARKETS){
   row.predictors[id]={};
   for(const h of leadHours){
    const requiredAt=decisionAt-(h-1)*H;
    const candidates=state[id].filter(x=>x.end<=requiredAt&&
      x.end>=requiredAt-maxLeaderAgeHours*H);
    const selected=candidates.at(-1);
    const adverse=selected?selected.returnPct*DIRECTION[id]:null;
    row.predictors[id][h]={
      adversePct:adverse,
      occurred:finite(adverse)&&adverse>=leaderMoveThresholdPct,
      observed:finite(adverse)
    };
   }
  }
  rows.push(row);
 }
 const cut=Math.floor(rows.length*splitFraction);
 const analyze=(set)=>{
  const baseline=stats(set);
  const results={};
  for(const id of MARKETS){
   results[id]={};
   for(const h of leadHours){
    const observed=set.filter(r=>r.predictors[id][h].observed);
    const triggered=observed.filter(r=>r.predictors[id][h].occurred);
    const normal=observed.filter(r=>!r.predictors[id][h].occurred);
    const b=stats(observed),t=stats(triggered),n=stats(normal);
    results[id][h]={
      coverageHours:observed.length,
      baselineWhenMarketAvailable:b,
      adverseMoveTriggered:t,
      noAdverseMove:n,
      liftVsSameCoverage:rateRatio(t,b),
      liftVsNonTriggered:rateRatio(t,n),
      avgEsReturnAfterTriggerPct:severity(triggered)
    };
   }
  }
  return {baseline,results};
 };
 return {schema:"engine25.crossMarkets.hourlyLagStudy.v1",
  purpose:"ASSOCIATION_BEFORE_ES_HOURLY_SELLOFF_NOT_CAUSAL_PROOF",
  mode:"READ_ONLY_RESEARCH",usesSMI:false,
  esSelloffThresholdPct:esDropThresholdPct,
  leaderMoveThresholdPct,leadHours,maxLeaderAgeHours,
  assumedCandleClose:"BAR_OPEN_PLUS_1H_UNVERIFIED_EXCHANGE_CALENDAR",
  receivedBarCounts:samples,sourceCoverage:coverage,
  totalEsEvents:rows.length,holdoutStartsAt:rows[cut]?.t??null,
  training:analyze(rows.slice(0,cut)),
  holdout:analyze(rows.slice(cut)),
  caveats:[
   "Returns are computed from actual provider prices; 1h bar finality and sessions are not exchange-calendar certified.",
   "A prior move is an associated leading observation, not verified cause of the ES drop.",
   "Different hours and markets have different coverage; use per-market same-covered-hour baselines.",
   "Price thresholds are preselected exploratory values; not optimized, and not a validated trading signal.",
   "Consecutive hourly observations overlap in information; rates require independent-event validation.",
   "No news, rates announcements, liquidity, positioning or other confounders controlled.",
   "Historical ES single-contract roll provenance unverified; no orders or permissions."
  ],noExecution:true,noPermissionCreated:true,noJournalWrite:true};
}
