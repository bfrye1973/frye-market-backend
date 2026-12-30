// Owner-approved higher-degree research anchors. NOT a live price feed, current
// trade direction or a replacement for Engine22's authorized seven-degree selection.
// Published only from the latest owner-review point forward (never backfilled into Replay).
export const OWNER_WAVE_ROADMAP_SCHEMA="engine22.ownerWaveRoadmap.v1";
const ratiosRetracement=[0.236,0.382,0.5,0.618,0.786,1];
const ratiosExtension=[0.618,1,1.272,1.618,2,2.618];
const tick=x=>Math.round(x*4)/4;
const levels=(ratios,calc,type)=>ratios.map(ratio=>({
  key:(type==="UP_EXTENSION"?"e":"r")+String(Math.round(ratio*1000)).padStart(4,"0"),
  ratio,label:ratio.toFixed(3),price:tick(calc(ratio)),
  status:"WATCH",provisional:true,touchEvidenceAvailable:false,
  touchEvidenceType:null,levelType:type,notWaveEnding:true
}));
export const P4_END_1216_FROM_UTC="2026-12-16T15:25:00Z";
// Brian 12/30/2026 13:01 AZ: "wave 1 low 6895, wave 1 high 7440, wave 2 6923 then give me fibs for wave 3" / "this will be intermediate card".
// His numbers, as he gave them. He was told before he said it: 6895 is a December price and 6923 a March price. All in March prices wave 1 started at
// 6964.25, so wave 2 went about 42 points below it, and the locked wave 2 rule does not allow that. The card says so (countNote). The boxes move 4 points or less.
export const INTERMEDIATE_W3_1230={fromUtc:"2026-12-30T20:10:00Z",w1Low:6895,w1High:7440,w2Low:6923,
  // The ladder's 10-minute candles are December prices (ESZ6); the boxes are read against the chart's March prices.
  barsOffset:63.75,touched:[["e0618","2026-12-17T19:50:00.000Z"],["e1000","2026-12-24T14:30:00.000Z"]]};
