import test from "node:test";
import assert from "node:assert/strict";
import {ES_PAPER_RISK_CONFIG as risk} from "../config/paperRiskConfig.js";
import {buildEngine7SizingPreviewV3} from "../logic/engine7/v3/buildEngine7Sizing.js";
function geometry(distance,direction="SHORT"){
 const entry=7600;
 return {strategyId:"intraday_scalp@10m",symbol:"ES",direction,candidateId:"MES-ACCEPTANCE-ONLY",zoneId:"ZONE-TEST",proposedEntryPrice:entry,proposedStopPrice:direction==="SHORT"?entry+distance:entry-distance,proposedStopDistancePoints:distance,proposedTargets:[],snapshotTime:"2026-11-16T21:00:00Z"};
}
test("Owner MES PAPER setting is three micros while keeping ES analytics identity",()=>{
 assert.equal(risk.instrument,"MES");
 assert.equal(risk.dollarsPerPoint,5);
 assert.equal(risk.maximumContracts,3);
 assert.equal(risk.paperOnly,true);
 // The old $1,000 budget is removed (owner Dec 20 2026): $200 per contract = the 40-point rule.
 assert.equal(Object.hasOwn(risk,"riskBudgetDollars"),false);
});
for (const direction of ["SHORT","LONG"]) {
 // Owner's 40-point rule (Dec 20 2026: replaces the $1,000 rule's 66 -> 2 and 201 -> 0).
 for(const [stop,expected] of [[10,3],[20,3],[40,3],[40.25,1],[66,1],[201,1]]){
  test(`Engine7 40-point rule MES ${direction} stop ${stop}pts => ${expected} contracts`,()=>{
   const x=buildEngine7SizingPreviewV3({engine26ProposedGeometry:geometry(stop,direction),riskConfig:risk});
   assert.equal(x.finalContracts,expected,JSON.stringify({stop,direction,expected,actual:x.finalContracts,blockers:x.blockers,status:x.status}));
   assert.equal(x.finalSizingMode,"RISK40");assert.equal(x.dollarsPerPoint,5);
  });
 }
}
test("MES config is not hardcoded to December contract month",()=>{
 assert.equal(risk.instrument,"MES");
 assert.equal(Object.hasOwn(risk,"contractSymbol"),false);
});
