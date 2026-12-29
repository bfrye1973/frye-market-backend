// Engine22C simple owner-model touch memory. READ_ONLY with respect to wave
// structure and execution. This records observations, not canonical approval.
import fs from "node:fs";
import path from "node:path";
import {parseOwnerAnchorAzTimeV1} from "../anchors/readOwnerAnchorsV1.js";
import {buildW4CTargetsV1,MINUTE_II_1215_STAGE,SUBMICRO_ABC_END_1215B_STAGE,MICRO_ABC_END_1216_STAGE,P4_END_1216_STAGES,SUBMICRO_C_1215_STAGE,MICRO_DOWN_1215_STAGE,SUBMICRO_RED_B_STAGE,SUBMICRO_RED_A_ABC_POINTS_FAILED_STAGE,MICRO_B_1214_STAGE,SUBMICRO_C_IN_MICRO_B_1214_STAGE,SUBMICRO_A_1217_STAGE,MICRO_BLANK_1217_STAGE,SUBMICRO_W5_UP_1218_STAGE,SUBMICRO_A_DOWN_1222_STAGE,MICRO_A_DOWN_1222_STAGE,MICRO_B_UP_1222_STAGE,SUBMICRO_C_UP_IN_MICRO_B_1222_STAGE,MICRO_C_DOWN_1222_STAGE,SUBMICRO_A_DOWN_IN_MICRO_C_1222_STAGE,MICRO_B_UP_1223_STAGE,SUBMICRO_C_UP_IN_MICRO_B_1223_STAGE,MICRO_W3_UP_1227_STAGE,SUBMICRO_W3_UP_1227_STAGE,MICRO_W4_DOWN_1229_STAGE,SUBMICRO_C_DOWN_1229_STAGE} from "./buildOwnerNov29LowerDegreeResearchV1.js";
import {evaluateMinuteW2CWaveEndV1,minuteW2CContextV1,minuteW2CStoreIdV1} from "./minuteW2CWaveEndV1.js";
import {SUBMICRO_W2_IN_W3_STAGE,evaluateSubmicro2V1,submicro2ContextV1,submicro2StoreIdV1,cLowBreachV1,cLowBreachStoreIdV1,C_LOW_BREACH_STATES,
  SUBMINUTE_W2_STAGE,SUBMICRO_SUPERSEDED_STAGE,completionLevelsStatusV1,firstCloseAboveV1} from "./minuteIiiSubmicro2V1.js";
import {SUBMICRO_P14_C_RETEST_STAGE,evaluateP14AbcV1,p14StoreIdV1} from "./p14AbcAfterLowV1.js";
import {SUBMICRO_TRIANGLE_WAIT_STAGE,SUBMICRO_TRIANGLE_POINTS_FAILED_STAGE,triangleWatchV1,triangleWatchStoreIdV1,TRIANGLE_WATCH_STATES} from "./submicroTriangleWaitV1.js";

