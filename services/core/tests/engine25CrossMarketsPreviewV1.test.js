import test from "node:test";
import assert from "node:assert/strict";
import {buildCrossMarketsPreviewV1} from "../logic/engine25/crossMarketsPreviewV1.js";
const T=1800000000000,H=14400000;
const bars=Array.from({length:90},(_,i)=>({
 time:T+i*H,high:105+i*.2,low:95+i*.2,close:100+i*.2
}));
const packet={verified:true,proxy:false,provider:"TEST_FIXTURE",
 sourceSymbol:"QQQ",timeframeMs:H,timestampType:"OPEN_MS",
 sessionStatus:"OPEN",bars};
test("Cross Markets preview is off by default and does not evaluate data",()=>{
 const r=buildCrossMarketsPreviewV1({packets:{QQQ:packet},nowMs:"invalid"});
 assert.equal(r.status,"DISABLED");
 assert.equal(r.enabled,false);
 assert.equal(r.noProviderCalls,true);
 assert.equal(r.observation,undefined);
});
test("preview flag still rejects missing as-of time",()=>{
 const r=buildCrossMarketsPreviewV1({
 flags:{ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED:"YES"},nowMs:undefined
 });
 assert.equal(r.status,"UNAVAILABLE");
 assert.equal(r.reason,"INVALID_AS_OF");
});
test("enabled preview stays read-only when other markets are missing",()=>{
 const r=buildCrossMarketsPreviewV1({
 flags:{ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED:"YES"},nowMs:T+90*H,
 packets:{QQQ:packet}});
 assert.equal(r.enabled,true);
 assert.equal(r.observation.instruments.QQQ.status,"CURRENT");
 assert.equal(r.observation.instruments.BTC.status,"UNAVAILABLE");
 assert.equal(r.assessment.groups.technology.status,"PARTIAL");
 assert.equal(r.assessment.overview,"MIXED_OR_INSUFFICIENT_EVIDENCE");
 assert.equal(r.noExecution,true);
 assert.equal(r.noExistingScoresChanged,true);
 assert.equal(r.providerConnectionsOpened,0);
});
test("bad indicator settings cannot produce an optimistic output",()=>{
 const r=buildCrossMarketsPreviewV1({
 flags:{ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED:"YES"},nowMs:T+90*H,
 smiSettings:{kLength:0,dLength:5,emaLength:5},packets:{QQQ:packet}});
 assert.equal(r.status,"UNAVAILABLE");
 assert.equal(r.reason,"INPUT_OR_CALCULATION_FAILED");
});
