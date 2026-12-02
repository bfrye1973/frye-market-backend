// Engine 22: owner Nov 29 lower-degree research (Micro + Submicro W2 DOWN developing;
// from the owner's 2026-12-01 decision on: W2 complete at 7223.50, W3 UP, A11 / issue #479).
// OWNER WORKING RESEARCH ONLY. Not a live feed, not a wave completion, not Engine 6 permission.
// Published only from the owner decision time forward (never backfilled into Replay).
// Anchor prices/times come from services/core/data/engine22/owner-anchors.json (Engine 22 Recorder);
// built-in fallback values are used if that file is missing or invalid.
import {getOwnerAnchors} from "../anchors/readOwnerAnchorsV1.js";
import {buildMicroW2W3TransitionFibs} from "../microV2/buildMicroW2W3TransitionFibs.js";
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
// Ratios come from the W2-low anchor (Micro 1.0 / 1.618 / 2.618, owner mapping); default 1.0 / 1.272 / 1.618.
const W3_RATIOS = [1, 1.272, 1.618];
const w3Targets = (w2, w1Length, ratios = W3_RATIOS) => ratios.map(ratio => ({
  key: "x" + String(Math.round(ratio * 1000)).padStart(4, "0"),
  ratio, label: ratio.toFixed(3), price: tick(w2 + w1Length * ratio),
  status: "WATCH", provisional: true, touchEvidenceAvailable: false,
  touchEvidenceType: null, levelType: "W3_UP_EXTENSION_TARGET", notWaveEnding: true,
}));
const W3_PARENT = { micro: { degree: "minor", wave: "W3" }, submicro: { degree: "micro", wave: "W3" } };
// Parent from the anchor when the owner gave one (from parentFromUtc on); else the built-in parent.
const parentOf = (degree, a, t) => {
  const from = a?.parentFromUtc ? Date.parse(a.parentFromUtc) : -Infinity;
  if (!a || typeof a.parentLabel !== "string" || !(t >= from)) return { parentDegree: W3_PARENT[degree].degree, parentWave: W3_PARENT[degree].wave };
  return { parentDegree: a.parentDegree ?? null, parentWave: a.parentWave ?? null, parentLabel: a.parentLabel, parentConfirmed: a.parentConfirmed === true };
};
// The owner-confirmed W3 view replaces the W2 view only from the decision time (publishFromUtc)
// on, so Replay before it is unchanged. Returns the W2 DOWN view when no W2 low applies.
const withW2Complete = (w, w2Anchor, t) => {
  const from = Date.parse(w2Anchor?.publishFromUtc);
  if (!w2Anchor || !Number.isFinite(from) || t < from) return w;
  const label = w.degree === "micro" ? "Micro" : "Submicro";
  const ew = typeof w2Anchor.earlyWarningPrice === "number" ? w2Anchor.earlyWarningPrice : null;
  return {
    degree: w.degree, activeWave: "W3", direction: "UP", stage: "W3_UP_DEVELOPING",
    ...parentOf(w.degree, w2Anchor, t),
    w1: w.w1,
    w2Low: point(w2Anchor), w2CompletionConfirmed: true, w2CompletedOwnerDecisionDate: w2Anchor.decisionDate ?? null,
    fibMethod: "W3_UP_W2_LOW_PLUS_W1_LENGTH_TIMES_RATIO",
    levels: w3Targets(w2Anchor.price, w.w1.length, Array.isArray(w2Anchor.w3TargetRatios) ? w2Anchor.w3TargetRatios : W3_RATIOS),
    structuralReference: w2Anchor.price,
    structuralReferenceLabel: `${label} W2 low (W3 count invalid below)`,
    earlyWarning: ew, earlyWarningLabel: ew === null ? null : "Owner early warning (W3 at risk below)",
    completionConfirmed: false, publishFromUtc: w2Anchor.publishFromUtc,
    supersedes: { stage: "W2_DOWN_DEVELOPING_NOT_COMPLETE", supersededCount: w2Anchor.supersededCountId ?? null },
    source: w2Anchor.sourceId,
    noExecution: true, noPermissionCreated: true,
  };
};
// A12 (owner 2026-12-01, "Fib levels way off for intraday"): from DUAL_FIB_FROM_UTC on, a W3 UP
// card keeps BOTH maps of the established Engine 22 method (microV2/buildMicroW2W3TransitionFibs,
// reused as is, same ratio tables and Math.round(v/0.25)*0.25 for every degree):
//   1) W2 RETRACEMENT (LOCKED): W1 high - W1 length x 0.236 / 0.382 / 0.5 / 0.618 / 0.786
//   2) W3 EXTENSION (PROVISIONAL): W2 low + W1 length x 0.382 / 0.5 / 0.618 / 1 / 1.272 / 1.618 / 2
// The engine's own TOUCHED/WATCH guesses are dropped: the A8 touch layer marks touches from closed
// 10m bars (point in time). Earlier evaluations keep the previous single target list (byte-identical).
export const DUAL_FIB_FROM_UTC = "2026-12-01T21:30:00Z";
const strip = l => ({ key: l.key, ratio: Number(l.label), label: l.label, price: l.price, status: "WATCH", provisional: true,
  touchEvidenceAvailable: false, touchEvidenceType: null });
