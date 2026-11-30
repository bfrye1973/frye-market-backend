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
import {parseOwnerAnchorAzTimeV1} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";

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
    bar("2026-11-27T08:40:00Z",7100,7180), // before Micro W1 high (08:50Z): ignored for support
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
  assert.match(out.touchLayerError,/^A8: synthetic bar failure/);
  assert.deepEqual(out.ownerNov29LowerDegree,input.ownerNov29LowerDegree);
  assert.deepEqual(out.ownerWaveRoadmap,input.ownerWaveRoadmap);
  const models=JSON.parse(fs.readFileSync(storePath,"utf8")).models;
  assert.equal(Object.keys(models).some(k=>k.startsWith('["a8"')),false);
  // An input that cannot even be cloned: the whole call returns the input as is.
  const bad={degrees:{},ownerNov29LowerDegree:{get schema(){throw new Error("boom");}}};
  let same;
  assert.doesNotThrow(()=>{same=applyOwnerPriceTouchesV1({currentWavelength:bad,
    currentPrice:7100,evaluationTimeMs:now});});
  assert.notEqual(same,bad); // shallow copy carrying the visible error flag
  assert.equal(same.ownerNov29LowerDegree,bad.ownerNov29LowerDegree);
  assert.equal(same.degrees,bad.degrees);
  assert.equal(same.touchLayerError,"boom");
  assert.equal("touchLayerError" in bad,false); // input not mutated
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

test("A8 point-in-time: a Replay evaluation at 11/26 sees no later touches and no seeds (store + previous snapshot)",()=>{
  const storePath=tmpStore();
  const live=Date.parse("2026-12-01T16:00:00Z");
  const liveOut=applyOwnerPriceTouchesV1({currentWavelength:packet(live),currentPrice:7300,
    bars10m:[bar("2026-12-01T15:00:00Z",7150,7400)],evaluationTimeMs:live,storePath});
  assert.equal(byKey(liveOut.ownerWaveRoadmap.intermediate.levels).r0500.touchedAt,"2026-12-01T15:00:00.000Z");
  const replay=Date.parse("2026-11-26T15:00:00Z");
  const withStore=applyOwnerPriceTouchesV1({currentWavelength:packet(replay),currentPrice:7100,
    bars10m:[],evaluationTimeMs:replay,storePath});
  assert.deepEqual(statuses(withStore.ownerWaveRoadmap.intermediate.levels),
    ["WATCH","WATCH","WATCH","WATCH","WATCH","WATCH"]);
  assert.equal(liveOut.ownerWaveRoadmap.intermediate.touchesEvaluatedAt,"2026-12-01T16:00:00.000Z");
  // A later snapshot's quote alone (no touches) must not leak either.
  const quoteOnly=structuredClone(liveOut);
  quoteOnly.ownerWaveRoadmap.intermediate.levels=packet(replay).ownerWaveRoadmap.intermediate.levels;
  quoteOnly.currentPrice=7400;
  const q=applyOwnerPriceTouchesV1({currentWavelength:packet(replay),previousWavelength:quoteOnly,
    currentPrice:7100,bars10m:[],evaluationTimeMs:replay});
  assert.equal(byKey(q.ownerWaveRoadmap.intermediate.levels).r0500.status,"WATCH");
  const withSnapshot=applyOwnerPriceTouchesV1({currentWavelength:packet(replay),
    previousWavelength:liveOut,currentPrice:7100,bars10m:[],evaluationTimeMs:replay});
  assert.deepEqual(statuses(withSnapshot.ownerWaveRoadmap.intermediate.levels),
    ["WATCH","WATCH","WATCH","WATCH","WATCH","WATCH"]);
  // The past-time run did not erase the later history.
  const models=JSON.parse(fs.readFileSync(storePath,"utf8")).models;
  const key=Object.keys(models).find(k=>k.startsWith('["a8","intermediate"'));
  assert.equal(models[key].r0500.touchedAt,"2026-12-01T15:00:00.000Z");
  assert.equal(models[key].r0236.touchEvidenceType,"OWNER_CHART_OBSERVATION");
  // Just before the seed time: stored owner observations stay hidden; at the seed time they show.
  const before=applyOwnerPriceTouchesV1({currentWavelength:packet(Date.parse("2026-11-29T20:53:59Z")),
    currentPrice:7100,bars10m:[],evaluationTimeMs:Date.parse("2026-11-29T20:53:59Z"),storePath});
  assert.equal(byKey(before.ownerWaveRoadmap.intermediate.levels).r0236.status,"WATCH");
  const at=applyOwnerPriceTouchesV1({currentWavelength:packet(Date.parse("2026-11-29T20:54:00Z")),
    currentPrice:7100,bars10m:[],evaluationTimeMs:Date.parse("2026-11-29T20:54:00Z"),storePath});
  assert.equal(byKey(at.ownerWaveRoadmap.intermediate.levels).r0236.status,"TOUCHED");
  assert.equal(byKey(at.ownerWaveRoadmap.intermediate.levels).r0500.status,"WATCH");
});

