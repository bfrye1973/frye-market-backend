// Engine 22: owner Nov 29 lower-degree research (Micro + Submicro W2 DOWN developing).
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
    micro: wave({
      degree: "micro", parent: { degree: "minor", wave: "W3" },
      low: point(card["micro.w1.low"]), high: point(card["micro.w1.high"]),
      source: card["micro.w1.low"].sourceId,
    }),
    // Owner notes 2026-11-29: Submicro W1 7005.25 -> 7340.50.
    submicro: wave({
      degree: "submicro", parent: { degree: "micro", wave: "W2" },
      low: point(card["submicro.w1.low"]), high: point(card["submicro.w1.high"]),
      source: card["submicro.w1.low"].sourceId,
    }),
    noExecution: true, noPermissionCreated: true, noWaveTransition: true, engine6ApprovalUnchanged: true,
  };
}
export default buildOwnerNov29LowerDegreeResearchV1;
