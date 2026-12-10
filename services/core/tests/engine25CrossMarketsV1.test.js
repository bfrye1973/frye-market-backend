import test from "node:test";
import assert from "node:assert/strict";
import {completedBars,calculateSMI,swingStructure,analyzeCrossMarkets} from "../logic/engine25/crossMarketsV1.js";
const H=4*3600000,base=1_800_000_000_000;
const bars=Array.from({length:100},(_,i)=>({time:base+i*H,high:105+i*.3,low:95+i*.3,close:100+i*.3}));
test("forming bars are excluded and data is not mutated",()=>{
 const now=base+100*H+H/2;
 const input=[...bars,{time:base+100*H,high:140,low:90,close:100}];
 assert.equal(completedBars(input,now,H).length,100);
 assert.equal(input.length,101);
});
test("duplicate timestamp is rejected instead of using ambiguous source revision",()=>{
 const out=completedBars([bars[0],{...bars[0],close:101},bars[1]],base+2*H,H);
 assert.deepEqual(out.map(x=>x.time),[base+H]);
});
test("SMI is bounded for ordinary valid ranges and waits for full history",()=>{
 const s=calculateSMI(bars);
 assert.equal(s[0].main,null);assert.equal(s[48].signal,null);
 assert.ok(Number.isFinite(s[49].main));
 assert.ok(Number.isFinite(s[49].signal));
 assert.ok(s.at(-1).signal!==null);
 assert.ok(Math.abs(s.at(-1).main)<=100.00001);
});
test("confirmed pivots use right-hand candles; no lookahead",()=>{
 const x=[5,4,6,3,7,4,5].map((v,i)=>({time:i,high:v,low:v-2,close:v-1}));
 const early=swingStructure(completedBars(x,5,1),{left:1,right:2});
 const full=swingStructure(completedBars(x,7,1),{left:1,right:2});
 assert.equal(early.lastHigh?.time,undefined);
 assert.equal(full.lastHigh?.time,4);
 assert.equal(full.lastHigh?.confirmedAt,7);
});
test("missing and stale markets fail closed; ES never votes",()=>{
 const snapshot=analyzeCrossMarkets({series:{ES:{bars,source:"synthetic",sessionStatus:"OPEN"},QQQ:{bars,source:"synthetic",sessionStatus:"OPEN"}},nowMs:base+100*H});
 assert.equal(snapshot.instruments.ES.role,"REFERENCE");
 assert.equal(snapshot.instruments.QQQ.status,"CURRENT");
 assert.equal(snapshot.instruments.BTC.status,"UNAVAILABLE");
 assert.equal(snapshot.groups.technology.status,"PARTIAL");
 assert.equal(snapshot.status,"PARTIAL_OR_UNAVAILABLE");
 assert.equal(snapshot.noExecution,true);
});

test("daily Treasury data cannot masquerade as intraday rates",()=>{
 const snapshot=analyzeCrossMarkets({series:{US10Y:{bars,source:"FRED_DGS10",frequency:"1d",sessionStatus:"OPEN"}},nowMs:base+100*H});
 assert.equal(snapshot.instruments.US10Y.status,"UNAVAILABLE");
 assert.equal(snapshot.instruments.US10Y.reason,"TIMEFRAME_MISMATCH");
});
test("a closed or unverifiable market cannot confirm live cross-market alignment",()=>{
 const snapshot=analyzeCrossMarkets({series:{
   QQQ:{bars,source:"synthetic",sessionStatus:"CLOSED"},
   NVDA:{bars,source:"synthetic"}
 },nowMs:base+100*H});
 assert.equal(snapshot.instruments.QQQ.status,"SESSION_CLOSED");
 assert.equal(snapshot.instruments.NVDA.status,"SESSION_UNVERIFIED");
 assert.equal(snapshot.groups.technology.status,"UNAVAILABLE");
});
test("short equity session candle requires explicit actual end time",()=>{
 const b={time:base+99*H,high:120,low:110,close:115,endTime:base+99*H+2*3600000};
 const out=completedBars([b],b.endTime,H);
 assert.equal(out.length,1);
 assert.equal(out[0].endTime,b.endTime);
 assert.deepEqual(completedBars([b],b.endTime-1,H),[]);
});
test("not enough history is not a confirmed SMI reading",()=>{
 const short=bars.slice(-20);
 const snapshot=analyzeCrossMarkets({series:{ES:{bars:short,sessionStatus:"OPEN"}},nowMs:base+100*H});
 assert.equal(snapshot.instruments.ES.status,"INSUFFICIENT_HISTORY");
 assert.equal(snapshot.instruments.ES.smi.direction,"UNAVAILABLE");
});
test("SMI handles a zero-range market without infinity or fake crossover",()=>{
 const flat=bars.map(b=>({...b,high:100,low:100,close:100}));
 const s=calculateSMI(flat);
 assert.equal(s.at(-1).main,0);
 assert.equal(s.at(-1).signal,0);
});

test("TradingView SMI uses %D for double EMA and EMA Length for signal",()=>{
 const b=Array.from({length:45},(_,i)=>{
   const center=120+Math.sin(i*.67)*7+Math.cos(i*.27)*5;
   return {time:base+i*H,high:center+3,low:center-3,close:center+Math.sin(i*.33)*2};
 });
 const k=6,d=2,e=7;
 const out=calculateSMI(b,{kLength:k,dLength:d,emaLength:e});
 // Independent streaming recurrence, with Pine's first-non-na seed.
 let d1=null,d2=null,r1=null,r2=null,signal=null;
 const alphaD=2/(d+1),alphaE=2/(e+1);
 for(let i=k-1;i<b.length;i++){
   const w=b.slice(i+1-k,i+1);
   const hi=Math.max(...w.map(x=>x.high)),lo=Math.min(...w.map(x=>x.low));
   const distance=b[i].close-(hi+lo)/2,width=hi-lo;
   d1=d1===null?distance:alphaD*distance+(1-alphaD)*d1;
   d2=d2===null?d1:alphaD*d1+(1-alphaD)*d2;
   r1=r1===null?width:alphaD*width+(1-alphaD)*r1;
   r2=r2===null?r1:alphaD*r1+(1-alphaD)*r2;
   const main=r2===0?0:200*d2/r2;
   signal=signal===null?main:alphaE*main+(1-alphaE)*signal;
   assert.ok(Math.abs(out[i].main-main)<1e-10);
   assert.ok(Math.abs(out[i].signal-signal)<1e-10);
 }
});
