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
 assert.equal(s[0].main,null);assert.equal(s[50].signal,null);
 assert.ok(s.at(-1).signal!==null);
 assert.ok(Math.abs(s.at(-1).main)<=100.00001);
});
test("confirmed pivots use right-hand candles; no lookahead",()=>{
 const x=[5,4,6,3,7,4,5].map((v,i)=>({time:i,high:v,low:v-2,close:v-1}));
 const early=swingStructure(x.slice(0,5),{left:1,right:2});
 const full=swingStructure(x,{left:1,right:2});
 assert.ok(full.lastHigh?.confirmedAt<=x.at(-1).time);
 assert.ok(early.lastHigh?.time!==4);
});
test("missing and stale markets fail closed; ES never votes",()=>{
 const snapshot=analyzeCrossMarkets({series:{ES:{bars,source:"synthetic"},QQQ:{bars,source:"synthetic"}},nowMs:base+100*H});
 assert.equal(snapshot.instruments.ES.role,"REFERENCE");
 assert.equal(snapshot.instruments.QQQ.status,"CURRENT");
 assert.equal(snapshot.instruments.BTC.status,"UNAVAILABLE");
 assert.equal(snapshot.groups.technology.status,"PARTIAL");
 assert.equal(snapshot.status,"PARTIAL_OR_UNAVAILABLE");
 assert.equal(snapshot.noExecution,true);
});