test("A8: Intermediate window starts at the owner-marked low 2026-11-20 12:00 AZ (19:00Z)",()=>{
  const t=Date.parse("2026-11-26T15:00:00Z"); // before seed time, so only bars can touch
  const early=applyOwnerPriceTouchesV1({currentWavelength:packet(t),currentPrice:7000,
    bars10m:[bar("2026-11-20T18:50:00Z",6950,7300)],evaluationTimeMs:t});
  assert.deepEqual(statuses(early.ownerWaveRoadmap.intermediate.levels),
    ["WATCH","WATCH","WATCH","WATCH","WATCH","WATCH"]);
  const onTime=applyOwnerPriceTouchesV1({currentWavelength:packet(t),currentPrice:7000,
    bars10m:[bar("2026-11-20T19:00:00Z",6950,7300)],evaluationTimeMs:t});
  const l=byKey(onTime.ownerWaveRoadmap.intermediate.levels);
  assert.equal(l.r0236.status,"TOUCHED");
  assert.equal(l.r0236.touchedAt,"2026-11-20T19:00:00.000Z");
  assert.equal(l.r0382.status,"TOUCHED");
  assert.equal(l.r0500.status,"WATCH");
});

test("A8: malformed store entries are dropped with a warning, without crashing",()=>{
  const storePath=tmpStore();
  const now=Date.parse("2026-11-30T16:00:00Z");
  applyOwnerPriceTouchesV1({currentWavelength:packet(now),currentPrice:7350,bars10m:[],
    evaluationTimeMs:now,storePath});
  const file=JSON.parse(fs.readFileSync(storePath,"utf8"));
  const key=Object.keys(file.models).find(k=>k.startsWith('["a8","intermediate"'));
  file.models[key].r0500={key:"r0500",status:"TOUCHED",price:7392,touchEvidenceType:{x:1},touchEvidence:"junk"};
  file.models[key].r0618={key:"r0618",status:"TOUCHED",price:7508.25,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchedAt:12345};
  fs.writeFileSync(storePath,JSON.stringify(file));
  const warnings=[];
  const orig=console.warn;
  console.warn=(...a)=>warnings.push(a.join(" "));
  let out;
  try{
    assert.doesNotThrow(()=>{out=applyOwnerPriceTouchesV1({currentWavelength:packet(now),
      currentPrice:7350,bars10m:[],evaluationTimeMs:now,storePath});});
  }finally{console.warn=orig;}
  const l=byKey(out.ownerWaveRoadmap.intermediate.levels);
  assert.equal(l.r0500.status,"WATCH");
  assert.equal(l.r0618.status,"WATCH");
  assert.equal(l.r0236.status,"TOUCHED");
  assert.equal(out.touchLayerError,undefined);
  assert.equal(warnings.length,1);
  assert.match(warnings[0],/dropped 2 malformed .*intermediate: r0500,r0618/);
  const after=JSON.parse(fs.readFileSync(storePath,"utf8")).models[key];
  assert.equal(after.r0500,undefined);
  assert.equal(after.r0618,undefined);
});

