import test from "node:test";
import assert from "node:assert/strict";
import {auditExpectedFourHourSlots} from "../logic/engine25/crossMarketsBarContinuityV1.js";
const T=1800000000000,H=14400000,source="QQQ";
const expected=[
 {start:T,end:T+H,verified:true,sourceSymbol:source,sessionId:"day1"},
 {start:T+H,end:T+H+2.5*3600000,verified:true,sourceSymbol:source,sessionId:"day1"},
 // Next eligible session begins after a genuine closure; no gap filling.
 {start:T+24*3600000,end:T+24*3600000+H,verified:true,sourceSymbol:source,sessionId:"day2"}
];
const bars=expected.map(s=>({time:s.start,endTime:s.end,high:101,low:99,close:100}));
const check=(x={})=>auditExpectedFourHourSlots({
 instrument:source,bars,expectedSlots:expected,
 asOfMs:T+26*3600000,calendarVerified:true,sourceVerified:true,...x});
test("complete verified 4h slots accept genuine overnight session closure",()=>{
 const r=check();
 assert.equal(r.status,"COMPLETE");
 assert.equal(r.expected,3);
 assert.equal(r.noExecution,true);
});
test("missing an expected candle rejects a series despite fresh latest candle",()=>{
 const r=check({bars:[bars[0],bars[2]]});
 assert.equal(r.status,"REJECTED");
 assert.equal(r.missing.length,1);
 assert.equal(r.missing[0].sessionId,"day1");
});
test("shortened end-of-session candle with wrong close is not silently accepted",()=>{
 const wrong=bars.map((b,i)=>i===1?{...b,endTime:b.time+H}:b);
 const r=check({bars:wrong});
 assert.equal(r.status,"REJECTED");
 assert.equal(r.missing.length,1);
 assert.equal(r.unexpected.length,1);
});
test("unverified calendar cannot provide an apparent successful SMI history",()=>{
 const r=check({calendarVerified:false});
 assert.equal(r.status,"UNVERIFIED");
});
test("duplicate bars and unexpected future timestamp fail closed",()=>{
 const r=check({bars:[...bars,bars[1],{
 time:T+48*3600000,endTime:T+48*3600000+H,high:101,low:99,close:100
 }]});
 assert.equal(r.status,"REJECTED");
 assert.equal(r.duplicates.length,1);
 assert.ok(r.malformedCount>=1);
});
test("bad overlapping calendar expected slots reject without inferring a schedule",()=>{
 const slots=expected.map(s=>({...s}));
 slots[1].start=T+H-3600000;
 const r=check({expectedSlots:slots});
 assert.equal(r.status,"REJECTED");
 assert.equal(r.reason,"OVERLAPPING_EXPECTED_SLOTS");
});
test("unplanned observed bar cannot be hidden by matching only known timestamps",()=>{
 const r=check({bars:[...bars,{
   time:T+10*3600000,endTime:T+11*3600000,high:101,low:99,close:100
 }]});
 assert.equal(r.status,"REJECTED");
 assert.equal(r.unexpected.length,1);
});
