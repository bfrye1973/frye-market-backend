import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {buildEngine22V3OwnerBootstrap} from "../logic/engine22/v3/buildOwnerBootstrap.js";
import {buildEngine22V3ShadowSnapshot} from "../logic/engine22/v3/buildShadowSnapshot.js";
import {buildEngine22V3ContractProjection,buildEngine22V3CompatibilityPreview} from "../logic/engine22/v3/compareProtectedContracts.js";
const source=()=>JSON.parse(fs.readFileSync(fileURLToPath(new URL("../data/waves/active/active-wave-state-es.json",import.meta.url)),"utf8"));
test("actual manual ES source and owner anchors publish seven isolated V3 shadow degrees",()=>{
 const raw=source(),original=structuredClone(raw);
 const initialized=buildEngine22V3OwnerBootstrap({activeWaveState:raw});
 assert.equal(initialized.available,true,JSON.stringify(initialized.reasonCodes));
 assert.equal(initialized.canonical.degrees.MICRO.activeWave,"W2");
 assert.equal(initialized.canonical.degrees.MICRO.anchors.W1_LOW.price,7677.25);
 assert.equal(initialized.canonical.degrees.MICRO.anchors.W1_LOW.time,"2026-10-01 08:30");
 assert.equal(initialized.canonical.degrees.MICRO.anchors.W1_HIGH,undefined);
 assert.equal(initialized.canonical.degrees.MICRO.ownerW1HighPrice,7897.5);
 assert.equal(initialized.canonical.degrees.MICRO.ownerW1HighTimeVerified,false);
 assert.equal(initialized.canonical.degrees.MICRO.sequenceDirection,"UP");
 assert.equal(initialized.canonical.degrees.INTRADAY_SUBMICRO.activeWave,null);
 assert.equal(initialized.canonical.degrees.INTRADAY_SUBMICRO.parentWave,"W2");
 assert.equal(initialized.canonical.degrees.INTRADAY_SUBMICRO.ownerRole,"MICRO_W2_INTERNAL_ABC_DOWN");
 assert.deepEqual(initialized.canonical.degrees.INTRADAY_SUBMICRO.anchors,{});
 assert.equal(initialized.canonical.degrees.SUBMINUTE.activeWave,"W3");
 assert.equal(initialized.canonical.degrees.SUBMINUTE.ownerApproxW2Low,7700);
 assert.equal(initialized.canonical.degrees.PRIMARY.sequenceDirection,"UP");
 assert.equal(initialized.canonical.degrees.MINUTE.sequenceDirection,"UP");
 assert.equal(initialized.canonical.degrees.MINUTE.activeWave,"W3");
 assert.equal(initialized.canonical.degrees.MINUTE.lifecycle,"W3_STARTED_CONFIRMATION_PENDING");
 assert.equal(initialized.canonical.degrees.MINUTE.ownerCorrectionState,"MINUTE_W3_OWNER_CONTEXT");
 assert.equal(initialized.canonical.degrees.MINUTE.anchors.W1_LOW.price,7591);
 assert.equal(initialized.canonical.degrees.MINUTE.anchors.W1_HIGH.price,7848.5);
 assert.equal(raw.activeStructures.minute.direction,"DOWN");
 const shadow=buildEngine22V3ShadowSnapshot({canonical:initialized.canonical});
 assert.equal(shadow.available,true,JSON.stringify(shadow.reasonCodes));
 const projection=buildEngine22V3ContractProjection({shadow});
 assert.equal(projection.available,true,JSON.stringify(projection.reasonCodes));
 assert.equal(Object.keys(projection.degreeStates).length,7);
 assert.equal(projection.degreeStates.micro.activeWave,"W2");
 assert.equal(projection.degreeStates.minute.activeWave,"W3");
 assert.equal(projection.v3LiveShadow.degrees.minute.activeWave,"W3");
 assert.equal(projection.v3LiveShadow.degrees.minute.noExecution,true);
 assert.equal(projection.v3LiveShadow.degrees.minute.anchorPromotionAllowed,false);
 assert.equal(projection.degreeStates.intraday_submicro.activeWave,null);
 assert.notEqual(projection.degreeStates.micro.sourceCountId,projection.degreeStates.intraday_submicro.sourceCountId);
 assert.equal(projection.publicationEligible,false);
 assert.deepEqual(raw,original);
});

