// Engine 25 Cross Markets — research-only cohort evaluation.
// No live decisions, no IO, and no predictive probabilities asserted.
// Time windows identify intervals in which both instruments were eligible and
// their timestamped observations were actually comparable.
import {measureCrossMarketLeadLag,gradeHistoricalEsResponse} from "./crossMarketsReplayV1.js";

const validTime=x=>typeof x==="number"&&Number.isFinite(x);
const allowedFamily=e=>e?.type?.startsWith("SMI_")?"SMI":
  e?.type?.startsWith("SWING_")?"SWING":null;
function normalizeIntervals(intervals){
  if(!Array.isArray(intervals))throw Error("ELIGIBLE_INTERVALS_REQUIRED");
  const good=intervals.map(w=>({
    start:w?.start,end:w?.end,id:w?.id
  }));
  if(good.some(w=>!validTime(w.start)||!validTime(w.end)||w.end<=w.start||
      typeof w.id!=="string"||!w.id))throw Error("INVALID_ELIGIBLE_INTERVAL");
  good.sort((a,b)=>a.start-b.start);
  if(good.some((w,i)=>i>0&&w.start<good[i-1].end))throw Error("OVERLAPPING_ELIGIBLE_INTERVALS");
  return good;
}
function findInterval(t,intervals){
  // start-exclusive, end-inclusive: an event is available at the completed close.
  return intervals.find(w=>t>w.start&&t<=w.end)||null;
}
export function evaluateResearchCohort({symbol,leaderEvents=[],esEvents=[],esBars=[],
  eligibleIntervals=[],splitAtMs,embargoMs=8*3600000,
  nowMs,horizonMs=8*3600000,maximumLeadMs=6*3600000,
  minIndependentEpisodes=30,episodeSeparationMs=8*3600000}={}){
  if(!symbol||symbol==="ES"||!validTime(splitAtMs)||!validTime(nowMs)||
    !validTime(embargoMs)||embargoMs<0||!validTime(episodeSeparationMs)||
    episodeSeparationMs<0||!Number.isInteger(minIndependentEpisodes)||
    minIndependentEpisodes<1||!validTime(horizonMs)||horizonMs<=0||
    !validTime(maximumLeadMs)||maximumLeadMs<=0)throw Error("INVALID_RESEARCH_PARAMETERS");
  const windows=normalizeIntervals(eligibleIntervals);
  const clean=(events,expectedSymbol)=>events
    .filter(e=>e?.symbol===expectedSymbol&&validTime(e.knownAt)&&
      ["UP","DOWN"].includes(e.direction)&&allowedFamily(e))
    .map(e=>({...e,windowId:findInterval(e.knownAt,windows)?.id??null}))
    .filter(e=>e.windowId!==null&&e.knownAt<=nowMs)
    .sort((a,b)=>a.knownAt-b.knownAt||String(a.id).localeCompare(String(b.id)));
  const leader=clean(leaderEvents,symbol),es=clean(esEvents,"ES");
  const separate=(kind)=>{
    const before=kind==="TRAIN",start=before?-Infinity:splitAtMs+embargoMs;
    const end=before?splitAtMs-embargoMs:Infinity;
    return {leader:leader.filter(e=>e.knownAt>=start&&e.knownAt<end),
      es:es.filter(e=>e.knownAt>=start&&e.knownAt<end)};
  };
  const build=(label)=>{
    const subset=separate(label);
    // An event may only be matched to ES within the exact same overlapping
    // market window; never interpolate across a closed session or provider gap.
    const matched=windows.flatMap(w=>measureCrossMarketLeadLag({
      leaderEvents:subset.leader.filter(e=>e.windowId===w.id),
      esEvents:subset.es.filter(e=>e.windowId===w.id),
      maximumLeadMs,minimumLeadMs:1
    }).matched);
    // Decluster leader events before grading: 5 rapid signals from one
    // selloff are one episode, not 5 independent observations.
    const episodes=[];
    for(const e of subset.leader){
      const last=episodes.at(-1);
      if(!last||e.knownAt-last.knownAt>=episodeSeparationMs)
        episodes.push(e);
    }
    const grades=episodes.map(e=>{
      const window=windows.find(w=>w.id===e.windowId);
      // Never grade ES behavior past the boundary of this validated overlap.
      if(!window||e.knownAt+horizonMs>window.end||
        (label==="TRAIN"&&e.knownAt+horizonMs>=splitAtMs-embargoMs))return {
        eventId:e.id,status:"UNGRADABLE",reason:"HORIZON_CROSSES_MARKET_WINDOW"
      };
      const windowEsBars=esBars.filter(b=>validTime(b?.time)&&
        b.time>=window.start&&
        (validTime(b.endTime)?b.endTime:b.time+14400000)<=window.end);
      return gradeHistoricalEsResponse({
        leaderEvents:[e],esBars:windowEsBars,nowMs,horizonMs
      }).records[0];
    });
    const graded=grades.filter(x=>x?.status==="GRADED");
    const followed=graded.filter(x=>x.outcome==="DIRECTIONAL_FOLLOW_THROUGH").length;
    const opposed=graded.filter(x=>x.outcome==="OPPOSITE_DIRECTION").length;
    const inconclusive=graded.filter(x=>x.outcome==="INCONCLUSIVE").length;
    return {label,eligibleLeaderEvents:subset.leader.length,
      eligibleEsEvents:subset.es.length,matchedEventCount:matched.length,
      matched,independentEpisodeCount:episodes.length,
      gradedEpisodes:graded.length,ungradableEpisodes:grades.length-graded.length,
      directionalFollowThrough:followed,
      oppositeDirection:opposed,
      inconclusive,
      // Do not publish a percentage when there is insufficient independent
      // evidence. Even a passing percentage is descriptive, not predictive.
      observedFollowThroughPercent:graded.length>=minIndependentEpisodes
        ?100*followed/graded.length:null,
      evidence:"HISTORICAL_ONLY_NOT_VALIDATED_PREDICTION"};
  };
  return {schema:"engine25.crossMarkets.chronologicalResearch.v1",
    mode:"RESEARCH_ONLY",symbol,splitAtMs,embargoMs,horizonMs,
    eligibleIntervals:windows.length,
    train:build("TRAIN"),holdout:build("HOLDOUT"),
    warning:"Chronological partition is necessary but insufficient. Audit sessions, contract rolls, overlap, costs, drift and sample-selection bias.",
    noExecution:true,noPermissionCreated:true,noJournalWrite:true};
}
