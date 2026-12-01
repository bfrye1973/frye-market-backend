// Engine 22: owner Nov 29 lower-degree research (Micro + Submicro W2 DOWN developing;
// from the owner's 2026-12-01 decision on: W2 complete at 7223.50, W3 UP, A11 / issue #479).
// OWNER WORKING RESEARCH ONLY. Not a live feed, not a wave completion, not Engine 6 permission.
// Published only from the owner decision time forward (never backfilled into Replay).
// Anchor prices/times come from services/core/data/engine22/owner-anchors.json (Engine 22 Recorder);
// built-in fallback values are used if that file is missing or invalid.
import {getOwnerAnchors} from "../anchors/readOwnerAnchorsV1.js";
export const OWNER_NOV29_LOWER_DEGREE_SCHEMA = "engine22.ownerNov29LowerDegreeResearch.v1";
const RATIOS = [0.236, 0.382, 0.5, 0.618, 0.786, 1];
const tick = x => Math.round(x * 4) / 4;
const retracementSupport = (low, high) => RATIOS.map(ratio => ({
  key: "r" + String(Math.round(ratio * 1000)).padStart(4, "0"),
  ratio, label: ratio.toFixed(3), price: tick(high - (high - low) * ratio),
  status: "WATCH", provisional: true, touchEvidenceAvailable: false,
  touchEvidenceType: null, levelType: "W2_DOWN_RETRACEMENT_SUPPORT", notWaveEnding: true,
}));
const wave = ({ degree, parent, low, high, source }) => ({
  degree, activeWave: "W2", direction: "DOWN", stage: "W2_DOWN_DEVELOPING_NOT_COMPLETE",
  parentDegree: parent.degree, parentWave: parent.wave,
  w1: { low, high, length: tick(high.price - low.price) },
  fibMethod: "W2_DOWN_W1_HIGH_MINUS_W1_LENGTH_TIMES_RATIO",
  levels: retracementSupport(low.price, high.price),
  structuralReference: low.price,
  structuralReferenceLabel: degree === "micro" ? "Micro W1 origin" : "Submicro W1 origin",
  w2Low: null, completionConfirmed: false, source,
  noExecution: true, noPermissionCreated: true,
});
// W3 UP extension targets (owner 2026-12-01): W2 low + W1 length x ratio. Targets, not a W3 end.
const W3_RATIOS = [1, 1.272, 1.618];
const w3Targets = (w2, w1Length) => W3_RATIOS.map(ratio => ({
  key: "x" + String(Math.round(ratio * 1000)).padStart(4, "0"),
  ratio, label: ratio.toFixed(3), price: tick(w2 + w1Length * ratio),
  status: "WATCH", provisional: true, touchEvidenceAvailable: false,
  touchEvidenceType: null, levelType: "W3_UP_EXTENSION_TARGET", notWaveEnding: true,
}));
const W3_PARENT = { micro: { degree: "minor", wave: "W3" }, submicro: { degree: "micro", wave: "W3" } };
// The owner-confirmed W3 view replaces the W2 view only from the decision time (publishFromUtc)
// on, so Replay before it is unchanged. Returns the W2 DOWN view when no W2 low applies.
const withW2Complete = (w, w2Anchor, t) => {
  const from = Date.parse(w2Anchor?.publishFromUtc);
  if (!w2Anchor || !Number.isFinite(from) || t < from) return w;
  const label = w.degree === "micro" ? "Micro" : "Submicro";
  const ew = typeof w2Anchor.earlyWarningPrice === "number" ? w2Anchor.earlyWarningPrice : null;
  return {
    degree: w.degree, activeWave: "W3", direction: "UP", stage: "W3_UP_DEVELOPING",
    parentDegree: W3_PARENT[w.degree].degree, parentWave: W3_PARENT[w.degree].wave,
    w1: w.w1,
    w2Low: point(w2Anchor), w2CompletionConfirmed: true, w2CompletedOwnerDecisionDate: "2026-12-01",
    fibMethod: "W3_UP_W2_LOW_PLUS_W1_LENGTH_TIMES_RATIO",
    levels: w3Targets(w2Anchor.price, w.w1.length),
    structuralReference: w2Anchor.price,
    structuralReferenceLabel: `${label} W2 low (W3 count invalid below)`,
    earlyWarning: ew, earlyWarningLabel: ew === null ? null : "Owner early warning (W3 at risk below)",
    completionConfirmed: false, publishFromUtc: w2Anchor.publishFromUtc,
    supersedes: { stage: "W2_DOWN_DEVELOPING_NOT_COMPLETE", supersededCount: "submicro-micro-w2-expanded-flat" },
    source: w2Anchor.sourceId,
    noExecution: true, noPermissionCreated: true,
  };
};
const point = (a) => ({ price: a.price, dateAz: a.dateAz, timeAz: a.timeAz, ...(a.cardNote ? { note: a.cardNote } : {}) });
export function buildOwnerNov29LowerDegreeResearchV1({ symbol = "ES", evaluationTimeMs = null, ownerAnchors = null } = {}) {
  // Owner decision in chat, 2026-11-29 13:54 AZ (20:54Z): Submicro W2 not done; Micro W1 = 6982.75 -> 7340.50.
  const effectiveAtUtc = "2026-11-29T20:54:00Z";
  const t = Number(evaluationTimeMs);
  if (String(symbol).toUpperCase() !== "ES" || !Number.isFinite(t) || t < Date.parse(effectiveAtUtc)) return null;
  const anchors = ownerAnchors ?? getOwnerAnchors();
  const card = anchors.cardAnchors;
  return {
    schema: OWNER_NOV29_LOWER_DEGREE_SCHEMA,
    publicationType: "OWNER_WORKING_RESEARCH_ONLY",
    effectiveAtUtc, pointInTimeSourceVerified: false, priceBasisVerified: false,
    convention: "WICK_EXTREMES_ALL_DEGREES",
    anchorSource: anchors.source, anchorSourceErrors: anchors.errors,
    // Owner 2026-11-29: Micro W1 6982.75 (Minor W2 low) -> 7340.50.
    micro: withW2Complete(wave({
      degree: "micro", parent: { degree: "minor", wave: "W3" },
      low: point(card["micro.w1.low"]), high: point(card["micro.w1.high"]),
      source: card["micro.w1.low"].sourceId,
    }), card["micro.w2.low"], t),
    // Owner notes 2026-11-29: Submicro W1 7005.25 -> 7340.50.
    submicro: withW2Complete(wave({
      degree: "submicro", parent: { degree: "micro", wave: "W2" },
      low: point(card["submicro.w1.low"]), high: point(card["submicro.w1.high"]),
      source: card["submicro.w1.low"].sourceId,
    }), card["submicro.w2.low"], t),
    noExecution: true, noPermissionCreated: true, noWaveTransition: true, engine6ApprovalUnchanged: true,
  };
}
export default buildOwnerNov29LowerDegreeResearchV1;