const withDualFibMaps = (w, t) => {
  if (w?.stage !== "W3_UP_DEVELOPING" || !(t >= Date.parse(DUAL_FIB_FROM_UTC))) return w;
  const origin = w.w1?.low?.price, w1High = w.w1?.high?.price, w2Low = w.w2Low?.price;
  const fibs = buildMicroW2W3TransitionFibs({
    canonicalState: { activeWave: "W3", countId: `ownerNov29.${w.degree}.w3`, origin: { price: origin },
      waves: { W1: { lockedAnchor: w1High }, W2: { lockedAnchor: w2Low, lifecycle: "COMPLETE" }, W3: { lifecycle: "DEVELOPING" } } },
  });
  if (!fibs.available) return w;
  return {
    ...w,
    fibMethod: "ENGINE22_MICRO_V2_DUAL_W2_W3_TRANSITION_FIBS",
    fibSource: fibs.version,
    levels: fibs.w3Up.levels.map(l => ({ ...strip(l), levelType: "W3_UP_EXTENSION_PROVISIONAL", notWaveEnding: true })),
    // M1: a locked retracement level at or above the owner W2 low was reached by W2 (owner anchor);
    // the touch layer marks it TOUCHED (OWNER_W2_LOW_ANCHOR) from the W2 low's publish time.
    retracementLevels: fibs.w2Down.levels.map(l => ({ ...strip(l), levelType: "W2_RETRACEMENT_LOCKED", notWaveEnding: true,
      ...(l.price >= w2Low ? { ownerAnchorTouch: { type: "OWNER_W2_LOW_ANCHOR", w2Low, dateAz: w.w2Low.dateAz ?? null,
        timeAz: w.w2Low.timeAz ?? null, visibleFromUtc: w.publishFromUtc } } : {}) })),
    fibMaps: { w2RetracementLocked: "retracementLevels", w3ExtensionProvisional: "levels", fromUtc: DUAL_FIB_FROM_UTC },
  };
};
// Nesting (owner rule 2026-12-01: five Submicro waves make one Micro wave; A11 Part 2). When an
// owner anchor submicro.sequence.origin is in force, Submicro restarts at W1 from the start of the
// Micro wave it subdivides (no targets until the owner marks the new W1 high). Not set in the live
// file yet.
const cap = x => String(x).charAt(0).toUpperCase() + String(x).slice(1);
const withSequence = (w, origin, t) => {
  const from = Date.parse(origin?.publishFromUtc);
  if (!origin || !Number.isFinite(from) || t < from) return w;
  const up = origin.direction !== "DOWN";
  const o = point(origin);
  const parentLabel = `${cap(origin.parentDegree)} ${origin.parentWave}`;
  return {
    degree: w.degree, activeWave: "W1", direction: origin.direction,
    stage: up ? "W1_UP_DEVELOPING" : "W1_DOWN_DEVELOPING",
    parentDegree: origin.parentDegree, parentWave: origin.parentWave, parentLabel, parentConfirmed: true,
    nestingRule: "FIVE_SUBMICRO_WAVES_MAKE_ONE_MICRO_WAVE",
    sequenceOrigin: o,
    w1: { low: up ? o : null, high: up ? null : o, length: null },
    fibMethod: null, levels: [], targetsPending: "OWNER_TO_MARK_W1_HIGH",
    structuralReference: origin.price,
    structuralReferenceLabel: `${cap(w.degree)} W1 origin (= ${parentLabel} start; count invalid ${up ? "below" : "above"})`,
    earlyWarning: null, earlyWarningLabel: null,
    completionConfirmed: false, publishFromUtc: origin.publishFromUtc, ownerDecisionDate: origin.decisionDate ?? null,
    history: { previousSequence: { stage: w.stage, w1: w.w1, w2Low: w.w2Low ?? null } },
    source: origin.sourceId, noExecution: true, noPermissionCreated: true,
  };
};
// A14 (owner 2026-12-01 ~17:00 AZ, again 20:34 AZ): an owner-marked W3 high (card role <degree>.w3.high)
// ends W3. From the anchor's publishFromUtc on, the card shows W4 DOWN developing:
//   - W4 retracement of W2 low -> W3 high (0.236 / 0.382 primary, 0.5 secondary, 0.618 reference) from the
//     established Engine 22 Fib engine (microV2/buildMicroW2W3TransitionFibs, its locked-retracement map of
//     the leg origin -> high, Math.round(v/0.25)*0.25), WATCH until the A8 layer marks closed-bar lows.
//   - Every level at or below the overlap line (the degree's W1 high) is tagged COUNT BREAK ZONE.
//   - Hard floor / structural reference = W1 high (a W4 close below it overlaps W1).
//   - The W3 map (extension + locked W2 retracement) is kept as collapsed history with its touches.
// Earlier evaluations are unchanged (byte-identical).
export const W4_STAGE = "W4_DOWN_DEVELOPING";
export const COUNT_BREAK_ZONE_LABEL = "BELOW W1 HIGH: COUNT BREAK ZONE";
export const W5_PROJECTION_PENDING_LABEL = "W5 projection after W4 low confirmed";
const W4_KEEP = ["r236", "r382", "r500", "r618"];
const W4_PRIORITY = { r236: "PRIMARY", r382: "PRIMARY", r500: "SECONDARY", r618: "REFERENCE" };
export function buildW4RetracementLevelsV1({ w2Low, w3High, overlapLine = null } = {}) {
  // The engine's locked-retracement map of a leg (high - length x ratio): here the W3 leg W2 low -> W3 high.
  const fibs = buildMicroW2W3TransitionFibs({
    canonicalState: { activeWave: "W3", countId: "ownerNov29.w4Retracement", origin: { price: w2Low },
      waves: { W1: { lockedAnchor: w3High }, W2: { lockedAnchor: w2Low, lifecycle: "COMPLETE" }, W3: { lifecycle: "DEVELOPING" } } },
  });
  if (!fibs.available) return null;
  return fibs.w2Down.levels.filter(l => W4_KEEP.includes(l.key)).map(l => ({
    ...strip(l), levelType: "W4_DOWN_RETRACEMENT_DEVELOPING", notWaveEnding: true, priority: W4_PRIORITY[l.key],
    ...(typeof overlapLine === "number" && l.price <= overlapLine ? { countBreakZone: true, zoneLabel: COUNT_BREAK_ZONE_LABEL } : {}),
  }));
}
const withW3Complete = (w, w3Anchor, t) => {
  const from = Date.parse(w3Anchor?.publishFromUtc);
  if (!w3Anchor || !Number.isFinite(from) || t < from || w?.stage !== "W3_UP_DEVELOPING" || !w.w2Low) return w;
  const w2 = w.w2Low.price, hi = w3Anchor.price, overlap = w.w1?.high?.price ?? null, w1Len = w.w1?.length ?? null;
  const levels = buildW4RetracementLevelsV1({ w2Low: w2, w3High: hi, overlapLine: overlap });
  if (!levels || !(hi > w2)) return w; // fail closed: keep the W3 view
  const len = tick(hi - w2);
  const md = typeof w3Anchor.dateAz === "string" ? `${w3Anchor.dateAz.slice(5, 7)}/${w3Anchor.dateAz.slice(8, 10)}` : "";
  const w5Cap = typeof w1Len === "number" && len < w1Len ? len : null;
  const { noExecution, noPermissionCreated, ...w3Card } = w;
  return {
    degree: w.degree, activeWave: "W4", direction: "DOWN", stage: W4_STAGE,
    headline: `${w.degree.toUpperCase()} W4 DOWN — W3 COMPLETE AT ${hi.toFixed(2)} (OWNER ${md})`,
    parentDegree: w.parentDegree ?? null, parentWave: w.parentWave ?? null,
    ...(w.parentLabel !== undefined ? { parentLabel: w.parentLabel, parentConfirmed: w.parentConfirmed === true } : {}),
    w1: w.w1,
    w2Low: w.w2Low, w2CompletionConfirmed: true,
    w3High: point(w3Anchor), w3CompletionConfirmed: true, w3CompletedOwnerDecisionDate: w3Anchor.decisionDate ?? null,
    w3: { origin: w2, high: hi, length: len, w1Length: w1Len },
    fibMethod: "W4_DOWN_W3_HIGH_MINUS_W3_LENGTH_TIMES_RATIO", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levels,
    fibMaps: { w4RetracementDeveloping: "levels", w3MapHistory: "w3History", fromUtc: w3Anchor.publishFromUtc },
    hardFloor: { price: overlap, label: "W1 high: W4 must not close below", rule: "W4_MUST_NOT_OVERLAP_W1" },
    structuralReference: overlap, structuralReferenceLabel: "W1 high: W4 must not close below",
    countBreakZone: { atOrBelow: overlap, label: COUNT_BREAK_ZONE_LABEL },
    earlyWarning: w.earlyWarning ?? null, earlyWarningLabel: typeof w.earlyWarning === "number" ? "Owner early warning: inside the normal W4 zone" : null,
    w5MaxLength: w5Cap,
    ruleNote: w5Cap === null ? null : `W5 must be shorter than ${len.toFixed(2)} because W3 may not be the shortest wave (W3 ${len.toFixed(2)} < W1 ${w1Len.toFixed(2)})`,
    next: { status: "AWAITING_OWNER_W4_LOW", label: W5_PROJECTION_PENDING_LABEL, levels: [] },
    w3History: { ...w3Card, collapsed: true, historyLabel: `W3 map (history): ${w2.toFixed(2)} -> ${hi.toFixed(2)}` },
    completionConfirmed: false, publishFromUtc: w3Anchor.publishFromUtc,
    supersedes: { stage: "W3_UP_DEVELOPING" },
    source: w3Anchor.sourceId,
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
  // Point in time: the anchors in force at the evaluation time (later owner decisions never show early).
  const card = typeof anchors.cardAnchorsAt === "function" ? anchors.cardAnchorsAt(t) : anchors.cardAnchors;
  return {
    schema: OWNER_NOV29_LOWER_DEGREE_SCHEMA,
    publicationType: "OWNER_WORKING_RESEARCH_ONLY",
    effectiveAtUtc, pointInTimeSourceVerified: false, priceBasisVerified: false,
    convention: "WICK_EXTREMES_ALL_DEGREES",
    anchorSource: anchors.source, anchorSourceErrors: anchors.errors,
    // Micro: until 18:31Z the 11/29 count (W1 6982.75 -> 7340.50); from the owner degree mapping
    // (12/01 18:31Z) W1 6899 -> 7314.25, W2 6982.75, W3 UP. Values come from cardAnchorsAt(t).
    micro: withW3Complete(withDualFibMaps(withW2Complete(wave({
      degree: "micro", parent: { degree: "minor", wave: "W3" },
      low: point(card["micro.w1.low"]), high: point(card["micro.w1.high"]),
      source: card["micro.w1.low"].sourceId,
    }), card["micro.w2.low"], t), t), card["micro.w3.high"], t),
    // Submicro W1 7005.25 -> 7340.50 (owner notes 11/29); W2 7223.50 from 17:54Z, inside Micro W3 from 18:31Z.
    // A14: Submicro W3 high 7428.25 from 2026-12-02T00:00Z -> W4 DOWN developing.
    submicro: withSequence(withW3Complete(withDualFibMaps(withW2Complete(wave({
      degree: "submicro", parent: { degree: "micro", wave: "W2" },
      low: point(card["submicro.w1.low"]), high: point(card["submicro.w1.high"]),
      source: card["submicro.w1.low"].sourceId,
    }), card["submicro.w2.low"], t), t), card["submicro.w3.high"], t), card["submicro.sequence.origin"], t),
    noExecution: true, noPermissionCreated: true, noWaveTransition: true, engine6ApprovalUnchanged: true,
  };
}
export default buildOwnerNov29LowerDegreeResearchV1;
