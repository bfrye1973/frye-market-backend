// Engine 22 A8 (issue #453): Micro/Submicro W2 support and Intermediate W1
// resistance Fib levels turn TOUCHED and stay TOUCHED. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {buildOwnerWaveRoadmapV1} from "../logic/engine22/wave/buildOwnerWaveRoadmapV1.js";
import {buildCurrentWavelength} from "../logic/engine22/wave/buildCurrentWavelength.js";

const T0=Date.parse("2026-11-30T15:00:00Z");
const sec=iso=>Date.parse(iso)/1000;
const bar=(iso,low,high)=>({time:sec(iso),open:(low+high)/2,high,low,close:(low+high)/2});
const tmpStore=()=>path.join(fs.mkdtempSync(path.join(os.tmpdir(),"e22a8-")),"touches.json");
function packet(t=T0){
  return {degrees:{},currentPrice:7350,
    ownerNov29LowerDegree:buildOwnerNov29LowerDegreeResearchV1({symbol:"ES",evaluationTimeMs:t}),
    ownerWaveRoadmap:buildOwnerWaveRoadmapV1({symbol:"ES",evaluationTimeMs:t})};
}
const byKey=levels=>Object.fromEntries(levels.map(l=>[l.key,l]));
const statuses=levels=>levels.map(l=>l.status);
// Frontend Engine22TargetGrid green rule (read-only reference).
const green=l=>l.status==="TOUCHED"&&(l.touchEvidenceType==="OWNER_CHART_OBSERVATION"||
  (l.touchEvidenceAvailable===true&&typeof l.touchEvidenceType==="string")||
  l.touchEvidence?.verified===true);

test("A8 seeds: Micro/Submicro 0.236 and Intermediate 0.236/0.382 TOUCHED (owner chart), all others WATCH",()=>{
  const out=applyOwnerPriceTouchesV1({currentWavelength:packet(),currentPrice:7350,
    bars10m:[],evaluationTimeMs:T0});
  const micro=out.ownerNov29LowerDegree.micro.levels;
  const sub=out.ownerNov29LowerDegree.submicro.levels;
  const inter=out.ownerWaveRoadmap.intermediate.levels;
  assert.deepEqual(statuses(micro),["TOUCHED","WATCH","WATCH","WATCH","WATCH","WATCH"]);
  assert.deepEqual(statuses(sub),["TOUCHED","WATCH","WATCH","WATCH","WATCH","WATCH"]);
  assert.deepEqual(statuses(inter),["TOUCHED","TOUCHED","WATCH","WATCH","WATCH","WATCH"]);
  for(const [l,price] of [[micro[0],7256],[sub[0],7261.5],[inter[0],7131.75],[inter[1],7275.75]]){
    assert.equal(l.price,price);
    assert.equal(l.touchEvidenceType,"OWNER_CHART_OBSERVATION");
    assert.equal(l.touchEvidenceAvailable,true);
    assert.equal(l.touchEvidence.verified,false);
    assert.equal(green(l),true);
  }
  for(const l of [...micro.slice(1),...sub.slice(1),...inter.slice(2)]){
    assert.equal(l.touchEvidenceAvailable,false);
    assert.equal(l.touchEvidenceType,null);
    assert.equal(green(l),false);
  }
  // Prices never change.
  assert.deepEqual(micro.map(l=>l.price),[7256,7203.75,7161.75,7119.5,7059.25,6982.75]);
  assert.deepEqual(inter.map(l=>l.price),packet().ownerWaveRoadmap.intermediate.levels.map(l=>l.price));
});

test("A8: a later completed bar touches a level with time and source",()=>{
  const now=Date.parse("2026-11-30T16:00:00Z");
  const bars=[
    bar("2026-11-30T15:00:00Z",7240,7300),
    bar("2026-11-30T15:10:00Z",7200,7395),  // Micro 0.382 7203.75 / Submicro 0.382 7212.5 / Inter 0.5 7392
    bar("2026-11-30T15:20:00Z",7190,7260),
  ];
  const out=applyOwnerPriceTouchesV1({currentWavelength:packet(now),currentPrice:7300,
    bars10m:bars,evaluationTimeMs:now});
  const m=byKey(out.ownerNov29LowerDegree.micro.levels);
  const s=byKey(out.ownerNov29LowerDegree.submicro.levels);
  const i=byKey(out.ownerWaveRoadmap.intermediate.levels);
  for(const l of [m.r0382,s.r0382,i.r0500]){
    assert.equal(l.status,"TOUCHED");
    assert.equal(l.touchEvidenceType,"ES_10M_COMPLETED_OHLC");
    assert.equal(l.touchedAt,"2026-11-30T15:10:00.000Z");
    assert.equal(l.touchEvidence.verified,true);
    assert.equal(green(l),true);
  }
  assert.equal(m.r0500.status,"WATCH"); // 7161.75 not reached
  assert.equal(i.r0618.status,"WATCH"); // 7508.25 not reached
  assert.equal(m.r0236.touchEvidenceType,"OWNER_CHART_OBSERVATION"); // seed kept
});

