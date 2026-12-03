import test from "node:test";
import assert from "node:assert/strict";
import {buildCurrentWavelength} from "../logic/engine22/wave/buildCurrentWavelength.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {ownerApprovedWorkingSelection} from "../logic/engine22/wave/ownerApprovedWorkingSelectionV1.js";
test("Micro owner ABC anchors, projections, and selection",()=>{
 const w=buildCurrentWavelength({symbol:"ES",currentPrice:7900});
 const m=w.degrees.micro.ownerMicroCDownOct31;
 assert.equal(m.activeWave,"C");
 assert.equal(m.direction,"DOWN");
 assert.equal(m.waveA.startHigh,7810);
 assert.equal(m.waveA.low,7663.25);
 assert.equal(m.priorBEnding.price,7814.75);
 assert.deepEqual(m.levels.map(l=>l.price),[7724,7668,7628,7577.25,7521.25]);
 // Stale expectation fixed: owner commit 9df61275d0 (2026-11-16, "Engine22: authorize latest Nov16
 // 7-degree working research revision 7 for Engine6 advisory feed") moved this manifest from revision 6
 // (Micro = ownerMicroCDownOct31) to revision 7 (Micro = ownerMicroAbcDownNov16Research). The Oct 31
 // Micro C-down model is no longer selected but is still built; the checks above cover it.
 assert.equal(ownerApprovedWorkingSelection.selectionRevision,7);
 assert.equal(ownerApprovedWorkingSelection.degrees.micro.key,"ownerMicroAbcDownNov16Research");
 assert.ok(w.degrees.micro.ownerMicroW4Down);
 assert.ok(w.degrees.submicro.ownerSubmicroADownInsideMicroW4);
});
test("owner chart Oct30 low marks four touched, final stays watch",()=>{
 const w=buildCurrentWavelength({symbol:"ES",currentPrice:7900});
 const r=applyOwnerPriceTouchesV1({currentWavelength:w,currentPrice:7900,bars10m:[],
 evaluationTimeMs:Date.parse("2026-10-31T18:00:00Z")});
 const m=r.degrees.micro.ownerMicroCDownOct31;
 assert.deepEqual(m.levels.map(l=>l.status),["TOUCHED","TOUCHED","TOUCHED","TOUCHED","WATCH"]);
 assert.equal(m.levels[3].touchEvidenceType,"OWNER_CHART_OBSERVATION");
 assert.equal(m.levels[3].touchEvidence.verified,false);
});
