// Cross Markets: fixed-rule, point-in-time ES directional holdout study.
// One ES decision per common completed 4h source timestamp. No lookahead.
// This is observational, not a trading strategy or validated forecast.
import {calculateSMI} from "./crossMarketsV1.js";
const FOUR_HOURS=14400000;
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const required=Object.freeze(["ES","BTC","QQQ","NVDA","VIX"]);
function normalizedBars(raw){
 const out=[];
 for(const item of Array.isArray(raw)?raw:[]){
  const time=item?.time>1e12?item.time:item?.time*1000;
  const high=item?.high,low=item?.low,close=item?.close;
  if(!finite(time)||!Number.isInteger(time)||!finite(high)||!finite(low)||
    !finite(close)||high<low||close<low||close>high)continue;
  out.push({time,high,low,close});
 }
 out.sort((a,b)=>a.time-b.time);
 const counts=new Map();
 for(const b of out)counts.set(b.time,(counts.get(b.time)||0)+1);
 return out.filter(b=>counts.get(b.time)===1);
}
const movement=(smi,i)=>{
 const a=smi[i],b=smi[i-1];
 if(!finite(a?.main)||!finite(b?.main))return null;
 return a.main>b.main?"RISING":a.main<b.main?"FALLING":null;
};
const stat=rows=>{
 const n=rows.length,correct=rows.filter(x=>x.correct).length;
 const returns=rows.map(x=>x.movePct);
 return {n,correct,hitRatePct:n?+(100*correct/n).toFixed(1):null,
   meanDirectionalEsMovePct:n?+(returns.reduce((a,b)=>a+b,0)/n).toFixed(3):null};
};
// Entry at the observed close of signal candle; outcome after exactly the
// next contiguous 4h ES candle. This is a modeling assumption, not a fill.
export function evaluateCrossMarketsRealBarBacktest({series={},splitFraction=0.70,
  minWarmup=55,requiredSymbols=required}={}){
 if(!finite(splitFraction)||splitFraction<=0.3||splitFraction>=0.9||
    !Number.isInteger(minWarmup)||minWarmup<51)
   throw Error("INVALID_STUDY_CONFIG");
 const data={},byTime={},details={};
 for(const symbol of requiredSymbols){
  const bars=normalizedBars(series[symbol]);
  const smi=bars.length>=50?calculateSMI(bars):[];
  data[symbol]=bars;
  byTime[symbol]=new Map(bars.map((b,i)=>[b.time,{
    bar:b,i,direction:movement(smi,i),value:smi[i]?.main??null}]));
  details[symbol]={bars:bars.length,
    firstOpen:bars[0]?.time??null,lastOpen:bars.at(-1)?.time??null};
 }
 const es=data.ES,rows=[];
 for(let i=minWarmup;i<es.length-1;i++){
  const bar=es[i],next=es[i+1];
  // No weekend/session closure can be treated as 4h forward price action.
  if(next.time!==bar.time+FOUR_HOURS||bar.close<=0)continue;
  const matches=Object.fromEntries(requiredSymbols.map(sym=>
    [sym,byTime[sym].get(bar.time)||null]));
  if(requiredSymbols.some(sym=>!matches[sym]?.direction))continue;
  const d=Object.fromEntries(requiredSymbols.map(sym=>[sym,matches[sym].direction]));
  const esSide=d.ES==="RISING"?1:-1;
  const vixAgree=(d.ES==="RISING"&&d.VIX==="FALLING")||
    (d.ES==="FALLING"&&d.VIX==="RISING");
  const techAgree=d.QQQ===d.ES&&d.NVDA===d.ES;
  const fullAgree=vixAgree&&techAgree&&d.BTC===d.ES;
  const movePct=100*(next.close/bar.close-1)*esSide;
  rows.push({time:bar.time,esDirection:d.ES,correct:movePct>0,
   movePct,esOnly:true,vixAgree,techAgree,fullAgree});
 }
 // Separate initial discovery period from later, chronological holdout.
 const split=Math.floor(rows.length*splitFraction);
 const subsets={train:rows.slice(0,split),holdout:rows.slice(split)};
 const summarize=x=>({
   allEsDirections:stat(x),
   esVixAgree:stat(x.filter(y=>y.vixAgree)),
   esVixDisagree:stat(x.filter(y=>!y.vixAgree)),
   esVixTechBtcAgree:stat(x.filter(y=>y.fullAgree)),
   techAgree:stat(x.filter(y=>y.techAgree)),
   startOpen:x[0]?.time??null,endOpen:x.at(-1)?.time??null
 });
 return {schema:"engine25.crossMarkets.actualFourHourStudy.v1",mode:"RESEARCH_ONLY",
  timestampBasis:"SAME_OPEN_TIME_UNVERIFIED_TRADING_SESSION_CALENDAR",
  horizon:"NEXT_CONTIGUOUS_4H_ES_CANDLE_CLOSE",
  settings:{kLength:50,dLength:5,emaLength:5},
  instrumentBars:details,
  candidateCount:rows.length,splitIndex:split,
  train:summarize(subsets.train),holdout:summarize(subsets.holdout),
  caveats:["No official exchange-calendar/tradingview bar parity or contract-roll series adjustment.",
  "ES+VIX confirmation is observed same-bar momentum, not a proven precursor.",
  "Repeated consecutive signals are correlated; sample counts are not independent trials.",
  "No fees/slippage/fill simulation or volatility regime correction.",
  "An empty/small holdout means the hypothesis remains unvalidated."],
  noExecution:true,noPermissionCreated:true,noJournalWrite:true};
}
