// Engine 22: owner Nov 29 lower-degree research (Micro + Submicro W2 DOWN developing;
// from the owner's 2026-12-01 decision on: W2 complete at 7223.50, W3 UP, A11 / issue #479).
// OWNER WORKING RESEARCH ONLY. Not a live feed, not a wave completion, not Engine 6 permission.
// Published only from the owner decision time forward (never backfilled into Replay).
// Anchor prices/times come from services/core/data/engine22/owner-anchors.json (Engine 22 Recorder);
// built-in fallback values are used if that file is missing or invalid.
import {minuteIi1215FromUtcV1, microSubmicro1215FromUtcV1, submicroOwner1215bFromUtcV1, microOwner1216FromUtcV1, p4End1216FromUtcV1, submicro123Owner1216FromUtcV1, minuteIiSubmicroA1217FromUtcV1, submicroW5Up1218FromUtcV1, minuteIi1218FromUtcV1, minuteITied1219FromUtcV1, submicroADown1222FromUtcV1, minuteIEndSubmicroSix1222FromUtcV1, microIntradayRuler1222FromUtcV1, microBSubmicroAbc1222FromUtcV1, microCSubmicroA1222FromUtcV1, microBSubmicroC1223FromUtcV1, countLine7510_1224FromUtcV1, minute3Micro3Submicro5_1227FromUtcV1, submicroCMicroW4_1229FromUtcV1} from "../anchors/readOwnerAnchorsV1.js";
import {getOwnerAnchors, parseOwnerAnchorAzTimeV1, RECOUNT_UTC, W2_ABC_UTC, RECOUNT_1206_UTC, RECOUNT_1207_UTC, RECOUNT_1208_UTC, OWNER_INVALIDATION_1208_UTC, SUBMINUTE_ABC_1208_UTC, TRIANGLE_1209_UTC, SUBMICRO_TRIANGLE_ROLES, P14_1211_UTC, CARD_LADDER_SIX_BOX_FALLBACK_UTC, cardLadderSixBoxFromUtcV1, SUBMICRO_RED_A_ABC_FALLBACK_UTC, submicroRedAAbcFromUtcV1, MICRO_AB_1214_FALLBACK_UTC, microAb1214FromUtcV1, stopLineOff1214FromUtcV1} from "../anchors/readOwnerAnchorsV1.js";
import {SUBMICRO_P14_C_RETEST_STAGE, SUBMICRO_P14_POINTS_FAILED_STAGE, MINUTE_W2_END_P14_A_STAGE} from "./p14AbcAfterLowV1.js";
import {SUBMICRO_TRIANGLE_WAIT_STAGE, SUBMICRO_TRIANGLE_POINTS_FAILED_STAGE, SUBMINUTE_NO_COUNT_STAGE} from "./submicroTriangleWaitV1.js";
import {extensionTargetsV1, MINUTE_W3_CANDIDATE_STAGE, SUBMICRO_W2_IN_W3_STAGE, NEXT_TARGET_RATIOS, SUBMINUTE_W2_STAGE, SUBMICRO_SUPERSEDED_STAGE} from "./minuteIiiSubmicro2V1.js";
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
// A15 (owner 2026-12-02 04:51-04:55 AZ, issue #502 / #475 comment 7344508235): the owner confirmed the
// first W4 low (card role <degree>.w4.first.low) as a PRICE but left the wave label open between two
// scenarios shown at once. The engine never picks one; the owner decides.
//   1) W4_ABC_BUILDING: the low = W4 wave A. B-up = A low + A x 0.382 / 0.5 / 0.618 / 0.786 / 0.9
//      (A = W3 high - A low); 1.0 = the W3 high (B cannot exceed it; existing W3_EXTENDING kill rule).
//      After B tops (confirmed pivot, touch layer): C = B high - A x 0.618 / 1.0 / 1.272 / 1.618; C levels
//      at or below the W1 high are COUNT BREAK ZONE. The A14 W4 retracement map (`levels`) stays.
//   2) W4_COMPLETE_W5_UP: the low = W4 low. W5 = low + W3 x 0.382 / 0.5 / 0.618 and + W1 x 0.382 / 0.5;
//      cap: W5 shorter than W3 (levels at or above low + W3 dropped); minimum: above the W3 high
//      (truncation); W5 wave 2 must hold above the low.
// Rounding: Math.round(v / 0.25) * 0.25 (the engine's tick). The Fib engine's ratio tables have no 0.9,
// so these maps use the same formula and rounding directly. SCENARIO maps: never trade permission, not
// probabilities. Earlier evaluations (before publishFromUtc) are unchanged (byte-identical).
export const SCENARIO_LABEL = "SCENARIO — owner-confirmed point; research only, never trade permission, not a probability";
export const DUAL_SCENARIO_LABEL_STATUS = "DUAL_SCENARIO_OWNER_TO_DECIDE";
export const B_UP_RATIOS = [0.382, 0.5, 0.618, 0.786, 0.9];
export const C_DOWN_RATIOS = [0.618, 1, 1.272, 1.618];
export const W5_W3_RATIOS = [0.382, 0.5, 0.618];
export const W5_W1_RATIOS = [0.382, 0.5];
const rkey = (p, r) => p + String(Math.round(r * 1000)).padStart(4, "0");
const scenarioLevel = (key, ratio, price, levelType, extra = {}) => ({ key, ratio, label: ratio.toFixed(3), price, status: "WATCH",
  provisional: true, touchEvidenceAvailable: false, touchEvidenceType: null, levelType, notWaveEnding: true, scenarioOnly: true, ...extra });
// C targets after a confirmed B high (pure; the touch layer calls it once B is confirmed).
export function buildW4CTargetsV1({ bHigh, aLength, countBreakAtOrBelow = null, ratios = C_DOWN_RATIOS } = {}) {
  if (!(typeof bHigh === "number" && Number.isFinite(bHigh) && aLength > 0)) return [];
  return ratios.map(r => {
    const price = tick(bHigh - aLength * r);
    return scenarioLevel(rkey("c", r), r, price, "W4_C_DOWN_TARGET_FROM_B_HIGH",
      typeof countBreakAtOrBelow === "number" && price <= countBreakAtOrBelow ? { countBreakZone: true, zoneLabel: COUNT_BREAK_ZONE_LABEL } : {});
  });
}
export function buildW4DualScenarioV1({ w3High, w4Low, w3Length, w1Length, w1High } = {}) {
  if (![w3High, w4Low, w3Length, w1Length, w1High].every(x => typeof x === "number" && Number.isFinite(x))) return null;
  if (!(w4Low < w3High && w4Low > w1High && w3Length > 0 && w1Length > 0)) return null; // fail closed (hard rules)
  const a = tick(w3High - w4Low), cap = tick(w4Low + w3Length);
  const bUp = B_UP_RATIOS.map(r => scenarioLevel(rkey("b", r), r, tick(w4Low + a * r), "W4_B_UP_RETRACEMENT_OF_A"));
  const w5 = [...W5_W3_RATIOS.map(r => scenarioLevel(rkey("w3x", r), r, tick(w4Low + w3Length * r), "W5_UP_PROJECTION_W3_LENGTH", { basis: "W3" })),
    ...W5_W1_RATIOS.map(r => scenarioLevel(rkey("w1x", r), r, tick(w4Low + w1Length * r), "W5_UP_PROJECTION_W1_LENGTH", { basis: "W1" }))]
    .filter(l => l.price < cap && l.price > w3High);
  return { a, cap, bUp, w5 };
}
const withW4FirstLow = (w, lowAnchor, t) => {
  const from = Date.parse(lowAnchor?.publishFromUtc);
  if (!lowAnchor || !Number.isFinite(from) || t < from || w?.stage !== W4_STAGE || !w.w3High) return w;
  const hi = w.w3High.price, lo = lowAnchor.price, w1High = w.w1?.high?.price;
  const maps = buildW4DualScenarioV1({ w3High: hi, w4Low: lo, w3Length: w.w3?.length, w1Length: w.w1?.length, w1High });
  if (!maps) return w; // fail closed: keep the A14 W4 view
  const f = x => x.toFixed(2);
  const md = typeof lowAnchor.dateAz === "string" ? `${lowAnchor.dateAz.slice(5, 7)}/${lowAnchor.dateAz.slice(8, 10)}` : "";
  return {
    ...w,
    scenarioHeadline: `${w.degree.toUpperCase()} W4 — TWO SCENARIOS FROM ${f(lo)} (OWNER ${md}): W4 ABC BUILDING OR W4 DONE, W5 UP`,
    w4FirstLow: { ...point(lowAnchor), labelStatus: DUAL_SCENARIO_LABEL_STATUS, priceOwnerConfirmed: true, waveLabelOwnerChosen: null },
    next: { status: DUAL_SCENARIO_LABEL_STATUS, label: `Owner decides: W4 ABC building (C below ${f(lo)}) or W4 done (W5 up)`, levels: [] },
    scenarios: {
      label: SCENARIO_LABEL, labelStatus: DUAL_SCENARIO_LABEL_STATUS, ownerChosenScenario: null, fromUtc: lowAnchor.publishFromUtc,
      ownerPoint: { price: lo, dateAz: lowAnchor.dateAz, timeAz: lowAnchor.timeAz, label: `Owner-confirmed point ${f(lo)}` },
      decider: {
        status: "UNDECIDED", events: [],
        rules: [
          { id: "CLOSE_BELOW_W4_FIRST_LOW", price: lo, rule: `10m close below ${f(lo)} -> scenario 1 (C leg); scenario 2 broken (W5 wave 2 must hold above ${f(lo)})` },
          { id: "CLOSE_ABOVE_W3_HIGH", price: hi, rule: `10m close above ${f(hi)} -> scenario 1 broken (B cannot exceed the W3 high); scenario 2 truncation minimum met; W3_EXTENDING kill rule unchanged` },
          { id: "ABC_DOWN_HOLDS_ABOVE_LOW", price: lo, rule: `ABC down that holds above ${f(lo)} and turns up -> scenario 2 (owner decides)`, ownerDecides: true },
        ],
      },
      w4AbcBuilding: {
        scenario: "W4_ABC_BUILDING", order: 1, status: "OPEN", waveLabel: "W4 wave A low", label: `Scenario 1: W4 ABC still building (${f(lo)} = W4 wave A)`,
        waveA: { high: hi, low: lo, length: maps.a },
        fibMethod: "W4_B_UP_A_LOW_PLUS_A_LENGTH_TIMES_RATIO",
        bUpLevels: maps.bUp,
        bCeiling: { price: hi, ratio: 1, label: `1.000 = W3 high ${f(hi)}: B cannot exceed it`, rule: "B_CANNOT_EXCEED_W3_HIGH", killRule: "W3_EXTENDING" },
        bHigh: null,
        cTargets: { status: "AWAITING_B_HIGH", fibMethod: "W4_C_DOWN_B_HIGH_MINUS_A_LENGTH_TIMES_RATIO", ratios: C_DOWN_RATIOS, levels: [],
          label: "C targets after B tops (confirmed pivot on closed bars)" },
        floor: { price: w1High, label: `W1 high ${f(w1High)}: W4 must not close below (overlap)` },
        countBreakZone: { atOrBelow: w1High, label: COUNT_BREAK_ZONE_LABEL },
        retracementMapKept: "levels",
      },
      w4CompleteW5Up: {
        scenario: "W4_COMPLETE_W5_UP", order: 2, status: "OPEN", waveLabel: "W4 low", label: `Scenario 2: W4 complete at ${f(lo)}, W5 up`,
        w4Low: lo, fibMethod: "W5_UP_W4_LOW_PLUS_W3_OR_W1_LENGTH_TIMES_RATIO",
        w5Levels: maps.w5,
        cap: { below: maps.cap, label: `W5 shorter than W3 ${f(w.w3.length)}: below ${f(maps.cap)}`, rule: "W5_SHORTER_THAN_W3" },
        minimum: { above: hi, label: `W5 must exceed the W3 high ${f(hi)} (else truncation)`, rule: "W5_TRUNCATION_MINIMUM" },
        w5Wave2Floor: { price: lo, label: `W5 wave 2 must hold above ${f(lo)}` },
      },
      noExecution: true, noPermissionCreated: true, notProbabilities: true,
    },
  };
};
// A16 (owner 2026-12-02 10:20 AZ): the owner marks the W4 wave B high and chooses scenario 1, naming the
// pattern (expanded flat). From the anchor's publishFromUtc on: scenario 1 relabelled, scenario 2 NOT CHOSEN,
// B ceiling = the generic flat limit (1.618 x A above the A low; a zigzag keeps B below the A start), C-down
// Fibs from B (1.0 / 1.272 / 1.618 / 2.0 x A for a flat; same engine as the A15 C targets), confluence refs.
// Earlier evaluations are unchanged (byte-identical).
export const FLAT_C_DOWN_RATIOS = [1, 1.272, 1.618, 2];
export const W4_FLAT_LABEL = "W4 EXPANDED FLAT — C DOWN";
const PATTERN_NAME = { EXPANDED_FLAT: "EXPANDED FLAT", FLAT: "FLAT", ZIGZAG: "ZIGZAG" };
const withW4BHigh = (w, bAnchor, t) => {
  const from = Date.parse(bAnchor?.publishFromUtc);
  if (!bAnchor || !Number.isFinite(from) || t < from || !w?.scenarios?.w4AbcBuilding || !w.w4FirstLow) return w;
  const sc = w.scenarios, s1 = sc.w4AbcBuilding, s2 = sc.w4CompleteW5Up;
  const aStart = w.w3High.price, aLow = w.w4FirstLow.price, aLen = s1.waveA.length, b = bAnchor.price;
  const type = bAnchor.correctionType, flat = type === "FLAT" || type === "EXPANDED_FLAT";
  const f = x => x.toFixed(2);
  const flatMax = tick(aLow + aLen * 1.618);
  const floor = s1.floor?.price ?? w.w1?.high?.price ?? null;
  const cLevels = buildW4CTargetsV1({ bHigh: b, aLength: aLen, countBreakAtOrBelow: floor, ratios: flat ? FLAT_C_DOWN_RATIOS : C_DOWN_RATIOS })
    .map(l => ({ ...l, levelType: "W4_C_DOWN_FROM_OWNER_B_HIGH", scenarioOnly: false, ownerChosen: true }));
  if (!cLevels.length) return w;
  const md = typeof bAnchor.dateAz === "string" ? `${bAnchor.dateAz.slice(5, 7)}/${bAnchor.dateAz.slice(8, 10)}` : "";
  const name = PATTERN_NAME[type] ?? type;
  const label = `W4 ${name} — C DOWN`;
  // Confluence references (owner/manager list): nearest C level and distance for each.
  const refs = [
    ...(w.levels ?? []).filter(l => l.key === "r382").map(l => ({ price: l.price, label: "W4 0.382" })),
    ...(typeof w.earlyWarning === "number" ? [{ price: w.earlyWarning, label: "Owner early warning" }] : []),
    ...(Array.isArray(bAnchor.confluenceReferences) ? bAnchor.confluenceReferences.filter(r => !/W4 0\.382|early warning/i.test(r.label ?? "")) : []),
  ].filter(r => typeof r.price === "number");
  const confluence = refs.map(r => {
    const near = cLevels.reduce((m, l) => (!m || Math.abs(l.price - r.price) < Math.abs(m.price - r.price) ? l : m), null);
    return { price: r.price, label: r.label, ...(r.source ? { source: r.source } : {}), nearestC: { label: near.label, price: near.price }, distance: tick(Math.abs(near.price - r.price)) };
  });
  const pct = Math.round(((b - aLow) / aLen) * 100);
  return {
    ...w,
    headline: `${w.degree.toUpperCase()} W4 ${name} — C DOWN (OWNER ${md})`,
    scenarioHeadline: `${w.degree.toUpperCase()} W4 ${name} — C DOWN (OWNER ${md}): A ${f(aStart)} -> ${f(aLow)}, B ${f(b)}`,
    w4Pattern: type, w4ActiveSubwave: "C", w4CDown: true,
    w4BHigh: { ...point(bAnchor), percentOfA: pct, priceToConfirm: bAnchor.priceToConfirm === true, ownerSaidPrice: bAnchor.ownerSaidPrice ?? null },
    next: { status: "AWAITING_OWNER_C_LOW", label: "W5 projection after C low confirmed by owner", levels: [] },
    scenarios: {
      ...sc,
      labelStatus: "OWNER_CHOSE_SCENARIO_1", ownerChosenScenario: bAnchor.ownerChosenScenario ?? "W4_ABC_BUILDING", ownerChosenFromUtc: bAnchor.publishFromUtc,
      decider: {
        status: "OWNER_CHOSE_SCENARIO_1", events: [],
        rules: [
          { id: "CLOSE_ABOVE_FLAT_B_MAX", price: flat ? flatMax : aStart, rule: flat
            ? `10m close above ${f(flatMax)} (1.618 x A) -> flat invalid: W3 extending or W5 up, owner decides`
            : `10m close above ${f(aStart)} -> zigzag B above the A start: owner recounts` },
          { id: "CLOSE_BELOW_W1_HIGH", price: floor, rule: `10m close below ${f(floor)} -> W4 overlapped W1: count invalid (possible diagonal)` },
        ],
      },
      w4AbcBuilding: {
        ...s1, status: "OWNER_CHOSEN", label, pattern: type, waveLabel: "W4 wave B high",
        bOwner: { price: b, dateAz: bAnchor.dateAz, timeAz: bAnchor.timeAz, percentOfA: pct, priceToConfirm: bAnchor.priceToConfirm === true,
          ownerSaidPrice: bAnchor.ownerSaidPrice ?? null, label: `B ${f(b)} (${pct}% of A${bAnchor.ownerSaidPrice ? `; owner said ${bAnchor.ownerSaidPrice}` : ""})` },
        bCeiling: flat
          ? { price: flatMax, ratio: 1.618, label: `1.618 x A = ${f(flatMax)}: flat B limit (B may exceed the A start ${f(aStart)})`, rule: "FLAT_B_MAX_1618_OF_A", killRule: "FLAT_INVALID" }
          : s1.bCeiling,
        bHigh: { price: b, barStartUtc: null, rule: "OWNER_MARKED", locked: true, label: `B high ${f(b)} (owner)` },
        cTargets: { status: "C_DOWN_FROM_OWNER_B", fibMethod: "W4_C_DOWN_B_HIGH_MINUS_A_LENGTH_TIMES_RATIO", ratios: flat ? FLAT_C_DOWN_RATIOS : C_DOWN_RATIOS,
          levels: cLevels, label: `C down from B ${f(b)}: B - A ${f(aLen)} x ratio`, confluence },
      },
      w4CompleteW5Up: { ...s2, status: "NOT_CHOSEN", ownerDecision: "NOT_CHOSEN", label: `${s2.label} — NOT CHOSEN by the owner` },
    },
  };
};
// W5 UP (owner 2026-12-02 20:49 AZ; Engine 22 proposed "SUBMICRO W4 END PROPOSED 7375.50 — W5 UP" first): an
// owner-marked W4 low (card role <degree>.w4.low) ends the whole W4 correction. From the anchor's publishFromUtc on:
//   - stage W5_UP_DEVELOPING; the W4 card (expanded flat, C) is kept as collapsed history (w4History) with a summary
//     A / B / C (C as a multiple of A).
//   - W5 projections from the W4 low via the established Engine 22 Fib engine (microV2/buildMicroW2W3TransitionFibs,
//     its "projected from" map: W4 low + leg length x ratio, Math.round(v/0.25)*0.25), legs: W3, W1, W1 start -> W3 high.
//     Levels within 3.00 pts form a cluster. Levels at or above the cap are dropped (W5 shorter than W3).
//   - W5 minimum: clear the W3 high (below it = possible truncation, flagged); cap: W5 < W3 when W3 < W1.
//   - Kill rule (transition rules): 10m close below the W4 low -> W4 still extending (C deeper), floor = W1 high.
//   - Nesting: five waves of this degree make one wave of the parent (Submicro W5 complete = Micro W3 complete):
//     proposed to the owner only, never auto-confirmed.
// Earlier evaluations are unchanged (byte-identical).
export const W5_STAGE = "W5_UP_DEVELOPING";
export const W5_CLUSTER_POINTS = 3;
// Owner 12/02 (close-out 21:57 AZ): x W3 0.382 / 0.5 / 0.618 / 0.786, x W1 0.382 / 0.5, 0.382 x (W1 start -> W3 high).
export const W5_PROJECTIONS = Object.freeze([
  { basis: "W3", basisLabel: "W3", ratio: 0.382 }, { basis: "W3", basisLabel: "W3", ratio: 0.5 },
  { basis: "W3", basisLabel: "W3", ratio: 0.618 }, { basis: "W3", basisLabel: "W3", ratio: 0.786 },
  { basis: "W1", basisLabel: "W1", ratio: 0.382 }, { basis: "W1", basisLabel: "W1", ratio: 0.5 },
  { basis: "W1_START_TO_W3_HIGH", basisLabel: "W1 start -> W3 high", ratio: 0.382 },
]);
const BASIS_KEY = { W3: "w3", W1: "w1", W1_START_TO_W3_HIGH: "w13" };
export function buildW5ProjectionLevelsV1({ w4Low, lengths = {}, cap = null, projections = W5_PROJECTIONS } = {}) {
  if (!(typeof w4Low === "number" && Number.isFinite(w4Low) && w4Low > 0)) return null;
  const out = [];
  for (const p of projections) {
    const len = lengths[p.basis];
    if (!(typeof len === "number" && Number.isFinite(len) && len > 0)) return null;
    // Engine map "W2 low + W1 length x ratio" with the leg laid from the W4 low (origin = W4 low, W1 = W4 low + leg).
    const fibs = buildMicroW2W3TransitionFibs({
      canonicalState: { activeWave: "W3", countId: `ownerNov29.w5Projection.${p.basis}`, origin: { price: w4Low },
        waves: { W1: { lockedAnchor: w4Low + len }, W2: { lockedAnchor: w4Low, lifecycle: "COMPLETE" }, W3: { lifecycle: "DEVELOPING" } } },
    });
    if (!fibs.available) return null;
    const l = fibs.w3Up.levels.find(x => Number(x.label) === p.ratio);
    // The engine's extension table has no 0.786: same formula and rounding (Math.round(v/0.25)*0.25), as A15 did for 0.9.
    const price = l ? l.price : tick(w4Low + len * p.ratio);
    out.push({ key: BASIS_KEY[p.basis] + "e" + String(Math.round(p.ratio * 1000)).padStart(4, "0"), ratio: p.ratio, label: p.ratio.toFixed(3),
      price, basis: p.basis, basisLabel: p.basisLabel, basisLength: len, ...(l ? {} : { fibEngineRatio: false }), status: "WATCH", provisional: true,
      touchEvidenceAvailable: false, touchEvidenceType: null, levelType: "W5_UP_PROJECTION_FROM_W4_LOW", notWaveEnding: true });
  }
  return out.filter(l => !(typeof cap === "number" && l.price >= cap)).sort((a, b) => a.price - b.price || a.key.localeCompare(b.key));
}
// Clusters: consecutive levels (by price) within W5_CLUSTER_POINTS of each other.
export function w5TargetClustersV1(levels) {
  const ls = [...(levels ?? [])].sort((a, b) => a.price - b.price), groups = [];
  for (const l of ls) {
    const g = groups[groups.length - 1];
    if (g && l.price - g[g.length - 1].price <= W5_CLUSTER_POINTS + 1e-9) g.push(l); else groups.push([l]);
  }
  return groups.filter(g => g.length > 1).map(g => ({ prices: g.map(l => l.price), keys: g.map(l => l.key), low: g[0].price, high: g[g.length - 1].price,
    width: tick(g[g.length - 1].price - g[0].price), label: `W5 target cluster ${g.map(l => l.price.toFixed(2)).join(" / ")}` }));
}
const withW4Low = (w, lowAnchor, t) => {
  const from = Date.parse(lowAnchor?.publishFromUtc);
  if (!lowAnchor || !Number.isFinite(from) || t < from || w?.stage !== W4_STAGE || !w.w3High || !w.w4BHigh || !w.w4FirstLow) return w;
  const f = x => x.toFixed(2);
  const lo = lowAnchor.price, hi = w.w3High.price, b = w.w4BHigh.price, aLow = w.w4FirstLow.price, w1High = w.w1?.high?.price, w1Low = w.w1?.low?.price;
  const w3Len = w.w3?.length, w1Len = w.w1?.length;
  // Fail closed (hard rules): the low must sit below B and above the W1 high; W3 not the shortest. Owner-labelled DIAGONAL
  // (recount 12/03): W4 may overlap W1 but must stay above the W2 low.
  const diagonal = lowAnchor.waveStructure === "DIAGONAL";
  const w2LowPx = w.w2Low?.price;
  const noOverlap = typeof w1High === "number" && lo > w1High;
  const diagOk = diagonal && typeof w2LowPx === "number" && lo > w2LowPx;
  if (!(lo < b && (noOverlap || diagOk) && w3Len > 0 && w1Len > 0 && typeof w1Low === "number" && hi > w1Low)) return w;
  const kill = typeof lowAnchor.w5KillCloseBelow === "number" ? lowAnchor.w5KillCloseBelow : lo;
  const met = lowAnchor.w5MinimumMet && typeof lowAnchor.w5MinimumMet.high === "number" && lowAnchor.w5MinimumMet.high > hi ? lowAnchor.w5MinimumMet : null;
  const cap = w3Len < w1Len ? tick(lo + w3Len) : null;
  const levels = buildW5ProjectionLevelsV1({ w4Low: lo, lengths: { W3: w3Len, W1: w1Len, W1_START_TO_W3_HIGH: tick(hi - w1Low) }, cap });
  if (!levels || !levels.length) return w;
  const aLen = tick(hi - aLow), cLen = tick(b - lo), cRatio = Math.round((cLen / aLen) * 100) / 100;
  const md = typeof lowAnchor.dateAz === "string" ? `${lowAnchor.dateAz.slice(5, 7)}/${lowAnchor.dateAz.slice(8, 10)}` : "";
  const D = w.degree.toUpperCase();
  const pattern = w.w4Pattern ?? lowAnchor.correctionType ?? null;
  const patternName = PATTERN_NAME[pattern] ?? pattern ?? "CORRECTION";
  const parentLabel = typeof w.parentLabel === "string" ? w.parentLabel : null;
  const { noExecution, noPermissionCreated, ...w4Card } = w;
  return {
    degree: w.degree, activeWave: "W5", direction: "UP", stage: W5_STAGE,
    headline: `${D} W5 UP — W4 COMPLETE AT ${f(lo)} (OWNER ${md})${diagonal ? " — DIAGONAL" : ""}`,
    ...(diagonal ? { waveStructure: "DIAGONAL", diagonalNote: `Owner keeps the 5-wave label: DIAGONAL, W4 overlaps W1 (W1-overlap rule does not apply; W4 stays above the W2 low ${f(w2LowPx)})` } : {}),
    parentDegree: w.parentDegree ?? null, parentWave: w.parentWave ?? null,
    ...(w.parentLabel !== undefined ? { parentLabel: w.parentLabel, parentConfirmed: w.parentConfirmed === true } : {}),
    w1: w.w1,
    w2Low: w.w2Low, w2CompletionConfirmed: true,
    w3High: w.w3High, w3CompletionConfirmed: true, w3: w.w3,
    w4Low: { ...point(lowAnchor), ownerDecisionDate: lowAnchor.decisionDate ?? null }, w4CompletionConfirmed: true, w4CompletedOwnerDecisionDate: lowAnchor.decisionDate ?? null,
    w4: {
      pattern, collapsed: true,
      a: { start: hi, end: aLow, length: aLen },
      b: { price: b, percentOfA: w.w4BHigh.percentOfA ?? null, priceToConfirm: w.w4BHigh.priceToConfirm === true, ownerSaidPrice: w.w4BHigh.ownerSaidPrice ?? null },
      c: { start: b, end: lo, length: cLen, ratioOfA: cRatio },
      label: `W4 ${patternName.toLowerCase()} (history): A ${f(hi)} -> ${f(aLow)}, B ${f(b)}, C -> ${f(lo)} (${cRatio.toFixed(2)} x A)`,
    },
    fibMethod: "W5_UP_W4_LOW_PLUS_LEG_LENGTH_TIMES_RATIO", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levels,
    targetClusters: w5TargetClustersV1(levels),
    fibMaps: { w5ProjectionDeveloping: "levels", w4History: "w4History", fromUtc: lowAnchor.publishFromUtc },
    minimum: { above: hi, rule: "W5_TRUNCATION_MINIMUM", status: met ? "CLEARED" : "NOT_CLEARED",
      label: `W5 must clear the W3 high ${f(hi)}; below it = possible truncation`,
      ...(met ? { clearedBy: { source: "OWNER_RECORDED_FEED", high: met.high, highTimeAz: met.highTimeAz ?? null, close: met.close ?? null, closeTimeAz: met.closeTimeAz ?? null } } : {}) },
    truncationFlag: { flag: "POSSIBLE_TRUNCATION", active: !met, label: `W5 below the W3 high ${f(hi)}: possible truncation` },
    cap: cap === null ? null : { below: cap, rule: "W5_SHORTER_THAN_W3", status: "OK",
      label: `W5 shorter than W3 ${f(w3Len)}: below ${f(cap)} (W3 cannot be the shortest wave)` },
    w5MaxLength: cap === null ? null : w3Len,
    ruleNote: cap === null ? null : `W5 must be shorter than ${f(w3Len)} because W3 may not be the shortest wave (W3 ${f(w3Len)} < W1 ${f(w1Len)})`,
    killRule: { rule: `10m close below ${f(kill)}`, price: kill, alternate: diagonal ? "C still extending: no floor, owner recounts" : `W4 still extending (C deeper), floor ${f(w1High)}`,
      armedFromUtc: lowAnchor.publishFromUtc },
    hardFloor: diagonal ? null : { price: w1High, label: "W1 high: floor for the alternate (W4 C deeper must not close below)", rule: "W4_MUST_NOT_OVERLAP_W1" },
    structuralReference: kill, structuralReferenceLabel: kill === lo ? "W4 low: W5 count invalid on a 10m close below" : `Actual low ${f(kill)} (under the owner W4 low ${f(lo)}): W5 count invalid on a 10m close below`,
    earlyWarning: null, earlyWarningLabel: null,
    innerWaveRule: "W5 subdivides into 5 waves (inner 1-2-3-4-5 from closed 10m bars)",
    nesting: { rule: "FIVE_SUBMICRO_WAVES_MAKE_ONE_MICRO_WAVE", parentLabel, status: "WAITING_FOR_W5_END",
      label: `When ${D} W5 completes, ${parentLabel ?? "the parent wave"} is complete: proposed to the owner only, never auto-confirmed` },
    next: { status: "AWAITING_W5_END", label: `${D} W5 end -> ${parentLabel ?? "parent wave"} complete (owner confirms)`, levels: [] },
    w4History: { ...w4Card, collapsed: true, historyLabel: `W4 ${patternName.toLowerCase()} (history): ${f(hi)} -> ${f(lo)}` },
    completionConfirmed: false, publishFromUtc: lowAnchor.publishFromUtc,
    supersedes: { stage: W4_STAGE, rules: "W4 kill rules (overlap, flat invalid) replaced by the W5 kill rule at publish" },
    source: lowAnchor.sourceId,
    noExecution: true, noPermissionCreated: true,
  };
};
// W5 inner-wave owner anchors (owner 12/03 12:21 AZ): attached to a W5 card from each anchor's publishFromUtc on. The
// inner-retrace layer uses them before its own auto pivots (owner overrides AUTO). Earlier evaluations unchanged.
const W5_INNER_KEYS = [["inner1High", "w5.inner1.high"], ["inner2Low", "w5.inner2.low"], ["inner3High", "w5.inner3.high"]];
const withW5InnerAnchors = (w, card, t) => {
  if (w?.stage !== W5_STAGE || !card) return w;
  const out = {};
  for (const [k, role] of W5_INNER_KEYS) {
    const a = card[`${w.degree}.${role}`];
    const from = Date.parse(a?.publishFromUtc);
    if (a && Number.isFinite(from) && t >= from) out[k] = { ...point(a), source: "OWNER", anchorId: a.anchorId ?? null, publishFromUtc: a.publishFromUtc };
  }
  return Object.keys(out).length ? { ...w, innerOwnerAnchors: out } : w;
};
const point = (a) => ({ price: a.price, dateAz: a.dateAz, timeAz: a.timeAz, ...(a.cardNote ? { note: a.cardNote } : {}) });
// Owner degree recount (2026-12-03 15:44 AZ, from RECOUNT_UTC 22:44Z). Ladder: Primary > Intermediate > Minor > Minute > Micro >
// Submicro; five waves of one degree make one wave of the next. Every pivot is kept and re-degreed one level up:
//   Minute (i) 6899 -> 7314.25, (ii) 6982.75, (iii) UP = Micro ①-⑤; Minor 1 UP from 6899 (= Minute i-v).
//   Micro ① 6982.75 -> 7340.50, ② 7223.50, ③ 7438.25, ④ 7318.00 (owner point only), ⑤ UP = Submicro (1)-(5).
//   Submicro (1) 7318.00 -> 7432.00, (2) 7394.25, (3) UP next: W2 extension only.
// Point in time: everything here applies from the anchors' publishFromUtc (22:44Z); earlier views are byte-identical.
export const DEGREE_RECOUNT_FROM_UTC = RECOUNT_UTC;
export const W5_END_ZONE_STAGE = "W5_UP_END_ZONE";
export const WAVE_MARKS = Object.freeze({
  minor: ["1", "2", "3", "4", "5"], minute: ["(i)", "(ii)", "(iii)", "(iv)", "(v)"],
  micro: ["①", "②", "③", "④", "⑤"], submicro: ["(1)", "(2)", "(3)", "(4)", "(5)"], subminute: ["(1)", "(2)", "(3)", "(4)", "(5)"],
});
const NEST_CHILD = Object.freeze({ minor: "minute", minute: "micro", micro: "submicro" });
const degreeName = d => d.charAt(0).toUpperCase() + d.slice(1);
const marks = d => WAVE_MARKS[d] ?? ["W1", "W2", "W3", "W4", "W5"];
const mmdd = a => (typeof a?.dateAz === "string" ? `${a.dateAz.slice(5, 7)}/${a.dateAz.slice(8, 10)}` : "");
const f2 = x => x.toFixed(2);
// Where W5 ends (owner 12/03): from the W4 low, W3 x 0.618 / 1.0 (= the cap when W3 < W1) and W1 x 0.618, from the Fib engine.
export const W5_END_ZONE_PROJECTIONS = Object.freeze([
  { basis: "W3", basisLabel: "W3", ratio: 0.618 }, { basis: "W3", basisLabel: "W3", ratio: 1 },
  { basis: "W1", basisLabel: "W1", ratio: 0.618 },
]);
const capFlag = (price, cap, label) => (typeof cap !== "number" ? {}
  : price === cap ? { capLevel: true, capFlag: "AT_CAP", capLabel: `= the cap ${f2(cap)} (${label} must stay below)` }
  : price > cap ? { aboveCap: true, capFlag: "ABOVE_CAP", capLabel: `above the cap ${f2(cap)}: out of reach while the count holds` } : {});
// Owner W4 low marked as a point only (card role <degree>.w4.low, ownerPointOnly): W4 complete, W5 UP with its end zone.
// Fail closed: the W4 view stays unless the low sits below the W3 high and above the W2 low.
const withW4LowPointOnly = (w, lowAnchor, t) => {
  const from = Date.parse(lowAnchor?.publishFromUtc);
  if (!lowAnchor || lowAnchor.ownerPointOnly !== true || !Number.isFinite(from) || t < from || w?.stage !== W4_STAGE || !w.w3High || !w.w2Low) return w;
  const lo = lowAnchor.price, w2 = w.w2Low.price, w3hi = w.w3High.price, w1Low = w.w1?.low?.price, w1High = w.w1?.high?.price;
  const w1Len = w.w1?.length, w3Len = w.w3?.length;
  if (!(lo < w3hi && lo > w2 && w1Len > 0 && w3Len > 0)) return w;
  const m = marks(w.degree), D = w.degree.toUpperCase(), name = degreeName(w.degree);
  const cap = w3Len < w1Len ? tick(lo + w3Len) : null;
  const raw = buildW5ProjectionLevelsV1({ w4Low: lo, lengths: { W3: w3Len, W1: w1Len }, cap: null, projections: W5_END_ZONE_PROJECTIONS });
  if (!raw || !raw.length) return w;
  const levels = raw.map(l => ({ ...l, levelType: "W5_END_ZONE_FROM_W4_LOW", basisLabel: l.basis === "W3" ? m[2] : m[0],
    ...capFlag(l.price, cap, m[4]) }));
  const kill = typeof lowAnchor.w5KillCloseBelow === "number" ? lowAnchor.w5KillCloseBelow : lo;
  const parentLabel = typeof w.parentLabel === "string" ? w.parentLabel : null;
  const child = NEST_CHILD[w.degree] ?? null;
  const pt = p => ({ price: p.price, dateAz: p.dateAz ?? null, timeAz: p.timeAz ?? null });
  const waves = [
    { wave: 1, mark: m[0], from: { price: w1Low }, to: pt(w.w1.high), length: w1Len, status: "COMPLETE" },
    { wave: 2, mark: m[1], from: { price: w1High }, to: pt(w.w2Low), length: tick(w1High - w2), status: "COMPLETE" },
    { wave: 3, mark: m[2], from: { price: w2 }, to: pt(w.w3High), length: w3Len, status: "COMPLETE" },
    { wave: 4, mark: m[3], from: { price: w3hi }, to: pt(lowAnchor), length: tick(w3hi - lo), status: "COMPLETE" },
    { wave: 5, mark: m[4], from: { price: lo }, to: null, length: null, status: "IN_PROGRESS" },
  ];
  return {
    degree: w.degree, activeWave: "W5", direction: "UP", stage: W5_END_ZONE_STAGE,
    headline: `${D} ${m[4]} UP — ${m[3]} COMPLETE AT ${f2(lo)} (OWNER ${mmdd(lowAnchor)})`,
    parentDegree: w.parentDegree ?? null, parentWave: w.parentWave ?? null,
    ...(w.parentLabel !== undefined ? { parentLabel: w.parentLabel, parentConfirmed: w.parentConfirmed === true } : {}),
    w1: w.w1, w2Low: w.w2Low, w2CompletionConfirmed: true, w3High: w.w3High, w3CompletionConfirmed: true, w3: w.w3,
    w4Low: { ...point(lowAnchor), ownerDecisionDate: lowAnchor.decisionDate ?? null, ownerPointOnly: true }, w4CompletionConfirmed: true,
    waves,
    overlap: typeof w1High === "number" && lo < w1High
      ? { w1High, label: `${m[3]} dipped below the ${m[0]} high ${f2(w1High)} (overlap): the owner keeps the count` } : null,
    fibMethod: "W5_END_W4_LOW_PLUS_LEG_LENGTH_TIMES_RATIO", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levels,
    endZone: { title: `WHERE ${D} ${m[4]} ENDS`, levelKeys: levels.map(l => l.key), bound: null,
      label: `${m[4]} from ${m[3]} ${f2(lo)}: ${m[2]} x 0.618 / 1.000${cap === null ? "" : " (cap)"} and ${m[0]} x 0.618` },
    cap: cap === null ? null : { below: cap, rule: "W5_SHORTER_THAN_W3", status: "OK",
      label: `${m[4]} shorter than ${m[2]} ${f2(w3Len)} (${m[2]} shorter than ${m[0]} ${f2(w1Len)}): below ${f2(cap)}` },
    w5MaxLength: cap === null ? null : w3Len,
    ruleNote: cap === null ? null : `${m[2]} (${f2(w3Len)}) is shorter than ${m[0]} (${f2(w1Len)}), so ${m[4]} must be shorter than ${m[2]}: below ${f2(cap)}`,
    killRule: { rule: `10m close below ${f2(kill)}`, price: kill, alternate: `${name} ${m[3]} still extending: owner recounts`, armedFromUtc: lowAnchor.publishFromUtc },
    structuralReference: kill,
    structuralReferenceLabel: kill === lo ? `${m[3]} low: ${name} ${m[4]} count invalid on a 10m close below`
      : `${m[3]} feed low ${f2(kill)} (under the owner ${m[3]} ${f2(lo)}): ${name} ${m[4]} count invalid on a 10m close below`,
    earlyWarning: null, earlyWarningLabel: null,
    ...(child ? { innerDegree: { degree: child, label: `${name} ${m[4]} = ${degreeName(child)} ${marks(child)[0]}-${marks(child)[4]} from ${f2(lo)}` } } : {}),
    nesting: { parentLabel, status: "WAITING_FOR_W5_END",
      label: `${name} ${m[4]} end = ${parentLabel ?? "parent wave"} end: proposed to the owner only, never auto-confirmed` },
    next: { status: "AWAITING_W5_END", label: `${name} ${m[4]} end -> ${parentLabel ?? "parent wave"} complete (owner confirms)`, levels: [] },
    completionConfirmed: false, publishFromUtc: lowAnchor.publishFromUtc,
    supersedes: { stage: W4_STAGE },
    source: lowAnchor.sourceId,
    noExecution: true, noPermissionCreated: true,
  };
};
// A W3 UP card of a count the recount published (W2 low from RECOUNT_UTC on): the W2 extension for wave 3 only, the waves
// so far, and the wave-1 start as the count's invalidation line ("(2) must hold above 7318.00").
const withRecountW3 = (w, t) => {
  if (w?.stage !== "W3_UP_DEVELOPING" || !(t >= Date.parse(RECOUNT_UTC)) || !(Date.parse(w.publishFromUtc) >= Date.parse(RECOUNT_UTC)) || !w.w2Low) return w;
  const m = marks(w.degree), D = w.degree.toUpperCase(), name = degreeName(w.degree);
  const lo = w.w1?.low?.price, hi = w.w1?.high?.price, w2 = w.w2Low.price, len = w.w1?.length;
  if (![lo, hi, w2, len].every(x => typeof x === "number" && Number.isFinite(x))) return w;
  const { retracementLevels, fibMaps, ...rest } = w;
  return {
    ...rest,
    headline: `${D} ${m[2]} UP — ${m[1]} COMPLETE AT ${f2(w2)} (OWNER ${mmdd(w.w2Low)})`,
    waves: [
      { wave: 1, mark: m[0], from: { price: lo, dateAz: w.w1.low.dateAz ?? null, timeAz: w.w1.low.timeAz ?? null }, to: { price: hi, dateAz: w.w1.high.dateAz ?? null, timeAz: w.w1.high.timeAz ?? null }, length: len, status: "COMPLETE" },
      { wave: 2, mark: m[1], from: { price: hi }, to: { price: w2, dateAz: w.w2Low.dateAz ?? null, timeAz: w.w2Low.timeAz ?? null }, length: tick(hi - w2), status: "COMPLETE" },
      { wave: 3, mark: m[2], from: { price: w2 }, to: null, length: null, status: "NEXT" },
    ],
    levelsLabel: `W2 EXTENSION FOR ${m[2]}: ${m[1]} LOW ${f2(w2)} + ${m[0]} ${f2(len)} x RATIO`,
    fibMaps: { w2ExtensionProvisional: "levels", fromUtc: w.publishFromUtc },
    structuralReference: lo, structuralReferenceLabel: `${m[0]} start ${f2(lo)}: ${m[1]} must hold above (${name} count invalid below)`,
    recountFromUtc: RECOUNT_UTC,
  };
};
// Owner 2026-12-03 16:19 AZ (from 23:19Z): a W2 that is not complete, marked by its legs (<degree>.w2.a.low, <degree>.w2.b.high):
// "(2) DOWN — ABC, C IN PROGRESS". Fibs from the established engine: W2 retracement of W1 (0.382 / 0.5 / 0.618) and C = B - A x
// 1.0 / 1.272 / 1.618 / 2.0. Hard limit: the W1 start (kill: 10m close below it). Early warning: 10m close below C 1.618. The
// stage stays W2_DOWN_DEVELOPING_NOT_COMPLETE so the A18 legs (legs.{A,B,C}.inner, correctionEnd) run on the owner A / B.
export const W2_ABC_FROM_UTC = W2_ABC_UTC;
const W2_KEEP = ["r382", "r500", "r618"];
const withW2Abc = (w, aAnchor, bAnchor, t) => {
  const from = Date.parse(aAnchor?.publishFromUtc);
  if (!aAnchor || !Number.isFinite(from) || t < from || w?.stage !== "W2_DOWN_DEVELOPING_NOT_COMPLETE") return w;
  const lo = w.w1?.low?.price, hi = w.w1?.high?.price, len = w.w1?.length, a = aAnchor.price;
  if (![lo, hi, len].every(x => typeof x === "number" && Number.isFinite(x)) || !(a < hi && a > lo)) return w;
  const b = bAnchor && Date.parse(bAnchor.publishFromUtc) <= t && bAnchor.price > a ? bAnchor : null;
  const m = marks(w.degree), D = w.degree.toUpperCase(), name = degreeName(w.degree);
  const aLen = tick(hi - a);
  const fibs = buildMicroW2W3TransitionFibs({
    canonicalState: { activeWave: "W3", countId: `ownerNov29.${w.degree}.w2Abc`, origin: { price: lo },
      waves: { W1: { lockedAnchor: hi }, W2: { lockedAnchor: lo, lifecycle: "COMPLETE" }, W3: { lifecycle: "DEVELOPING" } } },
  });
  if (!fibs.available) return w;
  const levels = fibs.w2Down.levels.filter(l => W2_KEEP.includes(l.key)).map(l => ({ ...strip(l), levelType: "W2_DOWN_RETRACEMENT_OF_W1", notWaveEnding: true }));
  const cLevels = b ? buildW4CTargetsV1({ bHigh: b.price, aLength: aLen, ratios: FLAT_C_DOWN_RATIOS })
    .map(l => ({ ...l, levelType: "W2_C_DOWN_FROM_OWNER_B_HIGH", scenarioOnly: false, ownerChosen: true })) : [];
  const warn = cLevels.find(l => l.ratio === 1.618)?.price ?? null;
  const pf = typeof aAnchor.parentLabel === "string" && !(t < Date.parse(aAnchor.parentFromUtc ?? "")) ? aAnchor : null;
  const pct = b ? Math.round(((b.price - a) / aLen) * 100) : null;
  return {
    degree: w.degree, activeWave: "W2", direction: "DOWN", stage: "W2_DOWN_DEVELOPING_NOT_COMPLETE",
    headline: `${D} ${m[1]} DOWN — ABC, ${b ? "C" : "B"} IN PROGRESS`,
    parentDegree: pf ? pf.parentDegree ?? null : w.parentDegree ?? null, parentWave: pf ? pf.parentWave ?? null : w.parentWave ?? null,
    ...(pf ? { parentLabel: pf.parentLabel, parentConfirmed: pf.parentConfirmed === true } : {}),
    w1: w.w1, w2Low: null, w2CompletionConfirmed: false,
    w2ALow: { ...point(aAnchor), ownerValue: true, publishFromUtc: aAnchor.publishFromUtc },
    w2BHigh: b ? { ...point(b), ownerValue: true, correctionType: b.correctionType ?? null, percentOfA: pct, publishFromUtc: b.publishFromUtc } : null,
    w2Pattern: b?.correctionType ?? null,
    waves: [
      { wave: 1, mark: m[0], from: { price: lo, dateAz: w.w1.low.dateAz ?? null, timeAz: w.w1.low.timeAz ?? null }, to: { price: hi, dateAz: w.w1.high.dateAz ?? null, timeAz: w.w1.high.timeAz ?? null }, length: len, status: "COMPLETE" },
      { wave: 2, mark: m[1], from: { price: hi }, to: null, length: null, status: "IN_PROGRESS" },
    ],
    abc: { a: { start: hi, end: a, length: aLen }, b: b ? { price: b.price, percentOfA: pct } : null, c: { status: b ? "IN_PROGRESS" : "NOT_STARTED" },
      label: `${m[1]} ${String(b?.correctionType ?? "ABC").replace(/_/g, " ").toLowerCase()}: A ${f2(hi)} -> ${f2(a)} (${f2(aLen)})${b ? `, B ${f2(b.price)}, C down` : ", B up"}` },
    fibMethod: "W2_DOWN_W1_HIGH_MINUS_W1_LENGTH_TIMES_RATIO", fibSource: fibs.version,
    levels,
    cTargets: b ? { status: "C_DOWN_FROM_OWNER_B", fibMethod: "W2_C_DOWN_B_HIGH_MINUS_A_LENGTH_TIMES_RATIO", ratios: FLAT_C_DOWN_RATIOS, levels: cLevels,
      label: `C down from B ${f2(b.price)}: B - A ${f2(aLen)} x ratio` } : null,
    hardLimit: { price: lo, rule: "W2_NEVER_BEYOND_W1_START", label: `${m[1]} must hold above the ${m[0]} start ${f2(lo)}` },
    killRule: { rule: `10m close below ${f2(lo)}`, price: lo, alternate: `${name} ${m[1]} broke the ${m[0]} start: owner recounts`, armedFromUtc: aAnchor.publishFromUtc },
    structuralReference: lo, structuralReferenceLabel: `${m[0]} start ${f2(lo)}: ${m[1]} must hold above (count invalid on a 10m close below)`,
    earlyWarning: warn, earlyWarningLabel: warn === null ? null : `10m close below ${f2(warn)}: C past 1.618 x A (early warning, not a kill)`,
    ...(warn === null ? {} : { earlyWarningRule: { timeframe: "10m", type: "CLOSE_BELOW", price: warn, fromBarUtc: null, status: "WATCHING" } }),
    completionRule: `${m[1]} is complete only when C's inner a-b-c is done and C reaches about 1.0 x A (owner confirms)`,
    next: { status: "AWAITING_C_END", label: `${m[2]} W2 extension from the C low x ${m[0]} ${f2(len)} once C ends (proposed with the correction end)`, levels: [] },
    completionConfirmed: false, recountFromUtc: RECOUNT_UTC, publishFromUtc: aAnchor.publishFromUtc,
    supersedes: { stage: "W3_UP_DEVELOPING" },
    source: aAnchor.sourceId, noExecution: true, noPermissionCreated: true,
  };
};
// W3 extension levels from a (proposed) W2 low: W2 low + W1 length x 0.382 ... 2.0 (established engine), flagged at or above cap.
export function buildW3ExtensionFromW2LowV1({ w1Low, w1High, w2Low, cap = null, capLabel = null } = {}) {
  if (![w1Low, w1High, w2Low].every(x => typeof x === "number" && Number.isFinite(x)) || !(w1High > w1Low) || !(w2Low < w1High)) return [];
  const fibs = buildMicroW2W3TransitionFibs({
    canonicalState: { activeWave: "W3", countId: "ownerNov29.w3FromProposedW2Low", origin: { price: w1Low },
      waves: { W1: { lockedAnchor: w1High }, W2: { lockedAnchor: w2Low, lifecycle: "COMPLETE" }, W3: { lifecycle: "DEVELOPING" } } },
  });
  if (!fibs.available) return [];
  return fibs.w3Up.levels.map(l => ({ ...strip(l), levelType: "W3_UP_EXTENSION_FROM_PROPOSED_W2_LOW", notWaveEnding: true,
    ...(typeof cap === "number" && l.price >= cap ? { aboveParentCap: true, capFlag: "AT_OR_ABOVE_PARENT_CAP", capLabel: capLabel ?? `at or above the cap ${f2(cap)}` } : {}) }));
}
// Owner standard (2026-12-03 16:29 AZ, from 23:29Z; every degree, every W2/W4 correction): other engines read ONE list — the
// retracement of the prior impulse wave (0.236 / 0.382 / 0.5 / 0.618 / 0.786, established Fib engine) plus the hard limit.
// C targets (B - A x 1.0 / 1.272 / 1.618 / 2.0) are not a second list: once B is in force, each C target only tags the nearest
// retracement level within 3.00 points ("C confirms (1.272 x A at 7372.50)"); every other level carries cConfirms: null.
export const RETRACE_STANDARD_FROM_UTC = "2026-12-03T23:29:00Z";
export const RETRACE_STANDARD_KEYS = Object.freeze(["r236", "r382", "r500", "r618", "r786"]);
export const C_CONFIRM_POINTS = 3;
export function retraceStandardLevelsV1({ impulseStart, impulseEnd, cTargets = [], levelType = "CORRECTION_RETRACEMENT_OF_PRIOR_IMPULSE" } = {}) {
  if (![impulseStart, impulseEnd].every(x => typeof x === "number" && Number.isFinite(x)) || impulseStart === impulseEnd) return null;
  const up = impulseEnd > impulseStart, lo = up ? impulseStart : impulseEnd, hi = up ? impulseEnd : impulseStart;
  const fibs = buildMicroW2W3TransitionFibs({
    canonicalState: { activeWave: "W3", countId: "ownerNov29.retraceStandard", origin: { price: lo },
      waves: { W1: { lockedAnchor: hi }, W2: { lockedAnchor: lo, lifecycle: "COMPLETE" }, W3: { lifecycle: "DEVELOPING" } } },
  });
  if (!fibs.available) return null;
  // Up impulse: retracement down from the high (the engine's locked map). Down impulse: up from the low, computed directly as
  // tick(low + length x ratio) (Sentinel #569: mirroring the already-rounded up map is one tick off for some lengths).
  const len = hi - lo;
  const levels = fibs.w2Down.levels.filter(l => RETRACE_STANDARD_KEYS.includes(l.key))
    .map(l => ({ ...strip(l), price: up ? l.price : tick(lo + len * Number(l.label)), levelType, notWaveEnding: true, cConfirms: null }));
  const tags = new Map();
  for (const c of cTargets ?? []) {
    if (!(typeof c?.price === "number" && Number.isFinite(c.price) && typeof c?.ratio === "number")) continue;
    const near = levels.reduce((m, l) => (!m || Math.abs(l.price - c.price) < Math.abs(m.price - c.price) ? l : m), null);
    const dist = near ? Math.abs(near.price - c.price) : Infinity;
    if (!(dist <= C_CONFIRM_POINTS + 1e-9)) continue;
    const prev = tags.get(near.key);
    if (!prev || dist < prev.dist) tags.set(near.key, { dist, ratio: c.ratio, price: c.price });
  }
  return levels.map(l => { const tg = tags.get(l.key); return tg ? { ...l, cConfirms: { ratio: tg.ratio, price: tg.price,
    label: `C confirms (${Number.isInteger(tg.ratio) ? tg.ratio.toFixed(1) : String(tg.ratio)} × A at ${f2(tg.price)})` } } : l; });
}
// Six boxes (owner 12/11 07:08 AZ "he needs to leave 6 fib extensions like the rest of them" + the owner's other cards, e.g. the
// Intermediate card: 0.236 / 0.382 / 0.5 / 0.618 / 0.786 / 1.000): from ONE switch time (owner decision card-ladder-six-box-20261211 in
// the anchors file, effectiveFromUtc, set at/after deploy; Sentinel #765) every live retracement card publishes a sixth visible entry in
// `levels` (hardLimit stays): the 1.000 (= the impulse start), labelled "1.000 — hard limit / must hold" where it equals the hard limit.
// When the hard limit is shallower than the 1.000 (W4: the W1 top), the sixth box is capped at the hard limit (its own ratio) — never a
// box beyond the hard limit. A hard-limit row is displayOnly (readers never take it as a target / wave end). Earlier views unchanged.
export const LADDER_SIX_BOX_1211_UTC = CARD_LADDER_SIX_BOX_FALLBACK_UTC;
export const HARD_LIMIT_LEVEL_LABEL = "1.000 — hard limit / must hold";
export const RETRACE_SIX_BOX_RATIOS = Object.freeze([0.236, 0.382, 0.5, 0.618, 0.786, 1]);
export const sixBoxLadderAtV1 = (t, fromUtc = LADDER_SIX_BOX_1211_UTC) => Number(t) >= Date.parse(fromUtc);
const hardFlags = { isHardLimit: true, displayOnly: true };
export function retraceOneLevelV1({ impulseStart, impulseEnd = null, hardLimit = null, levelType = "CORRECTION_RETRACEMENT_OF_PRIOR_IMPULSE" } = {}) {
  if (!(typeof impulseStart === "number" && Number.isFinite(impulseStart))) return null;
  const price = tick(impulseStart), hl = typeof hardLimit === "number" && Number.isFinite(hardLimit) ? hardLimit : null;
  const atHard = hl !== null && Math.abs(hl - price) < 1e-9;
  const base = { status: "WATCH", provisional: true, touchEvidenceAvailable: false, touchEvidenceType: null, levelType, notWaveEnding: true, cConfirms: null };
  // Hard limit strictly inside the impulse (shallower than 1.000): cap the box at the hard limit.
  const inside = hl !== null && typeof impulseEnd === "number" && Number.isFinite(impulseEnd) && !atHard
    && (impulseEnd > impulseStart ? hl > impulseStart && hl < impulseEnd : hl < impulseStart && hl > impulseEnd);
  if (inside) {
    const ratio = Math.round((Math.abs(impulseEnd - hl) / Math.abs(impulseEnd - impulseStart)) * 1000) / 1000;
    return { key: "rHardLimit", ratio, label: ratio.toFixed(3), price: tick(hl), ...base, displayLabel: `${ratio.toFixed(3)} — hard limit / must hold (capped; 1.000 = ${f2(price)} is beyond it)`,
      cappedAtHardLimit: true, uncappedPrice: price, ...hardFlags };
  }
  return { key: "r1000", ratio: 1, label: "1.000", price, ...base, displayLabel: atHard ? HARD_LIMIT_LEVEL_LABEL : "1.000", ...(atHard ? hardFlags : {}) };
}
// The six-box ladder: the 5 standard rows (retraceStandardLevelsV1, C tags kept; a row equal to the hard limit is flagged) + the sixth row.
export function retraceSixBoxLevelsV1({ impulseStart, impulseEnd, hardLimit = null, cTargets = [], levelType = "CORRECTION_RETRACEMENT_OF_PRIOR_IMPULSE" } = {}) {
  const five = retraceStandardLevelsV1({ impulseStart, impulseEnd, cTargets, levelType });
  const one = five ? retraceOneLevelV1({ impulseStart, impulseEnd, hardLimit, levelType }) : null;
  const hl = typeof hardLimit === "number" ? hardLimit : null;
  return five && one ? [...five.map(l => (hl !== null && Math.abs(l.price - hl) < 1e-9 ? { ...l, ...hardFlags } : l)), one] : null;
}
// Exported for tests (W2 and W4 branches of the one-list standard); used by the card builder below.
export const applyRetraceStandardV1 = (w, t, sixFrom) => withRetraceStandard(w, t, sixFrom);
const withRetraceStandard = (w, t, sixFrom = LADDER_SIX_BOX_1211_UTC) => {
  if (!(t >= Date.parse(RETRACE_STANDARD_FROM_UTC)) || !w) return w;
  let start, end, cTargets = [], hard, hardLabel;
  if (w.stage === "W2_DOWN_DEVELOPING_NOT_COMPLETE") {
    start = w.w1?.low?.price; end = w.w1?.high?.price;
    cTargets = w.w2BHigh && Array.isArray(w.cTargets?.levels) ? w.cTargets.levels : [];
    hard = w.hardLimit?.price ?? start; hardLabel = w.hardLimit?.label ?? `W2 must hold above the W1 start ${typeof start === "number" ? f2(start) : ""}`;
  } else if (w.stage === "W4_DOWN_DEVELOPING") {
    start = w.w2Low?.price; end = w.w3High?.price;
    const ct = w.scenarios?.w4AbcBuilding?.cTargets;
    cTargets = w.w4BHigh && Array.isArray(ct?.levels) ? ct.levels : [];
    hard = w.hardFloor?.price ?? null; hardLabel = w.hardFloor?.label ?? null;
  } else return w;
  const six = sixBoxLadderAtV1(t, sixFrom);
  const levels = six ? retraceSixBoxLevelsV1({ impulseStart: start, impulseEnd: end, cTargets, hardLimit: hard })
    : retraceStandardLevelsV1({ impulseStart: start, impulseEnd: end, cTargets });
  if (!levels) return w;
  return { ...w, levels,
    ...(typeof hard === "number" ? { hardLimit: { ...(w.hardLimit ?? {}), price: hard, label: hardLabel } } : {}),
    retraceStandard: { fromUtc: RETRACE_STANDARD_FROM_UTC, ratios: six ? levels.map(l => l.ratio) : [0.236, 0.382, 0.5, 0.618, 0.786], confirmPoints: C_CONFIRM_POINTS,
      cTagsAfterB: true, label: "One list: retracement of the prior impulse + hard limit; C targets only tag the nearest level within 3.00 pts" },
    ...(w.cTargets ? { cTargets: { ...w.cTargets, internalOnly: true } } : {}) };
};
// Minute / Minor cards from the recount anchors (no Fib levels published: the owner gave none).
const recountMinute = (card, micro) => {
  const lo = card["minute.w1.low"], hi = card["minute.w1.high"], w2 = card["minute.w2.low"];
  if (!lo || !hi || !w2 || !(hi.price > lo.price && w2.price > lo.price && w2.price < hi.price)) return null;
  const m = marks("minute"), mm = marks("micro");
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const cap = micro?.stage === W5_END_ZONE_STAGE ? micro.cap?.below ?? null : null;
  return {
    degree: "minute", activeWave: "W3", direction: "UP", stage: "W3_UP_DEVELOPING",
    headline: `MINUTE ${m[2]} UP — ${m[1]} COMPLETE AT ${f2(w2.price)}`,
    parentDegree: "minor", parentWave: "W1", parentLabel: "Minor 1", parentConfirmed: true,
    w1: { low: at(lo), high: at(hi), length: tick(hi.price - lo.price) }, w2Low: at(w2), w2CompletionConfirmed: true,
    waves: [
      { wave: 1, mark: m[0], from: at(lo), to: at(hi), length: tick(hi.price - lo.price), status: "COMPLETE" },
      { wave: 2, mark: m[1], from: { price: hi.price }, to: at(w2), length: tick(hi.price - w2.price), status: "COMPLETE" },
      { wave: 3, mark: m[2], from: { price: w2.price }, to: null, length: null, status: "IN_PROGRESS" },
    ],
    innerDegree: { degree: "micro", label: `Minute ${m[2]} = Micro ${mm[0]}-${mm[4]} from ${f2(w2.price)}` },
    endNote: `${m[2]} ends where Micro ${mm[4]} ends` + (typeof cap === "number" ? ` (Micro ${mm[4]} cap below ${f2(cap)})` : ""),
    w3EndsWith: { degree: "micro", wave: "W5", ...(typeof cap === "number" ? { capBelow: cap } : {}) },
    structuralReference: lo.price, structuralReferenceLabel: `${m[0]} start ${f2(lo.price)}: ${m[1]} must hold above`,
    levels: [], targetsPublished: false,
    completionConfirmed: false, publishFromUtc: w2.publishFromUtc ?? null, source: w2.sourceId,
    noExecution: true, noPermissionCreated: true,
  };
};
const recountMinor = (card, active = { wave: "W3", mark: 2 }) => {
  const lo = card["minor.w1.low"];
  if (!lo) return null;
  const m = marks("minute");
  return {
    degree: "minor", activeWave: "W1", direction: "UP", stage: "W1_UP_DEVELOPING",
    headline: `MINOR 1 UP — IN PROGRESS FROM ${String(lo.price)} (= Minute i–v)`,
    parentDegree: "intermediate", parentWave: "W1", parentLabel: "Intermediate (1)", parentConfirmed: true,
    start: { price: lo.price, dateAz: lo.dateAz ?? null, timeAz: lo.timeAz ?? null },
    innerDegree: { degree: "minute", label: `Minor 1 = Minute ${m[0]}-${m[4]} from ${f2(lo.price)}`, activeWave: active.wave, activeMark: m[active.mark] },
    note: `Minor 1 completes when Minute ${m[4]} completes; then Minor 2 down`,
    structuralReference: lo.price, structuralReferenceLabel: `Minor 1 start ${f2(lo.price)} (Primary W4 low)`,
    levels: [], targetsPublished: false,
    completionConfirmed: false, publishFromUtc: lo.publishFromUtc ?? null, source: lo.sourceId,
    noExecution: true, noPermissionCreated: true,
  };
};
// Cross-degree links of the recount: a child W3 card nested in a parent W5 end-zone card flags its levels at or above the
// parent cap; the parent end zone is bounded by the child wave-3 1.000 level and the cap. Inputs are not mutated.
function linkRecountDegrees({ micro, submicro, card, t, builtAt = null }) {
  let mi = micro, sub = submicro;
  const cap = mi?.stage === W5_END_ZONE_STAGE && typeof mi.cap?.below === "number" ? mi.cap.below : null;
  // Owner 12/03 16:19 AZ: while the child wave 2 is an ABC (not complete), the end zone stays as built at the recount (child
  // wave-3 1.000 measured from the 22:44Z wave-2 low), with a note that it is re-measured once child wave 3 starts.
  const abc = sub?.stage === "W2_DOWN_DEVELOPING_NOT_COMPLETE" && sub.recountFromUtc && sub.parentDegree === "micro" && sub.parentWave === "W5";
  if (cap !== null && abc && builtAt) {
    const pm = marks("micro")[4], sm = marks("submicro");
    const w2 = builtAt["submicro.w2.low"], lo = builtAt["submicro.w1.low"], hi = builtAt["submicro.w1.high"];
    const one = w2 && lo && hi ? tick(w2.price + (hi.price - lo.price)) : null;
    mi = { ...mi, endZone: { ...mi.endZone,
      ...(one !== null && one < cap ? { bound: { low: one, high: cap, lowSource: `Submicro ${sm[2]} 1.000 as built from ${sm[1]} ${f2(w2.price)}`, highSource: `Micro ${pm} cap (below)`, asBuilt: true,
        label: `Likely end zone (as built from Submicro ${sm[1]} ${f2(w2.price)}): Submicro ${sm[2]} 1.000 ${f2(one)} up to the cap ${f2(cap)} (below)` } } : {}),
      remeasure: { status: "PENDING_SUBMICRO_W3", label: `Re-measured once Submicro ${sm[2]} starts (Submicro ${sm[1]} is an ABC, C in progress; owner 12/03 16:19 AZ)` } } };
  }
  const nested = sub?.stage === "W3_UP_DEVELOPING" && sub.recountFromUtc && sub.parentDegree === "micro" && sub.parentWave === "W5";
  if (cap !== null && nested) {
    const pm = marks("micro")[4], sm = marks("submicro");
    sub = { ...sub,
      levels: sub.levels.map(l => (l.price >= cap ? { ...l, aboveParentCap: true, capFlag: "AT_OR_ABOVE_PARENT_CAP",
        capLabel: `at or above the Micro ${pm} cap ${f2(cap)}` } : l)),
      parentCap: { degree: "micro", wave: "W5", below: cap, label: `Micro ${pm} cap below ${f2(cap)}: ${sm[2]} levels at or above it are flagged` } };
    const one = sub.levels.find(l => l.ratio === 1);
    if (one && one.price < cap) mi = { ...mi, endZone: { ...mi.endZone,
      bound: { low: one.price, high: cap, lowSource: `Submicro ${sm[2]} 1.000`, highSource: `Micro ${pm} cap (below)`,
        label: `Likely end zone: Submicro ${sm[2]} 1.000 ${f2(one.price)} up to the cap ${f2(cap)} (below)` } } };
  }
  return { micro: mi, submicro: sub, minute: recountMinute(card, mi), minor: recountMinor(card), t };
}
// Owner recount 2026-12-06 (13:26 AZ "our call is good, lets roll with that"; 14:01 AZ Submicro card choice), from
// RECOUNT_1206_UTC (21:01Z). Red Micro count = what happened: ① 7340.50, ② 7223.50, ③ 7428.25, ④ 7380.50, ⑤ 7437 = Minute
// (iii) end (time 06:30 kept, 10:30 pending owner). Minute (iv) DOWN = regular flat A 7315.50, B 7433.50, C 7278.75 (end
// CANDIDATE: done if price does not close lower). Cards:
//   Minute  : (iv) one list (retracement of (iii) 6982.75 -> 7437, 0.236-0.786) + hard limit 6982.75; C targets only tag a level
//             within 3.00 pts (none do); confirm 10m close > B, kill of "(iv) done" 10m close < the C low; R2 overlap flagged.
//   Micro   : ①-⑤ complete (= Minute (iii)); no levels (the owner labelled nothing inside (iv)).
//   Submicro: the C TARGETS of the (iv) C leg (owner chose this card): B - A x 1.0 / 1.272 / 1.618 / 2.0.
//   Next    : Minute (v) UP from the C low: (i) x 0.618, ((i) start -> (iii) end) x 0.618, (i) x 1.0 (provisional).
// The black Micro ⑤ (from 7318, cap 7532.75, kill 7315.50) and the Submicro (1)/(2) count end at 21:01Z (earlier views unchanged).
export const MINUTE_W4_RECOUNT_FROM_UTC = RECOUNT_1206_UTC;
export const MINUTE_W4_STAGE = "W4_DOWN_END_CANDIDATE";
export const MICRO_W5_COMPLETE_STAGE = "W5_COMPLETE_PARENT_W3_END";
export const SUBMICRO_PARENT_C_STAGE = "PARENT_W4_C_TARGETS";
export const PARENT_C_RATIOS = Object.freeze([1, 1.272, 1.618, 2]);
const azBarCloseIso = p => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(p?.timeAz ?? ""));
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(String(p?.dateAz ?? ""))) return null;
  const ms = Date.parse(`${p.dateAz}T${m[1].padStart(2, "0")}:${m[2]}:00-07:00`) + 10 * 60000;
  return Number.isFinite(ms) ? new Date(ms).toISOString().replace(".000Z", "Z") : null;
};
export function buildMinuteW4Recount1206V1({ card = {}, t = null } = {}) {
  if (!(Number(t) >= Date.parse(RECOUNT_1206_UTC))) return null;
  const need = ["minute.w1.low", "minute.w1.high", "minute.w2.low", "minute.w3.high", "minute.w4.a.low", "minute.w4.b.high", "minute.w4.c.low",
    "micro.w1.low", "micro.w1.high", "micro.w2.low", "micro.w3.high", "micro.w4.low", "micro.w5.high"];
  if (!need.every(r => card[r] && typeof card[r].price === "number" && Number.isFinite(card[r].price))) return null;
  const P = r => card[r].price;
  const i0 = P("minute.w1.low"), i1 = P("minute.w1.high"), ii = P("minute.w2.low"), iii = P("minute.w3.high");
  const a = P("minute.w4.a.low"), b = P("minute.w4.b.high"), c = P("minute.w4.c.low");
  if (!(i1 > i0 && ii > i0 && ii < i1 && iii > ii && a < iii && b > a && c < b && c > ii)) return null;
  const m = marks("minute"), mm = marks("micro");
  const R = RECOUNT_1206_UTC;
  const at = r => { const x = card[r]; return { price: x.price, dateAz: x.dateAz ?? null, timeAz: x.timeAz ?? null,
    ...(x.timePending === true ? { timePending: true, ownerAlternateTimeAz: x.ownerAlternateTimeAz ?? null } : {}),
    ...(x.feedValue ? { feedValue: { price: x.feedValue.price ?? null, timeAz: x.feedValue.timeAz ?? null, kind: x.feedValue.kind ?? null } } : {}) }; };
  const iLen = tick(i1 - i0), iiiLen = tick(iii - ii), aLen = tick(iii - a), cLen = tick(b - c);
  const pctB = Math.round(((b - a) / aLen) * 100), cOfA = Math.round((cLen / aLen) * 100) / 100;
  const pattern = card["minute.w4.b.high"].correctionType ?? null;
  // C targets of the (iv) C leg (B - A x ratio, established rounding); C reached the levels at or above its low.
  const cBar = azBarCloseIso(card["minute.w4.c.low"]);
  const cTargets = buildW4CTargetsV1({ bHigh: b, aLength: aLen, ratios: PARENT_C_RATIOS }).map(l => {
    const reached = c <= l.price; // the 1.272 level 7279.00 vs the C low 7278.75: reached (HIT)
    return { ...l, scenarioOnly: false, ownerChosen: true, levelType: "MINUTE_W4_C_TARGET_FROM_B_HIGH",
      ownerAnchorTouch: { type: "OWNER_C_LOW", cLow: c, dateAz: card["minute.w4.c.low"].dateAz ?? null, timeAz: card["minute.w4.c.low"].timeAz ?? null,
        visibleFromUtc: RECOUNT_1206_UTC, touchedAt: cBar },
      ...(reached ? { status: "TOUCHED", touchedAt: cBar, touchedAtUtc: cBar, touchEvidenceType: "OWNER_C_LOW", touchEvidence: { verified: false, source: "OWNER_MINUTE_IV_C_LOW",
        label: `owner C low ${f2(c)} (${card["minute.w4.c.low"].dateAz} ${card["minute.w4.c.low"].timeAz} AZ)` } } : {}),
      ...(reached && Math.abs(l.price - c) <= 0.25 + 1e-9 ? { hit: true, hitLabel: l.price === c
        ? `C confirms (${Number.isInteger(l.ratio) ? l.ratio.toFixed(1) : String(l.ratio)} × A at ${f2(c)})` : `HIT: C low ${f2(c)}` } : {}) };
  });
  const retraceRaw = retraceStandardLevelsV1({ impulseStart: ii, impulseEnd: iii, cTargets, levelType: "W4_RETRACEMENT_OF_W3" });
  if (!retraceRaw) return null;
  // (iv) reached every level at or above the owner C low (0.236 7329.75); the touch layer does not run on the Minute card.
  const retrace = retraceRaw.map(l => (c <= l.price ? { ...l, status: "TOUCHED", touchedAt: cBar, touchEvidenceType: "OWNER_C_LOW",
    touchEvidence: { verified: false, evidenceClass: "OWNER_C_LOW", rule: "LEVEL_AT_OR_ABOVE_OWNER_C_LOW", cLow: c } } : l));
  const vFrom = c, vLen2 = tick(iii - i0);
  const vTargets = [
    { key: "v_i_0618", ratio: 0.618, basis: "W1", basisLabel: `${m[0]} ${f2(iLen)}`, price: tick(vFrom + iLen * 0.618) },
    { key: "v_i_iii_0618", ratio: 0.618, basis: "W1_START_TO_W3_END", basisLabel: `${m[0]} start -> ${m[2]} end ${f2(vLen2)}`, price: tick(vFrom + vLen2 * 0.618) },
    { key: "v_i_1000", ratio: 1, basis: "W1", basisLabel: `${m[0]} ${f2(iLen)}`, price: tick(vFrom + iLen) },
  ].map(l => ({ ...l, label: l.ratio.toFixed(3), status: "WATCH", provisional: true, levelType: "W5_UP_TARGET_FROM_W4_LOW", notWaveEnding: true }));
  const waveEnd = { status: card["minute.w4.c.low"].waveEndStatus === "CONFIRMED" ? "CONFIRMED" : "CANDIDATE", price: c, wave: "W4",
    dateAz: card["minute.w4.c.low"].dateAz ?? null, timeAz: card["minute.w4.c.low"].timeAz ?? null, publishedAtUtc: R, publishFromUtc: R,
    label: `${m[3]} end CANDIDATE ${f2(c)}: done if price does not close lower` };
  const confirmRule = { timeframe: "10m", type: "CLOSE_ABOVE", price: b, rule: `10m close above ${f2(b)}`, label: `${m[3]} end confirms on a 10m close above B ${f2(b)}`, armedFromUtc: R };
  const below = cTargets.filter(l => l.price < c).map(l => f2(l.price));
  const killRule = { timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(c)}`, price: c, armedFromUtc: R,
    alternate: `${m[3]} not done: C extending${below.length ? ` (next C targets ${below.join(" / ")})` : ""}`, wiredToTransitionEngine: false };
  const hardLimit = { price: ii, rule: "W4_NEVER_BEYOND_W3_START", label: `Hard limit ${f2(ii)} (${m[2]} start): every up count is invalid on a 10m close below` };
  const overlap = c < i1 ? { w1High: i1, ownerAccepted: card["minute.w4.c.low"].overlapAccepted === true, flag: "R2_OVERLAP_OWNER_ACCEPTED",
    label: `${m[3]} C ${f2(c)} is below the ${m[0]} high ${f2(i1)} (R2 overlap): owner accepted — flagged, not blocking` } : null;
  const abc = { a: { start: iii, end: a, length: aLen }, b: { price: b, percentOfA: pctB }, c: { status: "END_CANDIDATE", end: c, length: cLen, ratioOfA: cOfA },
    label: `${m[3]} ${String(pattern ?? "ABC").replace(/_/g, " ").toLowerCase()}: A ${f2(iii)} -> ${f2(a)} (${f2(aLen)}), B ${f2(b)} (${pctB}% of A), C ${f2(c)} (${cOfA.toFixed(2)} x A)` };
  const legs = { aLow: { ...at("minute.w4.a.low"), ownerValue: true, publishFromUtc: R }, bHigh: { ...at("minute.w4.b.high"), ownerValue: true, correctionType: pattern, publishFromUtc: R },
    cLow: { ...at("minute.w4.c.low"), ownerValue: true, publishFromUtc: R } };
  // publishedAtUtc (Minute / Micro) = the last time the card content changed: the latest publish time of the anchors it is built
  // from, or the owner floor fix (22:19Z) once in force (Sentinel #640 follow-up). publishFromUtc stays the 12/06 recount time.
  // The Submicro card keeps publishedAtUtc = 21:01Z (Engine 3/4 measure the C leg's 10m closes from it) and carries
  // contentUpdatedAtUtc instead, so a close below the floor after the C low is never skipped.
  const lastMs = Math.max(Date.parse(R), ...need.map(r => Date.parse(card[r].publishFromUtc ?? "")).filter(Number.isFinite),
    ...(Number(t) >= Date.parse(MINUTE_W4_FLOOR_FROM_UTC) ? [Date.parse(MINUTE_W4_FLOOR_FROM_UTC)] : []));
  const publishedAt = new Date(lastMs).toISOString().replace(".000Z", "Z");
  const common = { recountFromUtc: R, publishFromUtc: R, publishedAtUtc: publishedAt, noExecution: true, noPermissionCreated: true };
  const minute = {
    degree: "minute", activeWave: "W4", direction: "DOWN", stage: MINUTE_W4_STAGE,
    // Owner wording (12/06): the headline is the (iv) down fibs and the "might be done" status, not (v) up.
    headline: `MINUTE ${m[3]} DOWN — FIBS IN, MIGHT BE DONE (CANDIDATE)`,
    patternLabel: String(pattern ?? "ABC").replace(/_/g, " ").toUpperCase() === "FLAT" ? "REGULAR FLAT" : String(pattern ?? "ABC").replace(/_/g, " "),
    parentDegree: "minor", parentWave: "W1", parentLabel: "Minor 1", parentConfirmed: true,
    w1: { low: at("minute.w1.low"), high: at("minute.w1.high"), length: iLen }, w2Low: at("minute.w2.low"), w2CompletionConfirmed: true,
    w3High: at("minute.w3.high"), w3: { length: iiiLen }, w3CompletionConfirmed: true,
    w4Pattern: pattern, w4ALow: legs.aLow, w4BHigh: legs.bHigh, w4CLow: legs.cLow,
    waves: [
      { wave: 1, mark: m[0], from: at("minute.w1.low"), to: at("minute.w1.high"), length: iLen, status: "COMPLETE" },
      { wave: 2, mark: m[1], from: { price: i1 }, to: at("minute.w2.low"), length: tick(i1 - ii), status: "COMPLETE" },
      { wave: 3, mark: m[2], from: { price: ii }, to: at("minute.w3.high"), length: iiiLen, status: "COMPLETE" },
      { wave: 4, mark: m[3], from: { price: iii }, to: at("minute.w4.c.low"), length: tick(iii - c), status: "END_CANDIDATE" },
      { wave: 5, mark: m[4], from: { price: c }, to: null, length: null, status: "NEXT" },
    ],
    abc, fibMethod: "W4_DOWN_RETRACEMENT_OF_W3", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levelsLabel: `${m[3]} RETRACE OF ${m[2]} ${f2(ii)} -> ${f2(iii)} (${f2(iiiLen)})`,
    levels: retrace,
    retraceStandard: { fromUtc: R, ratios: [0.236, 0.382, 0.5, 0.618, 0.786], confirmPoints: C_CONFIRM_POINTS, cTagsAfterB: true,
      label: "One list: retracement of the prior impulse + hard limit; C targets only tag the nearest level within 3.00 pts" },
    cTargets: { status: "C_DOWN_FROM_OWNER_B", fibMethod: "W4_C_DOWN_B_HIGH_MINUS_A_LENGTH_TIMES_RATIO", ratios: [...PARENT_C_RATIOS], levels: cTargets,
      label: `C down from B ${f2(b)}: B - A ${f2(aLen)} x ratio (shown on the Submicro card)`, internalOnly: true },
    hardLimit, waveEnd, confirmRule, killRule, overlap,
    structuralReference: ii, structuralReferenceLabel: `${m[2]} start ${f2(ii)}: hard limit`,
    earlyWarning: null, earlyWarningLabel: null,
    innerDegree: { degree: "micro", label: `Minute ${m[2]} = Micro ${mm[0]}-${mm[4]} (${f2(ii)} -> ${f2(iii)}); Micro inside ${m[3]} not labelled by the owner` },
    ruleNote: `${m[2]} ${f2(iiiLen)} is longer than ${m[0]} ${f2(iLen)}: no length cap on ${m[4]}`,
    next: { status: "AWAITING_W4_CONFIRM", label: `Next if ${m[3]} holds: Minute ${m[4]} UP (completes Minor 1); targets from the ${m[3]} low ${f2(c)} (provisional)`, cLow: c, levels: vTargets },
    completionConfirmed: false, source: card["minute.w4.c.low"].sourceId, ...common,
  };
  const p5 = card["micro.w5.high"], p4 = card["micro.w4.low"], p3 = card["micro.w3.high"], p2 = card["micro.w2.low"], p1h = card["micro.w1.high"], p1l = card["micro.w1.low"];
  const mlen = { 1: tick(p1h.price - p1l.price), 3: tick(p3.price - p2.price), 5: tick(p5.price - p4.price) };
  const micro = {
    degree: "micro", activeWave: "W5", direction: "UP", stage: MICRO_W5_COMPLETE_STAGE,
    headline: `MICRO ${mm[4]} COMPLETE AT ${f2(p5.price)} = MINUTE ${m[2]} END — MINUTE ${m[3]} DOWN`,
    parentDegree: "minute", parentWave: "W3", parentLabel: `Minute ${m[2]}`, parentConfirmed: true,
    w1: { low: at("micro.w1.low"), high: at("micro.w1.high"), length: mlen[1] }, w2Low: at("micro.w2.low"), w2CompletionConfirmed: true,
    w3High: at("micro.w3.high"), w3: { length: mlen[3] }, w3CompletionConfirmed: true, w4Low: at("micro.w4.low"), w4CompletionConfirmed: true, w5High: at("micro.w5.high"),
    waves: [
      { wave: 1, mark: mm[0], from: at("micro.w1.low"), to: at("micro.w1.high"), length: mlen[1], status: "COMPLETE" },
      { wave: 2, mark: mm[1], from: { price: p1h.price }, to: at("micro.w2.low"), length: tick(p1h.price - p2.price), status: "COMPLETE" },
      { wave: 3, mark: mm[2], from: { price: p2.price }, to: at("micro.w3.high"), length: mlen[3], status: "COMPLETE" },
      { wave: 4, mark: mm[3], from: { price: p3.price }, to: at("micro.w4.low"), length: tick(p3.price - p4.price), status: "COMPLETE" },
      { wave: 5, mark: mm[4], from: { price: p4.price }, to: at("micro.w5.high"), length: mlen[5], status: "COMPLETE" },
    ],
    ruleNote: `${mm[2]} ${f2(mlen[3])} < ${mm[0]} ${f2(mlen[1])}, so ${mm[4]} < ${mm[2]}: ${mm[4]} ${f2(mlen[5])} passes; ${mm[3]} ${f2(p4.price)} stayed above the ${mm[0]} high ${f2(p1h.price)} (no overlap)`,
    fibMethod: null, levels: [], targetsPublished: false,
    waveEnd: { status: "COMPLETE", price: p5.price, wave: "W5", dateAz: p5.dateAz ?? null, timeAz: p5.timeAz ?? null,
      publishedAtUtc: p5.publishFromUtc ?? R, publishFromUtc: R,
      label: p5.timePending === true ? `Micro ${mm[4]} high ${f2(p5.price)} = Minute ${m[2]} end (time 06:30 kept; owner to confirm 06:30 vs 10:30)`
        : `Micro ${mm[4]} high ${f2(p5.price)} = Minute ${m[2]} end (${mmdd(p5)} ${p5.timeAz ?? "time unknown"} AZ, owner-set)` },
    structuralReference: null, structuralReferenceLabel: `Micro count complete; the next Micro waves sit inside Minute ${m[3]} (not labelled by the owner)`,
    nesting: { parentLabel: `Minute ${m[2]}`, status: "PARENT_WAVE_COMPLETE_CANDIDATE", label: `Micro ${mm[0]}-${mm[4]} = Minute ${m[2]}` },
    next: { status: "INSIDE_PARENT_W4", label: `Micro waves inside Minute ${m[3]}: not labelled by the owner`, levels: [] },
    completionConfirmed: false, source: p5.sourceId, ...common,
  };
  const submicro = {
    degree: "submicro", activeWave: "C", direction: "DOWN", stage: SUBMICRO_PARENT_C_STAGE,
    headline: `SUBMICRO — MINUTE ${m[3]} C TARGETS: C LOW ${f2(c)} HIT 1.272 x A (END CANDIDATE)`,
    parentDegree: "minute", parentWave: "W4", parentLabel: `Minute ${m[3]} C`, parentConfirmed: true,
    ownerCardChoice: { decidedAz: "2026-12-06 14:01", label: `Submicro card = the C target fibs of Minute ${m[3]}'s C leg (owner)` },
    // The (iv) legs sit under parentLegs (not w4BHigh): this card is not a Submicro W4, and a C end CANDIDATE is not a live
    // C-down trend for readers that key on w4BHigh.
    abc, parentPattern: pattern, parentLegs: legs,
    waves: [
      { wave: "A", mark: "A", from: { price: iii }, to: at("minute.w4.a.low"), length: aLen, status: "COMPLETE" },
      { wave: "B", mark: "B", from: { price: a }, to: at("minute.w4.b.high"), length: tick(b - a), status: "COMPLETE" },
      { wave: "C", mark: "C", from: { price: b }, to: at("minute.w4.c.low"), length: cLen, status: "END_CANDIDATE" },
    ],
    fibMethod: "W4_C_DOWN_B_HIGH_MINUS_A_LENGTH_TIMES_RATIO", fibSource: "engine22.buildW4CTargetsV1",
    levelsLabel: `C TARGETS: B ${f2(b)} - A ${f2(aLen)} x RATIO`,
    levels: cTargets,
    hardLimit: { ...hardLimit, label: `Minute ${m[3]} hard limit ${f2(ii)} (${m[2]} start)` }, waveEnd: { ...waveEnd, wave: "C" }, confirmRule, killRule, overlap,
    structuralReference: ii, structuralReferenceLabel: `Minute ${m[2]} start ${f2(ii)}: hard limit`,
    earlyWarning: null, earlyWarningLabel: null,
    next: { status: "AWAITING_W4_CONFIRM", label: `Minute ${m[4]} UP after Minute ${m[3]} confirms (10m close above ${f2(b)})`, cLow: c, levels: vTargets },
    completionConfirmed: false, source: card["minute.w4.c.low"].sourceId, ...common, publishedAtUtc: R, contentUpdatedAtUtc: publishedAt,
  };
  const out = { minute, micro, submicro, minor: recountMinor(card, { wave: "W4", mark: 3 }) };
  const floored = Number(t) >= Date.parse(MINUTE_W4_FLOOR_FROM_UTC) ? withMinuteW4FloorV1(out, { w1High: i1, cLow: c, ii }) : out;
  return Number(t) >= Date.parse(C_WAVE_END_STATE_FROM_UTC) && floored.submicro?.floor
    ? withCWaveEndStateV1(floored, { cLow: c, confirm: b, touchBar: card["minute.w4.c.low"].firstTouchBar ?? null }) : floored;
}
// Engine 3 Lead via the owner, 2026-12-06 16:09 AZ (from 23:09Z; earlier views unchanged): the Minute (iv) C wave end as its
// own state on the Submicro card, so Engines 3 / 4 see the end now (not only after a 10m close above B).
//   waveEnd.status CANDIDATE -> CONFIRMED on a 10m close above the confirm line (B) / KILLED on a 10m close below the kill line
//   (the C low); the touch layer decides on closed 10m bars after the first touch bar and stores the event (never reverts).
//   Time convention: touchedAt = START of the first 10m bar that printed at or below the level (ES bar archive: 12/04 13:20 AZ,
//   not the owner's 13:00 bar, which did not reach it); observedAtUtc = that bar's CLOSE (when the touch was knowable). The
//   ladder level at or below the C low uses the same bar (point in time from 23:09Z). waveEnd.publishFromUtc = when the
//   candidate first went live: the #639 deploy finished 2026-12-06T21:59:12.313Z -> 21:59:13Z (#639 labelled it 21:01Z, the
//   owner decision time). Never earlier, never later than now.
//   Card status END_CANDIDATE once the level is hit and the kill line holds; expectedNext Minute (v) UP, active while it stands.
export const C_WAVE_END_STATE_FROM_UTC = "2026-12-06T23:09:00Z";
export const C_WAVE_END_FIRST_PUBLISHED_UTC = "2026-12-06T21:59:13Z";
export function withCWaveEndStateV1(cards, { cLow, confirm, touchBar = null }) {
  const sb = cards.submicro;
  const touchedAt = typeof touchBar?.startUtc === "string" && Number.isFinite(Date.parse(touchBar.startUtc)) ? touchBar.startUtc : null;
  const observedAtUtc = touchedAt ? new Date(Date.parse(touchedAt) + 600000).toISOString().replace(".000Z", "Z") : null;
  // Ladder levels at or below the C low were first reached by the first-touch bar: same bar as waveEnd (Sentinel #642).
  const levels = (sb.levels ?? []).map(l => (touchedAt && l.price <= cLow && l.ownerAnchorTouch?.type === "OWNER_C_LOW"
    ? { ...l, touchedAt, touchedAtUtc: touchedAt, touchObservedAtUtc: observedAtUtc, ownerAnchorTouch: { ...l.ownerAnchorTouch, touchedAt, observedAtUtc } } : l));
  const hit = levels.find(l => l.price === cLow) ?? null;
  const kill = { price: cLow, timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(cLow)}`, result: "KILLED: count dead, owner to recount" };
  const conf = { price: confirm, timeframe: "10m", type: "CLOSE_ABOVE", rule: `10m close above ${f2(confirm)}`, result: "CONFIRMED: Minute (iv) complete, Minute (v) UP" };
  const waveEnd = { ...sb.waveEnd, wave: "C", status: "CANDIDATE", price: cLow, level: hit ? `C ${hit.ratio === 1 ? "1.0" : String(hit.ratio)}` : null,
    touchedAt, observedAtUtc, timeConvention: "touchedAt = 10m bar start; observedAtUtc = that bar's close",
    touchBar: touchBar ? { startUtc: touchBar.startUtc, low: touchBar.low ?? null, source: touchBar.source ?? null } : null,
    publishFromUtc: C_WAVE_END_FIRST_PUBLISHED_UTC, publishedAtUtc: C_WAVE_END_FIRST_PUBLISHED_UTC, statusChangedAtUtc: null,
    publishBasis: "CANDIDATE_FIRST_LIVE_DEPLOY_639", scope: "MINUTE_W4_C", stateFromUtc: C_WAVE_END_STATE_FROM_UTC,
    label: `Minute (iv) C end CANDIDATE ${f2(cLow)} (${hit ? `C ${hit.ratio} level` : "C low"}): confirms on a 10m close above ${f2(confirm)}, killed on a 10m close below ${f2(cLow)}` };
  const expectedNext = { wave: "(v)", degree: "minute", direction: "UP", active: true, after: "MINUTE (iv) END",
    label: `Minute (v) UP — active while the (iv) C end candidate ${f2(cLow)} stands` };
  const submicro = { ...sb, levels, status: touchedAt ? "END_CANDIDATE" : "DEVELOPING", waveEnd, expectedNext, kill, confirm: conf };
  return { ...cards, submicro };
}
// Owner correction 2026-12-06 15:19 AZ (from 22:19Z; earlier views unchanged): a wave 4's hard limit is the wave 1 TOP, not
// the wave 3 start (6982.75 was wrong). The (i) top 7314.25 is already passed by the owner-accepted overlap, so the operative
// FLOOR / KILL is the C low: a 10m close below it = COUNT DEAD (owner recounts), not "C extending". Levels below the C low are
// not live: Minute (iv) retrace rows are BELOW_FLOOR (count dead); Submicro C targets below the floor move to belowFloorLevels
// (never offered as next levels). hardLimit.price = the operative floor; the passed (i) top is published as w1TopLimit.
// Bear case only: 7210.00 (0.5) / 6982.75 ((iii) start) may confirm a bear count; they are not wave levels.
export const MINUTE_W4_FLOOR_FROM_UTC = "2026-12-06T22:19:00Z";
export function withMinuteW4FloorV1(cards, { w1High, cLow, ii }) {
  const mk = marks("minute");
  const R = MINUTE_W4_FLOOR_FROM_UTC;
  const passedBy = tick(w1High - cLow);
  const w1TopLimit = { price: w1High, rule: "W4_NEVER_INTO_W1_TERRITORY", status: "PASSED_OWNER_ACCEPTED_OVERLAP", passedBy,
    label: `${mk[3]} hard limit = ${mk[0]} top ${f2(w1High)}: already passed by ${f2(passedBy)} (owner-accepted overlap)`, fromUtc: R };
  const floor = { price: cLow, rule: "W4_FLOOR_C_LOW_COUNT_DEAD_BELOW", fromUtc: R,
    label: `Floor / kill ${f2(cLow)} (C low): a 10m close below = count dead, owner recounts (${mk[0]} top ${f2(w1High)} already passed)` };
  const killRule = { timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(cLow)}`, price: cLow, armedFromUtc: R,
    alternate: "Count dead: owner to recount", alternateType: "COUNT_DEAD", wiredToTransitionEngine: false };
  const half = cards.minute.levels.find(l => l.ratio === 0.5)?.price ?? null;
  const bearCase = { label: `Bear case only (if the count dies): ${half === null ? "" : `${f2(half)} / `}${f2(ii)} would confirm a bear count; not wave levels`,
    levels: [...(half === null ? [] : [{ price: half, label: `${mk[3]} 0.500` }]), { price: ii, label: `${mk[2]} start` }], notWaveLevels: true };
  const dead = (l, label) => ({ ...l, status: "BELOW_FLOOR", belowFloor: true, live: false, floorLabel: label });
  const m = cards.minute, sb = cards.submicro;
  const minute = { ...m,
    levels: m.levels.map(l => (l.price < cLow ? dead(l, "below the C low: count dead") : l)),
    hardLimit: { ...floor }, floor, w1TopLimit, killRule, bearCase,
    structuralReference: cLow, structuralReferenceLabel: floor.label,
    levelsLabel: `${mk[3]} RETRACE OF ${mk[2]} ${f2(ii)} -> ${f2(m.w3High.price)} (${f2(m.w3.length)}); FLOOR ${f2(cLow)}`,
    floorFix: { fromUtc: R, label: `Owner 12/06 15:19 AZ: ${mk[3]} hard limit is the ${mk[0]} top, not the ${mk[2]} start` } };
  const live = sb.levels.filter(l => !(l.price < cLow));
  const submicro = { ...sb,
    levels: live,
    belowFloorLevels: sb.levels.filter(l => l.price < cLow).map(l => {
      const { ownerAnchorTouch, ...rest } = l;
      return dead(rest, "below the floor: not valid");
    }),
    hardLimit: { ...floor, label: `Minute ${mk[3]} floor ${f2(cLow)} (C low): 10m close below = count dead; ${mk[0]} top ${f2(w1High)} already passed` },
    floor, w1TopLimit, killRule, structuralReference: cLow, structuralReferenceLabel: floor.label,
    floorFix: minute.floorFix };
  return { ...cards, minute, submicro };
}
// Owner degree shift 2026-12-07 08:18-08:34 AZ (Master Sheet Minute History rows 34-36), from RECOUNT_1207_UTC (15:32Z); earlier views
// unchanged. The Minute (iv) count was killed 12/06 18:00 AZ and is retired here (no "(iv)" / "(v)" wording from 15:32Z).
//   Minute  : (i) 6982.50 (11/25 07:00, wick) -> 7438.25 (12/02 10:00) = 455.75; "MINUTE (ii) DOWN — CANDIDATE": one list = retrace of
//             (i) 0.236-0.786 (C targets only tag a level within 3.00 pts), HARD LIMIT 6982.50 (wave 2 never below the wave 1 start).
//             Lines (PROPOSED from 15:32Z, OWNER_APPROVED from 15:46Z = owner OK 08:46 AZ via the coordinator): kill 10m close < 6982.50; confirm 5 waves up + 10m close > 7319.75 (on the
//             cards; not wired into the A11 transition engine, which watches Micro / Submicro only).
//   Micro   : ①-⑤ complete (= Minute (i)); ⑤ = 7438.25.
//   Submicro: the Minute (ii) C leg, owner "keep same ABC levels, put ALL the fib levels for C down": B - A x 0.618 / 1.0 / 1.272 /
//             1.618 / 2.0 / 2.618, all live (no greying); C waveEnd DEVELOPING (no end until C's inner a-b-c completes).
//   Minor   : the old Minute (i)/(ii) 6899 -> 7314.25 -> 6983.75 = Minor 1 / Minor 2 (Navigator default 08:46 AZ; owner may rename).
// Touches: a level at or above the owner's C low so far (7241.25, 12/07 07:30 AZ) was reached (owner point; touchedAt = close of that
// bar, a late bound, never early); the Minute 0.236 was reached by A (close of the A bar). Closed 10m bars add later touches.
export const MINUTE_W2_RECOUNT_FROM_UTC = RECOUNT_1207_UTC;
export const MINUTE_W2_STAGE = "W2_DOWN_CANDIDATE";
export const MICRO_W5_COMPLETE_W1_STAGE = "W5_COMPLETE_PARENT_W1_END";
export const SUBMICRO_PARENT_W2_C_STAGE = "PARENT_W2_C_TARGETS";
export const MINOR_SHIFT_STAGE = "MINOR_1_2_DEGREE_SHIFT";
export const PARENT_W2_C_RATIOS = Object.freeze([0.618, 1, 1.272, 1.618, 2, 2.618]);
export const MINUTE_W2_LINES_APPROVED_FROM_UTC = "2026-12-07T15:46:00Z"; // owner OK 08:46 AZ (via the coordinator)
export const MINUTE_W2_PROPOSED_CONFIRM = 7319.75; // owner confirm line (owner OK 08:46 AZ); given by the owner, not derived from a ratio here
const rlabel = r => (Number.isInteger(r) ? r.toFixed(1) : String(r));
export function buildMinuteW2Recount1207V1({ card = {}, t = null } = {}) {
  if (!(Number(t) >= Date.parse(RECOUNT_1207_UTC))) return null;
  const need = ["minute.w1.low", "minute.w1.high", "minute.w2.a.low", "minute.w2.b.high",
    "micro.w1.low", "micro.w1.high", "micro.w2.low", "micro.w3.high", "micro.w4.low", "micro.w5.high", "minor.w1.low", "minor.w1.high", "minor.w2.low"];
  if (!need.every(r => card[r] && typeof card[r].price === "number" && Number.isFinite(card[r].price))) return null;
  const P = r => card[r].price;
  const i0 = P("minute.w1.low"), i1 = P("minute.w1.high"), a = P("minute.w2.a.low"), b = P("minute.w2.b.high");
  if (!(i1 > i0 && a < i1 && a > i0 && b > a && b < i1)) return null;
  const R = RECOUNT_1207_UTC;
  const m = marks("minute"), mm = marks("micro");
  const at = r => { const x = card[r]; return { price: x.price, dateAz: x.dateAz ?? null, timeAz: x.timeAz ?? null }; };
  const so = card["minute.w2.b.high"].legLowSoFar;
  const lowSoFar = so && typeof so.price === "number" && so.price > i0 && so.price < b ? { price: so.price, dateAz: so.dateAz ?? null, timeAz: so.timeAz ?? null,
    kind: so.kind ?? "C low so far (owner)", barCloseUtc: azBarCloseIso(so), waveEnd: false } : null;
  const iLen = tick(i1 - i0), aLen = tick(i1 - a), pctB = Math.round(((b - a) / aLen) * 100);
  const aBar = azBarCloseIso(card["minute.w2.a.low"]);
  // Submicro C ladder (B - A x ratio, established rounding).
  const cTargets = buildW4CTargetsV1({ bHigh: b, aLength: aLen, ratios: PARENT_W2_C_RATIOS }).map(l => {
    const passed = lowSoFar !== null && lowSoFar.price <= l.price && lowSoFar.barCloseUtc !== null;
    return { ...l, scenarioOnly: false, ownerChosen: true, live: true, levelType: "MINUTE_W2_C_TARGET_FROM_B_HIGH",
      ...(lowSoFar ? { ownerAnchorTouch: { type: "OWNER_C_LOW", cLow: lowSoFar.price, dateAz: lowSoFar.dateAz, timeAz: lowSoFar.timeAz,
        visibleFromUtc: R, touchedAt: lowSoFar.barCloseUtc, cLowKind: "C_LOW_SO_FAR" } } : {}),
      ...(passed ? { status: "TOUCHED", touchedAt: lowSoFar.barCloseUtc, touchedAtUtc: lowSoFar.barCloseUtc, touchEvidenceType: "OWNER_C_LOW",
        touchEvidence: { verified: false, source: "OWNER_MINUTE_II_C_LOW_SO_FAR", label: `owner C low so far ${f2(lowSoFar.price)} (${lowSoFar.dateAz} ${lowSoFar.timeAz} AZ)` } } : {}) };
  });
  // Display tags (the touch layer re-tags after closed-bar touches): TOUCHED = "passed", the highest untouched level = "next".
  const nextC = cTargets.filter(l => l.status !== "TOUCHED").sort((x, y) => y.price - x.price)[0] ?? null;
  const cLadder = cTargets.map(l => (l.status === "TOUCHED" ? { ...l, passed: true, displayTag: "passed" } : l === nextC ? { ...l, next: true, displayTag: "next" } : l));
  const retraceRaw = retraceStandardLevelsV1({ impulseStart: i0, impulseEnd: i1, cTargets, levelType: "W2_RETRACEMENT_OF_W1" });
  if (!retraceRaw) return null;
  const retrace = retraceRaw.map(l => {
    if (a <= l.price) return { ...l, status: "TOUCHED", touchedAt: aBar, touchEvidenceType: "OWNER_A_LOW",
      touchEvidence: { verified: false, evidenceClass: "OWNER_A_LOW", rule: "LEVEL_AT_OR_ABOVE_OWNER_A_LOW", aLow: a } };
    if (lowSoFar && lowSoFar.price <= l.price) return { ...l, status: "TOUCHED", touchedAt: lowSoFar.barCloseUtc, touchEvidenceType: "OWNER_C_LOW_SO_FAR",
      touchEvidence: { verified: false, evidenceClass: "OWNER_C_LOW_SO_FAR", rule: "LEVEL_AT_OR_ABOVE_OWNER_C_LOW_SO_FAR", cLowSoFar: lowSoFar.price } };
    return l;
  });
  const hardLimit = { price: i0, rule: "W2_NEVER_BEYOND_W1_START", label: `HARD LIMIT ${f2(i0)}: ${m[1]} never below the ${m[0]} start (wave 2 never below the wave 1 start)` };
  // Point in time (Sentinel #655): the lines are PROPOSED from 15:32Z and OWNER_APPROVED from the owner's 08:46 AZ OK (15:46Z, via the
  // coordinator). On the cards only; not in the A11 transition engine.
  const ok = Number(t) >= Date.parse(MINUTE_W2_LINES_APPROVED_FROM_UTC);
  const lineStatus = ok ? "OWNER_APPROVED" : "PROPOSED";
  const lineTag = ok ? "" : " (proposed, pending owner OK)";
  const approval = ok ? { ownerApprovedAz: "2026-12-07 08:46", ownerApprovedFromUtc: MINUTE_W2_LINES_APPROVED_FROM_UTC } : { pendingOwnerOk: true };
  const killRule = { timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(i0)}`, price: i0, status: lineStatus, ...approval, proposedFromUtc: R,
    label: `Kill: 10m close below ${f2(i0)} = count dead, owner recounts${lineTag}`, alternate: "Count dead: owner to recount", alternateType: "COUNT_DEAD", wiredToTransitionEngine: false };
  const confirmRule = { timeframe: "10m", type: "FIVE_WAVES_UP_AND_CLOSE_ABOVE", price: MINUTE_W2_PROPOSED_CONFIRM, status: lineStatus, ...approval, proposedFromUtc: R,
    rule: `5 waves up + 10m close above ${f2(MINUTE_W2_PROPOSED_CONFIRM)}`, label: `Confirm: 5 waves up + 10m close above ${f2(MINUTE_W2_PROPOSED_CONFIRM)}${lineTag}`, wiredToTransitionEngine: false };
  const abc = { a: { start: i1, end: a, length: aLen }, b: { price: b, percentOfA: pctB },
    c: { status: "IN_PROGRESS", lowSoFar: lowSoFar ? lowSoFar.price : null, lowSoFarDateAz: lowSoFar?.dateAz ?? null, lowSoFarTimeAz: lowSoFar?.timeAz ?? null },
    label: `${m[1]} ABC: A ${f2(i1)} -> ${f2(a)} (${f2(aLen)}), B ${f2(b)} (${pctB}% of A), C down${lowSoFar ? ` (low so far ${f2(lowSoFar.price)})` : ""}` };
  const legs = { aLow: { ...at("minute.w2.a.low"), ownerValue: true, publishFromUtc: R }, bHigh: { ...at("minute.w2.b.high"), ownerValue: true,
    correctionType: card["minute.w2.b.high"].correctionType ?? null, publishFromUtc: R }, cLowSoFar: lowSoFar ? { ...lowSoFar, ownerValue: true, publishFromUtc: R } : null };
  const waveEndDev = { status: "DEVELOPING", price: null, level: null, touchedAt: null, observedAtUtc: null, publishFromUtc: R, publishedAtUtc: R, statusChangedAtUtc: null };
  const common = { recountFromUtc: R, publishFromUtc: R, publishedAtUtc: R, noExecution: true, noPermissionCreated: true };
  const minute = {
    degree: "minute", activeWave: "W2", direction: "DOWN", stage: MINUTE_W2_STAGE,
    headline: `MINUTE ${m[1]} DOWN — CANDIDATE`,
    parentDegree: "minor", parentWave: null, parentLabel: "Minor (wave name owner to confirm)", parentConfirmed: false,
    w1: { low: at("minute.w1.low"), high: at("minute.w1.high"), length: iLen }, w2Low: null, w2CompletionConfirmed: false,
    w2ALow: legs.aLow, w2BHigh: legs.bHigh, w2CLowSoFar: legs.cLowSoFar, w2Pattern: legs.bHigh.correctionType,
    waves: [
      { wave: 0, mark: "(0)", from: null, to: at("minute.w1.low"), length: null, status: "COMPLETE" },
      { wave: 1, mark: m[0], from: at("minute.w1.low"), to: at("minute.w1.high"), length: iLen, status: "COMPLETE" },
      { wave: 2, mark: m[1], from: { price: i1 }, to: null, length: null, status: "IN_PROGRESS" },
    ],
    abc, fibMethod: "W2_DOWN_RETRACEMENT_OF_W1", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levelsLabel: `${m[1]} RETRACE OF ${m[0]} ${f2(i0)} -> ${f2(i1)} (${f2(iLen)}); HARD LIMIT ${f2(i0)}`,
    levels: retrace,
    retraceStandard: { fromUtc: R, ratios: [0.236, 0.382, 0.5, 0.618, 0.786], confirmPoints: C_CONFIRM_POINTS, cTagsAfterB: true,
      label: "One list: retracement of the prior impulse + hard limit; C targets only tag the nearest level within 3.00 pts" },
    cTargets: { status: "C_DOWN_FROM_OWNER_B", fibMethod: "W2_C_DOWN_B_HIGH_MINUS_A_LENGTH_TIMES_RATIO", ratios: [...PARENT_W2_C_RATIOS], levels: cTargets,
      label: `C down from B ${f2(b)}: B - A ${f2(aLen)} x ratio (shown on the Submicro card)`, internalOnly: true },
    hardLimit, killRule, confirmRule, waveEnd: { ...waveEndDev, wave: "W2", label: `${m[1]} end: none yet (C in progress)` },
    structuralReference: i0, structuralReferenceLabel: hardLimit.label,
    earlyWarning: null, earlyWarningLabel: null,
    innerDegree: { degree: "micro", label: `Minute ${m[0]} = Micro ${mm[0]}-${mm[4]} (${f2(P("micro.w1.low"))} -> ${f2(i1)})` },
    completionRule: `${m[1]} is complete only when C's inner a-b-c is done (owner confirms)`,
    next: { status: "AWAITING_W2_END", label: `Minute ${m[2]} UP after ${m[1]} completes (owner confirms)`, levels: [] },
    retired: { count: "Minute (iv) / (v) (12/06)", killedAz: "2026-12-06 18:00", label: "Minute (iv)/(v) count retired: killed 12/06 18:00 AZ" },
    completionConfirmed: false, source: card["minute.w2.b.high"].sourceId, ...common,
  };
  const p5 = card["micro.w5.high"], p4 = card["micro.w4.low"], p3 = card["micro.w3.high"], p2 = card["micro.w2.low"], p1h = card["micro.w1.high"], p1l = card["micro.w1.low"];
  const mlen = { 1: tick(p1h.price - p1l.price), 3: tick(p3.price - p2.price), 5: tick(p5.price - p4.price) };
  const micro = {
    degree: "micro", activeWave: "W5", direction: "UP", stage: MICRO_W5_COMPLETE_W1_STAGE,
    headline: `MICRO ${mm[4]} COMPLETE AT ${f2(p5.price)} = MINUTE ${m[0]} END — MINUTE ${m[1]} DOWN`,
    parentDegree: "minute", parentWave: "W1", parentLabel: `Minute ${m[0]}`, parentConfirmed: true,
    w1: { low: at("micro.w1.low"), high: at("micro.w1.high"), length: mlen[1] }, w2Low: at("micro.w2.low"), w2CompletionConfirmed: true,
    w3High: at("micro.w3.high"), w3: { length: mlen[3] }, w3CompletionConfirmed: true, w4Low: at("micro.w4.low"), w4CompletionConfirmed: true, w5High: at("micro.w5.high"),
    waves: [
      { wave: 1, mark: mm[0], from: at("micro.w1.low"), to: at("micro.w1.high"), length: mlen[1], status: "COMPLETE" },
      { wave: 2, mark: mm[1], from: { price: p1h.price }, to: at("micro.w2.low"), length: tick(p1h.price - p2.price), status: "COMPLETE" },
      { wave: 3, mark: mm[2], from: { price: p2.price }, to: at("micro.w3.high"), length: mlen[3], status: "COMPLETE" },
      { wave: 4, mark: mm[3], from: { price: p3.price }, to: at("micro.w4.low"), length: tick(p3.price - p4.price), status: "COMPLETE" },
      { wave: 5, mark: mm[4], from: { price: p4.price }, to: at("micro.w5.high"), length: mlen[5], status: "COMPLETE" },
    ],
    ruleNote: `${mm[2]} ${f2(mlen[3])} < ${mm[0]} ${f2(mlen[1])}, so ${mm[4]} < ${mm[2]}: ${mm[4]} ${f2(mlen[5])} passes; ${mm[3]} ${f2(p4.price)} stayed above the ${mm[0]} high ${f2(p1h.price)} (no overlap)`,
    fibMethod: null, levels: [], targetsPublished: false,
    waveEnd: { status: "COMPLETE", price: p5.price, wave: "W5", dateAz: p5.dateAz ?? null, timeAz: p5.timeAz ?? null, publishedAtUtc: R, publishFromUtc: R,
      label: `Micro ${mm[4]} high ${f2(p5.price)} = Minute ${m[0]} end (${mmdd(p5)} ${p5.timeAz ?? "time unknown"} AZ, owner)` },
    ...(p1l.price !== i0 ? { startNote: `Micro ${mm[0]} start ${f2(p1l.price)} vs Minute ${m[0]} start ${f2(i0)} (same 11/25 07:00 pivot): owner to confirm` } : {}),
    structuralReference: null, structuralReferenceLabel: `Micro count complete; the next Micro waves sit inside Minute ${m[1]} (not labelled by the owner)`,
    nesting: { parentLabel: `Minute ${m[0]}`, status: "PARENT_WAVE_COMPLETE", label: `Micro ${mm[0]}-${mm[4]} = Minute ${m[0]}` },
    next: { status: "INSIDE_PARENT_W2", label: `Micro waves inside Minute ${m[1]}: not labelled by the owner`, levels: [] },
    completionConfirmed: false, source: p5.sourceId, ...common,
  };
  const submicro = {
    degree: "submicro", activeWave: "C", direction: "DOWN", stage: SUBMICRO_PARENT_W2_C_STAGE,
    headline: `SUBMICRO — MINUTE ${m[1]} C DOWN: ALL C FIBS (B ${f2(b)} - A ${f2(aLen)} x RATIO)`,
    parentDegree: "minute", parentWave: "W2", parentLabel: `Minute ${m[1]} C`, parentConfirmed: true,
    ownerCardChoice: { decidedAz: "2026-12-07 08:34", label: `Owner: keep the same ABC levels, put ALL the fib levels for C down (Minute ${m[1]} C)` },
    abc, parentPattern: legs.bHigh.correctionType, parentLegs: legs,
    waves: [
      { wave: "A", mark: "A", from: { price: i1 }, to: at("minute.w2.a.low"), length: aLen, status: "COMPLETE" },
      { wave: "B", mark: "B", from: { price: a }, to: at("minute.w2.b.high"), length: tick(b - a), status: "COMPLETE" },
      { wave: "C", mark: "C", from: { price: b }, to: null, length: null, status: "IN_PROGRESS" },
    ],
    fibMethod: "W2_C_DOWN_B_HIGH_MINUS_A_LENGTH_TIMES_RATIO", fibSource: "engine22.buildW4CTargetsV1",
    levelsLabel: `C TARGETS: B ${f2(b)} - A ${f2(aLen)} x RATIO (all live)`,
    levels: cLadder,
    hardLimit: { ...hardLimit, label: `Minute ${m[1]} hard limit ${f2(i0)} (${m[0]} start)` }, killRule, confirmRule,
    kill: { price: i0, timeframe: "10m", type: "CLOSE_BELOW", rule: killRule.rule, status: lineStatus, result: "Count dead: owner to recount" },
    confirm: { price: MINUTE_W2_PROPOSED_CONFIRM, timeframe: "10m", type: "FIVE_WAVES_UP_AND_CLOSE_ABOVE", rule: confirmRule.rule, status: lineStatus, result: `Minute ${m[1]} complete, Minute ${m[2]} UP` },
    waveEnd: { ...waveEndDev, wave: "C", scope: "MINUTE_W2_C", stateFromUtc: R,
      label: `Minute ${m[1]} C: DEVELOPING, no end candidate (no C end until C's inner a-b-c completes)` },
    status: "DEVELOPING",
    expectedNext: { wave: m[2], degree: "minute", direction: "UP", active: false, after: `MINUTE ${m[1]} END (C inner a-b-c complete; owner confirms)`,
      label: `Minute ${m[2]} UP — only after Minute ${m[1]} ends (owner confirms)` },
    structuralReference: i0, structuralReferenceLabel: `Minute ${m[0]} start ${f2(i0)}: hard limit`,
    earlyWarning: null, earlyWarningLabel: null,
    next: { status: "AWAITING_C_END", label: `Minute ${m[2]} UP after Minute ${m[1]} completes (owner confirms)`, levels: [] },
    completionConfirmed: false, source: card["minute.w2.b.high"].sourceId, ...common,
  };
  const n1 = card["minor.w1.low"], n1h = card["minor.w1.high"], n2 = card["minor.w2.low"];
  const minor = {
    degree: "minor", activeWave: null, direction: null, stage: MINOR_SHIFT_STAGE,
    headline: `MINOR 1 / MINOR 2: ${String(n1.price)} -> ${f2(n1h.price)} -> ${f2(n2.price)}; NOW MINUTE ${m[1]} DOWN`,
    labelStatus: "NAVIGATOR_DEFAULT_OWNER_MAY_RENAME",
    parentDegree: "intermediate", parentWave: "W1", parentLabel: "Intermediate (1)", parentConfirmed: true,
    start: { price: n1.price, dateAz: n1.dateAz ?? null, timeAz: n1.timeAz ?? null },
    waves: [
      { wave: 1, mark: "1", from: at("minor.w1.low"), to: at("minor.w1.high"), length: tick(n1h.price - n1.price), status: "COMPLETE", nameStatus: "NAVIGATOR_DEFAULT_OWNER_MAY_RENAME" },
      { wave: 2, mark: "2", from: { price: n1h.price }, to: at("minor.w2.low"), length: tick(n1h.price - n2.price), status: "COMPLETE", nameStatus: "NAVIGATOR_DEFAULT_OWNER_MAY_RENAME" },
    ],
    note: `Old Minute ${m[0]}/${m[1]} moved up a degree (owner 12/07); names Minor 1 / 2 = Navigator default, the owner may rename. The Minor wave that holds Minute ${m[0]}-${m[1]}: not named by the owner.` +
      (n2.price !== i0 ? ` Minor 2 low ${f2(n2.price)} vs Minute (0) ${f2(i0)} (same 11/25 07:00 pivot): owner to confirm.` : ""),
    structuralReference: n1.price, structuralReferenceLabel: `Minor 1 start ${f2(n1.price)} (Primary W4 low)`,
    levels: [], targetsPublished: false,
    completionConfirmed: false, source: n2.sourceId, ...common,
  };
  return { minute, micro, submicro, minor };
}
// Owner 2026-12-08 06:12 AZ ("put next levels to look for in minute 3 up and submicro 1 up in strategy card"), from RECOUNT_1208_UTC
// (13:12Z); earlier views unchanged. Built on the 12/07 cards (base = buildMinuteW2Recount1207V1).
//   Minute  : "MINUTE (ii) C END CANDIDATE 7209.50 — MINUTE (iii) UP CANDIDATE". Main list = (iii) targets from the C low = (i) length x
//             1.0 / 1.272 / 1.618 / 2.0 / 2.618. Hurdles: confirm line (5 up + 10m close above), B, (i) top ((iii) must exceed). MUST HOLD
//             the C low (10m close below = C not done -> C 2.0 / (ii) 0.618). The (ii) retrace stays only as a backstop (w2Backstop);
//             kill / hard limit unchanged (10m close below the (i) start). Status CANDIDATE, owner confirms.
//   Submicro: "SUBMICRO 1 UP (candidate) C low -> 1 high — SUBMICRO 2 DOWN in motion". Only the Submicro 2 fibs (owner rule: a wave in
//             motion shows only its own fibs): retrace of Submicro 1, hard limit = Submicro 1 start. Low so far = owner point, stepped
//             down from closed 10m bars in the touch layer. next = Submicro 3 up targets from the running low (must exceed the 1 high).
//             waveEnd = the Minute (ii) C wave end of #662 (scope MINUTE_W2_C, unchanged); its inputs ride along in minuteW2C.
export const MINUTE_III_RECOUNT_FROM_UTC = RECOUNT_1208_UTC;
export { MINUTE_W3_CANDIDATE_STAGE, SUBMICRO_W2_IN_W3_STAGE };
export function buildMinuteIiiSubmicro2Cards1208V1({ card = {}, t = null, base = null } = {}) {
  if (!(Number(t) >= Date.parse(RECOUNT_1208_UTC)) || !base?.minute || !base?.submicro) return null;
  // From 22:03Z (owner 15:03 AZ) the Submicro 1 / 2 points are superseded by the Subminute A-B-C: the Minute card stays, the Submicro card
  // is neutral and the Subminute card carries the live count (buildSubminuteAbc1208V1).
  const sub = Number(t) >= Date.parse(SUBMINUTE_ABC_1208_UTC);
  const need = sub ? ["minute.w2.c.low"] : ["minute.w2.c.low", "submicro.s1.high", "submicro.s2.low"];
  if (!need.every(r => card[r] && typeof card[r].price === "number" && Number.isFinite(card[r].price))) return null;
  const P = r => card[r].price;
  const i0 = base.minute.w1.low.price, i1 = base.minute.w1.high.price, iLen = base.minute.w1.length;
  const a = base.minute.w2ALow.price, b = base.minute.w2BHigh.price;
  const c = P("minute.w2.c.low"), s1 = sub ? null : P("submicro.s1.high"), s2 = sub ? null : P("submicro.s2.low");
  const ms = r => { const x = parseOwnerAnchorAzTimeV1(card[r].dateAz, card[r].timeAz); return x.timeValid ? x.ms : NaN; };
  // Fail closed: C below B and A, above the (i) start; Submicro 1 high above C and after it; Submicro 2 low between them and after the 1 high.
  if (!(c > i0 && c < a && c < b)) return null;
  if (!sub && !(s1 > c && s2 > c && s2 < s1 && ms("minute.w2.c.low") < ms("submicro.s1.high") && ms("submicro.s1.high") < ms("submicro.s2.low"))) return null;
  const R = RECOUNT_1208_UTC;
  const m = marks("minute"), sm = marks("submicro");
  const at = r => { const x = card[r]; return { price: x.price, dateAz: x.dateAz ?? null, timeAz: x.timeAz ?? null }; };
  const common = { recountFromUtc: R, publishFromUtc: R, publishedAtUtc: R, noExecution: true, noPermissionCreated: true };
  const cBar = azBarCloseIso(card["minute.w2.c.low"]);
  const cPoint = { ...at("minute.w2.c.low"), barCloseUtc: cBar, waveEndStatus: card["minute.w2.c.low"].waveEndStatus ?? "CANDIDATE", ownerValue: true, publishFromUtc: R };
  const ladder = base.submicro.levels; // Minute (ii) C ladder (B - A x ratio), kept for the C wave end and the must-hold fallbacks
  const ret = base.minute.levels; // Minute (ii) retrace of (i): backstop only
  const lv = (list, r) => list.find(l => l.ratio === r)?.price ?? null;
  const c2 = lv(ladder, 2), r618 = lv(ret, 0.618);
  // ---- Minute (iii) UP candidate.
  const iii = extensionTargetsV1({ origin: i0, w1High: i1, w2Low: c, levelType: "W3_UP_EXTENSION_FROM_W2_C_LOW" });
  if (!iii) return null;
  const confirmPx = base.minute.confirmRule.price;
  const hurdles = [
    { key: "confirm", price: confirmPx, kind: "CONFIRM_W2_DONE", rule: `5 waves up + 10m close above ${f2(confirmPx)}`, label: `${f2(confirmPx)}: confirms ${m[1]} done (5 waves up + 10m close above)` },
    { key: "b", price: b, kind: "W2_B_HIGH", label: `${f2(b)}: ${m[1]} B high` },
    { key: "w1Top", price: i1, kind: "W1_TOP_MUST_EXCEED", label: `${f2(i1)}: ${m[0]} top — ${m[2]} must exceed it` },
  ];
  const mustHold = { price: c, timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(c)}`, status: "WATCHING",
    result: `C not done${c2 !== null || r618 !== null ? ` -> ${[c2, r618].filter(x => x !== null).map(f2).join(" / ")}` : ""}`,
    nextIfBroken: [...(c2 !== null ? [{ price: c2, label: `${m[1]} C 2.0` }] : []), ...(r618 !== null ? [{ price: r618, label: `${m[1]} 0.618` }] : [])],
    label: `MUST HOLD ${f2(c)}: a 10m close below = ${m[1]} C not done${c2 !== null || r618 !== null ? ` -> ${[c2, r618].filter(x => x !== null).map(f2).join(" / ")}` : ""}`,
    notAKill: true, stopsNewTrades: true, stopsNewTradesLabel: "Not the Minute kill line, but a 10m close below stops new trades under Rule C1 (P10)", wiredToTransitionEngine: false };
  const bm = base.minute;
  const minute = {
    degree: "minute", activeWave: "W3", direction: "UP", stage: MINUTE_W3_CANDIDATE_STAGE,
    headline: `MINUTE ${m[1]} C END CANDIDATE ${f2(c)} — MINUTE ${m[2]} UP CANDIDATE`,
    status: "CANDIDATE", countStatus: "CANDIDATE_OWNER_CONFIRMS",
    parentDegree: bm.parentDegree, parentWave: bm.parentWave, parentLabel: bm.parentLabel, parentConfirmed: bm.parentConfirmed,
    w1: bm.w1, w2Low: { ...at("minute.w2.c.low"), status: "CANDIDATE" }, w2CompletionConfirmed: false,
    w2ALow: bm.w2ALow, w2BHigh: bm.w2BHigh, w2CLow: cPoint, w2Pattern: bm.w2Pattern,
    waves: [
      ...bm.waves.filter(w => w.wave !== 2),
      { wave: 2, mark: m[1], from: { price: i1 }, to: at("minute.w2.c.low"), length: tick(i1 - c), status: "END_CANDIDATE" },
      { wave: 3, mark: m[2], from: at("minute.w2.c.low"), to: null, length: null, status: "CANDIDATE" },
    ],
    abc: { ...bm.abc, c: { ...bm.abc.c, status: "END_CANDIDATE", low: c, lowDateAz: card["minute.w2.c.low"].dateAz ?? null, lowTimeAz: card["minute.w2.c.low"].timeAz ?? null },
      label: `${m[1]} ABC: A ${f2(i1)} -> ${f2(a)} (${f2(bm.abc.a.length)}), B ${f2(b)} (${bm.abc.b.percentOfA}% of A), C end CANDIDATE ${f2(c)}` },
    fibMethod: "W3_UP_EXTENSION_FROM_W2_C_LOW", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levelsLabel: `${m[2]} TARGETS FROM ${f2(c)} = ${m[0]} ${f2(iLen)} x RATIO`,
    levels: iii, targetRatios: [...NEXT_TARGET_RATIOS],
    hurdles, mustHold,
    w2Backstop: { levels: ret, hardLimit: bm.hardLimit.price, display: "SMALL_BACKSTOP_LINE",
      label: `${m[1]} retrace backstop: ${ret.map(l => `${l.ratio} ${f2(l.price)}`).join(" / ")}; hard limit ${f2(bm.hardLimit.price)}` },
    hardLimit: bm.hardLimit, killRule: bm.killRule, confirmRule: bm.confirmRule,
    waveEnd: { status: "CANDIDATE", wave: "W2", price: c, touchedAt: cBar, observedAtUtc: cBar, publishFromUtc: R, publishedAtUtc: R, statusChangedAtUtc: R,
      ownerConfirms: true, autoConfirm: false, label: `${m[1]} C end CANDIDATE ${f2(c)} (owner 12/08 06:12 AZ): confirm 5 waves up + 10m close above ${f2(confirmPx)}; owner confirms` },
    structuralReference: c, structuralReferenceLabel: mustHold.label,
    earlyWarning: null, earlyWarningLabel: null,
    innerDegree: sub ? { degree: "subminute", label: `${m[2]} inside: Subminute (A)-(B)-(C) after the ${m[1]} low, then Subminute (1) up (candidate), (2) down in motion (owner 12/08 15:03 AZ)` }
      : { degree: "submicro", label: `${m[2]} inside: Submicro 1 up ${f2(c)} -> ${f2(s1)} (candidate), Submicro 2 down in motion` },
    completionRule: `${m[1]} is done only on 5 waves up + a 10m close above ${f2(confirmPx)} (owner confirms); ${m[2]} must exceed the ${m[0]} top ${f2(i1)}`,
    next: { status: "W3_UP_CANDIDATE", label: `${m[2]} UP targets from ${f2(c)} (candidate; owner confirms)`, levels: iii },
    previousView: { stage: bm.stage, fromUtc: bm.recountFromUtc, untilUtc: R },
    completionConfirmed: false, source: card["minute.w2.c.low"].sourceId, ...common,
  };
  if (sub) {
    const ov = withOwnerInvalidation1208V1({ minute, submicro: null, card, t, c, i0 });
    // Owner 12/09 10:51 AZ (from 17:51Z; P15): the Submicro card is the live one again (A-B-C-D-E waiting on direction); Subminute = (0).
    // The Minute card is unchanged. Gated on the owner points being in force (a file without them keeps the 22:03Z cards).
    if (Number(t) >= Date.parse(TRIANGLE_1209_UTC) && SUBMICRO_TRIANGLE_ROLES.some(r => card[r])) {
      const triangle = buildSubmicroTriangleWait1209V1({ card, t, c, minute: ov.minute, override: ov.override ?? null, base: base.submicro, cPoint, ladder, ret });
      return { minute: ov.minute, micro: base.micro, submicro: triangle, minor: base.minor, subminute: subminuteNoOwnerCount1209V1() };
    }
    const subminute = buildSubminuteAbc1208V1({ card, t, c, minute: ov.minute, override: ov.override ?? null });
    const neutral = submicroSupersededCard1208V1({ base: base.submicro, card, cPoint, ladder, ret, subminuteOk: Boolean(subminute) });
    return { minute: ov.minute, micro: base.micro, submicro: neutral, minor: base.minor, subminute, subminuteExpected: true };
  }
  // ---- Submicro 1 up (candidate) / Submicro 2 down in motion.
  const sLen = tick(s1 - c);
  const s2Bar = azBarCloseIso(card["submicro.s2.low"]);
  const lowSoFar = { ...at("submicro.s2.low"), barCloseUtc: s2Bar, kind: "Submicro 2 low so far (owner)", runningPoint: true, waveEnd: false, ownerValue: true, publishFromUtc: R };
  const raw = retraceStandardLevelsV1({ impulseStart: c, impulseEnd: s1, levelType: "W2_RETRACEMENT_OF_W1" });
  if (!raw) return null;
  // Levels at or above the owner low so far were reached by it (touchedAt = close of that bar, a late bound, never early).
  const levels = raw.map(l => (s2 <= l.price ? { ...l, status: "TOUCHED", touchedAt: s2Bar, touchedAtUtc: s2Bar, touchEvidenceAvailable: true, touchEvidenceType: "OWNER_W2_LOW_SO_FAR",
    touchEvidenceSource: "OWNER_W2_LOW_SO_FAR",
    touchEvidence: { verified: false, evidenceClass: "OWNER_W2_LOW_SO_FAR", rule: "LEVEL_AT_OR_ABOVE_OWNER_W2_LOW_SO_FAR", lowSoFar: s2 } } : l));
  const s3 = extensionTargetsV1({ origin: c, w1High: s1, w2Low: s2, levelType: "NEXT_W3_UP_FROM_W2_LOW_SO_FAR" }) ?? [];
  const hardLimit = { price: c, rule: "W2_NEVER_BEYOND_W1_START", label: `HARD LIMIT ${f2(c)}: Submicro 2 never below the Submicro 1 start (= ${m[1]} C low)` };
  const brokenTo = [c2, r618].filter(x => x !== null).map(f2).join(" / ");
  const killRule = { timeframe: "10m", type: "CLOSE_BELOW", price: c, rule: `10m close below ${f2(c)}`, armedFromUtc: R, status: "OWNER_GIVEN",
    label: `10m close below ${f2(c)} = Submicro 1 broken: ${m[1]} C not done${brokenTo ? ` -> ${brokenTo}` : ""}`,
    alternate: `${m[1]} C not done${brokenTo ? ` -> ${brokenTo}` : ""} (owner recounts)`, alternateType: "PARENT_W2_C_NOT_DONE", wiredToTransitionEngine: false };
  const bs = base.submicro;
  const submicro = {
    degree: "submicro", activeWave: "W2", direction: "DOWN", stage: SUBMICRO_W2_IN_W3_STAGE,
    headline: `SUBMICRO 1 UP (candidate) ${f2(c)} → ${f2(s1)} (${mmdd(card["submicro.s1.high"])} ${card["submicro.s1.high"].timeAz} AZ, ${f2(sLen)} pts) — SUBMICRO 2 DOWN in motion`,
    parentDegree: "minute", parentWave: "W3", parentLabel: `Minute ${m[2]} (candidate)`, parentConfirmed: false,
    ownerCardChoice: { decidedAz: "2026-12-08 06:12", label: "Owner: a wave in motion shows only its own fibs (Submicro 2 retrace) + NEXT Submicro 3 up" },
    w1: { low: at("minute.w2.c.low"), high: at("submicro.s1.high"), length: sLen }, w1Status: "CANDIDATE",
    w2Low: null, w2LowSoFar: lowSoFar, w2CompletionConfirmed: false,
    waves: [
      { wave: 1, mark: sm[0], from: at("minute.w2.c.low"), to: at("submicro.s1.high"), length: sLen, status: "CANDIDATE" },
      { wave: 2, mark: sm[1], from: { price: s1 }, to: null, length: null, status: "IN_PROGRESS" },
    ],
    fibMethod: "W2_DOWN_RETRACEMENT_OF_W1", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levelsLabel: `SUBMICRO 2 RETRACE OF 1 ${f2(c)} -> ${f2(s1)} (${f2(sLen)}); HARD LIMIT ${f2(c)}`,
    levels,
    retraceStandard: { fromUtc: R, ratios: [0.236, 0.382, 0.5, 0.618, 0.786], label: "Wave in motion: only its own fibs (retracement of Submicro 1) + hard limit" },
    hardLimit, killRule,
    kill: { price: c, timeframe: "10m", type: "CLOSE_BELOW", rule: killRule.rule, status: killRule.status, result: killRule.alternate },
    next: { status: "NEXT_SUBMICRO_3_UP", wave: sm[2], label: `NEXT: Submicro 3 up from the Submicro 2 low ${f2(s2)} = low + ${f2(sLen)} x RATIO (recomputed from the running low)`,
      fromLow: s2, fromLowSource: "OWNER_SUBMICRO_2_LOW_SO_FAR", length: sLen, levels: s3, ratios: [...NEXT_TARGET_RATIOS],
      mustExceed: { price: s1, label: `Submicro 3 must exceed ${f2(s1)} (Submicro 1 high)` },
      note: "Bounce overlaps: could be an a-b-c (owner)" },
    waveEnd: bs.waveEnd,
    minuteW2C: { parentLegs: bs.parentLegs, abc: bs.abc, kill: bs.kill, confirm: bs.confirm, levels: ladder, retrace: ret, cLowOwner: cPoint,
      label: `Minute ${m[1]} C wave end (12/07 #662, scope MINUTE_W2_C): kept; inputs only (C ladder + (ii) retrace)` },
    status: "W2_IN_PROGRESS",
    expectedNext: { wave: sm[2], degree: "submicro", direction: "UP", active: true, after: "SUBMICRO 2 LOW (owner confirms)",
      label: `Submicro 3 UP after Submicro 2 ends — must exceed ${f2(s1)}` },
    structuralReference: c, structuralReferenceLabel: hardLimit.label,
    earlyWarning: null, earlyWarningLabel: null,
    completionRule: "Submicro 2 is done only when the owner confirms its low (bounce overlaps: could be an a-b-c)",
    previousView: { stage: bs.stage, fromUtc: bs.recountFromUtc, untilUtc: R },
    completionConfirmed: false, source: card["submicro.s1.high"].sourceId, ...common,
  };
  const ov = withOwnerInvalidation1208V1({ minute, submicro, card, t, c, i0 });
  return { minute: ov.minute, micro: base.micro, submicro: ov.submicro, minor: base.minor };
}
// Owner 2026-12-08 08:41 AZ ("lets make the invalidation zone 7190 not 7209"), from OWNER_INVALIDATION_1208_UTC (15:41Z): an OWNER OVERRIDE
// (owner anchor minute.w2.invalidation = data, not a new rule type) of the line both cards watch. The Minute MUST HOLD and the Submicro 2
// hard limit / kill (same field names and shapes the #672 count gate reads) move from the (ii) C low (rule-based wave-2 limit) to the owner
// value; the C low stays on the cards as the rule-based reference. 10m close below = Minute (ii) C not done / count wrong, owner to recount;
// a wick = flag only; between the line and the C low the C extends (applyOwnerPriceTouchesV1). Minute kill (6982.50) unchanged. Before 15:41Z,
// or with no valid owner line (must sit below the C low and above the (i) start), the cards are returned unchanged (byte-identical).
export const OWNER_INVALIDATION_FROM_UTC = OWNER_INVALIDATION_1208_UTC;
export const OWNER_INVALIDATION_RESULT = "Minute (ii) C not done / count wrong, owner to recount";
export function withOwnerInvalidation1208V1({ minute, submicro, card = {}, t = null, c = null, i0 = null } = {}) {
  const a = card["minute.w2.invalidation"], from = Date.parse(OWNER_INVALIDATION_1208_UTC);
  const p = a && typeof a.price === "number" && Number.isFinite(a.price) ? a.price : null;
  if (!(Number(t) >= from) || p === null || !(Date.parse(a.publishFromUtc ?? "") <= Number(t)) || !(p < c && p > i0)) return { minute, submicro, override: null };
  const when = `owner ${mmdd(a)} ${a.timeAz} AZ`;
  const name = `owner invalidation ${f2(p)} (${when})`;
  const ruleBased = { price: c, rule: "W2_NEVER_BEYOND_W1_START",
    label: `${f2(c)} = Minute (ii) C low (rule-based wave-2 limit); the owner moved invalidation to ${f2(p)} (${when})` };
  const override = { price: p, label: name, fromUtc: OWNER_INVALIDATION_1208_UTC, anchorId: a.anchorId ?? null, sourceId: a.sourceId ?? null,
    ownerQuote: a.ownerQuote ?? null, lineType: a.lineType ?? null, replaces: c, ownerValue: true };
  const rule = `10m close below ${f2(p)}`;
  const mLabel = `MUST HOLD — ${name}: a 10m close below = ${OWNER_INVALIDATION_RESULT}; a wick below = flag only`;
  const outMinute = {
    ...minute,
    // Watched from the owner time (Sentinel #690 B3): no break of this line is dated before the owner set it.
    mustHold: { ...minute.mustHold, price: p, rule, result: OWNER_INVALIDATION_RESULT, label: mLabel, armedFromUtc: OWNER_INVALIDATION_1208_UTC,
      ownerOverride: override, ruleBasedLine: ruleBased },
    ownerInvalidation: override,
    structuralReference: p, structuralReferenceLabel: mLabel,
  };
  const sLabel = `OWNER INVALIDATION ${f2(p)} (${when}): a 10m close below = ${OWNER_INVALIDATION_RESULT}`;
  const killRule = !submicro ? null : { ...submicro.killRule, price: p, rule, label: `${rule} = ${OWNER_INVALIDATION_RESULT}`, alternate: OWNER_INVALIDATION_RESULT, armedFromUtc: OWNER_INVALIDATION_1208_UTC,
    ownerOverride: override, ruleBasedLine: ruleBased };
  const outSubmicro = !submicro ? null : {
    ...submicro,
    levelsLabel: `SUBMICRO 2 RETRACE OF 1 ${f2(c)} -> ${f2(submicro.w1.high.price)} (${f2(submicro.w1.length)}); OWNER INVALIDATION ${f2(p)} (C low ${f2(c)})`,
    hardLimit: { price: p, rule: "OWNER_INVALIDATION_OVERRIDE", label: sLabel, ownerOverride: override, ruleBasedLimit: ruleBased },
    killRule,
    kill: { ...submicro.kill, price: p, rule, result: OWNER_INVALIDATION_RESULT },
    ownerInvalidation: override,
    structuralReference: p, structuralReferenceLabel: sLabel,
  };
  return { minute: outMinute, submicro: outSubmicro, override };
}
// Owner 2026-12-08 15:03 AZ ("update strategy cards subminute", chart; WAVE_RULES P14 "label A-B-C before wave 1"), from SUBMINUTE_ABC_1208_UTC
// (22:03Z); earlier views unchanged. Small builder under the existing rules (DESIGN_COUNT_ENGINE_V2 §7 "Until P4"); every number from the
// owner anchors (subminute.*) and the one Fib engine.
//   Subminute card: (A) first low / (B) first bounce high / (C) higher retest low after the Minute (ii) low (all CANDIDATE), Subminute (1)
//   up from (C) (candidate), (2) down in motion. A wave in motion shows only its own fibs: the (2) retracement of (1) + hard limit (C);
//   NEXT row = (3) up from the running (2) low (must exceed the (1) top). P5 completion levels for the (C) end. The only line the count
//   gate reads: kill = the owner line 7190.00 (owner 08:41 AZ; owner 16:43 AZ "use 7190 current line": it also kills this A-B-C). The
//   (C) low is the wave-1 must hold for display / P5 only: a 10m close below = C extending, Subminute count void (not a kill). P14
//   confirm = 5 up from (C) + a 10m close above (B) (owner confirms). Research only.
export const SUBMINUTE_ABC_FROM_UTC = SUBMINUTE_ABC_1208_UTC;
export { SUBMINUTE_W2_STAGE, SUBMICRO_SUPERSEDED_STAGE };
export function buildSubminuteAbc1208V1({ card = {}, t = null, c = null, minute = null, override = null } = {}) {
  if (!(Number(t) >= Date.parse(SUBMINUTE_ABC_1208_UTC)) || !minute) return null;
  const roles = ["subminute.a.low", "subminute.b.high", "subminute.c.low", "subminute.w1.high", "subminute.w2.low"];
  if (!roles.every(r => card[r] && typeof card[r].price === "number" && Number.isFinite(card[r].price))) return null;
  const ms = r => { const x = parseOwnerAnchorAzTimeV1(card[r]?.dateAz, card[r]?.timeAz); return x.timeValid ? x.ms : NaN; };
  const [A, B, C, W1, W2] = roles.map(r => card[r].price);
  const times = ["minute.w2.c.low", ...roles].map(ms);
  // Fail closed (P14 + P1): A above the (ii) low; B above A; C a higher retest low (above A, below B); (1) top above C; (2) low between C
  // and the (1) top; every point after the one before it.
  if (!(typeof c === "number" && A > c && B > A && C > A && C < B && W1 > C && W2 > C && W2 < W1)) return null;
  if (!times.every(Number.isFinite) || !times.every((x, i) => i === 0 || times[i - 1] < x)) return null;
  const R = SUBMINUTE_ABC_1208_UTC;
  const sm = marks("subminute");
  const at = r => { const x = card[r]; return { price: x.price, dateAz: x.dateAz ?? null, timeAz: x.timeAz ?? null }; };
  const when = r => `${mmdd(card[r])} ${card[r].timeAz} AZ`;
  const common = { recountFromUtc: R, publishFromUtc: R, publishedAtUtc: R, noExecution: true, noPermissionCreated: true };
  const len = tick(W1 - C);
  const w2Bar = azBarCloseIso(card["subminute.w2.low"]);
  const lowSoFar = { ...at("subminute.w2.low"), barCloseUtc: w2Bar, kind: "Subminute (2) low so far (owner)", runningPoint: true, waveEnd: false, ownerValue: true, publishFromUtc: R };
  const raw = retraceStandardLevelsV1({ impulseStart: C, impulseEnd: W1, levelType: "W2_RETRACEMENT_OF_W1" });
  if (!raw) return null;
  const levels = raw.map(l => (W2 <= l.price ? { ...l, status: "TOUCHED", touchedAt: w2Bar, touchedAtUtc: w2Bar, touchEvidenceAvailable: true, touchEvidenceType: "OWNER_W2_LOW_SO_FAR",
    touchEvidenceSource: "OWNER_W2_LOW_SO_FAR",
    touchEvidence: { verified: false, evidenceClass: "OWNER_W2_LOW_SO_FAR", rule: "LEVEL_AT_OR_ABOVE_OWNER_W2_LOW_SO_FAR", lowSoFar: W2 } } : l));
  const lv = r => raw.find(l => l.ratio === r)?.price ?? null;
  const w3 = extensionTargetsV1({ origin: C, w1High: W1, w2Low: W2, levelType: "NEXT_W3_UP_FROM_W2_LOW_SO_FAR" }) ?? [];
  const drawn = card["subminute.w2.low"].ownerDrawn && typeof card["subminute.w2.low"].ownerDrawn === "object" ? card["subminute.w2.low"].ownerDrawn : null;
  const dn = k => (drawn && typeof drawn[k] === "number" && Number.isFinite(drawn[k]) ? drawn[k] : null);
  const between = p => { const sorted = raw.slice().sort((x, y) => y.price - x.price); for (let i = 0; i + 1 < sorted.length; i++) if (p <= sorted[i].price && p >= sorted[i + 1].price) return ` (between ${sorted[i].ratio} ${f2(sorted[i].price)} and ${sorted[i + 1].ratio} ${f2(sorted[i + 1].price)})`; return ""; };
  const ownerDrawn = drawn ? { ...(dn("w2") !== null ? { w2: { price: dn("w2"), approximate: true, label: `owner drawn ${sm[1]} ≈ ${dn("w2")}${between(dn("w2"))}` } } : {}),
    ...(dn("w3") !== null ? { w3: { price: dn("w3"), approximate: true, label: `owner drawn ${sm[2]} ≈ ${dn("w3")}` } } : {}),
    ...(dn("w4") !== null ? { w4: { price: dn("w4"), approximate: true, label: `owner drawn ${sm[3]} ≈ ${dn("w4")}` } } : {}),
    note: "Owner chart drawing (approximate, not a level, not a wave end)" } : null;
  const hardLimit = { price: C, rule: "W2_NEVER_BEYOND_W1_START", label: `HARD LIMIT ${f2(C)}: Subminute ${sm[1]} never below the Subminute ${sm[0]} start (= (C))` };
  // Owner 12/08 16:43 AZ "use 7190 current line" (WAVE_RULES P13 resolved): the ONLY line that stops new trades / kills this A-B-C is the
  // owner override 7190.00 (killRule below). The (C) low stays the wave-1 must hold for DISPLAY and the P5 levels: a 10m close below it
  // (above 7190.00) = C extending, Subminute count void, owner to set the new (C) — NOT a gate kill. Named w1MustHold (not mustHold) so
  // the count gate never reads it.
  const VOID_RESULT = `C extending — Subminute ${sm[0]} / ${sm[1]} from ${f2(C)} void, owner to set the new (C) (not a kill: the kill line is the owner line)`;
  const w1MustHold = { price: C, timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(C)}`, status: "WATCHING", armedFromUtc: R,
    result: VOID_RESULT, label: `MUST HOLD ${f2(C)} (the (C) low, display): a 10m close below = ${VOID_RESULT}; a wick below = flag only`,
    notAKill: true, stopsNewTrades: false, displayOnly: true,
    stopsNewTradesLabel: "Display / P5 only: does not stop new trades (owner 12/08 16:43 AZ: the kill line is 7190.00)", principle: "P5", wiredToTransitionEngine: false };
  // Kill = the Minute must-hold line in force (owner invalidation 7190.00 from 15:41Z; else the (ii) C low), watched from the Subminute
  // count's own publish time (no break dated before the owner set this count).
  const kp = typeof minute.mustHold?.price === "number" ? minute.mustHold.price : c;
  const killResult = override ? OWNER_INVALIDATION_RESULT : "Minute (ii) C not done / count wrong, owner to recount";
  const killRule = { timeframe: "10m", type: "CLOSE_BELOW", price: kp, rule: `10m close below ${f2(kp)}`, armedFromUtc: R, status: "OWNER_GIVEN",
    label: `10m close below ${f2(kp)}${override ? ` (owner invalidation, owner ${mmdd(card["minute.w2.invalidation"])} ${card["minute.w2.invalidation"]?.timeAz ?? ""} AZ)` : ""} = ${killResult}`,
    alternate: killResult, alternateType: "PARENT_W2_C_NOT_DONE", ...(override ? { ownerOverride: override } : {}), wiredToTransitionEngine: false };
  const best = { high: lv(0.5), low: lv(0.618) };
  const completionLevels = {
    schema: "engine22.completionLevels.v1", principle: "P5", publishFromUtc: R,
    waveEnd: { degree: "subminute", wave: "(C)", ...at("subminute.c.low"), status: "CANDIDATE" },
    firstMove: { degree: "subminute", wave: sm[0], from: at("subminute.c.low"), to: at("subminute.w1.high"), length: len, endKnownBy: "OWNER_MARKED" },
    provisional: false, mustHoldIs: "HARD_RULE_FOR_CHILD_IMPULSE",
    mustHold: { price: C, label: `must hold ${f2(C)} (the (C) low)` },
    bestZone: { ...best, label: `best confirmation zone ${f2(best.high)} - ${f2(best.low)} (0.5 - 0.618 of ${sm[0]})` },
    deepest: { price: lv(0.786), label: `deepest still OK ${f2(lv(0.786))} (0.786 of ${sm[0]})` },
    break: { price: W1, label: `break that crosses ${f2(W1)} (${sm[0]} top)` },
    confirmLine: { price: B, rule: "FIVE_WAVES_UP_AND_CLOSE_ABOVE", label: `P14 confirm: 5 waves up from (C) + a 10m close above (B) ${f2(B)}; owner confirms (crossed is never confirmed)` },
    // Owner 12/08 16:43 AZ: the A-B-C dies on a 10m close below the owner line (not below A).
    patternDies: { price: kp, rule: `10m close below ${f2(kp)}`, ownerDecidedAz: "2026-12-08 16:43", ownerQuote: "use 7190 current line",
      label: `pattern dies on a 10m close below ${f2(kp)} (owner line, owner 12/08 16:43 AZ "use 7190 current line"); (A) ${f2(A)} shown for reference` },
    status: W2 <= lv(0.786) ? "DEEP" : W2 <= best.high ? "TOUCHED" : "HOLDING",
  };
  const abc = {
    rule: "P14_ABC_BEFORE_WAVE_1", status: "CANDIDATE",
    a: { ...at("subminute.a.low"), status: "CANDIDATE", label: `(A) ${f2(A)} (${when("subminute.a.low")}): first low` },
    b: { ...at("subminute.b.high"), status: "CANDIDATE", label: `(B) ${f2(B)} (${when("subminute.b.high")}): first bounce high` },
    c: { ...at("subminute.c.low"), status: "CANDIDATE", label: `(C) ${f2(C)} (${when("subminute.c.low")}): higher retest low — Subminute ${sm[0]} starts here` },
    afterLow: { ...at("minute.w2.c.low"), label: `after the Minute (ii) low ${f2(c)} (the bigger wave ends at the first low)` },
    patternDies: completionLevels.patternDies,
    confirm: { price: B, type: "FIVE_WAVES_UP_AND_CLOSE_ABOVE", rule: `5 waves up from (C) + 10m close above (B) ${f2(B)}`, ownerConfirms: true, status: "NOT_YET" },
    label: `A-B-C after the Minute (ii) low: (A) ${f2(A)} · (B) ${f2(B)} · (C) ${f2(C)} — all CANDIDATE (P14)`,
  };
  return {
    degree: "subminute", activeWave: "W2", direction: "DOWN", stage: SUBMINUTE_W2_STAGE,
    headline: `SUBMINUTE (A) ${f2(A)} · (B) ${f2(B)} · (C) ${f2(C)} (CANDIDATE) — ${sm[0]} UP ${f2(C)} → ${f2(W1)} (${f2(len)} pts, candidate) — ${sm[1]} DOWN in motion`,
    status: "W2_IN_PROGRESS", countStatus: "CANDIDATE_OWNER_CONFIRMS",
    parentDegree: "minute", parentWave: "W3", parentLabel: "Minute (iii) (candidate)", parentConfirmed: false,
    ownerCardChoice: { decidedAz: "2026-12-08 15:03", ownerQuote: card["subminute.a.low"].ownerQuote ?? null,
      label: `Owner: Subminute A-B-C before wave 1 (P14); ${sm[1]} in motion shows only its own fibs + NEXT ${sm[2]} up` },
    abc, w1: { low: at("subminute.c.low"), high: at("subminute.w1.high"), length: len }, w1Status: "CANDIDATE",
    w2Low: null, w2LowSoFar: lowSoFar, w2CompletionConfirmed: false,
    waves: [
      { wave: 1, mark: sm[0], from: at("subminute.c.low"), to: at("subminute.w1.high"), length: len, status: "CANDIDATE" },
      { wave: 2, mark: sm[1], from: { price: W1 }, to: null, length: null, status: "IN_PROGRESS" },
    ],
    fibMethod: "W2_DOWN_RETRACEMENT_OF_W1", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levelsLabel: `SUBMINUTE ${sm[1]} RETRACE OF ${sm[0]} ${f2(C)} -> ${f2(W1)} (${f2(len)}); HARD LIMIT ${f2(C)}`,
    levels,
    retraceStandard: { fromUtc: R, ratios: [0.236, 0.382, 0.5, 0.618, 0.786], label: `Wave in motion: only its own fibs (retracement of Subminute ${sm[0]}) + hard limit` },
    hardLimit, w1MustHold, killRule,
    kill: { price: kp, timeframe: "10m", type: "CLOSE_BELOW", rule: killRule.rule, status: killRule.status, result: killResult },
    completionLevels,
    ...(ownerDrawn ? { ownerDrawn } : {}),
    next: { status: "NEXT_SUBMINUTE_3_UP", wave: sm[2], label: `NEXT: Subminute ${sm[2]} up from the ${sm[1]} low ${f2(W2)} = low + ${f2(len)} x RATIO (recomputed from the running low)`,
      fromLow: W2, fromLowSource: "OWNER_SUBMINUTE_2_LOW_SO_FAR", length: len, levels: w3, ratios: [...NEXT_TARGET_RATIOS],
      mustExceed: { price: W1, label: `Subminute ${sm[2]} must exceed ${f2(W1)} (Subminute ${sm[0]} top)` },
      ...(ownerDrawn?.w3 || ownerDrawn?.w4 ? { note: [ownerDrawn.w3?.label, ownerDrawn.w4?.label].filter(Boolean).join("; ") } : {}) },
    expectedNext: { wave: sm[2], degree: "subminute", direction: "UP", active: true, after: `SUBMINUTE ${sm[1]} LOW (owner confirms)`,
      label: `Subminute ${sm[2]} UP after ${sm[1]} ends — must exceed ${f2(W1)}` },
    structuralReference: C, structuralReferenceLabel: hardLimit.label,
    earlyWarning: null, earlyWarningLabel: null,
    completionRule: `Subminute ${sm[1]} is done only when the owner confirms its low; the A-B-C is confirmed only by 5 waves up from (C) + a 10m close above (B) ${f2(B)} (owner confirms)`,
    completionConfirmed: false, source: card["subminute.c.low"].sourceId, ...common,
  };
}
// From 22:03Z the old Submicro 1 / 2 count is superseded by the Subminute A-B-C: the Submicro card is neutral (no live levels, no kill line,
// not live for the count gate) so the two cards never disagree. The Minute (ii) C wave end of #662 rides along unchanged (same scope, leg
// id and store, so no second phone alert). readerRedirect tells the shared Engine 3/4 reader to read the Subminute card instead.
export function submicroSupersededCard1208V1({ base = null, card = {}, cPoint = null, ladder = [], ret = [], subminuteOk = true } = {}) {
  const R = SUBMINUTE_ABC_1208_UTC;
  const bs = base ?? {};
  const label = "Submicro: owner count superseded by Subminute A-B-C (owner 12/08 15:03); Submicro waves inside Subminute (2) not labelled";
  return {
    degree: "submicro", activeWave: null, direction: null, stage: SUBMICRO_SUPERSEDED_STAGE,
    headline: label, status: "SUPERSEDED_NEUTRAL",
    parentDegree: "subminute", parentWave: "W2", parentLabel: "Subminute (2) (candidate)", parentConfirmed: false,
    supersededBy: { degree: "subminute", fromUtc: R, ownerDecidedAz: "2026-12-08 15:03", label,
      ...(subminuteOk ? {} : { subminuteCardMissing: true, missingLabel: "Subminute card not built (owner points failed the checks): count gate UNKNOWN" }) },
    readerRedirect: subminuteOk ? "subminute" : null,
    levels: [], targetsPublished: false,
    levelsLabel: "NO SUBMICRO LEVELS — Submicro waves inside Subminute (2) not labelled by the owner",
    next: { status: "NONE", levels: [], label: "None — Submicro waves inside Subminute (2) not labelled by the owner" },
    expectedNext: { active: false, label: "None on this card — see the Subminute card" },
    waveEnd: bs.waveEnd,
    minuteW2C: { parentLegs: bs.parentLegs, abc: bs.abc, kill: bs.kill, confirm: bs.confirm, levels: ladder, retrace: ret, cLowOwner: cPoint,
      label: "Minute (ii) C wave end (12/07 #662, scope MINUTE_W2_C): kept; inputs only (C ladder + (ii) retrace)" },
    structuralReference: null, structuralReferenceLabel: null, earlyWarning: null, earlyWarningLabel: null,
    completionRule: label,
    previousView: { stage: SUBMICRO_W2_IN_W3_STAGE, fromUtc: RECOUNT_1208_UTC, untilUtc: R },
    completionConfirmed: false, source: "OWNER_20261208_SUBMINUTE_C_7212_75",
    recountFromUtc: R, publishFromUtc: R, publishedAtUtc: R, noExecution: true, noPermissionCreated: true,
  };
}
// Owner 2026-12-09 10:51 AZ ("just update submicro saying were are abcde pattern waiting on direction no trades should be taken"), from
// TRIANGLE_1209_UTC (17:51Z); degree per owner 10:06 AZ (WAVE_RULES P15). Earlier views unchanged (point in time).
//   Submicro card: A-B-C-D-E pattern (all CANDIDATE) after the Minute (ii) drop, waiting on direction. No fib / retrace list, no wave
//   targets, no NEXT row (no trades should be taken). Two watch lines only (submicro.tri.e.low watchLines; states from closed 10m bars in
//   the touch layer, submicroTriangleWaitV1.js). Kill line = the line the Minute card holds (owner invalidation 7190.00, unchanged), watched
//   from this card's publish time; same field shapes the #672 count gate and the touch layer read. The Minute (ii) C wave end of #662 runs
//   for the Minute card only (minuteIiCInputs: not published as this card's wave end). activeWave TRIANGLE + direction null: the shared
//   Engine 3/4 reader (readSubmicroCard) cannot read a direction, so it gives no expectation (fail closed).
//   Owner points that fail the checks: a card with no kill line (count gate UNKNOWN = stand down), never a guessed count.
// "2026-12-09 10:51" -> "12/09 10:51".
const azShort = x => (typeof x === "string" && /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/.test(x) ? `${x.slice(5, 7)}/${x.slice(8, 10)} ${x.slice(11)}` : "?");
const TRI_DEGREE_QUOTE = { az: "2026-12-09 10:06", quote: "i never said to move to subminute. subminute should be 0 right now. make sure that does not happen again. it should of been submicro." };
export const TRIANGLE_FROM_UTC = TRIANGLE_1209_UTC;
export { SUBMICRO_TRIANGLE_WAIT_STAGE, SUBMINUTE_NO_COUNT_STAGE };
export function buildSubmicroTriangleWait1209V1({ card = {}, t = null, c = null, minute = null, override = null, base = null, cPoint = null, ladder = [], ret = [] } = {}) {
  const R = TRIANGLE_1209_UTC;
  const bs = base ?? {};
  const common = { recountFromUtc: R, publishFromUtc: R, publishedAtUtc: R, noExecution: true, noPermissionCreated: true };
  const minuteIiCInputs = { waveEnd: bs.waveEnd, minuteW2C: { parentLegs: bs.parentLegs, abc: bs.abc, kill: bs.kill, confirm: bs.confirm, levels: ladder, retrace: ret, cLowOwner: cPoint,
    label: "Minute (ii) C wave end (12/07 #662, scope MINUTE_W2_C): inputs only" },
    label: "Kept for the Minute card only (running C low, (ii) backstop touches); not this card's wave end" };
  const e = card["submicro.tri.e.low"];
  const quote = e?.ownerQuote ?? null, quoteAz = e?.ownerQuoteAz ?? null;
  const shell = { degree: "submicro", activeWave: "TRIANGLE", direction: null, parentDegree: "minute", parentWave: "W2",
    parentLabel: "Minute (ii) (A-B-C-D-E = its last part, candidate)", parentConfirmed: false,
    ownerCardChoice: { decidedAz: quoteAz, ownerQuote: quote, degreeDecision: TRI_DEGREE_QUOTE, principle: "P15",
      label: "Owner: Submicro A-B-C-D-E pattern waiting on direction; no trades should be taken (degree: Submicro, not Subminute)" },
    noTrades: { ownerSaid: true, decidedAz: quoteAz, label: `No trades should be taken (owner ${azShort(quoteAz)} AZ): no fib list, no targets on this card` },
    levels: [], targetsPublished: false,
    next: { status: "NONE", levels: [], label: "None — waiting on direction (owner recounts after the break)" },
    expectedNext: { active: false, label: "None — waiting on direction (owner recounts)" },
    minuteIiCInputs, earlyWarning: null, earlyWarningLabel: null, completionConfirmed: false,
    previousView: { stage: SUBMICRO_SUPERSEDED_STAGE, fromUtc: SUBMINUTE_ABC_1208_UTC, untilUtc: R } };
  const pts = SUBMICRO_TRIANGLE_ROLES.map(r => card[r]);
  const ms = a => { const x = parseOwnerAnchorAzTimeV1(a?.dateAz, a?.timeAz); return x.timeValid ? x.ms : NaN; };
  const ok = pts.every(a => a && typeof a.price === "number" && Number.isFinite(a.price)) && (() => {
    const [A, B, C, D, E] = pts.map(a => a.price);
    const w = e.watchLines;
    // Fail closed: A below C and E; B and D above C and E; D not above B (contracting); every point after the one before it; the kill line
    // below A; the watch lines readable. C vs E is not checked (owner price to record).
    return A < C && A < E && B > C && B > E && D > C && D > E && D <= B && pts.map(ms).every((x, i, l) => Number.isFinite(x) && (i === 0 || l[i - 1] < x))
      && typeof minute?.mustHold?.price === "number" && minute.mustHold.price < A
      && w && typeof w.down?.closeBelow === "number" && typeof w.up?.holdAbove === "number" && Array.isArray(w.up?.through) && w.up.through.length > 0;
  })();
  if (!ok) {
    const label = "SUBMICRO — owner A-B-C-D-E points failed the checks: no kill line, count gate UNKNOWN (stand down); owner to re-check the points";
    return { ...shell, stage: SUBMICRO_TRIANGLE_POINTS_FAILED_STAGE, headline: label, status: "POINTS_FAILED_CHECKS", killRule: null,
      levelsLabel: "NO LEVELS — owner points failed the checks", structuralReference: null, structuralReferenceLabel: null, completionRule: label,
      source: e?.sourceId ?? "OWNER_20261209_SUBMICRO_TRI", ...common };
  }
  const [A, B, C, D, E] = pts.map(a => a.price);
  const names = ["A", "B", "C", "D", "E"];
  const when = a => `${mmdd(a)} ${a.timeAz} AZ`;
  const points = pts.map((a, i) => ({ wave: names[i], price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null, status: a.waveEndStatus ?? "CANDIDATE",
    ...(a.priceToConfirm === true ? { priceToConfirm: true } : {}), ...(typeof a.ownerSaidPrice === "number" ? { ownerSaidPrice: a.ownerSaidPrice } : {}),
    anchorId: a.anchorId ?? null, sourceId: a.sourceId,
    label: `${names[i]} ${f2(a.price)} (${when(a)})${names[i] === "C" ? " — feed value; owner chart shows C below E: owner price to record" : ""}${names[i] === "E" && typeof a.ownerSaidPrice === "number" ? ` — feed; owner says ~${a.ownerSaidPrice}` : ""}` }));
  const w = e.watchLines, eLine = w.down.closeBelow, hold = w.up.holdAbove, thr = w.up.through;
  const kp = minute.mustHold.price;
  const killResult = override ? OWNER_INVALIDATION_RESULT : "Minute (ii) not done / count wrong, owner to recount";
  const killRule = { timeframe: "10m", type: "CLOSE_BELOW", price: kp, rule: `10m close below ${f2(kp)}`, armedFromUtc: R, status: "OWNER_GIVEN",
    label: `KILL LINE: 10m close below ${f2(kp)}${override ? ` (owner invalidation, owner ${mmdd(card["minute.w2.invalidation"])} ${card["minute.w2.invalidation"]?.timeAz ?? ""} AZ, unchanged)` : ""} = ${killResult}`,
    alternate: killResult, alternateType: "PARENT_W2_C_NOT_DONE", ...(override ? { ownerOverride: override } : {}), wiredToTransitionEngine: false };
  const watchLines = {
    up: { status: "WATCHING", holdAbove: { price: hold }, through: thr.map(p => ({ price: p })), price: thr[thr.length - 1], armedFromUtc: R,
      result: "triangle ended Minute (ii), owner recounts", ownerJudges: "5 waves back up (owner)",
      label: `UP watch: holds above E ${f2(hold)} + 5 waves back up through ${thr.map(f2).join(" then ")} → triangle ended Minute (ii), owner recounts` },
    down: { status: "WATCHING", price: eLine, timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(eLine)}`, armedFromUtc: R,
      result: "triangle dead, bear case, owner recounts",
      label: `DOWN watch: 10m close below E ${f2(eLine)} → triangle dead, bear case, owner recounts` },
    label: "Two watch lines only; the owner recounts after either. A wick below E = flag only.",
  };
  const headline = `SUBMICRO — A-B-C-D-E pattern, waiting on direction — no trades should be taken (owner ${azShort(quoteAz)} AZ)`;
  return {
    ...shell, stage: SUBMICRO_TRIANGLE_WAIT_STAGE, headline, status: "WAITING_DIRECTION", countStatus: "CANDIDATE_OWNER_CONFIRMS",
    triangle: { pattern: "A_B_C_D_E", status: "CANDIDATE", points,
      cVsE: { cFeed: C, eFeed: E, eOwner: typeof e.ownerSaidPrice === "number" ? e.ownerSaidPrice : null, label: "Owner chart shows C below E; feed C above E: owner C price to record" },
      label: `A ${f2(A)} · B ${f2(B)} · C ${f2(C)} · D ${f2(D)} · E ${f2(E)} — all CANDIDATE; waiting on direction` },
    levelsLabel: "NO LEVELS — A-B-C-D-E pattern waiting on direction; no fib list, no targets (no trades should be taken)",
    watchLines, killRule,
    kill: { price: kp, timeframe: "10m", type: "CLOSE_BELOW", rule: killRule.rule, status: killRule.status, result: killResult },
    structuralReference: kp, structuralReferenceLabel: killRule.label,
    completionRule: "Nothing completes on this card: the owner recounts after the UP or DOWN watch line",
    source: e.sourceId, ...common,
  };
}
// Subminute = (0) from 17:51Z (owner 12/09 10:06 AZ, P15.5): no count, no levels, no kill line, not live (no alerts, not a gate degree).
export function subminuteNoOwnerCount1209V1() {
  const R = TRIANGLE_1209_UTC;
  const label = "Subminute (0) — no owner count (owner 12/09 10:06)";
  return { degree: "subminute", degreeMark: "(0)", activeWave: null, direction: null, stage: SUBMINUTE_NO_COUNT_STAGE, status: "NO_OWNER_COUNT", live: false,
    headline: label, label, noOwnerCount: { degreeMark: "(0)", decidedAz: TRI_DEGREE_QUOTE.az, ownerQuote: TRI_DEGREE_QUOTE.quote, principle: "P15", label },
    levels: [], targetsPublished: false, levelsLabel: "NO LEVELS — no owner count", killRule: null, hardLimit: null,
    next: { status: "NONE", levels: [], label: "None — no owner count" }, expectedNext: { active: false, label: "None — no owner count" },
    structuralReference: null, structuralReferenceLabel: null, earlyWarning: null, earlyWarningLabel: null, completionConfirmed: false,
    previousView: { stage: SUBMINUTE_W2_STAGE, fromUtc: SUBMINUTE_ABC_1208_UTC, untilUtc: R },
    recountFromUtc: R, publishFromUtc: R, publishedAtUtc: R, noExecution: true, noPermissionCreated: true };
}
// Owner 2026-12-11 06:05 AZ ("i agree … have them put that in submicro strategy card so system knows whats going on. once thats in ai bot
// can start doing its job"), from P14_1211_UTC (13:05Z); earlier views unchanged. WAVE_RULES P14 (label A-B-C before wave 1), P4 (bear
// case), P15 (degree as the owner named it). Built on the 12/07 cards (base = buildMinuteW2Recount1207V1); every number from the owner
// anchors (submicro.p14.*, minute.w2.stop.line) and the one Fib engine.
//   Submicro: A (first low = candidate Minute (ii) end), B (first bounce high), C = retest in progress (running low from closed 10m bars in
//   the touch layer). One list = the C retest levels (retrace of A -> B: 0.5 / 0.618 / 0.786). Must hold A (display / alerts: a 10m close
//   below = A-B-C void, Minute (ii) still running — watch for a new low). P14 confirm = 5 waves up from C + a 10m close above B (owner confirms); wave 1 starts
//   at C, never at A. Bear case (P4) shown. Kill / stop-new-trades = the one owner line (minute.w2.stop.line; owner 12/11 06:43 AZ: 6982.50).
//   Minute: (ii) end CANDIDATE = A, hard limit / kill unchanged, (iii) not started until the P14 confirm; mustHold = the same stop line.
//   activeWave C + direction DOWN + levels + hard limit A: the shared Engine 3/4 reader reads a corrective C (expected side after it: UP).
export const P14_ABC_FROM_UTC = P14_1211_UTC;
export { SUBMICRO_P14_C_RETEST_STAGE, MINUTE_W2_END_P14_A_STAGE };
export function buildP14Abc1211V1({ card = {}, t = null, base = null, sixFrom = LADDER_SIX_BOX_1211_UTC } = {}) {
  if (!(Number(t) >= Date.parse(P14_1211_UTC)) || !base?.minute || !card["submicro.p14.a.low"]) return null;
  const R = P14_1211_UTC;
  const bm = base.minute, m = marks("minute");
  const common = { recountFromUtc: R, publishFromUtc: R, publishedAtUtc: R, noExecution: true, noPermissionCreated: true };
  const at = r => { const x = card[r]; return { price: x.price, dateAz: x.dateAz ?? null, timeAz: x.timeAz ?? null }; };
  const when = r => `${mmdd(card[r])} ${card[r].timeAz} AZ`;
  const aA = card["submicro.p14.a.low"], aB = card["submicro.p14.b.high"], sl = card["minute.w2.stop.line"];
  const quote = aA.ownerQuote ?? null, quoteAz = aA.ownerQuoteAz ?? null;
  const ms = x => { const p = parseOwnerAnchorAzTimeV1(x?.dateAz, x?.timeAz); return p.timeValid ? p.ms : NaN; };
  const hl = typeof bm.hardLimit?.price === "number" ? bm.hardLimit.price : null;
  const num = x => typeof x === "number" && Number.isFinite(x);
  // Fail closed: B above A and after it; A above the Minute (ii) hard limit; the stop line at or below A (and at or above the hard limit).
  const ok = aB && sl && [aA.price, aB.price, sl.price].every(num) && hl !== null && aB.price > aA.price && ms(aA) < ms(aB) && aA.price > hl && sl.price <= aA.price && sl.price >= hl;
  const subminute = subminuteNoOwnerCount1209V1();
  if (!ok) {
    const label = "SUBMICRO — owner P14 A-B-C points failed the checks: no kill line, count gate UNKNOWN (stand down); owner to re-check the points";
    return { minute: bm, micro: base.micro, minor: base.minor, subminute,
      submicro: { degree: "submicro", activeWave: "C", direction: null, stage: SUBMICRO_P14_POINTS_FAILED_STAGE, headline: label, status: "POINTS_FAILED_CHECKS",
        levels: [], killRule: null, next: { status: "NONE", levels: [], label: "None" }, expectedNext: { active: false, label: "None" }, completionRule: label,
        completionConfirmed: false, source: aA.sourceId, ...common } };
  }
  const A = aA.price, B = aB.price, S = sl.price, len = tick(B - A);
  const aBar = azBarCloseIso(aA), bBar = azBarCloseIso(aB);
  // Stop line = the owner anchor (owner 12/11 06:43 AZ: the Minute (ii) hard limit 6982.50; WAVE_RULES P14(d) / P10): a close below A then
  // voids only the A-B-C (Minute (ii) still running — watch for a new low; alert, no stand-down). If the anchor is set to A, A stops trades.
  const atA = S === A;
  const sLabel = `${f2(S)}${atA ? " (A, the must hold)" : S === hl ? " (Minute (ii) hard limit)" : ""}`;
  const toConfirm = sl.ownerToConfirm === true ? ` — owner to confirm (${f2(S)} vs ${f2(typeof sl.ownerAlternatePrice === "number" ? sl.ownerAlternatePrice : hl)})`
    : sl.ownerQuoteAz ? ` (owner ${azShort(sl.ownerQuoteAz)} AZ)` : "";
  const stopRuleLabel = `STOP-NEW-TRADES LINE: 10m close below ${sLabel}${toConfirm}`;
  const stopResult = atA ? "pattern dead — Minute (ii) still running: no new trades until the owner recounts" : "Minute (ii) hard limit broken: COUNT DEAD, owner recounts";
  const stopLine = { price: S, anchorId: sl.anchorId ?? null, sourceId: sl.sourceId, ownerToConfirm: sl.ownerToConfirm === true,
    ownerAlternatePrice: typeof sl.ownerAlternatePrice === "number" ? sl.ownerAlternatePrice : null, ownerQuote: sl.ownerQuote ?? null, ownerQuoteAz: sl.ownerQuoteAz ?? null,
    structuralHardLimit: hl, replaces: { price: 7190, label: "owner line 7190.00 (12/08 08:41 AZ), broken 12/09; retired 12/11 06:05 AZ" } };
  // ---- Submicro: P14 A-B-C, C retest in progress.
  const raw = retraceStandardLevelsV1({ impulseStart: A, impulseEnd: B, levelType: "P14_C_RETEST_OF_A_TO_B" });
  if (!raw) return null;
  // Card consistency (owner 12/11 07:08 AZ, WAVE_RULES P3): from the one switch (sixFrom) the six boxes from the shared ladder
  // (0.236 / 0.382 / 0.5 / 0.618 / 0.786 + 1.000 = A, hard limit / must hold, display only). Before it: what was published (0.5 / 0.618 / 0.786).
  // Engine 3 / 4 readers keep that earlier set through readerRatios (the card shows all six).
  const six = sixBoxLadderAtV1(t, sixFrom);
  const P14_READER_RATIOS = [0.5, 0.618, 0.786];
  const levels = six ? [...raw, retraceOneLevelV1({ impulseStart: A, impulseEnd: B, hardLimit: A, levelType: "P14_C_RETEST_OF_A_TO_B" })]
    : raw.filter(l => P14_READER_RATIOS.includes(l.ratio));
  const lv = r => levels.find(l => l.ratio === r)?.price ?? null;
  const confirm = { price: B, type: "FIVE_WAVES_UP_AND_CLOSE_ABOVE", rule: `5 waves up from C + a 10m close above B ${f2(B)}`, ownerConfirms: true, status: "NOT_YET",
    label: `P14 confirm: 5 waves up from C + a 10m close above B ${f2(B)}; owner confirms. Wave 1 starts at C, never at A` };
  const voidText = "Minute (ii) still running — watch for a new low";
  const patternDies = { price: A, rule: `10m close below A ${f2(A)}`, label: atA ? `pattern dead on a 10m close below A ${f2(A)}: ${voidText}; no new trades`
    : `A-B-C void on a 10m close below A ${f2(A)}: ${voidText} (alert; not a stop — the stop line is ${sLabel})` };
  const abc = { rule: "P14_ABC_BEFORE_WAVE_1", status: "CANDIDATE",
    a: { ...at("submicro.p14.a.low"), barCloseUtc: aBar, status: "CANDIDATE", label: `A ${f2(A)} (${when("submicro.p14.a.low")}): first low = candidate Minute (ii) end` },
    b: { ...at("submicro.p14.b.high"), barCloseUtc: bBar, status: "CANDIDATE", label: `B ${f2(B)} (${when("submicro.p14.b.high")}): first bounce high (stopped at the 7082 zone bottom)` },
    c: { status: "IN_PROGRESS", lowSoFar: null, label: "C: retest in progress (higher low due); low so far from closed 10m bars since B" },
    afterLow: { ...at("submicro.p14.a.low"), label: `the Minute (ii) low is A ${f2(A)} (the bigger wave ends at the first low)` },
    patternDies, confirm,
    label: `P14 A-B-C after the Minute (ii) low: A ${f2(A)} · B ${f2(B)} · C retest in progress — all CANDIDATE` };
  const w1MustHold = { price: A, timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(A)}`, status: "WATCHING", armedFromUtc: bBar,
    result: atA ? `pattern dead — ${voidText}; no new trades` : `A-B-C void — ${voidText}`,
    label: `MUST HOLD A ${f2(A)}: a 10m close below = ${atA ? "pattern dead" : "A-B-C void"}, ${voidText}; a wick below = flag only`,
    notAKill: !atA, stopsNewTrades: atA, displayOnly: !atA,
    stopsNewTradesLabel: atA ? "This is the stop-new-trades line (killRule, minute.w2.stop.line; P14(d), P10 / P5.5)" : `Display / alerts: the stop-new-trades line is ${sLabel}`, principle: "P14" };
  // Watched from the B bar close (Sentinel #726): a card already dead at its publish time is dead (no 13:05Z blind spot).
  const killRule = { timeframe: "10m", type: "CLOSE_BELOW", price: S, rule: `10m close below ${f2(S)}`, armedFromUtc: bBar, publishFromUtc: R, status: sl.ownerToConfirm === true ? "OWNER_TO_CONFIRM" : "OWNER_GIVEN",
    label: `${stopRuleLabel} = ${stopResult}`, alternate: stopResult, alternateType: atA ? "P14_PATTERN_DEAD_W2_RUNNING" : "COUNT_DEAD", ownerToConfirm: sl.ownerToConfirm === true, stopLine, wiredToTransitionEngine: false };
  const bearCase = { principle: "P4", status: "ACTIVE", wave: "Minute (ii) still running (C extending below A)",
    weakensOn: { price: B, type: "CLOSE_ABOVE", rule: `10m close above ${f2(B)}` }, deadOn: patternDies,
    label: `Bear case: Minute (ii) still running (C extending); a 10m close above B ${f2(B)} weakens it` };
  const submicro = {
    degree: "submicro", activeWave: "C", direction: "DOWN", stage: SUBMICRO_P14_C_RETEST_STAGE,
    headline: `SUBMICRO — P14 A-B-C after the Minute (ii) low: A ${f2(A)} · B ${f2(B)} · C retest in progress (higher low due) — CANDIDATE`,
    status: "C_RETEST_IN_PROGRESS", countStatus: "CANDIDATE_OWNER_CONFIRMS",
    parentDegree: "minute", parentWave: "W3", parentLabel: `Minute ${m[2]} start (not started until the P14 confirm)`, parentConfirmed: false,
    ownerCardChoice: { decidedAz: quoteAz, ownerQuote: quote, principle: "P14",
      label: "Owner: put the P14 A-B-C after the Minute (ii) low on the Submicro card so the system knows what is going on" },
    abc, abLeg: { from: at("submicro.p14.a.low"), to: at("submicro.p14.b.high"), length: len },
    cLowSoFar: null,
    fibMethod: "P14_C_RETEST_OF_A_TO_B", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levelsLabel: six ? `C RETEST LEVELS (retrace of A ${f2(A)} -> B ${f2(B)}, ${f2(len)}): ${levels.map(l => l.ratio === 1 ? `1.000 ${f2(l.price)} (hard limit / must hold A)` : `${l.ratio} ${f2(l.price)}`).join(" / ")}`
      : `C RETEST LEVELS (retrace of A ${f2(A)} -> B ${f2(B)}, ${f2(len)}): ${levels.map(l => `${l.ratio} ${f2(l.price)}`).join(" / ")}; MUST HOLD A ${f2(A)}`,
    levels,
    retraceStandard: six ? { fromUtc: R, sixBoxFromUtc: sixFrom, ratios: levels.map(l => l.ratio), label: "One list: the C retest of A -> B (six boxes) + 1.000 = must hold A (hard limit, display only)" }
      : { fromUtc: R, ratios: [0.5, 0.618, 0.786], label: "One list: the C retest of A -> B + must hold A" },
    ...(six ? { readerRatios: P14_READER_RATIOS } : {}),
    hardLimit: { price: A, rule: "P14_C_STAYS_ABOVE_A", label: `MUST HOLD A ${f2(A)}: C stays above A (a 10m close below = A-B-C void, Minute (ii) still running — watch for a new low)` },
    w1MustHold, killRule,
    kill: { price: S, timeframe: "10m", type: "CLOSE_BELOW", rule: killRule.rule, status: killRule.status, result: stopResult },
    bearCase,
    next: { status: "NEXT_WAVE_1_FROM_C", levels: [], label: `After C: wave 1 up starts at C (never at A); confirm = 5 waves up from C + a 10m close above B ${f2(B)} (owner confirms)` },
    expectedNext: { wave: "W1", degree: "submicro", direction: "UP", active: true, after: "C LOW (owner confirms)", label: `Wave 1 UP from C after the retest — confirm above B ${f2(B)}` },
    structuralReference: A, structuralReferenceLabel: w1MustHold.label, earlyWarning: null, earlyWarningLabel: null,
    completionRule: `C is set only by the owner; the A-B-C is confirmed only by 5 waves up from C + a 10m close above B ${f2(B)} (owner confirms)`,
    completionConfirmed: false, source: aB.sourceId,
    previousView: { stage: SUBMICRO_TRIANGLE_WAIT_STAGE, fromUtc: TRIANGLE_1209_UTC, untilUtc: R, note: "A-B-C-D-E broken 12/09-12/10 (owner 12/10 18:52 AZ)" },
    ...common,
  };
  // ---- Minute: (ii) end CANDIDATE = A; (iii) not started until the P14 confirm.
  const minLevels = (bm.levels ?? []).map(l => (A <= l.price ? { ...l, status: "TOUCHED", touchedAt: aBar, touchedAtUtc: aBar, touchEvidenceAvailable: true, touchEvidenceType: "OWNER_P14_A_LOW",
    touchEvidence: { verified: false, evidenceClass: "OWNER_P14_A_LOW", rule: "LEVEL_AT_OR_ABOVE_OWNER_P14_A", aLow: A } } : l));
  // From LADDER_SIX_BOX_1211_UTC (owner 12/11 07:21 AZ "where are the minute 2 down new fibs too"): the six-box ladder of (ii) = retrace of
  // (i) via the shared function (the 5 rows as before + 1.000 = the (i) start = hard limit / stop line). Status from closed 10m bars in the
  // touch layer (TOUCHED / BROKEN_ON_CLOSE); until a bar shows it, a row the owner A low reached stays TOUCHED (OWNER_P14_A_LOW).
  const i0 = bm.w1.low.price, i1 = bm.w1.high.price, wLen = tick(i1 - i0);
  if (six) {
    const one = retraceOneLevelV1({ impulseStart: i0, impulseEnd: i1, hardLimit: hl, levelType: bm.levels[0]?.levelType ?? "W2_RETRACEMENT_OF_W1" });
    const std = retraceSixBoxLevelsV1({ impulseStart: i0, impulseEnd: i1, hardLimit: hl, levelType: one.levelType });
    // The shared ladder sets the rows; the published 5 keep their state (touch evidence, C tags) when the prices match.
    const ladder = std.map(l => { const o = minLevels.find(x => x.key === l.key && x.price === l.price); return o ?? (l.key === "r1000" ? { ...one, ...(S === one.price ? { isStopLine: true } : {}) } : l); });
    minLevels.splice(0, minLevels.length, ...ladder);
  }
  const depth = Math.round(((i1 - A) / wLen) * 100) / 100;
  const iLen = tick(bm.w1.high.price - A);
  const minute = {
    ...bm, stage: MINUTE_W2_END_P14_A_STAGE,
    headline: `MINUTE ${m[1]} END CANDIDATE ${f2(A)} (P14 A) — ${m[2]} NOT STARTED UNTIL THE P14 CONFIRM`,
    status: "CANDIDATE", countStatus: "CANDIDATE_OWNER_CONFIRMS", activeWave: "W2", direction: "DOWN",
    w2Low: { ...at("submicro.p14.a.low"), status: "CANDIDATE", source: "P14_A" }, w2CompletionConfirmed: false, w2CLowSoFar: undefined, cTargets: undefined,
    waves: [...bm.waves.filter(w => w.wave !== 2), { wave: 2, mark: m[1], from: { price: bm.w1.high.price }, to: at("submicro.p14.a.low"), length: iLen, status: "END_CANDIDATE" },
      { wave: 3, mark: m[2], from: null, to: null, length: null, status: "NOT_STARTED" }],
    abc: { ...bm.abc, c: { status: "END_CANDIDATE", low: A, lowDateAz: aA.dateAz ?? null, lowTimeAz: aA.timeAz ?? null },
      label: `${m[1]} ABC: A ${f2(bm.abc.a.start)} -> ${f2(bm.abc.a.end)} (${f2(bm.abc.a.length)}), B ${f2(bm.abc.b.price)}, C end CANDIDATE ${f2(A)} (P14 A)` },
    levelsLabel: six ? `${m[1]} RETRACE OF ${m[0]} ${f2(i0)} -> ${f2(i1)} (${f2(wLen)}): ${minLevels.map(l => l.ratio === 1 ? `1.000 ${f2(l.price)} (hard limit / stop line)` : `${l.ratio} ${f2(l.price)}`).join(" / ")}; ${m[1]} end CANDIDATE ${f2(A)} (depth ${depth.toFixed(2)})`
      : `${m[1]} RETRACE OF ${m[0]} (reference; all reached by A ${f2(A)}); HARD LIMIT ${f2(hl)}`,
    levels: minLevels,
    ...(six ? { retraceStandard: { ...(bm.retraceStandard ?? {}), ratios: [...RETRACE_SIX_BOX_RATIOS], sixBoxFromUtc: sixFrom,
      label: `One list: (ii) retrace of (i) ${f2(i0)} -> ${f2(i1)} (standard ladder) + 1.000 = the hard limit / stop line ${f2(hl)}` },
      w2EndCandidate: { price: A, depth, status: "CANDIDATE", ownerConfirms: true, label: `${m[1]} end CANDIDATE ${f2(A)} (P14 A; depth ${depth.toFixed(2)} of ${m[0]} ${f2(wLen)})` } } : {}),
    mustHold: { price: S, timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(S)}`, status: "WATCHING", armedFromUtc: bBar, result: stopResult,
      label: `${stopRuleLabel} = ${stopResult}`, stopsNewTrades: true, ownerToConfirm: sl.ownerToConfirm === true, stopLine, wiredToTransitionEngine: false },
    confirmRule: { timeframe: "10m", type: "FIVE_WAVES_UP_AND_CLOSE_ABOVE", price: B, status: "OWNER_GIVEN", rule: confirm.rule, ownerConfirms: true,
      label: `P14 confirm (Submicro card): 5 waves up from C + a 10m close above B ${f2(B)}; then ${m[2]} has started (owner confirms)`, wiredToTransitionEngine: false },
    waveEnd: { status: "CANDIDATE", wave: "W2", price: A, touchedAt: aBar, observedAtUtc: aBar, publishFromUtc: R, publishedAtUtc: R, statusChangedAtUtc: R, ownerConfirms: true, autoConfirm: false,
      label: `${m[1]} end CANDIDATE ${f2(A)} (P14 A, owner ${azShort(quoteAz)} AZ): ${m[2]} not started until 5 waves up from Submicro C + a 10m close above B ${f2(B)} (owner confirms)` },
    structuralReference: hl, structuralReferenceLabel: bm.hardLimit.label,
    innerDegree: { degree: "submicro", label: `After the ${m[1]} low: Submicro P14 A ${f2(A)} · B ${f2(B)} · C retest in progress (owner ${azShort(quoteAz)} AZ)` },
    completionRule: `${m[1]} is done only on the P14 confirm (5 waves up from Submicro C + a 10m close above B ${f2(B)}; owner confirms)`,
    next: six ? { status: "W3_NOT_STARTED", levels: [],
      rows: [{ row: "NEXT", status: "NEXT", wave: "W3", mark: m[2], numbersPublished: false, label: `${m[2]} targets publish from C after the P14 confirm (wave 1 starts at C)` }],
      label: `NEXT: ${m[2]} targets publish from C after the P14 confirm (wave 1 starts at C)` }
      : { status: "W3_NOT_STARTED", levels: [], label: `${m[2]} not started until the P14 confirm (owner confirms)` },
    previousView: { stage: bm.stage, fromUtc: bm.recountFromUtc, untilUtc: R, note: "the 12/08-12/09 (iii) candidate / 7190 views ended with the owner recount" },
    ...common,
  };
  return { minute, micro: base.micro, minor: base.minor, submicro, subminute };
}
// Owner 2026-12-11 10:27-10:29 AZ ("now i need you to put this abc in submicro now — A low 12/11 2:00am 6990. A high 12/11 5:00 am 7082.25.
// B low 12/11 8:00am 7035.25" + "c might of stopped at 7126.50" / "put these numbers in now"; chart 10:06 AZ), from the one switch time
// (owner decision submicro-red-a-abc-20261211, effectiveFromUtc, at/after deploy); earlier views unchanged (Replay = LIVE).
// WAVE_RULES P3 (six boxes, shared ladder), P14(d) (stop line at the parent hard limit), P15 (degree as the owner named it).
//   Submicro: small zigzag up a-b-c = red (A) of a bigger A-B-C up (every number from the anchors submicro.ra.*). c targets = b + a x 1.0 /
//   1.272 / 1.618 / 2.0; a target within 3.00 of the owner c end is TAGGED. Active wave = red (B) DOWN (CANDIDATE): six boxes = retrace of
//   red (A) (retraceSixBoxLevelsV1; 1.000 = the (A) start = hard limit / must hold, display only). readerRatios 0.5 / 0.618 / 0.786 (the
//   same set and design as the P14 card: Engine 3 / 4 read a corrective wave DOWN -> expected side after it UP, nothing new).
//   Owner targets (B) / (C) are notes only. Must hold: a 10m close below the (A) start = (A)-(B)-(C) void. Stop line / kill = the one
//   owner anchor minute.w2.stop.line (unchanged; killRule copied from the P14 card, so the count gate is identical).
//   Minute: the P14 Minute card unchanged except its inside text. The P14 Submicro card is kept as p14History (its touch store runs on,
//   so the Minute ladder / stop statuses continue with no re-seed).
export const SUBMICRO_RED_B_STAGE = "SUBMICRO_RED_B_DOWN_AFTER_RED_A_ABC";
export const SUBMICRO_RED_A_ABC_POINTS_FAILED_STAGE = "SUBMICRO_RED_A_ABC_POINTS_FAILED_CHECKS";
// P3 intraday rule (owner 12/11 10:56 AZ): no 2.000 on Submicro / Micro.
export const RED_A_C_TARGET_RATIOS = Object.freeze([1, 1.272, 1.382, 1.618]);
export const RED_B_READER_RATIOS = Object.freeze([0.5, 0.618, 0.786]);
// Owner 12/11 10:56 AZ (WAVE_RULES P3 intraday rule): Submicro / Micro boxes stay tight — no 2.000 / 2.618 on intraday degrees.
export const RED_A_C_UP_BOX_RATIOS = Object.freeze([0.618, 0.786, 1, 1.272, 1.382, 1.618]);
export function buildSubmicroRedAAbc1211V1({ card = {}, t = null, base = null, fromUtc = SUBMICRO_RED_A_ABC_FALLBACK_UTC } = {}) {
  if (!(Number(t) >= Date.parse(fromUtc)) || !base?.submicro || base.submicro.stage !== SUBMICRO_P14_C_RETEST_STAGE || !base.minute) return null;
  const pa = card["submicro.ra.a.low"], ph = card["submicro.ra.a.high"], pb = card["submicro.ra.b.low"], pc = card["submicro.ra.c.high"];
  if (!pa || !ph || !pb || !pc) return null;
  const p14 = base.submicro, bm = base.minute;
  const common = { recountFromUtc: fromUtc, publishFromUtc: fromUtc, publishedAtUtc: fromUtc, noExecution: true, noPermissionCreated: true };
  const ms = x => { const p = parseOwnerAnchorAzTimeV1(x?.dateAz, x?.timeAz); return p.timeValid ? p.ms : NaN; };
  const num = x => typeof x === "number" && Number.isFinite(x);
  const kr = p14.killRule, S = kr?.price;
  // Fail closed: a.low < b.low < a.high < c.high, times in order, a.low above the stop line.
  const ok = [pa, ph, pb, pc].every(x => num(x.price) && Number.isFinite(ms(x))) && num(S)
    && pa.price < pb.price && pb.price < ph.price && ph.price < pc.price && ms(pa) < ms(ph) && ms(ph) < ms(pb) && ms(pb) < ms(pc) && pa.price > S;
  if (!ok) {
    const label = "SUBMICRO — owner red (A) a-b-c points failed the checks: no live levels; owner to re-check the points (stop line unchanged)";
    return { ...base, submicro: { ...p14, stage: SUBMICRO_RED_A_ABC_POINTS_FAILED_STAGE, headline: label, status: "POINTS_FAILED_CHECKS", activeWave: null, direction: null,
      levels: [], readerRatios: undefined, expectedNext: { active: false, label: "None" }, completionRule: label, p14History: p14, ...common } };
  }
  const at = x => ({ price: x.price, dateAz: x.dateAz ?? null, timeAz: x.timeAz ?? null });
  const when = x => `${mmdd(x)} ${x.timeAz} AZ`;
  const feed = x => (num(x.feedPrice) ? `; feed ${f2(x.feedPrice)}` : "");
  const A0 = pa.price, A1 = ph.price, B = pb.price, C = pc.price;
  const aLen = tick(A1 - A0), redALen = tick(C - A0);
  const quote = pc.ownerQuote ?? null, quoteAz = pc.ownerQuoteAz ?? null;
  // c targets (b + a x ratio, 0.25 rounding); TAGGED = within C_CONFIRM_POINTS of the owner c end.
  const cTargets = RED_A_C_TARGET_RATIOS.map(r => { const price = tick(B + aLen * r), d = Math.abs(price - C);
    return { ratio: r, price, label: `c = ${r === 1 ? "1.0" : String(r)} x a ${f2(price)}`, status: d <= C_CONFIRM_POINTS + 1e-9 ? "TAGGED" : "NOT_TAGGED",
      ...(d <= C_CONFIRM_POINTS + 1e-9 ? { taggedBy: { price: C, distance: tick(d), label: `TAGGED: owner c end ${f2(C)} within ${f2(C_CONFIRM_POINTS)} pts` } } : {}) }; });
  const tagged = cTargets.find(x => x.status === "TAGGED") ?? null;
  // Six boxes (P3): retrace of red (A) A0 -> C; 1.000 = A0 = hard limit / must hold (display only).
  // Own row keys (redB.*): new elements for the #708 status alerts, so rows reached by closed bars before the switch seed silently
  // (a new element alerts only when its touch bar closes after the last processed bar) — no alert burst at deploy.
  const six = retraceSixBoxLevelsV1({ impulseStart: A0, impulseEnd: C, hardLimit: A0, levelType: "RED_B_RETRACE_OF_RED_A" });
  if (!six) return null;
  const levels = six.map(l => ({ ...l, key: `redB.${l.key}` }));
  // Owner 12/11 10:46 AZ "i need the c submicro fibs up": c-up extension six boxes (b + a x ratio, 0.25 rounding), shown first on the card.
  // Display only (displayOnly: Engine 3 / Engine 4 readers skip them; the reader set stays the red (B) readerRatios). Own keys redAc.*.
  const cUpHigh = Math.max(C, ...[pc.feedPrice].filter(x => typeof x === "number" && Number.isFinite(x)));
  const cUpLevels = RED_A_C_UP_BOX_RATIOS.map(r => { const price = tick(B + aLen * r);
    const status = Math.abs(price - C) <= C_CONFIRM_POINTS + 1e-9 ? "TAGGED" : price <= cUpHigh ? "TOUCHED" : "WATCH";
    return { key: `redAc.${r}`, ratio: r, price, displayOnly: true, levelType: "RED_A_C_UP_EXTENSION_OF_A", status,
      label: `c up ${r === 1 ? "1.000" : r === 2 ? "2.000" : String(r)} ${f2(price)}${status === "TAGGED" ? ` (TAGGED: owner c end ${f2(C)})` : ""}` }; });
  const tg = pc.ownerTargets && typeof pc.ownerTargets === "object" ? pc.ownerTargets : {};
  const redBTarget = num(tg.redB) ? tg.redB : null, redCTarget = num(tg.redC) ? tg.redC : null;
  const cBar = azBarCloseIso(pc);
  const voidText = "(A)-(B)-(C) void: Minute (ii) still running — watch for a new low";
  const lv786 = levels.find(l => l.ratio === 0.786)?.price ?? null;
  const ownerNotes = [
    ...(redBTarget !== null ? [{ wave: "(B)", price: redBTarget, note: true, label: `Owner (B) target ~${f2(redBTarget)} (chart note${lv786 !== null && redBTarget < lv786 && redBTarget > A0 ? `; between 0.786 ${f2(lv786)} and 1.000 ${f2(A0)}` : ""})` }] : []),
    ...(redCTarget !== null ? [{ wave: "(C)", price: redCTarget, note: true, label: `Owner (C) target ~${f2(redCTarget)} (chart note)` }] : []),
  ];
  const w1MustHold = { price: A0, timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(A0)}`, status: "WATCHING", armedFromUtc: cBar,
    result: voidText, label: `MUST HOLD ${f2(A0)} (red (A) start): a 10m close below = ${voidText}; a wick below = flag only`,
    notAKill: true, stopsNewTrades: false, displayOnly: true, stopsNewTradesLabel: `Display / alerts: the stop-new-trades line is ${f2(S)} (unchanged)`, principle: "P14" };
  const abc = { rule: "SMALL_ZIGZAG_UP_ABC", status: "CANDIDATE", pattern: "ZIGZAG",
    a: { ...at(pa), end: at(ph), length: aLen, barCloseUtc: azBarCloseIso(ph), status: "CANDIDATE", label: `a ${f2(A0)} (${when(pa)}) -> ${f2(A1)} (${when(ph)}) [${f2(aLen)}]` },
    b: { ...at(pb), barCloseUtc: azBarCloseIso(pb), status: "CANDIDATE", label: `b ${f2(B)} (${when(pb)}${feed(pb)})` },
    c: { from: at(pb), ...at(pc), barCloseUtc: cBar, status: "CANDIDATE", targets: cTargets, tagged: tagged ? { ratio: tagged.ratio, price: tagged.price } : null,
      label: `c ${f2(B)} -> ${f2(C)} (owner${feed(pc)} @ ${pc.timeAz} AZ)${tagged ? `: c = 1.0 x a ${f2(tagged.price)} TAGGED` : ""} — red (A) end CANDIDATE ${f2(C)}` },
    patternDies: { price: A0, rule: `10m close below ${f2(A0)}`, label: `${voidText} on a 10m close below ${f2(A0)} (alert; not a stop — the stop line is ${f2(S)})` },
    label: `Submicro small a-b-c up = red (A): a ${f2(A0)} -> ${f2(A1)} · b ${f2(B)} · c ${f2(C)} — all CANDIDATE` };
  const redA = { wave: "(A)", from: at(pa), to: at(pc), length: redALen, status: "CANDIDATE", ownerConfirms: true,
    label: `red (A) end CANDIDATE ${f2(C)} (owner ${azShort(quoteAz)} AZ "c might of stopped at 7126.50"${feed(pc)})` };
  const submicro = {
    degree: "submicro", activeWave: "B", direction: "DOWN", stage: SUBMICRO_RED_B_STAGE,
    headline: `SUBMICRO — red (A) up ${f2(A0)} -> ${f2(C)} (candidate); red (B) DOWN now — CANDIDATE`,
    status: "RED_B_DOWN_IN_PROGRESS", countStatus: "CANDIDATE_OWNER_CONFIRMS",
    parentDegree: "minute", parentWave: "W3", parentLabel: `Minute ${marks("minute")[2]} start (not started until the owner confirms)`, parentConfirmed: false,
    ownerCardChoice: { decidedAz: quoteAz, ownerQuote: quote, earlierQuote: pa.ownerQuote ?? null, earlierQuoteAz: pa.ownerQuoteAz ?? null, principle: "P15",
      label: "Owner: put this a-b-c (red (A)) on the Submicro card; red (B) down now" },
    abc, redA, waves: [{ wave: "A", mark: "(A)", from: at(pa), to: at(pc), length: redALen, status: "END_CANDIDATE" },
      { wave: "B", mark: "(B)", from: at(pc), to: null, length: null, status: "IN_PROGRESS" }, { wave: "C", mark: "(C)", from: null, to: null, length: null, status: "NEXT" }],
    bLowSoFar: null,
    fibMethod: "RED_B_RETRACE_OF_RED_A", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `RED (B) RETRACE OF RED (A) ${f2(A0)} -> ${f2(C)} (${f2(redALen)}): ${levels.map(l => l.ratio === 1 ? `1.000 ${f2(l.price)} (hard limit / must hold)` : `${l.ratio} ${f2(l.price)}`).join(" / ")}`,
    levels: [...cUpLevels, ...levels],
    cUpLevels, cUpLabel: `C UP FIBS (c = b ${f2(B)} + a ${f2(aLen)} x RATIO): ${cUpLevels.map(l => `${l.ratio} ${f2(l.price)} ${l.status}`).join(" / ")} — display only`,
    retraceStandard: { fromUtc, sixBoxFromUtc: fromUtc, ratios: levels.map(l => l.ratio), label: "One list: red (B) retrace of red (A) (six boxes) + 1.000 = the (A) start (hard limit, display only)" },
    readerRatios: [...RED_B_READER_RATIOS],
    hardLimit: { price: A0, rule: "RED_B_STAYS_ABOVE_RED_A_START", label: `MUST HOLD ${f2(A0)}: (B) cannot go below the (A) start (a 10m close below = ${voidText})` },
    ownerNotes, ownerTargets: { redB: redBTarget, redC: redCTarget },
    w1MustHold, killRule: kr, kill: p14.kill,
    bearCase: { principle: "P4", status: "ACTIVE", wave: "(A)-(B)-(C) fails, Minute (ii) still running",
      weakensOn: { price: C, type: "CLOSE_ABOVE", rule: `10m close above ${f2(C)}` }, deadOn: abc.patternDies,
      label: `Bear case: (A)-(B)-(C) fails, Minute (ii) still running; a 10m close above the red (A) end ${f2(C)} weakens it; a 10m close below ${f2(A0)} puts it in force` },
    next: { status: "NEXT_RED_C_UP", levels: [], rows: [{ row: "NEXT", status: "NEXT", wave: "C", mark: "(C)", direction: "UP", numbersPublished: false,
      ownerTarget: redCTarget, label: `NEXT: red (C) up after (B)${redCTarget !== null ? `; owner target ~${f2(redCTarget)}` : ""}` }],
      label: `NEXT: red (C) up after (B)${redCTarget !== null ? `; owner target ~${f2(redCTarget)}` : ""}` },
    expectedNext: { wave: "C", degree: "submicro", direction: "UP", active: true, after: "(B) LOW (owner confirms)", label: `red (C) UP after (B)${redCTarget !== null ? ` (owner ~${f2(redCTarget)})` : ""}` },
    structuralReference: A0, structuralReferenceLabel: w1MustHold.label, earlyWarning: null, earlyWarningLabel: null,
    completionRule: `(B) end is set only by the owner; red (A) end ${f2(C)} is CANDIDATE (owner confirms)`,
    completionConfirmed: false, source: pc.sourceId,
    feedValues: { aStart: num(pa.feedPrice) ? pa.feedPrice : null, aEnd: num(ph.feedPrice) ? ph.feedPrice : null, b: num(pb.feedPrice) ? pb.feedPrice : null, cEnd: num(pc.feedPrice) ? pc.feedPrice : null,
      label: `Feed values (notes; owner values win): ${[["a start", pa], ["a end", ph], ["b", pb], ["c end", pc]].filter(([, x]) => num(x.feedPrice)).map(([n, x]) => `${n} ${f2(x.feedPrice)} (owner ${f2(x.price)})`).join(" / ")}` },
    p14History: p14,
    previousView: { stage: SUBMICRO_P14_C_RETEST_STAGE, fromUtc: P14_1211_UTC, untilUtc: fromUtc, note: "P14 A-B-C card (owner 06:05 AZ) replaced by the owner red (A) a-b-c (10:28 AZ)" },
    ...common,
  };
  const minute = { ...bm, innerDegree: { ...(bm.innerDegree ?? {}), degree: "submicro", label: `Submicro red (A) up ${f2(A0)} → ${f2(C)} (candidate), red (B) down now` } };
  return { ...base, minute, submicro };
}
// Owner 2026-12-14 10:07-10:42 AZ (P15: "red is micro and blue is submicro"; prices "all these es27 prices"; "micro A is 7196.75 is
// correct"; "make a cards consitent" = P3 six boxes on both cards). From the one switch time (owner decision micro-ab-submicro-c-20261214).
// Prices are stored in ESZ6 (owner ESH7 - 63.75, approved roll; the cards show ESH7 via displayPrice).
//   MICRO: (A) up micro.ab.a.low -> micro.ab.a.high (CANDIDATE); active wave (B) DOWN; six boxes = retrace of (A), 1.000 = (A) start
//   = hard limit / must hold (a 10m close below = (A)-(B)-(C) void, alert, not a stop). NEXT: (C) up after (B).
//   SUBMICRO (inside Micro (B)): a down (A) end -> submicro.cb.a.low, b up -> submicro.cb.b.high, c DOWN now; six boxes = c-down
//   extension b - a x 0.618 / 0.786 / 1.000 / 1.272 / 1.382 / 1.618 (P3 intraday set, nothing past 1.618). Hard limit = the Micro (A)
//   start. b must stay below the (A) end (checked).
//   Stop-new-trades line / kill unchanged (the red (B) card's killRule = minute.w2.stop.line). Minute card: inside text only.
//   The red (B) card is kept as redBHistory on the Submicro card; its P14 history keeps running (Minute ladder / stop, no re-seed).
export const MICRO_B_1214_STAGE = "MICRO_B_DOWN_AFTER_A_1214";
export const SUBMICRO_C_IN_MICRO_B_1214_STAGE = "SUBMICRO_C_DOWN_IN_MICRO_B_1214";
export const MICRO_AB_1214_POINTS_FAILED_STAGE = "MICRO_AB_1214_POINTS_FAILED_CHECKS";
export const SUBMICRO_C_DOWN_RATIOS = Object.freeze([0.618, 0.786, 1, 1.272, 1.382, 1.618]);
export function buildMicroAbSubmicroC1214V1({ card = {}, t = null, base = null, fromUtc = MICRO_AB_1214_FALLBACK_UTC } = {}) {
  if (!(Number(t) >= Date.parse(fromUtc)) || !base?.submicro || base.submicro.stage !== SUBMICRO_RED_B_STAGE || !base.minute) return null;
  const pa = card["micro.ab.a.low"], ph = card["micro.ab.a.high"], sa = card["submicro.cb.a.low"], sb = card["submicro.cb.b.high"];
  if (!pa || !ph || !sa || !sb) return null;
  const redB = base.submicro, bm = base.minute;
  const common = { recountFromUtc: fromUtc, publishFromUtc: fromUtc, publishedAtUtc: fromUtc, noExecution: true, noPermissionCreated: true };
  const ms = x => { const p = parseOwnerAnchorAzTimeV1(x?.dateAz, x?.timeAz); return p.timeValid ? p.ms : NaN; };
  const num = x => typeof x === "number" && Number.isFinite(x);
  const kr = redB.killRule, S = kr?.price;
  const ok = [pa, ph, sa, sb].every(x => num(x.price) && Number.isFinite(ms(x))) && num(S)
    && pa.price < sa.price && sa.price < sb.price && sb.price < ph.price && ms(pa) < ms(ph) && ms(ph) < ms(sa) && ms(sa) < ms(sb) && pa.price > S;
  if (!ok) {
    const label = "MICRO / SUBMICRO — owner 12/14 points failed the checks: no new levels; owner to re-check the points (stop line unchanged)";
    return { ...base, micro: { ...base.micro, stage: MICRO_AB_1214_POINTS_FAILED_STAGE, headline: label, status: "POINTS_FAILED_CHECKS", ...common } };
  }
  const at = x => ({ price: x.price, dateAz: x.dateAz ?? null, timeAz: x.timeAz ?? null, ...(num(x.ownerPrice) ? { ownerPrice: x.ownerPrice, ownerPriceContract: x.ownerPriceContract ?? null } : {}) });
  const when = x => `${mmdd(x)} ${x.timeAz} AZ`;
  const A0 = pa.price, A1 = ph.price, a = sa.price, b = sb.price;
  const aLen = tick(A1 - A0), subALen = tick(A1 - a);
  const voidText = "(A)-(B)-(C) void: Minute (ii) still running — watch for a new low";
  const quoteAz = ph.ownerQuoteAz ?? null;
  const aBar = azBarCloseIso(ph), bBar = azBarCloseIso(sb);
  // MICRO: six boxes = retrace of (A); own keys microB.* (new #708 elements seed silently).
  const six = retraceSixBoxLevelsV1({ impulseStart: A0, impulseEnd: A1, hardLimit: A0, levelType: "MICRO_B_RETRACE_OF_A" });
  if (!six) return null;
  const microLevels = six.map(l => ({ ...l, key: `microB.${l.key}` }));
  const mustHold = { price: A0, timeframe: "10m", type: "CLOSE_BELOW", rule: `10m close below ${f2(A0)}`, status: "WATCHING", armedFromUtc: aBar,
    result: voidText, label: `MUST HOLD ${f2(A0)} (Micro (A) start): a 10m close below = ${voidText}; a wick below = flag only`,
    notAKill: true, stopsNewTrades: false, displayOnly: true, stopsNewTradesLabel: `Display / alerts: the stop-new-trades line is ${f2(S)} (unchanged)`, principle: "P14" };
  const hardLimit = { price: A0, rule: "MICRO_B_STAYS_ABOVE_A_START", label: `MUST HOLD ${f2(A0)}: Micro (B) cannot go below the (A) start (a 10m close below = ${voidText})` };
  const patternDies = { price: A0, rule: `10m close below ${f2(A0)}`, label: `${voidText} on a 10m close below ${f2(A0)} (alert; not a stop — the stop line is ${f2(S)})` };
  const bearCase = { principle: "P4", status: "ACTIVE", wave: "(A)-(B)-(C) fails, Minute (ii) still running",
    weakensOn: { price: A1, type: "CLOSE_ABOVE", rule: `10m close above ${f2(A1)}` }, deadOn: patternDies,
    label: `Bear case: (A)-(B)-(C) fails, Minute (ii) still running; a 10m close above the (A) end ${f2(A1)} weakens it; a 10m close below ${f2(A0)} puts it in force` };
  const microA = { wave: "(A)", from: at(pa), to: at(ph), length: aLen, status: "CANDIDATE", ownerConfirms: true, label: `Micro (A) ${f2(A0)} (${when(pa)}) -> ${f2(A1)} (${when(ph)}) [${f2(aLen)}] CANDIDATE` };
  const micro = {
    degree: "micro", activeWave: "B", direction: "DOWN", stage: MICRO_B_1214_STAGE,
    headline: `MICRO — (A) up ${f2(A0)} -> ${f2(A1)} (candidate); (B) DOWN now — CANDIDATE`,
    status: "MICRO_B_DOWN_IN_PROGRESS", countStatus: "CANDIDATE_OWNER_CONFIRMS",
    parentDegree: "minute", parentWave: "W3", parentLabel: `Minute ${marks("minute")[2]} start (not started until the owner confirms)`, parentConfirmed: false,
    ownerCardChoice: { decidedAz: quoteAz, ownerQuote: ph.ownerQuote ?? null, principle: "P15", label: "Owner 12/14: red = Micro, blue = Submicro" },
    redA: microA, abc: { rule: "MICRO_ABC_UP", status: "CANDIDATE", c: { barCloseUtc: aBar }, patternDies, label: microA.label },
    waves: [{ wave: "A", mark: "(A)", from: at(pa), to: at(ph), length: aLen, status: "END_CANDIDATE" },
      { wave: "B", mark: "(B)", from: at(ph), to: null, length: null, status: "IN_PROGRESS" }, { wave: "C", mark: "(C)", from: null, to: null, length: null, status: "NEXT" }],
    bLowSoFar: null, fibMethod: "MICRO_B_RETRACE_OF_A", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `MICRO (B) RETRACE OF (A) ${f2(A0)} -> ${f2(A1)} (${f2(aLen)}): ${microLevels.map(l => l.ratio === 1 ? `1.000 ${f2(l.price)} (hard limit / must hold)` : `${l.ratio} ${f2(l.price)}`).join(" / ")}`,
    levels: microLevels,
    retraceStandard: { fromUtc, sixBoxFromUtc: fromUtc, ratios: microLevels.map(l => l.ratio), label: "Micro (B) retrace of (A) (six boxes) + 1.000 = the (A) start (hard limit, display only)" },
    hardLimit, w1MustHold: mustHold, killRule: kr, kill: redB.kill, bearCase,
    next: { status: "NEXT_MICRO_C_UP", levels: [], rows: [{ row: "NEXT", status: "NEXT", wave: "C", mark: "(C)", direction: "UP", numbersPublished: false, label: "NEXT: Micro (C) up after (B) (owner sets the (B) low)" }],
      label: "NEXT: Micro (C) up after (B) (owner sets the (B) low)" },
    expectedNext: { wave: "C", degree: "micro", direction: "UP", active: true, after: "(B) LOW (owner confirms)", label: "Micro (C) UP after (B)" },
    structuralReference: A0, structuralReferenceLabel: mustHold.label, earlyWarning: null, earlyWarningLabel: null,
    completionRule: `(B) end is set only by the owner; (A) end ${f2(A1)} is CANDIDATE (owner confirms)`, completionConfirmed: false, source: ph.sourceId,
    previousView: { stage: base.micro?.stage ?? null, note: "Micro card before the owner 12/14 count (red = Micro)" },
    ...common,
  };
  // SUBMICRO inside Micro (B): c-down extension six boxes (b - a x ratio). Own keys subC.*.
  const subLevels = SUBMICRO_C_DOWN_RATIOS.map(r => ({ key: `subC.${r}`, ratio: r, price: tick(b - subALen * r), status: "WATCH", levelType: "SUBMICRO_C_DOWN_EXTENSION_OF_A",
    label: `c down ${r === 1 ? "1.000" : String(r)} ${f2(tick(b - subALen * r))}` }));
  const subAbc = { rule: "SUBMICRO_ABC_DOWN_IN_MICRO_B", status: "CANDIDATE", pattern: "ZIGZAG",
    a: { from: at(ph), ...at(sa), length: subALen, barCloseUtc: azBarCloseIso(sa), status: "CANDIDATE", label: `a ${f2(A1)} (${when(ph)}) -> ${f2(a)} (${when(sa)}) [${f2(subALen)}]` },
    b: { ...at(sb), barCloseUtc: bBar, status: "CANDIDATE", label: `b ${f2(b)} (${when(sb)})` },
    c: { from: at(sb), barCloseUtc: bBar, status: "IN_PROGRESS", label: `c down from ${f2(b)} (owner sets the c end)` },
    patternDies, label: `Submicro a-b-c down inside Micro (B): a ${f2(A1)} -> ${f2(a)} · b ${f2(b)} · c down now — CANDIDATE` };
  const submicro = {
    degree: "submicro", activeWave: "C", direction: "DOWN", stage: SUBMICRO_C_IN_MICRO_B_1214_STAGE,
    headline: `SUBMICRO — inside Micro (B): a ${f2(A1)} -> ${f2(a)}, b ${f2(b)}; c DOWN now — CANDIDATE`,
    status: "SUBMICRO_C_DOWN_IN_PROGRESS", countStatus: "CANDIDATE_OWNER_CONFIRMS",
    parentDegree: "micro", parentWave: "B", parentLabel: "Micro (B) down", parentConfirmed: false,
    ownerCardChoice: { decidedAz: sb.ownerQuoteAz ?? null, ownerQuote: sb.ownerQuote ?? null, principle: "P15", label: "Owner 12/14: blue = Submicro (a-b-c inside Micro (B))" },
    // Running-low layer (same evaluation as the red (B) card): from the b bar close, the running low marks the c-down boxes; a 10m close
    // below hardLimit (Micro (A) start) voids the count; the one stop line is unchanged.
    redA: { wave: "b", to: at(sb), label: subAbc.b.label }, abc: subAbc,
    waves: [{ wave: "a", mark: "a", from: at(ph), to: at(sa), length: subALen, status: "END_CANDIDATE" }, { wave: "b", mark: "b", from: at(sa), to: at(sb), status: "END_CANDIDATE" },
      { wave: "C", mark: "c", from: at(sb), to: null, status: "IN_PROGRESS" }],
    bLowSoFar: null, fibMethod: "SUBMICRO_C_DOWN_EXTENSION_OF_A", fibSource: "engine22.buildMicroAbSubmicroC1214V1",
    levelsLabel: `SUBMICRO c DOWN = b ${f2(b)} - a ${f2(subALen)} x RATIO: ${subLevels.map(l => `${l.ratio} ${f2(l.price)}`).join(" / ")} (P3: nothing past 1.618)`,
    levels: subLevels,
    retraceStandard: { fromUtc, sixBoxFromUtc: fromUtc, ratios: subLevels.map(l => l.ratio), label: "Submicro c-down six boxes (P3 intraday set)" },
    hardLimit: { ...hardLimit, label: `HARD LIMIT ${f2(A0)} (Micro (A) start): a 10m close below = ${voidText}` },
    w1MustHold: mustHold, killRule: kr, kill: redB.kill, bearCase,
    next: { status: "NEXT_MICRO_C_UP", levels: [], rows: [{ row: "NEXT", status: "NEXT", wave: "C", mark: "(C)", direction: "UP", numbersPublished: false, label: "NEXT: c end = Micro (B) end, then Micro (C) up (owner)" }],
      label: "NEXT: c end = Micro (B) end, then Micro (C) up (owner)" },
    expectedNext: { wave: "C", degree: "micro", direction: "UP", active: true, after: "SUBMICRO c LOW = Micro (B) LOW (owner confirms)", label: "Micro (C) UP after the Submicro c low" },
    structuralReference: A0, structuralReferenceLabel: mustHold.label, earlyWarning: null, earlyWarningLabel: null,
    completionRule: "c end (= Micro (B) end) is set only by the owner", completionConfirmed: false, source: sb.sourceId,
    p14History: redB.p14History, redBHistory: redB,
    previousView: { stage: SUBMICRO_RED_B_STAGE, untilUtc: fromUtc, note: "Submicro red (A)/(B) card (owner 12/11) replaced by the owner 12/14 count (red = Micro)" },
    ...common,
  };
  let minute = { ...bm, innerDegree: { ...(bm.innerDegree ?? {}), degree: "micro", label: `Micro (A) up ${f2(A0)} → ${f2(A1)} (candidate), (B) down now; Submicro c down inside (B)` } };
  // Owner 12/14 11:31-11:43 AZ ("3 please use 7052" = the Minute (ii) low 7052.50 ESH7; "yes put those in" = the Minute (iii) fibs as a
  // NEXT row, not started, P14): anchor minute.w2.end.1214 (point in time, own publishFromUtc). DISPLAY on the Minute card only: the
  // (ii) end value shown and the NEXT (iii) six boxes (owner (ii) low + (i) x 0.618 / 0.786 / 1.000 / 1.272 / 1.382 / 1.618), status
  // NOT_STARTED, displayOnly (no touches, no alerts, not read by Engine 3/4) until the owner confirms (iii). The P14 card that keeps the
  // Minute ladder / stop line / B-crossed state running is unchanged (its A stays the P14 A).
  const pm = card["minute.w2.end.1214"], w1lo = card["minute.w1.low"]?.price, w1hi = card["minute.w1.high"]?.price;
  if (pm && num(pm.price) && Number.isFinite(ms(pm)) && num(w1lo) && num(w1hi) && pm.price > S && pm.price < w1hi) {
    const X = pm.price, old = bm.waveEnd?.price, w1Len = tick(w1hi - w1lo);
    const swap = (txt) => (typeof txt === "string" && num(old) ? txt.split(f2(old)).join(f2(X)) : txt);
    const nextLevels = SUBMICRO_C_DOWN_RATIOS.map(r => ({ key: `minuteIiiNext.${r}`, ratio: r, price: tick(X + w1Len * r), status: "NOT_STARTED", displayOnly: true,
      levelType: "MINUTE_III_NEXT_EXTENSION_OF_I", label: `(iii) ${r === 1 ? "1.000" : String(r)} x (i) ${f2(tick(X + w1Len * r))}` }));
    const nextLabel = `NEXT: Minute (iii) UP — NOT STARTED until the P14 confirm (owner). From the (ii) low ${f2(X)} + (i) ${f2(w1Len)} x: ${nextLevels.map(l => `${l.ratio} ${f2(l.price)}`).join(" / ")}`;
    minute = { ...minute,
      headline: swap(minute.headline),
      waveEnd: minute.waveEnd ? { ...minute.waveEnd, price: X, p14APrice: old ?? null, ownerSet: { anchorId: pm.anchorId ?? null, quoteAz: pm.ownerQuoteAz ?? null }, label: swap(minute.waveEnd.label) } : minute.waveEnd,
      w2EndCandidate: minute.w2EndCandidate ? { ...minute.w2EndCandidate, price: X, label: swap(minute.w2EndCandidate.label) } : minute.w2EndCandidate,
      w2Low: minute.w2Low ? { ...minute.w2Low, price: X, dateAz: pm.dateAz ?? minute.w2Low.dateAz, timeAz: pm.timeAz ?? minute.w2Low.timeAz } : minute.w2Low,
      waves: Array.isArray(minute.waves) ? minute.waves.map(w => (w?.to && num(old) && w.to.price === old ? { ...w, to: { ...w.to, price: X, dateAz: pm.dateAz ?? w.to.dateAz, timeAz: pm.timeAz ?? w.to.timeAz } } : w)) : minute.waves,
      next: { ...(minute.next ?? {}), status: "NEXT_W3_NOT_STARTED", levels: [], label: nextLabel,
        rows: [{ row: "NEXT", status: "NOT_STARTED", wave: "W3", mark: "(iii)", direction: "UP", numbersPublished: true, displayOnly: true, levels: nextLevels, label: nextLabel }] },
      iiiNext: { status: "NOT_STARTED", displayOnly: true, from: { price: X, dateAz: pm.dateAz ?? null, timeAz: pm.timeAz ?? null }, w1Length: w1Len, levels: nextLevels, label: nextLabel },
    };
  }
  // Owner 12/14 14:42 AZ ("all it did is to sweep the lows and take liquidty submciro and micro are most likely done but we cant confirm
  // put them back"): anchor micro.b.low.1214b (own publishFromUtc) = Micro (B) end CANDIDATE = Submicro c end CANDIDATE at the sweep low.
  // From then: the (A)-(B)-(C) void line is a 10m close below the sweep low (not the (A) start); both cards show the (B)/(c) end as a
  // CANDIDATE (owner confirms); Micro (C) up = NEXT row, six boxes (B low + (A) x 0.618..1.618), NOT_STARTED, display only.
  const sw = card["micro.b.low.1214b"];
  if (sw && num(sw.price) && Number.isFinite(ms(sw)) && sw.price < A0 && ms(sw) > ms(sb)) {
    const L = sw.price, swWhen = when(sw);
    const vt2 = "(A)-(B)-(C) void: owner recounts";
    const hl2 = { price: L, rule: "MICRO_B_SWEEP_LOW", label: `MUST HOLD ${f2(L)} (Micro (B) sweep low ${swWhen}): a 10m close below = ${vt2} (alert; not a stop)` };
    const mh2 = { ...mustHold, price: L, rule: `10m close below ${f2(L)}`, result: vt2, label: hl2.label, armedFromUtc: azBarCloseIso(sw) };
    const pd2 = { price: L, rule: `10m close below ${f2(L)}`, label: `${vt2} on a 10m close below ${f2(L)} (alert; not a stop)` };
    const cLevels = SUBMICRO_C_DOWN_RATIOS.map(r => ({ key: `microCNext.${r}`, ratio: r, price: tick(L + aLen * r), status: "NOT_STARTED", displayOnly: true,
      levelType: "MICRO_C_NEXT_EXTENSION_OF_A", label: `(C) ${r === 1 ? "1.000" : String(r)} x (A) ${f2(tick(L + aLen * r))}` }));
    const cLabel = `NEXT: Micro (C) UP — not started (owner confirms the (B) end). From the (B) low ${f2(L)} + (A) ${f2(aLen)} x: ${cLevels.map(l => `${l.ratio} ${f2(l.price)}`).join(" / ")}`;
    const cNext = { status: "NEXT_MICRO_C_UP", levels: [], label: cLabel,
      rows: [{ row: "NEXT", status: "NOT_STARTED", wave: "C", mark: "(C)", direction: "UP", numbersPublished: true, displayOnly: true, levels: cLevels, label: cLabel }] };
    const endCand = { price: L, dateAz: sw.dateAz ?? null, timeAz: sw.timeAz ?? null, status: "CANDIDATE", ownerConfirms: true, autoConfirm: false,
      ownerQuote: sw.ownerQuote ?? null, ownerQuoteAz: sw.ownerQuoteAz ?? null, label: `END CANDIDATE ${f2(L)} (${swWhen}; sweep of the lows, owner: most likely done, not confirmed)` };
    Object.assign(micro, { hardLimit: hl2, w1MustHold: mh2, abc: { ...micro.abc, patternDies: pd2 }, structuralReference: L, structuralReferenceLabel: hl2.label,
      status: "MICRO_B_END_CANDIDATE_C_NEXT", bEndCandidate: endCand, next: cNext,
      headline: `MICRO — (A) up ${f2(A0)} -> ${f2(A1)}; (B) END CANDIDATE ${f2(L)} (sweep, ${swWhen}; not confirmed); (C) UP NEXT`,
      waves: micro.waves.map(w => w.wave === "B" ? { ...w, to: at(sw), status: "END_CANDIDATE" } : w),
      expectedNext: { ...micro.expectedNext, after: `(B) END CANDIDATE ${f2(L)} (owner confirms)` } });
    Object.assign(submicro, { hardLimit: { ...hl2, label: `HARD LIMIT ${f2(L)} (sweep low): a 10m close below = ${vt2}` }, w1MustHold: mh2,
      abc: { ...submicro.abc, patternDies: pd2, c: { ...submicro.abc.c, end: endCand, status: "END_CANDIDATE" } }, structuralReference: L, structuralReferenceLabel: hl2.label,
      status: "SUBMICRO_C_END_CANDIDATE", cEndCandidate: endCand, next: cNext,
      headline: `SUBMICRO — c END CANDIDATE ${f2(L)} (sweep, ${swWhen}; not confirmed) = Micro (B) end; then Micro (C) UP`,
      waves: submicro.waves.map(w => w.wave === "C" ? { ...w, to: at(sw), status: "END_CANDIDATE" } : w) });
  }
  return { ...base, minute, micro, submicro };
}
// Owner 12/15 13:11-13:16 AZ (decision minute-ii-not-done-20261215, from its effectiveFromUtc): the Minute card = (i) 6898.00 (Primary 4
// low) -> 7438.25, (ii) DOWN NOT DONE (low so far from the owner / feed), hard limit = the (i) start (R1). Six retracement boxes of (i)
// (0.236-0.786 + 1.000 = the hard limit), TOUCHED where the low so far reached them; (iii) NEXT six boxes from the low so far, display only
// (not started). The killRule state (owner-removed stop line) is kept, so the count gate is unchanged. Micro / Submicro / Minor unchanged.
export const MINUTE_II_1215_STAGE = "MINUTE_II_DOWN_NOT_DONE_1215";
const MINUTE_II_RATIOS = [0.236, 0.382, 0.5, 0.618, 0.786, 1];
const MINUTE_III_NEXT_RATIOS = [0.618, 0.786, 1, 1.272, 1.382, 1.618];
export function applyMinuteIi1215V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const lo = card?.["minute.ii1215.i.low"], hi = card?.["minute.ii1215.i.high"], ls = card?.["minute.ii1215.low.so.far"];
  const okP = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  if (!okP(lo) || !okP(hi) || !(hi.price > lo.price)) return cards;
  const L = lo.price, H = hi.price, len = tick(H - L);
  const low = okP(ls) && ls.price > L && ls.price < H ? ls.price : null;
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const depth = low === null ? null : Math.round(((H - low) / len) * 1000) / 1000;
  const hl = { price: L, rule: "MINUTE_I_START_R1", label: `HARD LIMIT ${f2(L)} (Minute (i) start = Primary 4 low): a 10m close below = Minute count dead (R1), owner recounts` };
  const levels = MINUTE_II_RATIOS.map(r => {
    const price = tick(H - len * r);
    return { key: `minuteIi1215.r${String(Math.round(r * 1000)).padStart(4, "0")}`, ratio: r, label: r === 1 ? "1.000 (i) start = hard limit" : r.toFixed(3),
      price, status: low !== null && low <= price ? "TOUCHED" : "WATCH", levelType: r === 1 ? "MINUTE_II_HARD_LIMIT" : "MINUTE_II_RETRACEMENT_OF_I", notWaveEnding: true };
  });
  const from = low ?? L;
  const nextLevels = MINUTE_III_NEXT_RATIOS.map(r => ({ key: `minuteIii1215Next.${r}`, ratio: r, price: tick(from + len * r), status: "NOT_STARTED", displayOnly: true,
    levelType: "MINUTE_III_NEXT_EXTENSION_OF_I", label: `(iii) ${r === 1 ? "1.000" : String(r)} x (i) ${f2(tick(from + len * r))}` }));
  const nextLabel = `NEXT: Minute (iii) UP — NOT STARTED ((ii) not done; owner confirms the (ii) end). From the (ii) low so far ${f2(from)} + (i) ${f2(len)} x: ${nextLevels.map(l => `${l.ratio} ${f2(l.price)}`).join(" / ")}`;
  const old = cards.minute ?? null;
  const minute = {
    degree: "minute", activeWave: "W2", direction: "DOWN", stage: MINUTE_II_1215_STAGE, status: "W2_DOWN_NOT_DONE",
    parentDegree: "minor", parentWave: null, parentLabel: "Minor (owner to confirm)",
    headline: `MINUTE — (i) ${f2(L)} -> ${f2(H)} (${f2(len)} pts); (ii) DOWN NOT DONE${low === null ? "" : ` — low so far ${f2(low)} (${depth} of (i))`}; hard limit ${f2(L)}`,
    w1: { low: at(lo), high: at(hi), length: len }, levels, fibMethod: "W2_DOWN_RETRACEMENT_OF_I", fibSource: "engine22.minuteIi1215.v1",
    hardLimit: hl, mustHold: { price: L, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(L)}`, status: "WATCHING", label: hl.label },
    structuralReference: L, structuralReferenceLabel: hl.label,
    lowSoFar: low === null ? null : { ...at(ls), depthOfI: depth, label: `(ii) low so far ${f2(low)} (${ls.dateAz} ${ls.timeAz} AZ) — not the end` },
    waveEnd: { status: "NOT_DONE", price: low, label: low === null ? "(ii) not done" : `(ii) NOT DONE — low so far ${f2(low)} (owner: wave 2 is still not done)` },
    waves: [{ wave: 1, mark: "(i)", from: at(lo), to: at(hi), length: len, status: "COMPLETE" },
      { wave: 2, mark: "(ii)", from: at(hi), to: low === null ? null : at(ls), status: "DEVELOPING" }],
    next: { status: "NEXT_W3_NOT_STARTED", levels: [], label: nextLabel,
      rows: [{ row: "NEXT", status: "NOT_STARTED", wave: "W3", mark: "(iii)", direction: "UP", numbersPublished: true, displayOnly: true, levels: nextLevels, label: nextLabel }] },
    expectedNext: { active: false, after: "(ii) END (owner confirms)", label: "Minute (iii) UP after the (ii) end" },
    killRule: old?.killRule ? { ...old.killRule } : null, ...(old?.stopLineOff ? { stopLineOff: old.stopLineOff } : {}),
    innerDegree: old?.innerDegree ?? null,
    ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz },
    previousView: old ? { stage: old.stage ?? null, untilUtc: dec.fromUtc, note: "Minute (i) 6982.50 -> 7438.25 / (ii) P14 card replaced by the owner 12/15 count ((i) from the Primary 4 low)" } : null,
    completionConfirmed: false, researchOnly: true, noExecution: true, noPermissionCreated: true,
  };
  // Owner 12/15 13:35-13:36 AZ ("is minor 1 done when minute finishes 5 waves up?" / "get these done"): the Minor card = Minor 1 (or A)
  // UP, CANDIDATE, from the same 6898.00 start: Minute (i) done, (ii) running, (iii)-(v) to come; Minor 1 ends when Minute (v) ends. The
  // old Minor 1 / 2 swings (6899 -> 7314.25 -> 6982.50) sit inside Minute (i) and come off. Same hard limit. No Minor fib levels (the owner
  // gave none). Stop-new-trades line: OFF (owner 12/14), so the count gate reads OWNER_REMOVED (no change to trade permission).
  const oldMinor = cards.minor ?? null;
  const offFrom = minute.killRule?.removedFromUtc ?? old?.killRule?.removedFromUtc ?? null;
  const minor = {
    degree: "minor", activeWave: "W1", direction: "UP", stage: MINOR_1_1215_STAGE, status: "MINOR_1_UP_IN_PROGRESS",
    headline: `MINOR 1 (or A) UP — CANDIDATE from ${f2(L)} (Primary 4 low): Minute (i) ${f2(L)} -> ${f2(H)} done, (ii) running, (iii)-(v) to come; Minor 1 ends when Minute (v) ends`,
    w1: { low: at(lo), high: null, length: null }, waves: [{ wave: 1, mark: "1 (or A)", from: at(lo), to: null, status: "DEVELOPING", inside: "Minute (i) done, (ii) running" }],
    levels: [], levelsNote: "No Minor levels (owner gave none); Minute (iii) targets on the Minute card",
    hardLimit: { ...hl, label: `HARD LIMIT ${f2(L)} (Minor 1 start = Primary 4 low): a 10m close below = count dead (R1), owner recounts` },
    structuralReference: L, structuralReferenceLabel: `Minor 1 start ${f2(L)} (Primary 4 low)`,
    alternate: "Lesson #16: if the rise proves to be three waves, it is Minor A (then B down, C up), not Minor 1",
    killRule: { price: L, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(L)}`, ownerRemoved: true, removedFromUtc: offFrom,
      label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it" },
    innerDegree: { degree: "minute", label: `Minute (i) ${f2(L)} -> ${f2(H)} done; (ii) down not done${low === null ? "" : ` (low so far ${f2(low)})`}` },
    completionRule: "Minor 1 end = the Minute (v) end (owner confirms); Minor 2 must stay above the Minor 1 start",
    ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: "is minor 1 done when minute finishes 5 waves up? … get these done", quoteAz: "2026-12-15 13:36" },
    previousView: oldMinor ? { stage: oldMinor.stage ?? null, untilUtc: dec.fromUtc, note: "Minor 1 / 2 (6899 -> 7314.25 -> 6982.50) sit inside the owner 12/15 Minute (i)" } : null,
    completionConfirmed: false, researchOnly: true, noExecution: true, noPermissionCreated: true,
  };
  return { ...cards, minute, minor };
}
export const MINOR_1_1215_STAGE = "MINOR_1_UP_IN_PROGRESS_1215";
// Owner 12/15 14:59 AZ (decision micro-submicro-bot-count-20261215): Submicro = A-B-C down (bot count), C running, six C boxes
// (B - A x 0.618 .. 1.618; tight, P3); wrong on a 10m close above B. Micro = the drop from the A start still running (labels open), low
// so far tracked by the touch layer. Both keep the owner-removed stop line (gate OWNER_REMOVED, trade permission unchanged).
// Owner 12/15 16:08 AZ (decision submicro-owner-abc-20261215): Submicro = the owner's blue (A)-(B)-(C) down, (C) END CANDIDATE; six C
// boxes (B - A x 0.618 .. 1.618), TOUCHED down to the end; wrong on a 10m close below the (C) end. Stop line stays off.
export const SUBMICRO_ABC_END_1215B_STAGE = "SUBMICRO_ABC_DOWN_END_1215B";
export function applySubmicroOwner1215bV1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const a0 = g("submicro.o1215.a.start"), a1 = g("submicro.o1215.a.end"), b = g("submicro.o1215.b.end"), c = g("submicro.o1215.c.end");
  if (![a0, a1, b, c].every(ok) || !(a0.price > b.price && b.price > a1.price && a1.price > c.price)) return cards;
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const aLen = tick(a0.price - a1.price), B = b.price, C = c.price;
  const levels = [0.618, 0.786, 1, 1.272, 1.382, 1.618].map(r => { const price = tick(B - aLen * r);
    return { key: `submicroOwnerC1215b.${r}`, ratio: r, label: `(C) ${r === 1 ? "1.000" : String(r)} x (A) ${f2(price)}`, price,
      status: C <= price ? "TOUCHED" : "WATCH", ...(C <= price ? { touchEvidenceAvailable: true, touchEvidenceType: "OWNER_C_LOW" } : {}),
      levelType: "SUBMICRO_C_DOWN_TARGET", notWaveEnding: false }; });
  const wrong = { price: C, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(C)}`, status: "WATCHING",
    label: `WRONG IF a 10m close below ${f2(C)} ((C) end): (C) not done, owner recounts (alert; not a stop)` };
  const submicro = { degree: "submicro", activeWave: "C", direction: "DOWN", stage: SUBMICRO_ABC_END_1215B_STAGE, status: "SUBMICRO_C_END_CANDIDATE",
    headline: `SUBMICRO — (A) ${f2(a0.price)} -> ${f2(a1.price)} (${f2(aLen)}), (B) ${f2(B)}, (C) END CANDIDATE ${f2(C)} (${f2(Math.round((B - C) / aLen * 100) / 100)} x (A)); Micro circled C up next`,
    waves: [{ wave: "A", mark: "(A)", from: at(a0), to: at(a1), length: aLen, status: "COMPLETE" }, { wave: "B", mark: "(B)", from: at(a1), to: at(b), status: "COMPLETE" },
      { wave: "C", mark: "(C)", from: at(b), to: at(c), status: "END_CANDIDATE" }],
    levels, fibMethod: "C_DOWN_B_MINUS_A_TIMES_RATIO", waveEnd: { status: "CANDIDATE", price: C, ownerConfirms: true, label: `(C) END CANDIDATE ${f2(C)} (owner)` },
    invalidation: wrong, mustHold: wrong, structuralReference: C, structuralReferenceLabel: wrong.label,
    killRule: { price: C, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(C)}`, ownerRemoved: true,
      removedFromUtc: cards.submicro?.killRule?.removedFromUtc ?? null, label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it" },
    expectedNext: { active: true, after: "MICRO CIRCLED C UP", label: "Micro circled C up from the (C) end" },
    ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz },
    researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false };
  return { ...cards, submicro };
}
// Owner 12/16 06:17 AZ (decision micro-owner-abc-20261216): Micro = the owner's red (0)-(A)-(B)-(C) down, (C) END CANDIDATE; six C boxes
// (B - A x 0.618 .. 1.618), TOUCHED down to the end (green); wrong on a 10m close below the (C) end. Stop line stays off.
export const MICRO_ABC_END_1216_STAGE = "MICRO_ABC_DOWN_END_1216";
export function applyMicroOwner1216V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const a0 = g("micro.o1216.a.start"), a1 = g("micro.o1216.a.end"), b = g("micro.o1216.b.end"), c = g("micro.o1216.c.end");
  if (![a0, a1, b, c].every(ok) || !(a0.price > b.price && b.price > a1.price && a1.price > c.price)) return cards;
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const aLen = tick(a0.price - a1.price), B = b.price, C = c.price;
  const levels = [0.618, 0.786, 1, 1.272, 1.382, 1.618].map(r => { const price = tick(B - aLen * r);
    return { key: `microOwnerC1216.${r}`, ratio: r, label: `(C) ${r === 1 ? "1.000" : String(r)} x (A) ${f2(price)}`, price,
      status: C <= price ? "TOUCHED" : "WATCH", ...(C <= price ? { touchEvidenceAvailable: true, touchEvidenceType: "OWNER_C_LOW" } : {}),
      levelType: "MICRO_C_DOWN_TARGET", notWaveEnding: false }; });
  const wrong = { price: C, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(C)}`, status: "WATCHING",
    label: `WRONG IF a 10m close below ${f2(C)} ((C) end): (C) not done, owner recounts (alert; not a stop)` };
  const micro = { degree: "micro", activeWave: "C", direction: "DOWN", stage: MICRO_ABC_END_1216_STAGE, status: "MICRO_C_END_CANDIDATE",
    publishFromUtc: dec.fromUtc, publishedAtUtc: dec.fromUtc, // owner 12/16 11:31 AZ: card age for the readers
    headline: `MICRO — (A) ${f2(a0.price)} -> ${f2(a1.price)} (${f2(aLen)}), (B) ${f2(B)}, (C) END CANDIDATE ${f2(C)} (${f2(Math.round((B - C) / aLen * 100) / 100)} x (A)); ii label open`,
    waves: [{ wave: "A", mark: "(A)", from: at(a0), to: at(a1), length: aLen, status: "COMPLETE" }, { wave: "B", mark: "(B)", from: at(a1), to: at(b), status: "COMPLETE" },
      { wave: "C", mark: "(C)", from: at(b), to: at(c), status: "END_CANDIDATE" }],
    levels, fibMethod: "C_DOWN_B_MINUS_A_TIMES_RATIO", waveEnd: { status: "CANDIDATE", price: C, ownerConfirms: true, label: `(C) END CANDIDATE ${f2(C)} (owner)` },
    invalidation: wrong, mustHold: wrong, structuralReference: C, structuralReferenceLabel: wrong.label,
    killRule: { price: C, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(C)}`, ownerRemoved: true,
      removedFromUtc: cards.micro?.killRule?.removedFromUtc ?? cards.submicro?.killRule?.removedFromUtc ?? null, label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it" },
    expectedNext: { active: true, after: "UP FROM THE (C) END", label: "Up from the (C) end (owner labels next)" },
    ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz },
    researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false };
  return { ...cards, micro };
}
// Owner 12/16 08:25 AZ (decision primary4-end-candidate-20261216): Primary 4 END CANDIDATE 6922.25 (ESH7). Minor 1 / Minute (i) UP
// CANDIDATES from it, Submicro = first leg up (bot read). Prices here are the stored frame (ESZ6 = ESH7 - 63.75 while the roll display
// translation is on). Six boxes each; wrong on a 10m close below the start (the touch layer marks it); stop line stays off.
export const P4_END_1216_STAGES = Object.freeze({minor: "MINOR_1_UP_FROM_P4_END_1216", minute: "MINUTE_I_UP_FROM_P4_END_1216", submicro: "SUBMICRO_FIRST_LEG_UP_1216"});
const P4E = {start: 6858.5, startDateAz: "2026-12-15", startTimeAz: "18:40", cLegHigh: 7438.25, microHigh: 7133.0, leg1High: 6954.0, leg1DateAz: "2026-12-16", leg1TimeAz: "02:30", k: 63.75};
export function applyP4End1216V1(cards, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const S = P4E.start, startAt = {price: S, dateAz: P4E.startDateAz, timeAz: P4E.startTimeAz};
  const d = x => f2(x); // stored-frame text: the roll display layer / dashboard show it in ESH7 (Minor, Minute, Submicro all translated)
  const off = from => ({price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${d(S)}`, ownerRemoved: true,
    removedFromUtc: from ?? null, label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it"});
  const wrong = {price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${d(S)}`, status: "WATCHING",
    label: `WRONG IF a 10m close below ${d(S)} (Primary 4 end candidate): owner recounts (alert; not a stop)`};
  const R = [0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const up = (key, hi) => R.map(r => { const price = tick(S + (hi - S) * r);
    return {key: `${key}.r${String(Math.round(r * 1000)).padStart(4, "0")}`, ratio: r, label: `${r.toFixed(3)} ${d(price)}`, price, status: "WATCH", levelType: "UP_RETRACEMENT_RESISTANCE", notWaveEnding: true}; });
  const common = {researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false,
    ownerDecision: {id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz}, p4End1216: true,
    // Owner 12/16 11:31 AZ: readers (Engine 3 v7, Engine 29, Engine 6) need the card's age: publish time = the owner decision time.
    publishFromUtc: dec.fromUtc, publishedAtUtc: dec.fromUtc,
    invalidation: wrong, mustHold: wrong, structuralReference: S, structuralReferenceLabel: wrong.label, waveStart: startAt};
  const offFrom = cards.minute?.killRule?.removedFromUtc ?? cards.micro?.killRule?.removedFromUtc ?? null;
  const minor = {degree: "minor", activeWave: "W1", direction: "UP", stage: P4_END_1216_STAGES.minor, status: "MINOR_1_UP_CANDIDATE",
    headline: `MINOR 1 UP — CANDIDATE from ${d(S)} (Primary 4 end candidate); boxes = retracement of the Primary 4 C leg ${d(P4E.cLegHigh)} -> ${d(S)}`,
    waves: [{wave: 1, mark: "1", from: startAt, to: null, status: "DEVELOPING"}], levels: up("minorP4C1216", P4E.cLegHigh),
    fibMethod: "UP_RETRACEMENT_OF_P4_C_LEG", killRule: off(offFrom), ...common};
  minor.next = {status: "NOW", label: `MINOR 1 UP — BOXES: RETRACEMENT OF THE PRIMARY 4 C LEG ${d(P4E.cLegHigh)} -> ${d(S)}`,
    rows: [{row: "NOW", status: "IN_PROGRESS", wave: "W1", mark: "1", direction: "UP", numbersPublished: true, displayOnly: true, levels: minor.levels, label: `MINOR 1 UP — RETRACEMENT OF THE PRIMARY 4 C LEG ${d(P4E.cLegHigh)} -> ${d(S)}`}]};
  const minute = {degree: "minute", activeWave: "W1", direction: "UP", stage: P4_END_1216_STAGES.minute, status: "MINUTE_I_UP_CANDIDATE",
    headline: `MINUTE (i) UP — CANDIDATE from ${d(S)}; boxes = retracement of the Micro drop ${d(P4E.microHigh)} -> ${d(S)}`,
    waves: [{wave: 1, mark: "(i)", from: startAt, to: null, status: "DEVELOPING"}], levels: up("minuteMicro1216", P4E.microHigh),
    fibMethod: "UP_RETRACEMENT_OF_MICRO_DROP", killRule: off(offFrom), ...common};
  minute.next = {status: "NOW", label: `MINUTE (i) UP — BOXES: RETRACEMENT OF THE MICRO DROP ${d(P4E.microHigh)} -> ${d(S)}`,
    rows: [{row: "NOW", status: "IN_PROGRESS", wave: "W1", mark: "(i)", direction: "UP", numbersPublished: true, displayOnly: true, levels: minute.levels, label: `MINUTE (i) UP — RETRACEMENT OF THE MICRO DROP ${d(P4E.microHigh)} -> ${d(S)}`}]};
  const len = tick(P4E.leg1High - S);
  // Shape (Engine 3 v7 / Engine 29 reader): activeWave W2 DOWN = the pullback of leg 1 (W1 up), so the shared reader reads it.
  const submicro = {degree: "submicro", activeWave: "W2", direction: "DOWN", stage: P4_END_1216_STAGES.submicro, status: "SUBMICRO_LEG1_PULLBACK",
    w1: {low: startAt, high: {price: P4E.leg1High, dateAz: P4E.leg1DateAz, timeAz: P4E.leg1TimeAz}, length: tick(P4E.leg1High - S)},
    headline: `SUBMICRO — first leg up ${d(S)} -> ${d(P4E.leg1High)} (${f2(len)}), pullback now (bot read; owner labels next). The old blue A-B-C moved up to Micro`,
    waves: [{wave: 1, mark: "leg 1", from: startAt, to: {price: P4E.leg1High, dateAz: P4E.leg1DateAz, timeAz: P4E.leg1TimeAz}, length: len, status: "COMPLETE"},
      {wave: 2, mark: "pullback", from: {price: P4E.leg1High, dateAz: P4E.leg1DateAz, timeAz: P4E.leg1TimeAz}, to: null, status: "DEVELOPING"}],
    levels: R.map(r => { const price = tick(P4E.leg1High - len * r);
      return {key: `submicroLeg1Pull1216.r${String(Math.round(r * 1000)).padStart(4, "0")}`, ratio: r, label: `${r.toFixed(3)} ${d(price)}`, price, status: "WATCH", levelType: "PULLBACK_OF_LEG1", notWaveEnding: r !== 1}; }),
    fibMethod: "PULLBACK_RETRACEMENT_OF_LEG1", botCount: true, killRule: off(offFrom), ...common};
  return {...cards, minor, minute, submicro};
}
// Owner 12/16 ~12:20 AZ (decision submicro-123-count-20261216, issue #475 OWNER CALL): Submicro straight from the Primary 4 end candidate,
// NO A-B-C first: (1) 6858.50 -> 6954.00 (ESH7 6922.25 -> 7017.75), (2) low 6885.00 (ESH7 6948.75; owner also said 6948.25, bars show
// 6948.75, owner has not picked), (3) UP developing. The card is the standard W3 UP shape (P14/A12, one shared fib function
// buildMicroW2W3TransitionFibs via withDualFibMaps): W2 retracement (support) 0.236-0.786 + W3 extension (resistance) 0.382-1.618 (2.0 dropped: six boxes, cap 1.618), 0.25 rounding.
// Replaces the bot-read first-leg / pullback Submicro of applyP4End1216V1 from this decision's time (earlier views unchanged).
// Wrong if a 10m close below the (2) low; the Micro (C) end 6858.50 stays the parent hard limit (must hold); stop line stays OFF.
export const SUBMICRO_123_1216_STAGE = "W3_UP_DEVELOPING";
export const SUBMICRO_123_1216_MAX_RATIO = 1.618;
export function applySubmicro123Owner1216V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const s0 = g("submicro.o1216.w1.start"), s1 = g("submicro.o1216.w1.end"), s2 = g("submicro.o1216.w2.low");
  if (![s0, s1, s2].every(ok) || !(s0.price < s2.price && s2.price < s1.price)) return cards;
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const len = tick(s1.price - s0.price), W2 = s2.price, S = s0.price;
  const base = { degree: "submicro", activeWave: "W3", direction: "UP", stage: SUBMICRO_123_1216_STAGE,
    parentDegree: "micro", parentWave: null, parentLabel: "Micro (owner labels next)", parentConfirmed: false,
    w1: { low: at(s0), high: at(s1), length: len }, w2Low: at(s2), w2CompletionConfirmed: true, w2CompletedOwnerDecisionDate: s2.decisionDate ?? null,
    structuralReference: W2, publishFromUtc: dec.fromUtc };
  const dual = withDualFibMaps(base, Math.max(t, Date.parse(DUAL_FIB_FROM_UTC)));
  if (dual === base || !Array.isArray(dual.levels) || !Array.isArray(dual.retracementLevels)) return cards; // fail closed: no engine fibs, no card
  // Owner 12/16 12:41 AZ (WAVE_RULES E7.7 card checklist): six boxes max, Submicro ratios never above 1.618 -> the 2.0 extension is dropped.
  // W3 extension = 0.382 / 0.5 / 0.618 / 1.0 / 1.272 / 1.618; W2 retracement map = 0.236-0.786 (five). Same engine math, no new numbers.
  const capSix = ls => ls.filter(l => Number(l?.ratio) <= SUBMICRO_123_1216_MAX_RATIO).slice(0, 6);
  dual.levels = capSix(dual.levels); dual.retracementLevels = capSix(dual.retracementLevels);
  const wrong = { price: W2, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(W2)}`, status: "WATCHING",
    label: `WRONG IF a 10m close below the (2) low ${f2(W2)}: owner recounts (alert; not a stop)` };
  const microEnd = { price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(S)}`, status: "WATCHING",
    label: `MUST HOLD: Micro (C) end ${f2(S)} (parent hard limit; below it the whole count is void)` };
  const submicro = { ...dual, status: "SUBMICRO_3_UP_DEVELOPING", stage: SUBMICRO_123_1216_STAGE,
    headline: `SUBMICRO — (1) ${f2(S)} -> ${f2(s1.price)} (${f2(len)}), (2) low ${f2(W2)}, (3) UP developing; W2 retracement = support, W3 extension = resistance`,
    waves: [{ wave: 1, mark: "(1)", from: at(s0), to: at(s1), length: len, status: "COMPLETE" },
      { wave: 2, mark: "(2)", from: at(s1), to: at(s2), status: "COMPLETE" },
      { wave: 3, mark: "(3)", from: at(s2), to: null, status: "DEVELOPING" }],
    invalidation: wrong, mustHold: wrong, parentMustHold: microEnd, structuralReferenceLabel: wrong.label,
    killRule: cards.submicro?.killRule ?? { price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(S)}`, ownerRemoved: true,
      label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it" },
    expectedNext: { active: true, after: "(3) ENDS", label: "(4) DOWN after (3); must hold above the (1) high; owner labels" },
    ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz }, publishedAtUtc: dec.fromUtc,
    submicro123Count1216: true, researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false };
  return { ...cards, submicro };
}
// Owner 12/17 17:45-18:03 AZ (decision minute-ii-submicro-a-20261217) on the Wave Reader proposal 17:50 AZ (CANDIDATE):
// "same thing" (6922.25 and 6948.75 one base); "start bottom wave at that number. so know minute 1 is complete. do minute 2 fibs done
// with submicro abc down"; "yes wave 1 start at 6948.75"; "micro stays blank i guess for now".
// MINUTE (i) complete 6922.25 -> 7276.75 ESH7 (stored ESZ6 = ESH7 - 63.75), inner (1) 6948.75 -> 7058.50, (2) 7019.50, (3) 7129.50,
// (4) 7100.50, (5) 7276.75. MINUTE (ii) DOWN: six boxes = retrace of (i) (shared retraceSixBoxLevelsV1), 1.000 = (i) start = hard limit
// (display only); kill = a 10m close below the (i) start; (i) not done = a 10m close above the (i) end.
// SUBMICRO A-B-C DOWN, A running from the (i) end: six boxes = retrace of (5) (4) low -> (i) end; wrong if a 10m close above the (i) end;
// NEXT B UP, no numbers (C boxes only after B prints). MICRO blank: no owner count, no levels. Minor / Intermediate / Primary unchanged.
// P1 rules on the points are checked here; any break = no change (fail closed). Point in time: earlier views unchanged.
export const MINUTE_II_1217_STAGE = "MINUTE_II_DOWN_AFTER_I_1217";
export const SUBMICRO_A_1217_STAGE = "SUBMICRO_A_DOWN_IN_MINUTE_II_1217";
export const MICRO_BLANK_1217_STAGE = "NO_OWNER_COUNT";
export function applyMinuteIiSubmicroA1217V1(cards, card, dec, t) {
  return applyMinuteIiSubmicroAV1(cards, card, dec, t, { prefix: "minute.r1217", minuteStage: MINUTE_II_1217_STAGE, flag: "minuteIiSubmicroA1217", minuteOnly: false });
}
// Owner 12/18 12:03-12:04 AZ (decision minute-ii-20261218; issue #475, Wave Reader proposal 12:10 AZ relayed by the Engine 22 Manager):
// "when Submicro W5 ends, Minute (i) ends"; "tell reader to minute wave 1 fibs in when should be around 7381". MINUTE only: (i) 6922.25 ->
// 7383.75 ESH7 (end CANDIDATE = the Submicro W5 end candidate), inner (1) 6948.75 -> 7058.50, (2) 7019.50, (3) 7276.75, (4) 7218.50,
// (5) 7383.75; (ii) DOWN six boxes = retrace of (i); same lines as 12/17 ((i) not done = 10m close above the end; kill = 10m close below
// the (i) start). Submicro (W5 UP card), Micro (blank), Minor / Intermediate / Primary unchanged. Roles minute.r1218.*.
export const MINUTE_II_1218_STAGE = "MINUTE_II_DOWN_AFTER_I_1218";
export function applyMinuteIi1218V1(cards, card, dec, t) {
  return applyMinuteIiSubmicroAV1(cards, card, dec, t, { prefix: "minute.r1218", minuteStage: MINUTE_II_1218_STAGE, flag: "minuteIi1218", minuteOnly: true });
}
function applyMinuteIiSubmicroAV1(cards, card, dec, t, cfg) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const g = r => card?.[`${cfg.prefix}.${r}`], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const i0 = g("i.start"), w0 = g("w1.start"), w1 = g("w1.end"), w2 = g("w2.low"), w3 = g("w3.high"), w4 = g("w4.low"), i1 = g("i.end");
  if (![i0, w0, w1, w2, w3, w4, i1].every(ok)) return cards;
  const L1 = tick(w1.price - w0.price), L3 = tick(w3.price - w2.price), L5 = tick(i1.price - w4.price);
  if (!(i0.price <= w0.price && w0.price < w2.price && w2.price < w1.price && w1.price < w3.price && w1.price < w4.price && w4.price < w3.price && w3.price < i1.price)) return cards;
  if (L3 < L1 && L3 < L5) return cards; // (3) never the shortest
  if (L3 < L1 && !(L5 < L3)) return cards; // shrinking-waves cap
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const S = i0.price, E = i1.price, F = w4.price, lenI = tick(E - S), lenA = tick(E - F);
  const mLevels = retraceSixBoxLevelsV1({ impulseStart: S, impulseEnd: E, hardLimit: S, levelType: "MINUTE_W2_RETRACEMENT_OF_W1" });
  const sLevels = retraceSixBoxLevelsV1({ impulseStart: F, impulseEnd: E, levelType: "SUBMICRO_A_RETRACEMENT_OF_W5" });
  if (!mLevels || mLevels.length !== 6 || !sLevels || sLevels.length !== 6) return cards; // fail closed: no shared ladder, no card
  const quotes = dec.quotes ?? [], call = { callBy: dec.callBy ?? "WAVE_READER", callAz: dec.callAz ?? null, callLabel: dec.callLabel ?? null, callStatus: dec.callStatus ?? "CANDIDATE", ownerDirected: true };
  const pub = { ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes }, publishFromUtc: dec.fromUtc, publishedAtUtc: dec.fromUtc, ...call };
  const common = { researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false, [cfg.flag]: true };
  const stopOff = c => c?.killRule ?? { price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(S)}`, ownerRemoved: true,
    label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it" };
  const hard = { price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(S)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId: "MINUTE_II_BELOW_I_START",
    label: `HARD LIMIT ${f2(S)} = the (i) start (1.000): a 10m close below = count dead, owner recounts (alert; not a stop)` };
  const iNotDone = { price: E, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(E)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId: "MINUTE_I_NOT_DONE",
    label: cfg.iEndComplete ? `WRONG IF a 10m close above ${f2(E)} (the (i) end): (i) not done, owner recounts (alert; not a stop)`
      : `(i) NOT DONE if a 10m close above ${f2(E)} (back to the (i) card)` };
  const inner = [{ wave: 1, mark: "(1)", from: at(w0), to: at(w1), length: L1, status: "COMPLETE" },
    { wave: 2, mark: "(2)", from: { price: w1.price }, to: at(w2), length: tick(w1.price - w2.price), status: "COMPLETE" },
    { wave: 3, mark: "(3)", from: { price: w2.price }, to: at(w3), length: L3, status: "COMPLETE" },
    { wave: 4, mark: "(4)", from: { price: w3.price }, to: at(w4), length: tick(w3.price - w4.price), status: "COMPLETE" },
    { wave: 5, mark: "(5)", from: { price: w4.price }, to: at(i1), length: L5, status: cfg.iEndComplete ? "COMPLETE" : "END_CANDIDATE" }];
  // cfg.iEndComplete (owner 12/22, decision minute-i-end-submicro-six-20261222): the (i) end is owner-confirmed COMPLETE, not a candidate.
  const endSt = cfg.iEndComplete ? "CONFIRMED" : "CANDIDATE";
  const minute = { degree: "minute", activeWave: "W2", direction: "DOWN", stage: cfg.minuteStage, status: "MINUTE_II_DOWN_DEVELOPING",
    headline: cfg.iEndComplete ? `MINUTE (ii) DOWN — (i) UP COMPLETE ${f2(S)} -> ${f2(E)} (${f2(lenI)}) (owner); six boxes = retrace of (i); hard limit = (i) start ${f2(S)}`
      : `MINUTE (ii) DOWN — (i) COMPLETE ${f2(S)} -> ${f2(E)} (${f2(lenI)}), (i) end CANDIDATE; six boxes = retrace of (i); hard limit = (i) start ${f2(S)}`,
    w1: { low: at(i0), high: { ...at(i1), waveEndStatus: endSt }, length: lenI }, w1End: { ...at(i1), wave: "W1", status: cfg.iEndComplete ? "COMPLETE" : "CANDIDATE", publishFromUtc: dec.fromUtc },
    waves: [{ wave: 1, mark: "(i)", from: at(i0), to: at(i1), length: lenI, status: "COMPLETE", inner },
      { wave: 2, mark: "(ii)", from: { price: E }, to: null, status: "DEVELOPING" }],
    innerOfW1: { base: { low: at(i0), sameBaseAs: at(w0), label: `${f2(S)} and ${f2(w0.price)} one base (owner 17:45 'same thing')` }, waves: inner },
    fibMethod: "MINUTE_W2_RETRACEMENT_OF_W1", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `(ii) RETRACE OF (i) ${f2(S)} -> ${f2(E)} (${f2(lenI)}); 1.000 = hard limit / must hold (display only)`, levels: mLevels,
    retraceStandard: { fromUtc: RETRACE_STANDARD_FROM_UTC, ratios: mLevels.map(l => l.ratio), confirmPoints: C_CONFIRM_POINTS, cTagsAfterB: true,
      label: "One list: retracement of the prior impulse + hard limit (six boxes)" },
    hardLimit: hard, hardFloor: hard, invalidation: hard, mustHold: hard, w1NotDone: iNotDone,
    structuralReference: S, structuralReferenceLabel: hard.label, killRule: stopOff(cards.minute),
    expectedNext: { active: true, after: "(ii) ENDS", wave: "W3", direction: "UP", label: "(iii) UP after (ii) (display only; no numbers until (ii) ends)" },
    next: { status: "AFTER_II", label: "NEXT: (iii) UP after (ii) — not started; no numbers until (ii) ends",
      rows: [{ wave: "W3", mark: "(iii)", direction: "UP", status: "NOT_STARTED", displayOnly: true, label: "(iii) UP after (ii) (display only)", levels: [] }], levels: [] },
    ...(cfg.minuteOnly ? { supersedes: { stage: cards.minute?.stage ?? null } } : {}), ...pub, ...common };
  if (cfg.minuteOnly) return { ...cards, minute };
  const sWrong = { price: E, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(E)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId: "SUBMICRO_A_ABOVE_START",
    label: `WRONG IF a 10m close above ${f2(E)} (the A start = Minute (i) end): A not started, owner recounts (alert; not a stop)` };
  const submicro = { degree: "submicro", activeWave: "A", direction: "DOWN", stage: SUBMICRO_A_1217_STAGE, status: "SUBMICRO_A_DOWN_DEVELOPING",
    headline: `SUBMICRO A DOWN — A-B-C down inside Minute (ii); A from ${f2(E)}; six boxes = retrace of (5) ${f2(F)} -> ${f2(E)} (${f2(lenA)})`,
    parentDegree: "minute", parentWave: "W2", parentLabel: "Minute (ii) DOWN", parentConfirmed: false,
    aStart: { ...at(i1), waveEndStatus: "CANDIDATE" }, w5High: { ...at(i1), waveEndStatus: "CANDIDATE" }, w5: { from: at(w4), to: at(i1), length: lenA },
    waves: [{ wave: "A", mark: "A", from: at(i1), to: null, status: "DEVELOPING" }, { wave: "B", mark: "B", from: null, to: null, status: "NEXT" },
      { wave: "C", mark: "C", from: null, to: null, status: "AFTER_B" }],
    fibMethod: "SUBMICRO_A_RETRACEMENT_OF_W5", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `A RETRACE OF (5) ${f2(F)} -> ${f2(E)} (${f2(lenA)}); C boxes only after B prints`, levels: sLevels,
    retraceStandard: { fromUtc: RETRACE_STANDARD_FROM_UTC, ratios: sLevels.map(l => l.ratio), confirmPoints: C_CONFIRM_POINTS, cTagsAfterB: true,
      label: "One list: retracement of the prior impulse (six boxes)" },
    // readerInvalidation = the line Engine 3 v7 reads (owner 12/17 18:30 AZ: A is wrong on a 10m close ABOVE the A start, not the removed stop line).
    invalidation: sWrong, mustHold: sWrong, aWrongIf: sWrong, readerInvalidation: sWrong, parentMustHold: hard, killRule: stopOff(cards.submicro),
    expectedNext: { active: true, after: "A ENDS", wave: "B", direction: "UP", label: "B UP after A (display only; no numbers until A ends); C boxes only after B prints" },
    next: { status: "AFTER_A", label: "NEXT: B UP after A — not started; no numbers until A ends",
      rows: [{ wave: "B", mark: "B", direction: "UP", status: "NOT_STARTED", displayOnly: true, label: "B UP after A (display only)", levels: [] }], levels: [] },
    supersedes: { stage: SUBMICRO_123_1216_STAGE }, ...pub, ...common };
  const label = "Micro — blank: no owner count (owner 12/17 18:03 AZ 'micro stays blank i guess for now')";
  const q4 = quotes.find(q => /micro stays blank/.test(String(q?.quote ?? ""))) ?? null;
  const micro = { degree: "micro", activeWave: null, direction: null, stage: MICRO_BLANK_1217_STAGE, status: "NO_OWNER_COUNT", live: false,
    headline: label, label, noOwnerCount: { decidedAz: q4?.az ?? null, ownerQuote: q4?.quote ?? null, label },
    levels: [], targetsPublished: false, levelsLabel: "NO LEVELS — no owner count", killRule: null, hardLimit: null, mustHold: null, invalidation: null,
    next: { status: "NONE", levels: [], label: "None — no owner count" }, expectedNext: { active: false, label: "None — no owner count" },
    structuralReference: null, structuralReferenceLabel: null, earlyWarning: null, earlyWarningLabel: null, completionConfirmed: false,
    previousView: { stage: cards.micro?.stage ?? null, untilUtc: dec.fromUtc }, recountFromUtc: dec.fromUtc,
    ownerDecision: pub.ownerDecision, publishFromUtc: dec.fromUtc, publishedAtUtc: dec.fromUtc, researchOnly: true, noExecution: true, noPermissionCreated: true };
  return { ...cards, minute, submicro, micro };
}
// Owner 12/18 ~10:57 / ~11:00 AZ (decision submicro-w5-up-20261218; issue #475): "please update submicro right now show wave 5 could possible be
// done show wave 5 fibs up"; "... put these in submicro now" on the Wave Reader proposal (CANDIDATE). SUBMICRO only: W1 origin -> W5 UP,
// W5 end CANDIDATE. W5 boxes = W4 low + length x ratio (0.25 rounding): W1 x 0.618, W1 x 1.0, (W1 origin -> W3 end) x 0.618; a box at or
// above W4 + W3 length is dropped (W5 stays shorter than W3, P1.2). A box the W5 high already reached is TOUCHED at the W5 bar close.
// Lines: end CONFIRM = a 10m close below W4 (owner confirms); W5 EXTENDING = a 10m close above the W5 high (not a kill); count DEAD = a
// 10m close below W2 (Engine 3 v7 reads it via readerInvalidation). P1 rules checked here; any break = no change (fail closed).
export const SUBMICRO_W5_UP_1218_STAGE = "SUBMICRO_W5_UP_END_CANDIDATE_1218";
export function applySubmicroW5Up1218V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const g = r => card?.[`submicro.r1218.${r}`], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const p0 = g("w1.start"), p1 = g("w1.end"), p2 = g("w2.low"), p3 = g("w3.high"), p4 = g("w4.low"), p5 = g("w5.high");
  if (![p0, p1, p2, p3, p4, p5].every(ok)) return cards;
  const L1 = tick(p1.price - p0.price), L3 = tick(p3.price - p2.price), L5 = tick(p5.price - p4.price);
  if (!(p0.price < p2.price && p2.price < p1.price && p1.price < p3.price && p1.price < p4.price && p4.price < p3.price)) return cards;
  if (L3 < L1 && L3 < L5) return cards; // W3 never the shortest
  if (!(L5 < L3)) return cards; // owner call: W5 shorter than W3
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const W4 = p4.price, cap = tick(W4 + L3), L13 = tick(p3.price - p0.price);
  const endBarCloseUtc = (() => { const ms = Date.parse(`${p5.dateAz}T${String(p5.timeAz).padStart(5, "0")}:00-07:00`); return Number.isFinite(ms) ? new Date(ms + 600000).toISOString() : null; })();
  // Owner 12/21 09:33 AZ (decision submicro-w5-six-fibs-20261221, from its effectiveFromUtc): six W5 boxes, ascending; the W1 x 1.618
  // box is the LAST box / ceiling (below the W4 + W3 cap). Earlier views keep the three 12/18 boxes.
  // Owner 12/21 20:24 AZ (decision submicro-card-simple-20261221, from its effectiveFromUtc): "Rewrite the submicro card like the rest so
  // its easy to read and not confusing bots" -> the MINOR card layout: plain title, PARENT, NEXT, one levels box with plain box labels,
  // ONE structural line (W2 count dead). The W5 ceiling is gone: P1.2 caps W5 only when W3 < W1 (here W3 > W1), so no line above the
  // last box; W1 x 1.618 is only the last Submicro box (P3 intraday cap). Same six boxes (price, order, touches); earlier views unchanged.
  const simple = dec.simple && t >= dec.simple.fromMs ? dec.simple : null;
  const six = simple ? (dec.sixFibs ?? simple) : dec.sixFibs && t >= dec.sixFibs.fromMs ? dec.sixFibs : null;
  const plain = { "w5.w1x0382": "W1 × 0.382", "w5.w1x0618": "W1 × 0.618", "w5.w1x1000": "W1 × 1.000", "w5.w1x1272": "W1 × 1.272",
    "w5.w0w3x0618": "W1 start → W3 end × 0.618", "w5.w1x1382": "W1 × 1.382", "w5.w1x1618": "W1 × 1.618 — last box" };
  // Owner 12/21 20:44 AZ ("Yes, that's what it should've been the entire time"): all six boxes on ONE ruler, W1 from W4 — box 5 is
  // W1 x 1.382 (was (W1 origin -> W3 end) x 0.618 on the #1020 card). Plain card only; earlier views unchanged.
  const box5 = simple ? { key: "w5.w1x1382", ratio: 1.382, base: L1, basis: "W1" } : { key: "w5.w0w3x0618", ratio: 0.618, base: L13, basis: "W1 origin -> W3 end" };
  const defs = six ? [{ key: "w5.w1x0382", ratio: 0.382, base: L1, basis: "W1" }, { key: "w5.w1x0618", ratio: 0.618, base: L1, basis: "W1" },
    { key: "w5.w1x1000", ratio: 1, base: L1, basis: "W1" }, { key: "w5.w1x1272", ratio: 1.272, base: L1, basis: "W1" },
    box5, { key: "w5.w1x1618", ratio: 1.618, base: L1, basis: "W1", ceiling: true }]
    : [{ key: "w5.w1x0618", ratio: 0.618, base: L1, basis: "W1" }, { key: "w5.w1x1000", ratio: 1, base: L1, basis: "W1" },
    { key: "w5.w0w3x0618", ratio: 0.618, base: L13, basis: "W1 origin -> W3 end" }];
  const levels = defs.map(x => { const price = tick(W4 + x.base * x.ratio);
    const hit = p5.price >= price;
    return { key: x.key, ratio: x.ratio, label: simple ? plain[x.key] : `${x.basis} x ${x.ratio.toFixed(3)} ${f2(price)}${x.ceiling ? ` — LAST box / ceiling (W5 must stay below ${f2(cap)})` : ""}`,
      price, basis: x.basis, levelType: "W5_PROJECTION_FROM_W4", ...(x.ceiling ? (simple ? { lastBox: true } : { lastBox: true, ceiling: true }) : {}),
      status: hit ? "TOUCHED" : "WATCH", notWaveEnding: false,
      ...(hit ? { touchedAt: endBarCloseUtc, touchedAtUtc: endBarCloseUtc, touchEvidenceAvailable: true, touchEvidenceType: "OWNER_CALL_W5_HIGH",
        touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_HIGH_AT_OR_ABOVE_LEVEL", high: p5.price } } : {}) }; })
    .filter(l => simple || l.price < cap).sort((a, b) => a.price - b.price).slice(0, 6);
  if (!levels.length) return cards;
  const ceilingLine = six && !simple ? { price: cap, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(cap)}`, status: "WATCHING", fromUtc: six.fromUtc,
    ruleId: "SUBMICRO_W5_COUNT_WRONG_ABOVE_W3_CAP", alertOnly: true, notAStop: true,
    label: `Count wrong on a 10m close above ${f2(cap)} (W5 would exceed W3) — owner recounts; alert, not a stop.` } : null;
  const dead = { price: p2.price, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(p2.price)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId: "SUBMICRO_W5_COUNT_DEAD_BELOW_W2",
    label: `COUNT DEAD on a 10m close below W2 ${f2(p2.price)}: owner recounts (alert; not a stop)` };
  const confirm = { price: W4, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(W4)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId: "SUBMICRO_W5_END_CONFIRM_BELOW_W4",
    label: `W5 END CONFIRM on a 10m close below W4 ${f2(W4)} (then the owner confirms)` };
  const extending = { price: p5.price, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(p5.price)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId: "SUBMICRO_W5_EXTENDING",
    label: `W5 STILL EXTENDING on a 10m close above ${f2(p5.price)} (the end candidate is wrong; next box up)` };
  const stopOff = cards.submicro?.killRule ?? { price: p0.price, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(p0.price)}`, ownerRemoved: true,
    label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it" };
  // ownerDecision stays the 12/18 decision (the touch layer counts bars from its time); the six-box update carries its own publish time.
  const pubAt = simple ? simple.fromUtc : six ? six.fromUtc : dec.fromUtc;
  const pub = { ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes: dec.quotes ?? [] }, publishFromUtc: pubAt, publishedAtUtc: pubAt,
    ...(six ? { levelsUpdate: { id: six.id, fromUtc: six.fromUtc, quote: six.quote, quoteAz: six.quoteAz, quotes: six.quotes ?? [] } } : {}),
    ...(simple ? { cardUpdate: { id: simple.id, fromUtc: simple.fromUtc, quote: simple.quote, quoteAz: simple.quoteAz, quotes: simple.quotes ?? [] } } : {}),
    callBy: dec.callBy ?? "WAVE_READER", callAz: dec.callAz ?? null, callLabel: dec.callLabel ?? null, callStatus: dec.callStatus ?? "CANDIDATE", ownerDirected: true };
  const submicro = { degree: "submicro", activeWave: "W5", direction: "UP", stage: SUBMICRO_W5_UP_1218_STAGE, status: "SUBMICRO_W5_END_CANDIDATE",
    headline: simple ? `SUBMICRO W5 UP — developing from W4 ${f2(W4)}; end confirmed only on a 10m close below W4 ${f2(W4)} + owner's yes`
      : `SUBMICRO W5 UP — END CANDIDATE ${f2(p5.price)} (owner confirms after a 10m close below W4 ${f2(W4)}); count from ${f2(p0.price)}`,
    parentDegree: null, parentWave: null, parentLabel: simple ? "MINUTE (i) UP — ends when Submicro W5 ends (owner 12/19)" : "Parent not labelled (owner's next count)", parentConfirmed: false,
    w1: { low: at(p0), high: at(p1), length: L1 }, w2Low: at(p2), w3High: { ...at(p3), waveEndStatus: "CANDIDATE" }, w4Low: at(p4),
    w5High: { ...at(p5), waveEndStatus: "CANDIDATE" }, w3: { origin: p2.price, high: p3.price, length: L3, w1Length: L1 }, ...(simple ? {} : { w5MaxBelow: cap }),
    waveEnd: { status: "CANDIDATE", wave: "W5", price: p5.price, dateAz: p5.dateAz ?? null, timeAz: p5.timeAz ?? null, scope: "SUBMICRO_W5", publishedAtUtc: dec.fromUtc,
      label: `W5 end CANDIDATE ${f2(p5.price)}: confirmed only after a 10m close below W4 ${f2(W4)} and the owner's yes` },
    waves: [{ wave: 1, mark: "1", from: at(p0), to: at(p1), length: L1, status: "COMPLETE" },
      { wave: 2, mark: "2", from: { price: p1.price }, to: at(p2), length: tick(p1.price - p2.price), status: "COMPLETE" },
      { wave: 3, mark: "3", from: { price: p2.price }, to: at(p3), length: L3, status: "COMPLETE" },
      { wave: 4, mark: "4", from: { price: p3.price }, to: at(p4), length: tick(p3.price - p4.price), status: "COMPLETE", note: "W4 depth below the 0.236 norm (P7): weak point" },
      { wave: 5, mark: "5", from: { price: W4 }, to: at(p5), length: L5, status: "END_CANDIDATE" }],
    fibMethod: "W5_PROJECTION_FROM_W4", fibSource: "engine22.submicroW5Up1218",
    levelsLabel: simple ? `SUBMICRO W5 UP — PROJECTIONS FROM W4 ${f2(W4)}` : six ? `W5 BOXES from W4 ${f2(W4)}: W1 x 0.382 / W1 x 0.618 / W1 x 1.0 / W1 x 1.272 / (W1 origin -> W3 end) x 0.618 / W1 x 1.618 = LAST box (ceiling); nothing at or above ${f2(cap)} (W5 < W3)`
      : `W5 BOXES from W4 ${f2(W4)}: W1 x 0.618 / W1 x 1.0 / (W1 origin -> W3 end) x 0.618; nothing at or above ${f2(cap)} (W5 < W3)`, levels,
    invalidation: dead, mustHold: dead, readerInvalidation: dead, countDeadLine: dead, endConfirm: confirm, w5Extending: extending,
    ...(ceilingLine ? { ceilingLine, invalidationLines: [dead, ceilingLine] } : {}),
    structuralReference: p2.price, structuralReferenceLabel: dead.label, killRule: stopOff,
    expectedNext: { active: true, after: "W5 END CONFIRMED", label: simple ? "Correction down after W5 — owner's next count" : "Correction DOWN after W5 (owner's next count; no numbers yet)" },
    next: { status: "AFTER_W5", label: simple ? "Correction down after W5 — owner's next count" : "NEXT: correction DOWN after W5 — owner's next count; no numbers yet",
      rows: [{ wave: "A", mark: "A", direction: "DOWN", status: "NOT_STARTED", displayOnly: true, label: "Correction after W5 (display only; owner labels)", levels: [] }], levels: [] },
    supersedes: { stage: cards.submicro?.stage ?? null }, ...pub, ...(simple ? { plainCard1221: true } : {}),
    submicroW5Up1218: true, researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false };
  return { ...cards, submicro };
}
// Owner 12/19 13:13-13:14 AZ (decision minute-i-tied-submicro-20261219; WAVE_RULES P1 owner-locked line): "sir its ghoing up now down minute
// started at low 6922 or what ever low was"; "minute 1 will end when submicro 1-5 end"; "i i want to see minute wave 1 fibs in minute card".
// MINUTE only: (i) UP DEVELOPING from the (i) start, inner (1)-(4) complete, (5) UP in progress (= the live Submicro 1-5). Levels = the (i)
// wave (5) boxes (P3: (4) low + length x ratio, 0.25 rounding): (1) x 0.618 / 1.0 / 1.618 and ((0) -> (3)) x 0.618 / 1.0. NO (ii) boxes
// while (i) runs. The (i) end is TIED to the Submicro W5 end (anchor submicro.r1218.w5.high: one place): the touch layer switches this card
// to the prebuilt (ii) DOWN card (afterEndConfirm, retrace of the (i) start -> that end) once the Submicro end-confirm line is met and the
// Submicro W5 is not extending. Kill: a 10m close below the (i) start. Roles minute.r1218.* (points) + submicro.r1218.w5.high (end).
export const MINUTE_I_TIED_1219_STAGE = "MINUTE_I_UP_TIED_TO_SUBMICRO_1219";
export const MINUTE_II_1219_STAGE = "MINUTE_II_DOWN_AFTER_I_1219";
export function applyMinuteITied1219V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const i0 = g("minute.r1218.i.start"), w0 = g("minute.r1218.w1.start"), w1 = g("minute.r1218.w1.end"), w2 = g("minute.r1218.w2.low"),
    w3 = g("minute.r1218.w3.high"), w4 = g("minute.r1218.w4.low"), end = g("submicro.r1218.w5.high");
  if (![i0, w0, w1, w2, w3, w4, end].every(ok)) return cards;
  if (!(i0.price <= w0.price && w0.price < w2.price && w2.price < w1.price && w1.price < w3.price && w1.price < w4.price && w4.price < w3.price)) return cards;
  const L1 = tick(w1.price - w0.price), L3 = tick(w3.price - w2.price), L03 = tick(w3.price - w0.price);
  if (L3 < L1) return cards; // (3) never the shortest ((5) still running)
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const S = i0.price, F = w4.price;
  const defs = [{ key: "i5.w1x0618", ratio: 0.618, base: L1, basis: "(1)" }, { key: "i5.w1x1000", ratio: 1, base: L1, basis: "(1)" },
    { key: "i5.w1x1618", ratio: 1.618, base: L1, basis: "(1)" }, { key: "i5.w03x0618", ratio: 0.618, base: L03, basis: "(0)->(3)" },
    { key: "i5.w03x1000", ratio: 1, base: L03, basis: "(0)->(3)" }];
  const levels = defs.map(x => { const price = tick(F + x.base * x.ratio);
    return { key: x.key, ratio: x.ratio, label: `${x.basis} x ${x.ratio.toFixed(3)} ${f2(price)}`, price, basis: x.basis, status: "WATCH",
      levelType: "MINUTE_I_W5_PROJECTION_FROM_W4", notWaveEnding: true }; }).slice(0, 6);
  // Reviewer #981 note 1: touches already reached (decision recordedTouches: key, AZ bar start, stored-frame high) are written in here, so a
  // window without those bars (weekend 0 bars, Monday's 120-bar window) keeps them. Kept only if the bar closed by the decision time and its
  // high reaches the box. The touch layer only adds touches; it never removes or re-times these.
  for (const rt of Array.isArray(dec.recordedTouches) ? dec.recordedTouches : []) {
    const startMs = Date.parse(`${String(rt?.barStartAz ?? "").replace(" ", "T")}:00-07:00`), hi = Number(rt?.high);
    const i = levels.findIndex(l => l.key === rt?.key);
    if (i < 0 || !Number.isFinite(startMs) || !Number.isFinite(hi) || hi < levels[i].price || startMs + 600000 > dec.fromMs) continue;
    const iso = new Date(startMs + 600000).toISOString();
    levels[i] = { ...levels[i], status: "TOUCHED", touchedAt: iso, touchedAtUtc: iso, touchBarStartUtc: new Date(startMs).toISOString(), touchEvidenceAvailable: true,
      touchEvidenceType: "RECORDED_10M_BAR", touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_HIGH_AT_OR_ABOVE_LEVEL", high: hi, recorded: true } };
  }
  // The (ii) card that switches on when the Submicro W5 end is confirmed: same shared builder as 12/17-12/18, (i) end = the Submicro W5 end.
  const tied = { "minute.r1219.i.start": i0, "minute.r1219.w1.start": w0, "minute.r1219.w1.end": w1, "minute.r1219.w2.low": w2,
    "minute.r1219.w3.high": w3, "minute.r1219.w4.low": w4, "minute.r1219.i.end": end };
  const after = applyMinuteIiSubmicroAV1({ ...cards }, tied, dec, t, { prefix: "minute.r1219", minuteStage: MINUTE_II_1219_STAGE, flag: "minuteIi1219", minuteOnly: true })?.minute;
  const afterEndConfirm = after?.stage === MINUTE_II_1219_STAGE ? after : null;
  const hard = { price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(S)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId: "MINUTE_I_BELOW_I_START",
    label: `KILL: a 10m close below the (i) start ${f2(S)} = count dead, owner recounts (alert; not a stop)` };
  const killRule = cards.minute?.killRule ?? { price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(S)}`, ownerRemoved: true,
    label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it" };
  const minute = { degree: "minute", activeWave: "W1", direction: "UP", stage: MINUTE_I_TIED_1219_STAGE, status: "MINUTE_I_UP_DEVELOPING",
    headline: `MINUTE (i) UP — DEVELOPING from ${f2(S)}; (5) UP running (= Submicro 1-5); (i) ends when the Submicro W5 end is confirmed`,
    w1: { low: at(i0), high: null, length: null }, w4Inner: at(w4),
    highSoFar: { ...at(end), source: "RECORDED_SUBMICRO_W5_END", label: `(i) high so far ${f2(end.price)} (${end.dateAz ?? "?"} ${end.timeAz ?? "?"} AZ)` },
    iEnd: { tiedTo: "SUBMICRO_W5_END", anchorRole: "submicro.r1218.w5.high", ...at(end), status: "CANDIDATE",
      confirmRule: "Submicro end-confirm line met (10m close below the Submicro W4) and Submicro W5 not extending",
      label: `(i) end = the Submicro W5 end (candidate ${f2(end.price)}); confirmed only when the Submicro end-confirm line is met — then the (ii) DOWN boxes switch on` },
    waves: [{ wave: 1, mark: "(i)", from: at(i0), to: null, status: "DEVELOPING", inner: [
      { wave: 1, mark: "(1)", from: at(w0), to: at(w1), length: L1, status: "COMPLETE" },
      { wave: 2, mark: "(2)", from: { price: w1.price }, to: at(w2), length: tick(w1.price - w2.price), status: "COMPLETE" },
      { wave: 3, mark: "(3)", from: { price: w2.price }, to: at(w3), length: L3, status: "COMPLETE" },
      { wave: 4, mark: "(4)", from: { price: w3.price }, to: at(w4), length: tick(w3.price - w4.price), status: "COMPLETE" },
      { wave: 5, mark: "(5)", from: at(w4), to: null, status: "DEVELOPING", note: "= the live Submicro 1-5 (Submicro card)" }] }],
    fibMethod: "MINUTE_I_W5_PROJECTION_FROM_W4", fibSource: "engine22.minuteITied1219",
    levelsLabel: `(i) WAVE (5) BOXES from (4) ${f2(F)}: (1) ${f2(L1)} x 0.618 / 1.0 / 1.618; (0)->(3) ${f2(L03)} x 0.618 / 1.0`, levels,
    hardLimit: hard, hardFloor: hard, invalidation: hard, mustHold: hard, structuralReference: S, structuralReferenceLabel: hard.label, killRule,
    expectedNext: { active: true, after: "(i) END CONFIRMED", wave: "W2", direction: "DOWN", label: "(ii) DOWN after (i); its boxes switch on when the Submicro W5 end is confirmed" },
    next: { status: "AFTER_I", label: "NEXT: (ii) DOWN — boxes switch on when the Submicro W5 end is confirmed (no numbers before)",
      rows: [{ wave: "W2", mark: "(ii)", direction: "DOWN", status: "NOT_STARTED", displayOnly: true, label: "(ii) DOWN after (i) (display only)", levels: [] }], levels: [] },
    afterEndConfirm,
    ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes: dec.quotes ?? [] }, publishFromUtc: dec.fromUtc, publishedAtUtc: dec.fromUtc,
    callBy: dec.callBy ?? null, callStatus: dec.callStatus ?? "CANDIDATE", ownerDirected: true, supersedes: { stage: cards.minute?.stage ?? null },
    minuteITied1219: true, researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false };
  return { ...cards, minute };
}
// Owner 12/22 ~07:05 / ~07:10 AZ (decision submicro-w5-complete-a-down-20261222; issue #475, Wave Reader proposal relayed by the Engine 22
// Manager): "Complete wave 5. Now do fibs for micro a down and fibs for submicro a down" / "Put these in right now so I can make sure they're
// correct in strategy card". SUBMICRO + MICRO only. Submicro W5 is COMPLETE at the 12/21 07:30 AZ wick (anchor submicro.r1222.w5.high; the
// owner overrides the W4 close-below confirm line). SUBMICRO a DOWN from that end: boxes = retrace of W5 (W4 low -> W5 end) at 0.618 / 0.786 /
// 1.000 / 1.272 / 1.618 (the owner's five; P3 intraday cap 1.618, nothing beyond). MICRO A DOWN from the same end: the shared six-box ladder
// (retraceSixBoxLevelsV1) of Minute (i) (minute.r1218.i.start -> that end), 1.000 = the (i) start = hard limit / must hold (display only).
// Lines (alerts, not stops): A wrong on a 10m close above the end; Micro count dead on a 10m close below the (i) start. NEXT row = B UP, no
// numbers. The Minute card is NOT touched here. P1 rules on the points are checked here; any break = no change (fail closed). Point in time.
export const SUBMICRO_A_DOWN_1222_STAGE = "SUBMICRO_A_DOWN_AFTER_W5_COMPLETE_1222";
export const MICRO_A_DOWN_1222_STAGE = "MICRO_A_DOWN_AFTER_MINUTE_I_1222";
export const SUBMICRO_A_DOWN_1222_RATIOS = [0.618, 0.786, 1, 1.272, 1.618];
export function applySubmicroMicroADown1222V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const i0 = g("minute.r1218.i.start"), w2 = g("submicro.r1218.w2.low"), w3 = g("submicro.r1218.w3.high"), w4 = g("submicro.r1218.w4.low"), w5 = g("submicro.r1222.w5.high"), w1s = g("submicro.r1218.w1.start"), w1e = g("submicro.r1218.w1.end");
  if (![i0, w1s, w1e, w2, w3, w4, w5].every(ok)) return cards;
  const L1 = tick(w1e.price - w1s.price), L3 = tick(w3.price - w2.price), L5 = tick(w5.price - w4.price);
  if (!(i0.price <= w1s.price && w1s.price < w2.price && w2.price < w1e.price && w1e.price < w3.price && w1e.price < w4.price && w4.price < w3.price && w3.price < w5.price)) return cards;
  if (L3 < L1 && L3 < L5) return cards; // (3) never the shortest
  if (L3 < L1 && !(L5 < L3)) return cards; // shrinking-waves cap
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const S = i0.price, E = w5.price, F = w4.price, lenI = tick(E - S);
  const mLevels = retraceSixBoxLevelsV1({ impulseStart: S, impulseEnd: E, hardLimit: S, levelType: "MICRO_A_RETRACEMENT_OF_MINUTE_I" });
  if (!mLevels || mLevels.length !== 6) return cards; // fail closed: no shared ladder, no card
  const sLevels = SUBMICRO_A_DOWN_1222_RATIOS.map(r => { const price = tick(E - L5 * r);
    return { key: `submicroA1222.${r}`, ratio: r, label: r.toFixed(3), price, status: "WATCH", provisional: true, touchEvidenceAvailable: false, touchEvidenceType: null,
      levelType: "SUBMICRO_A_RETRACEMENT_OF_W5", notWaveEnding: true, cConfirms: null }; });
  // Touches and the low so far reached before the decision time are recorded in the decision (stored-frame lows); only kept if the bar had
  // closed by the decision time and its low really reaches the box. The touch layer only adds / lowers; it never removes or re-times these.
  const barMs = az => Date.parse(`${String(az ?? "").replace(" ", "T")}:00-07:00`);
  let lowSoFar = null;
  for (const rt of Array.isArray(dec.recordedTouches) ? dec.recordedTouches : []) {
    if (rt?.degree !== "submicro") continue;
    const startMs = barMs(rt.barStartAz), lo = Number(rt.low), i = sLevels.findIndex(l => l.key === rt.key);
    if (i < 0 || !Number.isFinite(startMs) || !Number.isFinite(lo) || lo > sLevels[i].price || startMs + 600000 > dec.fromMs) continue;
    const iso = new Date(startMs + 600000).toISOString();
    sLevels[i] = { ...sLevels[i], status: "TOUCHED", touchedAt: iso, touchedAtUtc: iso, touchBarStartUtc: new Date(startMs).toISOString(), touchEvidenceAvailable: true,
      touchEvidenceType: "RECORDED_10M_BAR", touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_LOW_AT_OR_BELOW_LEVEL", low: lo, recorded: true } };
  }
  const rl = dec.recordedLowSoFar, rlMs = barMs(rl?.barStartAz);
  if (rl && Number.isFinite(rlMs) && Number.isFinite(Number(rl.low)) && rlMs + 600000 <= dec.fromMs) {
    const az = String(rl.barStartAz).split(" ");
    lowSoFar = { price: Number(rl.low), dateAz: az[0], timeAz: az[1], source: "RECORDED_10M_BAR", label: `A low so far ${f2(Number(rl.low))}` };
  }
  const quotes = dec.quotes ?? [], call = { callBy: dec.callBy ?? "WAVE_READER", callAz: dec.callAz ?? null, callLabel: dec.callLabel ?? null, callStatus: dec.callStatus ?? "CANDIDATE", ownerDirected: true };
  const pub = { ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes }, publishFromUtc: dec.fromUtc, publishedAtUtc: dec.fromUtc, ...call };
  const common = { researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false, submicroMicroADown1222: true };
  const stopOff = c => c?.killRule ?? { price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(S)}`, ownerRemoved: true,
    label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it" };
  const wrong = ruleId => ({ price: E, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(E)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId,
    label: `WRONG IF a 10m close above ${f2(E)} (the A start = the W5 end): A not started, owner recounts (alert; not a stop)` });
  const sWrong = wrong("SUBMICRO_A_ABOVE_START"), mWrong = wrong("MICRO_A_ABOVE_START");
  const hard = { price: S, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(S)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId: "MICRO_A_BELOW_I_START",
    label: `HARD LIMIT ${f2(S)} = the Minute (i) start (1.000): a 10m close below = count dead, owner recounts (alert; not a stop)` };
  const nextRow = (mark) => ({ status: "AFTER_A", label: `NEXT: B UP after A — not started; no numbers until A ends`,
    rows: [{ wave: "B", mark, direction: "UP", status: "NOT_STARTED", displayOnly: true, label: "B UP after A (display only)", levels: [] }], levels: [] });
  const w5Complete = { status: "COMPLETE", ownerConfirmed: true, ...at(w5), length: L5, label: `W5 COMPLETE at ${f2(E)} (${w5.dateAz ?? "?"} ${w5.timeAz ?? "?"} AZ wick); owner confirmed 12/22 07:05 AZ` };
  const submicro = { degree: "submicro", activeWave: "A", direction: "DOWN", stage: SUBMICRO_A_DOWN_1222_STAGE, status: "SUBMICRO_A_DOWN_DEVELOPING",
    headline: `SUBMICRO A DOWN — from W5 end ${f2(E)}; W5 complete (owner)`,
    parentDegree: "micro", parentWave: "A", parentLabel: "MICRO A DOWN — from the same end", parentConfirmed: false,
    aStart: { ...at(w5), waveEndStatus: "CONFIRMED" }, w5High: { ...at(w5), waveEndStatus: "CONFIRMED" }, w5: { from: at(w4), to: at(w5), length: L5 }, w5Complete,
    w1: { low: at(w1s), high: at(w1e), length: L1 }, w2Low: at(w2), w3High: at(w3), w4Low: at(w4),
    waves: [{ wave: 1, mark: "1", from: at(w1s), to: at(w1e), length: L1, status: "COMPLETE" },
      { wave: 2, mark: "2", from: { price: w1e.price }, to: at(w2), length: tick(w1e.price - w2.price), status: "COMPLETE" },
      { wave: 3, mark: "3", from: { price: w2.price }, to: at(w3), length: L3, status: "COMPLETE" },
      { wave: 4, mark: "4", from: { price: w3.price }, to: at(w4), length: tick(w3.price - w4.price), status: "COMPLETE" },
      { wave: 5, mark: "5", from: { price: w4.price }, to: at(w5), length: L5, status: "COMPLETE" },
      { wave: "A", mark: "A", from: at(w5), to: null, status: "DEVELOPING" }, { wave: "B", mark: "B", from: null, to: null, status: "NEXT" },
      { wave: "C", mark: "C", from: null, to: null, status: "AFTER_B" }],
    fibMethod: "SUBMICRO_A_RETRACEMENT_OF_W5", fibSource: "engine22.submicroADown1222",
    levelsLabel: `SUBMICRO A DOWN — RETRACE OF W5 ${f2(F)} -> ${f2(E)} (${f2(L5)})`, levels: sLevels, ...(lowSoFar ? { lowSoFar } : {}),
    invalidation: sWrong, mustHold: sWrong, aWrongIf: sWrong, readerInvalidation: sWrong, parentMustHold: hard, killRule: stopOff(cards.submicro),
    structuralReference: E, structuralReferenceLabel: sWrong.label,
    expectedNext: { active: true, after: "A ENDS", wave: "B", direction: "UP", label: "B UP after A (display only; no numbers until A ends)" },
    next: nextRow("B"), supersedes: { stage: cards.submicro?.stage ?? null }, ...pub, ...common };
  const micro = { degree: "micro", activeWave: "A", direction: "DOWN", stage: MICRO_A_DOWN_1222_STAGE, status: "MICRO_A_DOWN_DEVELOPING",
    headline: `MICRO A DOWN — from ${f2(E)}; retrace of Minute (i) ${f2(S)} -> ${f2(E)}`,
    parentDegree: "minute", parentWave: null, parentLabel: "MINUTE — card not changed by this decision", parentConfirmed: false,
    aStart: { ...at(w5), waveEndStatus: "CONFIRMED" }, w1: { low: at(i0), high: at(w5), length: lenI },
    waves: [{ wave: "A", mark: "A", from: at(w5), to: null, status: "DEVELOPING" }, { wave: "B", mark: "B", from: null, to: null, status: "NEXT" },
      { wave: "C", mark: "C", from: null, to: null, status: "AFTER_B" }],
    fibMethod: "MICRO_A_RETRACEMENT_OF_MINUTE_I", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `MICRO A DOWN — RETRACE OF MINUTE (i) ${f2(S)} -> ${f2(E)} (${f2(lenI)}); 1.000 = hard limit / must hold (display only)`, levels: mLevels,
    retraceStandard: { fromUtc: RETRACE_STANDARD_FROM_UTC, ratios: mLevels.map(l => l.ratio), confirmPoints: C_CONFIRM_POINTS, cTagsAfterB: true,
      label: "One list: retracement of the prior impulse + hard limit (six boxes)" },
    hardLimit: hard, hardFloor: hard, invalidation: mWrong, mustHold: mWrong, aWrongIf: mWrong, readerInvalidation: mWrong, killRule: stopOff(cards.micro),
    structuralReference: E, structuralReferenceLabel: mWrong.label,
    expectedNext: { active: true, after: "A ENDS", wave: "B", direction: "UP", label: "B UP after A (display only; no numbers until A ends)" },
    next: nextRow("B"), previousView: { stage: cards.micro?.stage ?? null, untilUtc: dec.fromUtc }, supersedes: { stage: cards.micro?.stage ?? null }, ...pub, ...common };
  return { ...cards, submicro, micro };
}
// Owner 12/22 09:53 AZ ("We are making this live right now": two-lane cards rule sheet, section 9 "Fix first"; decision
// minute-i-end-submicro-six-20261222). Two cards, one ruler each (shared retraceSixBoxLevelsV1, 0.25 rounding):
// 1. MINUTE: WAVE_RULES P1 owner-locked line (12/19 13:14 "minute 1 will end when submicro 1-5 end") + the Submicro W5 COMPLETE at the
//    12/21 07:30 AZ wick (owner 12/22 07:05 "Complete wave 5"; anchor submicro.r1222.w5.high). Minute (i) UP COMPLETE (from
//    minute.r1218.i.start, inner (1)-(4) = minute.r1218.*, (5) ends at that W5 end); Minute (ii) DOWN running with six boxes = retrace of (i),
//    1.000 = the (i) start = hard limit / must hold (display only). Same stage + flag as the 12/19 (ii) card the P1 line switches to
//    (MINUTE_II_1219_STAGE / minuteIi1219), so the touch layer and every reader handle it already. Wrong if: a 10m close above the (i)
//    end (alert; not a stop). Count dead: a 10m close below the (i) start.
// 2. SUBMICRO A DOWN (only while the 12/22 07:10 Submicro a DOWN card is live): its five boxes (0.618 / 0.786 / 1.0 / 1.272 / 1.618) are
//    replaced by six on one ruler = retrace of W5 (W4 low -> W5 end) at 0.236 / 0.382 / 0.5 / 0.618 / 0.786 / 1.000 (= W4; not a hard
//    limit, a normal box). Every other field of that card (wrong-if, parent must hold, NEXT) unchanged.
// Recorded touches / low so far (decision, stored-frame lows, per degree) keep what the 10m window no longer holds; the touch layer only
// adds touches / lowers the low. Point in time: before the decision time every view is unchanged. Fail closed on any missing point.
export const MINUTE_I_END_SUBMICRO_SIX_1222_ID = "minute-i-end-submicro-six-20261222";
export function applyMinuteIEndSubmicroSix1222V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const end = g("submicro.r1222.w5.high"), w4s = g("submicro.r1218.w4.low");
  if (![end, w4s].every(ok)) return cards;
  const barMs = az => Date.parse(`${String(az ?? "").replace(" ", "T")}:00-07:00`);
  const recorded = (deg, levels) => {
    const out = levels.map(l => ({ ...l }));
    for (const rt of Array.isArray(dec.recordedTouches) ? dec.recordedTouches : []) {
      if (rt?.degree !== deg) continue;
      const startMs = barMs(rt.barStartAz), lo = Number(rt.low), i = out.findIndex(l => l.key === rt.key);
      if (i < 0 || out[i].displayOnly || !Number.isFinite(startMs) || !Number.isFinite(lo) || lo > out[i].price || startMs + 600000 > dec.fromMs) continue;
      const iso = new Date(startMs + 600000).toISOString();
      out[i] = { ...out[i], status: "TOUCHED", touchedAt: iso, touchedAtUtc: iso, touchBarStartUtc: new Date(startMs).toISOString(), touchEvidenceAvailable: true,
        touchEvidenceType: "RECORDED_10M_BAR", touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_LOW_AT_OR_BELOW_LEVEL", low: lo, recorded: true } };
    }
    return out;
  };
  const recordedLow = (deg, W) => {
    const rl = (Array.isArray(dec.recordedLowSoFar) ? dec.recordedLowSoFar : []).find(x => x?.degree === deg), ms = barMs(rl?.barStartAz);
    if (!rl || !Number.isFinite(ms) || !Number.isFinite(Number(rl.low)) || ms + 600000 > dec.fromMs) return null;
    const az = String(rl.barStartAz).split(" ");
    return { price: Number(rl.low), dateAz: az[0], timeAz: az[1], source: "RECORDED_10M_BAR", label: `${W} low so far ${f2(Number(rl.low))}` };
  };
  const upd = { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes: dec.quotes ?? [] };
  // 1. MINUTE
  const tied = { "minute.r1222.i.start": g("minute.r1218.i.start"), "minute.r1222.w1.start": g("minute.r1218.w1.start"), "minute.r1222.w1.end": g("minute.r1218.w1.end"),
    "minute.r1222.w2.low": g("minute.r1218.w2.low"), "minute.r1222.w3.high": g("minute.r1218.w3.high"), "minute.r1222.w4.low": g("minute.r1218.w4.low"), "minute.r1222.i.end": end };
  const built = applyMinuteIiSubmicroAV1({ ...cards }, tied, dec, t, { prefix: "minute.r1222", minuteStage: MINUTE_II_1219_STAGE, flag: "minuteIi1219", minuteOnly: true, iEndComplete: true })?.minute;
  let out = cards;
  if (built?.stage === MINUTE_II_1219_STAGE && built.minuteIi1219 === true && built.levels?.length === 6) {
    const lowSoFar = recordedLow("minute", "(ii)");
    out = { ...out, minute: { ...built, levels: recorded("minute", built.levels), ...(lowSoFar ? { lowSoFar } : {}),
      iEndConfirmed: { price: end.price, dateAz: end.dateAz ?? null, timeAz: end.timeAz ?? null, confirmedAtUtc: dec.fromUtc, ownerConfirmed: true,
        rule: "WAVE_RULES P1 (owner 12/19 13:14 AZ 'minute 1 will end when submicro 1-5 end') + Submicro W5 complete (owner 12/22 07:05 AZ 'Complete wave 5')" },
      minuteIEnd1222: true, cardUpdate: upd } };
  }
  // 2. SUBMICRO A DOWN
  const sc = out.submicro;
  if (sc?.submicroMicroADown1222 === true && sc.stage === SUBMICRO_A_DOWN_1222_STAGE) {
    const F = w4s.price, E = end.price, L5 = tick(E - F);
    const six = retraceSixBoxLevelsV1({ impulseStart: F, impulseEnd: E, levelType: "SUBMICRO_A_RETRACEMENT_OF_W5" });
    if (six && six.length === 6) {
      const lowSoFar = recordedLow("submicro", "A");
      const keep = sc.lowSoFar && (!lowSoFar || sc.lowSoFar.price <= lowSoFar.price) ? sc.lowSoFar : lowSoFar;
      out = { ...out, submicro: { ...sc, levels: recorded("submicro", six), ...(keep ? { lowSoFar: keep } : {}),
        fibMethod: "SUBMICRO_A_RETRACEMENT_OF_W5", fibSource: "engine22.retraceSixBoxLevelsV1",
        levelsLabel: `SUBMICRO A DOWN — RETRACE OF W5 ${f2(F)} -> ${f2(E)} (${f2(L5)}); six boxes, one ruler`,
        retraceStandard: { fromUtc: RETRACE_STANDARD_FROM_UTC, ratios: six.map(l => l.ratio), confirmPoints: C_CONFIRM_POINTS, cTagsAfterB: true,
          label: "One list: retracement of the prior impulse (six boxes)" },
        levelsUpdate: upd, previousLevels: { ratios: (sc.levels ?? []).map(l => l.ratio), untilUtc: dec.fromUtc },
        publishFromUtc: dec.fromUtc, publishedAtUtc: dec.fromUtc, submicroSix1222: true } };
    }
  }
  return out;
}
// Owner 12/22 10:50 / 10:54 AZ ("Whoever did the micro fibs did not do the intraday fibs. They did the long-term fibs." / "whoever writes
// the fibs, have them redo the fibs for micro now, for intraday level."; decision micro-intraday-ruler-20261222; WAVE_RULES P3 Intraday
// ruler, PR #1053). MICRO card only, and only while the 12/22 07:10 Micro A DOWN card is live. The six boxes move from the Minute (i) ruler
// (= the Minute (ii) card's boxes) to the Micro's OWN last swing: one Micro wave = Submicro 1-5 up, submicro.r1218.w1.start ->
// submicro.r1222.w5.high (shared retraceSixBoxLevelsV1, 0.25 rounding). 1.000 = the start of the Micro wave: display only (not a hard
// limit, not a target). The ruler is written on the card. Wave A, direction DOWN, wrong-if, NEXT, the parent count-dead line (hardLimit =
// the Minute (i) start) and the stop line stay as they are. Fail closed (no change) when: a point is missing, the decision's ESH7 ruler does
// not match the anchors (anchor + roll coefficient), the ruler leg is not smaller than the Minute (i) leg, or a box price equals a Minute
// card box (P3: no copying). Recorded touches / low so far as in #1050. Point in time.
export const MICRO_INTRADAY_RULER_1222_ID = "micro-intraday-ruler-20261222";
export function applyMicroIntradayRuler1222V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const mc = cards.micro;
  if (!(mc?.submicroMicroADown1222 === true && mc.stage === MICRO_A_DOWN_1222_STAGE)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const r = dec.ruler, k = dec.rollCoefficient;
  if (!r || r.degree !== "micro" || !Number.isFinite(k)) return cards;
  const s0 = g(r.fromRole), e0 = g(r.toRole), i0 = g("minute.r1218.i.start");
  if (![s0, e0, i0].every(ok) || !(s0.price < e0.price)) return cards;
  const S = s0.price, E = e0.price, L = tick(E - S);
  // The decision's ESH7 numbers must be the anchors' numbers (one price frame, E2), and the ruler must be the card's A start.
  if (tick(r.fromEsh7 - k) !== S || tick(r.toEsh7 - k) !== E || tick(r.lengthPts) !== L || mc.aStart?.price !== E) return cards;
  if (!(L < tick(E - i0.price))) return cards; // P3 (4): Micro ruler leg smaller than the parent (Minute (i)) leg
  const six = retraceSixBoxLevelsV1({ impulseStart: S, impulseEnd: E, levelType: "MICRO_A_RETRACEMENT_OF_MICRO_WAVE" });
  if (!six || six.length !== 6) return cards;
  const minutePrices = new Set((cards.minute?.levels ?? []).map(l => l?.price).filter(p => typeof p === "number"));
  if (six.some(l => minutePrices.has(l.price))) return cards; // P3 (3): never repeat the degree above's boxes
  const barMs = az => Date.parse(`${String(az ?? "").replace(" ", "T")}:00-07:00`);
  const levels = six.map(l => l.ratio === 1 ? { ...l, displayOnly: true, isHardLimit: false, microWaveStart: true,
    displayLabel: `1.000 — start of the Micro wave ${f2(S)} (display only)` } : { ...l });
  for (const rt of Array.isArray(dec.recordedTouches) ? dec.recordedTouches : []) {
    if (rt?.degree !== "micro") continue;
    const startMs = barMs(rt.barStartAz), lo = Number(rt.low), i = levels.findIndex(l => l.key === rt.key);
    if (i < 0 || !Number.isFinite(startMs) || !Number.isFinite(lo) || lo > levels[i].price || startMs + 600000 > dec.fromMs) continue;
    const iso = new Date(startMs + 600000).toISOString();
    levels[i] = { ...levels[i], status: "TOUCHED", touchedAt: iso, touchedAtUtc: iso, touchBarStartUtc: new Date(startMs).toISOString(), touchEvidenceAvailable: true,
      touchEvidenceType: "RECORDED_10M_BAR", touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_LOW_AT_OR_BELOW_LEVEL", low: lo, recorded: true } };
  }
  const rl = (Array.isArray(dec.recordedLowSoFar) ? dec.recordedLowSoFar : []).find(x => x?.degree === "micro"), rlMs = barMs(rl?.barStartAz);
  let lowSoFar = mc.lowSoFar ?? null;
  if (rl && Number.isFinite(rlMs) && Number.isFinite(Number(rl.low)) && rlMs + 600000 <= dec.fromMs && !(lowSoFar && lowSoFar.price <= Number(rl.low))) {
    const az = String(rl.barStartAz).split(" ");
    lowSoFar = { price: Number(rl.low), dateAz: az[0], timeAz: az[1], source: "RECORDED_10M_BAR", label: `A low so far ${f2(Number(rl.low))}` };
  }
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  // Card text is in the stored frame like every other card (the roll display layer / dashboard shift every 6xxx/7xxx price in text to ESH7).
  const rulerLabel = `measured from ${f2(S)} → ${f2(E)}, ${f2(L)} pts, Micro wave = Submicro 1–5`;
  const upd = { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes: dec.quotes ?? [] };
  const micro = { ...mc, levels, ...(lowSoFar ? { lowSoFar } : {}),
    headline: `MICRO A DOWN — from ${f2(E)}; retrace of the Micro wave (Submicro 1–5) ${f2(S)} -> ${f2(E)}`,
    w1: { low: at(s0), high: at(e0), length: L, label: "Micro wave = Submicro 1–5" },
    ruler: { degree: "micro", from: at(s0), to: at(e0), length: L, contract: r.contract ?? null, label: rulerLabel, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel,
    fibMethod: "MICRO_A_RETRACEMENT_OF_MICRO_WAVE", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `MICRO A DOWN — RETRACE OF THE MICRO WAVE (Submicro 1–5) — ${rulerLabel}; 1.000 = start of the Micro wave (display only)`,
    retraceStandard: { fromUtc: RETRACE_STANDARD_FROM_UTC, ratios: levels.map(l => l.ratio), confirmPoints: C_CONFIRM_POINTS, cTagsAfterB: true,
      label: "One list: retracement of the prior impulse (six boxes)" },
    hardLimit: { ...mc.hardLimit, label: `PARENT LINE ${f2(i0.price)} = the Minute (i) start: a 10m close below = count dead, owner recounts (alert; not a stop)` },
    hardFloor: { ...mc.hardFloor, label: `PARENT LINE ${f2(i0.price)} = the Minute (i) start: a 10m close below = count dead, owner recounts (alert; not a stop)` },
    levelsUpdate: upd, previousLevels: { ratios: (mc.levels ?? []).map(l => l.ratio), prices: (mc.levels ?? []).map(l => l.price), fibMethod: mc.fibMethod ?? null, untilUtc: dec.fromUtc },
    publishFromUtc: dec.fromUtc, publishedAtUtc: dec.fromUtc, microIntradayRuler1222: true };
  return { ...cards, micro };
}
// Owner 12/22 14:32-14:54 AZ (decision micro-b-submicro-abc-20261222; WAVE_RULES P3 "Every Micro move gets its own Submicro A-B-C"):
// "Remember, for the submicro, you need an ABC up, like I just did, for every move in the micro." / "Most of the time, you always see them
// ending on 0.618 to give you a heads up." / "Submicro A is done." / "And micro A is done. So the best way to do this is update B up on
// micro, and that will tell you where C submicro should end." MICRO + SUBMICRO only, and only while the 12/22 Micro A DOWN (intraday ruler)
// and Submicro A DOWN cards are live.
// 1. MICRO: A DOWN COMPLETE (submicro.r1222.w5.high -> micro.r1222.a.end); B UP running. Ruler = Micro A; six boxes = the shared
//    retraceSixBoxLevelsV1 of A (0.25 rounding); 1.000 = the A start (display only, not a target). Wrong if a 10m close below the B start.
//    NEXT: C DOWN (no numbers). Parent count-dead line (hardLimit, the Minute (i) start) and the stop line carried unchanged.
// 2. SUBMICRO: A DOWN COMPLETE (same points, owner's words). Inside Micro B the Submicro A-B-C up: A UP (micro.r1222.a.end ->
//    submicro.r1222.a.end), B DOWN (-> submicro.r1222.b.end), C UP running. Ruler = the Submicro A-up leg projected from the B end (c = a):
//    0.618 (owner heads-up box) / 0.786 / 1.000 / 1.272 / 1.382 / 1.618 (P3 intraday c-up set; owner yes 15:15 AZ). Wrong if a 10m close below the B end.
//    NEXT: Micro C DOWN after C ends (no numbers).
// Fail closed (no change) when: a point is missing or out of order (time and price, P1: B never past the A start), the decision's ESH7
// rulers do not match the anchors (anchor + roll coefficient), a box equals a Minute / Micro box of another card (P3 no copying), or a
// ruler leg is not smaller than its parent leg. Recorded touches / high so far (decision, stored-frame highs) as in #1050. Point in time.
export const MICRO_B_UP_1222_STAGE = "MICRO_B_UP_AFTER_A_COMPLETE_1222";
export const SUBMICRO_C_UP_IN_MICRO_B_1222_STAGE = "SUBMICRO_C_UP_IN_MICRO_B_1222";
export const SUBMICRO_C_IN_MICRO_B_1222_RATIOS = [0.618, 0.786, 1, 1.272, 1.382, 1.618];
export const MICRO_B_SUBMICRO_ABC_1222_ID = "micro-b-submicro-abc-20261222";
export function applyMicroBSubmicroAbc1222V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const mc = cards.micro, sc = cards.submicro;
  if (!(mc?.microIntradayRuler1222 === true && mc.stage === MICRO_A_DOWN_1222_STAGE)) return cards;
  if (!(sc?.submicroMicroADown1222 === true && sc.stage === SUBMICRO_A_DOWN_1222_STAGE)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const barMs = az => Date.parse(`${String(az ?? "").replace(" ", "T")}:00-07:00`);
  const ptMs = a => barMs(`${a?.dateAz ?? ""} ${String(a?.timeAz ?? "").padStart(5, "0")}`);
  const aS = g("submicro.r1222.w5.high"), aE = g("micro.r1222.a.end"), sa = g("submicro.r1222.a.end"), sb = g("submicro.r1222.b.end");
  if (![aS, aE, sa, sb].every(ok)) return cards;
  const ts = [aS, aE, sa, sb].map(ptMs);
  if (!ts.every(Number.isFinite) || !(ts[0] < ts[1] && ts[1] < ts[2] && ts[2] < ts[3])) return cards;
  // Prices: A down, a up, b down not past the a start, a below the Micro A start (Micro B so far inside A).
  if (!(aE.price < aS.price && aE.price < sb.price && sb.price < sa.price && sa.price < aS.price)) return cards;
  const LA = tick(aS.price - aE.price), La = tick(sa.price - aE.price), Lb = tick(sa.price - sb.price);
  const k = dec.rollCoefficient, rm = dec.rulers?.micro, rs = dec.rulers?.submicro;
  if (!Number.isFinite(k) || !rm || !rs || rm.degree !== "micro" || rs.degree !== "submicro") return cards;
  // The decision's ESH7 numbers must be the anchors' numbers (one price frame, E2).
  if (tick(rm.fromEsh7 - k) !== aS.price || tick(rm.toEsh7 - k) !== aE.price || tick(rm.lengthPts) !== LA) return cards;
  if (tick(rs.fromEsh7 - k) !== aE.price || tick(rs.toEsh7 - k) !== sa.price || tick(rs.projectFromEsh7 - k) !== sb.price || tick(rs.lengthPts) !== La) return cards;
  if (!(La < LA)) return cards; // P3 (4): the Submicro ruler leg is smaller than the parent (Micro A) leg
  const ratios = Array.isArray(rs.ratios) && rs.ratios.length ? rs.ratios.map(Number) : SUBMICRO_C_IN_MICRO_B_1222_RATIOS;
  if (ratios.length > 6 || ratios.some(r => !Number.isFinite(r) || r <= 0 || r > 1.618)) return cards; // six boxes; intraday cap
  const six = retraceSixBoxLevelsV1({ impulseStart: aS.price, impulseEnd: aE.price, levelType: "MICRO_B_RETRACEMENT_OF_MICRO_A" });
  if (!six || six.length !== 6) return cards;
  const mLevels = six.map(l => l.ratio === 1 ? { ...l, displayOnly: true, isHardLimit: false, aStart: true,
    displayLabel: `1.000 — the A start ${f2(aS.price)} (display only)` } : { ...l });
  const sLevels = ratios.map(r => ({ key: `submicroC1222.${r}`, ratio: r, label: r.toFixed(3), price: tick(sb.price + La * r), status: "WATCH", provisional: true,
    touchEvidenceAvailable: false, touchEvidenceType: null, levelType: "SUBMICRO_C_PROJECTION_OF_A_FROM_B", cConfirms: null,
    displayLabel: r === 0.618 ? "c = a × 0.618 — heads-up box (owner: c usually ends at 0.618)" : r === 1 ? "c = a × 1.000 (c = a)" : `c = a × ${r.toFixed(3)}`,
    ...(r === 0.618 ? { headsUp: true } : {}) }));
  // P3 (3): never repeat another card's boxes (Minute, and Micro vs Submicro).
  const minuteP = new Set((cards.minute?.levels ?? []).map(l => l?.price).filter(p => typeof p === "number"));
  const microP = new Set(mLevels.map(l => l.price));
  if (mLevels.some(l => minuteP.has(l.price)) || sLevels.some(l => minuteP.has(l.price) || microP.has(l.price))) return cards;
  const recorded = (deg, levels) => {
    const out = levels.map(l => ({ ...l }));
    for (const rt of Array.isArray(dec.recordedTouches) ? dec.recordedTouches : []) {
      if (rt?.degree !== deg) continue;
      const startMs = barMs(rt.barStartAz), hi = Number(rt.high), i = out.findIndex(l => l.key === rt.key);
      if (i < 0 || !Number.isFinite(startMs) || !Number.isFinite(hi) || hi < out[i].price || startMs + 600000 > dec.fromMs) continue;
      const iso = new Date(startMs + 600000).toISOString();
      out[i] = { ...out[i], status: "TOUCHED", touchedAt: iso, touchedAtUtc: iso, touchBarStartUtc: new Date(startMs).toISOString(), touchEvidenceAvailable: true,
        touchEvidenceType: "RECORDED_10M_BAR", touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_HIGH_AT_OR_ABOVE_LEVEL", high: hi, recorded: true } };
    }
    return out;
  };
  const recordedHigh = (deg, W, floorMs) => {
    const rh = (Array.isArray(dec.recordedHighSoFar) ? dec.recordedHighSoFar : []).find(x => x?.degree === deg), ms = barMs(rh?.barStartAz);
    if (!rh || !Number.isFinite(ms) || !Number.isFinite(Number(rh.high)) || ms + 600000 > dec.fromMs || !(ms > floorMs)) return null;
    const az = String(rh.barStartAz).split(" ");
    return { price: Number(rh.high), dateAz: az[0], timeAz: az[1], source: "RECORDED_10M_BAR", label: `${W} high so far ${f2(Number(rh.high))}` };
  };
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const quotes = dec.quotes ?? [];
  const pub = { ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes }, publishFromUtc: dec.publishUtc ?? dec.fromUtc,
    publishedAtUtc: dec.publishUtc ?? dec.fromUtc, callBy: dec.callBy ?? "ENGINE22_MANAGER", callStatus: dec.callStatus ?? "CANDIDATE", ownerDirected: true };
  const common = { researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false, microBSubmicroAbc1222: true };
  const aComplete = { status: "COMPLETE", ownerConfirmed: true, direction: "DOWN", from: at(aS), to: at(aE), length: LA,
    label: `A DOWN COMPLETE ${f2(aS.price)} -> ${f2(aE.price)} (${aE.dateAz ?? "?"} ${aE.timeAz ?? "?"} AZ wick); owner 12/22` };
  const wrong = (price, ruleId, what) => ({ price, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(price)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId,
    label: `WRONG IF a 10m close below ${f2(price)} (${what}): count wrong, owner recounts (alert; not a stop)` });
  // 1. MICRO B UP
  const mRulerLabel = `measured from ${f2(aS.price)} → ${f2(aE.price)}, ${f2(LA)} pts, Micro A`;
  const mWrong = wrong(aE.price, "MICRO_B_BELOW_START", "the B start = the A end");
  const mHigh = recordedHigh("micro", "B", ts[1]);
  const micro = { degree: "micro", activeWave: "B", direction: "UP", stage: MICRO_B_UP_1222_STAGE, status: "MICRO_B_UP_DEVELOPING",
    headline: `MICRO B UP — from the A end ${f2(aE.price)}; A DOWN complete ${f2(aS.price)} -> ${f2(aE.price)} (owner)`,
    parentDegree: mc.parentDegree ?? "minute", parentWave: mc.parentWave ?? null, parentLabel: mc.parentLabel ?? null, parentConfirmed: false,
    aStart: { ...at(aS), waveEndStatus: "CONFIRMED" }, aEnd: { ...at(aE), waveEndStatus: "CONFIRMED" }, aComplete, bStart: at(aE),
    waves: [{ wave: "A", mark: "A", direction: "DOWN", from: at(aS), to: at(aE), length: LA, status: "COMPLETE" },
      { wave: "B", mark: "B", direction: "UP", from: at(aE), to: null, status: "DEVELOPING" },
      { wave: "C", mark: "C", direction: "DOWN", from: null, to: null, status: "NEXT" }],
    ruler: { degree: "micro", from: at(aS), to: at(aE), length: LA, contract: rm.contract ?? null, label: mRulerLabel, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: mRulerLabel, fibMethod: "MICRO_B_RETRACEMENT_OF_MICRO_A", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `MICRO B UP — RETRACE OF MICRO A ${f2(aS.price)} -> ${f2(aE.price)} — ${mRulerLabel}; 1.000 = the A start (display only)`,
    levels: recorded("micro", mLevels), ...(mHigh ? { highSoFar: mHigh } : {}),
    retraceStandard: { fromUtc: RETRACE_STANDARD_FROM_UTC, ratios: mLevels.map(l => l.ratio), confirmPoints: C_CONFIRM_POINTS, cTagsAfterB: true,
      label: "One list: retracement of the prior wave (six boxes)" },
    hardLimit: mc.hardLimit, hardFloor: mc.hardFloor, invalidation: mWrong, mustHold: mWrong, bWrongIf: mWrong, readerInvalidation: mWrong, killRule: mc.killRule,
    structuralReference: aE.price, structuralReferenceLabel: mWrong.label,
    expectedNext: { active: true, after: "B ENDS", wave: "C", direction: "DOWN", label: "C DOWN after B (display only; no numbers until B ends)" },
    next: { status: "AFTER_B", label: "NEXT: C DOWN after B — not started; no numbers until B ends",
      rows: [{ wave: "C", mark: "C", direction: "DOWN", status: "NOT_STARTED", displayOnly: true, label: "C DOWN after B (display only)", levels: [] }], levels: [] },
    previousView: { stage: mc.stage, activeWave: mc.activeWave ?? null, direction: mc.direction ?? null, levels: (mc.levels ?? []).map(l => l.price), untilUtc: dec.fromUtc },
    supersedes: { stage: mc.stage }, ...pub, ...common };
  // 2. SUBMICRO A-B-C up inside Micro B, C running
  const sRulerLabel = `measured from ${f2(aE.price)} → ${f2(sa.price)}, ${f2(La)} pts, Submicro A (inside Micro B); projected from the B end ${f2(sb.price)}`;
  const sWrong = wrong(sb.price, "SUBMICRO_C_BELOW_START", "the C start = the B end");
  const sHigh = recordedHigh("submicro", "C", ts[3]);
  const submicro = { degree: "submicro", activeWave: "C", direction: "UP", stage: SUBMICRO_C_UP_IN_MICRO_B_1222_STAGE, status: "SUBMICRO_C_UP_DEVELOPING",
    headline: `SUBMICRO C UP — inside Micro B UP; from the B end ${f2(sb.price)}`,
    parentDegree: "micro", parentWave: "B", parentLabel: `MICRO B UP — from ${f2(aE.price)}`, parentConfirmed: false,
    aDownComplete: aComplete,
    waves: [{ wave: "A", mark: "A", direction: "UP", from: at(aE), to: at(sa), length: La, status: "COMPLETE" },
      { wave: "B", mark: "B", direction: "DOWN", from: at(sa), to: at(sb), length: Lb, status: "COMPLETE" },
      { wave: "C", mark: "C", direction: "UP", from: at(sb), to: null, status: "DEVELOPING" },
      { wave: "C", mark: "Micro C", degree: "micro", direction: "DOWN", from: null, to: null, status: "NEXT", label: "Micro C DOWN after Submicro C ends (no numbers)" }],
    ruler: { degree: "submicro", from: at(aE), to: at(sa), length: La, projectedFrom: at(sb), contract: rs.contract ?? null, label: sRulerLabel, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: sRulerLabel, fibMethod: "SUBMICRO_C_EQUALS_A_FROM_B", fibSource: "engine22.microBSubmicroAbc1222",
    levelsLabel: `SUBMICRO C UP — A × ratio FROM THE B END ${f2(sb.price)} — ${sRulerLabel}; 0.618 = heads-up box`,
    levels: recorded("submicro", sLevels), ...(sHigh ? { highSoFar: sHigh } : {}),
    invalidation: sWrong, mustHold: sWrong, cWrongIf: sWrong, readerInvalidation: sWrong, killRule: sc.killRule,
    structuralReference: sb.price, structuralReferenceLabel: sWrong.label,
    expectedNext: { active: true, after: "C ENDS", wave: "C", degree: "micro", direction: "DOWN", label: "Micro C DOWN after Submicro C ends (display only; no numbers)" },
    next: { status: "AFTER_C", label: "NEXT: Micro C DOWN after Submicro C ends — no numbers until C ends",
      rows: [{ wave: "C", mark: "Micro C", degree: "micro", direction: "DOWN", status: "NOT_STARTED", displayOnly: true, label: "Micro C DOWN after Submicro C (display only)", levels: [] }], levels: [] },
    previousView: { stage: sc.stage, activeWave: sc.activeWave ?? null, direction: sc.direction ?? null, levels: (sc.levels ?? []).map(l => l.price), untilUtc: dec.fromUtc },
    supersedes: { stage: sc.stage }, ...pub, ...common };
  return { ...cards, micro, submicro };
}
// Owner 12/22 19:29 AZ (decision micro-c-submicro-a-20261222): "Yes to both" to the Recorder's two questions: (1) Submicro c done at
// 7398.75 ESH7 (12/22 16:10 AZ 10m high) with a new move down; (2) Micro B done at 7398.75 with Micro C DOWN running. MICRO + SUBMICRO
// only, and only while the 12/22 Micro B UP / Submicro C UP cards (micro-b-submicro-abc-20261222) are live.
// 1. MICRO: A DOWN COMPLETE, B UP COMPLETE (micro.r1222.a.end -> micro.r1222.b.end); C DOWN running. Ruler = Micro A projected down from
//    the B end (C = A x ratio): 0.618 / 0.786 / 1.000 / 1.272 / 1.382 / 1.618 (P3 intraday c set mirrored down; cap 1.618). Wrong if a
//    10m close above the C start. NEXT: none named (owner recounts after C). Parent count-dead line and the stop line carried unchanged.
// 2. SUBMICRO: a-b-c up inside Micro B COMPLETE; inside Micro C the Submicro A DOWN, running from the B end. Ruler = the Submicro a-b-c
//    up (micro.r1222.a.end -> micro.r1222.b.end); six boxes = shared retraceSixBoxLevelsV1; 1.000 = the Micro B start (display only).
//    Wrong if a 10m close above the A start. NEXT: Submicro B UP after A (no numbers).
// Fail closed (no change) on a missing / out-of-order point, ESH7 rulers not matching the anchors, a box equal to another card's box
// (P3 no copying), a ratio above 1.618, or a Submicro ruler not smaller than the Micro ruler. Recorded touches / low so far as in #1061.
export const MICRO_C_DOWN_1222_STAGE = "MICRO_C_DOWN_AFTER_B_COMPLETE_1222";
export const SUBMICRO_A_DOWN_IN_MICRO_C_1222_STAGE = "SUBMICRO_A_DOWN_IN_MICRO_C_1222";
export const MICRO_C_DOWN_1222_RATIOS = [0.618, 0.786, 1, 1.272, 1.382, 1.618];
export function applyMicroCSubmicroA1222V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const mc = cards.micro, sc = cards.submicro;
  if (!(mc?.microBSubmicroAbc1222 === true && mc.stage === MICRO_B_UP_1222_STAGE)) return cards;
  if (!(sc?.microBSubmicroAbc1222 === true && sc.stage === SUBMICRO_C_UP_IN_MICRO_B_1222_STAGE)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const barMs = az => Date.parse(`${String(az ?? "").replace(" ", "T")}:00-07:00`);
  const ptMs = a => barMs(`${a?.dateAz ?? ""} ${String(a?.timeAz ?? "").padStart(5, "0")}`);
  const aS = g("submicro.r1222.w5.high"), aE = g("micro.r1222.a.end"), sa = g("submicro.r1222.a.end"), sb = g("submicro.r1222.b.end"), bE = g("micro.r1222.b.end");
  if (![aS, aE, sa, sb, bE].every(ok)) return cards;
  const ts = [aS, aE, sa, sb, bE].map(ptMs);
  if (!ts.every(Number.isFinite) || !(ts[0] < ts[1] && ts[1] < ts[2] && ts[2] < ts[3] && ts[3] < ts[4])) return cards;
  // Prices: A down; B up ends above the a end and below the A start (P1: B never past the A start); c ends above the b end.
  if (!(aE.price < aS.price && bE.price > sa.price && bE.price < aS.price && sb.price < sa.price && sb.price > aE.price)) return cards;
  const LA = tick(aS.price - aE.price), LB = tick(bE.price - aE.price);
  const k = dec.rollCoefficient, rm = dec.rulers?.micro, rs = dec.rulers?.submicro;
  if (!Number.isFinite(k) || !rm || !rs || rm.degree !== "micro" || rs.degree !== "submicro") return cards;
  if (tick(rm.fromEsh7 - k) !== aS.price || tick(rm.toEsh7 - k) !== aE.price || tick(rm.projectFromEsh7 - k) !== bE.price || tick(rm.lengthPts) !== LA) return cards;
  if (tick(rs.fromEsh7 - k) !== aE.price || tick(rs.toEsh7 - k) !== bE.price || tick(rs.lengthPts) !== LB) return cards;
  if (!(LB < LA)) return cards; // P3 (4): the Submicro ruler leg is smaller than the Micro ruler leg
  const ratios = Array.isArray(rm.ratios) && rm.ratios.length ? rm.ratios.map(Number) : MICRO_C_DOWN_1222_RATIOS;
  if (ratios.length > 6 || ratios.some(r => !Number.isFinite(r) || r <= 0 || r > 1.618)) return cards; // six boxes; intraday cap
  const mLevels = ratios.map(r => ({ key: `microC1222.${r}`, ratio: r, label: r.toFixed(3), price: tick(bE.price - LA * r), status: "WATCH", provisional: true,
    touchEvidenceAvailable: false, touchEvidenceType: null, levelType: "MICRO_C_PROJECTION_OF_A_FROM_B", cConfirms: null,
    displayLabel: r === 1 ? "C = A × 1.000 (C = A)" : `C = A × ${r.toFixed(3)}` }));
  const six = retraceSixBoxLevelsV1({ impulseStart: aE.price, impulseEnd: bE.price, levelType: "SUBMICRO_A_RETRACEMENT_OF_SUBMICRO_ABC_UP" });
  if (!six || six.length !== 6) return cards;
  const sLevels = six.map(l => l.ratio === 1 ? { ...l, displayOnly: true, isHardLimit: false, abcStart: true,
    displayLabel: `1.000 — the Micro B start ${f2(aE.price)} (display only)` } : { ...l });
  const minuteP = new Set((cards.minute?.levels ?? []).map(l => l?.price).filter(p => typeof p === "number"));
  const microP = new Set(mLevels.map(l => l.price));
  if (mLevels.some(l => minuteP.has(l.price)) || sLevels.some(l => minuteP.has(l.price) || microP.has(l.price))) return cards;
  const recorded = (deg, levels) => {
    const out = levels.map(l => ({ ...l }));
    for (const rt of Array.isArray(dec.recordedTouches) ? dec.recordedTouches : []) {
      if (rt?.degree !== deg) continue;
      const startMs = barMs(rt.barStartAz), lo = Number(rt.low), i = out.findIndex(l => l.key === rt.key);
      if (i < 0 || !Number.isFinite(startMs) || !Number.isFinite(lo) || lo > out[i].price || startMs + 600000 > dec.fromMs || !(startMs > ts[4])) continue;
      const iso = new Date(startMs + 600000).toISOString();
      out[i] = { ...out[i], status: "TOUCHED", touchedAt: iso, touchedAtUtc: iso, touchBarStartUtc: new Date(startMs).toISOString(), touchEvidenceAvailable: true,
        touchEvidenceType: "RECORDED_10M_BAR", touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_LOW_AT_OR_BELOW_LEVEL", low: lo, recorded: true } };
    }
    return out;
  };
  const recordedLow = (deg, W) => {
    const rl = (Array.isArray(dec.recordedLowSoFar) ? dec.recordedLowSoFar : []).find(x => x?.degree === deg), ms = barMs(rl?.barStartAz);
    if (!rl || !Number.isFinite(ms) || !Number.isFinite(Number(rl.low)) || ms + 600000 > dec.fromMs || !(ms > ts[4])) return null;
    const az = String(rl.barStartAz).split(" ");
    return { price: Number(rl.low), dateAz: az[0], timeAz: az[1], source: "RECORDED_10M_BAR", label: `${W} low so far ${f2(Number(rl.low))}` };
  };
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const pub = { ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes: dec.quotes ?? [] }, publishFromUtc: dec.publishUtc ?? dec.fromUtc,
    publishedAtUtc: dec.publishUtc ?? dec.fromUtc, callBy: dec.callBy ?? "ENGINE22_RECORDER", callStatus: dec.callStatus ?? "CANDIDATE", ownerDirected: true };
  const common = { researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false, microCSubmicroA1222: true };
  const wrong = (price, ruleId, what) => ({ price, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(price)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId,
    label: `WRONG IF a 10m close above ${f2(price)} (${what}): count wrong, owner recounts (alert; not a stop)` });
  const aComplete = { status: "COMPLETE", ownerConfirmed: true, direction: "DOWN", from: at(aS), to: at(aE), length: LA,
    label: `A DOWN COMPLETE ${f2(aS.price)} -> ${f2(aE.price)} (${aE.dateAz ?? "?"} ${aE.timeAz ?? "?"} AZ wick); owner 12/22` };
  const bComplete = { status: "COMPLETE", ownerConfirmed: true, direction: "UP", from: at(aE), to: at(bE), length: LB,
    label: `B UP COMPLETE ${f2(aE.price)} -> ${f2(bE.price)} (${bE.dateAz ?? "?"} ${bE.timeAz ?? "?"} AZ wick); owner 12/22 19:29 "Yes to both"` };
  // 1. MICRO C DOWN
  const mRulerLabel = `measured from ${f2(aS.price)} → ${f2(aE.price)}, ${f2(LA)} pts, Micro A; projected down from the B end ${f2(bE.price)}`;
  const mWrong = wrong(bE.price, "MICRO_C_ABOVE_START", "the C start = the B end");
  const mLow = recordedLow("micro", "C");
  const micro = { degree: "micro", activeWave: "C", direction: "DOWN", stage: MICRO_C_DOWN_1222_STAGE, status: "MICRO_C_DOWN_DEVELOPING",
    headline: `MICRO C DOWN — from the B end ${f2(bE.price)}; A DOWN ${f2(aS.price)} -> ${f2(aE.price)} and B UP -> ${f2(bE.price)} complete (owner)`,
    parentDegree: mc.parentDegree ?? "minute", parentWave: mc.parentWave ?? null, parentLabel: mc.parentLabel ?? null, parentConfirmed: false,
    aStart: { ...at(aS), waveEndStatus: "CONFIRMED" }, aEnd: { ...at(aE), waveEndStatus: "CONFIRMED" }, bEnd: { ...at(bE), waveEndStatus: "CONFIRMED" },
    aComplete, bComplete, cStart: at(bE),
    waves: [{ wave: "A", mark: "A", direction: "DOWN", from: at(aS), to: at(aE), length: LA, status: "COMPLETE" },
      { wave: "B", mark: "B", direction: "UP", from: at(aE), to: at(bE), length: LB, status: "COMPLETE" },
      { wave: "C", mark: "C", direction: "DOWN", from: at(bE), to: null, status: "DEVELOPING" }],
    ruler: { degree: "micro", from: at(aS), to: at(aE), length: LA, projectedFrom: at(bE), contract: rm.contract ?? null, label: mRulerLabel, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: mRulerLabel, fibMethod: "MICRO_C_EQUALS_A_FROM_B", fibSource: "engine22.microCSubmicroA1222",
    levelsLabel: `MICRO C DOWN — A × ratio FROM THE B END ${f2(bE.price)} — ${mRulerLabel}`,
    levels: recorded("micro", mLevels), ...(mLow ? { lowSoFar: mLow } : {}),
    hardLimit: mc.hardLimit, hardFloor: mc.hardFloor, invalidation: mWrong, mustHold: mWrong, cWrongIf: mWrong, readerInvalidation: mWrong, killRule: mc.killRule,
    structuralReference: bE.price, structuralReferenceLabel: mWrong.label,
    expectedNext: { active: true, after: "C ENDS", wave: null, direction: null, label: "After C: owner recounts (display only; no numbers)" },
    next: { status: "AFTER_C", label: "NEXT: after Micro C ends — owner recounts; no numbers until C ends",
      rows: [], levels: [] },
    previousView: { stage: mc.stage, activeWave: mc.activeWave ?? null, direction: mc.direction ?? null, levels: (mc.levels ?? []).map(l => l.price), untilUtc: dec.fromUtc },
    supersedes: { stage: mc.stage }, ...pub, ...common };
  // 2. SUBMICRO A DOWN inside Micro C
  const sRulerLabel = `measured from ${f2(aE.price)} → ${f2(bE.price)}, ${f2(LB)} pts, Submicro a-b-c up (inside Micro B)`;
  const sWrong = wrong(bE.price, "SUBMICRO_A_ABOVE_START", "the A start = the Micro C start");
  const sLow = recordedLow("submicro", "A");
  const submicro = { degree: "submicro", activeWave: "A", direction: "DOWN", stage: SUBMICRO_A_DOWN_IN_MICRO_C_1222_STAGE, status: "SUBMICRO_A_DOWN_DEVELOPING",
    headline: `SUBMICRO A DOWN — inside Micro C DOWN; from ${f2(bE.price)}`,
    parentDegree: "micro", parentWave: "C", parentLabel: `MICRO C DOWN — from ${f2(bE.price)}`, parentConfirmed: false,
    abcUpComplete: { status: "COMPLETE", ownerConfirmed: true, direction: "UP", from: at(aE), to: at(bE), length: LB, legs: [at(aE), at(sa), at(sb), at(bE)],
      label: `a-b-c UP inside Micro B COMPLETE ${f2(aE.price)} -> ${f2(sa.price)} -> ${f2(sb.price)} -> ${f2(bE.price)}; owner 12/22 19:29 "Yes to both"` },
    waves: [{ wave: "A", mark: "A", direction: "DOWN", from: at(bE), to: null, status: "DEVELOPING" },
      { wave: "B", mark: "B", direction: "UP", from: null, to: null, status: "NEXT", label: "B UP after A (no numbers)" },
      { wave: "C", mark: "C", direction: "DOWN", from: null, to: null, status: "NEXT", label: "C DOWN after B (no numbers)" }],
    ruler: { degree: "submicro", from: at(aE), to: at(bE), length: LB, contract: rs.contract ?? null, label: sRulerLabel, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: sRulerLabel, fibMethod: "SUBMICRO_A_RETRACEMENT_OF_SUBMICRO_ABC_UP", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `SUBMICRO A DOWN — RETRACE OF THE SUBMICRO a-b-c UP ${f2(aE.price)} -> ${f2(bE.price)} — ${sRulerLabel}; 1.000 = the Micro B start (display only)`,
    levels: recorded("submicro", sLevels), ...(sLow ? { lowSoFar: sLow } : {}),
    invalidation: sWrong, mustHold: sWrong, aWrongIf: sWrong, readerInvalidation: sWrong, killRule: sc.killRule,
    structuralReference: bE.price, structuralReferenceLabel: sWrong.label,
    expectedNext: { active: true, after: "A ENDS", wave: "B", direction: "UP", label: "B UP after A (display only; no numbers until A ends)" },
    next: { status: "AFTER_A", label: "NEXT: B UP after A — not started; no numbers until A ends",
      rows: [{ wave: "B", mark: "B", direction: "UP", status: "NOT_STARTED", displayOnly: true, label: "B UP after A (display only)", levels: [] }], levels: [] },
    previousView: { stage: sc.stage, activeWave: sc.activeWave ?? null, direction: sc.direction ?? null, levels: (sc.levels ?? []).map(l => l.price), untilUtc: dec.fromUtc },
    supersedes: { stage: sc.stage }, ...pub, ...common };
  return { ...cards, micro, submicro };
}
// Owner 12/24 09:43 AZ (decision count-line-7510-20261224; "Make that line 7510 if 7510   breaks our whole Model is broken we will have
// reevaluate it"; 09:50 "Yes", relayed by the Engine 22 Manager). One upper line for the running count, 10m CLOSE above 7510.00 ESH7
// (stored 7446.25): a wick is only a warning; a close above = the whole count dead, owner recounts (alert; not a stop).
// 1. MINUTE (ii) DOWN (only the 12/22 (i)-complete card, MINUTE_II_1219_STAGE + minuteIEnd1222): w1NotDone moves from the (i) end to the
//    owner line; the old line and its recorded 12/23 break stay as previousLines (history, no longer counted). The (i) end, the six boxes,
//    the hard limit ((i) start) and the stop line do not change. The touch layer reads the line from its own fromUtc (this decision).
// 2. MICRO B UP (only the 12/23 card, MICRO_B_UP_1223_STAGE + microBSubmicroC1223): adds bWrongIfAbove = the same line; the start line
//    (readerInvalidation / mustHold, close below) and every other field stay. SUBMICRO: no change.
// Fail closed per card: a line not matching the roll (ESH7 - k = stored), a line not above the old line / the high so far, or the wrong
// live card = that card unchanged. Point in time: before the decision time every view is unchanged.
export const COUNT_LINE_7510_1224_ID = "count-line-7510-20261224";
export function applyCountLine7510_1224V1(cards, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const L = dec.line, k = dec.rollCoefficient;
  if (!L || L.type !== "CLOSE_ABOVE" || L.timeframe !== "10m" || !Number.isFinite(k) || !Number.isFinite(L.stored) || !Number.isFinite(L.esh7)) return cards;
  if (tick(L.esh7 - k) !== L.stored) return cards;
  const E = L.stored, pubUtc = dec.publishUtc ?? dec.fromUtc;
  const upd = { id: dec.id, fromUtc: dec.fromUtc, publishFromUtc: pubUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes: dec.quotes ?? [], callBy: dec.callBy ?? "ENGINE22_MANAGER", ownerDirected: true };
  const line = (ruleId, what) => ({ price: E, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(E)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId,
    ownerLine: true, wickWarningOnly: true, publishFromUtc: pubUtc, ownerQuote: dec.quote, ownerQuoteAz: dec.quoteAz,
    label: `WRONG IF a 10m close above ${f2(E)} (= ${f2(L.esh7)} ${L.contract ?? "ESH7"}; owner line, ${what}): whole count dead, owner recounts (a wick = warning only; alert, not a stop)` });
  let out = cards;
  const mc = cards.minute;
  if (mc?.minuteIi1219 === true && mc.minuteIEnd1222 === true && mc.stage === MINUTE_II_1219_STAGE && mc.w1NotDone) {
    const old = mc.w1NotDone, hi = Number.isFinite(mc.highSoFar?.price) ? mc.highSoFar.price : null;
    if (Number.isFinite(old.price) && E > old.price && (hi === null || E > hi)) {
      const hist = (dec.previousLines ?? []).filter(x => x?.degree === "minute").map(x => ({ ...old, ...x, status: "REPLACED_BY_OWNER", replacedAtUtc: dec.fromUtc,
        replacedBy: dec.id, counted: false }));
      out = { ...out, minute: { ...mc, w1NotDone: line("MINUTE_COUNT_WRONG_ABOVE_OWNER_LINE", "Minute (ii) DOWN"),
        previousLines: [...(Array.isArray(mc.previousLines) ? mc.previousLines : []), ...(hist.length ? hist : [{ ...old, status: "REPLACED_BY_OWNER", replacedAtUtc: dec.fromUtc, replacedBy: dec.id, counted: false }])],
        lineUpdate: upd, countLine7510_1224: true } };
    }
  }
  const ic = out.micro;
  if (ic?.microBSubmicroC1223 === true && ic.stage === MICRO_B_UP_1223_STAGE) {
    const hi = Number.isFinite(ic.highSoFar?.price) ? ic.highSoFar.price : null, lo = Number.isFinite(ic.readerInvalidation?.price) ? ic.readerInvalidation.price : null;
    if (lo !== null && E > lo && (hi === null || E > hi)) out = { ...out, micro: { ...ic, bWrongIfAbove: line("MICRO_B_WRONG_ABOVE_OWNER_LINE", "Micro B UP"), lineUpdate: upd, countLine7510_1224: true } };
  }
  return out;
}
// Owner 12/27 11:28 / 11:47 / 12:00 AZ (decision minute3-micro3-submicro5-20261227; "could this be the count i changed it blue is micro
// and and black submicro" / "perfect now u can update submicro and micro" / "Yes go ahead", relayed by the Engine 22 Manager, who named
// blue = MINUTE and black = MICRO, one size up for the owner's 200-point limit). Three cards, one ruler each, every point an anchor:
// 1. MINUTE W3 UP (blue): W1 minute.r1227.w1.start -> w1.end, W2 -> w2.low, W3 running. Boxes = W1 x ratio from the W2 end
//    (0.618 / 1 / 1.272 / 1.618 / 2 / 2.618; Minute is not capped at 1.618). Wrong if a 10m close below the W2 end.
// 2. MICRO W3 UP inside Minute W3 (black): W1 minute.r1227.w2.low -> micro.r1227.w1.end, W2 -> micro.r1227.w2.low, W3 running. Boxes =
//    W1 x ratio from the W2 end (0.382 / 0.5 / 0.618 / 1 / 1.272 / 1.618; cap 1.618). Wrong if a 10m close below the W2 end.
// 3. SUBMICRO W3 UP inside Micro W3 (changed 12/27 14:45 AZ after the owner's 14:43 "Can't you just update sub micro and micro?": the
//    Manager's pick B, NOT the owner's labels, not proven: callBy ENGINE22_MANAGER + callLabel BOT COUNT): W1 micro.r1227.w2.low ->
//    submicro.r1227.w1.end, W2 -> submicro.r1227.w2.low, W3 running. Boxes = W1 x ratio from the W2 end (0.382 / 0.5 / 0.618 / 1 / 1.272 /
//    1.618; cap 1.618). Wrong if a 10m close below the W2 end. (The 11:50 order had Submicro W5 UP from 7440.00; replaced, never live.)
// Only while the live 12/22-12/24 cards are in force (Minute (ii) DOWN, Micro B UP, Submicro C UP); they end here, with the 7510 line.
// minute3Micro3Submicro5_1227: true -> the touch block in applyOwnerPriceTouchesV1 (highs touch boxes / raise the high so far; a 10m close
// below the wrong-if = count void). Fail closed (all three unchanged) on a missing / out-of-order point, a broken P1 rule (W2 below the W1
// start), rulers not matching the anchors, more than six boxes, a Micro /
// Submicro ratio above 1.618, a box equal to another card's box, or a child ruler not smaller than its parent.
export const MINUTE_W3_UP_1227_STAGE = "MINUTE_W3_UP_RUNNING_1227";
export const MICRO_W3_UP_1227_STAGE = "MICRO_W3_UP_IN_MINUTE_W3_1227";
export const SUBMICRO_W3_UP_1227_STAGE = "SUBMICRO_W3_UP_IN_MICRO_W3_1227";
export const MINUTE3_MICRO3_SUBMICRO5_1227_ID = "minute3-micro3-submicro5-20261227";
export function applyMinute3Micro3Submicro5_1227V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const nc = cards.minute, mc = cards.micro, sc = cards.submicro;
  if (!(nc?.stage === MINUTE_II_1219_STAGE && mc?.stage === MICRO_B_UP_1223_STAGE && sc?.stage === SUBMICRO_C_UP_IN_MICRO_B_1223_STAGE)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const barMs = az => Date.parse(`${String(az ?? "").replace(" ", "T")}:00-07:00`);
  const ptMs = a => barMs(`${a?.dateAz ?? ""} ${String(a?.timeAz ?? "").padStart(5, "0")}`);
  const n0 = g("minute.r1227.w1.start"), n1 = g("minute.r1227.w1.end"), n2 = g("minute.r1227.w2.low");
  const m1 = g("micro.r1227.w1.end"), m2 = g("micro.r1227.w2.low");
  const s1 = g("submicro.r1227.w1.end"), s2 = g("submicro.r1227.w2.low");
  const seq = [n0, n1, n2, m1, m2, s1, s2];
  if (!seq.every(ok)) return cards;
  const ts = seq.map(ptMs);
  if (!ts.every(Number.isFinite) || ts.some((x, i) => i > 0 && !(ts[i - 1] < x))) return cards;
  // P1: W2 never past the W1 start (all three cards have W3 running).
  if (!(n0.price < n2.price && n2.price < n1.price)) return cards;
  if (!(n2.price < m2.price && m2.price < m1.price)) return cards;
  if (!(m2.price < s2.price && s2.price < s1.price)) return cards;
  const L = (a, b) => tick(b.price - a.price);
  const Ln = L(n0, n1), Lm = L(n2, m1), Ls = L(m2, s1);
  const k = dec.rollCoefficient, R = dec.rulers ?? {};
  if (!Number.isFinite(k)) return cards;
  const rulerOk = (r, deg, from, to, proj, len) => r && r.degree === deg && tick(r.fromEsh7 - k) === from.price && tick(r.toEsh7 - k) === to.price
    && tick(r.projectFromEsh7 - k) === proj.price && tick(r.lengthPts) === len;
  if (!rulerOk(R.minute, "minute", n0, n1, n2, Ln) || !rulerOk(R.micro, "micro", n2, m1, m2, Lm) || !rulerOk(R.submicro, "submicro", m2, s1, s2, Ls)) return cards;
  if (!(Lm < Ln && Ls < Lm)) return cards; // P3 (4): each child ruler smaller than its parent's
  const ratiosOf = (r, cap) => {
    const x = Array.isArray(r.ratios) ? r.ratios.map(Number) : [];
    return x.length && x.length <= 6 && x.every(v => Number.isFinite(v) && v > 0 && (cap === null || v <= cap)) ? x : null;
  };
  const rn = ratiosOf(R.minute, null), rm = ratiosOf(R.micro, 1.618), rs = ratiosOf(R.submicro, 1.618);
  if (!rn || !rm || !rs) return cards;
  const box = (deg, pre, W, from, len, r, what) => {
    const price = tick(from.price + len * r);
    return { key: `${pre}.${r}`, ratio: r, label: r.toFixed(3), price, status: "WATCH", provisional: true, touchEvidenceAvailable: false,
      touchEvidenceType: null, levelType: `${deg.toUpperCase()}_${W}_PROJECTION_OF_W1_FROM_${what}`, cConfirms: null,
      displayLabel: `${W} = W1 × ${r.toFixed(3)} from the ${what} end ${f2(from.price)}${r === 1 ? ` (${W} = W1)` : ""}` };
  };
  const nL = rn.map(r => box("minute", "minute3", "W3", n2, Ln, r, "W2"));
  const mL = rm.map(r => box("micro", "micro3", "W3", m2, Lm, r, "W2"));
  const sL = rs.map(r => box("submicro", "submicro3", "W3", s2, Ls, r, "W2"));
  const nP = new Set(nL.map(l => l.price)), mP = new Set(mL.map(l => l.price));
  if (mL.some(l => nP.has(l.price)) || sL.some(l => nP.has(l.price) || mP.has(l.price))) return cards;
  const recorded = (deg, levels, floorMs) => {
    const out = levels.map(l => ({ ...l }));
    for (const rt of Array.isArray(dec.recordedTouches) ? dec.recordedTouches : []) {
      if (rt?.degree !== deg) continue;
      const startMs = barMs(rt.barStartAz), hi = Number(rt.high), i = out.findIndex(l => l.key === rt.key);
      if (i < 0 || !Number.isFinite(startMs) || !Number.isFinite(hi) || hi < out[i].price || startMs + 600000 > dec.fromMs || !(startMs > floorMs)) continue;
      const iso = new Date(startMs + 600000).toISOString();
      out[i] = { ...out[i], status: "TOUCHED", touchedAt: iso, touchedAtUtc: iso, touchBarStartUtc: new Date(startMs).toISOString(), touchEvidenceAvailable: true,
        touchEvidenceType: "RECORDED_10M_BAR", touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_HIGH_AT_OR_ABOVE_LEVEL", high: hi, recorded: true } };
    }
    return out;
  };
  const recordedHigh = (deg, W, floorMs) => {
    const rh = (Array.isArray(dec.recordedHighSoFar) ? dec.recordedHighSoFar : []).find(x => x?.degree === deg), ms = barMs(rh?.barStartAz);
    if (!rh || !Number.isFinite(ms) || !Number.isFinite(Number(rh.high)) || ms + 600000 > dec.fromMs || !(ms > floorMs)) return null;
    const az = String(rh.barStartAz).split(" ");
    return { price: Number(rh.high), dateAz: az[0], timeAz: az[1], source: "RECORDED_10M_BAR", label: `${W} high so far ${f2(Number(rh.high))}` };
  };
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const calls = dec.cardCalls ?? {};
  const pub = deg => ({ ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes: dec.quotes ?? [] },
    publishFromUtc: dec.publishUtc ?? dec.fromUtc, publishedAtUtc: dec.publishUtc ?? dec.fromUtc,
    callBy: calls[deg]?.callBy ?? dec.callBy ?? "ENGINE22_RECORDER", callStatus: dec.callStatus ?? "CANDIDATE", ...(calls[deg]?.label ? { callLabel: calls[deg].label } : {}), ownerDirected: true });
  const common = { researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false, minute3Micro3Submicro5_1227: true };
  const warn = deg => (dec.warnings ?? []).filter(w => w?.degree === deg);
  const wrong = (price, ruleId, what) => ({ price, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(price)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId,
    label: `WRONG IF a 10m close below ${f2(price)} (${what}): count wrong, owner recounts (alert; not a stop)` });
  const leg = (n, dir, a, b, st = "COMPLETE") => ({ wave: n, mark: `W${n}`, direction: dir, from: at(a), to: b ? at(b) : null, ...(b ? { length: L(dir === "UP" ? a : b, dir === "UP" ? b : a) } : {}), status: st });
  const view = c => ({ stage: c.stage, activeWave: c.activeWave ?? null, direction: c.direction ?? null, levels: (c.levels ?? []).map(l => l.price), untilUtc: dec.fromUtc });
  const lbl = (r, txt) => `measured from ${f2(r[0].price)} → ${f2(r[1].price)}, ${f2(tick(r[1].price - r[0].price))} pts, ${txt}; projected from ${f2(r[2].price)}`;
  // 1. MINUTE
  const nRuler = lbl([n0, n1, n2], "Minute W1"), nWrong = wrong(n2.price, "MINUTE_W3_BELOW_W2_END", "the W2 end = the W3 start"), nHigh = recordedHigh("minute", "W3", ts[2]);
  const minute = { degree: "minute", activeWave: "W3", direction: "UP", stage: MINUTE_W3_UP_1227_STAGE, status: "MINUTE_W3_UP_DEVELOPING",
    headline: `MINUTE W3 UP — running from the W2 end ${f2(n2.price)}; W1 ${f2(n0.price)} -> ${f2(n1.price)} (${f2(Ln)}), W2 -> ${f2(n2.price)} (owner's blue count)`,
    parentDegree: "minor", parentWave: "W1", parentLabel: "Minor 1 UP", parentConfirmed: false,
    w1: { low: at(n0), high: at(n1), length: Ln }, w2Low: { ...at(n2), publishFromUtc: dec.publishUtc ?? dec.fromUtc },
    waves: [leg(1, "UP", n0, n1), leg(2, "DOWN", n1, n2), leg(3, "UP", n2, null, "DEVELOPING"),
      { wave: 4, mark: "W4", direction: "DOWN", from: null, to: null, status: "NEXT" }],
    ruler: { degree: "minute", from: at(n0), to: at(n1), length: Ln, projectedFrom: at(n2), contract: R.minute.contract ?? null, label: nRuler, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: nRuler, fibMethod: "MINUTE_W3_EQUALS_W1_FROM_W2", fibSource: "engine22.minute3Micro3Submicro5_1227",
    levelsLabel: `MINUTE W3 UP — W1 × ratio FROM the W2 end ${f2(n2.price)} — ${nRuler}`,
    levels: recorded("minute", nL, ts[2]), ...(nHigh ? { highSoFar: nHigh } : {}),
    invalidation: nWrong, mustHold: nWrong, w3WrongIf: nWrong, readerInvalidation: nWrong, killRule: nc.killRule,
    structuralReference: n2.price, structuralReferenceLabel: nWrong.label,
    expectedNext: { active: true, after: "W3 ENDS", wave: "W4", direction: "DOWN", label: "W4 DOWN after W3 (display only; no numbers until W3 ends)" },
    next: { status: "AFTER_W3", label: "NEXT: W4 DOWN after W3 — not started; no numbers until W3 ends",
      rows: [{ wave: "W4", mark: "W4", direction: "DOWN", status: "NOT_STARTED", displayOnly: true, label: "W4 DOWN after W3 (display only)", levels: [] }], levels: [] },
    endedLines: [{ price: nc.w1NotDone?.price ?? null, type: nc.w1NotDone?.type ?? null, ruleId: nc.w1NotDone?.ruleId ?? null, status: "ENDED_WITH_OLD_COUNT", endedAtUtc: dec.fromUtc,
      endedBy: dec.id, counted: false, label: "the old Minute (ii) / Micro B upper line (count-line-7510-20261224) ended with the old count" }],
    previousView: view(nc), supersedes: { stage: nc.stage }, ...pub("minute"), ...common };
  // 2. MICRO
  const mRuler = lbl([n2, m1, m2], "Micro W1 (inside Minute W3)"), mWrong = wrong(m2.price, "MICRO_W3_BELOW_W2_END", "the W2 end = the W3 start"), mHigh = recordedHigh("micro", "W3", ts[4]);
  const micro = { degree: "micro", activeWave: "W3", direction: "UP", stage: MICRO_W3_UP_1227_STAGE, status: "MICRO_W3_UP_DEVELOPING",
    headline: `MICRO W3 UP — inside Minute W3; running from the W2 end ${f2(m2.price)}; W1 ${f2(n2.price)} -> ${f2(m1.price)} (${f2(Lm)}), W2 -> ${f2(m2.price)} (owner's black count)`,
    parentDegree: "minute", parentWave: "W3", parentLabel: `MINUTE W3 UP — from ${f2(n2.price)}`, parentConfirmed: false,
    w1: { low: at(n2), high: at(m1), length: Lm }, w2Low: { ...at(m2), publishFromUtc: dec.publishUtc ?? dec.fromUtc },
    waves: [leg(1, "UP", n2, m1), leg(2, "DOWN", m1, m2), leg(3, "UP", m2, null, "DEVELOPING"),
      { wave: 4, mark: "W4", direction: "DOWN", from: null, to: null, status: "NEXT" }],
    ruler: { degree: "micro", from: at(n2), to: at(m1), length: Lm, projectedFrom: at(m2), contract: R.micro.contract ?? null, label: mRuler, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: mRuler, fibMethod: "MICRO_W3_EQUALS_W1_FROM_W2", fibSource: "engine22.minute3Micro3Submicro5_1227",
    levelsLabel: `MICRO W3 UP — W1 × ratio FROM the W2 end ${f2(m2.price)} — ${mRuler}`,
    levels: recorded("micro", mL, ts[4]), ...(mHigh ? { highSoFar: mHigh } : {}),
    invalidation: mWrong, mustHold: mWrong, w3WrongIf: mWrong, readerInvalidation: mWrong, killRule: mc.killRule,
    structuralReference: m2.price, structuralReferenceLabel: mWrong.label,
    w4Limit: { price: m1.price, type: "CLOSE_BELOW", timeframe: "10m", status: "NOT_ACTIVE_UNTIL_W4", label: `later: Micro W4 may not close below the W1 end ${f2(m1.price)} (P1; display only until W4 starts)` },
    expectedNext: { active: true, after: "W3 ENDS", wave: "W4", direction: "DOWN", label: `W4 DOWN after W3 (display only; no numbers until W3 ends; W4 may not close below ${f2(m1.price)})` },
    next: { status: "AFTER_W3", label: "NEXT: W4 DOWN after W3 — not started; no numbers until W3 ends",
      rows: [{ wave: "W4", mark: "W4", direction: "DOWN", status: "NOT_STARTED", displayOnly: true, label: "W4 DOWN after W3 (display only)", levels: [] }], levels: [] },
    ...(warn("micro").length ? { warnings: warn("micro") } : {}),
    previousView: view(mc), supersedes: { stage: mc.stage }, ...pub("micro"), ...common };
  // 3. SUBMICRO (W3 UP, changed 12/27 14:45 AZ)
  const sRuler = lbl([m2, s1, s2], "Submicro W1 (inside Micro W3)"), sWrong = wrong(s2.price, "SUBMICRO_W3_BELOW_W2_END", "the W2 end = the W3 start"), sHigh = recordedHigh("submicro", "W3", ts[6]);
  const sLevels = recorded("submicro", sL, ts[6]), sUsed = sLevels.length > 0 && sLevels.every(l => l.status === "TOUCHED");
  const submicro = { degree: "submicro", activeWave: "W3", direction: "UP", stage: SUBMICRO_W3_UP_1227_STAGE, status: "SUBMICRO_W3_UP_DEVELOPING",
    headline: `SUBMICRO W3 UP — inside Micro W3; running from the W2 end ${f2(s2.price)}; W1 ${f2(m2.price)} -> ${f2(s1.price)} (${f2(Ls)}), W2 -> ${f2(s2.price)}${sUsed ? "; all six boxes used" : ""} (BOT COUNT — Manager's pick, not proven)`,
    parentDegree: "micro", parentWave: "W3", parentLabel: `MICRO W3 UP — from ${f2(m2.price)}`, parentConfirmed: false,
    w1: { low: at(m2), high: at(s1), length: Ls }, w2Low: { ...at(s2), publishFromUtc: dec.publishUtc ?? dec.fromUtc },
    waves: [leg(1, "UP", m2, s1), leg(2, "DOWN", s1, s2), leg(3, "UP", s2, null, "DEVELOPING"),
      { wave: 4, mark: "W4", direction: "DOWN", from: null, to: null, status: "NEXT" }],
    ruler: { degree: "submicro", from: at(m2), to: at(s1), length: Ls, projectedFrom: at(s2), contract: R.submicro.contract ?? null, label: sRuler, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: sRuler, fibMethod: "SUBMICRO_W3_EQUALS_W1_FROM_W2", fibSource: "engine22.minute3Micro3Submicro5_1227",
    levelsLabel: `SUBMICRO W3 UP — W1 × ratio FROM the W2 end ${f2(s2.price)} — ${sRuler}`,
    levels: sLevels, allBoxesUsed: sUsed,
    boxesNote: sUsed ? "All six boxes are used (touched). No numbers for W4 until W3 ends." : "Boxes not all touched yet.",
    ...(sHigh ? { highSoFar: sHigh } : {}),
    invalidation: sWrong, mustHold: sWrong, w3WrongIf: sWrong, readerInvalidation: sWrong, killRule: sc.killRule,
    structuralReference: s2.price, structuralReferenceLabel: sWrong.label,
    w4Limit: { price: s1.price, type: "CLOSE_BELOW", timeframe: "10m", status: "NOT_ACTIVE_UNTIL_W4", label: `later: Submicro W4 may not close below the W1 end ${f2(s1.price)} (P1; display only until W4 starts)` },
    expectedNext: { active: true, after: "W3 ENDS", wave: "W4", direction: "DOWN", label: "W4 DOWN after W3 (display only; no numbers until W3 ends)" },
    next: { status: "AFTER_W3", label: "NEXT: W4 DOWN after W3 — not started; no numbers until W3 ends",
      rows: [{ wave: "W4", mark: "W4", direction: "DOWN", status: "NOT_STARTED", displayOnly: true, label: "W4 DOWN after W3 (display only)", levels: [] }], levels: [] },
    ...(warn("submicro").length ? { warnings: warn("submicro") } : {}),
    previousView: view(sc), supersedes: { stage: sc.stage }, ...pub("submicro"), ...common };
  return { ...cards, minute, micro, submicro };
}
// Owner 12/29 09:16 / 09:34 AZ (decision submicro-c-micro-w4-20261229; "I want you to make the sub Micro showing be ended. C is currently
// intact." / "we need this abc down in submicro now", relayed by the Engine 22 Manager with Brian's 30-minute chart: red (0) (A) (B) (C),
// black (4)). MICRO + SUBMICRO only, and only while the 12/27 Micro W3 UP / Submicro W3 UP cards are live; Minute W3 UP never changes here.
// 1. SUBMICRO (Brian's count): the five waves up inside Micro W3 are complete at micro.r1229.w3.high; a-b-c DOWN (zigzag): A ->
//    submicro.r1229.a.end, B -> submicro.r1229.b.end, C DOWN running. Ruler = Submicro A projected down from the B end (C = A x ratio):
//    0.618 / 0.786 / 1.000 / 1.272 / 1.382 / 1.618 (cap 1.618). Wrong if a 10m close above the C start. C is not proven until a 10m close
//    below the A end. Boxes under the Micro W1 end are marked (a close there breaks Micro W4).
// 2. MICRO (the Manager's addition, NOT Brian's words, not proven): W1 / W2 / W3 complete (W3 end = micro.r1229.w3.high), W4 DOWN running.
//    Ruler = Micro W3 (micro.r1227.w2.low -> micro.r1229.w3.high); six boxes = shared retraceSixBoxLevelsV1; boxes past the W1 end are
//    marked. Wrong if a 10m close above the W4 start; a 10m close below the W1 end = W4 broke its limit (P1), count dead, owner recounts.
// submicroCMicroW4_1229: true -> the touch block in applyOwnerPriceTouchesV1 (lows touch boxes / lower the low so far; closes as above).
// Fail closed (both unchanged) on a missing / out-of-order point, a broken rule (W3 end not above the W1 end, B past the A start, A not
// below its start), rulers not matching the anchors, more than six boxes, a ratio above 1.618, a box equal to another card's box, or the
// Submicro ruler not smaller than the Micro ruler.
export const MICRO_W4_DOWN_1229_STAGE = "MICRO_W4_DOWN_IN_MINUTE_W3_1229";
export const SUBMICRO_C_DOWN_1229_STAGE = "SUBMICRO_C_DOWN_IN_MICRO_W4_1229";
export const SUBMICRO_C_MICRO_W4_1229_ID = "submicro-c-micro-w4-20261229";
export function applySubmicroCMicroW4_1229V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const mc = cards.micro, sc = cards.submicro;
  if (!(mc?.minute3Micro3Submicro5_1227 === true && mc.stage === MICRO_W3_UP_1227_STAGE)) return cards;
  if (!(sc?.minute3Micro3Submicro5_1227 === true && sc.stage === SUBMICRO_W3_UP_1227_STAGE)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const barMs = az => Date.parse(`${String(az ?? "").replace(" ", "T")}:00-07:00`);
  const ptMs = a => barMs(`${a?.dateAz ?? ""} ${String(a?.timeAz ?? "").padStart(5, "0")}`);
  const m0 = g("minute.r1227.w2.low"), m1 = g("micro.r1227.w1.end"), m2 = g("micro.r1227.w2.low"), m3 = g("micro.r1229.w3.high");
  const s1 = g("submicro.r1227.w1.end"), s2 = g("submicro.r1227.w2.low"), sa = g("submicro.r1229.a.end"), sb = g("submicro.r1229.b.end");
  const seq = [m0, m1, m2, s1, s2, m3, sa, sb];
  if (!seq.every(ok)) return cards;
  const ts = seq.map(ptMs);
  if (!ts.every(Number.isFinite) || ts.some((x, i) => i > 0 && !(ts[i - 1] < x))) return cards;
  // Micro: W3 end above the W1 end and the W2 end (P1); the W4 start has not been closed through yet (the touch layer watches).
  if (!(m0.price < m2.price && m2.price < m1.price && m1.price < m3.price)) return cards;
  // Submicro a-b-c down: A below its start; B above the A end and below the A start (P1); the five up started at the Micro W2 end.
  if (!(sa.price < m3.price && sb.price > sa.price && sb.price < m3.price)) return cards;
  const L3 = tick(m3.price - m2.price), LA = tick(m3.price - sa.price);
  const k = dec.rollCoefficient, rm = dec.rulers?.micro, rs = dec.rulers?.submicro;
  if (!Number.isFinite(k) || !rm || !rs || rm.degree !== "micro" || rs.degree !== "submicro") return cards;
  if (tick(rm.fromEsh7 - k) !== m2.price || tick(rm.toEsh7 - k) !== m3.price || tick(rm.lengthPts) !== L3) return cards;
  if (tick(rs.fromEsh7 - k) !== m3.price || tick(rs.toEsh7 - k) !== sa.price || tick(rs.projectFromEsh7 - k) !== sb.price || tick(rs.lengthPts) !== LA) return cards;
  if (!(LA < L3)) return cards; // P3 (4): the Submicro ruler leg is smaller than the Micro ruler leg
  const ratios = Array.isArray(rs.ratios) ? rs.ratios.map(Number) : [];
  if (!ratios.length || ratios.length > 6 || ratios.some(r => !Number.isFinite(r) || r <= 0 || r > 1.618)) return cards;
  const six = retraceSixBoxLevelsV1({ impulseStart: m2.price, impulseEnd: m3.price, levelType: "MICRO_W4_RETRACEMENT_OF_MICRO_W3" });
  if (!six || six.length !== 6) return cards;
  if (!(Array.isArray(rm.ratios) && rm.ratios.length === 6 && rm.ratios.every((r, i) => Number(r) === six[i].ratio))) return cards;
  const lim = m1.price, past = p => p < lim;
  const mLevels = six.map(l => {
    const base = l.ratio === 1 ? { ...l, displayOnly: true, isHardLimit: false, displayLabel: `1.000 — the W3 start ${f2(m2.price)} (display only)` } : { ...l };
    return past(l.price) ? { ...base, pastLimit: true, displayLabel: `${base.displayLabel ?? l.label} — past the W1 end ${f2(lim)}: a 10m close here breaks W4` } : base;
  });
  const sLevels = ratios.map(r => {
    const price = tick(sb.price - LA * r);
    return { key: `submicroC1229.${r}`, ratio: r, label: r.toFixed(3), price, status: "WATCH", provisional: true, touchEvidenceAvailable: false, touchEvidenceType: null,
      levelType: "SUBMICRO_C_PROJECTION_OF_A_FROM_B", cConfirms: null,
      displayLabel: `${r === 1 ? "C = A × 1.000 (C = A)" : `C = A × ${r.toFixed(3)}`}${past(price) ? ` — under Micro's W1 end ${f2(lim)}: a 10m close here breaks Micro W4` : ""}`,
      ...(past(price) ? { pastParentLimit: true } : {}) };
  });
  const minuteP = new Set((cards.minute?.levels ?? []).map(l => l?.price).filter(p => typeof p === "number"));
  const microP = new Set(mLevels.map(l => l.price));
  if (mLevels.some(l => minuteP.has(l.price)) || sLevels.some(l => minuteP.has(l.price) || microP.has(l.price))) return cards;
  const recorded = (deg, levels, floorMs) => {
    const out = levels.map(l => ({ ...l }));
    for (const rt of Array.isArray(dec.recordedTouches) ? dec.recordedTouches : []) {
      if (rt?.degree !== deg) continue;
      const startMs = barMs(rt.barStartAz), lo = Number(rt.low), i = out.findIndex(l => l.key === rt.key);
      if (i < 0 || !Number.isFinite(startMs) || !Number.isFinite(lo) || lo > out[i].price || startMs + 600000 > dec.fromMs || !(startMs > floorMs)) continue;
      const iso = new Date(startMs + 600000).toISOString();
      out[i] = { ...out[i], status: "TOUCHED", touchedAt: iso, touchedAtUtc: iso, touchBarStartUtc: new Date(startMs).toISOString(), touchEvidenceAvailable: true,
        touchEvidenceType: "RECORDED_10M_BAR", touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_LOW_AT_OR_BELOW_LEVEL", low: lo, recorded: true } };
    }
    return out;
  };
  const recordedLow = (deg, W, floorMs) => {
    const rl = (Array.isArray(dec.recordedLowSoFar) ? dec.recordedLowSoFar : []).find(x => x?.degree === deg), ms = barMs(rl?.barStartAz);
    if (!rl || !Number.isFinite(ms) || !Number.isFinite(Number(rl.low)) || ms + 600000 > dec.fromMs || !(ms > floorMs)) return null;
    const az = String(rl.barStartAz).split(" ");
    return { price: Number(rl.low), dateAz: az[0], timeAz: az[1], source: "RECORDED_10M_BAR", label: `${W} low so far ${f2(Number(rl.low))}` };
  };
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const calls = dec.cardCalls ?? {};
  const pub = deg => ({ ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes: dec.quotes ?? [] },
    publishFromUtc: dec.publishUtc ?? dec.fromUtc, publishedAtUtc: dec.publishUtc ?? dec.fromUtc,
    callBy: calls[deg]?.callBy ?? dec.callBy ?? "ENGINE22_RECORDER", callStatus: calls[deg]?.callStatus ?? dec.callStatus ?? "CANDIDATE",
    ...(calls[deg]?.label ? { callLabel: calls[deg].label } : {}), ownerDirected: true });
  const common = { researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false, submicroCMicroW4_1229: true };
  const warn = deg => (dec.warnings ?? []).filter(w => w?.degree === deg);
  const wrong = (price, ruleId, what) => ({ price, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(price)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId,
    label: `WRONG IF a 10m close above ${f2(price)} (${what}): count wrong, owner recounts (alert; not a stop)` });
  const view = c => ({ stage: c.stage, activeWave: c.activeWave ?? null, direction: c.direction ?? null, levels: (c.levels ?? []).map(l => l.price), untilUtc: dec.fromUtc });
  const L = (a, b) => tick(Math.abs(b.price - a.price));
  // 1. MICRO W4 DOWN (Manager's addition)
  const mRuler = `measured from ${f2(m2.price)} → ${f2(m3.price)}, ${f2(L3)} pts, Micro W3; retraced down from ${f2(m3.price)}`;
  const mWrong = wrong(m3.price, "MICRO_W4_ABOVE_START", "the W4 start = the W3 end"), mLow = recordedLow("micro", "W4", ts[5]);
  const mLimit = { price: lim, type: "CLOSE_BELOW", timeframe: "10m", status: "WATCHING", fromUtc: dec.fromUtc, ruleId: "MICRO_W4_BELOW_W1_END",
    label: `Micro W4 may not close below the W1 end ${f2(lim)} (P1): a 10m close below = W4 broke its limit, count dead, owner recounts (alert; not a stop)` };
  const micro = { degree: "micro", activeWave: "W4", direction: "DOWN", stage: MICRO_W4_DOWN_1229_STAGE, status: "MICRO_W4_DOWN_DEVELOPING",
    headline: `MICRO W4 DOWN — inside Minute W3; from the W3 end ${f2(m3.price)}; W1 ${f2(m0.price)} -> ${f2(m1.price)}, W2 -> ${f2(m2.price)}, W3 -> ${f2(m3.price)} (BOT COUNT — Manager's addition, not Brian's words, not proven)`,
    parentDegree: "minute", parentWave: "W3", parentLabel: mc.parentLabel ?? null, parentConfirmed: false,
    w1: { low: at(m0), high: at(m1), length: L(m0, m1) }, w2Low: { ...at(m2), publishFromUtc: dec.publishUtc ?? dec.fromUtc }, w3High: { ...at(m3), waveEndStatus: "CANDIDATE" },
    waves: [{ wave: 1, mark: "W1", direction: "UP", from: at(m0), to: at(m1), length: L(m0, m1), status: "COMPLETE" },
      { wave: 2, mark: "W2", direction: "DOWN", from: at(m1), to: at(m2), length: L(m1, m2), status: "COMPLETE" },
      { wave: 3, mark: "W3", direction: "UP", from: at(m2), to: at(m3), length: L3, status: "COMPLETE" },
      { wave: 4, mark: "W4", direction: "DOWN", from: at(m3), to: null, status: "DEVELOPING" },
      { wave: 5, mark: "W5", direction: "UP", from: null, to: null, status: "NEXT" }],
    ruler: { degree: "micro", from: at(m2), to: at(m3), length: L3, contract: rm.contract ?? null, label: mRuler, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: mRuler, fibMethod: "MICRO_W4_RETRACEMENT_OF_MICRO_W3", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `MICRO W4 DOWN — RETRACE OF MICRO W3 ${f2(m2.price)} -> ${f2(m3.price)} — ${mRuler}; boxes under ${f2(lim)} are past the W1 end`,
    levels: recorded("micro", mLevels, ts[5]), ...(mLow ? { lowSoFar: mLow } : {}),
    hardLimit: mLimit, w4Limit: mLimit, invalidation: mWrong, mustHold: mWrong, w4WrongIf: mWrong, readerInvalidation: mWrong, killRule: mc.killRule,
    structuralReference: m3.price, structuralReferenceLabel: mWrong.label,
    w5Note: `later: W5 UP must stay shorter than W3 ${f2(L3)} (W3 is shorter than W1 ${f2(L(m0, m1))}; W3 may never be the shortest)`,
    expectedNext: { active: true, after: "W4 ENDS", wave: "W5", direction: "UP", label: "W5 UP after W4 (display only; no numbers until W4 ends)" },
    next: { status: "AFTER_W4", label: "NEXT: W5 UP after W4 — not started; no numbers until W4 ends",
      rows: [{ wave: "W5", mark: "W5", direction: "UP", status: "NOT_STARTED", displayOnly: true, label: "W5 UP after W4 (display only)", levels: [] }], levels: [] },
    ...(warn("micro").length ? { warnings: warn("micro") } : {}),
    previousView: view(mc), supersedes: { stage: mc.stage }, ...pub("micro"), ...common };
  // 2. SUBMICRO C DOWN (Brian's count)
  const sRuler = `measured from ${f2(m3.price)} → ${f2(sa.price)}, ${f2(LA)} pts, Submicro A; projected down from the B end ${f2(sb.price)}`;
  const sWrong = wrong(sb.price, "SUBMICRO_C_ABOVE_START", "the C start = the B end"), sLow = recordedLow("submicro", "C", ts[7]);
  const submicro = { degree: "submicro", activeWave: "C", direction: "DOWN", stage: SUBMICRO_C_DOWN_1229_STAGE, status: "SUBMICRO_C_DOWN_DEVELOPING",
    headline: `SUBMICRO C DOWN — inside Micro W4; A ${f2(m3.price)} -> ${f2(sa.price)}, B -> ${f2(sb.price)}, C running from ${f2(sb.price)} (Brian's count; not proven until a 10m close below ${f2(sa.price)})`,
    parentDegree: "micro", parentWave: "W4", parentLabel: `MICRO W4 DOWN — from ${f2(m3.price)}`, parentConfirmed: false, correctionType: "ZIGZAG",
    fiveUpComplete: { status: "COMPLETE", direction: "UP", from: at(m2), to: at(m3), legs: [at(m2), at(s1), at(s2), at(m3)],
      label: `five waves UP COMPLETE ${f2(m2.price)} -> ${f2(s1.price)} -> ${f2(s2.price)} -> (W3 / W4 inside) -> ${f2(m3.price)}; owner 12/29 09:16 "make the sub Micro showing be ended"` },
    aStart: { ...at(m3), waveEndStatus: "CONFIRMED" }, aEnd: { ...at(sa), waveEndStatus: "CONFIRMED" }, bEnd: { ...at(sb), waveEndStatus: "CONFIRMED" }, cStart: at(sb),
    waves: [{ wave: "A", mark: "A", direction: "DOWN", from: at(m3), to: at(sa), length: LA, status: "COMPLETE" },
      { wave: "B", mark: "B", direction: "UP", from: at(sa), to: at(sb), length: L(sa, sb), status: "COMPLETE" },
      { wave: "C", mark: "C", direction: "DOWN", from: at(sb), to: null, status: "DEVELOPING" }],
    ruler: { degree: "submicro", from: at(m3), to: at(sa), length: LA, projectedFrom: at(sb), contract: rs.contract ?? null, label: sRuler, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: sRuler, fibMethod: "SUBMICRO_C_EQUALS_A_FROM_B", fibSource: "engine22.submicroCMicroW4_1229",
    levelsLabel: `SUBMICRO C DOWN — A × ratio FROM THE B END ${f2(sb.price)} — ${sRuler}`,
    levels: recorded("submicro", sLevels, ts[7]), ...(sLow ? { lowSoFar: sLow } : {}),
    cProof: { price: sa.price, type: "CLOSE_BELOW", timeframe: "10m", status: "NOT_YET", label: `C running is not proven until a 10m close below the A end ${f2(sa.price)}` },
    parentLimit: { ...mLimit, label: `under Micro's W1 end ${f2(lim)} a 10m close breaks Micro W4 (Micro recount)` },
    invalidation: sWrong, mustHold: sWrong, cWrongIf: sWrong, readerInvalidation: sWrong, killRule: sc.killRule,
    structuralReference: sb.price, structuralReferenceLabel: sWrong.label,
    expectedNext: { active: true, after: "C ENDS", wave: "W5", degree: "micro", direction: "UP", label: "Micro W5 UP after Submicro C ends (display only; no numbers)" },
    next: { status: "AFTER_C", label: "NEXT: Micro W5 UP after Submicro C ends — no numbers until C ends",
      rows: [{ wave: "W5", mark: "Micro W5", degree: "micro", direction: "UP", status: "NOT_STARTED", displayOnly: true, label: "Micro W5 UP after Submicro C (display only)", levels: [] }], levels: [] },
    ...(warn("submicro").length ? { warnings: warn("submicro") } : {}),
    previousView: view(sc), supersedes: { stage: sc.stage }, ...pub("submicro"), ...common };
  return { ...cards, micro, submicro };
}
// Owner 12/23 07:59 AZ (decision micro-b-submicro-c-20261223; "Yes, you are correct. Price ran to 7413. It tried to to talk more
// liquidity", relayed by the Engine 22 Manager, to "drop #1067 and build Micro B still going up instead"): the 12/22 Micro C DOWN /
// Submicro A DOWN cards from 7398.75 went void (12/23 06:20 AZ 10m close 7400.25 ESH7). Micro B is still running UP from the A end.
// MICRO + SUBMICRO only, and only while the 12/22 Micro C DOWN / Submicro A DOWN cards are live.
// 1. MICRO: A DOWN COMPLETE (unchanged); B UP RUNNING from the A end; inside it a (A end -> micro.r1222.b.end), b (-> submicro.r1223.b.end),
//    c up running. Six boxes = the shared retraceSixBoxLevelsV1 of Micro A (same method as micro-b-submicro-abc-20261222); 1.000 = the A start
//    (display only). Wrong if a 10m close below the B start. NEXT: Micro C DOWN (no numbers).
// 2. SUBMICRO: a-b-c up inside Micro B: A UP (A end -> micro.r1222.b.end), B DOWN (-> submicro.r1223.b.end), C UP running. Ruler = the a leg
//    projected from b (c = a x ratio): 0.618 / 0.786 / 1.000 / 1.272 / 1.382 / 1.618 (P3 intraday c-up set, cap 1.618). A box past the Micro A
//    start (the limit for this B, P1) is kept on the card but marked NOT ALLOWED (displayOnly + notAllowed; never a target). Wrong if a 10m
//    close below the b end. NEXT: Micro C DOWN after Submicro C ends (no numbers).
// microBSubmicroAbc1222: true keeps the existing Micro B / Submicro C touch, high-so-far and wrong-if block (applyOwnerPriceTouchesV1).
// Fail closed (no change) on a missing / out-of-order point, a broken a-b-c shape, ESH7 rulers not matching the anchors, a box equal to
// another card's box, a ratio above 1.618, or a Submicro ruler not smaller than the Micro ruler.
export const MICRO_B_UP_1223_STAGE = "MICRO_B_UP_STILL_RUNNING_1223";
export const SUBMICRO_C_UP_IN_MICRO_B_1223_STAGE = "SUBMICRO_C_UP_IN_MICRO_B_1223";
export const SUBMICRO_C_IN_MICRO_B_1223_RATIOS = [0.618, 0.786, 1, 1.272, 1.382, 1.618];
export function applyMicroBSubmicroC1223V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const mc = cards.micro, sc = cards.submicro;
  if (!(mc?.microCSubmicroA1222 === true && mc.stage === MICRO_C_DOWN_1222_STAGE)) return cards;
  if (!(sc?.microCSubmicroA1222 === true && sc.stage === SUBMICRO_A_DOWN_IN_MICRO_C_1222_STAGE)) return cards;
  const g = r => card?.[r], ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const barMs = az => Date.parse(`${String(az ?? "").replace(" ", "T")}:00-07:00`);
  const ptMs = a => barMs(`${a?.dateAz ?? ""} ${String(a?.timeAz ?? "").padStart(5, "0")}`);
  const aS = g("submicro.r1222.w5.high"), aE = g("micro.r1222.a.end"), sa = g("micro.r1222.b.end"), sb = g("submicro.r1223.b.end");
  if (![aS, aE, sa, sb].every(ok)) return cards;
  const ts = [aS, aE, sa, sb].map(ptMs);
  if (!ts.every(Number.isFinite) || !(ts[0] < ts[1] && ts[1] < ts[2] && ts[2] < ts[3])) return cards;
  // Prices: A down; a up below the A start (P1: B never past the A start); b down above the a start (b never past the a start).
  if (!(aE.price < aS.price && aE.price < sb.price && sb.price < sa.price && sa.price < aS.price)) return cards;
  const LA = tick(aS.price - aE.price), La = tick(sa.price - aE.price), Lb = tick(sa.price - sb.price);
  const k = dec.rollCoefficient, rm = dec.rulers?.micro, rs = dec.rulers?.submicro;
  if (!Number.isFinite(k) || !rm || !rs || rm.degree !== "micro" || rs.degree !== "submicro") return cards;
  if (tick(rm.fromEsh7 - k) !== aS.price || tick(rm.toEsh7 - k) !== aE.price || tick(rm.lengthPts) !== LA) return cards;
  if (tick(rs.fromEsh7 - k) !== aE.price || tick(rs.toEsh7 - k) !== sa.price || tick(rs.projectFromEsh7 - k) !== sb.price || tick(rs.lengthPts) !== La) return cards;
  if (!(La < LA)) return cards; // P3 (4): the Submicro ruler leg is smaller than the parent (Micro A) leg
  const ratios = Array.isArray(rs.ratios) && rs.ratios.length ? rs.ratios.map(Number) : SUBMICRO_C_IN_MICRO_B_1223_RATIOS;
  if (ratios.length > 6 || ratios.some(r => !Number.isFinite(r) || r <= 0 || r > 1.618)) return cards; // six boxes; intraday cap
  const six = retraceSixBoxLevelsV1({ impulseStart: aS.price, impulseEnd: aE.price, levelType: "MICRO_B_RETRACEMENT_OF_MICRO_A" });
  if (!six || six.length !== 6) return cards;
  const mLevels = six.map(l => l.ratio === 1 ? { ...l, displayOnly: true, isHardLimit: false, aStart: true,
    displayLabel: `1.000 — the A start ${f2(aS.price)} (display only)` } : { ...l });
  const sLevels = ratios.map(r => {
    const price = tick(sb.price + La * r), past = price > aS.price;
    return { key: `submicroC1223.${r}`, ratio: r, label: r.toFixed(3), price, status: "WATCH", provisional: true,
      touchEvidenceAvailable: false, touchEvidenceType: null, levelType: "SUBMICRO_C_PROJECTION_OF_A_FROM_B", cConfirms: null,
      displayLabel: past ? `c = a × ${r.toFixed(3)} — NOT ALLOWED: past the Micro A start ${f2(aS.price)} (the limit for this B; display only)`
        : r === 0.618 ? "c = a × 0.618 — heads-up box (owner: c usually ends at 0.618)" : r === 1 ? "c = a × 1.000 (c = a)" : `c = a × ${r.toFixed(3)}`,
      ...(r === 0.618 ? { headsUp: true } : {}),
      ...(past ? { displayOnly: true, notAllowed: true, notAllowedReason: "PAST_MICRO_A_START", limit: aS.price } : {}) };
  });
  const minuteP = new Set((cards.minute?.levels ?? []).map(l => l?.price).filter(p => typeof p === "number"));
  const microP = new Set(mLevels.map(l => l.price));
  if (mLevels.some(l => minuteP.has(l.price)) || sLevels.some(l => minuteP.has(l.price) || microP.has(l.price))) return cards;
  const recorded = (deg, levels, floorMs) => {
    const out = levels.map(l => ({ ...l }));
    for (const rt of Array.isArray(dec.recordedTouches) ? dec.recordedTouches : []) {
      if (rt?.degree !== deg) continue;
      const startMs = barMs(rt.barStartAz), hi = Number(rt.high), i = out.findIndex(l => l.key === rt.key);
      if (i < 0 || !Number.isFinite(startMs) || !Number.isFinite(hi) || hi < out[i].price || startMs + 600000 > dec.fromMs || !(startMs > floorMs)) continue;
      const iso = new Date(startMs + 600000).toISOString();
      out[i] = { ...out[i], status: "TOUCHED", touchedAt: iso, touchedAtUtc: iso, touchBarStartUtc: new Date(startMs).toISOString(), touchEvidenceAvailable: true,
        touchEvidenceType: "RECORDED_10M_BAR", touchEvidence: { verified: true, evidenceClass: "COMPLETED_CANDLE", rule: "BAR_HIGH_AT_OR_ABOVE_LEVEL", high: hi, recorded: true } };
    }
    return out;
  };
  const recordedHigh = (deg, W, floorMs) => {
    const rh = (Array.isArray(dec.recordedHighSoFar) ? dec.recordedHighSoFar : []).find(x => x?.degree === deg), ms = barMs(rh?.barStartAz);
    if (!rh || !Number.isFinite(ms) || !Number.isFinite(Number(rh.high)) || ms + 600000 > dec.fromMs || !(ms > floorMs)) return null;
    const az = String(rh.barStartAz).split(" ");
    return { price: Number(rh.high), dateAz: az[0], timeAz: az[1], source: "RECORDED_10M_BAR", label: `${W} high so far ${f2(Number(rh.high))}` };
  };
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const pub = { ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz, quotes: dec.quotes ?? [] }, publishFromUtc: dec.publishUtc ?? dec.fromUtc,
    publishedAtUtc: dec.publishUtc ?? dec.fromUtc, callBy: dec.callBy ?? "ENGINE22_RECORDER", callStatus: dec.callStatus ?? "CANDIDATE", ownerDirected: true };
  const common = { researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false, microBSubmicroAbc1222: true, microBSubmicroC1223: true };
  const aComplete = { status: "COMPLETE", ownerConfirmed: true, direction: "DOWN", from: at(aS), to: at(aE), length: LA,
    label: `A DOWN COMPLETE ${f2(aS.price)} -> ${f2(aE.price)} (${aE.dateAz ?? "?"} ${aE.timeAz ?? "?"} AZ wick); owner 12/22` };
  const wrong = (price, ruleId, what) => ({ price, type: "CLOSE_BELOW", timeframe: "10m", rule: `10m close below ${f2(price)}`, status: "WATCHING", fromUtc: dec.fromUtc, ruleId,
    label: `WRONG IF a 10m close below ${f2(price)} (${what}): count wrong, owner recounts (alert; not a stop)` });
  const bLegs = [{ wave: "a", direction: "UP", from: at(aE), to: at(sa), length: La, status: "COMPLETE" },
    { wave: "b", direction: "DOWN", from: at(sa), to: at(sb), length: Lb, status: "COMPLETE" },
    { wave: "c", direction: "UP", from: at(sb), to: null, status: "DEVELOPING" }];
  const mRulerLabel = `measured from ${f2(aS.price)} → ${f2(aE.price)}, ${f2(LA)} pts, Micro A`;
  const mWrong = wrong(aE.price, "MICRO_B_BELOW_START", "the B start = the A end");
  const mHigh = recordedHigh("micro", "B", ts[1]);
  const micro = { degree: "micro", activeWave: "B", direction: "UP", stage: MICRO_B_UP_1223_STAGE, status: "MICRO_B_UP_DEVELOPING",
    headline: `MICRO B UP — still running from the A end ${f2(aE.price)} (a ${f2(sa.price)} / b ${f2(sb.price)} / c up running); A DOWN complete ${f2(aS.price)} -> ${f2(aE.price)} (owner)`,
    parentDegree: mc.parentDegree ?? "minute", parentWave: mc.parentWave ?? null, parentLabel: mc.parentLabel ?? null, parentConfirmed: false,
    aStart: { ...at(aS), waveEndStatus: "CONFIRMED" }, aEnd: { ...at(aE), waveEndStatus: "CONFIRMED" }, aComplete, bStart: at(aE), bLegs,
    waves: [{ wave: "A", mark: "A", direction: "DOWN", from: at(aS), to: at(aE), length: LA, status: "COMPLETE" },
      { wave: "B", mark: "B", direction: "UP", from: at(aE), to: null, status: "DEVELOPING", legs: bLegs },
      { wave: "C", mark: "C", direction: "DOWN", from: null, to: null, status: "NEXT" }],
    ruler: { degree: "micro", from: at(aS), to: at(aE), length: LA, contract: rm.contract ?? null, label: mRulerLabel, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: mRulerLabel, fibMethod: "MICRO_B_RETRACEMENT_OF_MICRO_A", fibSource: "engine22.retraceSixBoxLevelsV1",
    levelsLabel: `MICRO B UP — RETRACE OF MICRO A ${f2(aS.price)} -> ${f2(aE.price)} — ${mRulerLabel}; 1.000 = the A start (display only)`,
    levels: recorded("micro", mLevels, ts[1]), ...(mHigh ? { highSoFar: mHigh } : {}),
    retraceStandard: { fromUtc: RETRACE_STANDARD_FROM_UTC, ratios: mLevels.map(l => l.ratio), confirmPoints: C_CONFIRM_POINTS, cTagsAfterB: true,
      label: "One list: retracement of the prior wave (six boxes)" },
    hardLimit: mc.hardLimit, hardFloor: mc.hardFloor, invalidation: mWrong, mustHold: mWrong, bWrongIf: mWrong, readerInvalidation: mWrong, killRule: mc.killRule,
    structuralReference: aE.price, structuralReferenceLabel: mWrong.label,
    expectedNext: { active: true, after: "B ENDS", wave: "C", direction: "DOWN", label: "C DOWN after B (display only; no numbers until B ends)" },
    next: { status: "AFTER_B", label: "NEXT: C DOWN after B — not started; no numbers until B ends",
      rows: [{ wave: "C", mark: "C", direction: "DOWN", status: "NOT_STARTED", displayOnly: true, label: "C DOWN after B (display only)", levels: [] }], levels: [] },
    previousView: { stage: mc.stage, activeWave: mc.activeWave ?? null, direction: mc.direction ?? null, levels: (mc.levels ?? []).map(l => l.price), untilUtc: dec.fromUtc },
    supersedes: { stage: mc.stage }, ...pub, ...common };
  const sRulerLabel = `measured from ${f2(aE.price)} → ${f2(sa.price)}, ${f2(La)} pts, Submicro a (inside Micro B); projected from b ${f2(sb.price)}`;
  const sWrong = wrong(sb.price, "SUBMICRO_C_BELOW_START", "the c start = the b end");
  const sHigh = recordedHigh("submicro", "C", ts[3]);
  const submicro = { degree: "submicro", activeWave: "C", direction: "UP", stage: SUBMICRO_C_UP_IN_MICRO_B_1223_STAGE, status: "SUBMICRO_C_UP_DEVELOPING",
    headline: `SUBMICRO C UP — inside Micro B UP; from the b end ${f2(sb.price)}`,
    parentDegree: "micro", parentWave: "B", parentLabel: `MICRO B UP — from ${f2(aE.price)}`, parentConfirmed: false,
    aDownComplete: aComplete,
    waves: [{ wave: "A", mark: "A", direction: "UP", from: at(aE), to: at(sa), length: La, status: "COMPLETE" },
      { wave: "B", mark: "B", direction: "DOWN", from: at(sa), to: at(sb), length: Lb, status: "COMPLETE" },
      { wave: "C", mark: "C", direction: "UP", from: at(sb), to: null, status: "DEVELOPING" },
      { wave: "C", mark: "Micro C", degree: "micro", direction: "DOWN", from: null, to: null, status: "NEXT", label: "Micro C DOWN after Submicro C ends (no numbers)" }],
    ruler: { degree: "submicro", from: at(aE), to: at(sa), length: La, projectedFrom: at(sb), contract: rs.contract ?? null, label: sRulerLabel, ruleId: "WAVE_RULES_P3_INTRADAY_RULER" },
    rulerLabel: sRulerLabel, fibMethod: "SUBMICRO_C_EQUALS_A_FROM_B", fibSource: "engine22.microBSubmicroC1223",
    levelsLabel: `SUBMICRO C UP — a × ratio FROM b ${f2(sb.price)} — ${sRulerLabel}; 0.618 = heads-up box; a box past the Micro A start ${f2(aS.price)} = NOT ALLOWED (display only)`,
    levels: recorded("submicro", sLevels, ts[3]), ...(sHigh ? { highSoFar: sHigh } : {}),
    limit: { price: aS.price, label: `Micro A start ${f2(aS.price)} — the limit for this Micro B (P1); boxes past it are shown as NOT ALLOWED` },
    invalidation: sWrong, mustHold: sWrong, cWrongIf: sWrong, readerInvalidation: sWrong, killRule: sc.killRule,
    structuralReference: sb.price, structuralReferenceLabel: sWrong.label,
    expectedNext: { active: true, after: "C ENDS", wave: "C", degree: "micro", direction: "DOWN", label: "Micro C DOWN after Submicro C ends (display only; no numbers)" },
    next: { status: "AFTER_C", label: "NEXT: Micro C DOWN after Submicro C ends — no numbers until C ends",
      rows: [{ wave: "C", mark: "Micro C", degree: "micro", direction: "DOWN", status: "NOT_STARTED", displayOnly: true, label: "Micro C DOWN after Submicro C (display only)", levels: [] }], levels: [] },
    previousView: { stage: sc.stage, activeWave: sc.activeWave ?? null, direction: sc.direction ?? null, levels: (sc.levels ?? []).map(l => l.price), untilUtc: dec.fromUtc },
    supersedes: { stage: sc.stage }, ...pub, ...common };
  return { ...cards, micro, submicro };
}
export const SUBMICRO_C_1215_STAGE = "SUBMICRO_C_DOWN_BOT_COUNT_1215";
export const MICRO_DOWN_1215_STAGE = "MICRO_DROP_RUNNING_1215";
const SUBMICRO_C_1215_RATIOS = [0.618, 0.786, 1, 1.272, 1.382, 1.618];
export function applyMicroSubmicro1215V1(cards, card, dec, t) {
  if (!cards || !dec || !(t >= dec.fromMs)) return cards;
  const g = r => card?.[r];
  const ok = a => a && typeof a.price === "number" && Number.isFinite(a.price);
  const aH = g("submicro.s1215.a.high"), aL = g("submicro.s1215.a.low"), bH = g("submicro.s1215.b.high"), mH = g("micro.m1215.high"), mL = g("micro.m1215.low.so.far");
  if (![aH, aL, bH, mH].every(ok) || !(aH.price > bH.price && bH.price > aL.price)) return cards;
  const at = a => ({ price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null });
  const aLen = tick(aH.price - aL.price), B = bH.price;
  const off = { price: B, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(B)}`, ownerRemoved: true,
    removedFromUtc: cards.submicro?.killRule?.removedFromUtc ?? cards.minute?.killRule?.removedFromUtc ?? null,
    label: "Stop-new-trades line removed by the owner (12/14 15:03 AZ) — back when the owner sets it" };
  const cLow = ok(mL) ? mL.price : null;
  const levels = SUBMICRO_C_1215_RATIOS.map(r => { const price = tick(B - aLen * r);
    return { key: `submicroC1215.${r}`, ratio: r, label: `C ${r === 1 ? "1.000" : String(r)} x A ${f2(price)}`, price,
      status: cLow !== null && cLow <= price ? "TOUCHED" : "WATCH", levelType: "SUBMICRO_C_DOWN_TARGET", notWaveEnding: false }; });
  const wrong = { price: B, type: "CLOSE_ABOVE", timeframe: "10m", rule: `10m close above ${f2(B)}`, status: "WATCHING",
    label: `WRONG IF a 10m close above ${f2(B)} (Submicro B): count void, recount (alert; not a stop)` };
  const common = { researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false,
    ownerDecision: { id: dec.id, fromUtc: dec.fromUtc, quote: dec.quote, quoteAz: dec.quoteAz }, botCount: true };
  const submicro = { degree: "submicro", activeWave: "C", direction: "DOWN", stage: SUBMICRO_C_1215_STAGE, status: "SUBMICRO_C_DOWN",
    headline: `SUBMICRO — A ${f2(aH.price)} -> ${f2(aL.price)} (${f2(aLen)}), B ${f2(B)}, C DOWN now${cLow === null ? "" : ` (low so far ${f2(cLow)})`}; wrong above ${f2(B)}`,
    waves: [{ wave: "A", mark: "a", from: at(aH), to: at(aL), length: aLen, status: "COMPLETE" }, { wave: "B", mark: "b", from: at(aL), to: at(bH), status: "COMPLETE" },
      { wave: "C", mark: "c", from: at(bH), to: cLow === null ? null : at(mL), status: "DEVELOPING" }],
    levels, fibMethod: "C_DOWN_B_MINUS_A_TIMES_RATIO", invalidation: wrong, mustHold: wrong, cLowSoFar: cLow === null ? null : { ...at(mL), label: `C low so far ${f2(cLow)}` },
    structuralReference: B, structuralReferenceLabel: wrong.label, killRule: { ...off },
    expectedNext: { active: true, after: "C END (owner confirms)", label: "Watching the C boxes for the end; then the Micro C up" }, ...common };
  const micro = { degree: "micro", activeWave: "DOWN_LEG", direction: "DOWN", stage: MICRO_DOWN_1215_STAGE, status: "MICRO_DROP_RUNNING",
    headline: `MICRO — drop from ${f2(mH.price)} still running${cLow === null ? "" : `, low so far ${f2(cLow)}`}; C UP next once it ends (owner confirms); labels open`,
    waves: [{ wave: "DOWN", mark: "drop", from: at(mH), to: cLow === null ? null : at(mL), status: "DEVELOPING" }],
    levels: [], levelsNote: "Micro labels open (the 0-A-B flat broke the 1.618 limit); the Submicro C boxes show where the drop may end",
    lowSoFar: cLow === null ? null : { ...at(mL), label: `low so far ${f2(cLow)}` }, killRule: { ...off, type: "CLOSE_BELOW", price: mH.price, rule: "stop line off" },
    innerDegree: { degree: "submicro", label: `Submicro C down inside the drop (B ${f2(B)})` },
    expectedNext: { active: false, after: "DROP END (owner confirms)", label: "Micro C up after the drop ends" }, ...common };
  return { ...cards, micro, submicro };
}
// Owner 12/14 15:03 AZ: stop-new-trades line OFF (decision stop-line-off-20261214, from its effectiveFromUtc). Every card's killRule and the
// Minute stop-line must hold are marked ownerRemoved (prices kept for the record); the count gate reads them as OWNER_REMOVED (no kill, no
// stand-down) instead of a missing line. Display says so.
export function applyStopLineOff1214V1(cards, off, t) {
  if (!cards || !off || !(Number(t) >= off.fromMs) || (off.untilMs !== null && Number(t) >= off.untilMs)) return cards;
  const fromUtc = new Date(off.fromMs).toISOString();
  const tag = { ownerRemoved: true, removedFromUtc: fromUtc, removedQuote: off.quote, removedQuoteAz: off.quoteAz,
    removedLabel: "STOP-NEW-TRADES LINE REMOVED BY THE OWNER (12/14 15:03 AZ) — back when the owner sets it" };
  const out = { ...cards };
  for (const d of ["minor", "minute", "subminute", "micro", "submicro"]) {
    const c = cards[d];
    if (!c || typeof c !== "object") continue;
    const n = { ...c };
    if (c.killRule && typeof c.killRule === "object") n.killRule = { ...c.killRule, ...tag };
    if (c.kill && typeof c.kill === "object") n.kill = { ...c.kill, ...tag };
    if (c.mustHold && typeof c.mustHold === "object" && c.mustHold.stopsNewTrades === true)
      n.mustHold = { ...c.mustHold, ...tag, stopsNewTrades: false, label: `${tag.removedLabel} (was: ${c.mustHold.label ?? c.mustHold.rule ?? ""})` };
    if (d === "minute" && typeof c.structuralReference === "number") n.structuralReferenceLabel = `${tag.removedLabel}`;
    n.stopLineOff = { ...tag };
    out[d] = n;
  }
  return out;
}
export function buildOwnerNov29LowerDegreeResearchV1({ symbol = "ES", evaluationTimeMs = null, ownerAnchors = null } = {}) {
  // Owner decision in chat, 2026-11-29 13:54 AZ (20:54Z): Submicro W2 not done; Micro W1 = 6982.75 -> 7340.50.
  const effectiveAtUtc = "2026-11-29T20:54:00Z";
  const t = Number(evaluationTimeMs);
  if (String(symbol).toUpperCase() !== "ES" || !Number.isFinite(t) || t < Date.parse(effectiveAtUtc)) return null;
  const anchors = ownerAnchors ?? getOwnerAnchors();
  // Six-box card ladder: one switch time from the owner decision in the anchors file (Sentinel #765).
  const sixFrom = cardLadderSixBoxFromUtcV1(anchors);
  // Point in time: the anchors in force at the evaluation time (later owner decisions never show early).
  const card = typeof anchors.cardAnchorsAt === "function" ? anchors.cardAnchorsAt(t) : anchors.cardAnchors;
  // Micro: until 18:31Z the 11/29 count (W1 6982.75 -> 7340.50); from the owner degree mapping
  // (12/01 18:31Z) W1 6899 -> 7314.25, W2 6982.75, W3 UP; from the owner degree recount (12/03 22:44Z) ① 6982.75 -> 7340.50,
  // ② 7223.50, ③ 7438.25, ④ 7318.00 (point only) -> ⑤ UP end zone. Values come from cardAnchorsAt(t).
  const micro = withRetraceStandard(withW2Abc(withRecountW3(withW5InnerAnchors(withW4LowPointOnly(withW4Low(withW4BHigh(withW4FirstLow(withW3Complete(withDualFibMaps(withW2Complete(wave({
      degree: "micro", parent: { degree: "minor", wave: "W3" },
      low: point(card["micro.w1.low"]), high: point(card["micro.w1.high"]),
      source: card["micro.w1.low"].sourceId,
    }), card["micro.w2.low"], t), t), card["micro.w3.high"], t), card["micro.w4.first.low"], t), card["micro.w4.b.high"], t), card["micro.w4.low"], t), card["micro.w4.low"], t), card, t), t), card["micro.w2.a.low"], card["micro.w2.b.high"], t), t, sixFrom);
  // Submicro W1 7005.25 -> 7340.50 (owner notes 11/29); W2 7223.50 from 17:54Z, inside Micro W3 from 18:31Z.
  // A14: Submicro W3 high 7428.25 from 2026-12-02T00:00Z -> W4 DOWN developing.
  // A15: Submicro W4 first low 7380.50 from 2026-12-02T11:55Z -> dual scenario block on the W4 card.
  // A16: Submicro W4 wave B high 7438.25 from 2026-12-02T17:25Z -> owner scenario 1, expanded flat, C down.
  // W5 UP: Submicro W4 low 7376.00 from 2026-12-03T03:49Z (owner 12/02 20:49 / 21:57 AZ) -> W4 complete, W5 up;
  //        owner recount 7318.00 (DIAGONAL) from 2026-12-03T18:33Z.
  // Degree recount 12/03 22:44Z: Submicro (1) 7318.00 -> 7432.00, (2) 7394.25 inside Micro ⑤ -> (3) UP with the W2 extension only.
  const submicro = !card["submicro.w1.low"] || !card["submicro.w1.high"] ? null : withRetraceStandard(withSequence(withW2Abc(withRecountW3(withW5InnerAnchors(withW4LowPointOnly(withW4Low(withW4BHigh(withW4FirstLow(withW3Complete(withDualFibMaps(withW2Complete(wave({
      degree: "submicro", parent: { degree: "micro", wave: "W2" },
      low: point(card["submicro.w1.low"]), high: point(card["submicro.w1.high"]),
      source: card["submicro.w1.low"].sourceId,
    }), card["submicro.w2.low"], t), t), card["submicro.w3.high"], t), card["submicro.w4.first.low"], t), card["submicro.w4.b.high"], t), card["submicro.w4.low"], t), card["submicro.w4.low"], t), card, t), t), card["submicro.w2.a.low"], card["submicro.w2.b.high"], t), card["submicro.sequence.origin"], t), t, sixFrom);
  // Degree recount 12/03 22:44Z: Minute (iii) / Minor 1 cards and the cross-degree links (Submicro levels vs the Micro ⑤ cap;
  // Micro ⑤ end zone bounded by the Submicro (3) 1.000). Before 22:44Z nothing here is added (byte-identical).
  // Owner recount 12/06 (from 21:01Z): Minute (iv) / Micro ①-⑤ complete / Submicro = (iv) C targets. Before: unchanged.
  const r1207b = buildMinuteW2Recount1207V1({ card, t });
  // Owner 12/08 06:12 AZ (from 13:12Z): Minute (iii) UP candidate + Submicro 1 / 2 cards on top of the 12/07 cards.
  // Owner 12/11 06:05 AZ (from 13:05Z): Submicro P14 A-B-C after the Minute (ii) low; Minute (ii) end CANDIDATE = A.
  const p14 = r1207b && buildP14Abc1211V1({ card, t, base: r1207b, sixFrom });
  // Owner 12/11 10:27-10:29 AZ (from the switch in the anchors file): Submicro red (A) a-b-c, red (B) down now; Minute inside text only.
  const redB = p14 && buildSubmicroRedAAbc1211V1({ card, t, base: p14, fromUtc: submicroRedAAbcFromUtcV1(anchors) });
  // Owner 12/14 10:07-10:42 AZ (from the switch in the anchors file): Micro (A)/(B) + Submicro c down inside Micro (B).
  const m1214 = redB && buildMicroAbSubmicroC1214V1({ card, t, base: redB, fromUtc: microAb1214FromUtcV1(anchors) });
  const r1207 = (p14 && (m1214 || redB || p14)) || (r1207b && buildMinuteIiiSubmicro2Cards1208V1({ card, t, base: r1207b })) || r1207b;
  const r1206 = r1207 ? null : buildMinuteW4Recount1206V1({ card, t });
  const recount0 = r1207 ? { ...r1207, t } : r1206 ? { ...r1206, t } : t >= Date.parse(RECOUNT_UTC) ? linkRecountDegrees({ micro, submicro, card, t,
    builtAt: typeof anchors.cardAnchorsAt === "function" ? anchors.cardAnchorsAt(Date.parse(RECOUNT_UTC)) : null }) : null;
  // Owner 12/14 15:03 AZ: stop-new-trades line OFF from the decision time (point in time).
  const recount1 = recount0 ? applyStopLineOff1214V1(recount0, stopLineOff1214FromUtcV1(anchors), t) : null;
  // Owner 12/15 13:16 AZ: Minute (i) from the Primary 4 low, (ii) not done (point in time).
  const recount2 = recount1 ? applyMinuteIi1215V1(recount1, card, minuteIi1215FromUtcV1(anchors), t) : null;
  // Owner 12/15 14:59 AZ: Micro / Submicro = the bot count (point in time).
  const recount3 = recount2 ? applyMicroSubmicro1215V1(recount2, card, microSubmicro1215FromUtcV1(anchors), t) : null;
  // Owner 12/15 16:08 AZ: Submicro = the owner's blue (A)-(B)-(C), (C) end 6957.50 (point in time).
  const recount4 = recount3 ? applySubmicroOwner1215bV1(recount3, card, submicroOwner1215bFromUtcV1(anchors), t) : null;
  // Owner 12/16 06:17 AZ: Micro = the owner's red (A)-(B)-(C), (C) end 6922.25 (point in time).
  const recount5 = recount4 ? applyMicroOwner1216V1(recount4, card, microOwner1216FromUtcV1(anchors), t) : null;
  // Owner 12/16 08:25 AZ: Primary 4 end candidate 6922.25 -> Minor / Minute up, Submicro first leg (point in time).
  const recount6 = recount5 ? applyP4End1216V1(recount5, p4End1216FromUtcV1(anchors), t) : null;
  // Owner 12/16 ~12:20 AZ: Submicro (1)-(2)-(3) UP count with the W3 fibs replaces the bot-read first-leg Submicro (point in time).
  const recount7 = recount6 ? applySubmicro123Owner1216V1(recount6, card, submicro123Owner1216FromUtcV1(anchors), t) : null;
  // Owner 12/17 17:45-18:03 AZ: Minute (i) complete -> (ii) DOWN boxes; Submicro A DOWN from the (i) end; Micro blank (point in time).
  const recount8 = recount7 ? applyMinuteIiSubmicroA1217V1(recount7, card, minuteIiSubmicroA1217FromUtcV1(anchors), t) : null;
  // Owner 12/18 ~11:00 AZ: Submicro W1-W5 UP, W5 end CANDIDATE 7383.75 ESH7 with the W5 boxes (Submicro only; point in time).
  const recount9 = recount8 ? applySubmicroW5Up1218V1(recount8, card, submicroW5Up1218FromUtcV1(anchors), t) : null;
  // Owner 12/18 12:03-12:04 AZ: Minute (i) 6922.25 -> 7383.75 ESH7 (end CANDIDATE), (ii) DOWN six boxes (Minute only; point in time).
  const recount10 = recount9 ? applyMinuteIi1218V1(recount9, card, minuteIi1218FromUtcV1(anchors), t) : null;
  // Owner 12/19 13:13-13:14 AZ: Minute (i) UP developing, its end tied to the Submicro W5 end; (i) wave (5) boxes (point in time).
  const recount11 = recount10 ? applyMinuteITied1219V1(recount10, card, minuteITied1219FromUtcV1(anchors), t) : null;
  // Owner 12/22 ~07:05-07:10 AZ: Submicro W5 complete -> Submicro a DOWN + Micro A DOWN boxes (Submicro and Micro only; point in time).
  const recount12 = recount11 ? applySubmicroMicroADown1222V1(recount11, card, submicroADown1222FromUtcV1(anchors), t) : null;
  // Owner 12/22 09:53 AZ (two-lane rule sheet "Fix first"): Minute (i) COMPLETE at the Submicro W5 end + (ii) DOWN six boxes; Submicro A six boxes.
  const recount13 = recount12 ? applyMinuteIEndSubmicroSix1222V1(recount12, card, minuteIEndSubmicroSix1222FromUtcV1(anchors), t) : null;
  // Owner 12/22 10:54 AZ (WAVE_RULES P3 Intraday ruler): Micro A boxes on the Micro's own swing (Submicro 1-5), not the Minute (i).
  const recount14 = recount13 ? applyMicroIntradayRuler1222V1(recount13, card, microIntradayRuler1222FromUtcV1(anchors), t) : null;
  // Owner 12/22 14:32-14:54 AZ: Micro A complete -> Micro B UP six boxes; Submicro A complete -> Submicro A-B-C up inside Micro B, C running.
  const recount15 = recount14 ? applyMicroBSubmicroAbc1222V1(recount14, card, microBSubmicroAbc1222FromUtcV1(anchors), t) : null;
  // Owner 12/22 19:29 AZ ("Yes to both"): Micro B complete -> Micro C DOWN (C = A x ratio from B); Submicro A DOWN inside Micro C.
  const recount16 = recount15 ? applyMicroCSubmicroA1222V1(recount15, card, microCSubmicroA1222FromUtcV1(anchors), t) : null;
  // Owner 12/23 07:59 AZ ("Yes, you are correct. Price ran to 7413..."): Micro B UP still running from 7344.25; Submicro C UP from 7353.75.
  const recount17 = recount16 ? applyMicroBSubmicroC1223V1(recount16, card, microBSubmicroC1223FromUtcV1(anchors), t) : null;
  // Owner 12/24 09:43 AZ ("Make that line 7510 ..."): Minute (ii) / Micro B count wrong only on a 10m close above 7510.00 ESH7.
  const recount18 = recount17 ? applyCountLine7510_1224V1(recount17, countLine7510_1224FromUtcV1(anchors), t) : null;
  // Owner 12/27 11:28-12:00 AZ ("perfect now u can update submicro and micro" / "Yes go ahead"): Minute W3 UP (blue), Micro W3 UP (black),
  // Submicro W3 UP (Manager's pick B, 14:45); replaces the Minute (ii) / Micro B / Submicro C cards and ends the 7510 line.
  const recount19 = recount18 ? applyMinute3Micro3Submicro5_1227V1(recount18, card, minute3Micro3Submicro5_1227FromUtcV1(anchors), t) : null;
  // Owner 12/29 09:34 AZ ("we need this abc down in submicro now"): Submicro a-b-c DOWN, C running (Brian's count); Micro W4 DOWN from
  // 7499.75 (the Manager's addition). Minute W3 UP unchanged.
  const recount = recount19 ? applySubmicroCMicroW4_1229V1(recount19, card, submicroCMicroW4_1229FromUtcV1(anchors), t) : null;
  return {
    schema: OWNER_NOV29_LOWER_DEGREE_SCHEMA,
    publicationType: "OWNER_WORKING_RESEARCH_ONLY",
    effectiveAtUtc, pointInTimeSourceVerified: false, priceBasisVerified: false,
    convention: "WICK_EXTREMES_ALL_DEGREES",
    anchorSource: anchors.source, anchorSourceErrors: anchors.errors,
    micro: recount ? recount.micro : micro,
    submicro: recount ? recount.submicro : submicro,
    ...(recount?.minute ? { minute: recount.minute } : {}),
    ...(recount?.minor ? { minor: recount.minor } : {}),
    // Owner 12/08 15:03 AZ (from 22:03Z): the Subminute card. subminuteExpected = the owner count has a Subminute degree in force (the
    // count gate reads a missing card then as UNKNOWN, never as "not live").
    ...(recount?.subminuteExpected ? { subminute: recount.subminute ?? null, subminuteExpected: true } : {}),
    // Owner 12/09 (from 17:51Z): the Subminute (0) card (no owner count, not live); the count gate reads it as NOT_LIVE.
    ...(!recount?.subminuteExpected && recount?.subminute ? { subminute: recount.subminute } : {}),
    noExecution: true, noPermissionCreated: true, noWaveTransition: true, engine6ApprovalUnchanged: true,
  };
}
export default buildOwnerNov29LowerDegreeResearchV1;