test("A8: forming bar ignored; bars before the window ignored; current price counts",()=>{
  const now=Date.parse("2026-11-30T16:05:00Z");
  const bars=[
    bar("2026-11-27T18:20:00Z",7100,7180), // before Micro W1 high: ignored for support
    bar("2026-11-30T16:00:00Z",7100,7600), // still forming (16:00 + 10m > 16:05)
  ];
  const out=applyOwnerPriceTouchesV1({currentWavelength:packet(now),currentPrice:7350,
    bars10m:bars,evaluationTimeMs:now});
  assert.deepEqual(statuses(out.ownerNov29LowerDegree.micro.levels),
    ["TOUCHED","WATCH","WATCH","WATCH","WATCH","WATCH"]);
  assert.deepEqual(statuses(out.ownerWaveRoadmap.intermediate.levels),
    ["TOUCHED","TOUCHED","WATCH","WATCH","WATCH","WATCH"]);
  // The same bar counts once it has closed.
  const later=applyOwnerPriceTouchesV1({currentWavelength:packet(now),currentPrice:7350,
    bars10m:bars,evaluationTimeMs:Date.parse("2026-11-30T16:10:00Z")});
  assert.equal(byKey(later.ownerNov29LowerDegree.micro.levels).r0500.status,"TOUCHED");
  // Current price observation: quote at or below support.
  const q=applyOwnerPriceTouchesV1({currentWavelength:packet(now),currentPrice:7203.75,
    bars10m:[],evaluationTimeMs:now});
  const l=byKey(q.ownerNov29LowerDegree.micro.levels).r0382;
  assert.equal(l.status,"TOUCHED");
  assert.equal(l.touchEvidenceType,"ES_CURRENT_PRICE");
  assert.equal(green(l),true);
});

test("A8: touches persist across a re-run (store) and never un-touch",()=>{
  const storePath=tmpStore();
  const now=Date.parse("2026-11-30T16:00:00Z");
  applyOwnerPriceTouchesV1({currentWavelength:packet(now),currentPrice:7300,
    bars10m:[bar("2026-11-30T15:10:00Z",7150,7300)],evaluationTimeMs:now,storePath});
  const raw=JSON.parse(fs.readFileSync(storePath,"utf8"));
  assert.equal(raw.schema,"engine22.ownerPriceTouches.v1");
  // Restart: no previous snapshot, no bars, price back above.
  const after=applyOwnerPriceTouchesV1({currentWavelength:packet(now+3600000),currentPrice:7360,
    bars10m:[],evaluationTimeMs:now+3600000,storePath});
  const m=byKey(after.ownerNov29LowerDegree.micro.levels);
  assert.equal(m.r0500.status,"TOUCHED");
  assert.equal(m.r0500.touchEvidenceType,"ES_10M_COMPLETED_OHLC");
  assert.equal(m.r0500.touchedAt,"2026-11-30T15:10:00.000Z");
  assert.equal(m.r0500.price,7161.75);
  assert.equal(m.r0618.status,"WATCH");
  // Previous-snapshot retention without a store.
  const prev=applyOwnerPriceTouchesV1({currentWavelength:packet(now),currentPrice:7300,
    bars10m:[bar("2026-11-30T15:10:00Z",7150,7300)],evaluationTimeMs:now});
  const next=applyOwnerPriceTouchesV1({currentWavelength:packet(now+600000),
    previousWavelength:prev,currentPrice:7360,bars10m:[],evaluationTimeMs:now+600000});
  assert.equal(byKey(next.ownerNov29LowerDegree.micro.levels).r0500.status,"TOUCHED");
});

