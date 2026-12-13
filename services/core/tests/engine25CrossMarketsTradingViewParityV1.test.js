import test from "node:test";
import assert from "node:assert/strict";
import {calculateSMI} from "../logic/engine25/crossMarketsV1.js";
import {compareTradingViewSMI} from "../logic/engine25/crossMarketsTradingViewParityV1.js";
const H=14400000,T=1800000000000;
const bars=Array.from({length:100},(_,i)=>{
  const center=150+Math.sin(i*.4)*8+i*.08;
  return {time:T+i*H,endTime:T+(i+1)*H,
    high:center+3,low:center-3,close:center+Math.cos(i*.25)};
});
function tv(){
 const smi=calculateSMI(bars);
 return bars.map((b,i)=>({...b,smi:smi[i].main,signal:smi[i].signal}));
}
function check(opts={}){return compareTradingViewSMI({instrument:"QQQ",engineBars:bars,
  tradingViewBars:tv(),nowMs:T+100*H,minComparable:20,...opts})}
test("identical completed OHLC and SMI output passes parity",()=>{
 const r=check();
 assert.equal(r.status,"MATCH");
 assert.equal(r.mismatchedSMICount,0);
 assert.ok(r.comparable>=20);
 assert.equal(r.noNetwork,true);
});
test("SMI formula difference is detected without changing OHLC",()=>{
 const modified=tv().map((b,i)=>i===85?{...b,smi:b.smi+.3}:b);
 const r=check({tradingViewBars:modified});
 assert.equal(r.status,"MISMATCH");
 assert.equal(r.mismatchedSMICount,1);
 assert.ok(r.maxMainError>=.3-.000001);
});
test("a different final 4h closing price rejects the candle comparison",()=>{
 const modified=tv().map((b,i)=>i===80?{...b,close:b.close+.1}:b);
 const r=check({tradingViewBars:modified});
 assert.equal(r.status,"REJECTED");
 assert.equal(r.reason,"CANDLE_OR_SESSION_MISMATCH");
});
test("different shortened market session ends reject false parity",()=>{
 const modified=tv().map((b,i)=>i===80?{...b,endTime:b.endTime-3600000}:b);
 const r=check({tradingViewBars:modified});
 assert.equal(r.reason,"CANDLE_OR_SESSION_MISMATCH");
});
test("forming candle is excluded and cannot create apparent parity",()=>{
 const extra={...tv()[99],time:T+100*H,endTime:T+101*H};
 const r=check({tradingViewBars:[...tv(),extra]});
 assert.equal(r.status,"MATCH");
 assert.equal(r.candleCount,100);
});
test("partial exported oscillator cannot falsely pass as comparable",()=>{
 const modified=tv().map((b,i)=>i>=55?{...b,smi:null,signal:null}:b);
 const r=check({tradingViewBars:modified});
 assert.equal(r.status,"INSUFFICIENT");
 assert.equal(r.reason,"TOO_FEW_COMPARABLE_CLOSED_CANDLES");
});
test("a missing history bar cannot be hidden by timestamp intersection",()=>{
 const r=check({tradingViewBars:tv().filter((b,i)=>i!==88)});
 assert.equal(r.status,"REJECTED");
 assert.equal(r.reason,"BAR_COUNT_OR_FINALITY_MISMATCH");
});
test("using 49 instead of 50 K produces detectable output differences",()=>{
 const changed=calculateSMI(bars,{kLength:49,dLength:5,emaLength:5});
 const exported=bars.map((b,i)=>({...b,smi:changed[i].main,signal:changed[i].signal}));
 const r=check({tradingViewBars:exported});
 assert.equal(r.status,"MISMATCH");
 assert.ok(r.mismatchedSMICount>0);
});
