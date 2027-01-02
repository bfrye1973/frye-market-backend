import test from "node:test";
import assert from "node:assert/strict";
import {describeIndexBreadthDirection as assess} from "../logic/engine25/crossMarketsIndexBreadthDirectionV1.js";
const H=3600000,T=1800000000000;
const make=(side)=>[0,1,2,3].map(i=>({time:(T-3*H+i*H)/1000,
  close:100+i*side}));
const series=(side)=>({ES:make(side),NDX:make(side),QQQ:make(side),NVDA:make(side),
 VIX:make(-side),DJI:make(side),MDY:make(side),IWM:make(side),
 SPX:make(side)});
const run=(data,extra={})=>assess({series:data,asOfMs:T+H,
 requiredConsecutiveHours:2,verifiedSessions:true,...extra});
test("all owner-selected eight, VIX inverse, bullish",()=>{
 const r=run(series(1));
 assert.equal(r.status,"CONFIRMED");assert.equal(r.direction,"BULLISH");
 assert.equal(r.confirmationGroups,6);assert.equal(r.watched.length,8);
 assert.equal(r.noOrders,true);
});
test("eight markets bearish with inverse VIX",()=>{
 const r=run(series(-1));
 assert.equal(r.status,"CONFIRMED");assert.equal(r.direction,"BEARISH");
});
test("NDX and QQQ conflict => no false Nasdaq group confirmation",()=>{
 const s=series(1);s.QQQ=make(-1);
 assert.equal(run(s).status,"MIXED");
});
test("VIX is not same-direction vote",()=>{
 const s=series(1);s.VIX=make(1);
 assert.equal(run(s).status,"MIXED");
});
test("missing MDY => fail closed",()=>{
 const s=series(1);delete s.MDY;
 const r=run(s);assert.equal(r.status,"UNAVAILABLE");
 assert.ok(r.missing.includes("MDY"));
});
test("SPX optional validation, never extra independent group",()=>{
 const a=run(series(1),{includeSPX:true});
 assert.equal(a.status,"CONFIRMED");assert.equal(a.confirmationGroups,6);
 const s=series(1);s.SPX=make(-1);
 assert.equal(run(s,{includeSPX:true}).status,"MIXED");
 assert.equal(run(s,{includeSPX:false}).status,"CONFIRMED");
});
test("cannot claim verified confirmation when provider session not verified",()=>{
 const r=run(series(1),{verifiedSessions:false});
 assert.equal(r.status,"PROVISIONAL");
});
test("stale or nonconsecutive series do not issue confirmation",()=>{
 const s=series(1);s.DJI=make(1).slice(0,2);
 assert.equal(run(s).status,"UNAVAILABLE");
 const t=series(1);t.IWM[2].time+=5*3600;
 assert.equal(run(t).status,"UNAVAILABLE");
});
test("Bitcoin is excluded from eight selected instruments",()=>{
 const r=run({...series(1),BTC:make(-1)});
 assert.equal(r.status,"CONFIRMED");assert.equal(r.members.BTC,undefined);
});

test("NVDA is REQUIRED for unanimous confirmation",()=>{
 const s=series(1);delete s.NVDA;
 const r=run(s);assert.equal(r.status,"UNAVAILABLE");
 assert.ok(r.missing.includes("NVDA"));
});
test("NVDA conflicts with NDX/QQQ: no confirmation even if other markets agree",()=>{
 const s=series(1);s.NVDA=make(-1);
 const r=run(s);assert.equal(r.status,"MIXED");
 assert.equal(r.groups.NASDAQ.direction,"MIXED");
});
test("NVDA contributes to Nasdaq group rather than additional independent vote",()=>{
 const r=run(series(-1));
 assert.equal(r.confirmationGroups,6);
 assert.deepEqual(r.groups.NASDAQ.symbols,["NDX","QQQ","NVDA"]);
});
