// Engine22 read-only Strategy-card -> Engine2 anchor snapshot bridge.
// Sole source: Engine22's published currentWavelength models. NO wave calculations,
// no account/trading authority and no invented historic point-in-time approvals.
// An append-only revision journal is a separate release gate (backend PR #266).
import {createHash} from "node:crypto";
import {buildSelectedDegreeNodeModelsV1} from "./buildSelectedDegreeNodeModelsV1.js";
export const SCHEMA="engine22.workingWaveNodes.v1";
export const DEGREE_ORDER=Object.freeze([
  "primary","intermediate","minor","minute","subminute","micro","submicro",
]);
const sha=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const tick=x=>typeof x==="number"&&Number.isFinite(x)&&x>0&&
  Math.abs(x*4-Math.round(x*4))<1e-8;
const utc=s=>typeof s==="string"&&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s)&&
  Number.isFinite(Date.parse(s));
export function arizonaMarketTimeUtc(raw){
  if(typeof raw!=="string")return null;
  const m=/^(\d{4}-\d{2}-\d{2}) ([01]\d|2[0-3]):([0-5]\d) AZ$/.exec(raw);
  if(!m)return null;
  const d=new Date(m[1]+"T"+m[2]+":"+m[3]+":00-07:00");
  return Number.isFinite(d.getTime())?d.toISOString():null;
}
// Explicit Engine22 strategy model selections; no inference from nested objects.
// Old count identities remain present as research *alternatives*, not auto-promoted.
export const REVIEW_SOURCES=Object.freeze([
  Object.freeze({degree:"micro",key:"ownerMicroAbcDownNov16Research",display:true}),
  Object.freeze({degree:"micro",key:"ownerMicroW3Nov9ReclassifiedResearch",display:false}),
  Object.freeze({degree:"micro",key:"ownerMicroW2Nov6Research",display:false}),
  Object.freeze({degree:"submicro",key:"ownerSubmicroW3Nov9InternalResearch",display:true}),
  Object.freeze({degree:"submicro",key:"ownerSubmicroW3Nov9Research",display:false}),
  Object.freeze({degree:"minute",key:"ownerMinuteW1FormingNov9Research",display:true}),
  Object.freeze({degree:"subminute",key:"ownerSubminuteAbcDownNov16Research",display:true}),
]);
// These are observation labels, not a statement that a wave ended.
const FIELD_LABELS=Object.freeze([
  ["w1Low","W1 Low"],["w1High","W1 High"],["w2Low","W2 research anchor"],
  ["w3High","W3 ending high"],["w4Low","W4 ending low"],["aHigh","A starting high"],["aLow","A ending low"],["bHigh","B ending high"],["cLow","C ending low / W1 start"],["newW1High","W1 ending high"],["w1EndingHigh","W1 ending high"],
]);
function fromModel(root,rule){
  const model=root?.degrees?.[rule.degree]?.[rule.key];
  if(!model||model.selectionStatus!=="RESEARCH_ONLY"||
     model.degree!==rule.degree||typeof model.version!=="string"||
     !model.version||!model.anchors||typeof model.anchors!=="object")return null;
  const anchors=FIELD_LABELS.flatMap(([key,label])=>{
    const price=model.anchors[key];
    if(price==null)return [];
    // A bad price must not be rounded to make it look like an ES tick.
    if(!tick(price))return [];
    const local=arizonaMarketTimeUtc(model.anchors[key+"LocalTime"]);
    const given=model.anchors[key+"AtUtc"];
    // A disagreement between supplied local and UTC times is a hard block.
    const conflict=given!=null&&(!utc(given)||
      (local!==null&&Date.parse(local)!==Date.parse(given)));
    const marketAtUtc=conflict?null:(utc(given)?new Date(given).toISOString():local);
    const sourcePath="currentWavelength.degrees."+rule.degree+"."+rule.key;
    const nodeId="node-"+sha([rule.degree,model.version,key]).slice(0,24);
    const sourceRevision=sha([price,marketAtUtc,model.anchors[key+"LocalTime"]??null,given??null]);
    return [{
      nodeId,waveId:"wave-"+sha([rule.degree,model.version]).slice(0,24),
      countId:model.version,modelVersion:model.version,degree:rule.degree,
      sourcePath,anchorField:key,label,price,marketAtUtc,
      ownerArizonaTime:model.anchors[key+"LocalTime"]??null,
      sourceRevision,approvalStatus:"RESEARCH",lifecycle:"DEVELOPING",
      waveCompletionConfirmed:false,
      plotAllowed:false, // Official/point-in-time approval remains with Engine22.
      presentationAllowed:rule.display&&Boolean(marketAtUtc),
      sourceTimestampConflict:conflict,priceBasisStatus:model.priceBasisReconciliation??"UNVERIFIED",
      selectedForResearchDisplay:rule.display,
      noExecution:true,
    }];
  });
  // Preserve explicitly owner-corrected earlier source coordinates without
  // exposing them as CURRENT Strategies/Engine2 chart nodes.
  const prior=model.anchors.priorAnchorRevision;
  const historicalAnchors=[];
  if(prior&&prior.status==="SUPERSEDED_BY_OWNER_20261109_CORRECTION"&&
     tick(prior.w2Low)){
    const priorLocal=arizonaMarketTimeUtc(prior.w2LowLocalTime);
    const priorUtc=prior.w2LowAtUtc;
    const conflict=priorUtc!=null&&(!utc(priorUtc)||
      (priorLocal!==null&&Date.parse(priorLocal)!==Date.parse(priorUtc)));
    const marketAtUtc=conflict?null:(utc(priorUtc)?new Date(priorUtc).toISOString():priorLocal);
    historicalAnchors.push({
      nodeId:"node-"+sha([rule.degree,model.version,"w2Low","prior-owner-correction"]).slice(0,24),
      waveId:"wave-"+sha([rule.degree,model.version]).slice(0,24),
      countId:model.version,modelVersion:model.version,degree:rule.degree,
      sourcePath:"currentWavelength.degrees."+rule.degree+"."+rule.key,
      anchorField:"priorAnchorRevision.w2Low",
      label:"W2 superseded source anchor",price:prior.w2Low,marketAtUtc,
      ownerArizonaTime:prior.w2LowLocalTime??null,
      sourceRevision:sha([prior.w2Low,marketAtUtc,prior.w2LowLocalTime??null,priorUtc??null]),
      approvalStatus:"SUPERSEDED",lifecycle:"SUPERSEDED",
      waveCompletionConfirmed:false,plotAllowed:false,presentationAllowed:false,
      selectedForResearchDisplay:false,sourceTimestampConflict:conflict,
      priceBasisStatus:model.priceBasisReconciliation??"UNVERIFIED",
      noExecution:true,
    });
  }
  // Owner Nov 11 correction: retain the earlier Nov 10 W1 high as
  // superseded history only, never another current Engine2 chart marker.
  const previousW1=model.anchors.priorNewW1HighRevision;
  if(previousW1?.status==="SUPERSEDED_BY_OWNER_20261111_W1_FINAL_HIGH"&&
     tick(previousW1.price)){
    const local=arizonaMarketTimeUtc(previousW1.localTime);
    const given=previousW1.atUtc;
    const conflict=given!=null&&(!utc(given)||
      (local!==null&&Date.parse(local)!==Date.parse(given)));
    const marketAtUtc=conflict?null:(utc(given)?new Date(given).toISOString():local);
    historicalAnchors.push({
      nodeId:"node-"+sha([rule.degree,model.version,"newW1High","superseded-nov10"]).slice(0,24),
      waveId:"wave-"+sha([rule.degree,model.version]).slice(0,24),
      countId:model.version,modelVersion:model.version,degree:rule.degree,
      sourcePath:"currentWavelength.degrees."+rule.degree+"."+rule.key,
      anchorField:"priorNewW1HighRevision",label:"W1 superseded ending high",
      price:previousW1.price,marketAtUtc,
      ownerArizonaTime:previousW1.localTime??null,
      sourceRevision:sha([previousW1.price,marketAtUtc,previousW1.localTime??null,given??null]),
      approvalStatus:"SUPERSEDED",lifecycle:"SUPERSEDED",
      waveCompletionConfirmed:false,plotAllowed:false,presentationAllowed:false,
      selectedForResearchDisplay:false,sourceTimestampConflict:conflict,
      priceBasisStatus:model.priceBasisReconciliation??"UNVERIFIED",
      noExecution:true,
    });
  }
  return {
    degree:rule.degree,modelVersion:model.version,sourcePath:
      "currentWavelength.degrees."+rule.degree+"."+rule.key,
    scenarioStatus:"RESEARCH_ONLY",selectedForResearchDisplay:rule.display,
    modelFingerprint:sha([...historicalAnchors,...anchors].map(n=>[n.nodeId,n.sourceRevision])),
    historicalAnchors,anchors,
  };
}
// A11 (owner 2026-12-01, issue #479): while the Nov 29 lower-degree card shows an owner-confirmed
// W3 UP, the map shows that count's W1 low, W1 high and W2 low for Micro/Submicro (point in time:
// 17:54Z-18:31Z the 7223.50 count; from the owner degree mapping at 18:31Z Micro W1 6899 -> 7314.25,
// W2 6982.75 and Submicro W2 7223.50 inside Micro W3). A pivot without an owner time gets no node.
// The older Micro/Submicro research models stay as non-displayed history. Before 17:54Z nothing changes.
const NOV29_SCHEMA="engine22.ownerNov29LowerDegreeResearch.v1";
function azPoint(p){
  if(!p||!tick(p.price)||typeof p.dateAz!=="string"||typeof p.timeAz!=="string")return null;
  const m=/^(\d{1,2}):(\d{2})$/.exec(p.timeAz.trim());
  if(!m)return null;
  const raw=p.dateAz+" "+m[1].padStart(2,"0")+":"+m[2]+" AZ";
  const marketAtUtc=arizonaMarketTimeUtc(raw);
  return marketAtUtc?{price:p.price,marketAtUtc,ownerArizonaTime:raw}:null;
}
// E2 one price frame (owner 12/17 10:37 AZ: "submicro are still not lining up on chart"): a card the roll layer translated
// (contractRoll.status TRANSLATED) carries displayPrice = the bar contract (ESH7) price next to every stored (ESZ6) price. The chart
// draws on ESH7 candles, so its nodes and lines use displayPrice. Cards that were not translated are unchanged.
export function cardInBarFrameV1(card){
  if(!card||typeof card!=="object"||card.contractRoll?.status!=="TRANSLATED")return card;
  const walk=o=>Array.isArray(o)?o.map(walk):o&&typeof o==="object"?Object.fromEntries(Object.entries(o).map(([k,v])=>[k,walk(v)]).concat(
    typeof o.price==="number"&&typeof o.displayPrice==="number"&&Number.isFinite(o.displayPrice)?[["price",o.displayPrice],["sourcePrice",o.price]]:[])):o;
  return walk(card);
}
function nov29W3Model(currentWavelength,degree){
  const root=currentWavelength?.ownerNov29LowerDegree;
  const w=root?.schema===NOV29_SCHEMA&&root.noExecution===true?cardInBarFrameV1(root[degree]):null;
  if(!w||w.degree!==degree||w.noExecution!==true)return null;
  // Nested sequence (owner rule 12/01: 5 Submicro = 1 Micro): the new W1 origin inside the parent wave.
  const seq=w.sequenceOrigin&&["W1_UP_DEVELOPING","W1_DOWN_DEVELOPING"].includes(w.stage);
  // A14: a W4 DOWN card (owner W3 high) adds the W3 High node (own model version, from its publish time).
  const w4=w.stage==="W4_DOWN_DEVELOPING";
  // W5 UP (owner 12/02 20:49 AZ): a W5 card (owner W4 low) keeps the W4 points (from w4History) and adds W4 Low,
  // under its own model version, plus lines for W5 (targets, W3-high minimum, cap, kill line, floor).
  const w5=w.stage==="W5_UP_DEVELOPING"&&w.w4Low&&w.w4History?w:null;
  if(w5)return nov29W5Model(w,degree);
  // Owner degree recount 12/03 (from 22:44Z): a W5 end-zone card (owner W4 low as a point only) and a recount W3 card.
  if(w.stage==="W5_UP_END_ZONE"&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".w5EndZone");
  // Owner recount 12/06 (from 21:01Z): Micro ①-⑤ complete (= Minute (iii)); Submicro card = the Minute (iv) C leg and its targets.
  if(w.stage==="W5_COMPLETE_PARENT_W3_END"&&w.recountFromUtc&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".w5Complete");
  // Owner degree shift 12/07 (from 15:32Z): Minute (0) / (i) / (ii) A / B / C, Micro ①-⑤ = Minute (i), Submicro = the (ii) C ladder
  // (lines only), Minor 1 / 2 (Navigator default; owner may rename). Short labels (degree + wave) are made by the frontend from these.
  if(w.stage==="W5_COMPLETE_PARENT_W1_END"&&w.recountFromUtc&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".w5CompleteMinuteI");
  if(w.stage==="W2_DOWN_CANDIDATE"&&w.recountFromUtc&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".w2Candidate");
  if(w.stage==="PARENT_W2_C_TARGETS"&&w.recountFromUtc&&w.parentLegs&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".parentW2C");
  if(w.stage==="MINOR_1_2_DEGREE_SHIFT"&&w.recountFromUtc&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".minorShift");
  // Owner 12/08 06:12 AZ (from 13:12Z): Minute keeps its (0) / (i) / (ii) A / B nodes and adds (ii) C = end CANDIDATE. No new chart lines
  // (the (iii) targets and the Submicro 2 fibs are card-only until the owner approves a chart preview); the Submicro card has no map model.
  if(w.stage==="W3_UP_CANDIDATE_AFTER_W2_C_END"&&w.recountFromUtc&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".w3CandidateAfterIiC");
  // Owner chart request 12/06 15:36 AZ (with the 22:19Z floor fix, card field floorFix): Minute (0)-(iv) labels and the (iv) A / B / C
  // legs on the Minute degree; the Submicro C-targets card keeps only its lines (no leg nodes).
  if(w.stage==="W4_DOWN_END_CANDIDATE"&&w.floorFix&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".w4EndCandidate");
  if(w.stage==="PARENT_W4_C_TARGETS"&&w.recountFromUtc&&w.parentLegs&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".parentW4C");
  if(w.stage==="W3_UP_DEVELOPING"&&w.recountFromUtc&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".w3UpRecount");
  // Owner 12/03 16:19 AZ: wave 2 marked by its legs (A low, B high), C in progress.
  if(w.stage==="W2_DOWN_DEVELOPING_NOT_COMPLETE"&&w.recountFromUtc&&w.w2ALow&&Array.isArray(w.waves))return nov29RecountModel(w,degree,".w2Abc");
  if(w.stage!=="W3_UP_DEVELOPING"&&!seq&&!w4)return null;
  // A17 (owner 2026-12-02): once the owner marked W4 wave B and chose scenario 1 (A16 card, from the B
  // anchor's publishFromUtc), the map adds W4 (a) Low and W4 (b) High under its own model version, plus
  // horizontal lines for the active C leg (C targets, hard floor, flat-invalid). Earlier slices unchanged.
  const s1=w.scenarios?.w4AbcBuilding;
  const flat=w4&&w.scenarios?.ownerChosenScenario==="W4_ABC_BUILDING"&&w.w4BHigh&&w.w4FirstLow&&s1?.bOwner?s1:null;
  const pattern=flat?String(flat.pattern||w.w4Pattern||"FLAT").replace(/_/g," ").toLowerCase():null;
  const modelVersion=NOV29_SCHEMA+"."+degree+(seq?".sequence."+String(w.parentLabel||"").replace(/\s+/g,""):flat?".w4"+String(flat.pattern||"Flat").toLowerCase().replace(/(^|_)([a-z])/g,(m,a,b)=>b.toUpperCase()):w4?".w4Down":".w3Up");
  const sourcePath="currentWavelength.ownerNov29LowerDegree."+degree;
  // Published nodes stay inside the wave-history journal contract (review H2): waveCompletionConfirmed
  // is always false and lifecycle DEVELOPING. From the owner mapping slice on (parent fields come from
  // that slice) the W2 node is labeled "W2 Low", so the label never claims a completion flag (L4); the
  // 17:54Z-18:31Z slice keeps its original label (byte-identical to the reviewed #480 head).
  const mapped=typeof w.parentLabel==="string";
  const specs=seq
    ?[["sequenceOrigin","W1 origin (inside "+w.parentLabel+")",w.sequenceOrigin]]
    :[["w1Low","W1 Low",w.w1?.low],["w1High","W1 High",w.w1?.high],["w2Low",mapped?"W2 Low":"W2 Low (W2 complete)",w.w2Low],
      ...(w4?[["w3High","W3 High",w.w3High]]:[]),
      ...(flat?[["w4ALow","W4 (a) Low",w.w4FirstLow],
        ["w4BHigh","W4 (b) High"+(w.w4BHigh.priceToConfirm===true&&Number.isFinite(w.w4BHigh.ownerSaidPrice)?" (owner said "+w.w4BHigh.ownerSaidPrice+")":""),w.w4BHigh]]:[])];
  const anchors=specs
    .flatMap(([key,label,p])=>{
      const at=azPoint(p);
      if(!at)return [];
      return [{
        nodeId:"node-"+sha([degree,modelVersion,key]).slice(0,24),
        waveId:"wave-"+sha([degree,modelVersion]).slice(0,24),
        countId:modelVersion,modelVersion,degree,sourcePath,anchorField:key,label,
        price:at.price,marketAtUtc:at.marketAtUtc,ownerArizonaTime:at.ownerArizonaTime,
        sourceRevision:sha([at.price,at.marketAtUtc,at.ownerArizonaTime,w.source??null]),
        approvalStatus:"RESEARCH",lifecycle:"DEVELOPING",
        waveCompletionConfirmed:false,plotAllowed:false,presentationAllowed:true,
        sourceTimestampConflict:false,priceBasisStatus:"UNVERIFIED",
        selectedForResearchDisplay:true,noExecution:true,
      }];
    });
  if(!anchors.length)return null;
  const levelLines=flat?flatLevelLines(w,flat,pattern):[];
  return {degree,modelVersion,sourcePath,scenarioStatus:"RESEARCH_ONLY",
    selectedForResearchDisplay:true,ownerApprovedCount:true,
    modelFingerprint:sha(levelLines.length?[...anchors.map(n=>[n.nodeId,n.sourceRevision]),levelLines.map(l=>[l.key,l.price,l.status])]:anchors.map(n=>[n.nodeId,n.sourceRevision])),
    historicalAnchors:[],anchors,
    ...(levelLines.length?{displayLabel:"W4 "+pattern+" — C down",levelLines}:{})};
}
// Owner degree recount 12/03: nodes from the card's own wave marks (① ... / (1) ...), lines for the levels it publishes.
function nov29RecountModel(w,degree,suffix){
  const modelVersion=NOV29_SCHEMA+"."+degree+suffix;
  const sourcePath="currentWavelength.ownerNov29LowerDegree."+degree;
  const mk=n=>String(w.waves.find(x=>x?.wave===n)?.mark??("W"+n));
  const end=suffix===".w5EndZone",abc=suffix===".w2Abc",done=suffix===".w5Complete"||suffix===".w5CompleteMinuteI",pc=suffix===".parentW4C",m4=suffix===".w4EndCandidate";
  const m2=suffix===".w2Candidate",pc2=suffix===".parentW2C",mn=suffix===".minorShift",m3c=suffix===".w3CandidateAfterIiC";
  const pcLines=pc&&w.floorFix; // after the floor fix the (iv) legs are Minute nodes; Submicro shows lines only
  const pm=String(w.parentLabel??"").replace(/\s*C$/,"");
  // (0) = the owner-marked Primary W4 low 6899 (11/20, time ~12:00 AZ as used by the Intermediate touch window; date-only on the
  // anchor), so the label carries "time ~12:00".
  // (0): only with the owner's time (11/20 14:00 from 22:39Z); before that no node (no invented time; Sentinel #640 follow-up).
  const specs=m3c?[["w0Low","(0)",w.w1?.low],["w1High",mk(1),w.w1?.high],["w2ALow",mk(2)+" A",w.w2ALow],["w2BHigh",mk(2)+" B",w.w2BHigh],
      ["w2CLow",mk(2)+" C = "+mk(2)+" end (CANDIDATE)",w.w2CLow]]
    :m2?[["w0Low","(0)",w.w1?.low],["w1High",mk(1),w.w1?.high],["w2ALow",mk(2)+" A",w.w2ALow],["w2BHigh",mk(2)+" B",w.w2BHigh],
      ...(w.w2CLowSoFar?[["w2CLowSoFar",mk(2)+" C (low so far)",w.w2CLowSoFar]]:[])]
    :mn?w.waves.filter(x=>x?.to).map(x=>["minor"+x.wave,String(x.mark),x.to])
    :pc2?[]
    :m4?[...(w.w1?.low?.timeAz?[["w0Low","(0)",w.w1.low]]:[]),["w1High",mk(1),w.w1?.high],["w2Low",mk(2),w.w2Low],["w3High",mk(3),w.w3High],
      ["w4ALow",mk(4)+" A",w.w4ALow],["w4BHigh",mk(4)+" B",w.w4BHigh],["w4CLow",mk(4)+" C = "+mk(4)+" end (CANDIDATE)",w.w4CLow]]
    :pcLines?[]
    :pc?[["parentALow",pm+" A Low",w.parentLegs.aLow],["parentBHigh",pm+" B High",w.parentLegs.bHigh],["parentCLow",pm+" C Low (end candidate)",w.parentLegs.cLow]]
    :done?[["w1Low",mk(1)+" start",w.w1?.low],["w1High",mk(1)+" High",w.w1?.high],["w2Low",mk(2)+" Low",w.w2Low],["w3High",mk(3)+" High",w.w3High],
      ["w4Low",mk(4)+" Low",w.w4Low],["w5High",mk(5)+" High",w.w5High]]
    :abc?[["w1Low",mk(1)+" start",w.w1?.low],["w1High",mk(1)+" High",w.w1?.high],["w2ALow",mk(2)+" A Low",w.w2ALow],...(w.w2BHigh?[["w2BHigh",mk(2)+" B High",w.w2BHigh]]:[])]
    :[["w1Low",mk(1)+" start",w.w1?.low],["w1High",mk(1)+" High",w.w1?.high],["w2Low",mk(2)+" Low",w.w2Low],
    ...(end?[["w3High",mk(3)+" High",w.w3High],["w4Low",mk(4)+" Low",w.w4Low]]:[])];
  const anchors=specs.flatMap(([key,label,p])=>{
    const at=azPoint(p);
    if(!at)return [];
    return [{
      nodeId:"node-"+sha([degree,modelVersion,key]).slice(0,24),
      waveId:"wave-"+sha([degree,modelVersion]).slice(0,24),
      countId:modelVersion,modelVersion,degree,sourcePath,anchorField:key,label,
      price:at.price,marketAtUtc:at.marketAtUtc,ownerArizonaTime:at.ownerArizonaTime,
      sourceRevision:sha([at.price,at.marketAtUtc,at.ownerArizonaTime,w.source??null]),
      approvalStatus:"RESEARCH",lifecycle:"DEVELOPING",
      waveCompletionConfirmed:false,plotAllowed:false,presentationAllowed:true,
      sourceTimestampConflict:false,priceBasisStatus:"UNVERIFIED",
      selectedForResearchDisplay:true,noExecution:true,
    }];
  });
  if(!anchors.length&&!pcLines&&!pc2)return null;
  const lv=done||m4||m2||mn||m3c?[]:pc2?[
    ...(Array.isArray(w.levels)?w.levels:[]).filter(l=>tick(l?.price)).map(l=>({key:String(l.key),kind:"C_TARGET",label:pm+" C "+Number(l.ratio).toFixed(3)+(l.status==="TOUCHED"?" (passed)":l.next?" (next)":""),
      ratio:Number.isFinite(l.ratio)?l.ratio:null,price:l.price,status:l.status==="TOUCHED"?"TOUCHED":"WATCH"})),
    ...(tick(w.hardLimit?.price)?[{key:"parentHardLimit",kind:"HARD_LIMIT",label:pm+" hard limit "+Number(w.hardLimit.price).toFixed(2)+" (wave 2 never below the wave 1 start)",ratio:null,price:w.hardLimit.price,status:"WATCH"}]:[]),
    ...(tick(w.confirmRule?.price)?[{key:"parentConfirm",kind:"CONFIRM",label:pm+" confirm: 5 waves up + 10m close above "+Number(w.confirmRule.price).toFixed(2)+(w.confirmRule.status==="OWNER_APPROVED"?" (owner OK 12/07)":" (proposed, pending owner OK)"),ratio:null,price:w.confirmRule.price,status:"WATCH"}]:[])]
  :pc?[
    ...(Array.isArray(w.levels)?w.levels:[]).filter(l=>tick(l?.price)).map(l=>({key:String(l.key),kind:"C_TARGET",label:pm+" C "+Number(l.ratio).toFixed(3)+(l.hit?" (HIT)":""),
      ratio:Number.isFinite(l.ratio)?l.ratio:null,price:l.price,status:l.status==="TOUCHED"?"TOUCHED":"WATCH"})),
    ...(tick(w.killRule?.price)?[{key:"parentCKill",kind:"INVALIDATION",label:(w.killRule.alternateType==="COUNT_DEAD"?pm+" floor: 10m close below "+Number(w.killRule.price).toFixed(2)+" = count dead":pm+" end kill: 10m close below "+Number(w.killRule.price).toFixed(2)),ratio:null,price:w.killRule.price,status:"WATCH"}]:[]),
    ...(tick(w.confirmRule?.price)?[{key:"parentConfirm",kind:"CONFIRM",label:pm+" end confirms: 10m close above "+Number(w.confirmRule.price).toFixed(2),ratio:null,price:w.confirmRule.price,status:"WATCH"}]:[])]
  :abc?[
    ...(Array.isArray(w.levels)?w.levels:[]).filter(l=>tick(l?.price)).map(l=>({key:String(l.key),kind:"W2_RETRACEMENT",label:mk(2)+" retrace "+Number(l.ratio).toFixed(3)+(l.cConfirms?.label?" — "+l.cConfirms.label:""),
      ratio:Number.isFinite(l.ratio)?l.ratio:null,price:l.price,status:l.status==="TOUCHED"?"TOUCHED":"WATCH"})),
    // Owner standard 12/03 16:29 AZ: under the one-list standard the C targets are tags, not lines.
    ...(w.retraceStandard?[]:Array.isArray(w.cTargets?.levels)?w.cTargets.levels:[]).filter(l=>tick(l?.price)).map(l=>({key:String(l.key),kind:"C_TARGET",label:mk(2)+" C "+Number(l.ratio).toFixed(3),
      ratio:Number.isFinite(l.ratio)?l.ratio:null,price:l.price,status:l.status==="TOUCHED"?"TOUCHED":"WATCH"})),
    ...(Array.isArray(w.next?.levels)?w.next.levels:[]).filter(l=>tick(l?.price)).map(l=>({key:"n"+String(l.key),kind:"W3_EXTENSION_PROPOSED",
      label:mk(3)+" ext "+Number(l.ratio).toFixed(3)+" (from the proposed C low)"+(l.capFlag?" (above cap)":""),ratio:Number.isFinite(l.ratio)?l.ratio:null,price:l.price,status:"WATCH",...(l.capFlag?{capFlag:l.capFlag}:{})}))]
  :(Array.isArray(w.levels)?w.levels:[]).filter(l=>tick(l?.price)).map(l=>({
    key:String(l.key),kind:end?"W5_END_LEVEL":"W3_EXTENSION",
    label:(end?mk(5)+" end ":mk(3)+" ext ")+(Number.isFinite(l.ratio)?Number(l.ratio).toFixed(3):String(l.label??""))+(end?" x "+String(l.basisLabel??l.basis??""):"")+(l.capFlag?" ("+(l.aboveCap||l.aboveParentCap?"above cap":"cap")+")":""),
    ratio:Number.isFinite(l.ratio)?l.ratio:null,price:l.price,status:l.status==="TOUCHED"?"TOUCHED":"WATCH",...(l.capFlag?{capFlag:l.capFlag}:{})}));
  const cap=end?w.cap?.below:w.parentCap?.below,kill=w.killRule?.price,bound=end?w.endZone?.bound:null;
  const levelLines=[...lv,
    ...(tick(cap)?[{key:"w5Cap",kind:"CAP",label:end?mk(5)+" cap: shorter than "+mk(3)+" (below)":String(w.parentCap?.label??"Parent cap (below)"),ratio:null,price:cap,status:"WATCH"}]:[]),
    ...(end&&tick(bound?.low)?[{key:"endZoneLow",kind:"END_ZONE",label:String(bound.lowSource??"End zone low"),ratio:null,price:bound.low,status:"WATCH"}]:[]),
    ...(end&&tick(kill)?[{key:"w5Kill",kind:"INVALIDATION",label:mk(5)+" kill: 10m close below "+Number(kill).toFixed(2),ratio:null,price:kill,status:"WATCH"}]:[]),
    ...(abc&&tick(w.earlyWarning)?[{key:"w2EarlyWarning",kind:"EARLY_WARNING",label:mk(2)+" early warning: 10m close below "+Number(w.earlyWarning).toFixed(2),ratio:null,price:w.earlyWarning,status:"WATCH"}]:[]),
    ...(abc&&tick(kill)?[{key:"w2Kill",kind:"INVALIDATION",label:mk(2)+" kill: 10m close below "+Number(kill).toFixed(2)+" ("+mk(1)+" start)",ratio:null,price:kill,status:"WATCH"}]:[])]
    .map(l=>({...l,displayOnly:true,noExecution:true}));
  return {degree,modelVersion,sourcePath,scenarioStatus:"RESEARCH_ONLY",
    selectedForResearchDisplay:true,ownerApprovedCount:true,
    modelFingerprint:sha([...anchors.map(n=>[n.nodeId,n.sourceRevision]),levelLines.map(l=>[l.key,l.price,l.status])]),
    historicalAnchors:[],anchors,
    ...(levelLines.length?{displayLabel:String(w.headline??""),levelLines}:{})};
}
function nov29W5Model(w,degree){
  const h=w.w4History;
  const modelVersion=NOV29_SCHEMA+"."+degree+".w5Up";
  const sourcePath="currentWavelength.ownerNov29LowerDegree."+degree;
  const b=h.w4BHigh;
  const specs=[["w1Low","W1 Low",w.w1?.low],["w1High","W1 High",w.w1?.high],["w2Low","W2 Low",w.w2Low],["w3High","W3 High",w.w3High],
    ...(h.w4FirstLow?[["w4ALow","W4 (a) Low",h.w4FirstLow]]:[]),
    ...(b?[["w4BHigh","W4 (b) High"+(b.priceToConfirm===true&&Number.isFinite(b.ownerSaidPrice)?" (owner said "+b.ownerSaidPrice+")":""),b]]:[]),
    ["w4Low","W4 Low",w.w4Low]];
  const anchors=specs.flatMap(([key,label,p])=>{
    const at=azPoint(p);
    if(!at)return [];
    return [{
      nodeId:"node-"+sha([degree,modelVersion,key]).slice(0,24),
      waveId:"wave-"+sha([degree,modelVersion]).slice(0,24),
      countId:modelVersion,modelVersion,degree,sourcePath,anchorField:key,label,
      price:at.price,marketAtUtc:at.marketAtUtc,ownerArizonaTime:at.ownerArizonaTime,
      sourceRevision:sha([at.price,at.marketAtUtc,at.ownerArizonaTime,w.source??null]),
      approvalStatus:"RESEARCH",lifecycle:"DEVELOPING",
      waveCompletionConfirmed:false,plotAllowed:false,presentationAllowed:true,
      sourceTimestampConflict:false,priceBasisStatus:"UNVERIFIED",
      selectedForResearchDisplay:true,noExecution:true,
    }];
  });
  if(!anchors.length)return null;
  const levelLines=w5LevelLines(w);
  return {degree,modelVersion,sourcePath,scenarioStatus:"RESEARCH_ONLY",
    selectedForResearchDisplay:true,ownerApprovedCount:true,
    modelFingerprint:sha([...anchors.map(n=>[n.nodeId,n.sourceRevision]),levelLines.map(l=>[l.key,l.price,l.status])]),
    historicalAnchors:[],anchors,
    ...(levelLines.length?{displayLabel:"W5 up — targets",levelLines}:{})};
}
// W5 UP: display-only lines (never a node, never a trade level): W5 targets from the W4 low (status from the touch
// layer), the W3-high minimum (below = possible truncation), the cap (W5 shorter than W3), the kill line (10m close
// below the W4 low) and the floor of its alternate (W1 high).
function w5LevelLines(w){
  const t=(Array.isArray(w.levels)?w.levels:[]).filter(l=>tick(l?.price)).map(l=>({
    key:String(l.key),kind:"W5_TARGET",label:"W5 target "+(Number.isFinite(l.ratio)?Number(l.ratio).toFixed(3):String(l.label??""))+" x "+String(l.basisLabel??l.basis??""),
    ratio:Number.isFinite(l.ratio)?l.ratio:null,price:l.price,status:l.status==="TOUCHED"?"TOUCHED":"WATCH"}));
  const min=w.minimum?.above,cap=w.cap?.below,kill=w.killRule?.price,floor=w.hardFloor?.price;
  return [...t,
    ...(tick(min)?[{key:"w5Minimum",kind:"TRUNCATION_LINE",label:"W3 high: W5 must clear (below = possible truncation)",ratio:null,price:min,status:w.minimum?.status==="CLEARED"?"TOUCHED":"WATCH"}]:[]),
    ...(tick(cap)?[{key:"w5Cap",kind:"CAP",label:"W5 cap: shorter than W3 (below)",ratio:null,price:cap,status:"WATCH"}]:[]),
    ...(tick(kill)?[{key:"w5Kill",kind:"INVALIDATION",label:"W5 kill: 10m close below the W4 low",ratio:null,price:kill,status:"WATCH"}]:[]),
    ...(tick(floor)?[{key:"hardFloor",kind:"HARD_FLOOR",label:"Floor (W1 high): W4 C deeper must not close below",ratio:null,price:floor,status:"WATCH"}]:[]),
    ...innerRetraceLines(w)]
    .map(l=>({...l,displayOnly:true,noExecution:true}));
}
// Owner 12/03 12:20 AZ: W5 inner retrace lines (inner 2 / inner 4 levels, inner-4 hard limit, next inner targets).
// Display only; only when the card carries innerRetrace (earlier outputs unchanged).
function innerRetraceLines(w){
  const r=w.innerRetrace;
  if(!r||!Array.isArray(r.levels))return [];
  const n=r.innerWave;
  const st=l=>l.status==="BROKEN"?"BROKEN":l.status==="TOUCHED"?"TOUCHED":"WATCH";
  // Sentinel #562 L2: every line carries the pivot source; AUTO pivots say so in the label.
  const src=r.pivotSource==="OWNER"?"OWNER":"AUTO",tag=src==="AUTO"?" (AUTO)":"";
  return [...r.levels.filter(l=>tick(l?.price)).map(l=>({key:"ir"+n+String(l.key),kind:"INNER_RETRACE",label:"Inner "+n+" retrace "+Number(l.ratio).toFixed(3)+tag,
      ratio:Number.isFinite(l.ratio)?l.ratio:null,price:l.price,status:st(l),pivotSource:src})),
    ...(n===4&&tick(r.hardLimit?.price)?[{key:"ir4Limit",kind:"INNER_HARD_LIMIT",label:String(r.hardLimit.label??"Inner 4 hard limit")+tag,ratio:null,price:r.hardLimit.price,status:"WATCH",pivotSource:src}]:[]),
    ...(Array.isArray(r.nextTargets?.levels)?r.nextTargets.levels.filter(l=>tick(l?.price)).map(l=>({key:"it"+r.nextTargets.innerWave+String(l.key),kind:"INNER_TARGET",
      label:"Inner "+r.nextTargets.innerWave+" target "+Number(l.ratio).toFixed(3)+(l.provisional?" (provisional)":"")+tag,ratio:l.ratio,price:l.price,status:l.status==="TOUCHED"?"TOUCHED":"WATCH",pivotSource:src})):[])];
}
// A17: horizontal lines for the active C leg of an owner-chosen W4 flat (display only, never a node, never
// a trade level): C targets from the owner B, the hard floor (W1 high) and the flat-invalid line.
function flatLevelLines(w,s1,pattern){
  const name="W4 "+pattern+" — C down";
  const c=(Array.isArray(s1.cTargets?.levels)?s1.cTargets.levels:[]).filter(l=>tick(l?.price)).map(l=>({
    key:String(l.key),kind:"C_TARGET",label:name+" "+(Number.isFinite(l.ratio)?Number(l.ratio).toFixed(3):String(l.label??"")),
    ratio:Number.isFinite(l.ratio)?l.ratio:null,price:l.price,status:l.status==="TOUCHED"?"TOUCHED":"WATCH",
    ...(l.countBreakZone===true?{countBreakZone:true}:{})}));
  const floor=w.hardFloor?.price??s1.floor?.price;
  const inval=s1.bCeiling?.price;
  return [...c,
    ...(tick(floor)?[{key:"hardFloor",kind:"HARD_FLOOR",label:"Hard floor (W1 high): W4 must not close below",ratio:null,price:floor,status:"WATCH"}]:[]),
    ...(tick(inval)?[{key:"flatInvalid",kind:"INVALIDATION",label:"Flat invalid (1.618 x A): 10m close above",ratio:null,price:inval,status:"WATCH"}]:[])]
    .map(l=>({...l,displayOnly:true,noExecution:true}));
}
// A11 Part 2: a PROPOSED alternate (owner count broken on a closed bar) shows its W2 point on
// the map, labeled as needing owner confirmation. It never replaces the owner's count nodes.
function nov29ProposedModel(currentWavelength,degree){
  const root=currentWavelength?.ownerNov29LowerDegree;
  const w=root?.schema===NOV29_SCHEMA&&root.noExecution===true?root[degree]:null;
  const alt=w?.transitionState==="PROPOSED_PENDING_OWNER"?w.proposedAlternate:null;
  const nesting=alt?.kind==="NESTING";
  const w3End=alt?.kind==="W3_END";
  const at=azPoint(nesting?alt?.completedWave?.end:w3End?alt?.w3High:alt?.w2Low);
  if(!alt||!at||alt.noExecution!==true)return null;
  const modelVersion=NOV29_SCHEMA+"."+degree+".proposedAlternate";
  const sourcePath="currentWavelength.ownerNov29LowerDegree."+degree;
  const node={
    nodeId:"node-"+sha([degree,modelVersion,"w2Low",alt.transitionId]).slice(0,24),
    waveId:"wave-"+sha([degree,modelVersion,alt.transitionId]).slice(0,24),
    countId:alt.transitionId,modelVersion,degree,sourcePath,anchorField:nesting?"proposedAlternate.completedWave.end":w3End?"proposedAlternate.w3High":"proposedAlternate.w2Low",
    label:(nesting?alt.completedWave.wave+" end":w3End?"W3 High":"W2 Low")+" — ALTERNATE PROPOSED, needs owner confirm",
    price:at.price,marketAtUtc:at.marketAtUtc,ownerArizonaTime:at.ownerArizonaTime,
    sourceRevision:sha([at.price,at.marketAtUtc,alt.transitionId]),
    approvalStatus:"RESEARCH",lifecycle:"PROPOSED_PENDING_OWNER",transitionState:"PROPOSED_PENDING_OWNER",
    ownerConfirmRequired:true,waveCompletionConfirmed:false,plotAllowed:false,presentationAllowed:true,
    sourceTimestampConflict:false,priceBasisStatus:"UNVERIFIED",selectedForResearchDisplay:true,noExecution:true,
  };
  // scenarioStatus stays RESEARCH_ONLY (journal contract, H2); the proposal is in proposalStatus.
  return {degree,modelVersion,sourcePath,scenarioStatus:"RESEARCH_ONLY",proposalStatus:"PROPOSED_PENDING_OWNER",selectedForResearchDisplay:true,
    ownerApprovedCount:false,modelFingerprint:sha([[node.nodeId,node.sourceRevision]]),historicalAnchors:[],anchors:[node]};
}
export function buildEngine22WorkingWaveNodesV1({currentWavelength,degreeStates,symbol="ES"}={}){
  if(symbol!=="ES"||currentWavelength?.symbol!=="ES")
    return {schema:SCHEMA,available:false,reason:"ES_ONLY",readOnly:true,
      historicalAsOfSupported:false,noExecution:true};
  // Minute joins only with the owner's 12/06 (iv) card after the floor fix (earlier outputs unchanged).
  // Minor joins only with the owner's 12/07 degree shift (Minor 1 / 2); then the older Minor degree-state
  // nodes are hidden (kept as models, not displayed), as for Minute.
  const nov29Models=["micro","submicro","minute","minor"].map(d=>nov29W3Model(currentWavelength,d))
    .filter(m=>m&&(m.degree!=="minute"||m.modelVersion.endsWith(".w4EndCandidate")||m.modelVersion.endsWith(".w2Candidate")||m.modelVersion.endsWith(".w3CandidateAfterIiC"))
      &&(m.degree!=="minor"||m.modelVersion.endsWith(".minorShift")));
  const nov29Degrees=new Set(nov29Models.map(m=>m.degree));
  const models=[...REVIEW_SOURCES.map(r=>fromModel(currentWavelength,
      nov29Degrees.has(r.degree)?{...r,display:false}:r)).filter(Boolean),
    ...nov29Models,
    ...["micro","submicro"].map(d=>nov29ProposedModel(currentWavelength,d)).filter(Boolean),
    ...buildSelectedDegreeNodeModelsV1({currentWavelength,degreeStates})
      .map(m=>m.degree==="minor"&&nov29Degrees.has("minor")?{...m,selectedForResearchDisplay:false}:m)];
  const degrees=Object.fromEntries(DEGREE_ORDER.map(degree=>{
    const selected=models.filter(m=>m.degree===degree&&m.selectedForResearchDisplay);
    const nodes=selected.flatMap(m=>m.anchors);
    const sourceMarks=degreeStates?.[degree]?.marks??{};
    const dateOnlyMarkCount=["primary","intermediate","minor"].includes(degree)
      ?Object.values(sourceMarks).filter(mark=>mark&&typeof mark==="object"&&
          typeof mark.time==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(mark.time)&&
          typeof mark.price==="number").length:0;
    const coverageStatus=nodes.length
      ?"VALIDATED_RESEARCH_NODES"
      :dateOnlyMarkCount?"EXACT_EVENT_TIME_MISSING"
      :["minute","subminute"].includes(degree)?"NO_CURRENT_CHART_NODES_BY_OWNER":"NO_VALIDATED_CURRENT_NODES";
    const levelLines=selected.flatMap(m=>Array.isArray(m.levelLines)?m.levelLines:[]);
    return [degree,{
      degree,
      available:nodes.length>0,
      models:models.filter(m=>m.degree===degree),
      nodes,nodeCount:nodes.length,dateOnlyMarkCount,coverageStatus,
      // A17: active C-leg lines (only when published; otherwise the section is unchanged).
      ...(levelLines.length?{levelLines,levelLinesLabel:selected.find(m=>m.displayLabel)?.displayLabel??null}:{}),
    }];
  }));
  const fingerprint=sha(models.map(m=>[m.sourcePath,m.modelFingerprint]));
  return {schema:SCHEMA,authority:"ENGINE22",available:true,symbol:"ES",
    readOnly:true,historyRevision:null,historyAvailable:false,
    // Current selection may be unchanged while research anchors are corrected.
    // Use immutable content hash, not a timestamp or constant selectionRevision.
    fingerprint,degreeOrder:DEGREE_ORDER,degrees,
    historicalAsOfSupported:false,ownerCountPromotion:false,
    noExecution:true,noPermissionCreated:true,noWaveTransition:true};
}