test("snapshot pipeline wires manual canonical bootstrap to existing Engine22 builder in shadow only",()=>{
 const builder=fs.readFileSync(fileURLToPath(new URL("../jobs/buildStrategySnapshot.js",import.meta.url)),"utf8");
 const wave=fs.readFileSync(fileURLToPath(new URL("../logic/engine22/wave/buildEngine22WaveStrategy.js",import.meta.url)),"utf8");
 assert.match(builder,/getActiveWaveStateMeta\(\{symbol:"ES"\}\)/);
 assert.match(builder,/buildEngine22V3OwnerBootstrap\(/);
 assert.match(builder,/engine22V3Canonical:\s*engine22V3Bootstrap\?\.available === true\s*\? engine22V3Bootstrap\.canonical : null/);
 assert.match(wave,/buildEngine22V3ShadowSnapshot\(\{\s*canonical:input\.engine22V3Canonical,/);
 assert.match(wave,/barsByTf:input\.engine22V3BarsByTf \?\? input\.barsByTf,/);
 assert.match(wave,/sourceByDegree:input\.engine22V3ValidatedSourceByDegree/);
 assert.match(wave,/engine22V3Projection:/);
 assert.match(wave,/engine22V3Shadow,/);
 assert.match(wave,/degreeStates:\s*publishedDegreeStates,/);
 assert.match(wave,/microExecutionContext,/);
});

test("real ES V3 bootstrap preserves original consumer payload during shadow comparison",()=>{
 const canonical=buildEngine22V3OwnerBootstrap({activeWaveState:source()});
 assert.equal(canonical.available,true);
 const shadow=buildEngine22V3ShadowSnapshot({canonical:canonical.canonical});
 const legacy={
  degreeStates:{micro:{activeWave:"W2",sourceCountId:"LEGACY-MICRO"},minute:{activeWave:"W3"}},
  currentWavelength:{degrees:{micro:{microSequence:{activeWave:"W2"}}}},
  engine22Display:{degreeOrder:["micro","subminute","minute","minor","intermediate","primary"]},
  microExecutionContext:{sourceCountId:"LEGACY-MICRO",automationEligible:false},
  waveOpportunity:{readiness:"WATCH"},currentLifecycleState:{key:"UNCHANGED"},
  tradeDecision:{allowLongEntry:false},action:"WAIT",bias:"NEUTRAL",
 };
 const before=structuredClone(legacy);
 const preview=buildEngine22V3CompatibilityPreview({legacy,shadow});
 assert.equal(preview.available,true);
 assert.equal(preview.protectedContractsUnchanged,true);
 assert.equal(preview.mappingReady,true);
 assert.equal(preview.candidate.microExecutionContext.sourceCountId,"LEGACY-MICRO");
 assert.notEqual(shadow.degreeStates.degrees.micro.sourceCountId,
  shadow.degreeStates.degrees.intraday_submicro.sourceCountId);
 const retained=structuredClone(preview.candidate);
 delete retained.engine22V3Shadow;
 assert.deepEqual(retained,before);
 assert.deepEqual(legacy,before);
 assert.equal(preview.publicationEligible,false);
});

test("V3 canonical source reaches wave builder rather than scalp opportunity",()=>{
 const code=fs.readFileSync(fileURLToPath(new URL("../jobs/buildStrategySnapshot.js",import.meta.url)),"utf8");
 const scalp=code.slice(code.indexOf("engine22Scalp = computeEngine22ScalpOpportunity({"),code.indexOf("engine22WaveStrategy = buildEngine22WaveStrategy({"));
 const wave=code.slice(code.indexOf("engine22WaveStrategy = buildEngine22WaveStrategy({"),code.indexOf("engine22WaveStrategy = buildEngine22WaveStrategy({")+450);
 assert.doesNotMatch(scalp,/engine22V3Canonical:/);
 assert.match(wave,/engine22V3Canonical:\s*engine22V3Bootstrap\?\.available === true/);
});

// Real bug fix (2026-12-02): owner commit 91fa702414 (2026-11-10, "synchronize canonical Primary and
// Intermediate marks with owner-edited Current sheets") wrote mark times as "YYYY-MM-DD HH:MM AZ".
// Date.parse cannot read that, so Primary/Intermediate sequenceDirection fell to null. Arizona = UTC-7.
test("owner AZ mark times give the W1 sequence direction; other formats unchanged",()=>{
 const raw=source();
 const c=buildEngine22V3OwnerBootstrap({activeWaveState:raw}).canonical;
 assert.equal(c.degrees.PRIMARY.anchors.W1_LOW.time,"2020-04-01 08:00 AZ","anchor times are not rewritten");
 assert.equal(c.degrees.INTERMEDIATE.sequenceDirection,"UP");
 const down=structuredClone(raw);
 down.activeStructures.primary.marks.W1.low.time="2022-01-04 10:00 AZ";
 down.activeStructures.primary.marks.W1.high.time="2022-01-04 09:50 AZ";
 assert.equal(buildEngine22V3OwnerBootstrap({activeWaveState:down}).canonical.degrees.PRIMARY.sequenceDirection,"DOWN");
 const same=structuredClone(raw);
 same.activeStructures.primary.marks.W1.high.time="2020-04-01 08:00 AZ";
 assert.equal(buildEngine22V3OwnerBootstrap({activeWaveState:same}).canonical.degrees.PRIMARY.sequenceDirection,null);
 const bad=structuredClone(raw);
 bad.activeStructures.primary.marks.W1.high.time="2022-01-04 25:00 AZ";
 assert.equal(buildEngine22V3OwnerBootstrap({activeWaveState:bad}).canonical.degrees.PRIMARY.sequenceDirection,null);
 // Formats that parsed before (Minor marks) give the same result as before.
 assert.equal(c.degrees.MINOR.sequenceDirection,"UP");
});

test("V3 shadow direction fix leaves Engine 6 permission byte-identical",async()=>{
 const {computeEngine6Permission}=await import("../logic/engine6Permission.js");
 const {computeTradePermission}=await import("../logic/engine6TradePermission.js");
 const fixed=buildEngine22V3OwnerBootstrap({activeWaveState:source()}).canonical;
 const before=structuredClone(fixed);
 before.degrees.PRIMARY.sequenceDirection=null;before.degrees.INTERMEDIATE.sequenceDirection=null;
 const strat=canonical=>{const shadow=buildEngine22V3ShadowSnapshot({canonical});
  return {engine22V3Shadow:shadow,engine22V3Projection:shadow.available===true?buildEngine22V3ContractProjection({shadow}):null};};
 const a=strat(fixed),b=strat(before);
 assert.notEqual(JSON.stringify(a),JSON.stringify(b),"the shadow itself changes");
 const snap=e=>({strategies:{"intraday_scalp@10m":{engine22WaveStrategy:e}}});
 const base={engine5:{total:72},marketMeter:{eod:{risk:"MIXED",psi:50,state:"NEUTRAL"},h4:{state:"EXPANDING"},h1:{state:"NEUTRAL"}},
  zoneContext:{zoneType:"NEGOTIATED",withinZone:true,flags:{}},intent:{action:"NEW_ENTRY"},strategyType:"SCALP"};
 assert.equal(JSON.stringify(computeTradePermission({...base,engine22:a,snapshot:snap(a)})),
  JSON.stringify(computeTradePermission({...base,engine22:b,snapshot:snap(b)})));
 const setup={zoneContext:base.zoneContext,engine5:base.engine5};
 assert.equal(JSON.stringify(computeEngine6Permission({strategyId:"intraday_scalp@10m",market:{engine22:a,snapshot:snap(a)},setup})),
  JSON.stringify(computeEngine6Permission({strategyId:"intraday_scalp@10m",market:{engine22:b,snapshot:snap(b)},setup})));
});