test("A8: a different anchor set is a new model key; old touches do not leak",()=>{
  const storePath=tmpStore();
  const now=Date.parse("2026-11-30T16:00:00Z");
  applyOwnerPriceTouchesV1({currentWavelength:packet(now),currentPrice:7300,
    bars10m:[bar("2026-11-30T15:10:00Z",7150,7300)],evaluationTimeMs:now,storePath});
  // Synthetic re-anchor: same level keys and ratios, different W1 high.
  const changed=packet(now+600000);
  const micro=changed.ownerNov29LowerDegree.micro;
  micro.w1.high={...micro.w1.high,price:7400};
  const len=7400-6982.75;
  micro.levels=micro.levels.map(l=>({...l,price:Math.round((7400-len*l.ratio)*4)/4}));
  const out=applyOwnerPriceTouchesV1({currentWavelength:changed,currentPrice:7380,
    bars10m:[],evaluationTimeMs:now+600000,storePath});
  // No retained touch and no seed (seed price 7256 does not match the new 0.236).
  assert.deepEqual(statuses(out.ownerNov29LowerDegree.micro.levels),
    ["WATCH","WATCH","WATCH","WATCH","WATCH","WATCH"]);
  // Unchanged Submicro keeps its key and its touch history.
  assert.equal(byKey(out.ownerNov29LowerDegree.submicro.levels).r0500.status,"TOUCHED");
  // The old Micro entry is still in the store under its own key.
  const models=JSON.parse(fs.readFileSync(storePath,"utf8")).models;
  const microKeys=Object.keys(models).filter(k=>k.startsWith('["a8","micro"'));
  assert.equal(microKeys.length,2);
});

test("A8: never throws; returns input unchanged on error",()=>{
  const storePath=tmpStore();
  const now=Date.parse("2026-11-30T16:00:00Z");
  // A bar whose read throws inside the A8 ladder: A8 ladders stay as input.
  const bars=[];
  Object.defineProperty(bars,0,{get(){throw new Error("synthetic bar failure");},enumerable:true});
  const input=packet(now);
  let out;
  assert.doesNotThrow(()=>{out=applyOwnerPriceTouchesV1({currentWavelength:input,
    currentPrice:7100,bars10m:bars,evaluationTimeMs:now,storePath});});
  assert.notEqual(out,input); // the A8 guard caught it; the rest of the cycle ran
  assert.deepEqual(out.ownerNov29LowerDegree,input.ownerNov29LowerDegree);
  assert.deepEqual(out.ownerWaveRoadmap,input.ownerWaveRoadmap);
  const models=JSON.parse(fs.readFileSync(storePath,"utf8")).models;
  assert.equal(Object.keys(models).some(k=>k.startsWith('["a8"')),false);
  // An input that cannot even be cloned: the whole call returns the input as is.
  const bad={degrees:{},ownerNov29LowerDegree:{get schema(){throw new Error("boom");}}};
  let same;
  assert.doesNotThrow(()=>{same=applyOwnerPriceTouchesV1({currentWavelength:bad,
    currentPrice:7100,evaluationTimeMs:now});});
  assert.equal(same,bad);
  assert.doesNotThrow(()=>applyOwnerPriceTouchesV1(null));
  // Malformed ladders are skipped, not thrown on.
  const odd=packet(now);
  odd.ownerWaveRoadmap.intermediate.levels=[{key:"r0236",price:"x"}];
  const r=applyOwnerPriceTouchesV1({currentWavelength:odd,currentPrice:7100,evaluationTimeMs:now});
  assert.deepEqual(r.ownerWaveRoadmap.intermediate.levels,[{key:"r0236",price:"x"}]);
});

test("A8: before the owner decision time no seeds are applied (no Replay lookahead)",()=>{
  const t=Date.parse("2026-11-25T15:00:00Z"); // roadmap published, Nov 29 research not yet
  const p=packet(t);
  assert.equal(p.ownerNov29LowerDegree,null);
  const out=applyOwnerPriceTouchesV1({currentWavelength:p,currentPrice:7100,bars10m:[],evaluationTimeMs:t});
  assert.deepEqual(statuses(out.ownerWaveRoadmap.intermediate.levels),
    ["WATCH","WATCH","WATCH","WATCH","WATCH","WATCH"]);
});

test("A8: real buildCurrentWavelength packet gets the A8 touches; research flags intact",()=>{
  const wave=buildCurrentWavelength({symbol:"ES",currentPrice:7350,microBars5m:[],evaluationTimeMs:T0});
  const out=applyOwnerPriceTouchesV1({currentWavelength:wave,currentPrice:7350,bars10m:[],evaluationTimeMs:T0});
  assert.equal(byKey(out.ownerNov29LowerDegree.micro.levels).r0236.status,"TOUCHED");
  assert.equal(byKey(out.ownerWaveRoadmap.intermediate.levels).r0382.status,"TOUCHED");
  assert.equal(byKey(out.ownerWaveRoadmap.intermediate.levels).r0500.status,"WATCH");
  assert.equal(out.ownerNov29LowerDegree.noExecution,true);
  assert.equal(out.ownerNov29LowerDegree.noPermissionCreated,true);
  assert.equal(out.ownerWaveRoadmap.noExecution,true);
  assert.equal(out.ownerWaveRoadmap.noPermissionCreated,true);
});
