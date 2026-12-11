// Engine 25 — isolated, price-only ES hourly selloff event investigations.
// This does NOT identify causes. Reports which already completed market moves
// precede ES selloff onsets, and compares them with non-selloff control hours.
// No SMI, futures orders, permissions, score changes, network or writes.
const H=3600000;
const MARKETS=["BTC","QQQ","NVDA","VIX","TLT"];
const FIXED_THRESHOLDS={BTC:0.5,QQQ:0.3,NVDA:0.5,VIX:1.0,TLT:0.2};
const sign={BTC:-1,QQQ:-1,NVDA:-1,VIX:1,TLT:1};
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const round=(x,p=2)=>finite(x)?Number(x.toFixed(p)):null;
const percent=(a,b)=>100*(a/b-1);
function normalize(data){
 const a=[];
 for(const b of Array.isArray(data)?data:[]){
  const time=finite(b?.time)?(b.time>1e12?b.time:b.time*1000):NaN;
  if(![time,b?.open,b?.high,b?.low,b?.close].every(finite)||
     b.low>b.high||b.open>b.high||b.open<b.low||
     b.close>b.high||b.close<b.low||b.close<=0)continue;
  a.push({time,open:b.open,high:b.high,low:b.low,close:b.close});
 }
 a.sort((x,y)=>x.time-y.time);
 const count=new Map();
 a.forEach(b=>count.set(b.time,(count.get(b.time)||0)+1));
 return a.filter(b=>count.get(b.time)===1);
}
function cleanMovements(bars){
 const moves=[];
 for(let i=1;i<bars.length;i++){
  const prev=bars[i-1],b=bars[i];
  if(b.time-prev.time!==H)continue;
  moves.push({start:b.time,end:b.time+H,pct:percent(b.close,prev.close)});
 }
 return moves;
}
const summary=xs=>({hours:xs.length,selloffs:xs.filter(x=>x.selloff).length,
 selloffRatePct:xs.length?round(xs.filter(x=>x.selloff).length*100/xs.length,1):null});
