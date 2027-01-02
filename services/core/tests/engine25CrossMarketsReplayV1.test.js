import test from "node:test";
import assert from "node:assert/strict";
import {extractClosedBarEvents,measureCrossMarketLeadLag,gradeHistoricalEsResponse} from "../logic/engine25/crossMarketsReplayV1.js";
const H=4*3600000, T=1800000000000;
const make=(values)=>values.map((v,i)=>({time:T+i*H,endTime:T+(i+1)*H,
 high:v+2,low:v-2,close:v}));
test("does not include events on a forming 4-hour bar",()=>{
 const values=Array.from({length:85},(_,i)=>100+Math.sin(i/5)*8+i*.1);
 const data=make(values);
 const closed=extractClosedBarEvents({symbol:"BTC",bars:data,nowMs:T+80*H});
 const withForming=extractClosedBarEvents({symbol:"BTC",bars:[...data,
 {time:T+85*H,high:999,low:10,close:998}],nowMs:T+80*H});
 assert.deepEqual(withForming,closed);
 assert.ok(closed.every(e=>e.knownAt<=T+80*H));
});
test("pivots are only known when right-hand bars have closed",()=>{
 const values=[5,4,6,3,7,4,5,3,8,4,5];
 const events=extractClosedBarEvents({symbol:"QQQ",bars:make(values),
  nowMs:T+values.length*H,pivotLeft:1,pivotRight:2,
  settings:{kLength:3,dLength:2,emaLength:2}});
 const pivots=events.filter(e=>e.type.startsWith("SWING_"));
 assert.ok(pivots.length>0);
 assert.ok(pivots.every(e=>e.pivotConfirmedAt===e.knownAt));
 assert.ok(pivots.every(e=>e.knownAt>=e.pivotTime+3*H));
});
test("leader event after ES is not misclassified as leading",()=>{
 const lead=[{id:"btc1",symbol:"BTC",type:"SMI_CROSS_UP",direction:"UP",knownAt:T+2*H}];
 const es=[{id:"es1",symbol:"ES",type:"SMI_CROSS_UP",direction:"UP",knownAt:T+H}];
 const out=measureCrossMarketLeadLag({leaderEvents:lead,esEvents:es,maximumLeadMs:3*H});
 assert.equal(out.matchedEvents,0);
});
test("one leader event is not reused for multiple ES confirmations",()=>{
 const lead=[{id:"btc1",symbol:"BTC",type:"SMI_CROSS_UP",direction:"UP",knownAt:T}];
 const es=[{id:"es1",symbol:"ES",type:"SMI_CROSS_UP",direction:"UP",knownAt:T+H},
 {id:"es2",symbol:"ES",type:"SMI_CROSS_UP",direction:"UP",knownAt:T+2*H}];
 const out=measureCrossMarketLeadLag({leaderEvents:lead,esEvents:es,maximumLeadMs:3*H});
 assert.equal(out.matchedEvents,1);
 assert.equal(out.matched[0].leadMinutes,240);
 assert.equal(out.unmatchedEsEvents,1);
});
test("opposite directions and ES-self references never qualify",()=>{
 const es=[{id:"es1",symbol:"ES",type:"SMI_CROSS_UP",direction:"UP",knownAt:T+H}];
 const lead=[{id:"btc1",symbol:"BTC",type:"SMI_CROSS_DOWN",direction:"DOWN",knownAt:T},
  {id:"es0",symbol:"ES",type:"SMI_CROSS_UP",direction:"UP",knownAt:T}];
 assert.equal(measureCrossMarketLeadLag({leaderEvents:lead,esEvents:es}).matchedEvents,0);
});
test("matched lead-lag is descriptive, not an execution instruction",()=>{
 const es=[{id:"es1",symbol:"ES",type:"SWING_HL",direction:"UP",knownAt:T+H}];
 const lead=[{id:"nv1",symbol:"NVDA",type:"SWING_HL",direction:"UP",knownAt:T}];
 const r=measureCrossMarketLeadLag({leaderEvents:lead,esEvents:es,maximumLeadMs:2*H});
 assert.equal(r.matchedEvents,1);
 assert.equal(r.medianLeadMinutes,240);
 assert.equal(r.noExecution,true);
 assert.equal(r.mode,"RESEARCH_ONLY");
});

test("hindsight outcome grading cannot use a future unclosed horizon",()=>{
 const es=make([100,101,102,103,104]);
 const event=[{id:"btc1",symbol:"BTC",direction:"UP",knownAt:T+2*H}];
 const r=gradeHistoricalEsResponse({leaderEvents:event,esBars:es,
 nowMs:T+3*H,horizonMs:2*H});
 assert.equal(r.graded,0);
 assert.equal(r.records[0].reason,"HORIZON_INCOMPLETE");
});
test("retrospective ES follow-through is scored only after full horizon",()=>{
 const es=make([100,101,102,103,104,105]);
 const event=[{id:"btc1",symbol:"BTC",direction:"UP",knownAt:T+2*H}];
 const r=gradeHistoricalEsResponse({leaderEvents:event,esBars:es,
 nowMs:T+6*H,horizonMs:2*H,minAbsoluteMovePct:.1});
 assert.equal(r.graded,1);
 assert.equal(r.directionalFollowThrough,1);
 assert.equal(r.records[0].evaluatedAt,T+4*H);
 assert.equal(r.noExecution,true);
});
test("stale baseline cannot manufacture a predictive result",()=>{
 const es=make([100,101,102,103]);
 const event=[{id:"btc1",symbol:"BTC",direction:"DOWN",knownAt:T+10*H}];
 const r=gradeHistoricalEsResponse({leaderEvents:event,esBars:es,
 nowMs:T+20*H,horizonMs:2*H});
 assert.equal(r.graded,0);
 assert.equal(r.records[0].reason,"NO_FRESH_ES_BASELINE");
});

test("different event families do not generate artificial historical matches",()=>{
 const r=measureCrossMarketLeadLag({
  leaderEvents:[{id:"btc-smi",symbol:"BTC",type:"SMI_CROSS_UP",direction:"UP",knownAt:T}],
  esEvents:[{id:"es-swing",symbol:"ES",type:"SWING_HL",direction:"UP",knownAt:T+H}],
  maximumLeadMs:2*H});
 assert.equal(r.matchedEvents,0);
});
