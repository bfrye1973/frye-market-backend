import test from "node:test";
import assert from "node:assert/strict";
import {
  ENGINE3_V7_LIVE_CONFIG,
  evaluateEngine3V7LiveGate,
  applyEngine3V7LivePermission,
  engine4ConfirmFromV8,
  selectEngine6PaperPermission,
  engine3NextZoneToZoneActive,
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

test("NEXT requires real independent Engine4 completed-bar receipts; v7 unchanged", () => {
  const visitStart=NOW-20*60000;
  const bar1={startMs:NOW-10*60000,closeTimeMs:NOW-5*60000,side:"BUYERS"};
  const bar2={startMs:NOW-5*60000,closeTimeMs:NOW,side:"BUYERS"};
  const make=(overrides={})=>({
    ok:true,health:{ok:true},evaluatedAt:at,state:"BUYERS_CONFIRMED",
    side:"BUYERS",visitId:"E26V-test",visitStartedAt:new Date(visitStart).toISOString(),
    bar1,bar2,confirmedAtBarCloseMs:NOW,...overrides,
  });
  const rec=e3({source:"next",visit:{visitId:"E26V-test"}});
  const confirm=(packet,input=rec)=>engine4ConfirmFromV8({v8:packet,v7:input,evaluationTimeMs:NOW});
  const good=confirm(make());
  assert.equal(good.confirmed,true,JSON.stringify(good.blockers));
  for(const packet of [
    make({bar2:bar1}),
    make({bar2:{...bar2,closeTimeMs:NOW+300000}}),
    make({bar2:{...bar2,closeTimeMs:NOW-1000}}),
    make({bar1:{...bar1,side:"SELLERS"}}),
    make({bar1:{...bar1,closeTimeMs:visitStart}}),
    make({bar2:{...bar2,startMs:bar1.startMs}}),
    make({confirmedAtBarCloseMs:NOW-300000}),
    make({bar1:null}),
    make({visitStartedAt:new Date(NOW+60000).toISOString()}),
    make({state:"BUYERS_DEVELOPING"}),
    make({state:"CONFIRMED"}), // internal, not the published v8 verdict
    make({state:"SELLERS_CONFIRMED"}), // label must agree with side
    make({state:"FADED"}),
    make({state:"TWO_SIDED"}),
  ]) {
    const v=confirm(packet);
    assert.equal(v.confirmed,false,JSON.stringify(packet));
    assert.ok(v.blockers.includes("ENGINE4_V8_COMPLETED_BAR_EVIDENCE_INVALID"),JSON.stringify(v.blockers));
  }
  const mismatched=confirm(make({visitId:"6988|7034|2026-12-11T01:26:00.000Z"}));
  assert.equal(mismatched.confirmed,false);
  assert.ok(mismatched.blockers.includes("ENGINE4_V8_VISIT_NOT_V7_VISIT"));
  // Legacy v7's unchanged adapter does not acquire a new receipt shape requirement.
  const legacy=confirm(make({bar1:null}),e3({source:"v7",visit:{visitId:"E26V-test"}}));
  assert.ok(!legacy.blockers.includes("ENGINE4_V8_COMPLETED_BAR_EVIDENCE_INVALID"));
});

test("NEXT safety denial matrix cannot be erased by v7 adapter",()=>{
  const g=gate(e3({source:"next",held:1}));
  assert.equal(g.approved,true);
  for (const reason of [
    "COUNT_UNCERTAIN","CANDIDATE_INVALIDATED","LOCATION_INVALIDATED",
    "ENGINE8_KILL_SWITCH_ACTIVE","ENGINE8_PAPER_OPERATOR_DISABLED",
    "ENGINE26_CANDIDATE_STALE","ENGINE7_RISK_LIMIT",
  ]) {
    const p=applyEngine3V7LivePermission({
      basePaper:{...base(),blockers:[reason]},
      gate:g,engine26LocationCandidate:e26(),
    });
    assert.equal(p.allowed,false,reason);
    assert.ok(p.blockers.includes(reason),JSON.stringify(p.blockers));
  }
  const badCount=applyEngine3V7LivePermission({
    basePaper:{...base(),countGate:{status:"KILLED"}},
    gate:g,engine26LocationCandidate:e26(),
  });
  assert.equal(badCount.allowed,false);
  assert.ok(badCount.blockers.includes("COUNT_UNCERTAIN"));
  const missing=applyEngine3V7LivePermission({
    basePaper:{...base(),strategy1Phase4Contract:{}},
    gate:g,engine26LocationCandidate:e26(),
  });
  assert.equal(missing.allowed,false);
  assert.ok(missing.blockers.includes("ENGINE6_NEXT_INVALIDATION_TRUTH_UNAVAILABLE"));
  // Obsolete v5-only evidence must not become an extra NEXT waiting rule.
  const legacyOnly=applyEngine3V7LivePermission({
    basePaper:{...base(),blockers:["ENGINE3_PAPER_REACTION_NOT_ALLOWED","ENGINE4_WAITING_FOR_ENGINE3_REACTION"]},
    gate:g,engine26LocationCandidate:e26(),
  });
  assert.equal(legacyOnly.allowed,true,JSON.stringify(legacyOnly.blockers));
});
test("NEXT incomplete switch matrix cannot fall back to v5 or v7",()=>{
  const basic=base();
  const g=gate(e3({source:"next",held:1}));
  const ctx={context:{reaction:{engine3V7:e3({source:"next"}),engine3V7LiveGate:g}}};
  const ON={ENGINE3_NEXT_LIVE_ENABLED:"1",ENGINE3_NEXT_ENABLED:"1",ENGINE3_V7_LIVE_ENABLED:"1"};
  const select=(env,confluence=ctx)=>selectEngine6PaperPermission({
    env,built:basic,confluence,engine26LocationCandidate:e26(),
  });
  // Live NEXT should produce the same Engine6 permission (no GO-limit backup).
  const approved=select(ON);
  assert.equal(approved.engine3Source,"next");
  assert.equal(approved.allowed,true,JSON.stringify(approved.blockers));
  for(const name of ["ENGINE3_NEXT_LIVE_ENABLED","ENGINE3_NEXT_ENABLED","ENGINE3_V7_LIVE_ENABLED"]){
    const env={...ON,[name]:"0"};
    const got=select(env);
    if(name==="ENGINE3_NEXT_LIVE_ENABLED"){
      // When stale NEXT data remains, rollback must fail closed until a
      // genuine new v7 evaluation populates the original v7 gate.
      assert.equal(got.allowed,false);
      assert.ok(got.blockers.includes("ENGINE3_NEXT_STALE_AFTER_ROLLBACK"));
    } else {
      assert.equal(got.allowed,false);
      assert.ok(got.blockers.includes("ENGINE3_NEXT_PROMOTION_NOT_READY"));
    }
  }
  const missing=select(ON,{context:{reaction:{engine3V7:e3({source:"v7",held:2}),engine3V7LiveGate:g}}});
  assert.equal(missing.allowed,false);
  assert.ok(missing.blockers.includes("ENGINE3_NEXT_PROMOTION_NOT_READY"));
  const v7Record=e3({source:"v7",held:2});
  const v7Gate=gate(v7Record);
  const rolled=select({...ON,ENGINE3_NEXT_LIVE_ENABLED:"0"},{
    context:{reaction:{engine3V7:v7Record,engine3V7LiveGate:v7Gate}},
  });
  assert.equal(rolled.engine3Source,"v7");
  assert.equal(rolled.allowed,true,"only fresh v7 evidence can resume v7 GO");
  const off=selectEngine6PaperPermission({env:{},built:basic,confluence:ctx,engine26LocationCandidate:e26()});
  assert.equal(off,basic,"all switches OFF must retain legacy object identity");
});

test("legacy eight-point target filter cannot be removed by shadow, partial activation or fake NEXT",()=>{
  const flags={ENGINE3_NEXT_ENABLED:"1",ENGINE3_NEXT_LIVE_ENABLED:"1",ENGINE3_V7_LIVE_ENABLED:"1"};
  const c=(record)=>({context:{reaction:{engine3V7:record}}});
  const valid=e3({source:"next",held:1});
  assert.equal(engine3NextZoneToZoneActive({env:flags,confluence:c(valid)}),true);
  for(const name of Object.keys(flags)){
    assert.equal(engine3NextZoneToZoneActive({env:{...flags,[name]:"0"},confluence:c(valid)}),false,name);
  }
  assert.equal(engine3NextZoneToZoneActive({env:flags,confluence:c(e3({source:"v7"}))}),false);
  assert.equal(engine3NextZoneToZoneActive({env:flags,confluence:c({...valid,nextSchema:"bad"})}),false);
  assert.equal(engine3NextZoneToZoneActive({env:flags,confluence:null}),false);
});

test("NEXT accepts actual E4 public LONG and SHORT verdicts through PAPER permission, not just mocked confirmation", () => {
  for (const [direction,side] of [["LONG","BUYERS"],["SHORT","SELLERS"]]) {
    const rec=e3({source:"next",direction,visit:{visitId:"E26V-test"}});
    const v8={
      ok:true,health:{ok:true},evaluatedAt:at,state:side+"_CONFIRMED",side,
      visitId:"E26V-test",visitStartedAt:new Date(NOW-20*60000).toISOString(),
      bar1:{startMs:NOW-600000,closeTimeMs:NOW-300000,side},
      bar2:{startMs:NOW-300000,closeTimeMs:NOW,side},
      confirmedAtBarCloseMs:NOW,
    };
    const confirm=packet=>engine4ConfirmFromV8({v8:packet,v7:rec,evaluationTimeMs:NOW});
    const good=confirm(v8);
    assert.equal(good.confirmed,true,JSON.stringify(good.blockers));
    const g=gate(rec,good);
    assert.equal(g.approved,true,JSON.stringify(g.blockers));
    const p=applyEngine3V7LivePermission({basePaper:base(),gate:g,engine26LocationCandidate:e26()});
    assert.equal(p.allowed,true,JSON.stringify(p.blockers));
    assert.equal(p.direction,direction);
    assert.equal(p.realExecutionAllowed,false);
    const opposite=side==="BUYERS"?"SELLERS":"BUYERS";
    for(const bad of [
      {...v8,state:opposite+"_CONFIRMED"},
      {...v8,state:opposite+"_CONFIRMED",side:opposite,bar1:{...v8.bar1,side:opposite},bar2:{...v8.bar2,side:opposite}},
      {...v8,visitId:"other-visit"},
      {...v8,evaluatedAt:new Date(NOW-600000).toISOString()},
      {...v8,health:{ok:false}},
      {...v8,bar2:null},
      {...v8,bar2:{...v8.bar2,startMs:NOW,closeTimeMs:NOW+300000},confirmedAtBarCloseMs:NOW+300000},
    ]) {
      const result=confirm(bad);
      assert.equal(result.confirmed,false,JSON.stringify(bad));
      assert.equal(gate(rec,result).approved,false);
    }
  }
});
