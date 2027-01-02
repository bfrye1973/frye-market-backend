// Historical, point-in-time research on actual, independently timestamped 4h
// bars. No chart-time matching assumption: use the most recent older completed
// leader candle only; its assumed 4h close must occur BEFORE the ES close.
// Source end-time and session calendars are not yet certified: PROVISIONAL.
import {calculateSMI} from "./crossMarketsV1.js";
const H=14400000;
const valid=n=>typeof n==="number"&&Number.isFinite(n);
const ids=["ES","BTC","QQQ","NVDA","VIX"];
const parse=raw=>{
 const bars=[];
 for(const b of Array.isArray(raw)?raw:[]){
  const time=b?.time>1e12?b.time:b?.time*1000;
  if(!valid(time)||!valid(b?.high)||!valid(b?.low)||!valid(b?.close)||
      b.high<b.low||b.close>b.high||b.close<b.low)continue;
  bars.push({time,high:b.high,low:b.low,close:b.close});
 }
 bars.sort((a,b)=>a.time-b.time);
 const count=new Map();bars.forEach(b=>count.set(b.time,(count.get(b.time)||0)+1));
 return bars.filter(b=>count.get(b.time)===1);
};
const direction=(a,b)=>!valid(a?.main)||!valid(b?.main)?null:
 a.main>b.main?"RISING":a.main<b.main?"FALLING":null;
const stats=rows=>{
 const n=rows.length,wins=rows.filter(x=>x.directionalReturnPct>0).length;
 return {samples:n,positive:wins,hitRatePct:n?+(100*wins/n).toFixed(1):null,
  avgDirectionalReturnPct:n?+(rows.reduce((a,b)=>a+b.directionalReturnPct,0)/n).toFixed(3):null,
  uniqueUtcDates:new Set(rows.map(x=>x.utcDate)).size};
};
function report(samples){
 const firstDay=new Set();
 const perDay=samples.filter(x=>{
   if(firstDay.has(x.utcDate))return false;
   firstDay.add(x.utcDate);return true;
 });
 const subsets={
  esBaseline:samples,esVixAgree:samples.filter(x=>x.vixAgree),
  esVixDisagree:samples.filter(x=>x.vixAgree===false),
  fullFiveAgree:samples.filter(x=>x.fullAgree)
 };
 const out={};
 for(const [key,values] of Object.entries(subsets)){
   const daily=perDay.filter(x=>key==="esBaseline"||(
     key==="esVixAgree"?x.vixAgree:
     key==="esVixDisagree"?x.vixAgree===false:x.fullAgree));
   out[key]={allBars:stats(values),firstEligibleBarPerUtcDay:stats(daily),
     baselineSameBars:key==="esBaseline"?null:stats(values)};
 }
 return out;
}
export function evaluateCrossMarketsRealBarBacktest({series={},splitFraction=0.7,
  maxLeaderAgeMs=8*3600000,minWarmup=55}={}){
 if(!valid(splitFraction)||splitFraction<0.5||splitFraction>0.85||
   !valid(maxLeaderAgeMs)||maxLeaderAgeMs<H||
   !Number.isInteger(minWarmup)||minWarmup<51)throw Error("INVALID_STUDY_CONFIG");
 const data={},mom={},counts={};
 for(const id of ids){
  const bars=parse(series[id]);
  data[id]=bars;
  const smi=bars.length>=50?calculateSMI(bars):[];
  mom[id]=bars.map((b,i)=>({
    time:b.time,availableAt:b.time+H,
    smi:smi[i]?.main??null,direction:i?direction(smi[i],smi[i-1]):null
  }));
  counts[id]={bars:bars.length,firstOpen:bars[0]?.time??null,
   lastOpen:bars.at(-1)?.time??null};
 }
 const es=data.ES,validRows=[];const rejection={nonContiguousEs:0,missingEsMomentum:0,missingVix:0,missingFull:0};
 for(let i=minWarmup;i<es.length-1;i++){
  const base=es[i],next=es[i+1],signalAt=base.time+H;
  if(next.time!==base.time+H){rejection.nonContiguousEs++;continue;}
  const ed=mom.ES[i]?.direction;
  if(!ed||base.close<=0){rejection.missingEsMomentum++;continue;}
  const directions={ES:ed};
  for(const id of ids.slice(1)){
    // Historical non-ES candles are not guaranteed identical UTC start.
    // A strictly prior "availableAt" eliminates lookahead. Do not use
    // a potentially forming market bar or any after ES's decision time.
    const eligible=mom[id].filter(x=>x.availableAt<=signalAt&&
      x.availableAt>=signalAt-maxLeaderAgeMs&&x.direction);
    directions[id]=eligible.at(-1)?.direction??null;
  }
  const vixAgree=directions.VIX?
    (ed==="RISING"&&directions.VIX==="FALLING")||
    (ed==="FALLING"&&directions.VIX==="RISING"):null;
  const fullAgree=vixAgree===true&&
    ["BTC","QQQ","NVDA"].every(id=>directions[id]===ed);
  if(vixAgree===null)rejection.missingVix++;
  if(!["BTC","QQQ","NVDA","VIX"].every(id=>directions[id]))rejection.missingFull++;
  const side=ed==="RISING"?1:-1;
  validRows.push({time:base.time,utcDate:new Date(signalAt).toISOString().slice(0,10),
   direction:ed,vixAgree,fullAgree,
   directionalReturnPct:100*side*(next.close/base.close-1)});
 }
 const split=Math.floor(validRows.length*splitFraction);
 const train=validRows.slice(0,split),holdout=validRows.slice(split);
 return {schema:"engine25.crossMarkets.realOHLC4hHoldout.v2",mode:"RESEARCH_ONLY",
  directionRule:"ES_SMI_RISING_EXPECTS_ES_UP; ES_FALLING_EXPECTS_ES_DOWN",
  vixRule:"INVERSE_VIX_SMI_DIRECTION_AT_OR_BEFORE_ES_CLOSE",
  horizon:"ES_NEXT_CONTIGUOUS_4H_BAR",
  assumedBarEnd:"BAR_OPEN_PLUS_4H_UNVERIFIED",
  settings:{kLength:50,dLength:5,emaLength:5},
  instrumentBars:counts,eligibleEsCandles:validRows.length,
  exclusions:rejection,splitOpen:holdout[0]?.time??null,
  train:report(train),holdout:report(holdout),
  caveats:[
   "Actual source OHLC, but 4h candles, exchange session ends and contract rolls NOT independently certified.",
   "No chart-bar timestamp equality assumed; leader candles are strictly known before ES decision.",
   "First eligible ES candle per UTC date reduces repeated samples, but is not an independent episode study.",
   "Repeated 4h momentum observations correlate; success rates are descriptive, not predictive probabilities.",
   "Historical closes assume executable prices without fees/slippage; no trade or permission implied."
  ],noExecution:true,noPermissionCreated:true,noJournalWrite:true};
}
