import test from "node:test";
import assert from "node:assert/strict";
import {
  ENGINE3_V7_LIVE_CONFIG,
  evaluateEngine3V7LiveGate,
  applyEngine3V7LivePermission,
} from "../logic/engine6/engine3V7LiveGate.js";

const NOW=Date.parse("2026-12-10T23:00:00Z");
const at=new Date(NOW).toISOString();
const e26=()=>({
  symbol:"ES",strategyId:"intraday_scalp@10m",
  candidateId:"E26C-test",zoneId:"E26Z-test",
  setupClass:"NEGOTIATED_ZONE_ROTATION",
  identitySetupKey:"NEGOTIATED_ZONE_ROTATION",
  candidateIdentityVersion:"engine26.strategy1.v2",
});
const e3=({source="v7", held=1, entryOk="yes", direction="LONG", ...other}={})=>({
  ok:true, health:{ok:true}, error:null, evaluatedAt:at,
  ...(source==="next"?{engine3Source:"next",nextSchema:"engine3.next.record.v1"}:{}),
  warnings:[],priceNotes:[],direction,entryOk,heldCycles:held,
  location:{
    price:7250,priceInZoneOrBand:true,zoneId:"E26Z-test",
    candidateId:"E26C-test",engine26Authorized:true
  },
  call:{candidateId:"E26C-test"},
  ...other,
});
const e4=({confirmed=true,direction="LONG"}={})=>({
  confirmed,direction,blockers:[],healthWarnings:[]
});
const base=()=>({
  symbol:"ES",strategyId:"intraday_scalp@10m",laneId:"minute",
  engine15FastLaneExcluded:true,targetPoints:20,
  strategy1Phase4Contract:{invalidation:{candidateInvalidated:false,locationInvalidated:false}},
});
function gate(v7,part=e4()){
  return evaluateEngine3V7LiveGate({v7,engine4Confirm:part,
    engine26LocationCandidate:e26(),evaluationTimeMs:NOW,
    config:ENGINE3_V7_LIVE_CONFIG});
}
test("v7 still requires two cycles; no v7 approval at one cycle",()=>{
  const one=gate(e3());
  assert.equal(one.engine3Source,"v7");
  assert.equal(one.approved,false);
  assert.ok(one.blockers.includes("ENGINE3_V7_HELD_LESS_THAN_2_CYCLES"));
  const two=gate(e3({held:2}));
  assert.equal(two.approved,true,JSON.stringify(two.blockers));
});
test("source NEXT completed-candle GO is not delayed by old v7 hold rule",()=>{
  const g=gate(e3({source:"next",held:1}));
  assert.equal(g.engine3Source,"next");
  assert.equal(g.approved,true,JSON.stringify(g.blockers));
  assert.ok(!g.blockers.includes("ENGINE3_V7_HELD_LESS_THAN_2_CYCLES"));
  const p=applyEngine3V7LivePermission({
    basePaper:base(),gate:g,engine26LocationCandidate:e26(),
  });
  assert.equal(p.allowed,true);
  assert.equal(p.direction,"LONG");
  assert.equal(p.engine3Source,"next");
  assert.ok(p.reasonCodes.includes("ENGINE3_SOURCE_NEXT"));
  assert.ok(!p.reasonCodes.includes("ENGINE3_SOURCE_V7"));
  assert.equal(p.realExecutionAllowed,false);
  assert.equal(p.executable,false);
});
test("source NEXT still requires entry OK, no premature market permission",()=>{
  const g=gate(e3({source:"next",held:1,entryOk:"no"}));
  assert.equal(g.approved,false);
  assert.ok(g.blockers.includes("ENGINE3_V7_ENTRY_NOT_OK"));
});
test("source NEXT still requires matching independent Engine 4 direction",()=>{
  const g=gate(e3({source:"next"}),e4({direction:"SHORT"}));
  assert.equal(g.approved,false);
  assert.ok(g.blockers.includes("ENGINE4_DIRECTION_NOT_V7_DIRECTION"));
  const missing=gate(e3({source:"next"}),e4({confirmed:false}));
  assert.equal(missing.approved,false);
  assert.ok(missing.blockers.includes("ENGINE4_V7_LIVE_NOT_CONFIRMED"));
});
test("source NEXT still fails closed on stale price, missing E26 authority and candidate mismatch",()=>{
  const input=e3({source:"next"});
  const stale=gate({...input,evaluatedAt:new Date(NOW-300000).toISOString()});
  assert.equal(stale.approved,false);
  assert.ok(stale.blockers.includes("ENGINE3_V7_STALE"));
  const wrong=gate({...input,call:{candidateId:"other"}});
  assert.equal(wrong.approved,false);
  assert.ok(wrong.blockers.includes("ENGINE3_V7_CALL_MADE_UNDER_OTHER_CANDIDATE"));
  const unauth=gate({...input,location:{...input.location,engine26Authorized:false}});
  assert.equal(unauth.approved,false);
  assert.ok(unauth.blockers.includes("ENGINE26_NOT_AUTHORIZING_ENGINE3"));
});
test("unversioned or forged NEXT markers fail closed instead of bypassing hold",()=>{
  const invalid=gate(e3({source:"next",nextSchema:"engine3.next.unknown"}));
  assert.equal(invalid.approved,false);
  assert.ok(invalid.blockers.includes("ENGINE3_NEXT_SCHEMA_INVALID"));
  assert.ok(invalid.blockers.includes("ENGINE3_V7_HELD_LESS_THAN_2_CYCLES"));
});
test("source NEXT short GO qualifies with independent seller confirmation",()=>{
  const g=gate(e3({source:"next",held:1,direction:"SHORT"}),e4({direction:"SHORT"}));
  assert.equal(g.approved,true,JSON.stringify(g.blockers));
  const p=applyEngine3V7LivePermission({basePaper:base(),gate:g,engine26LocationCandidate:e26()});
  assert.equal(p.paperShortAllowed,true);
  assert.equal(p.paperLongAllowed,false);
});

test("owner deleted 8-point market filter for NEXT only; legacy v7 stays unchanged", () => {
  for (const targetPoints of [0, 3, 7, null]) {
    const next=gate(e3({source:"next",held:1}));
    assert.equal(next.approved,true);
    const out=applyEngine3V7LivePermission({
      basePaper:{...base(),targetPoints},gate:next,engine26LocationCandidate:e26(),
    });
    assert.equal(out.allowed,true,`NEXT ${targetPoints}: ${out.blockers}`);
    assert.ok(!out.blockers.includes("PAPER_TARGET_PATH_MISSING_OR_TOO_SMALL"));
    const old=gate(e3({held:2}));
    const legacy=applyEngine3V7LivePermission({
      basePaper:{...base(),targetPoints},gate:old,engine26LocationCandidate:e26(),
    });
    assert.equal(legacy.allowed,false,`legacy must retain old threshold: ${targetPoints}`);
    assert.ok(legacy.blockers.includes("PAPER_TARGET_PATH_MISSING_OR_TOO_SMALL"));
  }
});