test("A8 window: Micro/Submicro bars count from the W1 high 2026-11-27 08:50Z (01:50 AZ), from the anchor file",()=>{
  const now=Date.parse("2026-11-30T16:00:00Z");
  const p=packet(now);
  assert.equal(p.ownerNov29LowerDegree.micro.w1.high.timeAz,"01:50"); // from owner-anchors.json
  const run=(iso,pk=packet(now),evalMs=now)=>applyOwnerPriceTouchesV1({currentWavelength:pk,currentPrice:7350,
    bars10m:[bar(iso,7150,7300)],evaluationTimeMs:evalMs});
  const early=run("2026-11-27T08:49:59Z");
  assert.equal(byKey(early.ownerNov29LowerDegree.micro.levels).r0500.status,"WATCH");
  assert.equal(byKey(early.ownerNov29LowerDegree.submicro.levels).r0500.status,"WATCH");
  const onTime=run("2026-11-27T08:50:00Z");
  for(const d of ["micro","submicro"]){
    const l=byKey(onTime.ownerNov29LowerDegree[d].levels).r0500;
    assert.equal(l.status,"TOUCHED");
    assert.equal(l.touchedAt,"2026-11-27T08:50:00.000Z");
    assert.equal(l.touchEvidenceType,"ES_10M_COMPLETED_OHLC");
  }
  // Follows a future anchor change (synthetic later W1 high time on the card).
  const moved=packet(now);
  moved.ownerNov29LowerDegree.micro.w1.high={...moved.ownerNov29LowerDegree.micro.w1.high,timeAz:"11:30"};
  assert.equal(byKey(run("2026-11-27T18:20:00Z",moved).ownerNov29LowerDegree.micro.levels).r0500.status,"WATCH");
  assert.equal(byKey(run("2026-11-27T18:30:00Z",moved).ownerNov29LowerDegree.micro.levels).r0500.status,"TOUCHED");
  const withHigh=(high)=>{const pk=packet(now);
    pk.ownerNov29LowerDegree.micro.w1.high={...pk.ownerNov29LowerDegree.micro.w1.high,...high};return pk;};
  const microAt=(iso,high,evalMs=now)=>{const o=run(iso,withHigh(high),evalMs);
    assert.equal(o.touchLayerError,undefined);return byKey(o.ownerNov29LowerDegree.micro.levels).r0500.status;};
  // Same time formats as the anchor reader: "1:50", "01:50 AZ", "1:50 AM".
  for(const timeAz of ["1:50","01:50 AZ","1:50 AM"]){
    assert.equal(microAt("2026-11-27T08:49:59Z",{timeAz}),"WATCH",timeAz);
    assert.equal(microAt("2026-11-27T08:50:00Z",{timeAz}),"TOUCHED",timeAz);
  }
  // "9:30" (single-digit hour) = 16:30Z.
  assert.equal(microAt("2026-11-27T16:29:59Z",{timeAz:"9:30"}),"WATCH");
  assert.equal(microAt("2026-11-27T16:30:00Z",{timeAz:"9:30"}),"TOUCHED");
  // Valid date, unusable time: the window starts at the end of that AZ day (fail closed).
  for(const timeAz of [null,"25:00","noon",42]){
    assert.equal(microAt("2026-11-27T08:50:00Z",{timeAz}),"WATCH",String(timeAz));
    assert.equal(microAt("2026-11-28T06:50:00Z",{timeAz}),"WATCH",String(timeAz)); // 11/27 23:50 AZ
    assert.equal(microAt("2026-11-28T07:00:00Z",{timeAz}),"TOUCHED",String(timeAz)); // 11/28 00:00 AZ
  }
  // Reviewer case: a new W1 high on 12/05 with a bad time. Bars from 11/27 must not count.
  const dec7=Date.parse("2026-12-07T16:00:00Z");
  const dec5={dateAz:"2026-12-05",timeAz:"bad"};
  assert.equal(microAt("2026-11-27T08:50:00Z",dec5,dec7),"WATCH");
  assert.equal(microAt("2026-12-05T20:00:00Z",dec5,dec7),"WATCH");
  assert.equal(microAt("2026-12-06T06:50:00Z",dec5,dec7),"WATCH");
  assert.equal(microAt("2026-12-06T07:00:00Z",dec5,dec7),"TOUCHED");
  // Rollover date (2026-02-31) is not a usable date: 08:50Z constant, never 2026-03-03.
  assert.equal(microAt("2026-11-27T08:49:59Z",{dateAz:"2026-02-31",timeAz:"01:50"}),"WATCH");
  assert.equal(microAt("2026-11-27T08:50:00Z",{dateAz:"2026-02-31",timeAz:"01:50"}),"TOUCHED");
  // No usable date at all: 08:50Z constant.
  for(const dateAz of [null,"11/27/2026",{}]){
    assert.equal(microAt("2026-11-27T08:49:59Z",{dateAz}),"WATCH");
    assert.equal(microAt("2026-11-27T08:50:00Z",{dateAz}),"TOUCHED");
  }
});

test("anchor reader AZ parser: formats, rollover, never throws",()=>{
  assert.equal(parseOwnerAnchorAzTimeV1("2026-11-27","01:50").ms,Date.parse("2026-11-27T08:50:00Z"));
  assert.equal(parseOwnerAnchorAzTimeV1("2026-11-27","9:30").ms,Date.parse("2026-11-27T16:30:00Z"));
  assert.equal(parseOwnerAnchorAzTimeV1("2026-11-27","01:50 AZ").ms,Date.parse("2026-11-27T08:50:00Z"));
  assert.equal(parseOwnerAnchorAzTimeV1("2026-11-27","12:30 AM").ms,Date.parse("2026-11-27T07:30:00Z"));
  assert.equal(parseOwnerAnchorAzTimeV1("2026-11-27","12:30 PM").ms,Date.parse("2026-11-27T19:30:00Z"));
  const bad=parseOwnerAnchorAzTimeV1("2026-11-27","24:00");
  assert.equal(bad.dateValid,true);assert.equal(bad.timeValid,false);
  assert.equal(bad.nextDayStartMs,Date.parse("2026-11-28T07:00:00Z"));
  for(const d of ["2026-02-31","2026-13-01","2026-00-10","2025-02-29"])
    assert.equal(parseOwnerAnchorAzTimeV1(d,"01:50").dateValid,false,d);
  assert.equal(parseOwnerAnchorAzTimeV1("2028-02-29","01:50").dateValid,true);
  for(const [d,t] of [[null,null],[undefined,"1:50"],[{},[]],[7,8]])
    assert.doesNotThrow(()=>parseOwnerAnchorAzTimeV1(d,t));
});
