import test from "node:test";
import assert from "node:assert/strict";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
const asOf=Date.parse("2026-11-29T21:30:00Z");
test("micro W1 6982.75->7340.50 W2 retracement support levels",()=>{
 const a=buildOwnerNov29LowerDegreeResearchV1({symbol:"ES",evaluationTimeMs:asOf});
 assert.equal(a.micro.w1.length,357.75);
 assert.deepEqual(a.micro.levels.map(l=>l.price),[7256,7203.75,7161.75,7119.5,7059.25,6982.75]);
 assert.equal(a.micro.structuralReference,6982.75);
 assert.equal(a.micro.completionConfirmed,false);
});
test("submicro W1 7005.25->7340.50 W2 retracement support levels",()=>{
 const a=buildOwnerNov29LowerDegreeResearchV1({symbol:"ES",evaluationTimeMs:asOf});
 assert.equal(a.submicro.w1.length,335.25);
 assert.deepEqual(a.submicro.levels.map(l=>l.price),[7261.5,7212.5,7173,7133.25,7077,7005.25]);
 assert.equal(a.submicro.structuralReference,7005.25);
});
test("research only, no permission, no Replay backfill",()=>{
 const a=buildOwnerNov29LowerDegreeResearchV1({symbol:"ES",evaluationTimeMs:asOf});
 assert.equal(a.noExecution,true);assert.equal(a.noPermissionCreated,true);
 assert.ok(a.micro.levels.every(l=>l.status==="WATCH"&&l.touchEvidenceAvailable===false));
 assert.equal(buildOwnerNov29LowerDegreeResearchV1({symbol:"ES",evaluationTimeMs:Date.parse("2026-11-29T20:00:00Z")}),null);
 assert.equal(buildOwnerNov29LowerDegreeResearchV1({symbol:"SPY",evaluationTimeMs:asOf}),null);
 assert.equal(buildOwnerNov29LowerDegreeResearchV1({symbol:"ES"}),null);
});