function intermediateW3(){
  const c=INTERMEDIATE_W3_1230,size=c.w1High-c.w1Low;
  return {activeWave:"W3",direction:"UP",stage:"OWNER_W3_UP_20261230",parentDegree:"primary",parentWave:"W5",
    originLowCandidate:{price:c.w2Low,dateAz:"2026-12-15",timeAz:"18:40"},originStartUtc:"2026-12-16T01:40:00Z",priorCorrectionHigh:null,
    w1:{low:{price:c.w1Low,dateAz:"2026-11-20"},high:{price:c.w1High,dateAz:"2026-12-02"},length:size},w2Low:{price:c.w2Low,dateAz:"2026-12-15"},
    fibMethod:"W3_UP_W2_LOW_PLUS_W1_LENGTH_TIMES_RATIO",levels:levels(ratiosExtension,r=>c.w2Low+size*r,"UP_EXTENSION"),
    barsOffset:c.barsOffset,recordedTouches:c.touched,wrongIf:{price:c.w2Low,side:"BELOW",label:"Wrong if a 10m close below 6923.00 (the wave 2 low)"},
    countNote:"In March prices wave 1 started at 6964.25, so wave 2 went below it",ownerQuoteAz:"2026-12-30 13:01",firstW1EndHigh:c.w1High,completionConfirmed:false};
}
export function buildOwnerWaveRoadmapV1({symbol="ES",evaluationTimeMs=null}={}){
  // This timestamp is the original November 23 AZ owner review's GitHub evidence
  // (issue #378 creation). Never expose today's research in earlier Replay snapshots.
  const effectiveAtUtc="2026-11-24T06:10:31Z";
  const t=Number(evaluationTimeMs);
  if(String(symbol).toUpperCase()!=="ES"||!Number.isFinite(t)||
     t<Date.parse(effectiveAtUtc))return null;
  // Owner 12/16 08:25 AZ (decision primary4-end-candidate-20261216, one price frame = ESH7 / TradingView back-adjusted): Primary 4 =
  // A-B-C, A 7968.75 -> 6964.25, B 7502.00, C END CANDIDATE 6922.25 (12/15 18:40 AZ) = 0.58 x A (P7: the fuller C box 0.618 x A = 6881.25).
  const p4End=t>=Date.parse(P4_END_1216_FROM_UTC);
  const w1Low=2440,w1High=4806,w4Low=p4End?6922.25:6899,w3High=p4End?7968.75:7885;
  const w4At=p4End?{price:w4Low,dateAz:"2026-12-15",timeAz:"18:40",status:"END_CANDIDATE",
    label:"Primary 4 END CANDIDATE 6922.25 (C = 0.58 x A, under 0.618: the fuller C box is 6881.25); wrong if a 10m close below 6922.25"}:{price:w4Low,dateAz:"2026-11-20",timeAz:null};
  const w3At=p4End?{price:w3High,dateAz:"2026-10-14",timeAz:null,frame:"ESH7_BACK_ADJUSTED"}:{price:w3High,dateAz:"2026-10-07",timeAz:null};
  const primaryW1Length=w1High-w1Low;
  const precedingW4Length=w3High-w4Low;
  return {
    schema:OWNER_WAVE_ROADMAP_SCHEMA,
    publicationType:"OWNER_WORKING_RESEARCH_ONLY",
    effectiveAtUtc,
    observedAtUtc:null,pointInTimeSourceVerified:false,priceBasisVerified:false,
    source:"OWNER_SELECTED_PIVOTS_2026_11_23_AND_ISSUE_378",
    primary:{
      activeWave:"W5",direction:"UP",stage:"OWNER_WORKING_UNCONFIRMED",
      priorW3High:w3At,
      ownerMarkedW4Low:w4At,
      ...(p4End?{w4Abc:{a:{from:7968.75,to:6964.25,length:1004.5},b:7502,c:{from:7502,to:6922.25,length:579.75,ofA:0.58},
        fullerCBox:{ratio:0.618,price:6881.25},status:"END_CANDIDATE",wrongIf:"10m close below 6922.25"}}:{}),
      w1:{low:w1Low,high:w1High,length:primaryW1Length},
      fibMethod:"W5_UP_W4_LOW_PLUS_ORIGINAL_W1_LENGTH_TIMES_RATIO",
      levels:levels(ratiosExtension,r=>w4Low+primaryW1Length*r,"UP_EXTENSION")
    },
    intermediate:t>=Date.parse(INTERMEDIATE_W3_1230.fromUtc)?intermediateW3():{
      activeWave:"W1",direction:"UP",stage:"W1_UP_DEVELOPING_CANDIDATE",
      parentDegree:"primary",parentWave:"W5",
      originLowCandidate:{price:w4Low,dateAz:w4At.dateAz,timeAz:w4At.timeAz},
      ...(p4End?{originStartUtc:"2026-12-16T01:40:00Z",w1Status:"CANDIDATE_FROM_P4_END"}:{}),
      priorCorrectionHigh:{price:w3High,dateAz:w3At.dateAz,timeAz:null},
      fibMethod:"NEW_W1_PRIOR_CORRECTION_RETRACEMENT_REFERENCE",
      levels:levels(ratiosRetracement,r=>w4Low+precedingW4Length*r,"UP_PRIOR_CORRECTION_RETRACEMENT"),
      firstW1EndHigh:null,completionConfirmed:false
    },
    micro:{
      activeWave:"W1",direction:"UP",stage:"W1_UP_HIGH_CANDIDATE_UNCONFIRMED",
      parentContext:"LOWER_DEGREE_UP_SWING_INSIDE_PRIMARY_W5",
      observedReferenceHigh:{price:7313.25,dateAz:"2026-11-23",timeAz:null,verified:false},
      startingLow:null,endingHigh:null,completionConfirmed:false,
      alternatives:["W1_STILL_DEVELOPING","W2_DOWN_CORRECTIVE_STRUCTURE_STARTED"],
      levels:[],fibStatus:"WITHHELD_UNTIL_LOW_AND_CONFIRMED_HIGH_VALIDATED"
    },
    submicro:{direction:"NEUTRAL",stage:"CONSOLIDATION_UNRESOLVED",
      alternatives:["INTERNAL_W4","MICRO_W2_START"],levels:[]},
    noExecution:true,noPermissionCreated:true,noWaveTransition:true,
    engine6ApprovalUnchanged:true,historicalRevisionsPreserved:true
  };
}
