// Engine25 Cross Markets — exact-bar TradingView SMI parity study.
// Pure, offline. Both series must be independently captured and authenticated
// under their respective rights. Never fetch or commit licensed chart data.
import {calculateSMI,completedBars} from "./crossMarketsV1.js";
const valid=n=>typeof n==="number"&&Number.isFinite(n);
export function compareTradingViewSMI({instrument,engineBars=[],tradingViewBars=[],
  nowMs,timeframeMs=14400000,settings={kLength:50,dLength:5,emaLength:5},
  priceTolerance=0.000001,smiTolerance=0.01,minComparable=20}={}){
  if(!instrument||!valid(nowMs)||!valid(priceTolerance)||priceTolerance<0||
    !valid(smiTolerance)||smiTolerance<0||!Number.isInteger(minComparable)||
    minComparable<1)throw Error("INVALID_PARITY_REQUEST");
  const base={schema:"engine25.crossMarkets.tradingViewParity.v1",
    mode:"OFFLINE_RESEARCH_ONLY",instrument,settings,asOf:nowMs,
    noNetwork:true,noExecution:true};
  if(!Array.isArray(engineBars)||!Array.isArray(tradingViewBars))
    return {...base,status:"REJECTED",reason:"BARS_REQUIRED"};
  const e=completedBars(engineBars,nowMs,timeframeMs);
  const t=completedBars(tradingViewBars,nowMs,timeframeMs);
  // No inner joins that hide missing trading days or different bar cutoffs.
  if(!e.length||e.length!==t.length)
    return {...base,status:"REJECTED",reason:"BAR_COUNT_OR_FINALITY_MISMATCH",
      engineBarCount:e.length,tradingViewBarCount:t.length};
  const bad=[];
  for(let i=0;i<e.length;i++){
    const x=e[i],y=t[i];
    if(x.time!==y.time||x.endTime!==y.endTime||
       ["high","low","close"].some(k=>Math.abs(x[k]-y[k])>priceTolerance))
      bad.push({index:i,engineTime:x.time,tradingViewTime:y.time,
        reason:"CANDLE_OR_SESSION_MISMATCH"});
  }
  if(bad.length)return {...base,status:"REJECTED",
    reason:"CANDLE_OR_SESSION_MISMATCH",mismatches:bad.slice(0,10),
    mismatchCount:bad.length};
  const smi=calculateSMI(e,settings);
  const comparable=[],ineligible=[];
  for(let i=0;i<e.length;i++){
    const actual=tradingViewBars.find(b=>b?.time===e[i].time);
    const lhs=smi[i],rhs=actual?.smi,rhsSignal=actual?.signal;
    if(!valid(lhs?.main)||!valid(lhs?.signal)||!valid(rhs)||!valid(rhsSignal)){
      ineligible.push({time:e[i].time,reason:"SMI_WARMUP_OR_EXPORT_MISSING"});continue;
    }
    const mainError=Math.abs(lhs.main-rhs);
    const signalError=Math.abs(lhs.signal-rhsSignal);
    comparable.push({time:e[i].time,mainError,signalError,
      matches:mainError<=smiTolerance&&signalError<=smiTolerance});
  }
  if(comparable.length<minComparable)return {...base,status:"INSUFFICIENT",
    reason:"TOO_FEW_COMPARABLE_CLOSED_CANDLES",comparable:comparable.length,
    required:minComparable};
  const maxMainError=Math.max(...comparable.map(x=>x.mainError));
  const maxSignalError=Math.max(...comparable.map(x=>x.signalError));
  const mismatched=comparable.filter(x=>!x.matches);
  return {...base,status:mismatched.length?"MISMATCH":"MATCH",
    candleCount:e.length,comparable:comparable.length,
    warmupOrMissingCount:ineligible.length,
    matchingSMICount:comparable.length-mismatched.length,
    mismatchedSMICount:mismatched.length,maxMainError,maxSignalError,
    firstMismatches:mismatched.slice(0,10),
    warning:"Formula parity on identical historical candles is not proof of forecast skill."};
}
