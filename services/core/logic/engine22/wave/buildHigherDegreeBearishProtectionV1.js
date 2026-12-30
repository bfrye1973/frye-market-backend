// Engine 22: owner-approved higher-degree bearish early-warning observation.
// Read-only: these levels are NOT Elliott structural invalidations or trade stops.
// Structural references come from services/core/data/engine22/owner-anchors.json
// (Engine 22 Recorder); built-in fallback values are used if that file is missing or invalid.
import {getOwnerAnchors} from "../anchors/readOwnerAnchorsV1.js";
import {P4_END_1216_FROM_UTC, INTERMEDIATE_W3_1230} from "./buildOwnerWaveRoadmapV1.js";
const THRESHOLD = 7200;
const DEEP_WARNING = 6800;
const timeMs = value => {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1e11 ? value * 1000 : value;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};
function completedCloses(bars, periodMs, evaluationMs) {
  if (!Array.isArray(bars) || !Number.isFinite(evaluationMs)) return [];
  const observed = new Map();
  for (const bar of bars) {
    const t = timeMs(bar?.time ?? bar?.timestamp ?? bar?.t);
    const close = Number(bar?.close ?? bar?.c);
    if (t === null || t > evaluationMs || !Number.isFinite(close) || close <= 0) continue;
    if (!(bar?.completed === true || bar?.isComplete === true || t + periodMs <= evaluationMs)) continue;
    observed.set(t, {time:t,close});
  }
  return [...observed.values()].sort((a,b)=>a.time-b.time);
}
function assess({degree,timeframe,periodMs,bars,evaluationMs,structuralReference,structuralReferenceLabel=null,structuralReferenceSource=null}) {
  const closed = completedCloses(bars,periodMs,evaluationMs);
  const latest = closed.at(-1) ?? null;
  const previous = closed.at(-2) ?? null;
  // Never infer healthy conditions from a missing or stale source.
  const maxAge = timeframe === "1d" ? 5 * 86400000 : 3 * 86400000; // ES weekend/holiday carry; never indefinite
  const fresh = Boolean(latest && evaluationMs - latest.time <= maxAge);
  const hasTwo = Boolean(previous && latest);
  let status = "UNCONFIRMED";
  if (fresh && latest) {
    if (latest.close < DEEP_WARNING) status = "HIGH_BEARISH_RISK";
    else if (latest.close < THRESHOLD && hasTwo && previous.close < THRESHOLD)
      status = degree === "primary" ? "MAJOR_BEARISH_RISK" : "BEARISH_RISK_CONFIRMED";
    else if (latest.close < THRESHOLD) status = "WARNING";
    else status = "BULLISH_STRUCTURE_ABOVE_WARNING";
  }
  return {
    degree,timeframe,warningLevel:THRESHOLD,deepRiskLevel:DEEP_WARNING,
    structuralReference,structuralReferenceLabel,structuralReferenceSource,structuralReferenceStatus:"OWNER_AGREED_REVIEW_ONLY_PIVOT_QUALIFICATION_PENDING",
    status,latestCompletedClose:latest?.close ?? null,previousCompletedClose:previous?.close ?? null,
    latestCompletedBarTime:latest?new Date(latest.time).toISOString():null,
    completedBarsAvailable:closed.length,sourceFresh:fresh,
    evidence:!latest?"NO_COMPLETED_BAR":!fresh?"STALE_COMPLETED_BAR":!hasTwo?"ONE_COMPLETED_BAR_ONLY":"COMPLETED_CANDLE_CLOSES",
    rule:degree==="primary"?"DAILY_CLOSE_BELOW_7200_THEN_TWO_CONSECUTIVE_DAILY_CLOSES":
      "4H_CLOSE_BELOW_7200_THEN_TWO_CONSECUTIVE_4H_CLOSES",
    warningOnly:true,structuralInvalidated:false,noExecution:true,noPermissionCreated:true,
  };
}
export function buildHigherDegreeBearishProtectionV1({symbol="ES",barsByTf={},evaluationTimeMs=null,ownerAnchors=null}={}) {
  const evaluationMs = timeMs(evaluationTimeMs);
  const available = String(symbol).toUpperCase()==="ES" && Number.isFinite(evaluationMs);
  const anchors = ownerAnchors ?? getOwnerAnchors();
  // Owner 2026-11-29: Intermediate W1 UP starts at the owner-marked Primary W4 low (2026-11-20), 6899.
  // Former reference 6407 (old Intermediate W2 low, 2026-03-30) is retained in history fixtures only.
  // Owner 12/16 08:25 AZ (decision primary4-end-candidate-20261216): Intermediate (1) origin = the Primary 4 end candidate 6922.25 (ESH7).
  const p4End = Number.isFinite(evaluationMs) && evaluationMs >= Date.parse(P4_END_1216_FROM_UTC);
  const intermediateRef = p4End ? {price: 6922.25, label: evaluationMs >= Date.parse(INTERMEDIATE_W3_1230.fromUtc) ? "Intermediate wave 2 low (12/15 18:40 AZ)" : "Intermediate (1) origin (Primary 4 end candidate 12/15 18:40 AZ)", sourceId: "OWNER_20261216_P4_END_CANDIDATE"}
    : anchors.cardAnchors["intermediate.structuralReference"];
  // Owner 2026-11-29: Primary structural reference = Primary W1 high (W4 may not overlap it), 4807.
  // Former 5182 (old W4 low 2025-04-09) retained in history fixtures only.
  const primaryRef = anchors.cardAnchors["primary.structuralReference"];
  const observations = available ? {
    intermediate:assess({degree:"intermediate",timeframe:"4h",periodMs:14400000,bars:barsByTf?.["4h"],evaluationMs,structuralReference:intermediateRef.price,
      structuralReferenceLabel:intermediateRef.label,structuralReferenceSource:intermediateRef.sourceId}),
    primary:assess({degree:"primary",timeframe:"1d",periodMs:86400000,bars:barsByTf?.["1d"],evaluationMs,structuralReference:primaryRef.price,
      structuralReferenceLabel:primaryRef.label,structuralReferenceSource:primaryRef.sourceId}),
  } : null;
  return {
    schema:"engine22.higherDegreeBearishProtection.v1",mode:"READ_ONLY",
    symbol:String(symbol).toUpperCase(),available,
    status:available?"OBSERVATION_ONLY":"UNAVAILABLE",
    threshold:THRESHOLD,deepRiskThreshold:DEEP_WARNING,
    degrees:observations,
    anchorSource:anchors.source,anchorSourceErrors:anchors.errors,
    noWaveCountMutation:true,noStructuralInvalidation:true,
    noExecution:true,noPermissionCreated:true,noSizingCreated:true,noJournalWrite:true,
  };
}
export default buildHigherDegreeBearishProtectionV1;