const DEGREES = ["submicro", "micro", "subminute"];
const finite = x => typeof x === "number" && Number.isFinite(x) && x > 0 ? x : null;
// Owner 12/15: the Minute (ii) card (MINUTE_II_1215_STAGE) has its own hard limit (6898.00); the older Submicro / Micro commits that wrote
// the 12/11 Minute (ii) hard-limit kill (6982.50) onto the Minute card no longer touch it.
const liveMinute = nov29 => (nov29?.minute?.stage === MINUTE_II_1215_STAGE ? null : nov29?.minute);
const validKey = x => typeof x === "string" && /^[a-z0-9]+$/i.test(x);
const originMs = {
  micro: Date.parse("2026-10-15T13:30:00.000Z"),
  subminute: Date.parse("2026-10-01T14:00:00.000Z"),
  // Submicro W1 high timestamp has not been specified. No historical
  // candle backfill for this degree; use current/previous price observations.
  submicro: null,
};
function modelFor(degree, packet) {
  if (degree === "submicro" && packet?.ownerSubmicroCDown?.version === "engine22.submicroCDownOwnerWatch.v1") return packet.ownerSubmicroCDown;
  if (degree === "submicro" && packet?.ownerSubmicroADown?.version === "engine22.submicroADownOwnerWatch.v1") return packet.ownerSubmicroADown;
  if (degree === "micro" && packet?.ownerMicroCDown?.version === "engine22.microCDownOwnerWatch.v1") return packet.ownerMicroCDown;
  if (degree === "micro" && packet?.ownerMicroBDown?.version === "engine22.microBDownOwnerWatch.v1") return packet.ownerMicroBDown;
  if (degree === "submicro") return packet?.ownerSubmicroAbc?.version === "engine22.submicroAbcMicroC.v1" ? packet.ownerSubmicroAbc : packet?.ownerSubmicroW2;
  if (degree === "micro") return packet?.ownerMicroAbc?.version === "engine22.microAbcMinuteD.v1" ? packet.ownerMicroAbc : packet?.ownerMicroW3;
  return packet;
}
function modelId(degree, model) {
  if (degree === "submicro" && !["engine22.submicroW2OwnerProjection.v1","engine22.submicroAbcMicroC.v1","engine22.submicroADownOwnerWatch.v1","engine22.submicroCDownOwnerWatch.v1"].includes(model?.version)) return null;
  if (degree === "micro" && !["engine22.microW3OwnerProjection.v1","engine22.microAbcMinuteD.v1","engine22.microBDownOwnerWatch.v1","engine22.microCDownOwnerWatch.v1"].includes(model?.version)) return null;
  if (degree === "subminute" && !Array.isArray(model?.levels)) return null;
  const anchors = model?.anchors || (model?.version==="engine22.submicroCDownOwnerWatch.v1"?{waveA:model.waveA,waveB:model.waveB}:null) || (model?.version==="engine22.microCDownOwnerWatch.v1"?{waveA:model.waveA,waveB:model.waveB}:null) || (model?.version === "engine22.microBDownOwnerWatch.v1" ? model.waveA : null) || (model?.version === "engine22.submicroADownOwnerWatch.v1" ? {referenceLow:model.referenceLow,originHigh:model.originHigh} : null) || (degree === "submicro" && model?.version === "engine22.submicroAbcMicroC.v1" ? {waveA:model.waveA,waveB:model.waveB} : null) || (degree === "micro" && model?.version === "engine22.microAbcMinuteD.v1" ? {waveA:model.waveA,waveB:model.waveB} : null) || (degree === "subminute" ?
    {w1Low:7616.25,w1High:7847,w2Low:7673.25} : {});
  const levels = model?.levels;
  if (!Array.isArray(levels) || !levels.length ||
      !levels.every(l=>validKey(l.key)&&finite(l.price))) return null;
  return JSON.stringify([degree,anchors,levels.map(l=>[l.key,l.price])]);
}
function observations({degree,modelVersion,price,previousPrice,bars=[],evaluationTimeMs}) {
  const items=[];
  const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
  const current=finite(price),old=finite(previousPrice);
  const minMicroCOrigin=Date.parse("2026-10-20T12:00:00Z");
  const minSubmicroCOrigin=Date.parse("2026-10-21T14:00:00Z");
  const eligibleQuote=(degree!=="submicro"||modelVersion!=="engine22.submicroCDownOwnerWatch.v1"||now>=Date.parse("2026-10-23T01:50:00Z")) && (degree!=="micro"||modelVersion!=="engine22.microCDownOwnerWatch.v1"||now>=Date.parse("2026-10-21T16:00:00Z")) && (degree!=="micro" || modelVersion!=="engine22.microBDownOwnerWatch.v1" || now>=Date.parse("2026-10-21T18:00:00Z")) && (degree!=="submicro" || modelVersion!=="engine22.submicroADownOwnerWatch.v1" || now>=Date.parse("2026-10-21T18:00:00Z")) && (degree!=="micro" || modelVersion!=="engine22.microAbcMinuteD.v1" || now>=minMicroCOrigin) &&
    (degree!=="submicro" || modelVersion!=="engine22.submicroAbcMicroC.v1" || now>=minSubmicroCOrigin);
  if (current!==null && eligibleQuote) {
    items.push({low:old===null?current:Math.min(old,current),
      high:old===null?current:Math.max(old,current),
      time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
  }
  if (degree !== "submicro" || ["engine22.submicroAbcMicroC.v1","engine22.submicroADownOwnerWatch.v1","engine22.submicroCDownOwnerWatch.v1"].includes(modelVersion)) for (const b of Array.isArray(bars)?bars:[]) {
    const t=Number(b?.time),high=finite(b?.high),low=finite(b?.low);
    if(!Number.isSafeInteger(t)||t<=0||high===null||low===null||low>high)continue;
    const barStart=t*1000;
    const modelOrigin=modelVersion==="engine22.submicroCDownOwnerWatch.v1"?Date.parse("2026-10-23T01:50:00Z"):modelVersion==="engine22.microCDownOwnerWatch.v1"?Date.parse("2026-10-21T16:00:00Z"):["engine22.microBDownOwnerWatch.v1","engine22.submicroADownOwnerWatch.v1"].includes(modelVersion) ? Date.parse("2026-10-21T18:00:00Z") : degree==="submicro" && modelVersion==="engine22.submicroAbcMicroC.v1" ? Date.parse("2026-10-21T14:00:00Z") : (degree==="micro" && modelVersion==="engine22.microAbcMinuteD.v1" ? Date.parse("2026-10-20T12:00:00Z") : originMs[degree]);
    if(barStart<modelOrigin||barStart+600000>now)continue;
    items.push({low,high,time:new Date(barStart).toISOString(),source:"ES_10M_COMPLETED_OHLC"});
  }
  return items;
}
function readStore(filePath){
  try {
    const content=JSON.parse(fs.readFileSync(filePath,"utf8"));
    return content?.schema==="engine22.ownerPriceTouches.v1" && content?.models &&
      typeof content.models==="object" ? content.models : {};
  } catch {return {};}
}
function store(filePath,models){
  try {
    fs.mkdirSync(path.dirname(filePath),{recursive:true});
    const temp=filePath+".tmp";
    fs.writeFileSync(temp,JSON.stringify({schema:"engine22.ownerPriceTouches.v1",models}));
    fs.renameSync(temp,filePath);
    return true;
  } catch {return false;}
}
// A8 (issue #453): touch memory for the Nov 29 Micro/Submicro W2 DOWN support
// ladders and the Intermediate W1 UP prior-correction resistance ladder.
// Display/research only. Level prices are never changed; touches never un-touch.
const A8_OWNER_SEEDS_FROM_MS=Date.parse("2026-11-29T20:54:00Z"); // owner Nov 29 decision
const A8_SEEDS={
  micro:[{key:"r0236",price:7256.00,observedPrice:7223.50,observation:"OWNER_W2_A_LOW"}],
  submicro:[{key:"r0236",price:7261.50,observedPrice:7223.50,observation:"OWNER_W2_A_LOW"}],
  intermediate:[
    {key:"r0236",price:7131.75,observedPrice:7376.50,observation:"OWNER_W2_B_HIGH"},
    {key:"r0382",price:7275.75,observedPrice:7376.50,observation:"OWNER_W2_B_HIGH"},
  ],
};
function a8BarTimeMs(bar){
  const raw=bar?.time??bar?.timestamp??bar?.t;
  const parsed=typeof raw==="string"&&!/^\d+$/.test(raw)?Date.parse(raw):Number(raw);
  return Number.isFinite(parsed)?(parsed<1e11?parsed*1000:parsed):NaN;
}
const A8_OWNER_TYPE="OWNER_CHART_OBSERVATION";
function a8ValidEntry(e){
  return Boolean(e)&&typeof e==="object"&&!Array.isArray(e)&&
    // BELOW_W2_LOW (A12 count break, closed bars only) is stored with its bar time.
    (e.status==="TOUCHED"||(e.status==="BELOW_W2_LOW"&&typeof e.touchedAt==="string"&&Number.isFinite(Date.parse(e.touchedAt))))&&
    validKey(e.key)&&finite(e.price)!==null&&
    typeof e.touchEvidenceType==="string"&&e.touchEvidenceType.length>0&&
    (e.touchedAt===null||e.touchedAt===undefined||
      (typeof e.touchedAt==="string"&&Number.isFinite(Date.parse(e.touchedAt))))&&
    (e.touchEvidence===null||e.touchEvidence===undefined||
      (typeof e.touchEvidence==="object"&&!Array.isArray(e.touchEvidence)));
}
// Point-in-time: a saved touch is visible only at or after its touch time.
// Owner chart observations have no time; they are visible from the seed time.
// A closed 10m bar touch is visible only from the bar CLOSE (bar start + 10 min; touchBarStartUtc when a display layer
// already reports touchedAt at the close), never from the bar start (Sentinel #662).
const A8_BAR_TYPE="ES_10M_COMPLETED_OHLC";
function a8BarStartIso(e){
  return e.touchEvidenceType===A8_BAR_TYPE&&typeof e.touchBarStartUtc==="string"&&Number.isFinite(Date.parse(e.touchBarStartUtc))?e.touchBarStartUtc:e.touchedAt;
}
function a8VisibleAt(e,now){
  if(e.touchEvidenceType===A8_OWNER_TYPE)return now>=A8_OWNER_SEEDS_FROM_MS;
  const raw=a8BarStartIso(e);
  const at=typeof raw==="string"?Date.parse(raw):NaN;
  return Number.isFinite(at)&&(e.touchEvidenceType===A8_BAR_TYPE?at+600000:at)<=now;
}
// A12 phase (locked W2 retracement map only): {splitMs: W2-low bar start, w2LowPrice}. A touch from a
// bar that starts after the W2-low bar is a W3 pullback (touchPhase W3_PULLBACK), not a W2 touch; a
// level below the W2 low reached then is a count break (status BELOW_W2_LOW, not green).
// closedOnly (A14 W4 retracement): completed 10m bars only, no live quote.
function a8Ladder({name,model,anchors,side,startMs,oldModel,oldAnchors,disk,updates,phase=null,closedOnly=false,
  currentPrice,previousPrice,bars10m,now}){
  if(!model||!Array.isArray(model.levels)||!model.levels.length||
    !model.levels.every(l=>validKey(l?.key)&&finite(l?.price)))return null;
  const id=JSON.stringify(["a8",name,anchors,model.levels.map(l=>[l.key,l.price])]);
  const oldId=oldModel&&Array.isArray(oldModel.levels)?
    JSON.stringify(["a8",name,oldAnchors,oldModel.levels.map(l=>[l?.key,l?.price])]):null;
  // A previous snapshot from a later time (Replay) must not leak its quote or touches.
  const oldAt=typeof oldModel?.touchesEvaluatedAt==="string"?Date.parse(oldModel.touchesEvaluatedAt):NaN;
  const oldFromFuture=(Number.isFinite(oldAt)&&oldAt>now)||
    (Array.isArray(oldModel?.levels)&&oldModel.levels.some(x=>x?.status==="TOUCHED"&&
      (!a8ValidEntry(x)||!a8VisibleAt(x,now))));
  const same=oldId===id&&!oldFromFuture;
  const rawPast=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:{};
  // Validate stored entries; drop malformed ones (with one warning) instead of crashing.
  const past={},dropped=[];
  for(const [k,entry] of Object.entries(rawPast)){
    if(a8ValidEntry(entry)&&entry.key===k)past[k]=entry;else dropped.push(k);
  }
  if(dropped.length)console.warn(`[engine22 A8] dropped ${dropped.length} malformed touch store entr${dropped.length===1?"y":"ies"} for ${name}: ${dropped.join(",")}`);
  const isSupport=side==="SUPPORT";
  const observed=[];
  const quote=finite(currentPrice),oldQuote=same?finite(previousPrice):null;
  if(!closedOnly&&now>=startMs&&quote!==null)observed.push({
    low:oldQuote===null?quote:Math.min(quote,oldQuote),
    high:oldQuote===null?quote:Math.max(quote,oldQuote),
    time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
  for(const bar of Array.isArray(bars10m)?bars10m:[]){
    const at=a8BarTimeMs(bar);
    const low=finite(Number(bar?.low??bar?.l)),high=finite(Number(bar?.high??bar?.h));
    // Completed bars only: bar start + 10 minutes must be <= evaluation time.
    if(!Number.isFinite(at)||at<startMs||at+600000>now||
      low===null||high===null||low>high)continue;
    observed.push({low,high,time:new Date(at).toISOString(),source:"ES_10M_COMPLETED_OHLC"});
  }
  observed.sort((a,b)=>a.source===b.source?Date.parse(a.time)-Date.parse(b.time):
    a.source==="ES_10M_COMPLETED_OHLC"?-1:1);
  const seeds=now>=A8_OWNER_SEEDS_FROM_MS?(A8_SEEDS[name]||[]):[];
  const phaseOf=at=>!phase?{}:{touchPhase:Number.isFinite(Date.parse(at))&&Date.parse(at)>phase.splitMs?"W3_PULLBACK":"W2"};
  const levels=model.levels.map(level=>{
    // A12 M1: a locked retracement level at or above the owner W2 low was reached by W2 itself
    // (owner anchor; the live bar window never holds the W2 bars). Visible from the anchor's publish time.
    const oa=level.ownerAnchorTouch;
    // Owner recount 12/06: a C target at or above the owner C low was reached by C (owner point; the live bar window may not
    // hold the C bars). Visible from the card's publish time; touchedAt = close of the owner C-low bar.
    if(oa&&oa.type==="OWNER_C_LOW"&&Date.parse(oa.visibleFromUtc)<=now&&finite(oa.cLow)!==null&&oa.cLow<=level.price&&
      Number.isFinite(Date.parse(oa.touchedAt))&&Date.parse(oa.touchedAt)<=now)
      return {...level,price:level.price,status:"TOUCHED",provisional:true,touchEvidenceAvailable:true,
        touchEvidenceType:"OWNER_C_LOW",touchedAt:oa.touchedAt,...(oa.observedAtUtc?{touchedAtUtc:oa.touchedAt,touchObservedAtUtc:oa.observedAtUtc}:{}),
        touchEvidence:{verified:false,evidenceClass:"OWNER_C_LOW",rule:"LEVEL_AT_OR_ABOVE_OWNER_C_LOW",
          cLow:oa.cLow,cLowDateAz:oa.dateAz??null,cLowTimeAz:oa.timeAz??null,precision:"OWNER_ANCHOR"}};
    if(oa&&oa.type==="OWNER_W2_LOW_ANCHOR"&&Date.parse(oa.visibleFromUtc)<=now&&finite(oa.w2Low)!==null&&oa.w2Low<=level.price)
      return {...level,price:level.price,status:"TOUCHED",provisional:true,touchEvidenceAvailable:true,
        touchEvidenceType:"OWNER_W2_LOW_ANCHOR",touchedAt:null,touchPhase:"W2",
        touchEvidence:{verified:false,evidenceClass:"OWNER_W2_LOW_ANCHOR",rule:"LEVEL_AT_OR_ABOVE_OWNER_W2_LOW",
          w2Low:oa.w2Low,w2LowDateAz:oa.dateAz??null,w2LowTimeAz:oa.timeAz??null,precision:"OWNER_ANCHOR"}};
    const stored=past[level.key];
    const belowOf=(at,source,closed)=>({...level,price:level.price,status:closed?"BELOW_W2_LOW":"LIVE_BELOW_W2_LOW",countBreak:true,provisional:true,
      touchEvidenceAvailable:false,touchEvidenceType:source,touchedAt:at,touchPhase:closed?"BELOW_W2_LOW":"LIVE_BELOW_W2_LOW",
      touchEvidence:{verified:closed,evidenceClass:closed?"COUNT_BREAK_BELOW_W2_LOW":"LIVE_QUOTE_BELOW_W2_LOW",rule:"LOW_BELOW_OWNER_W2_LOW"}});
    // A stored closed-bar count break stays from the bar's close on (never flickers back to WATCH).
    if(phase&&stored?.status==="BELOW_W2_LOW"&&stored.price===level.price&&Date.parse(stored.touchedAt)+600000<=now)
      return belowOf(stored.touchedAt,stored.touchEvidenceType,true);
    const storedOk=stored&&stored.status==="TOUCHED"&&stored.price===level.price&&a8VisibleAt(stored,now)?stored:null;
    const snap=!storedOk&&same?oldModel.levels.find(x=>x?.key===level.key&&
      x?.price===level.price&&x?.status==="TOUCHED"):null;
    const prior=storedOk||(snap&&a8ValidEntry(snap)&&a8VisibleAt(snap,now)?snap:null);
    if(prior&&!(phase&&prior.touchEvidenceType==="OWNER_W2_LOW_ANCHOR"))return {...level,price:level.price,status:"TOUCHED",provisional:true,
      touchEvidenceAvailable:true,
      touchEvidenceType:prior.touchEvidenceType||"PREVIOUS_SNAPSHOT",
      // Native A8 convention: touchedAt = bar start (a display layer that shifted it to the close keeps touchBarStartUtc;
      // normalised back here so a chained snapshot never shifts twice).
      touchedAt:a8BarStartIso(prior)||null,touchEvidence:prior.touchEvidence||null,...phaseOf(a8BarStartIso(prior))};
    const seed=seeds.find(x=>x.key===level.key&&x.price===level.price);
    if(seed)return {...level,price:level.price,status:"TOUCHED",provisional:true,
      touchEvidenceAvailable:true,touchEvidenceType:"OWNER_CHART_OBSERVATION",
      touchedAt:null,touchEvidence:{verified:false,evidenceClass:"OWNER_CHART_OBSERVATION",
        observation:seed.observation,observedPrice:seed.observedPrice,precision:"TIME_UNKNOWN"}};
    const hit=observed.find(o=>isSupport?o.low<=level.price:o.high>=level.price);
    if(phase&&hit&&Date.parse(hit.time)>phase.splitMs){
      // Fail closed: without a usable W2 low a post-W2 hit is never shown (no green W3_PULLBACK).
      if(finite(phase.w2LowPrice)===null)return {...level,price:level.price,status:"WATCH",provisional:true,
        touchEvidenceAvailable:false,touchEvidenceType:null,touchedAt:null,touchPhase:"W2_LOW_UNKNOWN"};
      if(level.price<phase.w2LowPrice){
        const closedBreak=observed.find(o=>o.source==="ES_10M_COMPLETED_OHLC"&&Date.parse(o.time)>phase.splitMs&&o.low<=level.price);
        return closedBreak?belowOf(closedBreak.time,closedBreak.source,true):belowOf(hit.time,hit.source,false);
      }
    }
    return {...(hit?phaseOf(hit.time):{}),...level,price:level.price,status:hit?"TOUCHED":"WATCH",provisional:true,
      touchEvidenceAvailable:Boolean(hit),touchEvidenceType:hit?.source||null,
      touchedAt:hit?.time||null,
      touchEvidence:hit?{verified:hit.source==="ES_10M_COMPLETED_OHLC",
        evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"?"COMPLETED_CANDLE":"SNAPSHOT_PRICE",
        rule:isSupport?"BAR_LOW_AT_OR_BELOW_LEVEL":"BAR_HIGH_AT_OR_ABOVE_LEVEL"}:null};
  });
  // Keep valid stored touches that are not visible yet (a Replay evaluation
  // earlier than the touch) so a past-time run never erases later history.
  const keep=Object.fromEntries(Object.entries(past).filter(([k,e])=>
    !levels.some(l=>l.key===k&&(l.status==="TOUCHED"||l.status==="BELOW_W2_LOW"))));
  updates[id]={...keep,...Object.fromEntries(levels.filter(l=>l.status==="TOUCHED"||l.status==="BELOW_W2_LOW")
    .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
      touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
      touchEvidence:l.touchEvidence}]))};
  return levels;
}
// Micro/Submicro bar window starts at the W1 high. The card's w1.high carries the
// owner-anchor file's AZ date/time (owner-anchors.json via the Nov 29 builder), so
// the window follows future anchor changes. Parsed with the anchor reader's own rules.
// - valid date + valid time: that moment (AZ = UTC-7, no DST)
// - valid date, unparseable time: end of that AZ day (fail closed; no bar from
//   before or during the anchor day can count)
// - no usable date: owner-approved 2026-11-27 01:50 AZ = 08:50Z
const A8_W1_HIGH_FALLBACK_MS=Date.parse("2026-11-27T08:50:00Z");
function a8W1HighStartMs(model){
  const parsed=parseOwnerAnchorAzTimeV1(model?.w1?.high?.dateAz,model?.w1?.high?.timeAz);
  if(!parsed.dateValid)return A8_W1_HIGH_FALLBACK_MS;
  return parsed.timeValid?parsed.ms:parsed.nextDayStartMs;
}
// A11: W3 targets count bars from the W2 low (owner-anchor file via the card).
// Same parsing rules as the W1 high window; fallback = owner 2026-11-27 08:00 AZ = 15:00Z.
const A11_W2_LOW_FALLBACK_MS=Date.parse("2026-11-27T15:00:00Z");
function a8W2LowStartMs(model){
  const parsed=parseOwnerAnchorAzTimeV1(model?.w2Low?.dateAz,model?.w2Low?.timeAz);
  if(!parsed.dateValid)return A11_W2_LOW_FALLBACK_MS;
  return parsed.timeValid?parsed.ms:parsed.nextDayStartMs;
}
// A14: W4 retracement counts closed 10m bars from the owner W3-high time (fallback: owner
// 2026-12-01 13:45 AZ = 20:45Z; unparseable time -> end of that AZ day, fail closed).
const A14_W3_HIGH_FALLBACK_MS=Date.parse("2026-12-01T20:45:00Z");
function a8W3HighStartMs(model){
  const parsed=parseOwnerAnchorAzTimeV1(model?.w3High?.dateAz,model?.w3High?.timeAz);
  if(!parsed.dateValid)return A14_W3_HIGH_FALLBACK_MS;
  return parsed.timeValid?parsed.ms:parsed.nextDayStartMs;
}
const lowerW4Anchors=w=>w?{degree:w.degree,stage:w.stage??null,w2Low:w.w2Low?.price??null,
  w3High:w.w3High?.price??null,w3HighDateAz:w.w3High?.dateAz??null,w3HighTimeAz:w.w3High?.timeAz??null}:null;
const lowerW3Anchors=w=>w?{degree:w.degree,stage:w.stage??null,w1Length:w.w1?.length??null,
  w2Low:w.w2Low?.price??null,w2LowDateAz:w.w2Low?.dateAz??null,w2LowTimeAz:w.w2Low?.timeAz??null}:null;
// A15 (owner 2026-12-02, issue #502): dual scenario on a W4 card from the owner W4 first low.
// Closed 10m bars only (no live quote), counting bars that START AFTER the owner low's bar.
//  - B-up (scenario 1) and W5 (scenario 2) levels: resistance, touched on a completed 10m HIGH >= level.
//  - B high: highest confirmed wick swing high (2 closed bars each side, A14 rule), below the W3 high, from
//    a bar before the first 10m close below the low (then it is locked). Confirmed at the close of the 2nd
//    bar after it. Persisted in the touch store (list of confirmed swing highs, point in time).
//  - C targets (scenario 1) only after the B high: support, touched on a completed 10m LOW <= level from
//    bars after the B-high bar.
//  - Decider events from completed 10m CLOSES: below the low (scenario 1 C leg / scenario 2 broken) and
//    above the W3 high (scenario 1 broken / scenario 2 minimum met). First event per rule; persisted;
//    visible only from the bar close on. Scenario 2 itself is never auto-confirmed (owner decides).
export const A15_SWING_STRENGTH=2;
const A15_BAR_MS=600000;
const a15Iso=ms=>new Date(ms).toISOString();
function a15ClosedBars(bars10m,fromMs,now){
  const seen=new Set();
  return (Array.isArray(bars10m)?bars10m:[]).map(b=>({t:a8BarTimeMs(b),h:finite(Number(b?.high??b?.h)),l:finite(Number(b?.low??b?.l)),c:finite(Number(b?.close??b?.c))}))
    .filter(b=>Number.isFinite(b.t)&&b.h!==null&&b.l!==null&&b.c!==null&&b.l<=b.h&&b.t>=fromMs&&b.t+A15_BAR_MS<=now)
    .sort((x,y)=>x.t-y.t).filter(b=>seen.has(b.t)?false:(seen.add(b.t),true));
}
const a15IsSwingHigh=(b,j,k)=>j-k>=0&&j+k<b.length&&b.slice(j-k,j).every(x=>x.h<b[j].h)&&b.slice(j+1,j+k+1).every(x=>x.h<=b[j].h);
function a15LowBarMs(card){
  // The owner low's 10m bar (AZ time from the owner-anchor file via the card). Unparseable -> end of that
  // AZ day (fail closed); no usable date -> owner 2026-12-02 00:10 AZ = 07:10Z.
  const parsed=parseOwnerAnchorAzTimeV1(card?.w4FirstLow?.dateAz,card?.w4FirstLow?.timeAz);
  if(!parsed.dateValid)return Date.parse("2026-12-02T07:10:00Z");
  return parsed.timeValid?parsed.ms:parsed.nextDayStartMs;
}
const a15Event=e=>Boolean(e)&&typeof e==="object"&&typeof e.barStartUtc==="string"&&Number.isFinite(Date.parse(e.barStartUtc))&&
  finite(e.close)!==null&&typeof e.observedAtUtc==="string"&&Date.parse(e.observedAtUtc)===Date.parse(e.barStartUtc)+A15_BAR_MS;
const a15Swing=e=>Boolean(e)&&typeof e==="object"&&finite(e.price)!==null&&typeof e.barStartUtc==="string"&&Number.isFinite(Date.parse(e.barStartUtc))&&
  typeof e.confirmedAtUtc==="string"&&Date.parse(e.confirmedAtUtc)>Date.parse(e.barStartUtc);
function a15Scenarios({degree,card,oldCard,disk,updates,assignScenario,currentPrice,previousPrice,bars10m,now}){
  const sc=card.scenarios,s1=sc?.w4AbcBuilding,s2=sc?.w4CompleteW5Up;
  const lo=finite(card.w4FirstLow?.price),hi=finite(card.w3High?.price),aLen=finite(s1?.waveA?.length);
  if(!s1||!s2||lo===null||hi===null||aLen===null)return;
  const oldSc=oldCard?.stage==="W4_DOWN_DEVELOPING"?oldCard.scenarios:null;
  const lowBar=a15LowBarMs(card),startMs=lowBar+A15_BAR_MS;
  const anchors={degree,w3High:hi,w4FirstLow:lo,lowDateAz:card.w4FirstLow?.dateAz??null,lowTimeAz:card.w4FirstLow?.timeAz??null};
  const pseudo=(levels,at)=>({levels,touchesEvaluatedAt:at});
  const ladder=(name,levels,oldLevels,oldAt,side,from,anch)=>a8Ladder({name,model:pseudo(levels,sc.touchesEvaluatedAt),anchors:anch,side,closedOnly:true,
    startMs:from,oldModel:Array.isArray(oldLevels)?pseudo(oldLevels,oldAt):null,oldAnchors:anch,disk,updates,currentPrice,previousPrice,bars10m,now});
  const bUp=ladder(degree+"W4B",s1.bUpLevels,oldSc?.w4AbcBuilding?.bUpLevels,oldSc?.touchesEvaluatedAt,"RESISTANCE",startMs,anchors);
  const w5=ladder(degree+"W4W5",s2.w5Levels,oldSc?.w4CompleteW5Up?.w5Levels,oldSc?.touchesEvaluatedAt,"RESISTANCE",startMs,anchors);
  // A16: the owner marked B and chose scenario 1 (flat/zigzag): C-down from the owner B, own rules.
  if(sc.ownerChosenScenario==="W4_ABC_BUILDING"&&s1.bOwner)
    return a16OwnerChosen({degree,card,sc,s1,s2,oldSc,lo,hi,aLen,anchors,ladder,bUp,w5,disk,updates,assignScenario,bars10m,now});
  // Decider events + B-high swings (store entry of their own, validated on read).
  const storeId=JSON.stringify(["a15",degree+"W4Scenarios",anchors]);
  const raw=disk[storeId]&&typeof disk[storeId]==="object"&&!Array.isArray(disk[storeId])?disk[storeId]:{};
  const storedBelow=a15Event(raw.closeBelowLow)?raw.closeBelowLow:null,storedAbove=a15Event(raw.closeAboveW3High)?raw.closeAboveW3High:null;
  const storedSwings=(Array.isArray(raw.bSwingHighs)?raw.bSwingHighs:[]).filter(a15Swing);
  // From k bars before the owner-low bar: those bars are only the left side of a swing (never a B high).
  const bars=a15ClosedBars(bars10m,lowBar-A15_SWING_STRENGTH*A15_BAR_MS,now);
  const firstClose=test=>{const b=bars.find(x=>x.t>=startMs&&test(x.c));return b?{barStartUtc:a15Iso(b.t),close:b.c,observedAtUtc:a15Iso(b.t+A15_BAR_MS)}:null;};
  const earliest=(a,b)=>!a?b:!b?a:(Date.parse(a.barStartUtc)<=Date.parse(b.barStartUtc)?a:b);
  const visible=e=>e&&Date.parse(e.observedAtUtc)<=now?e:null;
  const below=earliest(visible(storedBelow),firstClose(c=>c<lo));
  const above=earliest(visible(storedAbove),firstClose(c=>c>hi));
  const k=A15_SWING_STRENGTH,swings=[];
  for(let j=0;j<bars.length;j++)if(bars[j].t>=startMs&&a15IsSwingHigh(bars,j,k)&&bars[j].h<hi&&bars[j].h>lo)
    swings.push({price:bars[j].h,barStartUtc:a15Iso(bars[j].t),confirmedAtUtc:a15Iso(bars[j+k].t+A15_BAR_MS)});
  const allSwings=[...storedSwings,...swings].filter((x,i,a)=>a.findIndex(y=>y.barStartUtc===x.barStartUtc)===i)
    .sort((x,y)=>Date.parse(x.barStartUtc)-Date.parse(y.barStartUtc));
  const cut=below?Date.parse(below.barStartUtc):Infinity;
  const eligible=allSwings.filter(x=>Date.parse(x.confirmedAtUtc)<=now&&Date.parse(x.barStartUtc)<cut&&x.price<hi&&x.price>lo);
  const bTop=eligible.reduce((m,x)=>!m||x.price>m.price?x:m,null);
  const bHigh=bTop?{...bTop,rule:"CONFIRMED_WICK_SWING_HIGH_2_BARS_EACH_SIDE",locked:Boolean(below),
    label:`B high ${bTop.price.toFixed(2)} (confirmed pivot${below?", locked by the close below "+lo.toFixed(2):", may move higher until C starts"})`}:null;
  let cLevels=[];
  if(bHigh){
    const c=buildW4CTargetsV1({bHigh:bHigh.price,aLength:aLen,countBreakAtOrBelow:finite(s1.countBreakZone?.atOrBelow)});
    const cAnch={...anchors,bHigh:bHigh.price,bHighBarUtc:bHigh.barStartUtc};
    const oldC=oldSc?.w4AbcBuilding?.bHigh?.barStartUtc===bHigh.barStartUtc?oldSc.w4AbcBuilding.cTargets?.levels:null;
    cLevels=ladder(degree+"W4C",c,oldC,oldSc?.touchesEvaluatedAt,"SUPPORT",Date.parse(bHigh.barStartUtc)+A15_BAR_MS,cAnch)||[];
  }
  const events=[...(below?[{id:"CLOSE_BELOW_W4_FIRST_LOW",...below,effect:"SCENARIO_1_C_LEG; SCENARIO_2_BROKEN"}]:[]),
    ...(above?[{id:"CLOSE_ABOVE_W3_HIGH",...above,effect:"SCENARIO_1_BROKEN; SCENARIO_2_MINIMUM_MET"}]:[])]
    .sort((x,y)=>Date.parse(x.barStartUtc)-Date.parse(y.barStartUtc));
  const status=below&&above?"BOTH_BROKEN_OWNER_TO_RECOUNT":below?"SCENARIO_1_C_LEG":above?"SCENARIO_1_BROKEN_OWNER_TO_DECIDE":"UNDECIDED";
  // Persist: earliest known event per rule (later-time ones kept for Replay) and every confirmed swing.
  const keepEvent=(stored,seen)=>earliest(stored,seen);
  updates[storeId]={
    ...(keepEvent(storedBelow,below)?{closeBelowLow:keepEvent(storedBelow,below)}:{}),
    ...(keepEvent(storedAbove,above)?{closeAboveW3High:keepEvent(storedAbove,above)}:{}),
    bSwingHighs:allSwings.map(x=>({price:x.price,barStartUtc:x.barStartUtc,confirmedAtUtc:x.confirmedAtUtc})),
  };
  assignScenario.push(()=>{
    if(bUp)s1.bUpLevels=bUp;
    if(w5)s2.w5Levels=w5;
    s1.bHigh=bHigh;
    s1.cTargets={...s1.cTargets,status:bHigh?(bHigh.locked?"B_HIGH_LOCKED":"B_HIGH_CONFIRMED"):"AWAITING_B_HIGH",levels:cLevels};
    s1.status=above?"BROKEN":below?"C_LEG":"OPEN";
    s2.status=below?"BROKEN":above?"MINIMUM_MET_OWNER_TO_DECIDE":"OPEN";
    sc.decider={...sc.decider,status,events};
    sc.touchesEvaluatedAt=a15Iso(now);
  });
}
// A16 (owner 2026-12-02 10:20 AZ): owner-marked W4 wave B, scenario 1 chosen (e.g. expanded flat).
// C-down Fibs from the owner B are support, TOUCHED on CLOSED 10m lows from the bar after the B bar (no
// live quote). Scenario 1 is BROKEN only on a 10m close above its B ceiling (flat: 1.618 x A; zigzag: the A
// start); a close above the W3 high is not a break for a flat. Scenario 2 stays NOT_CHOSEN.
function a16OwnerChosen({degree,sc,s1,s2,oldSc,lo,hi,aLen,anchors,ladder,bUp,w5,disk,updates,assignScenario,bars10m,now}){
  const b=finite(s1.bOwner?.price),ceil=finite(s1.bCeiling?.price);
  const bAt=parseOwnerAnchorAzTimeV1(s1.bOwner?.dateAz,s1.bOwner?.timeAz);
  const bBar=bAt.timeValid?bAt.ms:bAt.dateValid?bAt.nextDayStartMs:null;
  if(b===null||ceil===null||bBar===null)return;
  const cAnch={...anchors,bOwner:b,bDateAz:s1.bOwner.dateAz,bTimeAz:s1.bOwner.timeAz,pattern:s1.pattern??null};
  const oldC=oldSc?.w4AbcBuilding?.bOwner?.price===b?oldSc.w4AbcBuilding.cTargets?.levels:null;
  const cLevels=ladder(degree+"W4FlatC",s1.cTargets?.levels,oldC,oldSc?.touchesEvaluatedAt,"SUPPORT",bBar+A15_BAR_MS,cAnch);
  const storeId=JSON.stringify(["a16",degree+"W4OwnerChosen",cAnch,ceil]);
  const raw=disk[storeId]&&typeof disk[storeId]==="object"&&!Array.isArray(disk[storeId])?disk[storeId]:{};
  const storedAbove=a15Event(raw.closeAboveCeiling)?raw.closeAboveCeiling:null,storedBelow=a15Event(raw.closeBelowLow)?raw.closeBelowLow:null;
  const bars=a15ClosedBars(bars10m,bBar+A15_BAR_MS,now);
  const firstClose=test=>{const x=bars.find(y=>test(y.c));return x?{barStartUtc:a15Iso(x.t),close:x.c,observedAtUtc:a15Iso(x.t+A15_BAR_MS)}:null;};
  const earliest=(x,y)=>!x?y:!y?x:(Date.parse(x.barStartUtc)<=Date.parse(y.barStartUtc)?x:y);
  const visible=e=>e&&Date.parse(e.observedAtUtc)<=now?e:null;
  const above=earliest(visible(storedAbove),firstClose(c=>c>ceil));
  const below=earliest(visible(storedBelow),firstClose(c=>c<lo));
  const events=[...(below?[{id:"CLOSE_BELOW_A_LOW",...below,effect:"C_LEG_BELOW_A_LOW"}]:[]),
    ...(above?[{id:"CLOSE_ABOVE_B_CEILING",...above,effect:"SCENARIO_1_BROKEN_OWNER_TO_DECIDE"}]:[])]
    .sort((x,y)=>Date.parse(x.barStartUtc)-Date.parse(y.barStartUtc));
  updates[storeId]={...(earliest(storedAbove,above)?{closeAboveCeiling:earliest(storedAbove,above)}:{}),
    ...(earliest(storedBelow,below)?{closeBelowLow:earliest(storedBelow,below)}:{})};
  assignScenario.push(()=>{
    if(bUp)s1.bUpLevels=bUp;
    if(w5)s2.w5Levels=w5;
    if(cLevels)s1.cTargets={...s1.cTargets,levels:cLevels};
    s1.status=above?"BROKEN":below?"C_LEG":"OWNER_CHOSEN";
    s2.status="NOT_CHOSEN";
    sc.decider={...sc.decider,status:above?"SCENARIO_1_BROKEN_OWNER_TO_DECIDE":"OWNER_CHOSE_SCENARIO_1",events};
    sc.touchesEvaluatedAt=a15Iso(now);
  });
}
// W5 UP (owner 2026-12-02 20:49 AZ): W5 projections from the owner W4 low are resistance, TOUCHED on CLOSED 10m
// HIGHs (no live quote) from the bar after the W4-low bar. Rule events from closed 10m bars, first per rule,
// persisted, visible from the bar close: HIGH above the W3 high (minimum cleared: no truncation) and HIGH at or
// above the cap (W5 not shorter than W3: count rule broken, owner recounts). The kill rule (10m close below the
// W4 low) is in the transition rules.
const W5_STAGE_NAME="W5_UP_DEVELOPING";
const W5_END_ZONE_STAGE_NAME="W5_UP_END_ZONE";
// Owner recount 2026-12-06 (from 21:01Z): the Submicro card = the C targets of the Minute (iv) C leg (support, B - A x ratio).
const PARENT_C_STAGE_NAME="PARENT_W4_C_TARGETS";
// Owner degree shift 2026-12-07 (from 15:32Z): the Submicro card = every C fib of the Minute (ii) C leg (same ladder rules).
const PARENT_W2_C_STAGE_NAME="PARENT_W2_C_TARGETS";
const PARENT_C_STAGES=new Set([PARENT_C_STAGE_NAME,PARENT_W2_C_STAGE_NAME]);
// Display tags on the Minute (ii) C ladder after the touches: TOUCHED = "passed", the highest untouched level = "next".
function parentW2CNextTags(card){
  return()=>{
    if(!Array.isArray(card.levels))return;
    const next=[...card.levels].filter(l=>l?.status!=="TOUCHED").sort((x,y)=>y.price-x.price)[0]??null;
    card.levels=card.levels.map(l=>{const {passed,next:_n,displayTag,...rest}=l;
      return l.status==="TOUCHED"?{...rest,passed:true,displayTag:"passed"}:l===next?{...rest,next:true,displayTag:"next"}:rest;});
  };
}
const parentCAnchors=w=>w?{degree:w.degree,stage:w.stage??null,a:w.abc?.a?.end??null,b:w.parentLegs?.bHigh?.price??null,bDateAz:w.parentLegs?.bHigh?.dateAz??null,
  bTimeAz:w.parentLegs?.bHigh?.timeAz??null,c:w.parentLegs?.cLow?.price??null}:null;
// Minute (iv) C wave end (Engine 3 Lead 12/06 16:09 AZ): the first closed 10m bar from the first-touch bar on that closes
// above the confirm line (CONFIRMED) or below the kill line (KILLED) decides; the event is stored and never reverts. Returns a
// commit function (applied with the other A8 commits). Never earlier than the bar close.
function parentCWaveEndState({degree,card,disk,updates,bars10m,now}){
  const we=card.waveEnd,kill=finite(card.kill?.price),conf=finite(card.confirm?.price),from=Date.parse(we?.touchedAt??"");
  const id=JSON.stringify(["a8",degree+"ParentCEnd",{price:finite(we?.price),kill,conf,touchedAt:we?.touchedAt??null}]);
  let ev=null;
  const st=disk[id];
  if(st&&typeof st==="object"&&["CONFIRMED","KILLED"].includes(st.status)&&Date.parse(st.closeUtc)<=now&&Date.parse(st.barStartUtc)>=from)ev=st;
  if(!ev&&kill!==null&&conf!==null&&Number.isFinite(from)){
    const bars=(Array.isArray(bars10m)?bars10m:[]).map(b=>({at:a8BarTimeMs(b),close:finite(Number(b?.close??b?.c))}))
      .filter(b=>Number.isFinite(b.at)&&b.at>=from&&b.at+600000<=now&&b.close!==null).sort((a,b)=>a.at-b.at);
    const hit=bars.find(b=>b.close<kill||b.close>conf);
    if(hit){
      ev={status:hit.close<kill?"KILLED":"CONFIRMED",barStartUtc:new Date(hit.at).toISOString(),closeUtc:new Date(hit.at+600000).toISOString(),close:hit.close};
      updates[id]=ev;
    }
  }
  return()=>{
    if(!ev)return;
    const pub=Date.parse(we.publishFromUtc??"");
    card.waveEnd={...we,status:ev.status,statusChangedAtUtc:ev.closeUtc,statusBar:{startUtc:ev.barStartUtc,close:ev.close},
      publishedAtUtc:new Date(Math.max(Number.isFinite(pub)?pub:0,Date.parse(ev.closeUtc))).toISOString(),
      label:ev.status==="CONFIRMED"?`Minute (iv) C end CONFIRMED ${Number(we.price).toFixed(2)}: 10m close ${Number(ev.close).toFixed(2)} above ${Number(conf).toFixed(2)}`
        :`Minute (iv) C end KILLED: 10m close ${Number(ev.close).toFixed(2)} below ${Number(kill).toFixed(2)} — count dead, owner to recount`};
    card.status=ev.status==="CONFIRMED"?"END_CONFIRMED":"COUNT_DEAD";
    card.expectedNext={...card.expectedNext,active:ev.status==="CONFIRMED",after:ev.status==="CONFIRMED"?"NOW":"COUNT DEAD (owner recounts)",
      label:ev.status==="CONFIRMED"?"Minute (v) UP — Minute (iv) end confirmed":"None — count dead, owner to recount"};
  };
}
// Owner 12/07 13:03 AZ ("build the wave end alert"), from 20:03Z: the Minute (ii) C card follows the running C low (owner point,
// then closed 10m lows after it), marks C-ladder and Minute (ii) retrace levels TOUCHED at the close of the first bar that
// reached them, and publishes waveEnd CANDIDATE / DEVELOPING / KILLED. Steps and the kill event persist in the touch store.
function minuteW2CWaveEndCommit({card,minute,disk,updates,bars10m,now}){
  const ctx=minuteW2CContextV1(card);
  if(!ctx)return null;
  const id=minuteW2CStoreIdV1(ctx);
  const stored=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:null;
  const r=evaluateMinuteW2CWaveEndV1({submicro:card,minute,bars10m,now,stored});
  if(!r)return null;
  updates[id]=r.store;
  const touch=(l,list)=>{
    const t=r.levelTouch(l.price);
    if(t&&!(l.status==="TOUCHED"&&String(l.touchEvidenceType??"").startsWith("OWNER_")))
      return {...l,status:"TOUCHED",provisional:true,touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",
        touchedAt:t.touchedAt,touchedAtUtc:t.touchedAtUtc,touchObservedAtUtc:t.touchObservedAtUtc,touchBarStartUtc:t.touchBarStartUtc,
        touchEvidence:{verified:true,evidenceClass:"RUNNING_C_LOW_CLOSED_10M",rule:"RUNNING_C_LOW_AT_OR_BELOW_LEVEL",list,cLow:t.low}};
    // A closed-bar touch from the ladder layer (native: touchedAt = bar start) is reported at the bar close (same rule),
    // and only once the bar has closed (Replay: a later stored touch is WATCH, never TOUCHED in the future).
    if(!t&&l.status==="TOUCHED"&&l.touchEvidenceType==="ES_10M_COMPLETED_OHLC"){
      const st=Date.parse(l.touchBarStartUtc??l.touchedAt??"");
      if(!Number.isFinite(st)||st+A15_BAR_MS>now){
        const {touchedAtUtc,touchObservedAtUtc,touchBarStartUtc,...rest}=l;
        return {...rest,status:"WATCH",touchEvidenceAvailable:false,touchEvidenceType:null,touchedAt:null,touchEvidence:null};
      }
      const z=ms=>new Date(ms).toISOString().replace(".000Z","Z"),c=z(st+A15_BAR_MS),b=z(st);
      return {...l,touchedAt:c,touchedAtUtc:c,touchObservedAtUtc:c,touchBarStartUtc:b};
    }
    return l;
  };
  return()=>{
    const we=r.waveEnd,lo=r.cLow.price;
    if(Array.isArray(card.levels))card.levels=card.levels.map(l=>touch(l,"C_LADDER"));
    if(minute&&Array.isArray(minute.levels))minute.levels=minute.levels.map(l=>touch(l,"MINUTE_W2_RETRACE"));
    const abc=a=>a&&a.c?{...a,c:{...a.c,lowSoFar:lo,lowSoFarSource:r.cLow.source,lowSoFarAtUtc:r.cLow.touchedAt},
      label:typeof a.label==="string"?a.label.replace(/low so far [0-9.]+/,`low so far ${lo.toFixed(2)}`):a.label}:a;
    card.abc=abc(card.abc);
    card.cLowRunning=r.cLow;
    card.waveEnd={...card.waveEnd,...we};
    card.status=we.status==="CANDIDATE"?"END_CANDIDATE":we.status==="KILLED"?"COUNT_DEAD":"DEVELOPING";
    if(we.status==="KILLED")card.expectedNext={...card.expectedNext,active:false,after:"COUNT DEAD (owner recounts)",label:"None — count dead, owner to recount"};
    else if(we.status==="CANDIDATE")card.expectedNext={...card.expectedNext,after:`MINUTE (ii) END (C end candidate ${lo.toFixed(2)}; owner confirms)`};
    if(minute){minute.abc=abc(minute.abc);minute.w2CLowRunning=r.cLow;}
  };
}
// Shared touch rule (running low at or below a level): TOUCHED at the close of the first bar that reached it; an owner touch stays.
const runningLowTouch=(levelTouch,evidenceClass)=>(l,list)=>{
  const t=levelTouch(l.price);
  if(!t||(l.status==="TOUCHED"&&String(l.touchEvidenceType??"").startsWith("OWNER_")))return l;
  return {...l,status:"TOUCHED",provisional:true,touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",
    touchedAt:t.touchedAt,touchedAtUtc:t.touchedAtUtc,touchObservedAtUtc:t.touchObservedAtUtc,touchBarStartUtc:t.touchBarStartUtc,
    touchEvidence:{verified:true,evidenceClass,rule:"RUNNING_LOW_AT_OR_BELOW_LEVEL",list,low:t.low}};
};
// Owner 12/08 06:12 AZ (from 13:12Z): Submicro 1 up / Submicro 2 down card (+ the Minute (iii) card it belongs to).
//  (a) The Minute (ii) C wave end of #662 keeps running unchanged (same context, store id and leg id, so no duplicate phone alert): it is
//      evaluated on the C ladder / (ii) retrace that ride along in card.minuteW2C / minute.w2Backstop. If neither the bars nor the store
//      hold the owner C-low bar (owner anchor minute.w2.c.low), that bar is added as a step for this evaluation only (not stored) and
//      labelled as the owner anchor (source OWNER_C_LOW_ANCHOR, touch evidence OWNER_C_LOW, flag cLowOwnerSeeded).
//  (b) Submicro 2 running low on closed 10m bars after the owner point: retrace touches at the bar close, Submicro 3 targets from it.
//  (c) The C low 7209.50 (Minute MUST HOLD = Submicro 2 hard limit), one evaluation for both cards (cLowBreachV1): a wick below = flag
//      "hard limit breached by wick" + Submicro 3 targets hidden; a 10m close below = Minute (ii) C not done (mustHold BROKEN, (iii) targets
//      not valid, Submicro 1 broken). Stored, never reverts.
const OWNER_C_SRC="OWNER_C_LOW_ANCHOR";
function submicro2InMinuteIiiCommit({card,minute,disk,updates,bars10m,now}){
  const commits=[];
  const z=ms=>new Date(ms).toISOString().replace(".000Z","Z");
  const f=x=>Number(x).toFixed(2);
  const src=card.minuteW2C;
  if(src&&card.waveEnd?.scope==="MINUTE_W2_C"){
    const pseudo={waveEnd:card.waveEnd,parentLegs:src.parentLegs,abc:src.abc,kill:src.kill,confirm:src.confirm,levels:src.levels};
    const pseudoMin={levels:Array.isArray(minute?.w2Backstop?.levels)?minute.w2Backstop.levels:src.retrace};
    const ctx=minuteW2CContextV1(pseudo);
    if(ctx){
      const id=minuteW2CStoreIdV1(ctx);
      const st=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:null;
      const o=src.cLowOwner,oClose=Date.parse(o?.barCloseUtc??"");
      const ownerStep=finite(o?.price)&&o.price<ctx.seed&&Number.isFinite(oClose)&&oClose-A15_BAR_MS>=ctx.seedCloseMs&&oClose<=now
        ?{price:o.price,barStartUtc:z(oClose-A15_BAR_MS),closeUtc:z(oClose)}:null;
      const probe=evaluateMinuteW2CWaveEndV1({submicro:pseudo,minute:pseudoMin,bars10m,now,stored:st});
      const seeded=Boolean(probe&&ownerStep&&!(probe.cLow.price<=ownerStep.price));
      const r=seeded?evaluateMinuteW2CWaveEndV1({submicro:pseudo,minute:pseudoMin,bars10m,now,stored:{...(st??{}),steps:[...(Array.isArray(st?.steps)?st.steps:[]),ownerStep]}}):probe;
      if(r){
        updates[id]=probe.store; // the owner-seeded step is never stored as a bar
        const isOwnerBar=x=>seeded&&x===ownerStep.barStartUtc;
        const base=runningLowTouch(r.levelTouch,"RUNNING_C_LOW_CLOSED_10M");
        const touch=(l,list)=>{
          const t=base(l,list);
          if(t===l||!isOwnerBar(t.touchBarStartUtc))return t;
          return {...t,touchEvidenceType:"OWNER_C_LOW",touchEvidence:{verified:false,evidenceClass:OWNER_C_SRC,rule:"LEVEL_AT_OR_ABOVE_OWNER_C_LOW_ANCHOR",list,low:ownerStep.price}};
        };
        const relabel=x=>(x&&isOwnerBar(x.barStartUtc??x.startUtc)?{...x,source:OWNER_C_SRC}:x);
        commits.push(()=>{
          src.levels=src.levels.map(l=>touch(l,"C_LADDER"));
          if(minute?.w2Backstop&&Array.isArray(minute.w2Backstop.levels))minute.w2Backstop.levels=minute.w2Backstop.levels.map(l=>touch(l,"MINUTE_W2_RETRACE"));
          const cLow=relabel(r.cLow);
          card.waveEnd={...card.waveEnd,...r.waveEnd,cLow,touchBar:relabel(r.waveEnd.touchBar),...(seeded?{cLowOwnerSeeded:true}:{})};
          card.cLowRunning=cLow;
          if(minute)minute.w2CLowRunning=cLow;
          if(r.waveEnd.status==="KILLED"){card.status="COUNT_DEAD";card.expectedNext={...card.expectedNext,active:false,after:"COUNT DEAD (owner recounts)",label:"None — count dead, owner to recount"};}
        });
      }
    }
  }
  const ctx2=submicro2ContextV1(card);
  if(ctx2){
    const id=submicro2StoreIdV1(ctx2);
    const st=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:null;
    const r=evaluateSubmicro2V1({card,bars10m,now,stored:st});
    if(r){
      updates[id]=r.store;
      const touch=runningLowTouch(r.levelTouch,"RUNNING_W2_LOW_CLOSED_10M");
      commits.push(()=>{
        card.levels=card.levels.map(l=>touch(l,"SUBMICRO_2_RETRACE"));
        card.w2LowRunning=r.low;
        card.next={...card.next,fromLow:r.next.fromLow,fromLowAtUtc:r.next.fromLowAtUtc,fromLowSource:r.next.fromLowSource,levels:r.next.levels,
          label:`NEXT: Submicro 3 up from the Submicro 2 low ${f(r.next.fromLow)} = low + ${f(r.next.length)} x RATIO (recomputed from the running low)`,
          ...(r.next.notValid?{notValid:true,notValidLabel:r.next.notValidLabel}:{})};
      });
    }
  }
  // (c) C-low breach, shared by both cards.
  // Owner override (from 15:41Z): the owner line is watched from the 10m bar that holds the owner time (Sentinel #690 B3), never earlier.
  const armMs=card.hardLimit?.ownerOverride?Math.floor(Date.parse(card.killRule?.armedFromUtc??"")/A15_BAR_MS)*A15_BAR_MS:NaN;
  const line=finite(card.hardLimit?.price),fromMs=Math.max(Date.parse(card.minuteW2C?.cLowOwner?.barCloseUtc??""),Number.isFinite(armMs)?armMs:-Infinity);
  const br=line!==null&&Number.isFinite(fromMs)?(()=>{
    const id=cLowBreachStoreIdV1({line,fromMs});
    const st=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:null;
    const x=cLowBreachV1({line,fromMs,bars10m,now,stored:st});
    if(x)updates[id]=x.store;
    return x;
  })():null;
  // Owner override 12/08 08:41 AZ (from 15:41Z): the line is the owner invalidation (7190.00), the C low stays the rule-based reference.
  const ovr=card.hardLimit?.ownerOverride&&finite(card.hardLimit?.ruleBasedLimit?.price)!==null?card.hardLimit:null;
  const cRef=ovr?ovr.ruleBasedLimit.price:line;
  const lineName=ovr?`Owner invalidation ${f(line)}`:`Hard limit ${f(line)}`;
  if(br&&br.state!==C_LOW_BREACH_STATES.OK){
    commits.push(()=>{
      const lo=finite(card.cLowRunning?.price)??finite(minute?.w2CLowRunning?.price)??br.wick?.low??null;
      const loTxt=lo===null?"":` (low so far ${f(lo)})`;
      const wickFlag=br.wick?{type:"HARD_LIMIT_BREACHED_BY_WICK",line,barStartUtc:br.wick.barStartUtc,closeUtc:br.wick.closeUtc,low:br.wick.low,
        ...(ovr?{ownerInvalidation:true}:{}),
        label:`${lineName} breached by wick: 10m low ${f(br.wick.low)} (bar closed ${br.wick.closeUtc}), close held above`}:null;
      const broken=br.close?{status:"BROKEN",brokenAtUtc:br.close.closeUtc,brokenBar:{startUtc:br.close.barStartUtc,close:br.close.close}}:null;
      // Submicro card.
      card.hardLimitBreach={state:br.state,wick:br.wick,close:br.close};
      card.flags=[...(Array.isArray(card.flags)?card.flags:[]),...(wickFlag&&!broken?[wickFlag]:[])];
      card.next={...card.next,levels:[],hiddenLevels:card.next?.levels??[],notValid:true,
        notValidLabel:broken?`${ovr?`${lineName} broken`:"Submicro 1 broken"} (10m close ${f(br.close.close)} below ${f(line)}): no Submicro 3 targets`:`${lineName} breached by wick: Submicro 3 targets hidden until the owner recounts`};
      if(broken){
        if(card.status!=="COUNT_DEAD")card.status="W1_BROKEN_PARENT_C_NOT_DONE";
        card.headline=ovr?`OWNER INVALIDATION ${f(line)} BROKEN — ${card.killRule?.alternate??"Minute (ii) C not done"}${loTxt}`:`SUBMICRO 1 BROKEN — Minute (ii) C not done${loTxt}`;
        card.killRule={...card.killRule,firedAtUtc:br.close.closeUtc,firedBar:{startUtc:br.close.barStartUtc,close:br.close.close}};
        card.expectedNext={...card.expectedNext,active:false,after:"SUBMICRO 1 BROKEN (owner recounts)",label:`None — ${card.killRule.label}`};
      }else if(card.status!=="COUNT_DEAD")card.status="HARD_LIMIT_BREACHED_BY_WICK";
      // Minute card.
      minuteLineBreachApply({minute,br,ovr,line,cRef,loTxt,wickFlag,broken});
    });
  }
  // (d) Owner override only: price below the C low (rule-based line) but no 10m close below the owner invalidation = NOT broken. The (ii) C
  // extends: show the running C low and a flag; the Submicro count restarts from the new C low (owner to confirm; no new waves invented).
  // The (iii) targets are not recomputed by this code: they stay provisional, measured from the C low.
  if(ovr&&!(br&&br.state===C_LOW_BREACH_STATES.CLOSE)){
    commits.push(()=>{
      const run=[card.cLowRunning,minute?.w2CLowRunning,card.w2LowRunning].map(x=>finite(x?.price)===null?null:x).filter(Boolean)
        .sort((x,y)=>x.price-y.price)[0]??null;
      if(!run||!(run.price<cRef))return;
      const at=run.touchedAt??run.closeUtc??null;
      const ext={type:"C_EXTENDING",cLow:cRef,newCLowSoFar:run.price,newCLowAtUtc:at,ownerInvalidation:line,ownerToConfirm:true,
        label:`C extending — new Minute (ii) C low so far ${f(run.price)} (below the C low ${f(cRef)}, above the owner invalidation ${f(line)}): not broken`};
      // Submicro: wave 2 can never be below the wave 1 start, so the Submicro 1 / 2 count from the C low is void (Sentinel #690 B1). The card
      // keeps its kill line (the owner invalidation, still watched by the count gate) but is no live Submicro 2: countVoid (Engine 3 / 4
      // readSubmicroCard: expectation CANCELLED, ENGINE22_SUBMICRO_COUNT_VOID, no LONG), retrace kept as history, no Submicro 3 targets.
      // (transitionState is owned by the A11 transition engine, which rewrites it after this layer, so it is not used here.)
      card.cExtending=ext;
      card.flags=[...(Array.isArray(card.flags)?card.flags:[]),ext];
      card.status="SUBMICRO_COUNT_VOID_C_EXTENDING";
      card.w1Status="VOID_C_EXTENDING";
      card.countVoid={reason:"W2_BELOW_W1_START",since:at,cLowSoFar:run.price,ownerToSetNewSubmicro1Start:true,
        label:`Submicro 1 / 2 from ${f(cRef)} void: price went below the Submicro 1 start (wave 2 never below the wave 1 start); owner to set the new Submicro 1 start`};
      card.headline=`SUBMICRO COUNT VOID — MINUTE (ii) C EXTENDING (C low so far ${f(run.price)}); owner to set the new Submicro 1 start`;
      card.submicroRestart={status:"C_EXTENDING",fromCLowSoFar:run.price,fromAtUtc:at,ownerToConfirm:true,
        label:`C extending — Submicro count restarts from the new C low ${f(run.price)} (owner to confirm)`};
      card.voidedLevels=Array.isArray(card.levels)?card.levels:[];
      card.levels=[];
      card.levelsLabel=`NO LIVE SUBMICRO 2 LEVELS (count void; history: Submicro 2 retrace of 1 ${f(cRef)} -> ${f(card.w1?.high?.price)} in voidedLevels)`;
      card.next={...card.next,levels:[],hiddenLevels:Array.isArray(card.next?.hiddenLevels)?card.next.hiddenLevels:(card.next?.levels??[]),notValid:true,
        notValidLabel:`C extending — Submicro count restarts from the new C low ${f(run.price)} (owner to confirm): no Submicro 3 targets`};
      card.expectedNext={...card.expectedNext,active:false,after:"OWNER SETS THE NEW SUBMICRO 1 START",label:"None — Submicro count void (Minute (ii) C extending)"};
      card.completionRule=card.countVoid.label;
      minuteCExtendingApply({minute,ext,run,cRef,at});
    });
  }
  return commits.length?()=>{for(const c of commits)c();}:null;
}
// The Minute (iii) card's must-hold line (the (ii) C low or the owner invalidation) after a wick / close below it (moved out of
// submicro2InMinuteIiiCommit unchanged so the Subminute card can drive it from 12/08 22:03Z).
function minuteLineBreachApply({minute,br,ovr,line,cRef,loTxt,wickFlag,broken}){
  const f=x=>Number(x).toFixed(2);
  if(minute&&minute.mustHold){
    minute.mustHold={...minute.mustHold,...(broken??{status:"BREACHED_BY_WICK"}),...(wickFlag?{wickBreach:{barStartUtc:wickFlag.barStartUtc,closeUtc:wickFlag.closeUtc,low:wickFlag.low}}:{})};
    minute.flags=[...(Array.isArray(minute.flags)?minute.flags:[]),...(wickFlag&&!broken?[wickFlag]:[])];
    if(broken){
      minute.status="C_NOT_DONE";
      minute.headline=ovr?`MINUTE (ii) C NOT DONE — COUNT WRONG, OWNER TO RECOUNT (10m close ${f(br.close.close)} below owner invalidation ${f(line)})${loTxt}`:`MINUTE (ii) C NOT DONE — C running${loTxt}`;
      minute.invalidLevels=minute.levels;
      minute.levels=[];
      minute.levelsLabel=`(iii) TARGETS NOT VALID UNTIL A NEW C LOW (10m close ${f(br.close.close)} below ${f(line)})`;
      minute.next={...minute.next,status:"AWAITING_NEW_C_LOW",levels:[],label:"(iii) targets not valid until a new C low (owner recounts)"};
      minute.waveEnd={...minute.waveEnd,status:"NOT_DONE",statusChangedAtUtc:br.close.closeUtc,label:ovr
        ?`(ii) C end candidate ${f(cRef)} failed: 10m close ${f(br.close.close)} below the owner invalidation ${f(line)} — count wrong, owner to recount${loTxt}`
        :`(ii) C end candidate ${f(line)} failed: 10m close ${f(br.close.close)} below — C running${loTxt}`};
    }else if(minute.status==="CANDIDATE")minute.status="CANDIDATE_HARD_LIMIT_BREACHED_BY_WICK";
  }
}
// The Minute (iii) card while the (ii) C extends between the owner invalidation and the C low (moved out unchanged, see above).
function minuteCExtendingApply({minute,ext,run,cRef,at}){
  const f=x=>Number(x).toFixed(2);
  if(minute){
    minute.cExtending=ext;
    minute.flags=[...(Array.isArray(minute.flags)?minute.flags:[]),ext];
    minute.status="C_EXTENDING";
    // Sentinel #690 B6: the C end candidate 7209.50 is no longer the C end.
    minute.headline=`MINUTE (ii) C EXTENDING — C low so far ${f(run.price)} (was ${f(cRef)})`;
    minute.waveEnd={...minute.waveEnd,status:"DEVELOPING",price:null,lowSoFar:run.price,statusChangedAtUtc:at,
      label:`(ii) C EXTENDING — C low so far ${f(run.price)} (was ${f(cRef)}); (ii) end not set (owner confirms)`};
    const note=`provisional — measured from ${f(cRef)}`;
    minute.levels=(Array.isArray(minute.levels)?minute.levels:[]).map(l=>({...l,provisional:true,measuredFrom:cRef,provisionalNote:note}));
    minute.levelsLabel=`${minute.levelsLabel} (${note}; C extending, new C low so far ${f(run.price)})`;
    if(minute.next)minute.next={...minute.next,levels:minute.levels,provisionalNote:note};
  }
}
// Owner 12/08 15:03 AZ (from 22:03Z): the Subminute (2) card (A-B-C after the Minute (ii) low, (1) up from (C), (2) down in motion).
//  (b) (2) running low on closed 10m bars after the owner point: retrace touches at the bar close, NEXT (3) targets from it (same rules as
//      the Submicro 2 card; own store id).
//  (c) Kill line = the Minute must-hold line in force (owner invalidation 7190.00): one evaluation with the SAME store id as before 22:03Z
//      (line + owner time), which also drives the Minute (iii) must hold (minuteLineBreachApply), so no event is lost or repeated.
//  (d) Subminute must hold = the (C) low (P5): wick = flag + NEXT hidden; 10m close below = BROKEN (Subminute (1) broken, (C) end wrong).
//      Watched from the 10m bar that holds the publish time. (A) line: a 10m close below = pattern dead (P14). Stored, never reverts.
//  (e) P5 completion status (HOLDING / TOUCHED / DEEP / BREACHED_BY_WICK / BROKEN / CROSSED) and the P14 confirm line (10m close above B
//      seen; 5 up + owner confirm still needed). (f) Minute (ii) C extending (owner override only), as before.
function subminuteW2Commit({card,minute,submicro,disk,updates,bars10m,now}){
  const commits=[];
  const f=x=>Number(x).toFixed(2);
  const sm=Array.isArray(card.waves)?card.waves.map(w=>w?.mark):[];
  const m1=sm[0]??"(1)",m2=sm[1]??"(2)",m3=sm[2]??"(3)";
  const lenTxt=finite(card.w1?.length)!==null?f(card.w1.length):"?";
  // (b)
  const ctx=submicro2ContextV1(card);
  let run=null;
  if(ctx){
    const id=submicro2StoreIdV1(ctx);
    const st=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:null;
    const r=evaluateSubmicro2V1({card,bars10m,now,stored:st});
    if(r){
      updates[id]=r.store;run=r;
      const touch=runningLowTouch(r.levelTouch,"RUNNING_W2_LOW_CLOSED_10M");
      commits.push(()=>{
        card.levels=card.levels.map(l=>touch(l,"SUBMINUTE_2_RETRACE"));
        card.w2LowRunning=r.low;
        card.next={...card.next,fromLow:r.next.fromLow,fromLowAtUtc:r.next.fromLowAtUtc,fromLowSource:r.next.fromLowSource,levels:r.next.levels,
          label:`NEXT: Subminute ${m3} up from the ${m2} low ${f(r.next.fromLow)} = low + ${lenTxt} x RATIO (recomputed from the running low)`,
          ...(r.next.notValid?{notValid:true,notValidLabel:`Subminute ${m2} low ${f(r.next.fromLow)} is below the ${m1} start ${f(ctx.w1Low)}: no ${m3} targets`}:{})};
      });
    }
  }
  const breach=(line,fromMs)=>{
    if(finite(line)===null||!Number.isFinite(fromMs))return null;
    const id=cLowBreachStoreIdV1({line,fromMs});
    const st=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:null;
    const x=cLowBreachV1({line,fromMs,bars10m,now,stored:st});
    if(x)updates[id]=x.store;
    return x;
  };
  // (c) Kill line (owner invalidation), same store id as the 13:12Z-22:03Z Submicro card used.
  const ovr=card.killRule?.ownerOverride&&finite(card.killRule.ownerOverride.replaces)!==null?card.killRule.ownerOverride:null;
  const cLowClose=Date.parse(submicro?.minuteW2C?.cLowOwner?.barCloseUtc??minute?.w2CLow?.barCloseUtc??"");
  const ovrArm=ovr?Math.floor(Date.parse(ovr.fromUtc??"")/A15_BAR_MS)*A15_BAR_MS:NaN;
  const kLine=finite(card.killRule?.price);
  const kFrom=Math.max(cLowClose,Number.isFinite(ovrArm)?ovrArm:-Infinity);
  const br=breach(kLine,kFrom);
  const cRef=ovr?ovr.replaces:kLine;
  if(br&&br.state!==C_LOW_BREACH_STATES.OK){
    commits.push(()=>{
      const lo=finite(submicro?.cLowRunning?.price)??finite(minute?.w2CLowRunning?.price)??br.wick?.low??null;
      const loTxt=lo===null?"":` (low so far ${f(lo)})`;
      const lineName=ovr?`Owner invalidation ${f(kLine)}`:`Hard limit ${f(kLine)}`;
      const wickFlag=br.wick?{type:"HARD_LIMIT_BREACHED_BY_WICK",line:kLine,barStartUtc:br.wick.barStartUtc,closeUtc:br.wick.closeUtc,low:br.wick.low,
        ...(ovr?{ownerInvalidation:true}:{}),
        label:`${lineName} breached by wick: 10m low ${f(br.wick.low)} (bar closed ${br.wick.closeUtc}), close held above`}:null;
      const broken=br.close?{status:"BROKEN",brokenAtUtc:br.close.closeUtc,brokenBar:{startUtc:br.close.barStartUtc,close:br.close.close}}:null;
      // Sentinel #701: the shared evaluation starts at the owner line time (15:41Z, Minute must hold); the Subminute kill is watched from
      // its own armedFromUtc (22:03Z, like the count gate): an event that closed at or before it is not this card's kill (no fired time
      // before armed). The Minute card still gets it below.
      const armed=Date.parse(card.killRule?.armedFromUtc??"");
      const mine=e=>Boolean(e)&&!(Date.parse(e.closeUtc)<=armed);
      card.killLineBreach={state:br.state,wick:br.wick,close:br.close,watchFromUtc:card.killRule?.armedFromUtc??null};
      card.flags=[...(Array.isArray(card.flags)?card.flags:[]),...(wickFlag&&!broken&&mine(br.wick)?[wickFlag]:[])];
      if(broken&&mine(br.close)){
        card.killRule={...card.killRule,firedAtUtc:br.close.closeUtc,firedBar:{startUtc:br.close.barStartUtc,close:br.close.close}};
        card.status="KILLED_PARENT_C_NOT_DONE";
        card.headline=`${ovr?`OWNER INVALIDATION ${f(kLine)}`:`KILL LINE ${f(kLine)}`} BROKEN — ${card.killRule.alternate??"Minute (ii) C not done"}${loTxt}`;
        card.next={...card.next,levels:[],hiddenLevels:card.next?.levels??[],notValid:true,notValidLabel:`${lineName} broken (10m close ${f(br.close.close)}): no ${m3} targets`};
        card.expectedNext={...card.expectedNext,active:false,after:"COUNT WRONG (owner recounts)",label:`None — ${card.killRule.label}`};
        // Owner 12/08 16:43 AZ "use 7190 current line": the owner line also kills this A-B-C.
        if(card.abc)card.abc={...card.abc,status:"DEAD",patternDead:{atUtc:br.close.closeUtc,barStartUtc:br.close.barStartUtc,close:br.close.close,
          label:`A-B-C pattern dead: 10m close ${f(br.close.close)} below the owner line ${f(kLine)} (owner 12/08 16:43 AZ)`}};
      }
      minuteLineBreachApply({minute,br,ovr,line:kLine,cRef,loTxt,wickFlag,broken});
    });
  }
  // (d) Wave-1 must hold (the (C) low; display / P5 only, owner 12/08 16:43 AZ), watched from the 10m bar that holds the publish time.
  //     A 10m close below = C extending, Subminute count void, owner to set the new (C): not a kill, not read by the count gate.
  const mh=card.w1MustHold&&typeof card.w1MustHold==="object"?card.w1MustHold:null;
  const mhFrom=Math.floor(Date.parse(mh?.armedFromUtc??card.publishFromUtc??"")/A15_BAR_MS)*A15_BAR_MS;
  const br2=mh?breach(finite(mh.price),mhFrom):null;
  // (e) CROSSED (the (1) top) and the P14 confirm line (B), closed 10m bars after the owner (2) low point.
  // Sentinel #701: stored (permanent only CLOSE_FINAL 60 s after the bar close, like every close event), so the event never vanishes when
  // its bar leaves the snapshot window; shown only from its bar close.
  const seedClose=Date.parse(card.w2LowSoFar?.barCloseUtc??"");
  const storedAbove=(key,line)=>{
    if(line===null||!Number.isFinite(seedClose))return null;
    const id=JSON.stringify(["e22","subminuteCloseAbove",{key,line,fromUtc:new Date(seedClose).toISOString()}]);
    const raw=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id].event:null;
    const okSt=raw&&typeof raw==="object"&&finite(raw.close)!==null&&raw.close>line&&Date.parse(raw.barStartUtc)>=seedClose&&Date.parse(raw.closeUtc)===Date.parse(raw.barStartUtc)+A15_BAR_MS?raw:null;
    const fresh=firstCloseAboveV1({line,fromMs:seedClose,bars10m,now});
    const all=!okSt?fresh:!fresh?okSt:Date.parse(okSt.barStartUtc)<=Date.parse(fresh.barStartUtc)?okSt:fresh;
    const fin=all&&now-Date.parse(all.closeUtc)>=60000?all:null;
    updates[id]=fin?{event:fin}:{};
    return all&&Date.parse(all.closeUtc)<=now?all:null;
  };
  const crossed=storedAbove("break",finite(card.completionLevels?.break?.price));
  const aboveB=storedAbove("confirmB",finite(card.abc?.confirm?.price));
  commits.push(()=>{
    if(br2&&br2.state!==C_LOW_BREACH_STATES.OK&&mh){
      const broken=br2.close?{status:"BROKEN",brokenAtUtc:br2.close.closeUtc,brokenBar:{startUtc:br2.close.barStartUtc,close:br2.close.close}}:null;
      const wick=br2.wick?{barStartUtc:br2.wick.barStartUtc,closeUtc:br2.wick.closeUtc,low:br2.wick.low}:null;
      card.w1MustHold={...card.w1MustHold,...(broken??{status:"BREACHED_BY_WICK"}),...(wick?{wickBreach:wick}:{})};
      card.w1MustHoldBreach={state:br2.state,wick:br2.wick,close:br2.close};
      if(broken){
        const lo=finite(card.w2LowRunning?.price)??br2.close.close;
        const at=br2.close.closeUtc;
        const ext={type:"C_EXTENDING",cLow:mh.price,newCLowSoFar:lo,since:at,ownerToConfirm:true,notAKill:true,
          label:`C extending — 10m close ${f(br2.close.close)} below (C) ${f(mh.price)}: new (C) low so far ${f(lo)}; Subminute count void, owner to set the new (C) (not a kill)`};
        card.cExtending=ext;
        card.flags=[...(Array.isArray(card.flags)?card.flags:[]),ext];
        card.countVoid={reason:"W2_BELOW_W1_START",since:at,cLowSoFar:lo,ownerToSetNewC:true,notAKill:true,
          label:`Subminute ${m1} / ${m2} from ${f(mh.price)} void: 10m close below the (C) low (wave 2 never below the wave 1 start); owner to set the new (C)`};
        if(!String(card.status).startsWith("KILLED")){
          card.status="SUBMINUTE_COUNT_VOID_C_EXTENDING";
          card.headline=`SUBMINUTE COUNT VOID — (C) EXTENDING (C low so far ${f(lo)}); owner to set the new (C)`;
        }
        card.voidedLevels=Array.isArray(card.levels)?card.levels:[];
        card.levels=[];
        card.levelsLabel=`NO LIVE SUBMINUTE ${m2} LEVELS (count void; history in voidedLevels)`;
        card.next={...card.next,levels:[],hiddenLevels:Array.isArray(card.next?.hiddenLevels)?card.next.hiddenLevels:(card.next?.levels??[]),notValid:true,
          notValidLabel:`C extending — Subminute count void (10m close ${f(br2.close.close)} below ${f(mh.price)}): no ${m3} targets until the owner sets the new (C)`};
        card.expectedNext={...card.expectedNext,active:false,after:"OWNER SETS THE NEW (C)",label:"None — Subminute count void (C extending)"};
        card.completionRule=card.countVoid.label;
      }else{
        if(card.status==="W2_IN_PROGRESS")card.status="MUST_HOLD_BREACHED_BY_WICK";
        card.flags=[...(Array.isArray(card.flags)?card.flags:[]),{type:"MUST_HOLD_BREACHED_BY_WICK",line:mh.price,...wick,displayOnly:true,
          label:`Must hold ${f(mh.price)} breached by wick: 10m low ${f(wick.low)} (bar closed ${wick.closeUtc}), close held above`}];
        card.next={...card.next,levels:[],hiddenLevels:card.next?.levels??[],notValid:true,notValidLabel:`Must hold ${f(mh.price)} breached by wick: ${m3} targets hidden until the owner recounts`};
      }
    }
    if(aboveB&&card.abc?.confirm)card.abc={...card.abc,confirm:{...card.abc.confirm,closeAbove:aboveB,status:"CLOSE_ABOVE_B_SEEN",
      label:`10m close ${f(aboveB.close)} above (B) ${f(card.abc.confirm.price)} at ${aboveB.closeUtc}: 5 waves up from (C) + owner confirm still needed`}};
    if(card.completionLevels){
      const lo=finite(card.w2LowRunning?.price)??finite(card.w2LowSoFar?.price);
      const status=completionLevelsStatusV1({levels:card.completionLevels,runningLow:lo,breach:br2,crossedBy:crossed});
      card.completionLevels={...card.completionLevels,status,runningLow:lo,...(crossed?{crossedBy:crossed}:{}),
        ...(status==="BROKEN"?{statusLabel:"10m close below the (C) low: C extending, Subminute count void, owner to set the new (C) (not a kill; owner 12/08 16:43 AZ)"}:{}),
        ...(br2&&br2.state!==C_LOW_BREACH_STATES.OK?{mustHoldBreach:{state:br2.state,wick:br2.wick,close:br2.close}}:{})};
    }
  });
  // (f) Owner override only: price below the (ii) C low but no 10m close below the owner invalidation = the (ii) C extends (Minute card).
  if(ovr&&!(br&&br.state===C_LOW_BREACH_STATES.CLOSE)){
    commits.push(()=>{
      const runP=[submicro?.cLowRunning,minute?.w2CLowRunning,card.w2LowRunning].map(x=>finite(x?.price)===null?null:x).filter(Boolean)
        .sort((x,y)=>x.price-y.price)[0]??null;
      if(!runP||!(runP.price<cRef))return;
      const at=runP.touchedAt??runP.closeUtc??null;
      const ext={type:"C_EXTENDING",cLow:cRef,newCLowSoFar:runP.price,newCLowAtUtc:at,ownerInvalidation:kLine,ownerToConfirm:true,
        label:`C extending — new Minute (ii) C low so far ${f(runP.price)} (below the C low ${f(cRef)}, above the owner invalidation ${f(kLine)}): not broken`};
      card.cExtending=ext;
      card.flags=[...(Array.isArray(card.flags)?card.flags:[]),ext];
      minuteCExtendingApply({minute,ext,run:runP,cRef,at});
    });
  }
  return commits.length?()=>{for(const c of commits)c();}:null;
}
// Owner 12/09 10:51 AZ: the two watch lines of the Submicro A-B-C-D-E card (closed 10m bars from the 10m bar that holds the publish time;
// stored, never backdated). Card status follows the earlier decisive event; a fired kill line keeps its own status and headline.
function submicroTriangleWatchCommit({card,disk,updates,bars10m,now}){
  const w=card.watchLines;
  const eLine=finite(w?.down?.price),through=Array.isArray(w?.up?.through)?w.up.through.map(x=>finite(x?.price)).filter(x=>x!==null):[];
  const fromMs=Math.floor(Date.parse(card.publishFromUtc??"")/A15_BAR_MS)*A15_BAR_MS;
  if(eLine===null||!through.length||!Number.isFinite(fromMs))return null;
  const id=triangleWatchStoreIdV1({eLine,through,fromMs});
  const st=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:null;
  const r=triangleWatchV1({eLine,through,fromMs,bars10m,now,stored:st});
  if(!r)return null;
  updates[id]=r.store;
  if(r.down.state===TRIANGLE_WATCH_STATES.WATCHING&&r.up.state===TRIANGLE_WATCH_STATES.WATCHING)return null;
  const f=x=>Number(x).toFixed(2);
  return()=>{
    const d=r.down,u=r.up;
    const down={...w.down,status:d.state};
    if(d.wick)down.wickBreach={barStartUtc:d.wick.barStartUtc,closeUtc:d.wick.closeUtc,low:d.wick.low};
    if(d.close)Object.assign(down,{brokenAtUtc:d.close.closeUtc,brokenBar:{startUtc:d.close.barStartUtc,close:d.close.close},
      label:`DOWN watch: 10m close ${f(d.close.close)} below E ${f(eLine)} — triangle dead, bear case, owner recounts`});
    else if(d.wick)down.label=`DOWN watch: E ${f(eLine)} breached by wick (10m low ${f(d.wick.low)}), close held — flag only`;
    const hits=u.events.filter(x=>x.event);
    const up={...w.up,status:u.state,through:w.up.through.map(x=>{const h=u.events.find(e=>e.price===x.price)?.event;return h?{...x,closeAbove:h}:x;})};
    if(hits.length){
      const h=hits[hits.length-1];
      Object.assign(up,{touchedAt:h.event.closeUtc,touchBarStartUtc:h.event.barStartUtc,
        label:u.state===TRIANGLE_WATCH_STATES.CROSSED
          ?`UP watch: 10m close ${f(h.event.close)} above ${f(h.price)} — triangle may have ended Minute (ii); 5 waves up and the recount are the owner's`
          :`UP watch: 10m close ${f(h.event.close)} above ${f(h.price)} (first line) — next ${f(through[through.length-1])}; owner judges the 5 waves`});
    }
    card.watchLines={...w,down,up};
    if(d.wick&&!d.close)card.flags=[...(Array.isArray(card.flags)?card.flags:[]),{type:"E_LINE_BREACHED_BY_WICK",line:eLine,...down.wickBreach,displayOnly:true,label:down.label}];
    if(String(card.status).startsWith("KILLED"))return;
    if(r.first==="DOWN"){card.status="TRIANGLE_DEAD_OWNER_RECOUNTS";card.headline=`SUBMICRO — A-B-C-D-E DEAD (10m close ${f(d.close.close)} below E ${f(eLine)}): bear case, owner recounts — no trades should be taken`;}
    else if(r.first==="UP"){card.status="UP_WATCH_CROSSED_OWNER_RECOUNTS";card.headline=`SUBMICRO — A-B-C-D-E: 10m close above ${f(through[through.length-1])}; triangle may have ended Minute (ii) — owner recounts; no trades until then`;}
  };
}
// aVoid=false (red (B) card, Sentinel #775): the hidden P14 A line (6990.50) no longer drives anything after the switch; the red (A)
// must hold (6990.00) on the red (B) card drives the A-B-C void and the Minute (ii) end NOT_DONE. Stop line / hard limit / ladder unchanged.
function submicroP14Commit({card,minute,disk,updates,bars10m,now,aVoid=true}){
  const a=finite(card.abc?.a?.price),b=finite(card.abc?.b?.price),bCloseMs=Date.parse(card.abc?.b?.barCloseUtc??"");
  const stopLine=finite(card.killRule?.price),stopFromMs=Math.floor(Date.parse(card.killRule?.armedFromUtc??"")/A15_BAR_MS)*A15_BAR_MS;
  if(a===null||b===null||!Number.isFinite(bCloseMs)||stopLine===null||!Number.isFinite(stopFromMs))return null;
  const id=p14StoreIdV1({a,b,bCloseMs,stopLine,stopFromMs});
  const st=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:null;
  const hl=finite(card.killRule?.stopLine?.structuralHardLimit);
  const r=evaluateP14AbcV1({a,b,bCloseMs,stopLine,stopFromMs,hardLimit:hl,bars10m,now,stored:st});
  if(!r)return null;
  // Six-box Minute ladder (owner 12/11 07:21 AZ, from LADDER_SIX_BOX_1211_UTC: the card carries the r1000 row): each (ii) row's status from
  // closed 10m bars after the (i) high bar: TOUCHED (first 10m low at / below it) / BROKEN_ON_CLOSE (first 10m close below it). Close events
  // stored once final (cLowBreachV1), never backdated; with no bar evidence a row keeps its published state (e.g. reached by the owner A low).
  const mLv=Array.isArray(minute?.levels)&&typeof minute?.retraceStandard?.sixBoxFromUtc==="string"?minute.levels:null;
  const hiAt=mLv?parseOwnerAnchorAzTimeV1(minute?.w1?.high?.dateAz,minute?.w1?.high?.timeAz):null;
  const mFrom=hiAt?.timeValid?Math.floor(hiAt.ms/A15_BAR_MS)*A15_BAR_MS+A15_BAR_MS:NaN;
  const mStore=st?.minuteLadder&&typeof st.minuteLadder==="object"?st.minuteLadder:{};
  const mEv=mLv&&Number.isFinite(mFrom)?Object.fromEntries(mLv.filter(l=>l?.key&&finite(l.price)!==null)
    .map(l=>{const sd=mStore[l.key]??null,w=cLowBreachV1({line:l.price+1e-9,fromMs:mFrom,bars10m,now,stored:sd}),c=cLowBreachV1({line:l.price,fromMs:mFrom,bars10m,now,stored:sd});
      return [l.key,w&&c?{wick:w.wick,close:c.close,store:{...(w.store.wick?{wick:w.store.wick}:{}),...(c.store.close?{close:c.store.close}:{})}}:null];})):null;
  updates[id]=mEv?{...r.store,minuteLadder:Object.fromEntries(Object.entries(mEv).filter(([,e])=>e).map(([k,e])=>[k,e.store]))}:r.store;
  const f=x=>Number(x).toFixed(2);
  return()=>{
    if(mEv&&minute){
      minute.levels=minute.levels.map(l=>{const e=mEv[l?.key];if(!e||(!e.wick&&!e.close))return l;
        const w=e.wick??e.close,ev={verified:true,evidenceClass:"MINUTE_W2_CLOSED_10M",rule:"LOW_AT_OR_BELOW_LEVEL",list:"MINUTE_W2_RETRACE",low:finite(w.low)};
        const touched={...l,status:"TOUCHED",touchedAt:w.closeUtc,touchedAtUtc:w.closeUtc,touchBarStartUtc:w.barStartUtc,touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchEvidence:ev};
        // A display-only row (the hard limit) shows the wick touch only; its close break is the stop line / count dead (mustHold, gate).
        return e.close&&l.displayOnly!==true?{...touched,status:"BROKEN_ON_CLOSE",brokenOnClose:{closeUtc:e.close.closeUtc,barStartUtc:e.close.barStartUtc,close:e.close.close},
          brokenAtUtc:e.close.closeUtc}:touched;});
    }
    if(r.cLow){
      const lo={price:r.cLow.price,barStartUtc:r.cLow.barStartUtc,touchedAt:r.cLow.closeUtc,closeUtc:r.cLow.closeUtc,source:"ES_10M_COMPLETED_OHLC",steps:r.steps.length};
      card.cLowSoFar=lo;
      card.abc={...card.abc,c:{...card.abc.c,lowSoFar:r.cLow.price,lowSoFarAtUtc:r.cLow.closeUtc,label:`C: retest in progress — low so far ${f(r.cLow.price)} (closed 10m bars since B)`}};
      card.levels=card.levels.map(l=>{if(String(l?.key??"").startsWith("redAc."))return l;/* c-up rows (display only) are not retrace rows (Sentinel #776-1) */const h=r.levelTouch(l.price);return h?{...l,status:"TOUCHED",touchedAt:h.touchedAt,touchedAtUtc:h.touchedAtUtc,touchObservedAtUtc:h.touchedAt,
        touchBarStartUtc:h.touchBarStartUtc,touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",
        touchEvidence:{verified:true,evidenceClass:"RUNNING_C_LOW_CLOSED_10M",rule:"RUNNING_LOW_AT_OR_BELOW_LEVEL",list:"P14_C_RETEST",low:h.low}}:l;});
    }
    if(r.aboveB){
      card.abc={...card.abc,confirm:{...card.abc.confirm,closeAbove:r.aboveB,status:"CLOSE_ABOVE_B_SEEN",
        label:`10m close ${f(r.aboveB.close)} above B ${f(b)} at ${r.aboveB.closeUtc}: 5 waves up from C + owner confirm still needed`}};
      if(card.bearCase)card.bearCase={...card.bearCase,status:"WEAKENED",weakenedAtUtc:r.aboveB.closeUtc,label:`Bear case weakened: 10m close ${f(r.aboveB.close)} above B ${f(b)} (Minute (ii) still running is less likely)`};
    }
    if(aVoid&&r.aWick&&card.w1MustHold){
      card.w1MustHold={...card.w1MustHold,status:"BREACHED_BY_WICK",wickBreach:{barStartUtc:r.aWick.barStartUtc,closeUtc:r.aWick.closeUtc,low:r.aWick.price}};
      card.flags=[...(Array.isArray(card.flags)?card.flags:[]),{type:"MUST_HOLD_BREACHED_BY_WICK",line:a,barStartUtc:r.aWick.barStartUtc,closeUtc:r.aWick.closeUtc,low:r.aWick.price,displayOnly:true,
        label:`Must hold A ${f(a)} breached by wick: 10m low ${f(r.aWick.price)} (bar closed ${r.aWick.closeUtc}), close held above`}];
    }
    if(aVoid&&r.aClose){
      // A 10m close below A: the P14 A-B-C is void; Minute (ii) still running — watch for a new low (owner 12/11 06:43 AZ: not a stop when the
      // stop line is the parent hard limit; the stop branch below handles a stop line at A). One bar = one phone message (#708).
      const x=r.aClose,vt="Minute (ii) still running — watch for a new low";
      card.w1MustHold={...card.w1MustHold,status:"BROKEN",brokenAtUtc:x.closeUtc,brokenBar:{startUtc:x.barStartUtc,close:x.close}};
      card.abc={...card.abc,status:"VOID",patternDead:{atUtc:x.closeUtc,barStartUtc:x.barStartUtc,close:x.close,label:`P14 A-B-C void: 10m close ${f(x.close)} below A ${f(a)} — ${vt}`}};
      card.countVoid={reason:"P14_CLOSE_BELOW_A",ownerPreset:"PARENT_STILL_RUNNING",since:x.closeUtc,cLowSoFar:finite(card.cLowSoFar?.price),label:`P14 A-B-C void: 10m close ${f(x.close)} below A ${f(a)} — ${vt}`};
      if(card.bearCase)card.bearCase={...card.bearCase,status:"IN_FORCE",inForceAtUtc:x.closeUtc,label:`Bear case in force: ${vt}`};
      card.status="ABC_VOID_MINUTE_II_RUNNING";
      card.headline=`SUBMICRO — P14 A-B-C VOID (10m close ${f(x.close)} below A ${f(a)}): ${vt}`;
      card.expectedNext={...card.expectedNext,active:false,after:"NEW LOW",label:`None — A-B-C void; ${vt}`};
      card.voidedLevels=card.levels;card.levels=[];
      card.levelsLabel=`NO LIVE C RETEST LEVELS (A-B-C void; history in voidedLevels)`;
      if(minute&&minute.waveEnd)minute.waveEnd={...minute.waveEnd,status:"NOT_DONE",statusChangedAtUtc:x.closeUtc,
        label:`(ii) end candidate ${f(a)} not done: 10m close ${f(x.close)} below A — ${vt}`};
      if(minute&&minute.status==="CANDIDATE")minute.status="W2_STILL_RUNNING";
    }
    const k=r.stop;
    if(k&&k.close){
      card.killRule={...card.killRule,firedAtUtc:k.close.closeUtc,firedBar:{startUtc:k.close.barStartUtc,close:k.close.close}};
      // Stop line = A (default): pattern dead + stop; at the hard limit: count dead.
      const atA=stopLine===a;
      card.status=atA?"KILLED_STOP_LINE_PATTERN_DEAD":"KILLED_MINUTE_II_HARD_LIMIT";
      card.headline=`STOP LINE ${f(stopLine)} BROKEN (10m close ${f(k.close.close)}) — ${card.killRule.alternate}`;
      card.expectedNext={...card.expectedNext,active:false,after:"OWNER RECOUNTS",label:`None — ${card.killRule.label}`};
      if(minute&&minute.mustHold){minute.mustHold={...minute.mustHold,status:"BROKEN",brokenAtUtc:k.close.closeUtc,brokenBar:{startUtc:k.close.barStartUtc,close:k.close.close}};minute.status=atA?"W2_STILL_RUNNING_STOP_LINE_BROKEN":"COUNT_DEAD";}
    }else if(k&&k.wick&&minute&&minute.mustHold){
      minute.mustHold={...minute.mustHold,status:"BREACHED_BY_WICK",wickBreach:{barStartUtc:k.wick.barStartUtc,closeUtc:k.wick.closeUtc,low:k.wick.low}};
    }
    // Sentinel #726: a 10m close below the Minute (ii) hard limit = COUNT DEAD on both cards (whatever the stop line is).
    const h=r.hardClose;
    if(h&&hl!==null){
      const lbl=`10m close ${f(h.close)} below the Minute (ii) hard limit ${f(hl)}: count dead, owner recounts`;
      card.status="KILLED_MINUTE_II_HARD_LIMIT";
      card.headline=`SUBMICRO — COUNT DEAD: ${lbl}`;
      card.countDead={reason:"MINUTE_II_HARD_LIMIT_CLOSE_BELOW",line:hl,closeUtc:h.closeUtc,barStartUtc:h.barStartUtc,close:h.close,label:lbl};
      if(card.countVoid)card.countVoid={...card.countVoid,label:`COUNT DEAD — ${lbl}`};
      if(card.bearCase)card.bearCase={...card.bearCase,status:"COUNT_DEAD",label:`Count dead (${lbl})`};
      card.expectedNext={...card.expectedNext,active:false,after:"COUNT DEAD (owner recounts)",label:`None — ${lbl}`};
      if(minute){
        minute.status="COUNT_DEAD";
        minute.headline=`MINUTE — KILLED_MINUTE_II_HARD_LIMIT: ${lbl}`;
        if(minute.killRule)minute.killRule={...minute.killRule,firedAtUtc:h.closeUtc,firedBar:{startUtc:h.barStartUtc,close:h.close}};
        if(minute.waveEnd)minute.waveEnd={...minute.waveEnd,status:"KILLED",statusChangedAtUtc:h.closeUtc,label:`(ii) count dead: ${lbl}`};
        if(minute.mustHold&&minute.mustHold.status!=="BROKEN")minute.mustHold={...minute.mustHold,status:"BROKEN",brokenAtUtc:h.closeUtc,brokenBar:{startUtc:h.barStartUtc,close:h.close}};
        minute.countDead=card.countDead;
      }
    }
  };
}
// Owner 12/11 10:27-10:29 AZ (from the switch in the anchors file): Submicro red (B) DOWN after the red (A) a-b-c. Same closed-10m-bar
// evaluation as the P14 card (evaluateP14AbcV1) with: running low below the red (A) end from its bar close = (B) low so far (six-box rows
// TOUCHED by the first step that reached them); first 10m close below the (A) start = (A)-(B)-(C) void (alert, no stop); the one stop line
// (unchanged; a 10m close below = stop, count dead) and the Minute (ii) hard limit. A 10m close above the red (A) end = flag (owner checks).
// Own store id (different points), so nothing is backdated; touches older than the last processed bar are seeded silently by #708.
function submicroRedBCommit({card,minute,disk,updates,bars10m,now}){
  const a=finite(card.hardLimit?.price),b=finite(card.redA?.to?.price),bCloseMs=Date.parse(card.abc?.c?.barCloseUtc??"");
  const stopLine=finite(card.killRule?.price),stopFromMs=Math.floor(Date.parse(card.killRule?.armedFromUtc??"")/A15_BAR_MS)*A15_BAR_MS;
  if(a===null||b===null||!Number.isFinite(bCloseMs)||stopLine===null||!Number.isFinite(stopFromMs))return null;
  const id=JSON.stringify(["e22","submicroRedBAfterRedA",{a,b,bCloseUtc:new Date(bCloseMs).toISOString(),stopLine}]);
  const st=disk[id]&&typeof disk[id]==="object"&&!Array.isArray(disk[id])?disk[id]:null;
  const hl=finite(card.killRule?.stopLine?.structuralHardLimit);
  const r=evaluateP14AbcV1({a,b,bCloseMs,stopLine,stopFromMs,hardLimit:hl,bars10m,now,stored:st});
  if(!r)return null;
  updates[id]=r.store;
  const f=x=>Number(x).toFixed(2);
  // Owner 12/11 11:39 AZ "price touched fib it turns green": c-up rows (redAc.*) turn TOUCHED on the first closed 10m bar
  // (from the b bar close) whose high reached the row. Point in time: only bars closed by now. Display only (readers skip them).
  const cUpFromMs=Date.parse(card.abc?.b?.barCloseUtc??"");
  const cUpBars=Number.isFinite(cUpFromMs)?(Array.isArray(bars10m)?bars10m:[]).map(x=>{const raw=x?.time??x?.timestamp??x?.t;const p=typeof raw==="string"&&!/^\d+$/.test(raw)?Date.parse(raw):Number(raw);
    const t=Number.isFinite(p)?(p<1e11?p*1000:p):NaN;return{t,h:finite(Number(x?.high??x?.h))};}).filter(x=>Number.isFinite(x.t)&&x.t>=cUpFromMs&&x.t+A15_BAR_MS<=now&&x.h!==null).sort((x,y)=>x.t-y.t):[];
  return()=>{
    if(cUpBars.length)card.levels=card.levels.map(l=>{
      if(!String(l?.key??"").startsWith("redAc."))return l;
      const hit=cUpBars.find(x=>x.h>=l.price);if(!hit)return l;
      const startUtc=new Date(hit.t).toISOString(),closeUtc=new Date(hit.t+A15_BAR_MS).toISOString();
      return{...l,status:"TOUCHED",...(l.status==="TAGGED"?{tagged:true}:{}),touchedAt:closeUtc,touchedAtUtc:closeUtc,touchObservedAtUtc:closeUtc,touchBarStartUtc:startUtc,
        touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchEvidence:{verified:true,evidenceClass:"C_UP_HIGH_CLOSED_10M",rule:"HIGH_AT_OR_ABOVE_LEVEL",list:"RED_A_C_UP",high:hit.h}};
    });
    if(r.cLow){
      card.bLowSoFar={price:r.cLow.price,barStartUtc:r.cLow.barStartUtc,touchedAt:r.cLow.closeUtc,closeUtc:r.cLow.closeUtc,source:"ES_10M_COMPLETED_OHLC",steps:r.steps.length};
      card.waves=(card.waves??[]).map(w=>w?.wave==="B"?{...w,lowSoFar:r.cLow.price,lowSoFarAtUtc:r.cLow.closeUtc}:w);
      card.levels=card.levels.map(l=>{if(String(l?.key??"").startsWith("redAc."))return l;/* c-up rows (display only) are not retrace rows (Sentinel #776-1) */const h=r.levelTouch(l.price);return h?{...l,status:"TOUCHED",touchedAt:h.touchedAt,touchedAtUtc:h.touchedAtUtc,touchObservedAtUtc:h.touchedAt,
        touchBarStartUtc:h.touchBarStartUtc,touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",
        touchEvidence:{verified:true,evidenceClass:"RUNNING_B_LOW_CLOSED_10M",rule:"RUNNING_LOW_AT_OR_BELOW_LEVEL",list:"RED_B_RETRACE",low:h.low}}:l;});
    }
    if(r.aboveB&&card.bearCase)card.bearCase={...card.bearCase,status:"WEAKENED",weakenedAtUtc:r.aboveB.closeUtc,label:`Bear case weakened: 10m close ${f(r.aboveB.close)} above the red (A) end ${f(b)}`};
    if(r.aboveB){
      card.flags=[...(Array.isArray(card.flags)?card.flags:[]),{type:"CLOSE_ABOVE_RED_A_END",line:b,closeUtc:r.aboveB.closeUtc,close:r.aboveB.close,displayOnly:true,
        label:`10m close ${f(r.aboveB.close)} above the red (A) end candidate ${f(b)}: (A) may be extending — owner checks`}];
    }
    if(r.aWick&&card.w1MustHold){
      card.w1MustHold={...card.w1MustHold,status:"BREACHED_BY_WICK",wickBreach:{barStartUtc:r.aWick.barStartUtc,closeUtc:r.aWick.closeUtc,low:r.aWick.price}};
    }
    if(r.aClose){
      const x=r.aClose,vt="Minute (ii) still running — watch for a new low";
      card.w1MustHold={...card.w1MustHold,status:"BROKEN",brokenAtUtc:x.closeUtc,brokenBar:{startUtc:x.barStartUtc,close:x.close}};
      card.abc={...card.abc,status:"VOID",patternDead:{atUtc:x.closeUtc,barStartUtc:x.barStartUtc,close:x.close,label:`(A)-(B)-(C) void: 10m close ${f(x.close)} below ${f(a)} — ${vt}`}};
      card.countVoid={reason:"RED_B_CLOSE_BELOW_RED_A_START",ownerPreset:"PARENT_STILL_RUNNING",since:x.closeUtc,cLowSoFar:finite(card.bLowSoFar?.price),label:`(A)-(B)-(C) void: 10m close ${f(x.close)} below the (A) start ${f(a)} — ${vt}`};
      card.status="RED_ABC_VOID_MINUTE_II_RUNNING";
      card.headline=`SUBMICRO — (A)-(B)-(C) VOID (10m close ${f(x.close)} below ${f(a)}): ${vt}`;
      card.expectedNext={...card.expectedNext,active:false,after:"NEW LOW",label:`None — (A)-(B)-(C) void; ${vt}`};
      card.voidedLevels=card.levels;card.levels=[];
      card.levelsLabel="NO LIVE RED (B) LEVELS ((A)-(B)-(C) void; history in voidedLevels)";
      if(card.bearCase)card.bearCase={...card.bearCase,status:"IN_FORCE",inForceAtUtc:x.closeUtc,label:`Bear case in force: ${vt}`};
      // The red (A) must hold drives the Minute (ii) end after the switch (same close, both cards; Sentinel #775).
      if(minute&&minute.waveEnd)minute.waveEnd={...minute.waveEnd,status:"NOT_DONE",statusChangedAtUtc:x.closeUtc,
        label:`(ii) end candidate not done: 10m close ${f(x.close)} below the Submicro red (A) start ${f(a)} — ${vt}`};
      if(minute&&minute.status==="CANDIDATE")minute.status="W2_STILL_RUNNING";
    }
    const k=r.stop;
    if(k&&k.close){
      card.killRule={...card.killRule,firedAtUtc:k.close.closeUtc,firedBar:{startUtc:k.close.barStartUtc,close:k.close.close}};
      card.status="KILLED_MINUTE_II_HARD_LIMIT";
      card.headline=`STOP LINE ${f(stopLine)} BROKEN (10m close ${f(k.close.close)}) — ${card.killRule.alternate}`;
      card.expectedNext={...card.expectedNext,active:false,after:"OWNER RECOUNTS",label:`None — ${card.killRule.label}`};
    }
    const h=r.hardClose;
    if(h&&hl!==null){
      const lbl=`10m close ${f(h.close)} below the Minute (ii) hard limit ${f(hl)}: count dead, owner recounts`;
      card.status="KILLED_MINUTE_II_HARD_LIMIT";
      card.headline=`SUBMICRO — COUNT DEAD: ${lbl}`;
      card.countDead={reason:"MINUTE_II_HARD_LIMIT_CLOSE_BELOW",line:hl,closeUtc:h.closeUtc,barStartUtc:h.barStartUtc,close:h.close,label:lbl};
      card.expectedNext={...card.expectedNext,active:false,after:"COUNT DEAD (owner recounts)",label:`None — ${lbl}`};
    }
  };
}
const parentCStartMs=w=>{const p=parseOwnerAnchorAzTimeV1(w?.parentLegs?.bHigh?.dateAz,w?.parentLegs?.bHigh?.timeAz);return p.timeValid?p.ms:Infinity;};
function w5ProjectionTouches({degree,card,oldCard,disk,updates,assign,assignScenario,bars10m,now}){
  const lo=finite(card.w4Low?.price),min=finite(card.minimum?.above),cap=finite(card.cap?.below);
  const at=parseOwnerAnchorAzTimeV1(card.w4Low?.dateAz,card.w4Low?.timeAz);
  const lowBar=at.timeValid?at.ms:at.dateValid?at.nextDayStartMs:null;
  if(lo===null||lowBar===null)return;
  const startMs=lowBar+A15_BAR_MS;
  const anchors={degree,stage:W5_STAGE_NAME,w4Low:lo,w4LowDateAz:card.w4Low.dateAz??null,w4LowTimeAz:card.w4Low.timeAz??null};
  const oldAnchors=oldCard?{degree,stage:W5_STAGE_NAME,w4Low:finite(oldCard.w4Low?.price),w4LowDateAz:oldCard.w4Low?.dateAz??null,w4LowTimeAz:oldCard.w4Low?.timeAz??null}:null;
  const levels=a8Ladder({name:degree+"W5",model:card,anchors,side:"RESISTANCE",closedOnly:true,startMs,oldModel:oldCard,oldAnchors,disk,updates,
    currentPrice:null,previousPrice:null,bars10m,now});
  if(levels)assign.push([card,levels]);
  const storeId=JSON.stringify(["w5",degree+"W5Rules",anchors,min,cap]);
  const raw=disk[storeId]&&typeof disk[storeId]==="object"&&!Array.isArray(disk[storeId])?disk[storeId]:{};
  const bars=a15ClosedBars(bars10m,startMs,now);
  const firstHigh=test=>{const x=bars.find(y=>test(y.h));return x?{barStartUtc:a15Iso(x.t),high:x.h,observedAtUtc:a15Iso(x.t+A15_BAR_MS)}:null;};
  const okEvent=e=>e&&typeof e==="object"&&Number.isFinite(Date.parse(e.barStartUtc))&&Number.isFinite(Date.parse(e.observedAtUtc))&&finite(e.high)!==null;
  const earliest=(x,y)=>!x?y:!y?x:(Date.parse(x.barStartUtc)<=Date.parse(y.barStartUtc)?x:y);
  const visible=e=>okEvent(e)&&Date.parse(e.observedAtUtc)<=now?e:null;
  const cleared=min===null?null:earliest(visible(raw.minimumCleared),firstHigh(h=>h>min));
  const capped=cap===null?null:earliest(visible(raw.capReached),firstHigh(h=>h>=cap));
  const keep=(k,e)=>{const x=earliest(okEvent(raw[k])?raw[k]:null,e);return x?{[k]:x}:{};};
  updates[storeId]={...keep("minimumCleared",cleared),...keep("capReached",capped)};
  assignScenario.push(()=>{
    // An owner-recorded clear (card built CLEARED) stays; closed bars can only add a clear.
    const ownerCleared=card.minimum?.status==="CLEARED"&&card.minimum?.clearedBy?.source==="OWNER_RECORDED_FEED";
    if(card.minimum&&!ownerCleared)card.minimum={...card.minimum,status:cleared?"CLEARED":"NOT_CLEARED",...(cleared?{clearedBy:cleared}:{})};
    if(card.truncationFlag)card.truncationFlag={...card.truncationFlag,active:!(cleared||ownerCleared)};
    if(card.cap)card.cap={...card.cap,status:capped?"REACHED_COUNT_RULE_BROKEN_OWNER_RECOUNTS":"OK",...(capped?{reachedBy:capped}:{})};
    card.w5RulesEvaluatedAt=a15Iso(now);
  });
}
function applyA8FibTouches(root,{previousWavelength,currentPrice,bars10m,evaluationTimeMs,disk}){
  try{
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const updates={},assign=[],assignRet=[],assignScenario=[];
    const nov29=root.ownerNov29LowerDegree,oldNov29=previousWavelength?.ownerNov29LowerDegree;
    const lowerAnchors=w=>w?{degree:w.degree,low:w.w1?.low?.price??null,
      lowDateAz:w.w1?.low?.dateAz??null,high:w.w1?.high?.price??null,
      highDateAz:w.w1?.high?.dateAz??null,highTimeAz:w.w1?.high?.timeAz??null}:null;
    if(nov29?.schema==="engine22.ownerNov29LowerDegreeResearch.v1"){
      for(const degree of ["micro","submicro"]){
        const w5Card=nov29[degree],oldW5Card=oldNov29?.schema===nov29.schema?oldNov29[degree]:null;
        if(w5Card?.stage===SUBMICRO_C_1215_STAGE||w5Card?.stage===MICRO_DOWN_1215_STAGE||w5Card?.stage===SUBMICRO_ABC_END_1215B_STAGE||w5Card?.stage===MICRO_ABC_END_1216_STAGE||w5Card?.stage===P4_END_1216_STAGES.submicro||w5Card?.stage===SUBMICRO_A_1217_STAGE||w5Card?.stage===SUBMICRO_W5_UP_1218_STAGE||w5Card?.stage===MICRO_BLANK_1217_STAGE||w5Card?.stage===SUBMICRO_A_DOWN_1222_STAGE||w5Card?.stage===MICRO_A_DOWN_1222_STAGE||w5Card?.stage===MICRO_B_UP_1222_STAGE||w5Card?.stage===SUBMICRO_C_UP_IN_MICRO_B_1222_STAGE||w5Card?.stage===MICRO_C_DOWN_1222_STAGE||w5Card?.stage===SUBMICRO_A_DOWN_IN_MICRO_C_1222_STAGE||w5Card?.stage===MICRO_B_UP_1223_STAGE||w5Card?.stage===SUBMICRO_C_UP_IN_MICRO_B_1223_STAGE||w5Card?.stage===MICRO_W3_UP_1227_STAGE||w5Card?.stage===SUBMICRO_W3_UP_1227_STAGE||w5Card?.stage===MICRO_W4_DOWN_1229_STAGE||w5Card?.stage===SUBMICRO_C_DOWN_1229_STAGE)continue; // owner 12/15 bot count (12/17 Submicro A: own block below; 12/17 Micro blank: no levels)
        // Owner recount 12/06 (from 21:01Z): C targets of the Minute (iv) C leg = support, completed 10m LOW <= level from the
        // B-high bar on; levels at or above the owner C low are TOUCHED by OWNER_C_LOW. Nothing else runs on this card.
        if(PARENT_C_STAGES.has(w5Card?.stage)){
          const old=oldW5Card?.stage===w5Card.stage?oldW5Card:null;
          const lv=a8Ladder({name:degree+"ParentC",model:w5Card,anchors:parentCAnchors(w5Card),side:"SUPPORT",closedOnly:true,
            startMs:parentCStartMs(w5Card),oldModel:old,oldAnchors:parentCAnchors(old),disk,updates,currentPrice,
            previousPrice:previousWavelength?.currentPrice,bars10m,now});
          if(lv)assign.push([w5Card,lv]);
          // From 23:09Z: the (iv) C wave-end state (CANDIDATE -> CONFIRMED / KILLED) on closed 10m bars, stored once seen.
          if(w5Card.waveEnd?.scope==="MINUTE_W4_C")assignScenario.push(parentCWaveEndState({degree,card:w5Card,disk,updates,bars10m,now}));
          // From 15:32Z (Minute (ii) C): passed / next tags. From 20:03Z (owner 12/07 13:03 AZ): running C low on closed 10m
          // bars, level touches at the bar close and the C wave-end CANDIDATE / KILLED state (minuteW2CWaveEndV1.js).
          if(w5Card.stage===PARENT_W2_C_STAGE_NAME){
            const we=minuteW2CWaveEndCommit({card:w5Card,minute:liveMinute(nov29),disk,updates,bars10m,now});
            if(we)assignScenario.push(we);
            assignScenario.push(parentW2CNextTags(w5Card));
          }
          continue;
        }
        // Owner 12/08 (from 13:12Z): Submicro 1 up / Submicro 2 down (only its own fibs) + the kept Minute (ii) C wave end.
        if(w5Card?.stage===SUBMICRO_W2_IN_W3_STAGE){
          const c=submicro2InMinuteIiiCommit({card:w5Card,minute:liveMinute(nov29),disk,updates,bars10m,now});
          if(c)assignScenario.push(c);
          continue;
        }
        // Owner 12/08 15:03 AZ (from 22:03Z): neutral Submicro card (count superseded by the Subminute A-B-C). Only the kept Minute (ii)
        // C wave end runs on it (part (a): no hard limit, no Submicro 2 low on this card, so nothing else fires).
        if(w5Card?.stage===SUBMICRO_SUPERSEDED_STAGE){
          const c=submicro2InMinuteIiiCommit({card:w5Card,minute:liveMinute(nov29),disk,updates,bars10m,now});
          if(c)assignScenario.push(c);
          continue;
        }
        // Owner 12/09 10:51 AZ (from 17:51Z): Submicro A-B-C-D-E waiting on direction. (1) the Minute (ii) C wave end for the Minute card
        // (inputs kept off this card's published wave end); (2) the kill line / Minute must hold / C extending, same evaluation and store ids
        // the 22:03Z-17:51Z Subminute card used (so the Minute card is unchanged); (3) the two watch lines.
        if(w5Card?.stage===SUBMICRO_TRIANGLE_WAIT_STAGE||w5Card?.stage===SUBMICRO_TRIANGLE_POINTS_FAILED_STAGE){
          const inputs=w5Card.minuteIiCInputs&&typeof w5Card.minuteIiCInputs==="object"?w5Card.minuteIiCInputs:null;
          const c1=inputs?submicro2InMinuteIiiCommit({card:inputs,minute:liveMinute(nov29),disk,updates,bars10m,now}):null;
          if(c1)assignScenario.push(c1);
          if(w5Card.killRule){
            const c2=subminuteW2Commit({card:w5Card,minute:liveMinute(nov29),submicro:inputs,disk,updates,bars10m,now});
            if(c2)assignScenario.push(c2);
          }
          const c3=submicroTriangleWatchCommit({card:w5Card,disk,updates,bars10m,now});
          if(c3)assignScenario.push(c3);
          continue;
        }
        // Owner 12/11 06:05 AZ (from 13:05Z): Submicro P14 A-B-C after the Minute (ii) low (C retest running low, must hold A, close above
        // B, the one stop line; the Minute card's must hold is the same stop line).
        // Owner 12/11 10:27-10:29 AZ (from the switch): Submicro red (B) after the red (A) a-b-c. The kept P14 card (p14History) runs on with
        // its own store ids, so the Minute card (six-box rows, stop line, hard limit, (ii) end) is exactly as before; then the red (B) layer.
        // Owner 12/14 (from the switch): Micro (B) DOWN card and Submicro c DOWN inside Micro (B). Same running-low layer as the red (B)
        // card (own store ids: different points). The kept P14 card (Submicro p14History) runs on with its own store ids, so the Minute
        // card (stop line, hard limit, (ii) end) is exactly as before.
        if(w5Card?.stage===MICRO_B_1214_STAGE||w5Card?.stage===SUBMICRO_C_IN_MICRO_B_1214_STAGE){
          if(w5Card.stage===SUBMICRO_C_IN_MICRO_B_1214_STAGE){
            const h=w5Card.p14History&&w5Card.p14History.stage===SUBMICRO_P14_C_RETEST_STAGE?w5Card.p14History:null;
            const c0=h?submicroP14Commit({card:h,minute:liveMinute(nov29),disk,updates,bars10m,now,aVoid:false}):null;
            if(c0)assignScenario.push(c0);
          }
          const c1=submicroRedBCommit({card:w5Card,minute:liveMinute(nov29),disk,updates,bars10m,now});
          if(c1)assignScenario.push(c1);
          continue;
        }
        if(w5Card?.stage===SUBMICRO_RED_B_STAGE||w5Card?.stage===SUBMICRO_RED_A_ABC_POINTS_FAILED_STAGE){
          const h=w5Card.p14History&&w5Card.p14History.stage===SUBMICRO_P14_C_RETEST_STAGE?w5Card.p14History:null;
          const c0=h?submicroP14Commit({card:h,minute:liveMinute(nov29),disk,updates,bars10m,now,aVoid:w5Card.stage!==SUBMICRO_RED_B_STAGE}):null;
          if(c0)assignScenario.push(c0);
          const c1=w5Card.stage===SUBMICRO_RED_B_STAGE?submicroRedBCommit({card:w5Card,minute:liveMinute(nov29),disk,updates,bars10m,now}):null;
          if(c1)assignScenario.push(c1);
          continue;
        }
        if(w5Card?.stage===SUBMICRO_P14_C_RETEST_STAGE){
          const c=submicroP14Commit({card:w5Card,minute:liveMinute(nov29),disk,updates,bars10m,now});
          if(c)assignScenario.push(c);
          continue;
        }
        // Micro ①-⑤ complete (12/06): no levels, no ladder.
        if(w5Card?.stage==="W5_COMPLETE_PARENT_W3_END"||w5Card?.stage==="W5_COMPLETE_PARENT_W1_END")continue;
        // Owner degree recount 12/03 (from 22:44Z): a W5 end-zone card (owner W4 low as a point only). Its levels are
        // resistance from the W4-low bar on (closed 10m HIGH >= level), and the cap is watched; nothing else runs on it.
        if(w5Card?.stage===W5_END_ZONE_STAGE_NAME){
          w5ProjectionTouches({degree,card:w5Card,oldCard:oldW5Card?.stage===W5_END_ZONE_STAGE_NAME?oldW5Card:null,disk,updates,assign,assignScenario,bars10m,now});
          continue;
        }
        // W5 UP (owner 12/02 20:49 AZ): a W5 card keeps the W4 card as history (w4History); every W4/W3 ladder
        // runs on it with the same store ids (touches carry over), and the W5 projections are a new ladder.
        const w5=w5Card?.stage===W5_STAGE_NAME;
        const card=w5?w5Card.w4History:w5Card;
        const oldCard=oldW5Card?.stage===W5_STAGE_NAME?oldW5Card.w4History:oldW5Card;
        if(w5)w5ProjectionTouches({degree,card:w5Card,oldCard:oldW5Card?.stage===W5_STAGE_NAME?oldW5Card:null,disk,updates,assign,assignScenario,bars10m,now});
        // A14: a W4 card keeps its W3 map as history (w3History); the W3 ladders run on it with the same
        // store ids as the W3 card (touches carry over), and the W4 retracement is a new support ladder.
        const w4=card?.stage==="W4_DOWN_DEVELOPING";
        const model=w4?card.w3History:card;
        const oldModel=oldCard?.stage==="W4_DOWN_DEVELOPING"?oldCard.w3History:oldCard;
        if(w4){
          const oldW4=oldCard?.stage==="W4_DOWN_DEVELOPING"?oldCard:null;
          const w4Levels=a8Ladder({name:degree+"W4",model:card,anchors:lowerW4Anchors(card),side:"SUPPORT",closedOnly:true,
            startMs:a8W3HighStartMs(card),oldModel:oldW4,oldAnchors:lowerW4Anchors(oldW4),disk,updates,currentPrice,
            previousPrice:previousWavelength?.currentPrice,bars10m,now});
          if(w4Levels)assign.push([card,w4Levels]);
          // A15: dual scenario from the owner W4 first low (B-up / W5 resistance, B high, C support, decider).
          if(card.scenarios)a15Scenarios({degree,card,oldCard,disk,updates,assignScenario,currentPrice,
            previousPrice:previousWavelength?.currentPrice,bars10m,now});
        }
        // A11 (owner 2026-12-01): W3 UP extension targets are resistance, touched on a completed
        // 10m HIGH >= level (or the live quote, as in every A8 ladder), counting bars from the bar of
        // the card's W2 low on (Micro 6982.75 at 11/25 07:30 AZ, Submicro 7223.50 at 11/27 08:00 AZ).
        const w3=model?.stage==="W3_UP_DEVELOPING";
        const levels=w3
          ?a8Ladder({name:degree+"W3",model,anchors:lowerW3Anchors(model),side:"RESISTANCE",
            startMs:a8W2LowStartMs(model),
            oldModel,oldAnchors:lowerW3Anchors(oldModel),disk,updates,currentPrice,
            previousPrice:previousWavelength?.currentPrice,bars10m,now})
          :a8Ladder({name:degree,model,anchors:lowerAnchors(model),side:"SUPPORT",
            startMs:a8W1HighStartMs(model), // W1 high from the owner-anchor file (via the card); fallback 08:50Z
            oldModel,oldAnchors:lowerAnchors(oldModel),disk,updates,currentPrice,
            previousPrice:previousWavelength?.currentPrice,bars10m,now});
        if(levels)assign.push([model,levels]);
        // A12: the locked W2 retracement map of a W3 card is support, touched on a completed 10m LOW
        // <= level from the W1 high on (levels hit during W2 stay green).
        if(w3&&Array.isArray(model?.retracementLevels)&&model.retracementLevels.length){
          const pseudo={levels:model.retracementLevels,touchesEvaluatedAt:model.retracementTouchesEvaluatedAt};
          const oldPseudo=Array.isArray(oldModel?.retracementLevels)?{levels:oldModel.retracementLevels,touchesEvaluatedAt:oldModel.retracementTouchesEvaluatedAt}:null;
          const ret=a8Ladder({name:degree+"W2Locked",model:pseudo,anchors:lowerAnchors(model),side:"SUPPORT",
            phase:{splitMs:a8W2LowStartMs(model),w2LowPrice:model.w2Low?.price},
            startMs:a8W1HighStartMs(model),oldModel:oldPseudo,oldAnchors:lowerAnchors(oldModel),disk,updates,currentPrice,
            previousPrice:previousWavelength?.currentPrice,bars10m,now});
          if(ret)assignRet.push([model,ret]);
        }
      }
      // Owner 12/08 15:03 AZ (from 22:03Z): the Subminute (2) card. Runs after the Submicro card so the kept Minute (ii) C wave end has
      // set the running C low (commits run in order).
      if(nov29.subminute?.stage===SUBMINUTE_W2_STAGE){
        const c=subminuteW2Commit({card:nov29.subminute,minute:liveMinute(nov29),submicro:nov29.submicro,disk,updates,bars10m,now});
        if(c)assignScenario.push(c);
      }
    }
    // Owner 12/15: Minute (ii) not done. Closed 10m bars from the decision time: a lower low updates the (ii) low so far (and the boxes it
    // reached); the first 10m close below the hard limit = Minute count dead (R1, owner recounts).
    if(nov29?.minute?.stage===MINUTE_II_1215_STAGE){
      const m=nov29.minute,hl=finite(m.hardLimit?.price),fromMs=Date.parse(m.ownerDecision?.fromUtc??"");
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      const closed=(Array.isArray(bars10m)?bars10m:[]).map(b=>({t:bms(b),l:Number(b?.low??b?.l),c:Number(b?.close??b?.c)}))
        .filter(b=>Number.isFinite(b.t)&&Number.isFinite(b.l)&&Number.isFinite(b.c)&&b.t+660000<=now&&Number.isFinite(fromMs)&&b.t+600000>fromMs).sort((a,b)=>a.t-b.t);
      for(const b of closed){
        if(m.lowSoFar&&b.l<m.lowSoFar.price&&hl!==null&&b.l>hl){
          const az=new Date(b.t-7*3600000).toISOString();
          m.lowSoFar={...m.lowSoFar,price:b.l,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC",label:`(ii) low so far ${b.l.toFixed(2)} (${az.slice(5,10).replace("-","/")} ${az.slice(11,16)} AZ, 10m) — not the end`};
          m.waveEnd={...m.waveEnd,price:b.l,label:`(ii) NOT DONE — low so far ${b.l.toFixed(2)}`};
          m.levels=(m.levels||[]).map(l=>l.status==="WATCH"&&b.l<=l.price&&l.levelType!=="MINUTE_II_HARD_LIMIT"?{...l,status:"TOUCHED",touchBarStartUtc:new Date(b.t).toISOString()}:l);
        }
        if(hl!==null&&b.c<hl&&!m.countDead){
          const lbl=`10m close ${b.c.toFixed(2)} below the Minute (i) start / hard limit ${hl.toFixed(2)}: count dead (R1), owner recounts`;
          m.countDead={reason:"MINUTE_I_START_CLOSE_BELOW",line:hl,closeUtc:new Date(b.t+600000).toISOString(),barStartUtc:new Date(b.t).toISOString(),close:b.c,label:lbl};
          m.status="COUNT_DEAD"; m.headline=`MINUTE — COUNT DEAD: ${lbl}`;
          m.mustHold={...m.mustHold,status:"BROKEN",brokenAtUtc:m.countDead.closeUtc};
          m.waveEnd={...m.waveEnd,status:"KILLED",label:`(ii) count dead: ${lbl}`};
          // Same start line on the Minor card (Minor 1 (or A) from the same low): dead too.
          const mi=nov29.minor;
          if(mi&&finite(mi.hardLimit?.price)===hl){mi.countDead={...m.countDead,label:`Minor 1 start broken: ${lbl}`};mi.status="COUNT_DEAD";mi.headline=`MINOR — COUNT DEAD: ${lbl}`;}
        }
      }
    }
    // Owner 12/15 14:59: Submicro C down (bot count) + Micro drop running. Closed 10m bars from the decision time: a lower low updates the
    // C low so far / Micro low so far and the C boxes it reached; a 10m close above B = the Submicro count is wrong (void, recount).
    if(nov29?.submicro?.stage===SUBMICRO_C_1215_STAGE){
      const sm=nov29.submicro,mi=nov29.micro?.stage===MICRO_DOWN_1215_STAGE?nov29.micro:null,B=finite(sm.invalidation?.price),fromMs=Date.parse(sm.ownerDecision?.fromUtc??"");
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      const closed=(Array.isArray(bars10m)?bars10m:[]).map(b=>({t:bms(b),l:Number(b?.low??b?.l),c:Number(b?.close??b?.c)}))
        .filter(b=>Number.isFinite(b.t)&&Number.isFinite(b.l)&&Number.isFinite(b.c)&&b.t+660000<=now&&Number.isFinite(fromMs)&&b.t+600000>fromMs).sort((a,b)=>a.t-b.t);
      for(const b of closed){
        const cur=finite(sm.cLowSoFar?.price);
        if(cur===null||b.l<cur){
          const az=new Date(b.t-7*3600000).toISOString(),pt={price:b.l,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC"};
          sm.cLowSoFar={...pt,label:`C low so far ${b.l.toFixed(2)}`};
          sm.levels=(sm.levels||[]).map(l=>l.status==="WATCH"&&b.l<=l.price?{...l,status:"TOUCHED",touchBarStartUtc:new Date(b.t).toISOString()}:l);
          if(mi)mi.lowSoFar={...pt,label:`low so far ${b.l.toFixed(2)}`};
        }
        if(B!==null&&b.c>B&&!sm.countVoid){
          const lbl=`10m close ${b.c.toFixed(2)} above Submicro B ${B.toFixed(2)}: count void, recount`;
          sm.countVoid={reason:"SUBMICRO_C_CLOSE_ABOVE_B",line:B,closeUtc:new Date(b.t+600000).toISOString(),close:b.c,label:lbl};
          sm.status="COUNT_VOID";sm.headline=`SUBMICRO — COUNT VOID: ${lbl}`;sm.invalidation={...sm.invalidation,status:"BROKEN"};sm.mustHold=sm.invalidation;
        }
      }
    }
    // Owner 12/15 16:08: Submicro (C) END CANDIDATE. Closed 10m bars from the decision time: a 10m close below the (C) end = (C) not done
    // (count void, owner recounts).
    // Owner 12/16 06:17: Micro (C) END CANDIDATE — same rules (boxes a completed 10m low reached = TOUCHED; close below the end = void).
    for(const [deg,stage] of [["submicro",SUBMICRO_ABC_END_1215B_STAGE],["micro",MICRO_ABC_END_1216_STAGE]])if(nov29?.[deg]?.stage===stage){
      const sm=nov29[deg],C=finite(sm.invalidation?.price),fromMs=Date.parse(sm.ownerDecision?.fromUtc??"");
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      for(const b of (Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),l:Number(x?.low??x?.l)})).filter(x=>Number.isFinite(x.t)&&Number.isFinite(x.c)&&x.t+660000<=now&&Number.isFinite(fromMs)&&x.t+600000>fromMs).sort((a,b)=>a.t-b.t)){
        // Owner 12/16: every C box a completed 10m low reached turns TOUCHED (green on the card).
        if(Number.isFinite(b.l))sm.levels=(sm.levels||[]).map(lv=>lv.status!=="TOUCHED"&&b.l<=lv.price?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString()}:lv);
        if(C!==null&&b.c<C&&!sm.countVoid){
          const lbl=`10m close ${b.c.toFixed(2)} below the (C) end ${C.toFixed(2)}: (C) not done, owner recounts`;
          sm.countVoid={reason:`${deg.toUpperCase()}_C_END_CLOSE_BELOW`,line:C,closeUtc:new Date(b.t+600000).toISOString(),close:b.c,label:lbl};
          sm.status="COUNT_VOID";sm.headline=`${deg.toUpperCase()} — COUNT VOID: ${lbl}`;sm.invalidation={...sm.invalidation,status:"BROKEN"};sm.mustHold=sm.invalidation;
          sm.waveEnd={...sm.waveEnd,status:"KILLED"};
        }
      }
    }
    // Owner 12/16 08:25: Primary 4 end candidate cards (Minor / Minute up from the start: a completed 10m HIGH reaching a box = TOUCHED;
    // Submicro leg-1 pullback: a completed 10m LOW after the leg-1 high reaching a box = TOUCHED). A 10m close below the start after the
    // decision = count dead (owner recounts). Recomputed from the bars window each evaluation (not persisted).
    for(const deg of ["minor","minute","submicro"]){
      const cd=nov29?.[deg];if(!cd||cd.stage!==P4_END_1216_STAGES[deg])continue;
      const S=finite(cd.invalidation?.price),decMs=Date.parse(cd.ownerDecision?.fromUtc??"");
      const az=a=>a?.dateAz&&a?.timeAz?Date.parse(`${a.dateAz}T${String(a.timeAz).padStart(5,"0")}:00-07:00`):NaN;
      const fromMs=deg==="submicro"?az(cd.waves?.[0]?.to):az(cd.waveStart);
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),h:Number(x?.high??x?.h),l:Number(x?.low??x?.l)})).filter(x=>Number.isFinite(x.t)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
      for(const b of bars){
        if(Number.isFinite(fromMs)&&b.t>fromMs){
          const hit=deg==="submicro"?(lv=>Number.isFinite(b.l)&&b.l<=lv.price):(lv=>Number.isFinite(b.h)&&b.h>=lv.price);
          cd.levels=(cd.levels||[]).map(lv=>lv.status!=="TOUCHED"&&hit(lv)?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString()}:lv);
          if(Array.isArray(cd.next?.rows)&&cd.next.rows[0])cd.next={...cd.next,rows:[{...cd.next.rows[0],levels:cd.levels},...cd.next.rows.slice(1)]};
        }
        if(S!==null&&Number.isFinite(decMs)&&b.t+600000>decMs&&Number.isFinite(b.c)&&b.c<S&&!cd.countDead){
          const lbl=`10m close ${b.c.toFixed(2)} below ${S.toFixed(2)} (Primary 4 end candidate): count dead, owner recounts`;
          cd.countDead={reason:"P4_END_CANDIDATE_CLOSE_BELOW",line:S,closeUtc:new Date(b.t+600000).toISOString(),close:b.c,label:lbl};
          cd.status="COUNT_DEAD";cd.headline=`${deg.toUpperCase()} — COUNT DEAD: ${lbl}`;cd.invalidation={...cd.invalidation,status:"BROKEN"};cd.mustHold=cd.invalidation;
        }
      }
    }
    // Owner 12/16 (decision submicro-123-count-20261216): Submicro (1)-(2)-(3) UP card. Its fib ladders run on the standard W3 path above;
    // wrong if a completed 10m CLOSE is below the (2) low (count dead, owner recounts; alert, not a stop). The W3 path alone only marks
    // the deepest retracement row on a LOW, so the owner's close rule is evaluated here from the decision time.
    {
      const cd=nov29?.submicro;
      if(cd?.submicro123Count1216===true){
        const W2=finite(cd.invalidation?.price),decMs=Date.parse(cd.ownerDecision?.fromUtc??"");
        const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
        const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c)})).filter(x=>Number.isFinite(x.t)&&Number.isFinite(x.c)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
        for(const b of bars){
          if(W2!==null&&Number.isFinite(decMs)&&b.t+600000>decMs&&b.c<W2&&!cd.countDead){
            const lbl=`10m close ${b.c.toFixed(2)} below the (2) low ${W2.toFixed(2)}: count dead, owner recounts`;
            cd.countDead={reason:"SUBMICRO_2_LOW_CLOSE_BELOW",line:W2,closeUtc:new Date(b.t+600000).toISOString(),close:b.c,label:lbl};
            cd.status="COUNT_DEAD";cd.headline=`SUBMICRO — COUNT DEAD: ${lbl}`;cd.invalidation={...cd.invalidation,status:"BROKEN"};cd.mustHold=cd.invalidation;
          }
        }
      }
    }
    // Owner 12/18 ~11:00 AZ (decision submicro-w5-up-20261218): Submicro W5 UP, end CANDIDATE. Only completed 10m bars that START at or
    // after the decision time count (the general A8 ladder skips this stage): a high that reaches a box = TOUCHED, the highest high = W5
    // high so far. A 10m CLOSE above the W5 end candidate = W5 still extending (not a kill); a 10m CLOSE below W4 = end-confirm condition
    // met (the owner confirms); a 10m CLOSE below W2 = count dead, owner recounts (alerts, not stops). A wick alone is none of these.
    {
      const cd=nov29?.submicro;
      if(cd?.submicroW5Up1218===true){
        const decMs=Date.parse(cd.ownerDecision?.fromUtc??""),X=finite(cd.w5Extending?.price),C=finite(cd.endConfirm?.price),D=finite(cd.countDeadLine?.price);
        const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
        const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),h:Number(x?.high??x?.h)})).filter(x=>Number.isFinite(x.t)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
        for(const b of bars){
          if(cd.countDead)break;
          if(!(Number.isFinite(decMs)&&b.t>=decMs))continue;
          const iso=new Date(b.t+600000).toISOString();
          if(Number.isFinite(b.h)){
            cd.levels=(cd.levels||[]).map(lv=>lv.status!=="TOUCHED"&&b.h>=lv.price?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString(),touchedAt:iso,touchedAtUtc:iso,touchEvidence:{verified:true,evidenceClass:"COMPLETED_CANDLE",rule:"BAR_HIGH_AT_OR_ABOVE_LEVEL"}}:lv);
            const cur=finite(cd.highSoFar?.price);
            if(cur===null||b.h>cur){const az=new Date(b.t-7*3600000).toISOString();cd.highSoFar={price:b.h,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC",label:`W5 high so far ${b.h.toFixed(2)}`};}
          }
          if(!Number.isFinite(b.c))continue;
          if(D!==null&&b.c<D){
            const lbl=`10m close ${b.c.toFixed(2)} below W2 ${D.toFixed(2)}: count dead, owner recounts`;
            cd.countDead={reason:"SUBMICRO_W5_CLOSE_BELOW_W2",line:D,closeUtc:iso,close:b.c,label:lbl};cd.countVoid={reason:"SUBMICRO_W5_COUNT_DEAD",since:iso,close:b.c,line:D,label:lbl};
            cd.status="COUNT_DEAD";cd.headline=`SUBMICRO — COUNT DEAD: ${lbl}`;
            const br={...cd.countDeadLine,status:"BROKEN",brokenAtUtc:iso};cd.countDeadLine=br;cd.invalidation=br;cd.mustHold=br;cd.readerInvalidation=br;
          }else if(C!==null&&b.c<C&&cd.endConfirm?.status!=="MET"){
            cd.endConfirm={...cd.endConfirm,status:"MET",metAtUtc:iso,close:b.c,label:`${cd.endConfirm.label} — condition met at ${iso} (close ${b.c.toFixed(2)}); waiting for the owner's yes`};
            cd.status="SUBMICRO_W5_END_CONFIRM_MET_OWNER_TO_CONFIRM";
          }else if(X!==null&&b.c>X&&cd.w5Extending?.status!=="BROKEN"){
            // Owner 12/21 20:24 AZ (submicro-card-simple-20261221): the W5 ceiling line is removed (P1.2 caps W5 only when W3 < W1), so a
            // close above the last box is no count-wrong alert. The plain card keeps its plain title (no "still extending" prose in it).
            cd.w5Extending={...cd.w5Extending,status:"BROKEN",brokenAtUtc:iso,close:b.c};cd.status="SUBMICRO_W5_EXTENDING";
            if(cd.plainCard1221!==true)cd.headline=`SUBMICRO W5 UP — STILL EXTENDING: 10m close ${b.c.toFixed(2)} above the end candidate ${X.toFixed(2)}`;
          }
        }
      }
    }
    // Owner 12/19 13:13-13:14 AZ (decision minute-i-tied-submicro-20261219; WAVE_RULES P1 owner-locked "Minute (i) ends when Submicro 1-5
    // ends"): Minute (i) UP developing. Its (5) boxes are TOUCHED by completed 10m highs after the (4) bar (highest high = (i) high so far);
    // from the decision time a 10m CLOSE below the (i) start = count dead. Runs after the Submicro W5 block: when the Submicro end-confirm
    // line is MET and the Submicro W5 is not extending, the card switches to the prebuilt (ii) DOWN card (afterEndConfirm); the Minute (ii)
    // block below then evaluates it. If the Submicro W5 is extending, the (i) end waits for the Submicro W5 end to be updated.
    {
      const mc=nov29?.minute,sc=nov29?.submicro;
      if(mc?.minuteITied1219===true){
        const H=finite(mc.hardLimit?.price),decMs=Date.parse(mc.ownerDecision?.fromUtc??""),p=mc.w4Inner;
        const fromMs=p?.dateAz&&p?.timeAz?Date.parse(`${p.dateAz}T${String(p.timeAz).padStart(5,"0")}:00-07:00`):NaN;
        const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
        const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),h:Number(x?.high??x?.h)})).filter(x=>Number.isFinite(x.t)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
        for(const b of bars){
          if(mc.countDead)break;
          const iso=new Date(b.t+600000).toISOString();
          if(Number.isFinite(fromMs)&&b.t>fromMs&&Number.isFinite(b.h)){
            mc.levels=(mc.levels||[]).map(lv=>lv.status!=="TOUCHED"&&b.h>=lv.price?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString(),touchedAt:iso,touchedAtUtc:iso,touchEvidence:{verified:true,evidenceClass:"COMPLETED_CANDLE",rule:"BAR_HIGH_AT_OR_ABOVE_LEVEL"}}:lv);
            const cur=finite(mc.highSoFar?.price);
            if(cur===null||b.h>cur){const az=new Date(b.t-7*3600000).toISOString();mc.highSoFar={price:b.h,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC",label:`(i) high so far ${b.h.toFixed(2)}`};}
          }
          if(H!==null&&Number.isFinite(decMs)&&b.t+600000>decMs&&Number.isFinite(b.c)&&b.c<H){
            const lbl=`10m close ${b.c.toFixed(2)} below the (i) start ${H.toFixed(2)}: count dead, owner recounts`;
            mc.countDead={reason:"MINUTE_I_CLOSE_BELOW_I_START",line:H,closeUtc:iso,close:b.c,label:lbl};
            mc.status="COUNT_DEAD";mc.headline=`MINUTE — COUNT DEAD: ${lbl}`;mc.hardLimit={...mc.hardLimit,status:"BROKEN",brokenAtUtc:iso};mc.invalidation=mc.hardLimit;mc.mustHold=mc.hardLimit;
          }
        }
        const ext=sc?.w5Extending?.status==="BROKEN",met=sc?.submicroW5Up1218===true&&sc.endConfirm?.status==="MET";
        if(!mc.countDead&&met&&!ext&&mc.afterEndConfirm&&typeof mc.afterEndConfirm==="object"){
          const metAt=sc.endConfirm.metAtUtc??null,pub=[mc.publishedAtUtc,metAt].filter(Boolean).sort().pop()??mc.publishedAtUtc;
          nov29.minute={...mc.afterEndConfirm,status:"MINUTE_II_DOWN_DEVELOPING",publishedAtUtc:pub,
            iEndConfirmed:{price:sc.w5High?.price??mc.iEnd?.price??null,dateAz:sc.w5High?.dateAz??null,timeAz:sc.w5High?.timeAz??null,confirmedAtUtc:metAt,
              rule:"Submicro end-confirm line met (owner 12/19 13:14 AZ: minute 1 will end when submicro 1-5 end)",ownerToConfirm:true},
            previousView:{stage:mc.stage,levels:mc.levels,highSoFar:mc.highSoFar??null}};
        }else if(met&&ext)mc.iEnd={...mc.iEnd,status:"WAITING_SUBMICRO_W5_END_UPDATE",note:"Submicro W5 still extending: the (i) end waits for the Submicro W5 end to be updated"};
      }
    }
    // Owner 12/17 17:45-18:03 AZ (decision minute-ii-submicro-a-20261217): Minute (ii) DOWN and Submicro A DOWN, both from the Minute (i)
    // end bar. Only completed 10m bars AFTER the (i) end bar count (the general A8 ladder skips these stages): a low that reaches a box =
    // TOUCHED, the lowest low = low so far. From the decision time: a 10m CLOSE above the (i) end = (i) not done (Minute) / A wrong
    // (Submicro): count void, back to the (i) card; a 10m CLOSE below the (i) start = Minute count dead, owner recounts (alerts, not stops).
    // A wick alone is neither. Recomputed from the bars window each evaluation.
    for(const deg of ["minute","submicro"]){
      const cd=nov29?.[deg];
      if(cd?.minuteIiSubmicroA1217!==true&&!(deg==="minute"&&(cd?.minuteIi1218===true||cd?.minuteIi1219===true)))continue; // 12/19: the switched-in (ii) card // 12/18: the Minute-only card, same lines
      const top=deg==="minute"?cd.w1NotDone:cd.aWrongIf,E=finite(top?.price),H=deg==="minute"?finite(cd.hardLimit?.price):null,P=deg==="submicro"?finite(cd.parentMustHold?.price):null;
      const decMs=Date.parse(cd.ownerDecision?.fromUtc??""),p=deg==="minute"?cd.w1?.high:cd.aStart;
      const fromMs=p?.dateAz&&p?.timeAz?Date.parse(`${p.dateAz}T${String(p.timeAz).padStart(5,"0")}:00-07:00`):NaN;
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),l:Number(x?.low??x?.l)})).filter(x=>Number.isFinite(x.t)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
      const W=deg==="minute"?"(ii)":"A";
      for(const b of bars){
        if(cd.countDead||cd.countVoid)break;
        if(Number.isFinite(fromMs)&&b.t>fromMs&&Number.isFinite(b.l)){
          const iso=new Date(b.t+600000).toISOString();
          cd.levels=(cd.levels||[]).map(lv=>lv.status!=="TOUCHED"&&b.l<=lv.price?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString(),touchedAt:iso,touchedAtUtc:iso,touchEvidence:{verified:true,evidenceClass:"COMPLETED_CANDLE",rule:"BAR_LOW_AT_OR_BELOW_LEVEL"}}:lv);
          const cur=finite(cd.lowSoFar?.price);
          if(cur===null||b.l<cur){const az=new Date(b.t-7*3600000).toISOString();cd.lowSoFar={price:b.l,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC",label:`${W} low so far ${b.l.toFixed(2)}`};}
        }
        if(!(Number.isFinite(decMs)&&b.t+600000>decMs&&Number.isFinite(b.c)))continue;
        const closeUtc=new Date(b.t+600000).toISOString();
        // Owner 12/24 09:43 AZ (count-line-7510-20261224): an owner line on w1NotDone counts only from its own fromUtc.
        const own=deg==="minute"&&top?.ownerLine===true,topMs=own?Date.parse(top.fromUtc??""):decMs;
        if(E!==null&&b.c>E&&(!own||(Number.isFinite(topMs)&&b.t+600000>topMs))){
          const lbl=own?`10m close ${b.c.toFixed(2)} above the owner line ${E.toFixed(2)}: whole count dead, owner recounts`
            :deg==="minute"?`10m close ${b.c.toFixed(2)} above the (i) end ${E.toFixed(2)}: (i) not done (back to the (i) card)`
            :`10m close ${b.c.toFixed(2)} above the A start ${E.toFixed(2)}: A wrong, owner recounts`;
          cd.countVoid={reason:own?"MINUTE_COUNT_WRONG_ABOVE_OWNER_LINE":deg==="minute"?"MINUTE_I_NOT_DONE":"SUBMICRO_A_WRONG_CLOSE_ABOVE",since:closeUtc,close:b.c,line:E,label:lbl};
          cd.status=own?"COUNT_VOID":deg==="minute"?"MINUTE_I_NOT_DONE":"COUNT_VOID";cd.headline=`${deg.toUpperCase()} — ${lbl}`;
          const br={...top,status:"BROKEN",brokenAtUtc:closeUtc};
          if(deg==="minute")cd.w1NotDone=br;else{cd.aWrongIf=br;cd.invalidation=br;cd.mustHold=br;cd.readerInvalidation=br;}
        }else if(H!==null&&b.c<H){
          const lbl=`10m close ${b.c.toFixed(2)} below the (i) start ${H.toFixed(2)}: count dead, owner recounts`;
          cd.countDead={reason:"MINUTE_II_CLOSE_BELOW_I_START",line:H,closeUtc,close:b.c,label:lbl};
          cd.status="COUNT_DEAD";cd.headline=`MINUTE — COUNT DEAD: ${lbl}`;cd.hardLimit={...cd.hardLimit,status:"BROKEN",brokenAtUtc:closeUtc};cd.invalidation=cd.hardLimit;cd.mustHold=cd.hardLimit;
        }else if(P!==null&&b.c<P){
          // Reviewer #957 note 1: the Minute (ii) hard limit is the parent must hold of Submicro A. When the Minute count dies, the
          // Submicro A count is void too (readers cancel through countVoid; its own reader line stays the A wrong-if).
          const lbl=`10m close ${b.c.toFixed(2)} below the Minute (i) start ${P.toFixed(2)}: Minute count dead, Submicro A void, owner recounts`;
          cd.countVoid={reason:"SUBMICRO_A_PARENT_MINUTE_COUNT_DEAD",since:closeUtc,close:b.c,line:P,label:lbl};
          cd.status="COUNT_VOID";cd.headline=`SUBMICRO — ${lbl}`;cd.parentMustHold={...cd.parentMustHold,status:"BROKEN",brokenAtUtc:closeUtc};
        }
      }
    }
    // Owner 12/22 ~07:05-07:10 AZ (decision submicro-w5-complete-a-down-20261222): Submicro a DOWN and Micro A DOWN, both from the W5 end bar
    // (the general A8 ladder skips these stages). Only completed 10m bars AFTER the end bar count: a low that reaches a box = TOUCHED, the
    // lowest low = low so far (the decision's recorded touch / low are the floor; this block only adds / lowers). From the decision time a
    // 10m CLOSE above the end = A wrong (count void, owner recounts); Micro: a 10m CLOSE below the (i) start = count dead. Alerts, not stops.
    for(const deg of ["submicro","micro"]){
      const cd=nov29?.[deg];
      if(cd?.submicroMicroADown1222!==true)continue;
      const E=finite(cd.aWrongIf?.price),H=deg==="micro"?finite(cd.hardLimit?.price):null,P=deg==="submicro"?finite(cd.parentMustHold?.price):null,decMs=Date.parse(cd.ownerDecision?.fromUtc??""),p=cd.aStart;
      const fromMs=p?.dateAz&&p?.timeAz?Date.parse(`${p.dateAz}T${String(p.timeAz).padStart(5,"0")}:00-07:00`):NaN;
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),l:Number(x?.low??x?.l)})).filter(x=>Number.isFinite(x.t)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
      for(const b of bars){
        if(cd.countDead||cd.countVoid)break;
        if(Number.isFinite(fromMs)&&b.t>fromMs&&Number.isFinite(b.l)){
          const iso=new Date(b.t+600000).toISOString();
          cd.levels=(cd.levels||[]).map(lv=>lv.status!=="TOUCHED"&&b.l<=lv.price?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString(),touchedAt:iso,touchedAtUtc:iso,touchEvidence:{verified:true,evidenceClass:"COMPLETED_CANDLE",rule:"BAR_LOW_AT_OR_BELOW_LEVEL"}}:lv);
          const cur=finite(cd.lowSoFar?.price);
          if(cur===null||b.l<cur){const az=new Date(b.t-7*3600000).toISOString();cd.lowSoFar={price:b.l,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC",label:`A low so far ${b.l.toFixed(2)}`};}
        }
        if(!(Number.isFinite(decMs)&&b.t+600000>decMs&&Number.isFinite(b.c)))continue;
        const closeUtc=new Date(b.t+600000).toISOString();
        if(E!==null&&b.c>E){
          const lbl=`10m close ${b.c.toFixed(2)} above the A start ${E.toFixed(2)}: A wrong, owner recounts`;
          cd.countVoid={reason:deg==="micro"?"MICRO_A_WRONG_CLOSE_ABOVE":"SUBMICRO_A_WRONG_CLOSE_ABOVE",since:closeUtc,close:b.c,line:E,label:lbl};
          cd.status="COUNT_VOID";cd.headline=`${deg.toUpperCase()} — ${lbl}`;
          const br={...cd.aWrongIf,status:"BROKEN",brokenAtUtc:closeUtc};cd.aWrongIf=br;cd.invalidation=br;cd.mustHold=br;cd.readerInvalidation=br;
        }else if(H!==null&&b.c<H){
          const lbl=`10m close ${b.c.toFixed(2)} below the Minute (i) start ${H.toFixed(2)}: count dead, owner recounts`;
          cd.countDead={reason:"MICRO_A_CLOSE_BELOW_I_START",line:H,closeUtc,close:b.c,label:lbl};
          cd.status="COUNT_DEAD";cd.headline=`MICRO — COUNT DEAD: ${lbl}`;cd.hardLimit={...cd.hardLimit,status:"BROKEN",brokenAtUtc:closeUtc};
        }else if(P!==null&&b.c<P){
          const lbl=`10m close ${b.c.toFixed(2)} below the Minute (i) start ${P.toFixed(2)}: Micro count dead, Submicro A void, owner recounts`;
          cd.countVoid={reason:"SUBMICRO_A_PARENT_MICRO_COUNT_DEAD",since:closeUtc,close:b.c,line:P,label:lbl};
          cd.status="COUNT_VOID";cd.headline=`SUBMICRO — ${lbl}`;cd.parentMustHold={...cd.parentMustHold,status:"BROKEN",brokenAtUtc:closeUtc};
        }
      }
    }
    // Owner 12/22 14:32-14:54 AZ (decision micro-b-submicro-abc-20261222): Micro B UP (from the A end) and Submicro C UP inside it (from
    // the B end); the general A8 ladder skips these stages. Only completed 10m bars AFTER the wave's start bar count: a high that reaches a
    // box = TOUCHED, the highest high = high so far (the decision's recorded touches / high are the floor; this block only adds / raises).
    // From the decision time a 10m CLOSE below the wave start = count wrong (count void, owner recounts); Micro: a 10m CLOSE below the
    // parent line (hardLimit, the Minute (i) start) = count dead. Alerts, not stops. A wick alone is neither.
    for(const deg of ["micro","submicro"]){
      const cd=nov29?.[deg];
      if(cd?.microBSubmicroAbc1222!==true)continue;
      const W=deg==="micro"?"B":"C",E=finite(cd.readerInvalidation?.price),H=deg==="micro"?finite(cd.hardLimit?.price):null,decMs=Date.parse(cd.ownerDecision?.fromUtc??"");
      // Owner 12/24 09:43 AZ (count-line-7510-20261224): Micro B upper owner line, a 10m CLOSE above = count wrong, from the line's fromUtc.
      const UA=deg==="micro"&&cd.bWrongIfAbove?.ownerLine===true?finite(cd.bWrongIfAbove.price):null,uaMs=UA!==null?Date.parse(cd.bWrongIfAbove.fromUtc??""):NaN;
      const p=(cd.waves||[]).find(w=>w?.wave===W&&w?.status==="DEVELOPING")?.from;
      const fromMs=p?.dateAz&&p?.timeAz?Date.parse(`${p.dateAz}T${String(p.timeAz).padStart(5,"0")}:00-07:00`):NaN;
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),h:Number(x?.high??x?.h)})).filter(x=>Number.isFinite(x.t)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
      for(const b of bars){
        if(cd.countDead||cd.countVoid)break;
        if(Number.isFinite(fromMs)&&b.t>fromMs&&Number.isFinite(b.h)){
          const iso=new Date(b.t+600000).toISOString();
          cd.levels=(cd.levels||[]).map(lv=>lv.status!=="TOUCHED"&&b.h>=lv.price?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString(),touchedAt:iso,touchedAtUtc:iso,touchEvidence:{verified:true,evidenceClass:"COMPLETED_CANDLE",rule:"BAR_HIGH_AT_OR_ABOVE_LEVEL"}}:lv);
          const cur=finite(cd.highSoFar?.price);
          if(cur===null||b.h>cur){const az=new Date(b.t-7*3600000).toISOString();cd.highSoFar={price:b.h,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC",label:`${W} high so far ${b.h.toFixed(2)}`};}
        }
        if(!(Number.isFinite(decMs)&&b.t+600000>decMs&&Number.isFinite(b.c)))continue;
        const closeUtc=new Date(b.t+600000).toISOString();
        if(E!==null&&b.c<E){
          const lbl=`10m close ${b.c.toFixed(2)} below the ${W} start ${E.toFixed(2)}: ${deg==="micro"?"Micro B":"Submicro C"} count wrong, owner recounts`;
          cd.countVoid={reason:deg==="micro"?"MICRO_B_WRONG_CLOSE_BELOW":"SUBMICRO_C_WRONG_CLOSE_BELOW",since:closeUtc,close:b.c,line:E,label:lbl};
          cd.status="COUNT_VOID";cd.headline=`${deg.toUpperCase()} — ${lbl}`;
          const br={...cd.readerInvalidation,status:"BROKEN",brokenAtUtc:closeUtc};cd.invalidation=br;cd.mustHold=br;cd.readerInvalidation=br;
          if(deg==="micro")cd.bWrongIf=br;else cd.cWrongIf=br;
        }else if(UA!==null&&Number.isFinite(uaMs)&&b.t+600000>uaMs&&b.c>UA){
          const lbl=`10m close ${b.c.toFixed(2)} above the owner line ${UA.toFixed(2)}: whole count dead, owner recounts`;
          cd.countVoid={reason:"MICRO_B_WRONG_CLOSE_ABOVE_OWNER_LINE",since:closeUtc,close:b.c,line:UA,label:lbl};
          cd.status="COUNT_VOID";cd.headline=`MICRO — ${lbl}`;cd.bWrongIfAbove={...cd.bWrongIfAbove,status:"BROKEN",brokenAtUtc:closeUtc};
        }else if(H!==null&&b.c<H){
          const lbl=`10m close ${b.c.toFixed(2)} below the Minute (i) start ${H.toFixed(2)}: count dead, owner recounts`;
          cd.countDead={reason:"MICRO_B_CLOSE_BELOW_I_START",line:H,closeUtc,close:b.c,label:lbl};
          cd.status="COUNT_DEAD";cd.headline=`MICRO — COUNT DEAD: ${lbl}`;cd.hardLimit={...cd.hardLimit,status:"BROKEN",brokenAtUtc:closeUtc};
        }
      }
    }
    // Owner 12/27 11:28-12:00 AZ (decision minute3-micro3-submicro5-20261227): Minute W3 UP, Micro W3 UP, Submicro W3 UP (14:45; the general A8
    // ladder skips these stages). Only completed 10m bars AFTER the running wave's start bar count: a high that reaches a box = TOUCHED, the
    // highest high = high so far (the decision's recorded touches / high are the floor; this block only adds / raises). From the decision
    // time a 10m CLOSE below the wave start (readerInvalidation) = count wrong (count void, owner recounts). Alerts, not stops. A wick alone
    // is not.
    for(const deg of ["minute","micro","submicro"]){
      const cd=nov29?.[deg];
      if(cd?.minute3Micro3Submicro5_1227!==true)continue;
      const W=cd.activeWave,E=finite(cd.readerInvalidation?.price),decMs=Date.parse(cd.ownerDecision?.fromUtc??"");
      const p=(cd.waves||[]).find(w=>w?.mark===W&&w?.status==="DEVELOPING")?.from;
      const fromMs=p?.dateAz&&p?.timeAz?Date.parse(`${p.dateAz}T${String(p.timeAz).padStart(5,"0")}:00-07:00`):NaN;
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),h:Number(x?.high??x?.h)})).filter(x=>Number.isFinite(x.t)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
      for(const b of bars){
        if(cd.countDead||cd.countVoid)break;
        if(Number.isFinite(fromMs)&&b.t>fromMs&&Number.isFinite(b.h)){
          const iso=new Date(b.t+600000).toISOString();
          cd.levels=(cd.levels||[]).map(lv=>lv.status!=="TOUCHED"&&b.h>=lv.price?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString(),touchedAt:iso,touchedAtUtc:iso,touchEvidence:{verified:true,evidenceClass:"COMPLETED_CANDLE",rule:"BAR_HIGH_AT_OR_ABOVE_LEVEL"}}:lv);
          const cur=finite(cd.highSoFar?.price);
          if(cur===null||b.h>cur){const az=new Date(b.t-7*3600000).toISOString();cd.highSoFar={price:b.h,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC",label:`${W} high so far ${b.h.toFixed(2)}`};}
        }
        if(!(Number.isFinite(decMs)&&b.t+600000>decMs&&Number.isFinite(b.c)))continue;
        if(E!==null&&b.c<E){
          const closeUtc=new Date(b.t+600000).toISOString();
          const lbl=`10m close ${b.c.toFixed(2)} below the ${W} start ${E.toFixed(2)}: ${deg[0].toUpperCase()+deg.slice(1)} ${W} count wrong, owner recounts`;
          cd.countVoid={reason:`${deg.toUpperCase()}_${W}_WRONG_CLOSE_BELOW`,since:closeUtc,close:b.c,line:E,label:lbl};
          cd.status="COUNT_VOID";cd.headline=`${deg.toUpperCase()} — ${lbl}`;
          const br={...cd.readerInvalidation,status:"BROKEN",brokenAtUtc:closeUtc};cd.invalidation=br;cd.mustHold=br;cd.readerInvalidation=br;
          if(W==="W5")cd.w5WrongIf=br;else cd.w3WrongIf=br;
        }
      }
    }
    // Owner 12/29 09:34 AZ (decision submicro-c-micro-w4-20261229): Submicro C DOWN (from the B end, Brian's count) and Micro W4 DOWN (from
    // the W3 end, the Manager's addition). Same as the Micro C block below: only completed 10m bars AFTER the running wave's start bar count;
    // a low that reaches a box = TOUCHED, the lowest low = low so far (the decision's recorded touches / low are the floor; this only adds /
    // lowers). From the decision time a 10m CLOSE above the wave start = count wrong (count void, owner recounts); Micro: a 10m CLOSE below
    // the W1 end (hardLimit) = W4 broke its limit, count dead, owner recounts. Alerts, not stops. A wick alone is neither.
    for(const deg of ["micro","submicro"]){
      const cd=nov29?.[deg];
      if(cd?.submicroCMicroW4_1229!==true)continue;
      const W=cd.activeWave,E=finite(cd.readerInvalidation?.price),H=deg==="micro"?finite(cd.hardLimit?.price):null,decMs=Date.parse(cd.ownerDecision?.fromUtc??"");
      const p=(cd.waves||[]).find(w=>w?.mark===W&&w?.status==="DEVELOPING")?.from;
      const fromMs=p?.dateAz&&p?.timeAz?Date.parse(`${p.dateAz}T${String(p.timeAz).padStart(5,"0")}:00-07:00`):NaN;
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),l:Number(x?.low??x?.l)})).filter(x=>Number.isFinite(x.t)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
      const name=deg==="micro"?"Micro W4":"Submicro C";
      for(const b of bars){
        if(cd.countDead||cd.countVoid)break;
        if(Number.isFinite(fromMs)&&b.t>fromMs&&Number.isFinite(b.l)){
          const iso=new Date(b.t+600000).toISOString();
          cd.levels=(cd.levels||[]).map(lv=>lv.status!=="TOUCHED"&&b.l<=lv.price?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString(),touchedAt:iso,touchedAtUtc:iso,touchEvidence:{verified:true,evidenceClass:"COMPLETED_CANDLE",rule:"BAR_LOW_AT_OR_BELOW_LEVEL"}}:lv);
          const cur=finite(cd.lowSoFar?.price);
          if(cur===null||b.l<cur){const az=new Date(b.t-7*3600000).toISOString();cd.lowSoFar={price:b.l,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC",label:`${W} low so far ${b.l.toFixed(2)}`};}
        }
        if(!(Number.isFinite(decMs)&&b.t+600000>decMs&&Number.isFinite(b.c)))continue;
        const closeUtc=new Date(b.t+600000).toISOString();
        if(E!==null&&b.c>E){
          const lbl=`10m close ${b.c.toFixed(2)} above the ${W} start ${E.toFixed(2)}: ${name} count wrong, owner recounts`;
          cd.countVoid={reason:deg==="micro"?"MICRO_W4_WRONG_CLOSE_ABOVE":"SUBMICRO_C_WRONG_CLOSE_ABOVE",since:closeUtc,close:b.c,line:E,label:lbl};
          cd.status="COUNT_VOID";cd.headline=`${deg.toUpperCase()} — ${lbl}`;
          const br={...cd.readerInvalidation,status:"BROKEN",brokenAtUtc:closeUtc};cd.invalidation=br;cd.mustHold=br;cd.readerInvalidation=br;
          if(deg==="micro")cd.w4WrongIf=br;else cd.cWrongIf=br;
        }else if(H!==null&&b.c<H){
          const lbl=`10m close ${b.c.toFixed(2)} below the Micro W1 end ${H.toFixed(2)}: Micro W4 broke its limit, count dead, owner recounts`;
          cd.countDead={reason:"MICRO_W4_CLOSE_BELOW_W1_END",line:H,closeUtc,close:b.c,label:lbl};
          cd.status="COUNT_DEAD";cd.headline=`MICRO — COUNT DEAD: ${lbl}`;
          const br={...cd.hardLimit,status:"BROKEN",brokenAtUtc:closeUtc};cd.hardLimit=br;cd.w4Limit=br;
        }
      }
    }
    // Owner 12/22 19:29 AZ (decision micro-c-submicro-a-20261222): Micro C DOWN (from the B end) and Submicro A DOWN inside it (same
    // start). Mirror of the block above for a DOWN wave: only completed 10m bars AFTER the wave's start bar count; a low that reaches a box =
    // TOUCHED, the lowest low = low so far (the decision's recorded touches / low are the floor; this only adds / lowers). From the decision
    // time a 10m CLOSE above the wave start = count wrong (count void, owner recounts); Micro: a 10m CLOSE below the parent line (hardLimit,
    // the Minute (i) start) = count dead. Alerts, not stops. A wick alone is neither.
    for(const deg of ["micro","submicro"]){
      const cd=nov29?.[deg];
      if(cd?.microCSubmicroA1222!==true)continue;
      const W=deg==="micro"?"C":"A",E=finite(cd.readerInvalidation?.price),H=deg==="micro"?finite(cd.hardLimit?.price):null,decMs=Date.parse(cd.ownerDecision?.fromUtc??"");
      const p=(cd.waves||[]).find(w=>w?.wave===W&&w?.status==="DEVELOPING")?.from;
      const fromMs=p?.dateAz&&p?.timeAz?Date.parse(`${p.dateAz}T${String(p.timeAz).padStart(5,"0")}:00-07:00`):NaN;
      const bms=b=>{const r=b?.time??b?.t;const n=typeof r==="string"&&!/^\d+$/.test(r)?Date.parse(r):Number(r);return Number.isFinite(n)?(n<1e11?n*1000:n):NaN;};
      const bars=(Array.isArray(bars10m)?bars10m:[]).map(x=>({t:bms(x),c:Number(x?.close??x?.c),l:Number(x?.low??x?.l)})).filter(x=>Number.isFinite(x.t)&&x.t+660000<=now).sort((a,b)=>a.t-b.t);
      for(const b of bars){
        if(cd.countDead||cd.countVoid)break;
        if(Number.isFinite(fromMs)&&b.t>fromMs&&Number.isFinite(b.l)){
          const iso=new Date(b.t+600000).toISOString();
          cd.levels=(cd.levels||[]).map(lv=>lv.status!=="TOUCHED"&&b.l<=lv.price?{...lv,status:"TOUCHED",touchEvidenceAvailable:true,touchEvidenceType:"ES_10M_COMPLETED_OHLC",touchBarStartUtc:new Date(b.t).toISOString(),touchedAt:iso,touchedAtUtc:iso,touchEvidence:{verified:true,evidenceClass:"COMPLETED_CANDLE",rule:"BAR_LOW_AT_OR_BELOW_LEVEL"}}:lv);
          const cur=finite(cd.lowSoFar?.price);
          if(cur===null||b.l<cur){const az=new Date(b.t-7*3600000).toISOString();cd.lowSoFar={price:b.l,dateAz:az.slice(0,10),timeAz:az.slice(11,16),source:"ES_10M_COMPLETED_OHLC",label:`${W} low so far ${b.l.toFixed(2)}`};}
        }
        if(!(Number.isFinite(decMs)&&b.t+600000>decMs&&Number.isFinite(b.c)))continue;
        const closeUtc=new Date(b.t+600000).toISOString();
        if(E!==null&&b.c>E){
          const lbl=`10m close ${b.c.toFixed(2)} above the ${W} start ${E.toFixed(2)}: ${deg==="micro"?"Micro C":"Submicro A"} count wrong, owner recounts`;
          cd.countVoid={reason:deg==="micro"?"MICRO_C_WRONG_CLOSE_ABOVE":"SUBMICRO_A_WRONG_CLOSE_ABOVE",since:closeUtc,close:b.c,line:E,label:lbl};
          cd.status="COUNT_VOID";cd.headline=`${deg.toUpperCase()} — ${lbl}`;
          const br={...cd.readerInvalidation,status:"BROKEN",brokenAtUtc:closeUtc};cd.invalidation=br;cd.mustHold=br;cd.readerInvalidation=br;
          if(deg==="micro")cd.cWrongIf=br;else cd.aWrongIf=br;
        }else if(H!==null&&b.c<H){
          const lbl=`10m close ${b.c.toFixed(2)} below the Minute (i) start ${H.toFixed(2)}: count dead, owner recounts`;
          cd.countDead={reason:"MICRO_C_CLOSE_BELOW_I_START",line:H,closeUtc,close:b.c,label:lbl};
          cd.status="COUNT_DEAD";cd.headline=`MICRO — COUNT DEAD: ${lbl}`;cd.hardLimit={...cd.hardLimit,status:"BROKEN",brokenAtUtc:closeUtc};
        }
      }
    }
    const roadmap=root.ownerWaveRoadmap,oldRoadmap=previousWavelength?.ownerWaveRoadmap;
    const interAnchors=m=>m?{origin:m.originLowCandidate?.price??null,
      originDateAz:m.originLowCandidate?.dateAz??null,
      priorHigh:m.priorCorrectionHigh?.price??null,
      priorHighDateAz:m.priorCorrectionHigh?.dateAz??null}:null;
    if(roadmap?.schema==="engine22.ownerWaveRoadmap.v1"){
      const model=roadmap.intermediate;
      const oldModel=oldRoadmap?.schema===roadmap.schema?oldRoadmap.intermediate:null;
      const levels=a8Ladder({name:"intermediate",model,anchors:interAnchors(model),
        side:"RESISTANCE",startMs:Date.parse(model.originStartUtc??"2026-11-20T19:00:00Z"), // owner 12/16: origin = the Primary 4 end candidate bar // owner-marked 6899/6900 low, 11/20 12:00 AZ (Minor History row 20)
        oldModel,oldAnchors:interAnchors(oldModel),disk,updates,currentPrice,
        previousPrice:previousWavelength?.currentPrice,bars10m,now});
      if(levels)assign.push([model,levels]);
    }
    // Commit only after every ladder succeeded.
    for(const [model,levels] of assign){
      model.levels=levels;
      model.touchesEvaluatedAt=new Date(now).toISOString();
    }
    for(const [model,levels] of assignRet){
      model.retracementLevels=levels;
      model.retracementTouchesEvaluatedAt=new Date(now).toISOString();
    }
    for(const commit of assignScenario)commit();
    Object.assign(disk,updates);
  }catch(error){
    // Leave A8 ladders and store entries as they were; make the failure visible.
    const message=String(error?.message||error);
    console.warn(`[engine22 A8] touch layer error: ${message}`);
    root.touchLayerError=`A8: ${message}`;
  }
}
export function applyOwnerPriceTouchesV1(args={}){
  try{
    return applyOwnerPriceTouchesCoreV1(args);
  }catch(error){
    const message=String(error?.message||error);
    console.warn(`[engine22] owner price touch layer error: ${message}`);
    const input=args?.currentWavelength??null;
    // Input returned unchanged except for a visible error flag (shallow copy; input not mutated).
    return input&&typeof input==="object"?{...input,touchLayerError:message}:input;
  }
}
function applyOwnerPriceTouchesCoreV1({
  currentWavelength=null, previousWavelength=null, currentPrice=null,
  bars10m=[], bars1d=[], evaluationTimeMs=null, storePath=null,
}={}){
  if(!currentWavelength?.degrees)return currentWavelength;
  const root=structuredClone(currentWavelength);
  const disk=typeof storePath==="string"&&path.isAbsolute(storePath) ? readStore(storePath):{};
  for(const degree of DEGREES){
    const node=root.degrees?.[degree],model=modelFor(degree,node);
    const id=modelId(degree,model);
    if(!id)continue;
    const oldNode=previousWavelength?.degrees?.[degree];
    const oldModel=modelFor(degree,oldNode);
    const oldId=modelId(degree,oldModel);
    const previousLevels=oldId===id?oldModel.levels:[];
    const past=disk[id]&&typeof disk[id]==="object"?disk[id]:{};
    const source=observations({degree,modelVersion:model.version,price:currentPrice,
      previousPrice:oldId===id?previousWavelength?.currentPrice:null,
      bars:bars10m,evaluationTimeMs});
    const touched=model.levels.map(level=>{
      const prior=past[level.key] || previousLevels?.find(x=>x.key===level.key&&x.price===level.price);
      let result=prior?.status==="TOUCHED" && prior?.price===level.price ?
        {source:prior.touchEvidenceType||"PREVIOUS_SNAPSHOT",time:prior.touchedAt||null} : null;
      if(!result && level.status==="OWNER_OBSERVED_TOUCH" &&
        level.touchEvidenceType==="OWNER_CHART_OBSERVATION")
        result={source:"OWNER_CHART_OBSERVATION",time:null};
      if(!result) for(const bar of source){
        const isDown=["engine22.microBDownOwnerWatch.v1","engine22.submicroADownOwnerWatch.v1","engine22.submicroW2OwnerProjection.v1","engine22.microCDownOwnerWatch.v1","engine22.submicroCDownOwnerWatch.v1"].includes(model.version);
        const hit=isDown ? bar.low<=level.price : bar.high>=level.price;
        if(hit){result={source:bar.source,time:bar.time};break;}
      }
      return {...level,price:level.price,
        status:result?"TOUCHED":"WATCH",
        provisional:true,
        touchEvidenceAvailable:Boolean(result),
        touchEvidenceType:result?.source||null,
        touchedAt:result?.time||null};
    });
    model.levels=touched;
    if(degree==="subminute") node.levels=touched; // preserve historical Submicro W2 and Micro W3 ladders
    node.lastTouchedLevel=[...touched].reverse().find(x=>x.status==="TOUCHED")||null;
    disk[id]=Object.fromEntries(touched.filter(x=>x.status==="TOUCHED")
      .map(x=>[x.key,{key:x.key,price:x.price,status:"TOUCHED",
        touchEvidenceType:x.touchEvidenceType,touchedAt:x.touchedAt}]));
  }
  // Separate price-only touch history for the larger corrective C scenario.
  // Never copy these levels into the canonical Minute W3 or D-UP models.
  const cModel=root.degrees?.minute?.ownerLargerCDownScenario;
  if(cModel?.version==="engine22.largerCorrectionCDownWatch.v1" && Array.isArray(cModel.levels)){
    const id=JSON.stringify(["minute","largerCorrectionCDown",cModel.version,cModel.anchors,
      cModel.levels.map(x=>[x.key,x.price])]);
    const past=disk[id]||{};
    const previous=previousWavelength?.degrees?.minute?.ownerLargerCDownScenario;
    const same=previous?.version===cModel.version &&
      JSON.stringify(previous.anchors)===JSON.stringify(cModel.anchors);
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const quote=finite(currentPrice);
    const oldQuote=same?finite(previousWavelength?.currentPrice):null;
    const observations=[];
    if(quote!==null)observations.push({
      low:oldQuote===null?quote:Math.min(quote,oldQuote),
      time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE",
    });
    for(const b of Array.isArray(bars10m)?bars10m:[]){
      const time=Number(b?.time),low=finite(b?.low);
      if(!Number.isSafeInteger(time)||time<=0||low===null)continue;
      if(time*1000<Date.parse("2026-10-06T00:00:00Z")||time*1000+600000>now)continue;
      observations.push({low,time:new Date(time*1000).toISOString(),source:"ES_10M_COMPLETED_OHLC"});
    }
    cModel.levels=cModel.levels.map(level=>{
      const historical=past[level.key]||(same?previous?.levels?.find(x=>x.key===level.key&&x.price===level.price):null);
      const hit=observations.find(x=>x.low<=level.price);
      const prior=historical?.status==="TOUCHED"&&historical?.price===level.price;
      return {...level,status:prior||hit?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(prior||hit),
        touchEvidenceType:prior?(historical.touchEvidenceType||"PREVIOUS_SNAPSHOT"):(hit?.source||null),
        touchedAt:prior?(historical.touchedAt||null):(hit?.time||null)};
    });
    disk[id]=Object.fromEntries(cModel.levels.filter(x=>x.status==="TOUCHED")
      .map(x=>[x.key,{key:x.key,price:x.price,status:x.status,
        touchEvidenceType:x.touchEvidenceType,touchedAt:x.touchedAt}]));
  }
  // Minute owner W2: record downward retracement touches separately from
  // historical Minute W3 and the larger C-down scenario.
  const minute=root.degrees?.minute?.ownerMinuteW2Retracement;
  if(minute?.version==="engine22.minuteW2RetracementOwner.v1" &&
     minute.activeWave==="W2" && Array.isArray(minute.levels)) {
    const id=JSON.stringify(["minute","ownerMinuteW2Retracement",minute.version,
      minute.anchors?.w1Low,minute.anchors?.w1High,
      minute.levels.map(level=>[level.key,level.price])]);
    const previous=previousWavelength?.degrees?.minute?.ownerMinuteW2Retracement;
    const same=previous?.version===minute.version &&
      previous.anchors?.w1Low===minute.anchors?.w1Low &&
      previous.anchors?.w1High===minute.anchors?.w1High;
    const past=disk[id]||{};
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const start=Date.parse("2026-08-13T16:00:00Z"); // owner's 09:00 Arizona W1 high
    const quote=finite(currentPrice);
    const oldQuote=same?finite(previousWavelength?.currentPrice):null;
    const observed=[];
    if(now>=start && quote!==null)observed.push({
      low:oldQuote===null?quote:Math.min(oldQuote,quote),
      time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
    for(const bar of Array.isArray(bars10m)?bars10m:[]) {
      const seconds=Number(bar?.time),low=finite(bar?.low);
      if(!Number.isSafeInteger(seconds)||seconds<=0||low===null)continue;
      const timestamp=seconds*1000;
      if(timestamp<start||timestamp+600000>now)continue;
      observed.push({low,time:new Date(timestamp).toISOString(),
        source:"ES_10M_COMPLETED_OHLC"});
    }
    minute.levels=minute.levels.map(level=>{
      const prior=past[level.key]||(same?previous?.levels?.find(x=>
        x.key===level.key&&x.price===level.price):null);
      const retained=prior?.status==="TOUCHED"&&prior?.price===level.price;
      const hit=retained?null:observed.find(x=>x.low<=level.price);
      return {...level,status:retained||hit?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(retained||hit),
        touchEvidenceType:retained
          ?prior.touchEvidenceType||"PREVIOUS_SNAPSHOT":hit?.source||null,
        touchedAt:retained?prior.touchedAt||null:hit?.time||null,
        touchEvidence:retained||hit?{
          verified:hit?.source==="ES_10M_COMPLETED_OHLC" ||
            prior?.touchEvidence?.verified===true,
          evidenceClass:hit?.source==="ES_10M_COMPLETED_OHLC"
            ?"COMPLETED_CANDLE":retained?"RETAINED_OBSERVATION":"SNAPSHOT_PRICE",
          historicBarTouchUnverified:hit?.source!=="ES_10M_COMPLETED_OHLC"
            && prior?.touchEvidence?.verified!==true,
        }:null};
    });
    disk[id]=Object.fromEntries(minute.levels.filter(x=>x.status==="TOUCHED")
      .map(x=>[x.key,{key:x.key,price:x.price,status:x.status,
        touchEvidenceType:x.touchEvidenceType,touchedAt:x.touchedAt,
        touchEvidence:x.touchEvidence}]));
  }
  // Micro C DOWN uses its own independent touch evidence.
  const microOct31=root.degrees?.micro?.ownerMicroCDownOct31;
  if(microOct31?.version==="engine22.microCDownOct31OwnerWorking.v1"&&Array.isArray(microOct31.levels)){
    const id=JSON.stringify(["microCDownOct31",microOct31.version,microOct31.waveA,microOct31.priorBEnding]);
    const previous=previousWavelength?.degrees?.micro?.ownerMicroCDownOct31;
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const cutoff=Date.parse("2026-10-29T07:00:00Z");
    const observations=[];
    if(now>=cutoff&&finite(currentPrice)!==null)observations.push({low:currentPrice,type:"ES_CURRENT_PRICE",time:new Date(now).toISOString()});
    for(const b of bars10m||[]){
      const t=Number(b?.time),low=finite(b?.low);
      if(Number.isSafeInteger(t)&&t*1000>=cutoff&&t*1000+600000<=now&&low!==null)
        observations.push({low,type:"ES_10M_COMPLETED_OHLC",time:new Date(t*1000).toISOString()});
    }
    const old=disk[id]||{};
    microOct31.levels=microOct31.levels.map(level=>{
      const earlier=old[level.key]||previous?.levels?.find(p=>p.key===level.key&&p.price===level.price);
      const retained=earlier?.status==="TOUCHED";
      const hit=observations.find(o=>o.low<=level.price);
      const owner=now>=Date.parse("2026-10-31T07:00:00Z")&&microOct31.observedLowReference?.date==="2026-10-30"&&microOct31.observedLowReference.price<=level.price;
      const source=retained?earlier.touchEvidenceType:hit?.type||(owner?"OWNER_CHART_OBSERVATION":null);
      return {...level,status:retained||hit||owner?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(source),touchEvidenceType:source,
        touchedAt:retained?earlier.touchedAt:hit?.time||null,
        touchEvidence:{verified:source==="ES_10M_COMPLETED_OHLC",evidenceClass:source}};
    });
    disk[id]=Object.fromEntries(microOct31.levels.filter(l=>l.status==="TOUCHED").map(l=>[l.key,l]));
  }
  // Nov 2 owner Submicro C: read *post-B* observations only.
  // Persist the first genuine observed touch; no use of Friday's earlier low.
  const nov2=root.degrees?.submicro?.ownerSubmicroCDownNov2;
  if(nov2?.version==="engine22.submicroCDownNov2OwnerWorking.v1" && Array.isArray(nov2.levels)){
    const start=Date.parse("2026-11-02T15:00:00Z");
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const id=JSON.stringify(["submicro","ownerSubmicroCDownNov2",nov2.version,
      nov2.waveA,nov2.waveB,nov2.levels.map(l=>[l.key,l.price])]);
    const past=disk[id]||{};
    const observations=[];
    const quote=finite(currentPrice);
    const oldQuote=finite(previousWavelength?.currentPrice);
    const oldModel=previousWavelength?.degrees?.submicro?.ownerSubmicroCDownNov2;
    if(now>=start && quote!==null){
      observations.push({low:quote,time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
      if(oldModel?.version===nov2.version && oldQuote!==null)
        observations.push({low:Math.min(oldQuote,quote),time:new Date(now).toISOString(),
          source:"ES_CONSECUTIVE_SNAPSHOT_RANGE"});
    }
    for(const b of Array.isArray(bars10m)?bars10m:[]){
      const raw=b?.time??b?.timestamp??b?.t;
      const parsed=typeof raw==="string"&&!/^\\d+$/.test(raw)?Date.parse(raw):Number(raw);
      const at=Number.isFinite(parsed)?(parsed<1e11?parsed*1000:parsed):NaN;
      const low=finite(Number(b?.low??b?.l));
      const high=finite(Number(b?.high??b?.h));
      if(!Number.isFinite(at)||at<start||at+600000>now||low===null||
        high===null||low>high)continue;
      observations.push({low,time:new Date(at).toISOString(),source:"ES_10M_COMPLETED_OHLC"});
    }
    nov2.levels=nov2.levels.map(level=>{
      const prior=past[level.key]?.price===level.price?past[level.key]:
        oldModel?.version===nov2.version?
          oldModel.levels?.find(x=>x.key===level.key&&x.price===level.price&&x.status==="TOUCHED"):null;
      const hit=prior?null:observations.find(o=>o.low<=level.price);
      const proof=prior?.touchEvidenceType||hit?.source||null;
      return {...level,status:proof?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(proof),touchEvidenceType:proof,
        touchedAt:prior?.touchedAt||hit?.time||null,
        touchEvidence:prior?.touchEvidence|| (hit?{
          verified:hit.source==="ES_10M_COMPLETED_OHLC",
          evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"?"COMPLETED_CANDLE":"SNAPSHOT_PRICE"
        }:null)};
    });
    disk[id]=Object.fromEntries(nov2.levels.filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,l]));
  }
  // Minor W5 historical touches: only completed daily candles after the
  // owner W4 origin, or a live ES quote. Persist evidence per anchor/target.
  // This is display-only and never confirms W5 or permits execution.
  const minor=root.degrees?.minor;
  if(minor?.state==="MINOR_W5_ACTIVE_CANDIDATE" && Array.isArray(minor.levels)){
    const start=Date.parse("2026-07-29T20:30:00Z");
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const id=JSON.stringify(["minor","W5",6417,6948.75,7398,
      minor.levels.map(l=>[l.key,l.price])]);
    const old=disk[id]||{};
    const observed=[];
    const quote=finite(currentPrice);
    if(quote!==null&&now>=start)
      observed.push({high:quote,time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
    for(const b of Array.isArray(bars1d)?bars1d:[]){
      const raw=b?.time??b?.timestamp??b?.t;
      const parsed=typeof raw==="string"&&!/^\\d+$/.test(raw)?Date.parse(raw):Number(raw);
      const t=Number.isFinite(parsed)?(parsed<1e11?parsed*1000:parsed):NaN;
      const high=finite(Number(b?.high??b?.h));
      if(!Number.isFinite(t)||t<start||t+86400000>now||high===null)continue;
      observed.push({high,time:new Date(t).toISOString(),source:"ES_1D_COMPLETED_OHLC"});
    }
    minor.levels=minor.levels.map(l=>{
      const prior=old[l.key]?.price===l.price?old[l.key]:null;
      const hit=prior?null:observed.find(o=>o.high>=l.price);
      const source=prior?.touchEvidenceType||hit?.source||null;
      return {...l,status:source?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(source),touchEvidenceType:source,
        touchedAt:prior?.touchedAt||hit?.time||null,
        touchEvidence:prior?.touchEvidence||(hit?{
          verified:hit.source==="ES_1D_COMPLETED_OHLC",
          evidenceClass:hit.source==="ES_1D_COMPLETED_OHLC"?"COMPLETED_CANDLE":"SNAPSHOT_PRICE"
        }:null)};
    });
    disk[id]=Object.fromEntries(minor.levels.filter(l=>l.status==="TOUCHED").map(l=>[l.key,l]));
  }
  // October 31 Subminute C DOWN dual Fibonacci methods.
  // Only observe completed 10m ES candle lows after October 6 B end date.
  // Retain method-specific touch history; a quote-only hit is labeled as such.
  const newC=root.degrees?.subminute?.ownerSubminuteCDownOct31;
  if(newC?.version==="engine22.subminuteCDownOct31OwnerWorking.v1" &&
      newC.activeWave==="C" && newC.fibReferences){
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    // B-ending clock is not verified; exclude Oct 6 entirely to avoid false early touches.
    const origin=Date.parse("2026-10-07T07:00:00Z");
    const quote=finite(currentPrice);
    const previousC=previousWavelength?.degrees?.subminute?.ownerSubminuteCDownOct31;
    for(const method of ["wick","body"]){
      const ref=newC.fibReferences[method];
      if(!Array.isArray(ref?.levels))continue;
      const id=JSON.stringify(["subminute","ownerSubminuteCDownOct31",newC.version,
        method,newC.waveA?.startHigh,newC.waveA?.[method==="wick"?"wickLow":"bodyReferenceLow"],
        newC.priorBEnding?.price,ref.levels.map(l=>[l.key,l.price])]);
      const past=disk[id]||{};
      const previousRef=previousC?.fibReferences?.[method];
      const same=previousC?.version===newC.version &&
        previousC?.waveA?.startHigh===newC.waveA?.startHigh &&
        previousC?.waveA?.[method==="wick"?"wickLow":"bodyReferenceLow"]===
          newC.waveA?.[method==="wick"?"wickLow":"bodyReferenceLow"] &&
        previousC?.priorBEnding?.price===newC.priorBEnding?.price;
      const observed=[];
      if(now>=origin && quote!==null)observed.push({
        low:quote,time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
      for(const b of Array.isArray(bars10m)?bars10m:[]){
        const time=Number(b?.time),low=finite(b?.low);
        if(!Number.isSafeInteger(time)||time<=0||low===null)continue;
        if(time*1000<origin||time*1000+600000>now)continue;
        observed.push({low,time:new Date(time*1000).toISOString(),
          source:"ES_10M_COMPLETED_OHLC"});
      }
      ref.levels=ref.levels.map(level=>{
        const prior=past[level.key]||(same?previousRef?.levels?.find(l=>
          l.key===level.key&&l.price===level.price):null);
        const kept=prior?.status==="TOUCHED"&&prior?.price===level.price;
        const hit=kept?null:observed.find(o=>o.low<=level.price);
        // Owner supplied the chart's October 30 low of 7558.25. This is a
        // date-only observation, NOT an authenticated ES candle or precise
        // first-touch time. It may annotate only packets after that day.
        const ownerLow=Number(newC.observedLowReference?.price);
        const ownerDate=newC.observedLowReference?.date;
        const ownerEligible=ownerDate==="2026-10-30" &&
          now>=Date.parse("2026-10-31T07:00:00Z") &&
          Number.isFinite(ownerLow) && ownerLow>0 &&
          newC.observedLowReference?.status==="OBSERVED_CHART_LOW_NOT_CONFIRMED_WAVE_END";
        const ownerTouch=!kept&&!hit&&ownerEligible&&ownerLow<=level.price;
        const proof=kept?(prior.touchEvidenceType||"PREVIOUS_SNAPSHOT"):
          hit?.source||(ownerTouch?"OWNER_CHART_OBSERVATION":null);
        return {...level,status:kept||hit||ownerTouch?"TOUCHED":"WATCH",
          touchEvidenceAvailable:Boolean(kept||hit||ownerTouch),
          touchEvidenceType:proof,
          touchedAt:kept?prior.touchedAt||null:hit?.time||null,
          touchEvidence:kept?prior.touchEvidence||null:hit?
            {verified:hit.source==="ES_10M_COMPLETED_OHLC",
             evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"?"COMPLETED_CANDLE":"SNAPSHOT_PRICE"}:
             ownerTouch?{verified:false,evidenceClass:"OWNER_CHART_OBSERVATION",
               observedDate:"2026-10-30",precision:"DATE_ONLY"}:null};
      });
      disk[id]=Object.fromEntries(ref.levels.filter(l=>l.status==="TOUCHED")
        .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
          touchEvidenceAvailable:l.touchEvidenceAvailable,
          touchEvidenceType:l.touchEvidenceType,
          touchedAt:l.touchedAt,touchEvidence:l.touchEvidence}]));
    }
    newC.levels=newC.fibReferences.wick?.levels||[];
  }
  // Subminute D UP retracements use an independent memory key from the
  // earlier Subminute C-down and Minute W2 levels. No old touch history reset.
  const subminuteD=root.degrees?.subminute?.ownerCurrentDUp;
  if(subminuteD?.version==="engine22.subminuteDUpOwnerWorking.v1" &&
     subminuteD.activeWave==="D" && Array.isArray(subminuteD.levels)){
    const id=JSON.stringify(["subminute","ownerCurrentDUp",subminuteD.version,
      subminuteD.anchors?.bHigh,subminuteD.anchors?.cLow,
      subminuteD.levels.map(l=>[l.key,l.price])]);
    const priorModel=previousWavelength?.degrees?.subminute?.ownerCurrentDUp;
    const same=priorModel?.version===subminuteD.version &&
      priorModel.anchors?.bHigh===subminuteD.anchors?.bHigh &&
      priorModel.anchors?.cLow===subminuteD.anchors?.cLow;
    const historical=disk[id]||{};
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const from=Date.parse("2026-10-23T14:00:00.000Z");
    const quote=finite(currentPrice);
    const previousQuote=same?finite(previousWavelength?.currentPrice):null;
    const observed=[];
    if(now>=from && quote!==null)
      observed.push({high:previousQuote===null?quote:Math.max(quote,previousQuote),
        time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
    for(const bar of Array.isArray(bars10m)?bars10m:[]){
      const t=Number(bar?.time),high=finite(bar?.high);
      if(!Number.isSafeInteger(t)||t<=0||high===null)continue;
      if(t*1000<from||t*1000+600000>now)continue;
      observed.push({high,time:new Date(t*1000).toISOString(),
        source:"ES_10M_COMPLETED_OHLC"});
    }
    subminuteD.levels=subminuteD.levels.map(level=>{
      const prior=historical[level.key] || (same?priorModel.levels?.find(l=>
        l.key===level.key&&l.price===level.price):null);
      const retained=prior?.status==="TOUCHED"&&prior?.price===level.price;
      const hit=retained?null:observed.find(o=>o.high>=level.price);
      return {...level,status:retained||hit?"TOUCHED":"WATCH",
        provisional:true,touchEvidenceAvailable:Boolean(retained||hit),
        touchEvidenceType:retained?prior.touchEvidenceType||"PREVIOUS_SNAPSHOT":hit?.source||null,
        touchedAt:retained?prior.touchedAt||null:hit?.time||null,
        touchEvidence:retained||hit?{
          verified:hit?.source==="ES_10M_COMPLETED_OHLC"||
            prior?.touchEvidence?.verified===true,
          evidenceClass:hit?.source==="ES_10M_COMPLETED_OHLC"?
            "COMPLETED_CANDLE":retained?"RETAINED_OBSERVATION":"SNAPSHOT_PRICE",
        }:null};
    });
    disk[id]=Object.fromEntries(subminuteD.levels.filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
        touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
        touchEvidence:l.touchEvidence}]));
  }
  // Independent Micro W3-up Fib touch memory. The historical Micro C-down
  // model remains the legacy degree model; never overwrite its touch ledger.
  const microW3=root.degrees?.micro?.ownerMicroW3Up;
  if(microW3?.version==="engine22.microW3UpOct27Owner.v1" &&
     microW3.activeWave==="W3" &&
     Array.isArray(microW3.levels) && microW3.wave1?.high===7739.50){
    const key=JSON.stringify(["micro","ownerMicroW3Up",microW3.version,
      microW3.wave1.low,microW3.wave1.high,microW3.wave2?.low,
      microW3.levels.map(l=>[l.key,l.price])]);
    const previous=previousWavelength?.degrees?.micro?.ownerMicroW3Up;
    const matching=previous?.version===microW3.version &&
      previous.wave1?.low===microW3.wave1.low &&
      previous.wave1?.high===microW3.wave1.high &&
      previous.wave2?.low===microW3.wave2?.low;
    const priorTouches=disk[key]||{};
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const start=Date.parse("2026-10-27T08:00:00.000Z");
    const price=finite(currentPrice);
    const previousQuote=matching?finite(previousWavelength?.currentPrice):null;
    const observations=[];
    if(now>=start && price!==null)
      observations.push({high:previousQuote===null?price:Math.max(price,previousQuote),
        time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
    for(const bar of Array.isArray(bars10m)?bars10m:[]){
      const time=Number(bar?.time),high=finite(bar?.high);
      if(!Number.isSafeInteger(time)||time<=0||high===null)continue;
      if(time*1000<start||time*1000+600000>now)continue;
      observations.push({high,time:new Date(time*1000).toISOString(),
        source:"ES_10M_COMPLETED_OHLC"});
    }
    microW3.levels=microW3.levels.map(level=>{
      const old=priorTouches[level.key]||
        (matching?previous.levels?.find(l=>l.key===level.key&&l.price===level.price):null);
      const retained=old?.status==="TOUCHED"&&old?.price===level.price;
      const fresh=retained?null:observations.find(o=>o.high>=level.price);
      return {...level,status:retained||fresh?"TOUCHED":"WATCH",
        provisional:true,touchEvidenceAvailable:Boolean(retained||fresh),
        touchEvidenceType:retained?old.touchEvidenceType||"PREVIOUS_SNAPSHOT":fresh?.source||null,
        touchedAt:retained?old.touchedAt||null:fresh?.time||null,
        touchEvidence:retained||fresh?{
          verified:fresh?.source==="ES_10M_COMPLETED_OHLC"||
            old?.touchEvidence?.verified===true,
          evidenceClass:fresh?.source==="ES_10M_COMPLETED_OHLC"?
            "COMPLETED_CANDLE":retained?"RETAINED_OBSERVATION":"SNAPSHOT_PRICE",
        }:null};
    });
    disk[key]=Object.fromEntries(microW3.levels.filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
        touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
        touchEvidence:l.touchEvidence}]));
  }
  // Owner Submicro W5-up projections: independent per-model touch memory.
  // Never overwrite historical C-down Fib status or its disk identity.
  const submicroW5=root.degrees?.submicro?.ownerSubmicroFiveUp;
  if(submicroW5?.version==="engine22.submicroFiveUpOct27OwnerWatch.v1" &&
     submicroW5.wave4?.low===7750.50 && Array.isArray(submicroW5.levels)){
    const id=JSON.stringify(["submicro","ownerSubmicroFiveUp",submicroW5.version,
      submicroW5.wave1?.low,submicroW5.wave1?.high,submicroW5.wave4?.low,
      submicroW5.levels.map(x=>[x.key,x.price])]);
    const previous=previousWavelength?.degrees?.submicro?.ownerSubmicroFiveUp;
    const same=previous?.version===submicroW5.version &&
      previous.wave1?.low===submicroW5.wave1.low &&
      previous.wave1?.high===submicroW5.wave1.high &&
      previous.wave4?.low===submicroW5.wave4.low;
    const retained=disk[id]||{};
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const start=Date.parse("2026-10-27T18:30:00.000Z"); // owner W4 low 11:30 AZ
    const price=finite(currentPrice);
    const previousPrice=same?finite(previousWavelength?.currentPrice):null;
    const seen=[];
    if(now>=start && price!==null)
      seen.push({high:previousPrice===null?price:Math.max(price,previousPrice),
        time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
    for(const b of Array.isArray(bars10m)?bars10m:[]){
      const t=Number(b?.time),high=finite(b?.high);
      if(!Number.isSafeInteger(t)||t<=0||high===null)continue;
      if(t*1000<start||t*1000+600000>now)continue;
      seen.push({high,time:new Date(t*1000).toISOString(),
        source:"ES_10M_COMPLETED_OHLC"});
    }
    submicroW5.levels=submicroW5.levels.map(l=>{
      const prior=retained[l.key]||(same?previous.levels?.find(x=>
        x.key===l.key&&x.price===l.price):null);
      const persist=prior?.status==="TOUCHED"&&prior?.price===l.price;
      const hit=persist?null:seen.find(x=>x.high>=l.price);
      return {...l,status:persist||hit?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(persist||hit),
        touchEvidenceType:persist?prior.touchEvidenceType||"PREVIOUS_SNAPSHOT":hit?.source||null,
        touchedAt:persist?prior.touchedAt||null:hit?.time||null,
        touchEvidence:persist||hit?{
          verified:hit?.source==="ES_10M_COMPLETED_OHLC"||
            prior?.touchEvidence?.verified===true,
          evidenceClass:hit?.source==="ES_10M_COMPLETED_OHLC"?
            "COMPLETED_CANDLE":persist?"RETAINED_OBSERVATION":"SNAPSHOT_PRICE",
        }:null};
    });
    disk[id]=Object.fromEntries(submicroW5.levels.filter(x=>x.status==="TOUCHED")
      .map(x=>[x.key,{key:x.key,price:x.price,status:x.status,
        touchEvidenceType:x.touchEvidenceType,touchedAt:x.touchedAt,
        touchEvidence:x.touchEvidence}]));
  }
  // Oct28 descending correction: independent durable touched evidence for W4 and A.
  // A downside level is contacted when the observed LOW <= its price.
  for(const [degree,modelKey,version] of [
    ["micro","ownerMicroW4Down","engine22.microW4DownOct28OwnerWorking.v1"],
    ["submicro","ownerSubmicroADownInsideMicroW4","engine22.submicroADownMicroW4Oct28OwnerWorking.v1"],
  ]){
    const model=root.degrees?.[degree]?.[modelKey];
    if(model?.version!==version||!Array.isArray(model.levels))continue;
    const beginning=Date.parse("2026-10-28T20:00:00Z");
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const id=JSON.stringify([degree,modelKey,version,7820.00,
      model.levels.map(l=>[l.key,l.price])]);
    const old=previousWavelength?.degrees?.[degree]?.[modelKey];
    const same=old?.version===version;
    const retained=disk[id]||{};
    const observed=[];
    const current=finite(currentPrice);
    const prior=same?finite(previousWavelength?.currentPrice):null;
    if(now>=beginning&&current!==null)
      observed.push({low:prior===null?current:Math.min(current,prior),
        time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE"});
    for(const bar of Array.isArray(bars10m)?bars10m:[]){
      const t=Number(bar?.time),low=finite(bar?.low);
      if(!Number.isSafeInteger(t)||t<=0||low===null)continue;
      if(t*1000<beginning||t*1000+600000>now)continue;
      observed.push({low,time:new Date(t*1000).toISOString(),
        source:"ES_10M_COMPLETED_OHLC"});
    }
    model.levels=model.levels.map(l=>{
      const priorTouch=retained[l.key]||(same?old.levels?.find(x=>
        x.key===l.key&&x.price===l.price):null);
      const keep=priorTouch?.status==="TOUCHED"&&priorTouch.price===l.price;
      const hit=keep?null:observed.find(o=>o.low<=l.price);
      return {...l,status:keep||hit?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(keep||hit),
        touchEvidenceType:keep?priorTouch.touchEvidenceType||"PREVIOUS_SNAPSHOT":hit?.source||null,
        touchedAt:keep?priorTouch.touchedAt||null:hit?.time||null,
        touchEvidence:keep||hit?{
          verified:hit?.source==="ES_10M_COMPLETED_OHLC"||
            priorTouch?.touchEvidence?.verified===true,
          evidenceClass:hit?.source==="ES_10M_COMPLETED_OHLC"?
            "COMPLETED_CANDLE":keep?"RETAINED_OBSERVATION":"SNAPSHOT_PRICE",
        }:null};
    });
    disk[id]=Object.fromEntries(model.levels.filter(x=>x.status==="TOUCHED")
      .map(x=>[x.key,{key:x.key,price:x.price,status:x.status,
        touchEvidenceType:x.touchEvidenceType,touchedAt:x.touchedAt,
        touchEvidence:x.touchEvidence}]));
  }
  // Proposed Minor W2 retracement CARD evidence. Historical owner-chart observation
  // is explicitly unverified; it must never confirm W2 or alter canonical Minor W5.
  const minorW2=root.degrees?.minor?.ownerMinorW2Research;
  if(minorW2?.version==="engine22.minorW2ResearchCardNov5.v1" &&
     minorW2.selectionStatus==="RESEARCH_ONLY" &&
     Array.isArray(minorW2.levels)){
    const start=Date.parse("2026-08-14T10:00:00Z"); // Arizona 03:00 PDT/MST = UTC 10:00
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const identity=JSON.stringify(["minor","ownerMinorW2Research",minorW2.version,
      minorW2.anchors?.w1Low,minorW2.anchors?.w1High,
      minorW2.levels.map(l=>[l.key,l.price])]);
    const priorModel=previousWavelength?.degrees?.minor?.ownerMinorW2Research;
    const same=priorModel?.version===minorW2.version &&
      priorModel?.anchors?.w1Low===minorW2.anchors.w1Low &&
      priorModel?.anchors?.w1High===minorW2.anchors.w1High;
    const retained=disk[identity]||{};
    const observed=[];
    const price=finite(currentPrice);
    const previous=same?finite(previousWavelength?.currentPrice):null;
    if(now>=start&&price!==null)
      observed.push({low:previous===null?price:Math.min(price,previous),
        time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE",verified:false});
    // The owner supplied an approximate Nov 5 low, corroborated by their ES chart.
    // This supports a GREEN "OWNER CHART" observation, never a verified ES candle.
    const ownerLow=finite(minorW2.anchors?.w2ObservedCandidateLow);
    const ownerDay=minorW2.anchors?.w2CandidateDate;
    if(ownerLow!==null && ownerDay==="2026-11-05" &&
       minorW2.anchors?.w2CandidateApproximate===true &&
       now>=Date.parse("2026-11-05T07:00:00Z"))
      observed.push({low:ownerLow,time:null,source:"OWNER_CHART_OBSERVATION",
        verified:false});
    // Completed 10m OHLC is a stronger source when available, but cannot be
    // called VERIFIED until the model's ES contract/price basis is reconciled.
    for(const bar of Array.isArray(bars10m)?bars10m:[]){
      const t=Number(bar?.time),lo=finite(bar?.low),hi=finite(bar?.high);
      if(!Number.isSafeInteger(t)||t<=0||lo===null||hi===null||lo>hi)continue;
      if(t*1000<start||t*1000+600000>now)continue;
      observed.push({low:lo,time:new Date(t*1000).toISOString(),
        source:"ES_10M_COMPLETED_OHLC",verified:minorW2.priceBasisReconciliation==="VERIFIED"});
    }
    const rank=x=>x==="ES_10M_COMPLETED_OHLC"?3:x==="ES_CURRENT_PRICE"?2:1;
    minorW2.levels=minorW2.levels.map(level=>{
      const prior=retained[level.key]||(same?priorModel.levels?.find(l=>
        l.key===level.key&&l.price===level.price):null);
      const keep=prior?.status==="TOUCHED"&&prior.price===level.price;
      const hit=keep?null:observed.filter(x=>x.low<=level.price).sort((a,b)=>
        rank(b.source)-rank(a.source))[0];
      const source=keep?prior.touchEvidenceType:hit?.source;
      const evidence=keep?prior.touchEvidence:(hit?{
        verified:hit.verified,evidenceClass:hit.source==="OWNER_CHART_OBSERVATION"?
          "OWNER_CHART_UNVERIFIED":hit.source==="ES_10M_COMPLETED_OHLC"?
          "COMPLETED_CANDLE_BASIS_PENDING":"ES_SNAPSHOT_OBSERVATION",
        modelPriceBasisVerified:minorW2.priceBasisReconciliation==="VERIFIED",
      }:null);
      return {...level,status:keep||hit?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(keep||hit),
        touchEvidenceType:source||null,
        touchedAt:keep?prior.touchedAt||null:hit?.time||null,
        touchEvidence:evidence||null};
    });
    disk[identity]=Object.fromEntries(minorW2.levels.filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
        touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
        touchEvidence:l.touchEvidence}]));
  }
  // Minute C DOWN (major blue ABC) owner research. Separate touch journal
  // from the older Minute W2 retracement and older larger-C scenario.
  const minuteABC=root.degrees?.minute?.ownerMinuteAbcResearch;
  if(minuteABC?.version==="engine22.minuteAbcDownNov5Research.v1" &&
     minuteABC.selectionStatus==="RESEARCH_ONLY" && Array.isArray(minuteABC.levels)){
    const start=Date.parse("2026-10-12T05:00:00Z"); // B high Oct 11 22:00 Arizona.
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const id=JSON.stringify(["minute","ownerMinuteAbcResearch",minuteABC.version,
      minuteABC.anchors?.aHigh,minuteABC.anchors?.aLow,minuteABC.anchors?.bHigh,
      minuteABC.levels.map(l=>[l.key,l.price])]);
    const previous=previousWavelength?.degrees?.minute?.ownerMinuteAbcResearch;
    const same=previous?.version===minuteABC.version &&
      previous.anchors?.aHigh===minuteABC.anchors.aHigh &&
      previous.anchors?.aLow===minuteABC.anchors.aLow &&
      previous.anchors?.bHigh===minuteABC.anchors.bHigh;
    const past=disk[id]||{};
    const observations=[];
    const current=finite(currentPrice),prior=same?finite(previousWavelength?.currentPrice):null;
    if(now>=start && current!==null)
      observations.push({low:prior===null?current:Math.min(current,prior),
        time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE",verified:false});
    const candidateAt=Date.parse(minuteABC.anchors?.cCandidateAtUtc);
    const ownerLow=finite(minuteABC.anchors?.cObservedCandidateLow);
    if(ownerLow!==null && Number.isFinite(candidateAt) && now>=candidateAt &&
       minuteABC.anchors?.cCandidateConfirmed===false)
      observations.push({low:ownerLow,time:new Date(candidateAt).toISOString(),
        source:"OWNER_CHART_OBSERVATION",verified:false});
    for(const b of Array.isArray(bars10m)?bars10m:[]){
      const time=Number(b?.time),high=finite(b?.high),low=finite(b?.low);
      if(!Number.isSafeInteger(time)||time<=0||low===null||high===null||low>high)continue;
      if(time*1000<start||time*1000+600000>now)continue;
      observations.push({low,time:new Date(time*1000).toISOString(),
        source:"ES_10M_COMPLETED_OHLC",verified:minuteABC.priceBasisReconciliation==="VERIFIED"});
    }
    const rank=s=>s==="ES_10M_COMPLETED_OHLC"?3:s==="ES_CURRENT_PRICE"?2:1;
    minuteABC.levels=minuteABC.levels.map(l=>{
      const old=past[l.key]||(same?previous.levels?.find(x=>x.key===l.key&&x.price===l.price):null);
      const retained=old?.status==="TOUCHED"&&old.price===l.price;
      const fresh=retained?null:observations.filter(o=>o.low<=l.price).sort((a,b)=>
        rank(b.source)-rank(a.source))[0];
      const source=retained?old.touchEvidenceType:fresh?.source;
      const evidence=retained?old.touchEvidence:(fresh?{
        verified:fresh.verified,
        evidenceClass:fresh.source==="OWNER_CHART_OBSERVATION"?"OWNER_CHART_UNVERIFIED":
          fresh.source==="ES_10M_COMPLETED_OHLC"?"COMPLETED_CANDLE_BASIS_PENDING":
          "ES_SNAPSHOT_OBSERVATION",
        modelPriceBasisVerified:minuteABC.priceBasisReconciliation==="VERIFIED",
      }:null);
      return {...l,status:retained||fresh?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(retained||fresh),
        touchEvidenceType:source||null,
        touchedAt:retained?old.touchedAt||null:fresh?.time||null,
        touchEvidence:evidence||null};
    });
    disk[id]=Object.fromEntries(minuteABC.levels.filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
        touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
        touchEvidence:l.touchEvidence}]));
  }
  // November 5 Subminute ABC research-only price touches. Preserve the
  // October 31 C-down dual Fibs and all other independent model memories.
  const subNov5=root.degrees?.subminute?.ownerSubminuteNov5AbcResearch;
  if(subNov5?.version==="engine22.subminuteNov5AbcResearch.v1" &&
     subNov5.selectionStatus==="RESEARCH_ONLY" &&
     Array.isArray(subNov5.levels)){
    const start=Date.parse(subNov5.anchors?.bHighAtUtc);
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const id=JSON.stringify(["subminute","ownerSubminuteNov5AbcResearch",
      subNov5.version,subNov5.anchors?.aHigh,subNov5.anchors?.aLow,
      subNov5.anchors?.bHigh,subNov5.levels.map(l=>[l.key,l.price])]);
    const priorModel=previousWavelength?.degrees?.subminute?.ownerSubminuteNov5AbcResearch;
    const same=priorModel?.version===subNov5.version &&
      priorModel?.anchors?.aHigh===subNov5.anchors.aHigh &&
      priorModel?.anchors?.aLow===subNov5.anchors.aLow &&
      priorModel?.anchors?.bHigh===subNov5.anchors.bHigh;
    const past=disk[id]||{}, observations=[];
    const quote=finite(currentPrice);
    const oldQuote=same?finite(previousWavelength?.currentPrice):null;
    if(Number.isFinite(start)&&now>=start&&quote!==null)
      observations.push({low:oldQuote===null?quote:Math.min(quote,oldQuote),
        time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE",verified:false});
    // This low was supplied for the larger Minute C chart, NOT certified as
    // the final Subminute C pivot. It supports an owner-observed Fib touch
    // only because its timestamp is later than the marked Subminute B high.
    const low=finite(subNov5.anchors?.observedLowReference);
    const lowAt=Date.parse(subNov5.anchors?.observedLowAtUtc);
    if(low!==null&&Number.isFinite(lowAt)&&Number.isFinite(start)&&
       lowAt>start&&now>=lowAt)
      observations.push({low,time:new Date(lowAt).toISOString(),
        source:"OWNER_CHART_OBSERVATION",verified:false});
    for(const bar of Array.isArray(bars10m)?bars10m:[]){
      const t=Number(bar?.time),lo=finite(bar?.low),hi=finite(bar?.high);
      if(!Number.isSafeInteger(t)||t<=0||lo===null||hi===null||lo>hi||
         !Number.isFinite(start)||t*1000<start||t*1000+600000>now)continue;
      observations.push({low:lo,time:new Date(t*1000).toISOString(),
        source:"ES_10M_COMPLETED_OHLC",
        verified:subNov5.priceBasisReconciliation==="VERIFIED"});
    }
    const rank=x=>x==="ES_10M_COMPLETED_OHLC"?3:x==="ES_CURRENT_PRICE"?2:1;
    subNov5.levels=subNov5.levels.map(l=>{
      const previous=past[l.key]||(same?priorModel.levels?.find(x=>
        x.key===l.key&&x.price===l.price):null);
      const retained=previous?.status==="TOUCHED"&&previous.price===l.price;
      const found=retained?null:observations.filter(x=>x.low<=l.price)
        .sort((a,b)=>rank(b.source)-rank(a.source))[0];
      const source=retained?previous.touchEvidenceType:found?.source;
      const evidence=retained?previous.touchEvidence:found?{
        verified:found.verified,
        evidenceClass:found.source==="OWNER_CHART_OBSERVATION"?
          "OWNER_CHART_UNVERIFIED":found.source==="ES_10M_COMPLETED_OHLC"?
          "COMPLETED_CANDLE_BASIS_PENDING":"ES_SNAPSHOT_OBSERVATION",
        modelPriceBasisVerified:subNov5.priceBasisReconciliation==="VERIFIED",
      }:null;
      return {...l,status:retained||found?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(retained||found),
        touchEvidenceType:source||null,
        touchedAt:retained?previous.touchedAt||null:found?.time||null,
        touchEvidence:evidence||null};
    });
    disk[id]=Object.fromEntries(subNov5.levels.filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
        touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
        touchEvidence:l.touchEvidence}]));
  }
  // November 6 Micro W2 / Submicro ABC are two separate research models.
  // Observe ONLY post-anchor downside prices. Earlier Submicro A low is not
  // evidence that its later C projection was touched.
  for(const [degree,modelKey,version,startField] of [
    ["micro","ownerMicroW2Nov6Research","engine22.microW2Nov6Research.v1","w1HighAtUtc"],
    ["submicro","ownerSubmicroNov6AbcResearch","engine22.submicroNov6AbcResearch.v1","bHighAtUtc"],
  ]){
    const model=root.degrees?.[degree]?.[modelKey];
    if(model?.version!==version || model.selectionStatus!=="RESEARCH_ONLY" ||
       !Array.isArray(model.levels))continue;
    const start=Date.parse(model.anchors?.[startField]);
    if(!Number.isFinite(start))continue;
    const id=JSON.stringify([degree,modelKey,version,model.anchors,
      model.levels.map(x=>[x.key,x.price])]);
    const previous=previousWavelength?.degrees?.[degree]?.[modelKey];
    const same=previous?.version===version &&
      previous.anchors?.[startField]===model.anchors?.[startField] &&
      previous.anchors?.w1Low===model.anchors?.w1Low &&
      previous.anchors?.aHigh===model.anchors?.aHigh &&
      previous.anchors?.aLow===model.anchors?.aLow;
    const past=disk[id]||{},observed=[];
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const quote=finite(currentPrice);
    const prior=same?finite(previousWavelength?.currentPrice):null;
    if(now>=start && quote!==null)
      observed.push({low:prior===null?quote:Math.min(quote,prior),
        source:"ES_CURRENT_PRICE",time:new Date(now).toISOString(),verified:false});
    for(const bar of Array.isArray(bars10m)?bars10m:[]){
      const t=Number(bar?.time),low=finite(bar?.low),high=finite(bar?.high);
      if(!Number.isSafeInteger(t)||t<=0||low===null||high===null||low>high||
         t*1000<start||t*1000+600000>now)continue;
      observed.push({low,source:"ES_10M_COMPLETED_OHLC",
        time:new Date(t*1000).toISOString(),
        verified:model.priceBasisReconciliation==="VERIFIED"});
    }
    model.levels=model.levels.map(level=>{
      const old=past[level.key]||(same?previous.levels?.find(x=>
        x.key===level.key && x.price===level.price):null);
      const keep=old?.status==="TOUCHED"&&old.price===level.price;
      const hit=keep?null:observed.find(x=>x.low<=level.price);
      const source=keep?old.touchEvidenceType:hit?.source;
      const evidence=keep?old.touchEvidence:hit?{
        verified:hit.verified,
        evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"?
          "COMPLETED_CANDLE_BASIS_PENDING":"ES_SNAPSHOT_OBSERVATION",
        modelPriceBasisVerified:model.priceBasisReconciliation==="VERIFIED",
      }:null;
      return {...level,status:keep||hit?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(keep||hit),
        touchEvidenceType:source||null,
        touchedAt:keep?old.touchedAt||null:hit?.time||null,
        touchEvidence:evidence||null};
    });
    disk[id]=Object.fromEntries(model.levels.filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
        touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
        touchEvidence:l.touchEvidence}]));
  }
  // Nov 9 Submicro W3-UP projections: only prices at/after the Nov 8
  // owner W2 anchor can touch an upward extension. No pre-W2 lookahead.
  const w3=root.degrees?.submicro?.ownerSubmicroW3Nov9Research;
  if(w3?.version==="engine22.submicroW3Nov9Research.v1" &&
     w3.selectionStatus==="RESEARCH_ONLY" && Array.isArray(w3.levels)){
    const start=Date.parse(w3.anchors?.w2LowAtUtc);
    if(Number.isFinite(start)){
      const id=JSON.stringify(["submicro","ownerSubmicroW3Nov9Research",
        w3.version,w3.anchors,w3.levels.map(l=>[l.key,l.price])]);
      const previous=previousWavelength?.degrees?.submicro?.ownerSubmicroW3Nov9Research;
      const same=previous?.version===w3.version &&
        previous.anchors?.w1Low===w3.anchors.w1Low &&
        previous.anchors?.w1High===w3.anchors.w1High &&
        previous.anchors?.w2Low===w3.anchors.w2Low &&
        previous.anchors?.w2LowAtUtc===w3.anchors.w2LowAtUtc;
      const past=disk[id]||{},observed=[];
      const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
      const quote=finite(currentPrice);
      const prior=same?finite(previousWavelength?.currentPrice):null;
      if(now>=start && quote!==null)observed.push({
        high:prior===null?quote:Math.max(quote,prior),
        source:"ES_CURRENT_PRICE",time:new Date(now).toISOString(),verified:false,
      });
      for(const bar of Array.isArray(bars10m)?bars10m:[]){
        const t=Number(bar?.time),low=finite(bar?.low),high=finite(bar?.high);
        if(!Number.isSafeInteger(t)||t<=0||low===null||high===null||low>high||
           t*1000<start||t*1000+600000>now)continue;
        observed.push({high,source:"ES_10M_COMPLETED_OHLC",
          time:new Date(t*1000).toISOString(),
          verified:w3.priceBasisReconciliation==="VERIFIED"});
      }
      w3.levels=w3.levels.map(level=>{
        const old=past[level.key]||(same?previous.levels?.find(l=>
          l.key===level.key && l.price===level.price):null);
        const keep=old?.status==="TOUCHED"&&old.price===level.price;
        const hit=keep?null:observed.find(o=>o.high>=level.price);
        const source=keep?old.touchEvidenceType:hit?.source;
        const evidence=keep?old.touchEvidence:hit?{
          verified:hit.verified,
          evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"?
            "COMPLETED_CANDLE_BASIS_PENDING":"ES_SNAPSHOT_OBSERVATION",
          modelPriceBasisVerified:w3.priceBasisReconciliation==="VERIFIED",
        }:null;
        return {...level,status:keep||hit?"TOUCHED":"WATCH",
          touchEvidenceAvailable:Boolean(keep||hit),
          touchEvidenceType:source||null,
          touchedAt:keep?old.touchedAt||null:hit?.time||null,
          touchEvidence:evidence||null};
      });
      disk[id]=Object.fromEntries(w3.levels.filter(l=>l.status==="TOUCHED")
        .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
          touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
          touchEvidence:l.touchEvidence}]));
    }
  }
  // Separate Nov 9 degree-corrected Micro (blue) and Submicro (black)
  // research touch journals. Do not inherit earlier Submicro-blue touches.
  for(const [degree,modelKey,version] of [
    ["micro","ownerMicroW3Nov9ReclassifiedResearch","engine22.ownerMicroW3Nov9ReclassifiedResearch.v1"],
    ["submicro","ownerSubmicroW3Nov9InternalResearch","engine22.ownerSubmicroW3Nov9InternalResearch.v1"],
  ]){
    const model=root.degrees?.[degree]?.[modelKey];
    if(model?.version!==version||model.selectionStatus!=="RESEARCH_ONLY"||
       !Array.isArray(model.levels))continue;
    const start=Date.parse(model.anchors?.w2LowAtUtc);
    if(!Number.isFinite(start))continue;
    const id=JSON.stringify([degree,modelKey,version,model.anchors,
      model.levels.map(l=>[l.key,l.price])]);
    const priorModel=previousWavelength?.degrees?.[degree]?.[modelKey];
    const same=priorModel?.version===version &&
      priorModel.anchors?.w1Low===model.anchors.w1Low &&
      priorModel.anchors?.w1High===model.anchors.w1High &&
      priorModel.anchors?.w2Low===model.anchors.w2Low &&
      priorModel.anchors?.w2LowAtUtc===model.anchors.w2LowAtUtc;
    const touched=disk[id]||{},observed=[];
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const current=finite(currentPrice);
    const previous=same?finite(previousWavelength?.currentPrice):null;
    if(now>=start&&current!==null)observed.push({
      high:previous===null?current:Math.max(current,previous),
      source:"ES_CURRENT_PRICE",time:new Date(now).toISOString(),verified:false,
    });
    for(const bar of Array.isArray(bars10m)?bars10m:[]){
      const t=Number(bar?.time),lo=finite(bar?.low),hi=finite(bar?.high);
      if(!Number.isSafeInteger(t)||t<=0||lo===null||hi===null||hi<lo||
         t*1000<start||t*1000+600000>now)continue;
      observed.push({high:hi,source:"ES_10M_COMPLETED_OHLC",
        time:new Date(t*1000).toISOString(),
        verified:model.priceBasisReconciliation==="VERIFIED"});
    }
    model.levels=model.levels.map(level=>{
      const prior=touched[level.key]||(same?priorModel.levels?.find(l=>
        l.key===level.key && l.price===level.price):null);
      const keep=prior?.status==="TOUCHED"&&prior.price===level.price;
      const hit=keep?null:observed.find(o=>o.high>=level.price);
      const evidence=keep?prior.touchEvidence:hit?{
        verified:hit.verified,
        evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"?
          "COMPLETED_CANDLE_BASIS_PENDING":"ES_SNAPSHOT_OBSERVATION",
        modelPriceBasisVerified:model.priceBasisReconciliation==="VERIFIED",
      }:null;
      return {...level,status:keep||hit?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(keep||hit),
        touchEvidenceType:keep?prior.touchEvidenceType:(hit?.source||null),
        touchedAt:keep?(prior.touchedAt||null):(hit?.time||null),
        touchEvidence:evidence||null};
    });
    disk[id]=Object.fromEntries(model.levels.filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
        touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
        touchEvidence:l.touchEvidence}]));
  }
  // Owner Nov 9 Minor W2-complete research W3 extensions. Use upward prices
  // only AFTER the owner W2 ending low; preserve old Minor W2 touches.
  const minorW3=root.degrees?.minor?.ownerMinorW3Nov9Research;
  if(minorW3?.version==="engine22.minorW3Nov9Research.v1" &&
     minorW3.selectionStatus==="RESEARCH_ONLY" && Array.isArray(minorW3.levels)){
    const start=Date.parse(minorW3.anchors?.w2EndingAtUtc);
    if(Number.isFinite(start)){
      const id=JSON.stringify(["minor","ownerMinorW3Nov9Research",
        minorW3.version,minorW3.anchors,minorW3.levels.map(l=>[l.key,l.price])]);
      const previous=previousWavelength?.degrees?.minor?.ownerMinorW3Nov9Research;
      const same=previous?.version===minorW3.version &&
        previous.anchors?.w1Low===minorW3.anchors.w1Low &&
        previous.anchors?.w1High===minorW3.anchors.w1High &&
        previous.anchors?.w2EndingLow===minorW3.anchors.w2EndingLow;
      const past=disk[id]||{},observed=[];
      const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
      const quote=finite(currentPrice);
      const prevPrice=same?finite(previousWavelength?.currentPrice):null;
      if(now>=start && quote!==null)
        observed.push({high:prevPrice===null?quote:Math.max(quote,prevPrice),
          source:"ES_CURRENT_PRICE",time:new Date(now).toISOString(),verified:false});
      for(const bar of Array.isArray(bars10m)?bars10m:[]){
        const t=Number(bar?.time),low=finite(bar?.low),high=finite(bar?.high);
        if(!Number.isSafeInteger(t)||t<=0||low===null||high===null||low>high||
           t*1000<start||t*1000+600000>now)continue;
        observed.push({high,source:"ES_10M_COMPLETED_OHLC",
          time:new Date(t*1000).toISOString(),
          verified:minorW3.priceBasisReconciliation==="VERIFIED"});
      }
      minorW3.levels=minorW3.levels.map(level=>{
        const old=past[level.key]||(same?previous.levels?.find(l=>
          l.key===level.key && l.price===level.price):null);
        const keep=old?.status==="TOUCHED"&&old.price===level.price;
        const hit=keep?null:observed.find(o=>o.high>=level.price);
        const source=keep?old.touchEvidenceType:hit?.source;
        const evidence=keep?old.touchEvidence:hit?{
          verified:hit.verified,
          evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"?
            "COMPLETED_CANDLE_BASIS_PENDING":"ES_SNAPSHOT_OBSERVATION",
          modelPriceBasisVerified:minorW3.priceBasisReconciliation==="VERIFIED",
        }:null;
        return {...level,status:keep||hit?"TOUCHED":"WATCH",
          touchEvidenceAvailable:Boolean(keep||hit),
          touchEvidenceType:source||null,
          touchedAt:keep?old.touchedAt||null:hit?.time||null,
          touchEvidence:evidence||null};
      });
      disk[id]=Object.fromEntries(minorW3.levels.filter(l=>l.status==="TOUCHED")
        .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
          touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
          touchEvidence:l.touchEvidence}]));
    }
  }
  // LOCKED OWNER REQUEST (Nov 10): current Micro W5 and Submicro W2
  // Fibonacci WATCH levels turn TOUCHED (green in Strategies) when ES reaches
  // them AFTER their distinct starting pivots (Micro W4 low / Submicro W1 high). The two models
  // have independent durable touch histories; no older W3/C observations or
  // pre-origin candles can make a new level green.
  for(const [degree,modelKey,field,method] of [
    ["micro","ownerMicroW3Nov9ReclassifiedResearch","w5UpExtensionLevels","MICRO_W5"],
    ["submicro","ownerSubmicroW3Nov9InternalResearch","w2DownRetracementLevels","SUBMICRO_W2"],
  ]){
    const model=root.degrees?.[degree]?.[modelKey];
    if(model?.selectionStatus!=="RESEARCH_ONLY"||!Array.isArray(model?.[field]))continue;
    const start=Date.parse(degree==="micro"
      ?model.anchors?.w4LowAtUtc:model.anchors?.newW1HighAtUtc);
    if(!Number.isFinite(start)||!model[field].length)continue;
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const id=JSON.stringify([degree,method,model.version,
      degree==="micro"?model.anchors?.w4Low:model.anchors?.newW1High,
      degree==="micro"?model.anchors?.w4LowAtUtc:model.anchors?.newW1HighAtUtc,
      model[field].map(l=>[l.key,l.price])]);
    const old=previousWavelength?.degrees?.[degree]?.[modelKey];
    const same=old?.version===model.version &&
      old.anchors?.[degree==="micro"?"w4Low":"newW1High"]===
        model.anchors?.[degree==="micro"?"w4Low":"newW1High"] &&
      old.anchors?.[degree==="micro"?"w4LowAtUtc":"newW1HighAtUtc"]===
        model.anchors?.[degree==="micro"?"w4LowAtUtc":"newW1HighAtUtc"];
    const observed=[];
    const quote=finite(currentPrice);
    const previous=same?finite(previousWavelength?.currentPrice):null;
    if(now>=start&&quote!==null)observed.push({
      high:previous===null?quote:Math.max(quote,previous),
      low:previous===null?quote:Math.min(quote,previous),
      time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE",verified:false,
    });
    // Only completely closed 10m candles starting on/after the relevant
    // owner pivot, never historical candles from the prior wave.
    for(const b of Array.isArray(bars10m)?bars10m:[]){
      const raw=b?.time??b?.timestamp??b?.t;
      const parsed=typeof raw==="string"&&!/^\d+$/.test(raw)?Date.parse(raw):Number(raw);
      const t=Number.isFinite(parsed)?(parsed<1e11?parsed*1000:parsed):NaN;
      const low=finite(Number(b?.low??b?.l));
      const high=finite(Number(b?.high??b?.h));
      if(!Number.isFinite(t)||t<start||t+600000>now||
         low===null||high===null||high<low)continue;
      observed.push({high,low,time:new Date(t).toISOString(),
        source:"ES_10M_COMPLETED_OHLC",
        verified:model.priceBasisReconciliation==="VERIFIED"});
    }
    const past=disk[id]||{};
    model[field]=model[field].map(level=>{
      const prior=past[level.key]?.price===level.price?past[level.key]:
        same?old?.[field]?.find(x=>x.key===level.key&&x.price===level.price&&x.status==="TOUCHED"):null;
      const retained=prior?.status==="TOUCHED";
      const hit=retained?null:observed.find(o=>
        degree==="micro"?o.high>=level.price:o.low<=level.price);
      const source=retained?prior.touchEvidenceType:(hit?.source||null);
      return {...level,status:retained||hit?"TOUCHED":"WATCH",
        provisional:true,touchEvidenceAvailable:Boolean(retained||hit),
        touchEvidenceType:source||null,
        touchedAt:retained?prior.touchedAt||null:(hit?.time||null),
        touchEvidence:retained?prior.touchEvidence||null:hit?{
          verified:hit.verified,
          evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"
            ?"COMPLETED_CANDLE_BASIS_PENDING":"ES_SNAPSHOT_OBSERVATION",
          modelPriceBasisVerified:model.priceBasisReconciliation==="VERIFIED",
        }:null};
    });
    disk[id]=Object.fromEntries(model[field].filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
        touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
        touchEvidence:l.touchEvidence}]));
  }
  // Nov 16 owner Subminute ABC C-down: only observations after the
  // Nov 15 B-high event can turn new C Fibonacci WATCH levels green.
  // Independent journal ID: never inherit old Subminute C/W1 touch history.
  const subminuteABC=root.degrees?.subminute?.ownerSubminuteAbcDownNov16Research;
  if(subminuteABC?.version==="engine22.ownerSubminuteAbcDownNov16Research.v1" &&
      subminuteABC.selectionStatus==="RESEARCH_ONLY" &&
      Array.isArray(subminuteABC.levels)){
    const start=Date.parse(subminuteABC.anchors?.bHighAtUtc);
    if(Number.isFinite(start)){
      const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
      const id=JSON.stringify(["subminute","ownerSubminuteAbcDownNov16Research",
        subminuteABC.version,subminuteABC.anchors?.aHigh,
        subminuteABC.anchors?.aLow,subminuteABC.anchors?.bHigh,
        subminuteABC.anchors?.bHighAtUtc,
        subminuteABC.levels.map(l=>[l.key,l.price])]);
      const old=disk[id]||{};
      const priorModel=previousWavelength?.degrees?.subminute?.ownerSubminuteAbcDownNov16Research;
      const same=priorModel?.version===subminuteABC.version &&
        priorModel.anchors?.bHigh===subminuteABC.anchors.bHigh &&
        priorModel.anchors?.bHighAtUtc===subminuteABC.anchors.bHighAtUtc &&
        priorModel.anchors?.aHigh===subminuteABC.anchors.aHigh &&
        priorModel.anchors?.aLow===subminuteABC.anchors.aLow;
      const quote=finite(currentPrice);
      const previous=same?finite(previousWavelength?.currentPrice):null;
      const observed=[];
      if(now>=start&&quote!==null)
        observed.push({low:previous===null?quote:Math.min(previous,quote),
          time:new Date(now).toISOString(),source:"ES_CURRENT_PRICE",verified:false});
      for(const bar of Array.isArray(bars10m)?bars10m:[]){
        const raw=bar?.time??bar?.timestamp??bar?.t;
        const parsed=typeof raw==="string"&&!/^\\d+$/.test(raw)?Date.parse(raw):Number(raw);
        const at=Number.isFinite(parsed)?(parsed<1e11?parsed*1000:parsed):NaN;
        const low=finite(Number(bar?.low??bar?.l)),high=finite(Number(bar?.high??bar?.h));
        if(!Number.isFinite(at)||at<start||at+600000>now ||
           low===null||high===null||low>high)continue;
        observed.push({low,time:new Date(at).toISOString(),
          source:"ES_10M_COMPLETED_OHLC",
          verified:subminuteABC.priceBasisReconciliation==="VERIFIED"});
      }
      subminuteABC.levels=subminuteABC.levels.map(l=>{
        const prior=old[l.key]?.price===l.price?old[l.key]:
          same?priorModel.levels?.find(x=>x.key===l.key&&x.price===l.price&&x.status==="TOUCHED"):null;
        const retained=prior?.status==="TOUCHED";
        const hit=retained?null:observed.find(o=>o.low<=l.price);
        const source=retained?(prior.touchEvidenceType||"PREVIOUS_SNAPSHOT"):(hit?.source||null);
        return {...l,status:retained||hit?"TOUCHED":"WATCH",
          provisional:true,touchEvidenceAvailable:Boolean(retained||hit),
          touchEvidenceType:source,touchedAt:retained?prior.touchedAt||null:hit?.time||null,
          touchEvidence:retained?prior.touchEvidence||null:hit?{
            verified:hit.verified,
            evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"?
              "COMPLETED_CANDLE_BASIS_PENDING":"ES_SNAPSHOT_OBSERVATION",
            modelPriceBasisVerified:subminuteABC.priceBasisReconciliation==="VERIFIED",
          }:null};
      });
      disk[id]=Object.fromEntries(subminuteABC.levels.filter(l=>l.status==="TOUCHED")
        .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
          touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
          touchEvidence:l.touchEvidence}]));
    }
  }
  // Current Micro C DOWN and Minute W2 DOWN: independent durable ES
  // touch evidence. Prior waves, old research models and pre-origin bars
  // never make these new Fibonacci levels green.
  for(const [degree,modelKey,startField,kind] of [
    ["micro","ownerMicroAbcDownNov16Research","bHighAtUtc","MICRO_C_DOWN_20261116"],
    ["minute","ownerMinuteW1FormingNov9Research","w1EndingHighAtUtc","MINUTE_W2_DOWN_20261111"],
  ]){
    const model=root.degrees?.[degree]?.[modelKey];
    if(model?.selectionStatus!=="RESEARCH_ONLY"||!Array.isArray(model.levels))continue;
    const start=Date.parse(model.anchors?.[startField]);
    if(!Number.isFinite(start))continue;
    const id=JSON.stringify([degree,kind,model.version,start,
      model.anchors?.[degree==="micro"?"aHigh":"w1StartReference"],
      model.anchors?.[degree==="micro"?"aLow":"w1EndingHigh"],
      model.anchors?.[degree==="micro"?"bHigh":"w1EndingHighAtUtc"],
      model.levels.map(l=>[l.key,l.price])]);
    const now=Number.isFinite(evaluationTimeMs)?evaluationTimeMs:Date.now();
    const oldModel=previousWavelength?.degrees?.[degree]?.[modelKey];
    const same=oldModel?.version===model.version &&
      oldModel.anchors?.[startField]===model.anchors?.[startField] &&
      JSON.stringify(oldModel.levels?.map(l=>[l.key,l.price]))===
        JSON.stringify(model.levels.map(l=>[l.key,l.price]));
    const oldQuote=same?finite(previousWavelength?.currentPrice):null;
    const quote=finite(currentPrice),observed=[];
    if(now>=start&&quote!==null)
      observed.push({low:oldQuote===null?quote:Math.min(quote,oldQuote),
        source:"ES_CURRENT_PRICE",time:new Date(now).toISOString(),verified:false});
    for(const bar of Array.isArray(bars10m)?bars10m:[]){
      const raw=bar?.time??bar?.timestamp??bar?.t;
      const parsed=typeof raw==="string"&&!/^\\d+$/.test(raw)?Date.parse(raw):Number(raw);
      const at=Number.isFinite(parsed)?(parsed<1e11?parsed*1000:parsed):NaN;
      const low=finite(Number(bar?.low??bar?.l)),high=finite(Number(bar?.high??bar?.h));
      if(!Number.isFinite(at)||at<start||at+600000>now||
        low===null||high===null||low>high)continue;
      observed.push({low,source:"ES_10M_COMPLETED_OHLC",
        time:new Date(at).toISOString(),
        verified:model.priceBasisReconciliation==="VERIFIED"});
    }
    const persisted=disk[id]||{};
    model.levels=model.levels.map(level=>{
      const prev=persisted[level.key]?.price===level.price?persisted[level.key]:
        same?oldModel.levels?.find(l=>l.key===level.key&&l.price===level.price&&l.status==="TOUCHED"):null;
      const retained=prev?.status==="TOUCHED";
      const hit=retained?null:observed.find(o=>o.low<=level.price);
      const source=retained?prev.touchEvidenceType:hit?.source||null;
      return {...level,status:retained||hit?"TOUCHED":"WATCH",
        touchEvidenceAvailable:Boolean(retained||hit),
        touchEvidenceType:source,touchedAt:retained?prev.touchedAt||null:hit?.time||null,
        touchEvidence:retained?prev.touchEvidence||null:hit?{
          verified:hit.verified,evidenceClass:hit.source==="ES_10M_COMPLETED_OHLC"?
            "COMPLETED_CANDLE_BASIS_PENDING":"ES_SNAPSHOT_OBSERVATION",
          modelPriceBasisVerified:model.priceBasisReconciliation==="VERIFIED",
        }:null};
    });
    disk[id]=Object.fromEntries(model.levels.filter(l=>l.status==="TOUCHED")
      .map(l=>[l.key,{key:l.key,price:l.price,status:l.status,
        touchEvidenceType:l.touchEvidenceType,touchedAt:l.touchedAt,
        touchEvidence:l.touchEvidence}]));
  }
  applyA8FibTouches(root,{previousWavelength,currentPrice,bars10m,evaluationTimeMs,disk});
  if(typeof storePath==="string"&&path.isAbsolute(storePath))store(storePath,disk);
  return root;
}
