import test from "node:test";
import assert from "node:assert/strict";
import {auditFuturesContractSegments} from "../logic/engine25/crossMarketsContractRollV1.js";
const T=1800000000000,H=14400000;
const make=(root,from=0,count=4)=>({
 resolvedSymbol:root+"Z6",verified:true,contractSpecific:true,
 adjustment:"NONE",timestampType:"OPEN_MS",source:"SYNTHETIC",
 bars:Array.from({length:count},(_,i)=>{
  const time=T+(from+i)*H;
  return {time,endTime:time+H,high:101,low:99,close:100};
 })
});
const check=(instrument,segments)=>auditFuturesContractSegments({
 instrument,segments,nowMs:T+20*H});
test("single verified futures contract with continuous bars is eligible",()=>{
 const a=check("BTC",[make("BTC")]);
 assert.equal(a.status,"SINGLE_CONTRACT_CONTIGUOUS");
 assert.equal(a.isCombinedSeriesEligible,true);
 assert.equal(a.noExecution,true);
});
test("roll crossing is segmented, never combined into synthetic continuous SMI",()=>{
 const first=make("ES",0,4),second=make("ES",4,4);
 second.resolvedSymbol="ESH7";
 const a=check("ES",[first,second]);
 assert.equal(a.status,"SEGMENTED_NOT_COMBINABLE");
 assert.equal(a.isCombinedSeriesEligible,false);
 assert.equal(a.segments.length,2);
});
test("roll overlap is rejected even with distinct valid outright contracts",()=>{
 const first=make("CL",0,4),second=make("CL",3,4);
 second.resolvedSymbol="CLF7";
 const a=check("WTI",[first,second]);
 assert.equal(a.status,"REJECTED");
 assert.equal(a.overlap.length,1);
});
test("missing internal futures candle stays a gap, not a seamless history",()=>{
 const a=make("BTC");
 a.bars=a.bars.filter((_,i)=>i!==2);
 const r=check("BTC",[a]);
 assert.equal(r.status,"SEGMENTED_NOT_COMBINABLE");
 assert.equal(r.gaps.length,1);
});
test("back-adjusted or insufficiently attributed input is rejected",()=>{
 const a=make("BZ");a.adjustment="ADDITIVE";
 const r=check("BRENT",[a]);
 assert.equal(r.status,"REJECTED");
 assert.equal(r.errors[0].reason,"CONTRACT_PROVENANCE_UNVERIFIED");
});
test("forming future bar does not qualify as completed",()=>{
 const a=make("ES");a.bars.at(-1).endTime=T+21*H;
 const r=check("ES",[a]);
 assert.equal(r.status,"REJECTED");
 assert.equal(r.errors[0].reason,"INVALID_OR_UNFINISHED_CONTRACT_BARS");
});
test("wrong product or a spread contract cannot be misidentified as ES",()=>{
 const a=make("MES");
 const b=make("ES");b.resolvedSymbol="ESZ6-ESH7";
 const r=check("ES",[a,b]);
 assert.equal(r.status,"REJECTED");
 assert.equal(r.errors.length,2);
});
test("duplicate or overlapping bars fail provenance validation",()=>{
 const a=make("ES");a.bars.push({...a.bars[1]});
 const r=check("ES",[a]);
 assert.equal(r.status,"REJECTED");
 assert.equal(r.errors[0].reason,"DUPLICATE_OR_OVERLAPPING_CONTRACT_BARS");
});
