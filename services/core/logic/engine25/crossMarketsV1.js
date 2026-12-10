// Engine 25 Cross Markets v1 — observation only. No network, state, permissions or execution.
// Input: completed OHLC bars with millisecond timestamps. All calculations are point-in-time.
export const CROSS_MARKETS = Object.freeze({
  oil:["WTI","BRENT"], rates:["US10Y","US30Y","TLT"],
  crypto:["BTC"], technology:["QQQ","NVDA"], volatility:["VIX"]
});
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const ema=(values,length)=>{
  let prior=null;const alpha=2/(length+1);
  return values.map((v,i)=>{if(!finite(v)){prior=null;return null;}
    if(prior===null){if(i+1<length||values.slice(i+1-length,i+1).some(x=>!finite(x)))return null;
      prior=mean(values.slice(i+1-length,i+1));return prior;}
    prior=alpha*v+(1-alpha)*prior;return prior;});
};
// TradingView-style SMI: 100 * doubleEMA(close - midpoint(range)) /
// (0.5 * doubleEMA(highest(high)-lowest(low))); signal = EMA(SMI, D length).
// A null is returned until full windows exist; no premature warm-up.
export function calculateSMI(bars,{kLength=50,dLength=5,emaLength=5}={}){
  if(![kLength,dLength,emaLength].every(n=>Number.isInteger(n)&&n>=2))throw Error("INVALID_SMI_SETTINGS");
  const distance=[],range=[];
  for(let i=0;i<bars.length;i++){
    if(i<kLength-1){distance.push(null);range.push(null);continue;}
    const window=bars.slice(i+1-kLength,i+1);
    const high=Math.max(...window.map(x=>x.high)),low=Math.min(...window.map(x=>x.low));
    distance.push(bars[i].close-(high+low)/2);range.push(high-low);
  }
  // EMA on a sequence whose leading values are null: restart exactly at first valid window.
  const smooth=v=>{
    const first=v.findIndex(finite);if(first<0)return v.map(()=>null);
    const out=Array(first).fill(null);const e1=ema(v.slice(first),emaLength);
    const start=e1.findIndex(finite);if(start<0)return v.map(()=>null);
    const e2=ema(e1.slice(start),emaLength);
    return out.concat(Array(start).fill(null),e2);
  };
  const d=smooth(distance),r=smooth(range);
  const main=d.map((v,i)=>finite(v)&&finite(r[i])?(r[i]===0?0:200*v/r[i]):null);
  const start=main.findIndex(finite);
  const sig=start<0?main.map(()=>null):Array(start).fill(null).concat(ema(main.slice(start),dLength));
  return bars.map((b,i)=>({time:b.time,main:finite(main[i])?main[i]:null,
    signal:finite(sig[i])?sig[i]:null}));
}
export function completedBars(input,nowMs,timeframeMs){
  if(!Array.isArray(input)||!finite(nowMs)||!finite(timeframeMs)||timeframeMs<=0)return [];
  const map=new Map();
  for(const b of input){
    if(!b||![b.time,b.high,b.low,b.close].every(finite)||b.high<b.low||
      b.close>b.high||b.close<b.low)continue;
    // Time is OPEN time. Require complete candle, not just an earlier timestamp.
    const endTime=finite(b.endTime)?b.endTime:b.time+timeframeMs;
    if(endTime<=b.time||endTime>b.time+timeframeMs||endTime>nowMs||b.time<0)continue;
    // Duplicate source timestamps are ambiguous: fail closed, do not choose a revision.
    if(map.has(b.time))map.set(b.time,null);else map.set(b.time,{time:b.time,endTime,high:b.high,low:b.low,close:b.close});
  }
  return [...map.values()].filter(Boolean).sort((a,b)=>a.time-b.time);
}
export function swingStructure(bars,{left=2,right=2}={}){
  if(!Number.isInteger(left)||!Number.isInteger(right)||left<1||right<1)throw Error("INVALID_PIVOTS");
  const highs=[],lows=[];
  for(let i=left;i<bars.length-right;i++){
    const w=bars.slice(i-left,i+right+1);
    if(w.every((b,j)=>j===left||bars[i].high>b.high))highs.push({time:bars[i].time,value:bars[i].high,confirmedAt:bars[i+right].endTime??null});
    if(w.every((b,j)=>j===left||bars[i].low<b.low))lows.push({time:bars[i].time,value:bars[i].low,confirmedAt:bars[i+right].time});
  }
  const last=a=>a.at(-1)||null;
  const compare=(a,k)=>a.length<2?"INSUFFICIENT":a.at(-1).value>a.at(-2).value?k==="high"?"HH":"HL":
    a.at(-1).value<a.at(-2).value?k==="high"?"LH":"LL":"EQUAL";
  const high=compare(highs,"high"),low=compare(lows,"low");
  return {high,low,lastHigh:last(highs),lastLow:last(lows),
    state:high==="HH"&&low==="HL"?"UPTREND":high==="LH"&&low==="LL"?"DOWNTREND":"MIXED_OR_UNCONFIRMED"};
}
export function analyzeCrossMarkets({series={},nowMs,timeframeMs=4*3600000,
  settings={kLength:50,dLength:5,emaLength:5},maxAgeMs=2*4*3600000}={}){
  if(!finite(nowMs))throw Error("INVALID_AS_OF");
  const symbols=["ES",...Object.values(CROSS_MARKETS).flat()];
  const instruments={};
  for(const symbol of symbols){
    const item=series[symbol]||{};
    // Providers must identify actual 4h bars. Daily FRED yields cannot be
    // rebranded as intraday candles; cross-market rates remain unavailable
    // until a separate verified intraday yield source is supplied.
    const wrongTimeframe=(item.timeframeMs!==undefined&&item.timeframeMs!==timeframeMs)||
      (item.frequency!==undefined&&item.frequency!=="4h");
    const bars=wrongTimeframe?[]:completedBars(item.bars,nowMs,timeframeMs);
    const last=bars.at(-1),age=last?nowMs-last.endTime:null;
    const isFresh=last&&age>=0&&age<=maxAgeMs;
    const session=item.sessionStatus??"UNVERIFIED";
    if(!isFresh||session!=="OPEN"){
      const reason=wrongTimeframe?"TIMEFRAME_MISMATCH":session==="CLOSED"?"MARKET_SESSION_CLOSED":
        session==="HALTED"?"MARKET_HALTED":session!=="OPEN"?"MARKET_SESSION_UNVERIFIED":
        !last?"NO_COMPLETED_BARS":"STALE_BARS";
      instruments[symbol]={status:wrongTimeframe?"UNAVAILABLE":
        session==="CLOSED"?"SESSION_CLOSED":session==="HALTED"?"SESSION_HALTED":
        session!=="OPEN"?"SESSION_UNVERIFIED":!last?"UNAVAILABLE":"STALE",
        asOf:last?.endTime??null,source:item.source??null,sessionStatus:session,
        role:symbol==="ES"?"REFERENCE":"OBSERVATION",reason};
      continue;
    }
    const smi=calculateSMI(bars,settings);
    const cur=smi.at(-1),prior=smi.at(-2);
    const structure=swingStructure(bars);
    const ready=finite(cur?.main)&&finite(cur?.signal);
    instruments[symbol]={status:ready?"CURRENT":"INSUFFICIENT_HISTORY",asOf:last.endTime,source:item.source??null,
      sessionStatus:session,role:symbol==="ES"?"REFERENCE":"OBSERVATION",price:last.close,structure,
      smi:{...cur,direction:finite(cur.main)&&finite(prior?.main)?
        cur.main>prior.main?"RISING":cur.main<prior.main?"FALLING":"FLAT":"UNAVAILABLE",
        crossover:finite(cur.main)&&finite(cur.signal)&&finite(prior?.main)&&finite(prior?.signal)?
          prior.main<=prior.signal&&cur.main>cur.signal?"UP":
          prior.main>=prior.signal&&cur.main<cur.signal?"DOWN":"NONE":"UNAVAILABLE"}};
  }
  const groups=Object.fromEntries(Object.entries(CROSS_MARKETS).map(([group,ids])=>{
    const valid=ids.filter(id=>instruments[id].status==="CURRENT");
    return [group,{status:valid.length===ids.length?"COMPLETE":valid.length?"PARTIAL":"UNAVAILABLE",
      instruments:ids,available:valid,
      // Descriptive only; NVDA/QQQ are correlated and not counted as independent votes.
      structures:Object.fromEntries(valid.map(id=>[id,instruments[id].structure.state]))}];
  }));
  return {schema:"engine25.crossMarkets.v1",asOf:nowMs,timeframeMs,mode:"READ_ONLY",
    status:Object.values(groups).every(x=>x.status==="COMPLETE")?"COMPLETE":"PARTIAL_OR_UNAVAILABLE",
    instruments,groups,smiSettings:settings,esReference:"ES",
    interpretation:"OBSERVATION_ONLY_NO_CAUSALITY_OR_EXECUTION",noExecution:true,noPermissionCreated:true};
}
