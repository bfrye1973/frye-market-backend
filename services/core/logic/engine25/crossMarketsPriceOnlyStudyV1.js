// Engine25 Cross Markets — NO SMI. Price-only historical comparison.
// Actual source OHLC via existing read-only route, never production trading.
// Signal: ES prior contiguous 4h close-to-close direction.
// Inverse VIX: VIX latest available 4h close-to-close direction is opposite.
// Other markets: BTC/QQQ/NVDA latest available close-to-close direction agrees.
// The NEXT contiguous ES 4h closing move is measured *after* signal time.
// All candle ends are assumed open+4h until independently calendar-verified.
const H=14_400_000;
const symbols=Object.freeze(["ES","BTC","QQQ","NVDA","VIX"]);
const finite=x=>typeof x==="number"&&Number.isFinite(x);
function parseBars(rows){
 const arr=[];
 for(const b of Array.isArray(rows)?rows:[]){
  const time=finite(b?.time)?(b.time>1e12?b.time:b.time*1000):NaN;
  if(!finite(time)||!finite(b?.high)||!finite(b?.low)||!finite(b?.close)||
     b.high<b.low||b.close>b.high||b.close<b.low)continue;
  arr.push({time,high:b.high,low:b.low,close:b.close});
 }
 arr.sort((a,b)=>a.time-b.time);
 const count=new Map();
 for(const b of arr)count.set(b.time,(count.get(b.time)||0)+1);
 return arr.filter(b=>count.get(b.time)===1);
}
const direction=(newer,older)=>
 newer>older?"RISING":newer<older?"FALLING":null;
const stat=rows=>{
 const n=rows.length,wins=rows.filter(x=>x.correct).length;
 return {samples:n,correct:wins,hitRatePct:n?+(100*wins/n).toFixed(1):null,
   avgDirectionalEsMovePct:n?+(
     rows.reduce((sum,r)=>sum+r.movePct,0)/n).toFixed(3):null,
   utcDates:new Set(rows.map(r=>r.utcDate)).size};
};
const firstDaily=rows=>{
 const seen=new Set();return rows.filter(r=>{
  if(seen.has(r.utcDate))return false;seen.add(r.utcDate);return true;
 });
};
function summarized(rows){
 const cohorts={
  esOnly:rows,
  esWithVixAvailable:rows.filter(r=>r.vixAgree!==null),
  inverseVixAgrees:rows.filter(r=>r.vixAgree===true),
  inverseVixDisagrees:rows.filter(r=>r.vixAgree===false),
  fiveMarketsAgree:rows.filter(r=>r.fiveAgree),
  fiveMarketsAvailable:rows.filter(r=>r.allAvailable)
 };
 return Object.fromEntries(Object.entries(cohorts).map(([key,part])=>[
  key,{everyEligibleBar:stat(part),firstEligibleBarPerUtcDay:stat(firstDaily(part))}
 ]));
}
export function evaluatePriceOnlyCrossMarkets({series={},splitFraction=0.7,
  minWarmup=55,maxOtherAgeMs=8*3600000}={}){
 if(!finite(splitFraction)||splitFraction<.5||splitFraction>.85||
   !Number.isInteger(minWarmup)||minWarmup<2||
   !finite(maxOtherAgeMs)||maxOtherAgeMs<H||maxOtherAgeMs>24*3600000)
   throw Error("INVALID_PRICE_STUDY_SETTINGS");
 const data={},mom={},instrumentBars={};
 for(const id of symbols){
  const bars=parseBars(series[id]);
  data[id]=bars;
  instrumentBars[id]={count:bars.length,
    firstOpen:bars[0]?.time??null,lastOpen:bars.at(-1)?.time??null};
  mom[id]=bars.map((b,i)=>{
   // A gap makes direction ambiguous until the previous two source bars
   // are part of one continuous eligible 4h window.
   const previous=bars[i-1],continuous=previous&&b.time===previous.time+H;
   return {asOf:b.time+H,dir:continuous?direction(b.close,previous.close):null};
  });
 }
 const rows=[],rejected={nonContiguousEs:0,flatEs:0,missingVix:0,missingFull:0};
 const es=data.ES;
 for(let i=minWarmup;i<es.length-1;i++){
  const prev=es[i-1],base=es[i],next=es[i+1];
  if(base.time!==prev.time+H||next.time!==base.time+H||
     base.close<=0){rejected.nonContiguousEs++;continue;}
  const signal=mom.ES[i]?.dir;
  if(!signal){rejected.flatEs++;continue;}
  const signalAt=base.time+H;
  const directions={ES:signal};
  for(const id of symbols.slice(1)){
   // Last strictly eligible bar available BEFORE or by ES signal close.
   const eligible=mom[id].filter(x=>x.asOf<=signalAt&&
     x.asOf>=signalAt-maxOtherAgeMs&&x.dir!==null);
   directions[id]=eligible.at(-1)?.dir??null;
  }
  const vixAgree=directions.VIX===null?null:
    directions.VIX!==directions.ES;
  const allAvailable=symbols.slice(1).every(id=>directions[id]!==null);
  const fiveAgree=allAvailable&&vixAgree===true&&
    ["BTC","QQQ","NVDA"].every(id=>directions[id]===directions.ES);
  if(vixAgree===null)rejected.missingVix++;
  if(!allAvailable)rejected.missingFull++;
  const side=signal==="RISING"?1:-1;
  const movePct=100*side*(next.close/base.close-1);
  rows.push({time:base.time,utcDate:new Date(signalAt).toISOString().slice(0,10),
    correct:movePct>0,movePct,vixAgree,fiveAgree,allAvailable});
 }
 const split=Math.floor(rows.length*splitFraction);
 return {schema:"engine25.crossMarkets.priceOnlyHistoricalStudy.v1",
  mode:"RESEARCH_ONLY",smiUsed:false,
  rule:"ES_CANDLE_CLOSE_DIRECTION_WITH_INVERSE_VIX_AND_TECH_BTC_PRICE_CONFIRMATION",
  horizon:"NEXT_CONTIGUOUS_ES_4H_CLOSE",asOfPolicy:"LAST_QUALIFIED_COMPLETED_PRICE_BAR",
  assumedEnd:"OPEN_PLUS_FOUR_HOURS_UNVERIFIED",
  instrumentBars,eligibleRows:rows.length,splitAt:rows[split]?.time??null,
  rejected,train:summarized(rows.slice(0,split)),
  holdout:summarized(rows.slice(split)),
  caveats:["Real historical OHLC, but source 4h end times and trading-session calendars are not independently verified.",
   "Single current ES outright contract selected by route; no verified roll-adjusted back-history.",
   "Consecutive 4h observations are correlated; date-level summaries do not prove statistical independence.",
   "Signal assumes candle close is tradable; fills, fees and slippage not modeled.",
   "VIX is generally inverse, not guaranteed; observed associations do not prove predictive causality."],
  noExecution:true,noPermissionCreated:true,noJournalWrite:true};
}