function classify(moves,cutoff,windowHours,threshold,s){
 const prior=moves.filter(m=>m.end<=cutoff&&m.end>cutoff-windowHours*H);
 const trigger=prior.filter(m=>m.pct*s>=threshold);
 const earliest=trigger[0]??null;
 const recent=trigger.at(-1)??null;
 return {available:prior.length>0,
  observedHours:prior.length,
  triggered:trigger.length>0,
  firstMoveAt:earliest?.end??null,
  leadHours:earliest?round((cutoff-earliest.end)/H,2):null,
  lastMoveAt:recent?.end??null,
  firstMovePct:round(earliest?.pct??NaN,3),
  largestAdversePct:prior.length?round(Math.max(...prior.map(m=>m.pct*s)),3):null};
}
function stats(cohort,market){
 const ready=cohort.filter(x=>x.markets[market].available);
 const warning=ready.filter(x=>x.markets[market].triggered);
 return {
  eligible:ready.length,warningHours:warning.length,
  warningRatePct:ready.length?round(100*warning.length/ready.length,1):null,
  medianLeadHours:warning.length?
    round(warning.map(x=>x.markets[market].leadHours).sort((a,b)=>a-b)[Math.floor((warning.length-1)/2)],2):null};
}
function nonOverlapping(samples,minGapHours){
 const out=[],gap=minGapHours*H;
 for(const s of samples){
  if(!out.length||s.time-out.at(-1).time>=gap)out.push(s);
 }
 return out;
}
export function investigateHourlyEsSelloffs({series={},
 esSelloffThresholdPct=.3,lookbackHours=6,minGapHours=6,
 thresholds=FIXED_THRESHOLDS}={}){
 if(!finite(esSelloffThresholdPct)||esSelloffThresholdPct<=0||
    !Number.isInteger(lookbackHours)||lookbackHours<1||lookbackHours>12||
    !Number.isInteger(minGapHours)||minGapHours<1||minGapHours>24||
    MARKETS.some(k=>!finite(thresholds[k])||thresholds[k]<=0))
  throw Error("INVALID_EVENT_STUDY_CONFIG");
 const bars=Object.fromEntries(["ES",...MARKETS].map(k=>[k,normalize(series[k])]));
 const moves=Object.fromEntries(MARKETS.map(k=>[k,cleanMovements(bars[k])]));
 const events=[],controls=[];
 const es=bars.ES;
 for(let i=2;i<es.length;i++){
  const prev=es[i-1],target=es[i],before=es[i-2];
  if(target.time-prev.time!==H||prev.time-before.time!==H)continue;
  const returnPct=percent(target.close,prev.close);
  const selloff=returnPct<=-esSelloffThresholdPct;
  const cutoff=target.time; // bar OPEN: signals must predate selloff candle
  const markets=Object.fromEntries(MARKETS.map(k=>
   [k,classify(moves[k],cutoff,lookbackHours,thresholds[k],sign[k])]));
  const item={time:cutoff,selloff,esReturnPct:round(returnPct,3),
    esWasAlreadyFalling:prev.close<before.close,
    priorEsReturnPct:round(percent(prev.close,before.close),3),
    utcHour:new Date(cutoff).getUTCHours(),markets};
  // Don't label contemporaneous VIX as a preceding lead.
  if(selloff)events.push(item);
  else controls.push(item);
 }
 const distinct=nonOverlapping(events,minGapHours);
 // Restrict all controls to >=minGap from selloff events; avoids indexing a
 // continuing selloff (future target outcome) as a clean normal baseline.
 const cleanControls=controls.filter(c=>events.every(e=>
  Math.abs(c.time-e.time)>=minGapHours*H));
 const controlEvents=nonOverlapping(cleanControls,minGapHours);
 // Match each incident to one distinct control at the SAME UTC clock hour
 // with same prior ES direction and 6h separation from all ES selloffs.
 // Pairwise market statistics additionally demand observations in both cases.
 const reserved=new Set();
 const matchedPairs=[];
 for(const event of distinct){
   const indexed=controlEvents.map((control,index)=>({control,index}))
     .filter(({control,index})=>!reserved.has(index)&&
       control.utcHour===event.utcHour&&
       control.esWasAlreadyFalling===event.esWasAlreadyFalling)
     .sort((a,b)=>Math.abs(a.control.time-event.time)-
       Math.abs(b.control.time-event.time));
   if(!indexed.length)continue;
   const best=indexed[0];reserved.add(best.index);
   matchedPairs.push({event,control:best.control});
 }
 const matchedMarketComparisons=Object.fromEntries(MARKETS.map(k=>{
   const pairs=matchedPairs.filter(p=>
     p.event.markets[k].available&&p.control.markets[k].available);
   const esWarning=pairs.filter(p=>p.event.markets[k].triggered).length;
   const controlWarning=pairs.filter(p=>p.control.markets[k].triggered).length;
   return [k,{matchedPairs:pairs.length,
     eventWarnings:esWarning,controlWarnings:controlWarning,
     eventWarningPct:pairs.length?round(100*esWarning/pairs.length,1):null,
     controlWarningPct:pairs.length?round(100*controlWarning/pairs.length,1):null}];
 }));
 const comparisons=Object.fromEntries(MARKETS.map(k=>[k,{
  selloffEvents:stats(distinct,k),controlEvents:stats(controlEvents,k),
  // Descriptive; never claim conditional probabilities/causality.
  warningRateDifferencePoints:round(
   (stats(distinct,k).warningRatePct??NaN)-
   (stats(controlEvents,k).warningRatePct??NaN),1)
 }]));
 return {schema:"engine25.crossMarkets.hourlySelloffEventInvestigation.v1",
  mode:"READ_ONLY_RESEARCH",usesSMI:false,
  eventDefinition:`ES hourly close-to-close <= -${esSelloffThresholdPct}%`,
  predictionCutoff:"ES_SELLOFF_BAR_OPEN_ONLY",
  eventGapHours:minGapHours,lookbackHours,thresholds,
  marketDirection:"BTC/QQQ/NVDA price fall; VIX/TLT price rise",
  sourceBars:Object.fromEntries(Object.entries(bars).map(([k,v])=>[k,v.length])),
  allEligibleSelloffHours:events.length,
  independentGapSelloffEvents:distinct.length,
  gapSeparatedCleanControlHours:controlEvents.length,
  matchedSameUtcHourAndPriorEsDirectionPairs:matchedPairs.length,
  matchedMarketComparisons,
  esDecliningBeforeOnset:distinct.filter(e=>e.esWasAlreadyFalling).length,
  esFlatOrRisingBeforeOnset:distinct.filter(e=>!e.esWasAlreadyFalling).length,
  comparisons,
  // Aggregate data, not raw licensed OHLC. Timestamps and derived price
  // changes allow independent review of the actual identified selloffs.
  selloffCases:distinct.map(e=>({
   onsetOpen:new Date(e.time).toISOString(),
   esDropPct:e.esReturnPct,priorEsHourPct:e.priorEsReturnPct,
   esAlreadyFalling:e.esWasAlreadyFalling,
   leaders:Object.fromEntries(MARKETS.map(k=>[k,{
    observed:e.markets[k].available,
    warning:e.markets[k].triggered,
    firstLeadHours:e.markets[k].leadHours,
    firstMovePct:e.markets[k].firstMovePct,
    maxAdversePct:e.markets[k].largestAdversePct
   }]))
  })),
  caveats:[
   "Bar end assumed open+1h; 1h provider timezone/session closes not exchange-certified.",
   "Strong preceding move is not proof of causality: common news/liquidity may move both assets.",
   "Close-to-close event may not mark true onset; we flag whether ES was already falling.",
   "Gap separation reduces correlated episodes but does not establish independent trials.",
   "Per-market coverage differs; no missing-data proxy is substituted.",
   "Unmatched controls are gap-separated normal hours; additional matched pairs use same UTC hour and prior ES direction but do not control for market regime or news.",
   "Fixed threshold magnitudes are exploratory and results cannot be used as trading win rates."
  ],noExecution:true,noPermissionCreated:true,noJournalWrite:true};
}
