// Engine 22 A18 (owner rule 2026-12-02, docs/engine22/WAVE_RULES.md section 3): EVERY CORRECTIVE LEG
// SUBDIVIDES. Generic for every degree and for the W2 / W4 corrections, all three legs A, B and C.
//   - Each leg has an inner a-b-c. A partway counter-move is that leg's inner b, never the next leg.
//   - Inner c targets of a leg = inner b +/- inner a length x 1.0 / 1.272 / 1.618 (0.25 rounding), with the
//     clusters (within 3.00 pts) against the bigger-leg targets.
//   - C's inner b beyond the B extreme (above the B high in a down correction) = inner count invalid.
//   - A leg is complete only when its inner pattern is done; the whole correction also needs C >= 1.0 x A.
//   - No "leg complete" / "W2/W4 complete" proposal while that is not met (correctionEndGateV1).
// Point in time: CLOSED 10m bars only, wick extremes, nothing after the evaluation time. Pure: no I/O,
// never throws (callers wrap it). Research only: noExecution, noPermissionCreated.
//
// Inner swings (engine method, labelled; not owner values): a zigzag on closed 10m wicks from the leg
// start. A swing point is confirmed when price reverses from it by at least
//   max(0.382 x the swing that ends at it, minSwing),  minSwing = 0.236 x reference length (0.25 rounding),
// reference length = A length once A is known, else 0.236 x the parent impulse (W3 for W4, W1 for W2).
// A bar that makes a new extreme is never used for a reversal in the same bar (intrabar order unknown:
// no early calls). Inner a = first confirmed swing in the leg direction. Inner b = the most counter-
// extreme swing after it until a swing in the leg direction passes inner a (that swing is inner c).
// The leg is complete (COMPLETE_PENDING_OWNER) when inner c is beyond inner a and is itself confirmed.
import fs from "node:fs";
import path from "node:path";
import {parseOwnerAnchorAzTimeV1} from "../anchors/readOwnerAnchorsV1.js";
import {buildMicroW2W3TransitionFibs} from "../microV2/buildMicroW2W3TransitionFibs.js";

export const INNER_LEGS_SCHEMA = "engine22.correctionInnerLegs.v1";
// Published on the cards from this time on (earlier evaluations unchanged, byte-identical).
export const A18_INNER_LEGS_FROM_UTC = "2026-12-03T00:00:00Z";
export const INNER_C_RATIOS = Object.freeze([1, 1.272, 1.618]);
export const BIG_C_RATIOS = Object.freeze([1, 1.272, 1.618, 2]);
export const CLUSTER_POINTS = 3;
export const INNER_REVERSAL_RATIO = 0.382;
export const MIN_SWING_RATIO = 0.236;
export const C_MIN_RATIO_OF_A = 1;
export const REVERSAL_SWING_STRENGTH = 2;
export const LEG_STATUS = Object.freeze({
  NOT_STARTED: "NOT_STARTED", DEVELOPING: "DEVELOPING", INNER_C_IN_PROGRESS: "INNER_C_IN_PROGRESS",
  COMPLETE_PENDING_OWNER: "COMPLETE_PENDING_OWNER", COMPLETE_OWNER_MARKED: "COMPLETE_OWNER_MARKED",
});
export const CORRECTION_END_STATUS = Object.freeze({BLOCKED: "BLOCKED", NOT_MET: "NOT_MET", PROPOSED: "PROPOSED_NEEDS_OWNER_CONFIRM"});
export const RULE_TEXT = "Every corrective leg subdivides (owner 2026-12-02): a counter-move inside a leg is that leg's inner b, not the next leg; a leg is complete only when its inner pattern is done; the whole correction also needs C >= 1.0 x A.";

const BAR_MS = 600000;
const AZ_OFFSET_MS = 7 * 3600000;
const tick = x => Math.round(x / 0.25) * 0.25;
const iso = ms => new Date(ms).toISOString();
const azTime = ms => new Date(ms - AZ_OFFSET_MS).toISOString().slice(11, 16);
const azDate = ms => new Date(ms - AZ_OFFSET_MS).toISOString().slice(0, 10);
const fin = x => typeof x === "number" && Number.isFinite(x);
const f2 = x => x.toFixed(2);
const barStart = ms => Math.floor(ms / BAR_MS) * BAR_MS;
const beyond = (a, b, dir) => (dir > 0 ? a > b : a < b);

function barTimeMs(bar) {
  const raw = bar?.time ?? bar?.timestamp ?? bar?.t;
  const parsed = typeof raw === "string" && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
  return Number.isFinite(parsed) ? (parsed < 1e11 ? parsed * 1000 : parsed) : NaN;
}
// Closed 10m bars at `now`, sorted, de-duplicated by start time.
export function closedTenMinuteBars(bars, now) {
  const seen = new Set();
  return (Array.isArray(bars) ? bars : [])
    .map(b => ({t: barTimeMs(b), h: Number(b?.high ?? b?.h), l: Number(b?.low ?? b?.l), c: Number(b?.close ?? b?.c)}))
    .filter(b => Number.isFinite(b.t) && [b.h, b.l, b.c].every(Number.isFinite) && b.l <= b.h && b.t + BAR_MS <= now)
    .sort((a, b) => a.t - b.t)
    .filter(b => (seen.has(b.t) ? false : (seen.add(b.t), true)));
}

// Zigzag state machine from the leg start (resumable: the state after any closed bar is a checkpoint).
// state = {pts (confirmed swings), cand (developing extreme), look (direction looked for), last (price of
// the last confirmed point), breach (first bar beyond the leg start), ext (extreme so far), barMs (last bar)}.
const initState = (dir, startPrice) => ({pts: [], cand: null, look: dir, last: startPrice, breach: null, ext: null, barMs: null});
function stepState(st, b, dir, startPrice, minSwing) {
  st.barMs = b.t;
  if (!st.breach && (dir < 0 ? b.h > startPrice : b.l < startPrice)) st.breach = {t: b.t, price: dir < 0 ? b.h : b.l};
  const x = dir > 0 ? b.h : b.l;
  if (!st.ext || beyond(x, st.ext.price, dir)) st.ext = {price: x, t: b.t};
  const ext = st.look > 0 ? b.h : b.l;
  if (!st.cand || beyond(ext, st.cand.price, st.look)) { st.cand = {price: ext, t: b.t}; return; }
  const len = Math.abs(st.cand.price - st.last);
  const rev = st.look > 0 ? st.cand.price - b.l : b.h - st.cand.price;
  if (len >= minSwing && rev >= Math.max(INNER_REVERSAL_RATIO * len, minSwing)) {
    st.pts.push({...st.cand, dir: st.look, confirmedAtMs: b.t + BAR_MS});
    st.last = st.cand.price;
    st.look = -st.look;
    st.cand = {price: st.look > 0 ? b.h : b.l, t: b.t};
  }
}
const cloneState = st => JSON.parse(JSON.stringify(st));
// Checkpoints are written on 30-minute bar boundaries (and for the last closed bar of the run).
const CHECKPOINT_EVERY_MS = 1800000;
export const LEG_STORE_SCHEMA = "engine22.innerLegsStore.v1";
export const LEG_STORE_MAX_CHECKPOINTS = 400;
// The key names the leg exactly: start, owner end (or "open") and minSwing. A leg that was open and is
// later ended by the owner gets a new key (its open checkpoints may run past the end bar).
export const legStoreKey = ({degree, wave, leg, dir, start, end = null, minSwing}) =>
  [degree ?? "", wave ?? "", leg, dir, f2(start.price), iso(barStart(start.ms)), end ? `${f2(end.price)}@${iso(barStart(end.ms))}` : "open", f2(minSwing)].join("|");
const validCheckpoint = c => c && typeof c === "object" && Number.isFinite(c.barMs) && Array.isArray(c.pts) && Number.isFinite(c.look) && Number.isFinite(c.last);

const pointOut = (p, confirmed) => p ? {price: p.price, barStartUtc: iso(p.t), dateAz: azDate(p.t), timeAz: azTime(p.t),
  confirmed, ...(confirmed && fin(p.confirmedAtMs) ? {confirmedAtUtc: iso(p.confirmedAtMs)} : {})} : null;
const mostCounter = (list, dir) => list.reduce((m, p) => (!m || beyond(p.price, m.price, -dir) ? p : m), null);

// One leg. start/end: {price, ms}; end = null while the leg develops. bigger: [{label, price}].
// store (optional): {checkpoints: {<key>: [checkpoint...]}} read from disk; `updates` receives new
// checkpoints (closed bars only). When the bars no longer reach the leg start, the leg resumes from the
// latest checkpoint at or before the evaluation (point in time) that the bars continue without a gap.
export function analyzeLegInnerV1({leg, dir, start, end = null, bars = [], minSwing, bigger = [], legName = leg,
  now = Infinity, store = null, updates = null, degree = null, wave = null} = {}) {
  const base = {leg, direction: dir > 0 ? "UP" : "DOWN",
    start: {price: start.price, barStartUtc: iso(barStart(start.ms)), dateAz: azDate(start.ms), timeAz: azTime(start.ms)},
    end: end ? {price: end.price, barStartUtc: iso(barStart(end.ms)), dateAz: azDate(end.ms), timeAz: azTime(end.ms), ownerMarked: true} : null};
  const key = legStoreKey({degree, wave, leg, dir, start, end, minSwing});
  const run = runInnerZigzagV1({key, dir, start, end, bars, minSwing, now, store, updates});
  if (!run) {
    return {...base, status: end ? LEG_STATUS.COMPLETE_OWNER_MARKED : LEG_STATUS.DEVELOPING, coverage: "INCOMPLETE",
      coverageNote: "Closed 10m bars in the snapshot do not reach back to the leg start and no stored checkpoint continues them: inner pattern not read (fail closed).",
      innerCountValid: null, innerPatternComplete: false, inner: null};
  }
  const {st, coverage} = run;
  const breach = st.breach;
  const sw = st.pts, cand = st.cand ? {...st.cand, dir: st.look} : null;
  const innerA = sw[0] ?? null;
  let innerB = null, innerC = null, bConfirmed = false, cConfirmed = false, aPoint = innerA, aConfirmed = Boolean(innerA);
  if (!innerA) {
    aPoint = cand && cand.dir === dir ? cand : null;
  } else {
    const k = sw.findIndex((p, i) => i >= 2 && i % 2 === 0 && beyond(p.price, innerA.price, dir));
    const counters = sw.filter((p, i) => i % 2 === 1 && (k < 0 || i < k));
    if (k >= 0) {
      innerB = mostCounter(counters, dir); bConfirmed = true; innerC = sw[k]; cConfirmed = true;
    } else if (st.look === dir) {
      innerB = mostCounter(counters, dir); bConfirmed = true;
      if (cand && beyond(cand.price, innerA.price, dir)) innerC = cand;
    } else {
      const withCand = cand ? [...counters, cand] : counters;
      innerB = mostCounter(withCand, dir);
      bConfirmed = innerB !== cand;
    }
  }
  // Owner-marked end: the final extreme is the end of the leg (inner c when beyond inner a).
  if (end && innerA && innerB && !innerC && cand && cand.dir === dir && beyond(cand.price, innerA.price, dir)) innerC = cand;
  const innerPatternComplete = Boolean(innerA && innerB && innerC && (cConfirmed || end));
  const innerCountValid = !breach;
  let status;
  if (end) status = LEG_STATUS.COMPLETE_OWNER_MARKED;
  else if (!innerCountValid) status = LEG_STATUS.DEVELOPING;
  else if (innerPatternComplete) status = LEG_STATUS.COMPLETE_PENDING_OWNER;
  else if (innerA && innerB && bConfirmed) status = LEG_STATUS.INNER_C_IN_PROGRESS;
  else status = LEG_STATUS.DEVELOPING;
  // Inner c targets from inner b (provisional while inner b still develops).
  const aLen = aPoint ? tick(Math.abs(aPoint.price - start.price)) : null;
  const targets = innerB && aConfirmed && aLen > 0
    ? INNER_C_RATIOS.map(r => ({key: "ic" + String(Math.round(r * 1000)).padStart(4, "0"), ratio: r, label: r.toFixed(3),
      price: tick(innerB.price + dir * aLen * r), provisional: !bConfirmed, levelType: `${legName}_INNER_C_FROM_INNER_B`}))
    : [];
  const clusters = [];
  for (const t of targets) for (const g of bigger) {
    if (!fin(g?.price)) continue;
    const d = Math.abs(t.price - g.price);
    if (d <= CLUSTER_POINTS + 1e-9) clusters.push({innerC: {label: t.label, price: t.price}, bigger: {label: g.label ?? null, price: g.price}, distance: tick(d)});
  }
  const phase = !aConfirmed ? "INNER_A_DEVELOPING" : !bConfirmed ? "INNER_B_DEVELOPING" : innerC ? (cConfirmed || end ? "INNER_C_DONE" : "INNER_C_BEYOND_INNER_A") : "INNER_C_STARTED";
  const extreme = st.ext;
  return {
    // Which checkpoint was used is not published: the view must not depend on when the store was written.
    ...base, status, phase, coverage, minSwing,
    innerCountValid, ...(breach ? {innerCountInvalidReason: legName === "C" ? (dir < 0 ? "C_INNER_B_ABOVE_B_HIGH" : "C_INNER_B_BELOW_B_LOW") : "INNER_B_BEYOND_LEG_START",
      innerCountInvalidAt: {barStartUtc: iso(breach.t), price: breach.price}} : {}),
    innerPatternComplete,
    inner: {
      a: aPoint ? {...pointOut(aPoint, aConfirmed), length: aLen} : null,
      b: innerB ? pointOut(innerB, bConfirmed) : null,
      c: innerC ? pointOut(innerC, cConfirmed) : null,
      cTargets: targets, clusters,
      fibMethod: "INNER_B_PLUS_OR_MINUS_INNER_A_LENGTH_TIMES_RATIO",
    },
    extremeSoFar: extreme ? {price: extreme.price, barStartUtc: iso(extreme.t)} : null,
    storeKey: key,
  };
}

// Runs the zigzag state machine over closed bars from the leg start (or resumes from the latest stored checkpoint
// the bars continue without a gap), writing new checkpoints to `updates[key]`. Returns {st, coverage} or null when
// the bars do not reach the start and no checkpoint continues them (fail closed). Shared by the corrective legs
// (A18) and the impulse inner waves (W5 UP).
function runInnerZigzagV1({key, dir, start, end = null, bars, minSwing, now, store, updates, breachPrice = start.price}) {
  const startBar = barStart(start.ms), endBar = end ? barStart(end.ms) : Infinity;
  const stored = (Array.isArray(store?.[key]) ? store[key] : []).filter(validCheckpoint);
  let st = null, coverage = "FULL";
  const covered = bars.some(b => b.t <= startBar);
  if (covered) {
    st = initState(dir, start.price);
  } else {
    // Latest checkpoint visible at `now` (its bar closed) that the window continues without a gap.
    const oldest = bars.length ? bars[0].t : Infinity;
    // An owner-ended leg can also resume from its final checkpoint (written by a run that saw past the end).
    const cp = stored.filter(c => c.barMs + BAR_MS <= now && c.barMs <= endBar && (oldest <= c.barMs + BAR_MS || (c.final === true && oldest > endBar)))
      .sort((x, y) => y.barMs - x.barMs)[0] ?? null;
    if (cp) { st = cloneState(cp); delete st.final; coverage = "STORE_RESUMED"; }
  }
  if (!st) return null;
  const fromMs = st.barMs ?? startBar;
  const newCps = [];
  for (const b of bars) {
    if (!(b.t > fromMs && b.t > startBar && b.t <= endBar)) continue;
    stepState(st, b, dir, breachPrice, minSwing);
    if (b.t % CHECKPOINT_EVERY_MS === 0) newCps.push(cloneState(st));
  }
  if (st.barMs !== null && !newCps.some(c => c.barMs === st.barMs)) newCps.push(cloneState(st));
  // Final: an owner-ended leg whose run saw a closed bar after the end bar (the state cannot change any more).
  if (end && covered && bars.some(b => b.t > endBar)) for (const c of newCps) if (c.barMs === st.barMs) c.final = true;
  if (updates) {
    const have = new Set(stored.map(c => c.barMs));
    const add = newCps.filter(c => !have.has(c.barMs));
    if (add.length) updates[key] = add;
  }
  return {st, coverage};
}
const lvlList = (levels, prefix) => (Array.isArray(levels) ? levels : []).filter(l => fin(l?.price)).map(l => ({label: `${prefix} ${l.label ?? ""}`.trim(), price: l.price}));
const ptMs = p => { const x = parseOwnerAnchorAzTimeV1(p?.dateAz, p?.timeAz); return x.timeValid ? x.ms : null; };

// Correction context from a Micro/Submicro card (generic W4 and W2; down corrections in an up trend
// and the mirror). Returns null when the card is not a developing W2/W4 correction.
export function correctionContextFromCardV1(card) {
  if (!card || typeof card !== "object") return null;
  const direction = card.direction === "UP" ? "UP" : card.direction === "DOWN" ? "DOWN" : null;
  if (!direction) return null;
  if (card.stage === "W4_DOWN_DEVELOPING" && card.w3High && fin(card.w3High.price)) {
    const s1 = card.scenarios?.w4AbcBuilding ?? null;
    const aEnd = card.w4FirstLow && fin(card.w4FirstLow.price) ? {price: card.w4FirstLow.price, ms: ptMs(card.w4FirstLow)} : null;
    const bEnd = card.w4BHigh && fin(card.w4BHigh.price) ? {price: card.w4BHigh.price, ms: ptMs(card.w4BHigh)} : null;
    return {
      degree: card.degree ?? null, wave: "W4", direction,
      aStart: {price: card.w3High.price, ms: ptMs(card.w3High)}, aEnd, bEnd,
      parentLength: card.w3?.length ?? null,
      labelAssumption: card.scenarios?.labelStatus === "DUAL_SCENARIO_OWNER_TO_DECIDE" ? "SCENARIO_1_W4_ABC (first low = A)" : null,
      bigger: {
        A: lvlList(card.levels, "W4"),
        B: [...lvlList(s1?.bUpLevels, "B"), ...(fin(s1?.bCeiling?.price) ? [{label: "B limit", price: s1.bCeiling.price}] : [])],
        C: lvlList(s1?.cTargets?.levels, "C"),
      },
    };
  }
  if (card.stage === "W2_DOWN_DEVELOPING_NOT_COMPLETE" && card.w1?.high && fin(card.w1.high.price)) {
    return {degree: card.degree ?? null, wave: "W2", direction, aStart: {price: card.w1.high.price, ms: ptMs(card.w1.high)},
      aEnd: null, bEnd: null, parentLength: card.w1?.length ?? null, labelAssumption: null,
      bigger: {A: lvlList(card.levels, "W2"), B: [], C: []}};
  }
  return null;
}

const notStarted = leg => ({leg, status: LEG_STATUS.NOT_STARTED, inner: null});
// All three legs of the active correction.
export function buildCorrectionInnerLegsV1({context = null, bars10m = [], evaluationTimeMs = null, store = null, updates = null} = {}) {
  if (!context || !fin(context.aStart?.price) || !fin(context.aStart?.ms)) return null;
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  const corr = context.direction === "UP" ? 1 : -1;
  const bars = closedTenMinuteBars(bars10m, now);
  const aEnd = context.aEnd && fin(context.aEnd.price) && fin(context.aEnd.ms) && context.aEnd.ms <= now ? context.aEnd : null;
  const bEnd = aEnd && context.bEnd && fin(context.bEnd.price) && fin(context.bEnd.ms) && context.bEnd.ms <= now ? context.bEnd : null;
  const aLen = aEnd ? tick(Math.abs(context.aStart.price - aEnd.price)) : null;
  const ref = aLen ?? (fin(context.parentLength) && context.parentLength > 0 ? tick(MIN_SWING_RATIO * context.parentLength) : null);
  if (!(ref > 0)) return null;
  const minSwing = Math.max(0.25, tick(MIN_SWING_RATIO * ref));
  const bigC = bEnd ? (context.bigger?.C?.length ? context.bigger.C
    : BIG_C_RATIOS.map(r => ({label: `C ${r.toFixed(3)}`, price: tick(bEnd.price + corr * aLen * r)}))) : [];
  const common = {bars, minSwing, now, store, updates, degree: context.degree, wave: context.wave};
  const A = analyzeLegInnerV1({...common, leg: "A", dir: corr, start: context.aStart, end: aEnd, bigger: context.bigger?.A ?? []});
  const B = aEnd ? analyzeLegInnerV1({...common, leg: "B", dir: -corr, start: aEnd, end: bEnd, bigger: context.bigger?.B ?? []}) : notStarted("B");
  const C = bEnd ? analyzeLegInnerV1({...common, leg: "C", dir: corr, start: bEnd, end: null, bigger: bigC}) : notStarted("C");
  if (bEnd) {
    const c1 = tick(bEnd.price + corr * aLen * C_MIN_RATIO_OF_A);
    const ext = C.extremeSoFar?.price ?? null;
    C.vsA = {aLength: aLen, cMinimum: {ratio: C_MIN_RATIO_OF_A, price: c1}, cLengthSoFar: fin(ext) ? tick(Math.abs(bEnd.price - ext)) : 0,
      reached: fin(ext) && !beyond(c1, ext, corr), rule: `C must reach about 1.0 x A (${f2(c1)}) for the correction to be complete`};
    C.biggerTargets = bigC;
  }
  const activeLeg = bEnd ? "C" : aEnd ? "B" : "A";
  for (const L of [A, B, C]) if (L.status === LEG_STATUS.COMPLETE_PENDING_OWNER && L.leg !== "C") {
    L.completeProposal = {status: CORRECTION_END_STATUS.PROPOSED, label: `${context.wave} LEG ${L.leg} COMPLETE PROPOSED ${f2(L.inner.c.price)} — inner a-b-c done (needs owner confirm)`};
  }
  return {
    schema: INNER_LEGS_SCHEMA, degree: context.degree, wave: context.wave, direction: context.direction, activeLeg,
    ...(context.labelAssumption ? {labelAssumption: context.labelAssumption} : {}),
    aLength: aLen, minSwing, evaluatedAt: iso(now), rule: RULE_TEXT,
    A, B, C,
    noExecution: true, noPermissionCreated: true, notProbabilities: true,
  };
}

// Gate for any "leg complete" / "W2/W4 complete" proposal (A14 auto-proposal path).
export function legCompleteAllowedV1(leg) {
  return Boolean(leg && leg.innerCountValid === true && leg.innerPatternComplete === true &&
    (leg.status === LEG_STATUS.COMPLETE_PENDING_OWNER || leg.status === LEG_STATUS.COMPLETE_OWNER_MARKED));
}
export function correctionEndGateV1(legs) {
  const reasons = [];
  if (!legs) return {allowed: false, reasons: ["LEGS_UNAVAILABLE"]};
  if (legs.activeLeg !== "C") reasons.push("C_LEG_NOT_STARTED");
  for (const k of ["A", "B"]) {
    const L = legs[k];
    if (!(L?.status === LEG_STATUS.COMPLETE_OWNER_MARKED || legCompleteAllowedV1(L))) reasons.push(`${k}_INNER_PATTERN_INCOMPLETE`);
  }
  const C = legs.C;
  if (legs.activeLeg === "C") {
    if (C.coverage !== "FULL" && C.coverage !== "STORE_RESUMED") reasons.push("BARS_DO_NOT_COVER_C");
    if (C.innerCountValid === false) reasons.push(C.innerCountInvalidReason ?? "C_INNER_COUNT_INVALID");
    if (!legCompleteAllowedV1(C)) reasons.push("C_INNER_PATTERN_INCOMPLETE");
    if (!C.vsA?.reached) reasons.push("C_SHORTER_THAN_1_0_A");
  }
  return {allowed: reasons.length === 0, reasons};
}

const isSwingLow = (b, j, k) => j - k >= 0 && j + k < b.length && b.slice(j - k, j).every(x => x.l > b[j].l) && b.slice(j + 1, j + k + 1).every(x => x.l >= b[j].l);
const isSwingHigh = (b, j, k) => j - k >= 0 && j + k < b.length && b.slice(j - k, j).every(x => x.h < b[j].h) && b.slice(j + 1, j + k + 1).every(x => x.h <= b[j].h);
// The plain reversal test that, alone, would call the correction over (mirror of the W3-end test (b)):
// after the correction extreme X since the active down-leg start, a 10m close back through the latest
// confirmed counter swing after X, then a confirmed swing that holds (higher low in a down correction).
// It never proposes on its own: the proposal needs correctionEndGateV1 too.
export function evaluateCorrectionReversalTestV1({context = null, legs = null, bars10m = [], evaluationTimeMs = null, swingStrength = REVERSAL_SWING_STRENGTH} = {}) {
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  if (!context || !legs) return {status: "NOT_APPLICABLE"};
  const corr = context.direction === "UP" ? 1 : -1;
  const from = legs.activeLeg === "C" ? context.bEnd : context.aStart;
  if (!fin(from?.ms)) return {status: "UNAVAILABLE", reason: "LEG_START_TIME_MISSING"};
  const b = closedTenMinuteBars(bars10m, now).filter(x => x.t > barStart(from.ms));
  if (!b.length) return {status: "NOT_MET", reason: "NO_CLOSED_BARS"};
  let xi = 0;
  for (let i = 1; i < b.length; i++) if (beyond(corr < 0 ? b[i].l : b[i].h, corr < 0 ? b[xi].l : b[xi].h, corr)) xi = i;
  const X = b[xi], xPrice = corr < 0 ? X.l : X.h, k = swingStrength;
  const counterSwing = j => (corr < 0 ? isSwingHigh(b, j, k) : isSwingLow(b, j, k));
  const holdSwing = j => (corr < 0 ? isSwingLow(b, j, k) : isSwingHigh(b, j, k));
  let latest = null, brk = null;
  for (let m = xi + 1; m < b.length && !brk; m++) {
    for (let j = xi + 1; j + k <= m; j++) if (counterSwing(j) && (latest === null || j > latest)) latest = j;
    const level = latest === null ? null : corr < 0 ? b[latest].h : b[latest].l;
    if (level !== null && (corr < 0 ? b[m].c > level : b[m].c < level)) brk = {m, level};
  }
  const out = {extreme: {price: xPrice, barStartUtc: iso(X.t)}, rule: "10m close back through the latest confirmed counter swing after the extreme, then a confirmed swing that holds"};
  if (!brk) return {status: "NOT_MET", ...out};
  for (let q = brk.m + 1; q + k < b.length; q++) {
    const px = corr < 0 ? b[q].l : b[q].h;
    if (holdSwing(q) && beyond(px, xPrice, -corr)) {
      return {status: "MET", ...out, breakBar: {barStartUtc: iso(b[brk.m].t), close: b[brk.m].c, through: brk.level},
        holdSwing: {price: px, barStartUtc: iso(b[q].t)}, observedAtUtc: iso(b[q + k].t + BAR_MS)};
    }
  }
  return {status: "NOT_MET", ...out, breakBar: {barStartUtc: iso(b[brk.m].t), close: b[brk.m].c, through: brk.level}};
}

const REASON_TEXT = {
  C_LEG_NOT_STARTED: "C has not started (owner has not marked B)",
  A_INNER_PATTERN_INCOMPLETE: "A inner a-b-c not complete",
  B_INNER_PATTERN_INCOMPLETE: "B inner a-b-c not complete",
  BARS_DO_NOT_COVER_C: "closed bars do not cover the C start",
  C_INNER_B_ABOVE_B_HIGH: "C inner b above the B high: inner count invalid",
  C_INNER_B_BELOW_B_LOW: "C inner b below the B low: inner count invalid",
  C_INNER_PATTERN_INCOMPLETE: "C inner a-b-c not complete",
  C_SHORTER_THAN_1_0_A: "C shorter than 1.0 x A",
  LEGS_UNAVAILABLE: "legs unavailable",
};
// Card + ownerTransitions block for one degree. Never a transition state; never auto-confirmed.
// store / updates: the inner-legs store (checkpoints per leg key; "<C key>|reversal|<extreme>" = first MET test).
export function evaluateCorrectionEndV1({card = null, bars10m = [], evaluationTimeMs = null, store = null, updates = null} = {}) {
  const context = correctionContextFromCardV1(card);
  if (!context) return null;
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  const legs = buildCorrectionInnerLegsV1({context, bars10m, evaluationTimeMs: now, store, updates});
  if (!legs) return null;
  const gate = correctionEndGateV1(legs);
  let test = evaluateCorrectionReversalTestV1({context, legs, bars10m, evaluationTimeMs: now});
  // Stored per C extreme: a new extreme starts a new test (key "<C key>|reversal|<extreme>@<bar>").
  const C = legs.C, ext = C?.extremeSoFar;
  const rKey = C?.storeKey && ext ? `${C.storeKey}|reversal|${f2(ext.price)}@${ext.barStartUtc}` : null;
  if (rKey && C.coverage === "FULL" && test.status === "MET" && test.extreme?.price === ext.price && updates && !store?.[rKey]) updates[rKey] = test;
  if (rKey && C.coverage === "STORE_RESUMED") {
    // The window no longer holds the C start: the plain test is valid only if the C extreme is still in the
    // window; else the stored MET result (visible from its observed time, same extreme) carries over.
    const oldest = closedTenMinuteBars(bars10m, now)[0]?.t ?? Infinity;
    const extInWindow = C.extremeSoFar && Date.parse(C.extremeSoFar.barStartUtc) >= oldest;
    if (!extInWindow) {
      const s = store?.[rKey];
      test = s && s.status === "MET" && Date.parse(s.observedAtUtc) <= now && s.extreme?.price === C.extremeSoFar?.price
        ? {...s, fromStore: true}
        : {status: "NOT_MET", reason: "C_EXTREME_BEFORE_BAR_WINDOW_NO_STORED_RESULT"};
    }
  }
  const deg = String(context.degree ?? "").toUpperCase();
  const status = !gate.allowed ? CORRECTION_END_STATUS.BLOCKED : test.status === "MET" ? CORRECTION_END_STATUS.PROPOSED : CORRECTION_END_STATUS.NOT_MET;
  const end = legs.C?.inner?.c?.price ?? legs.C?.extremeSoFar?.price ?? null;
  const label = status === CORRECTION_END_STATUS.PROPOSED
    ? `${deg} ${context.wave} END PROPOSED ${f2(end)} — ${context.wave === "W4" ? "W5" : "W3"} ${context.direction === "UP" ? "DOWN" : "UP"} (needs owner confirm)`
    : status === CORRECTION_END_STATUS.BLOCKED
      ? `${deg} ${context.wave} COMPLETE NOT PROPOSED: ${gate.reasons.map(r => REASON_TEXT[r] ?? r).join("; ")}`
      : `${deg} ${context.wave} complete allowed by the inner-leg rule; waiting for the reversal test`;
  return {legs, correctionEnd: {status, label, gate, reversalTest: test, rule: RULE_TEXT, ownerConfirms: true,
    noExecution: true, noPermissionCreated: true}};
}

// ---------------------------------------------------------------------------------------------------------------
// W5 UP (owner 2026-12-02 20:49 AZ): an impulse wave subdivides into 5 waves. Same engine method as the corrective
// legs (zigzag on closed 10m wicks, same reversal / minSwing rule, same checkpoint store), read as inner 1-2-3-4-5:
// confirmed swings are inner waves 1..5; the developing extreme is the next wave. Rules on the inner count (wicks):
//   - nothing beyond the wave start (inner 2 or later below the start of an up W5) -> inner count invalid;
//   - inner 3 is never the shortest of 1 / 3 / 5 -> inner count invalid;
//   - inner 4 into inner 1 territory -> flagged (an ending diagonal is allowed in a W5), not invalid;
//   - more than five confirmed swings -> EXTENDED, the owner reads it (no proposal).
// The W5-end proposal (card only, never a transition state, never auto-confirmed): inner 5 confirmed with a valid
// count. Nesting: five waves of this degree complete the parent wave (Submicro W5 = Micro W3 complete); the owner
// confirms by marking <degree>.w5.end, which raises the existing NESTING proposal (owner confirms again).
export const IMPULSE_INNER_SCHEMA = "engine22.impulseInnerWaves.v1";
export const IMPULSE_STATUS = Object.freeze({
  DEVELOPING: "DEVELOPING", COMPLETE_PENDING_OWNER: "COMPLETE_PENDING_OWNER",
  EXTENDED_OWNER_READS: "EXTENDED_OWNER_READS", INNER_COUNT_INVALID: "INNER_COUNT_INVALID",
});
export const IMPULSE_END_STATUS = Object.freeze({NOT_MET: "NOT_MET", PROPOSED: "PROPOSED_NEEDS_OWNER_CONFIRM", BLOCKED: "BLOCKED"});
// Owner 12/02 21:57 AZ (Q3): keep 0.236 x (0.236 x parent impulse) as the default, labelled as an engine choice.
export const MIN_SWING_NOTE = "engine choice, not owner-confirmed";
export const IMPULSE_RULE_TEXT = "An impulse wave subdivides into 5 waves: inner 2 never beyond the wave start, inner 3 never the shortest, inner 4 overlap = possible ending diagonal (flag).";
// breachPrice: the "nothing beyond the wave start" line when it differs from the start (owner value above the feed's
// actual low, recount 12/03: start 7318.00, actual low 7315.50 = the kill line).
// Hotfix 12/03 (live): a wick beyond the owner W4 low but not beyond the kill line, before the inner-1 high, belongs to
// W4/C (the W4 extreme), never to an inner wave. Inner-1 high = the owner inner-1 anchor's bar when given, else the
// extreme bar of the move so far. The zigzag starts after the W4 extreme; lengths are still measured from the owner start.
export function w4ExtremeAfterStartV1({dir, start, bars = [], breachPrice = null, inner1Ms = null}) {
  if (!fin(breachPrice) || !beyond(start.price, breachPrice, dir)) return null;
  const b = bars.filter(x => x.t > barStart(start.ms));
  if (!b.length) return null;
  let until = Number.isFinite(inner1Ms) ? barStart(inner1Ms) : null;
  if (until === null) { let j = 0; for (let i = 1; i < b.length; i++) if (dir > 0 ? b[i].h > b[j].h : b[i].l < b[j].l) j = i; until = b[j].t; }
  let best = null;
  for (const x of b) {
    if (x.t >= until) break;
    const p = dir > 0 ? x.l : x.h;
    if (beyond(start.price, p, dir) && !beyond(breachPrice, p, dir) && (!best || beyond(best.price, p, dir))) best = {price: p, t: x.t};
  }
  return best;
}
export function analyzeImpulseInnerV1({dir, start: ownerStart, bars = [], minSwing, now = Infinity, store = null, updates = null, degree = null, wave = null, breachPrice = null, inner1Ms = null} = {}) {
  const w4x = w4ExtremeAfterStartV1({dir, start: ownerStart, bars, breachPrice, inner1Ms});
  const start = w4x ? {price: ownerStart.price, ms: w4x.t} : ownerStart;
  const key = legStoreKey({degree, wave, leg: "IMPULSE", dir, start, end: null, minSwing});
  const base = {schema: IMPULSE_INNER_SCHEMA, degree, wave, direction: dir > 0 ? "UP" : "DOWN",
    start: {price: start.price, barStartUtc: iso(barStart(start.ms)), dateAz: azDate(start.ms), timeAz: azTime(start.ms)}, minSwing,
    minSwingNote: MIN_SWING_NOTE, rule: IMPULSE_RULE_TEXT, ...(fin(breachPrice) && breachPrice !== start.price ? {breachPrice} : {}),
    ...(w4x ? {start: {price: ownerStart.price, barStartUtc: iso(barStart(ownerStart.ms)), dateAz: azDate(ownerStart.ms), timeAz: azTime(ownerStart.ms)},
      w4Extreme: {price: w4x.price, barStartUtc: iso(w4x.t), rule: "Wick beyond the owner W4 low (not beyond the kill line) before W5 moved: W4/C extreme, not an inner wave"}} : {})};
  const bp = fin(breachPrice) && beyond(start.price, breachPrice, dir) ? breachPrice : start.price;
  const run = runInnerZigzagV1({key, dir, start, end: null, bars, minSwing, now, store, updates, breachPrice: bp});
  if (!run) return {...base, status: IMPULSE_STATUS.DEVELOPING, coverage: "INCOMPLETE",
    coverageNote: "Closed 10m bars in the snapshot do not reach back to the wave start and no stored checkpoint continues them: inner waves not read (fail closed).",
    innerCountValid: null, activeInnerWave: null, waves: null, flags: [], storeKey: key,
    noExecution: true, noPermissionCreated: true, notProbabilities: true};
  const {st, coverage} = run;
  const sw = st.pts, cand = st.cand ? {...st.cand, dir: st.look} : null;
  const n = sw.length;
  const ends = [1, 2, 3, 4, 5].map(i => sw[i - 1] ? {p: sw[i - 1], confirmed: true}
    : i === n + 1 && cand && cand.dir === (i % 2 ? dir : -dir) && !(i % 2 === 1 && !beyond(cand.price, i === 1 ? start.price : sw[i - 2].price, dir)) ? {p: cand, confirmed: false} : null);
  const waves = ends.map((e, i) => {
    if (!e) return null;
    const from = i === 0 ? start.price : ends[i - 1]?.p?.price;
    return {wave: i + 1, ...pointOut(e.p, e.confirmed), length: fin(from) ? tick(Math.abs(e.p.price - from)) : null, ...(e.confirmed ? {} : {developing: true})};
  });
  const len = i => waves[i - 1]?.length;
  const reasons = [], flags = [];
  if (st.breach) reasons.push({code: dir > 0 ? "INNER_WAVE_BELOW_W5_START" : "INNER_WAVE_ABOVE_W5_START", at: {barStartUtc: iso(st.breach.t), price: st.breach.price}});
  if (n >= 5 && fin(len(1)) && fin(len(3)) && fin(len(5)) && len(3) < len(1) && len(3) < len(5)) reasons.push({code: "INNER_W3_SHORTEST"});
  if (waves[3] && waves[0] && waves[0].confirmed && !beyond(waves[3].price, waves[0].price, dir))
    flags.push({code: "INNER_W4_OVERLAPS_INNER_W1", label: "Inner 4 in inner 1 territory: possible ending diagonal (owner reads)"});
  if (n >= 5 && fin(len(3)) && fin(len(1)) && len(3) < len(1)) flags.push({code: "INNER_W5_MUST_BE_SHORTER_THAN_INNER_W3", label: "Inner 3 shorter than inner 1: inner 5 must be shorter than inner 3"});
  const innerCountValid = reasons.length === 0;
  const status = !innerCountValid ? IMPULSE_STATUS.INNER_COUNT_INVALID : n > 5 ? IMPULSE_STATUS.EXTENDED_OWNER_READS
    : n === 5 ? IMPULSE_STATUS.COMPLETE_PENDING_OWNER : IMPULSE_STATUS.DEVELOPING;
  const activeInnerWave = n >= 5 ? null : n + 1;
  return {...base, status, coverage, innerCountValid, ...(reasons.length ? {innerCountInvalidReasons: reasons} : {}),
    activeInnerWave, phase: n >= 5 ? (n > 5 ? "MORE_THAN_FIVE_SWINGS" : "INNER_5_DONE") : `INNER_${n + 1}_${waves[n] ? "DEVELOPING" : "NOT_STARTED"}`,
    confirmedSwings: n, waves, flags,
    extremeSoFar: st.ext ? {price: st.ext.price, barStartUtc: iso(st.ext.t)} : null,
    storeKey: key, noExecution: true, noPermissionCreated: true, notProbabilities: true};
}
// Impulse context from a W5 card (generic: any degree; up or down).
export function impulseContextFromCardV1(card) {
  if (!card || typeof card !== "object" || card.stage !== "W5_UP_DEVELOPING" || card.activeWave !== "W5") return null;
  const dir = card.direction === "UP" ? 1 : card.direction === "DOWN" ? -1 : 0;
  const ms = ptMs(card.w4Low);
  if (!dir || !fin(card.w4Low?.price) || !fin(ms) || !(card.w3?.length > 0)) return null;
  return {degree: card.degree ?? null, wave: "W5", dir, start: {price: card.w4Low.price, ms}, parentLength: card.w3.length,
    breachPrice: fin(card.killRule?.price) ? card.killRule.price : null,
    inner1Ms: ptMs(card.innerOwnerAnchors?.inner1High),
    minimum: fin(card.minimum?.above) ? card.minimum.above : null, cap: fin(card.cap?.below) ? card.cap.below : null,
    parentLabel: typeof card.nesting?.parentLabel === "string" ? card.nesting.parentLabel : typeof card.parentLabel === "string" ? card.parentLabel : null};
}
export function evaluateImpulseEndV1({card = null, bars10m = [], evaluationTimeMs = null, store = null, updates = null} = {}) {
  const c = impulseContextFromCardV1(card);
  if (!c) return null;
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  // Same minSwing rule as a corrective leg whose own length is not known yet: 0.236 x (0.236 x parent impulse).
  const ref = tick(MIN_SWING_RATIO * c.parentLength), minSwing = Math.max(0.25, tick(MIN_SWING_RATIO * ref));
  const iw = analyzeImpulseInnerV1({dir: c.dir, start: c.start, bars: closedTenMinuteBars(bars10m, now), minSwing, now, store, updates, degree: c.degree, wave: c.wave, breachPrice: c.breachPrice, inner1Ms: c.inner1Ms});
  const deg = String(c.degree ?? "").toUpperCase(), parent = c.parentLabel ? c.parentLabel.toUpperCase() : "PARENT WAVE";
  const w5 = iw.waves?.[4] ?? null;
  const end = iw.status === IMPULSE_STATUS.COMPLETE_PENDING_OWNER && w5?.confirmed ? w5.price : null;
  const capHit = end !== null && c.cap !== null && !beyond(c.cap, end, c.dir);
  const truncated = end !== null && c.minimum !== null && !beyond(end, c.minimum, c.dir);
  const reasons = iw.status === IMPULSE_STATUS.INNER_COUNT_INVALID ? (iw.innerCountInvalidReasons ?? []).map(r => r.code)
    : iw.status === IMPULSE_STATUS.EXTENDED_OWNER_READS ? ["MORE_THAN_FIVE_INNER_SWINGS"] : iw.coverage === "INCOMPLETE" ? ["BARS_DO_NOT_COVER_W5_START"] : [];
  if (capHit) reasons.push("W5_NOT_SHORTER_THAN_W3");
  const status = reasons.length ? IMPULSE_END_STATUS.BLOCKED : end !== null ? IMPULSE_END_STATUS.PROPOSED : IMPULSE_END_STATUS.NOT_MET;
  const label = status === IMPULSE_END_STATUS.PROPOSED
    ? `${deg} W5 END PROPOSED ${f2(end)} — ${parent} COMPLETE PROPOSED (needs owner confirm)${truncated ? ` — POSSIBLE TRUNCATION (below ${f2(c.minimum)})` : ""}`
    : status === IMPULSE_END_STATUS.BLOCKED ? `${deg} W5 END NOT PROPOSED: ${reasons.join(", ").replace(/_/g, " ").toLowerCase()}`
      : `${deg} W5 in progress: inner ${iw.activeInnerWave ?? "?"} of 5`;
  return {innerWaves: iw, w5End: {status, label, reasons, ...(end !== null ? {proposedEnd: end, truncation: truncated} : {}),
    nesting: {rule: "FIVE_SUBMICRO_WAVES_MAKE_ONE_MICRO_WAVE", parentLabel: c.parentLabel,
      onOwnerConfirm: `Owner marks the ${c.degree}.w5.end anchor -> ${c.parentLabel ?? "parent wave"} complete is proposed (owner confirms; never auto-confirmed)`},
    ownerConfirms: true, noExecution: true, noPermissionCreated: true}};
}

// ---------------------------------------------------------------------------------------------------------------
// W5 inner retrace (owner 2026-12-03 12:20 AZ: "update the retrace level so system knows when to get in"). Inside an
// active W5, once inner 1 (or inner 3) has a point, publish the retracement of that inner leg for the next inner wave
// (inner 2 / inner 4): 0.236 / 0.382 / 0.5 / 0.618 / 0.786 from the established Engine 22 Fib engine (locked-retracement
// map, Math.round(v/0.25)*0.25). Points: an OWNER inner-wave anchor first; else the engine's AUTO pivot (the impulse
// zigzag's confirmed point, or a swing pivot on closed 10m wicks with REVERSAL_SWING_STRENGTH bars each side that moved at
// least the inner minSwing). Generic: nothing hard-coded, it follows the points as they confirm.
//   Level status (closed 10m bars after the pivot bar): WATCH; TOUCHED (low at or below); BROKEN (close below).
//   Hard limit: inner 2 -> the W5 kill line (the W4-low wick); inner 4 -> the inner-1 high (DIAGONAL: the inner-2 low).
//   Status: INNER<n>_RETRACE_WATCH -> INNER<n>_RETRACE_ZONE_ACTIVE (a closed bar traded into 0.382-0.618) ->
//   INNER<n>_COMPLETE_PROPOSED (the inner leg's a-b-c done and the reversal test met; owner and other engines decide);
//   INNER<n>_HARD_LIMIT_BROKEN (closed bar closed beyond the hard limit). After inner 2 (owner, AUTO or proposed), the
//   inner-3 targets: inner-2 low + inner-1 length x 1.0 / 1.618 / 2.0 / 2.618.
// RESEARCH ONLY: levels and statuses describe the wave; never a buy/sell instruction, never Engine 6 permission.
export const INNER_RETRACE_SCHEMA = "engine22.w5InnerRetrace.v1";
// Published from the owner request time (12/03 12:20 AZ) on; earlier evaluations are unchanged (byte-identical).
export const INNER_RETRACE_FROM_UTC = "2026-12-03T19:20:00Z";
export const INNER_RETRACE_RATIOS = Object.freeze([0.236, 0.382, 0.5, 0.618, 0.786]);
export const INNER_NEXT_RATIOS = Object.freeze([1, 1.618, 2, 2.618]);
export const INNER_RETRACE_NOTE = "Research only: describes the inner wave for the owner and other engines; not a buy or sell instruction, never Engine 6 permission.";
const RKEY = r => "r" + String(Math.round(r * 1000)).padStart(4, "0");
const ownerPt = p => { const x = parseOwnerAnchorAzTimeV1(p?.dateAz, p?.timeAz); return fin(p?.price) && x.timeValid ? {price: p.price, ms: x.ms, source: "OWNER", anchorId: p.anchorId ?? null} : null; };
const zigPt = w => w && w.confirmed === true && fin(w.price) && Number.isFinite(Date.parse(w.barStartUtc)) ? {price: w.price, ms: Date.parse(w.barStartUtc), source: "AUTO", method: "IMPULSE_ZIGZAG"} : null;
// Highest high (dir up) after fromMs, confirmed as a swing pivot (k closed bars each side), at least minMove beyond `ref`.
function swingPivot(bars, fromMs, dir, ref, minMove, k = REVERSAL_SWING_STRENGTH) {
  const b = bars.filter(x => x.t > barStart(fromMs));
  if (!b.length) return null;
  let j = 0;
  for (let i = 1; i < b.length; i++) if (dir > 0 ? b[i].h > b[j].h : b[i].l < b[j].l) j = i;
  const px = dir > 0 ? b[j].h : b[j].l;
  if (!(dir > 0 ? isSwingHigh(b, j, k) : isSwingLow(b, j, k)) || !(Math.abs(px - ref) >= minMove)) return null;
  return {price: px, ms: b[j].t, source: "AUTO", method: "SWING_PIVOT", confirmedAtUtc: iso(b[j + k].t + BAR_MS)};
}
function retraceLevelsV1(start, end) {
  const fibs = buildMicroW2W3TransitionFibs({canonicalState: {activeWave: "W3", countId: "ownerNov29.w5InnerRetrace", origin: {price: start},
    waves: {W1: {lockedAnchor: end}, W2: {lockedAnchor: start, lifecycle: "COMPLETE"}, W3: {lifecycle: "DEVELOPING"}}}});
  if (!fibs.available) return null;
  return INNER_RETRACE_RATIOS.map(r => { const l = fibs.w2Down.levels.find(x => Number(x.label) === r); return l ? {key: RKEY(r), ratio: r, label: r.toFixed(3), price: l.price} : null; }).filter(Boolean);
}
const ptOut = p => p ? {price: p.price, barStartUtc: iso(barStart(p.ms)), dateAz: azDate(p.ms), timeAz: azTime(p.ms), source: p.source,
  ...(p.method ? {method: p.method} : {}), ...(p.anchorId ? {anchorId: p.anchorId} : {}), ...(p.confirmedAtUtc ? {confirmedAtUtc: p.confirmedAtUtc} : {})} : null;
// rejectedInnerAt(ms, degree): given only when the anchor file was rejected (built-in fallback in use); returns
// {differs, inForce, pending, fileErrors} for that degree at ms (see readOwnerAnchorsV1). Missing -> the file is not
// rejected, or an older caller: then this degree's tagged inner errors in anchorErrors always count (never hidden).
export function evaluateInnerRetraceV1({card = null, innerWaves = null, bars10m = [], evaluationTimeMs = null, store = null, updates = null, anchorErrors = [],
  rejectedInnerAt = null} = {}) {
  const c = impulseContextFromCardV1(card);
  if (!c || c.dir !== 1) return null;
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  const bars = closedTenMinuteBars(bars10m, now);
  const minSwing = fin(innerWaves?.minSwing) ? innerWaves.minSwing : Math.max(0.25, tick(MIN_SWING_RATIO * tick(MIN_SWING_RATIO * c.parentLength)));
  const own = card.innerOwnerAnchors ?? {}, zw = Array.isArray(innerWaves?.waves) ? innerWaves.waves : [];
  const killLine = fin(card.killRule?.price) ? card.killRule.price : c.start.price;
  // Hotfix 12/03 (live): an OWNER inner anchor always wins. A rejected owner inner anchor (file check or the checks
  // below) is shown as ownerAnchorRejected and NO AUTO count is published in its place.
  // Sentinel #566/#567: a rejected anchor file blocks this degree (OWNER_ANCHOR_REJECTED, whatever the errors are) while the
  // file's in-force "<degree>.w5.*" anchors differ from the fallback's at `now`; when they are equal the card shows exactly
  // the owner's points. Reasons: this degree's errors from slices in force now, else a generic ANCHOR_FILE_REJECTED; errors
  // from later slices are listed apart (ownerAnchorPending), never as a reason now.
  let rejected = [], pending = [];
  if (typeof rejectedInnerAt === "function") {
    const r = rejectedInnerAt(now, c.degree) ?? {};
    if (r.differs !== false) {
      const inForce = Array.isArray(r.inForce) ? r.inForce : [], fileErrs = Array.isArray(r.fileErrors) ? r.fileErrors : [];
      rejected = inForce.length ? inForce.map(e => ({reason: e}))
        : [{reason: `ANCHOR_FILE_REJECTED: ${fileErrs.length ? fileErrs.slice(0, 3).join(", ") + (fileErrs.length > 3 ? ` (+${fileErrs.length - 3} more)` : "") : "errors only in later slices"}`}];
      pending = Array.isArray(r.pending) ? r.pending : [];
    }
  } else {
    const tag = `:${c.degree}.w5.inner`;
    rejected = (Array.isArray(anchorErrors) ? anchorErrors : []).filter(e => typeof e === "string" && e.includes(tag)).map(e => ({reason: e}));
  }
  const o1 = ownerPt(own.inner1High), o2 = ownerPt(own.inner2Low), o3 = ownerPt(own.inner3High);
  if (own.inner1High && !o1) rejected.push({anchorId: own.inner1High.anchorId ?? null, reason: "OWNER_INNER1_TIME_INVALID"});
  if (o1 && !(o1.price > c.start.price && o1.ms > c.start.ms)) rejected.push({anchorId: o1.anchorId, reason: "OWNER_INNER1_NOT_ABOVE_AND_AFTER_W4_LOW"});
  if (o2 && !(o1 && o2.price < o1.price && o2.price >= killLine && o2.ms > o1.ms)) rejected.push({anchorId: o2.anchorId, reason: "OWNER_INNER2_OUTSIDE_INNER1_OR_KILL_LINE"});
  if (o3 && !(o2 && o1 && o3.price > o1.price && o3.ms > o2.ms)) rejected.push({anchorId: o3.anchorId, reason: "OWNER_INNER3_NOT_ABOVE_INNER1_AFTER_INNER2"});
  if (rejected.length) return {schema: INNER_RETRACE_SCHEMA, degree: c.degree, wave: "W5", innerWave: null, status: "OWNER_ANCHOR_REJECTED",
    label: `${String(c.degree ?? "").toUpperCase()} W5 inner retrace not published: owner inner anchor rejected (${rejected.map(r => r.reason).join(", ")}); no AUTO count replaces it${pending.length ? `; also pending: ${pending.join(", ")}` : ""}`,
    ownerAnchorRejected: rejected, ...(pending.length ? {ownerAnchorPending: pending} : {}), levels: [], researchOnly: true, note: INNER_RETRACE_NOTE, noExecution: true, noPermissionCreated: true, notProbabilities: true};
  // AUTO points must come after the previous point in time (and after the W4 extreme): an AUTO pivot at or before an owner
  // point is never used for numbering.
  const w4xMs = Number.isFinite(Date.parse(innerWaves?.w4Extreme?.barStartUtc)) ? Date.parse(innerWaves.w4Extreme.barStartUtc) : c.start.ms;
  const autoAfter = (p, afterMs) => (p && p.ms > afterMs ? p : null);
  const i1 = o1 ?? autoAfter(zigPt(zw[0]), w4xMs) ?? swingPivot(bars, w4xMs, 1, c.start.price, minSwing);
  if (!i1 || !(i1.price > c.start.price)) return null;
  const autoI2 = autoAfter(zigPt(zw[1]), i1.ms);
  const i2 = o2 ?? (autoI2 && autoI2.price < i1.price && autoI2.price >= killLine ? autoI2 : null);
  // An AUTO inner 3 must go beyond the inner-1 high (impulse rule) and come after inner 2.
  const zig3 = i2 ? autoAfter(zigPt(zw[2]), i2.ms) : null;
  const i3 = i2 ? (o3 ?? (zig3 && zig3.price > i1.price ? zig3 : null) ?? (() => { const p = swingPivot(bars, i2.ms, 1, i2.price, minSwing); return p && p.price > i1.price ? p : null; })()) : null;
  const diagonal = card.waveStructure === "DIAGONAL";
  const n = i3 ? 4 : 2;
  const legStart = n === 4 ? i2 : {price: c.start.price, ms: c.start.ms, source: "OWNER"}, legEnd = n === 4 ? i3 : i1;
  const len = tick(legEnd.price - legStart.price);
  const levels = retraceLevelsV1(legStart.price, legEnd.price);
  if (!levels || !(len > 0)) return null;
  const hardLimit = n === 2 ? (fin(card.killRule?.price) ? card.killRule.price : c.start.price) : diagonal ? i2.price : i1.price;
  const hardLimitLabel = n === 2 ? `W5 kill line ${f2(hardLimit)}: inner 2 must hold above (10m close)`
    : diagonal ? `Inner-2 low ${f2(hardLimit)} (DIAGONAL: inner 4 may overlap inner 1, not the inner-2 low)` : `Inner-1 high ${f2(hardLimit)}: inner 4 must stay above`;
  const after = bars.filter(b => b.t > barStart(legEnd.ms));
  const first = test => { const b = after.find(test); return b ? iso(b.t) : null; };
  const lv = levels.map(l => {
    const touchedAt = first(b => b.l <= l.price), brokenAt = first(b => b.c < l.price);
    return {...l, status: brokenAt ? "BROKEN" : touchedAt ? "TOUCHED" : "WATCH", touchedAt, brokenAt, provisional: true,
      levelType: `W5_INNER${n}_RETRACE_OF_INNER${n - 1}`, evidence: touchedAt ? "ES_10M_COMPLETED_OHLC" : null};
  });
  const L = r => lv.find(l => l.ratio === r)?.price;
  const zoneAt = first(b => b.l <= L(0.382));
  // Sentinel #562 L3: where the latest closed bar closed relative to the 0.382-0.618 zone (first touch kept apart).
  const lastClose = after.length ? after[after.length - 1].c : null;
  const zonePosition = lastClose === null ? null : lastClose < hardLimit ? "BELOW_HARD_LIMIT" : lastClose > L(0.382) ? "ABOVE_ZONE"
    : lastClose >= L(0.618) ? "IN_ZONE" : "BELOW_ZONE";
  const limitBrokenAt = first(b => b.c < hardLimit);
  // The next point marked by the OWNER: this inner wave is done. An AUTO (zigzag) inner-2 low does not end the check: the
  // a-b-c + reversal proposal still runs (owner decides); the AUTO low is used for the next targets only if no proposal.
  const ownerI2 = ownerPt(own.inner2Low);
  const nextPt = n === 2 ? ownerI2 : null;
  // Completion check: the inner leg's own a-b-c (A18 engine) + the reversal test (both on closed bars).
  const legMinSwing = Math.max(0.25, tick(MIN_SWING_RATIO * MIN_SWING_RATIO * len));
  let leg = null, test = {status: "NOT_APPLICABLE"};
  if (!nextPt) {
    leg = analyzeLegInnerV1({leg: `INNER${n}`, legName: `INNER${n}`, dir: -1, start: {price: legEnd.price, ms: legEnd.ms}, bars, minSwing: legMinSwing, now, store, updates,
      degree: c.degree, wave: `W5.INNER${n}`});
    test = evaluateCorrectionReversalTestV1({context: {direction: "DOWN", aStart: {price: legEnd.price, ms: legEnd.ms}}, legs: {activeLeg: "A"}, bars10m, evaluationTimeMs: now});
  }
  // Sentinel #562 M1: the proposal low is the reversal test's extreme (the lowest low since the inner-leg start), not the
  // first inner c: a deeper low after c moves the proposed low, the next targets and the event id (new id = new alert).
  const ext = test.status === "MET" && fin(test.extreme?.price) ? test.extreme : null;
  const proposedLow = leg && legCompleteAllowedV1(leg) && ext && !limitBrokenAt ? ext.price : null;
  const proposedBar = proposedLow !== null ? ext.barStartUtc : null;
  const status = limitBrokenAt ? `INNER${n}_HARD_LIMIT_BROKEN` : nextPt ? `INNER${n}_COMPLETE_OWNER_MARKED`
    : proposedLow !== null ? `INNER${n}_COMPLETE_PROPOSED` : zoneAt ? `INNER${n}_RETRACE_ZONE_ACTIVE` : `INNER${n}_RETRACE_WATCH`;
  const lowForNext = n === 2 ? (nextPt ?? (proposedLow !== null ? {price: proposedLow, ms: Date.parse(proposedBar), source: "PROPOSED"} : null) ?? i2) : null;
  const len1 = tick(i1.price - c.start.price);
  const nextTargets = lowForNext && fin(lowForNext.price) ? INNER_NEXT_RATIOS.map(r => {
    const price = tick(lowForNext.price + len1 * r);
    const at = Number.isFinite(lowForNext.ms) ? bars.filter(b => b.t > barStart(lowForNext.ms)).find(b => b.h >= price) : null;
    return {key: "x" + String(Math.round(r * 1000)).padStart(4, "0"), ratio: r, label: r.toFixed(3), price, status: at ? "TOUCHED" : "WATCH", touchedAt: at ? iso(at.t) : null,
      provisional: lowForNext.source !== "OWNER", levelType: "W5_INNER3_TARGET_FROM_INNER2_LOW", ...(fin(card.cap?.below) && price >= card.cap.below ? {beyondW5Cap: true} : {})};
  }) : [];
  const deg = String(c.degree ?? "").toUpperCase();
  const eventId = proposedLow !== null ? `${c.degree}-w5-inner${n}-complete@${f2(proposedLow)}@${proposedBar}` : null;
  const posText = {ABOVE_ZONE: "above the 0.382-0.618 zone", IN_ZONE: "in the 0.382-0.618 zone", BELOW_ZONE: "below the 0.382-0.618 zone (above the hard limit)",
    BELOW_HARD_LIMIT: "below the hard limit"};
  return {
    schema: INNER_RETRACE_SCHEMA, degree: c.degree, wave: "W5", innerWave: n, status,
    label: status.endsWith("COMPLETE_PROPOSED") ? `${deg} W5 INNER ${n} COMPLETE PROPOSED ${f2(proposedLow)} — inner ${n} a-b-c done, reversal test met (owner decides)`
      : status.endsWith("ZONE_ACTIVE") ? `${deg} W5 inner ${n} zone touched; last close ${posText[zonePosition] ?? "n/a"} (zone ${f2(L(0.618))}-${f2(L(0.382))})`
      : status.endsWith("HARD_LIMIT_BROKEN") ? `${deg} W5 inner ${n}: 10m close beyond the hard limit ${f2(hardLimit)}`
      : status.includes("_COMPLETE_") ? `${deg} W5 inner ${n} complete at ${f2(nextPt.price)} (OWNER)`
      : `${deg} W5 inner ${n} retrace levels (watch)`,
    measuredLeg: {from: ptOut(legStart), to: ptOut(legEnd), length: len, label: `inner ${n - 1}: ${f2(legStart.price)} -> ${f2(legEnd.price)} (${f2(len)})`},
    pivotSource: legEnd.source, ownerOverridesAuto: true,
    points: {inner1High: ptOut(i1), inner2Low: ptOut(i2), inner3High: ptOut(i3)},
    fibMethod: "INNER_LEG_END_MINUS_LENGTH_TIMES_RATIO", fibSource: "engine22.microW2W3TransitionFibs.v1",
    levels: lv, zone: {from: L(0.618), to: L(0.382), label: "0.382-0.618 retrace zone", firstTradedAt: zoneAt},
    zoneTouched: zoneAt ? {at: zoneAt, level: L(0.382)} : null, zonePosition, lastCloseAt: after.length ? iso(after[after.length - 1].t) : null,
    hardLimit: {price: hardLimit, label: hardLimitLabel, brokenAt: limitBrokenAt},
    ...(leg ? {innerLeg: {status: leg.status, phase: leg.phase ?? null, innerCountValid: leg.innerCountValid ?? null, coverage: leg.coverage ?? null, minSwing: legMinSwing,
      minSwingNote: MIN_SWING_NOTE, inner: leg.inner ? {a: leg.inner.a, b: leg.inner.b, c: leg.inner.c} : null}, reversalTest: test.status} : {}),
    ...(proposedLow !== null ? {proposal: {eventId, proposedLow, proposedLowBarStartUtc: proposedBar, innerC: leg.inner?.c?.price ?? null,
      lowerThanInnerC: fin(leg.inner?.c?.price) && proposedLow < leg.inner.c.price,
      label: `${deg} W5 INNER ${n} COMPLETE PROPOSED ${f2(proposedLow)} (owner decides)`, ownerConfirms: true}} : {}),
    nextTargets: nextTargets.length ? {innerWave: n + 1, from: ptOut(lowForNext), inner1Length: len1, ratios: INNER_NEXT_RATIOS, levels: nextTargets,
      label: `inner ${n + 1} targets: ${f2(lowForNext.price)} + ${f2(len1)} x 1.0 / 1.618 / 2.0 / 2.618`} : null,
    researchOnly: true, note: INNER_RETRACE_NOTE, noExecution: true, noPermissionCreated: true, notProbabilities: true,
  };
}

// Store file (next to the transition store). Fail-soft: a bad or missing file = empty store.
export const innerLegsStorePath = transitionStorePath =>
  typeof transitionStorePath === "string" && path.isAbsolute(transitionStorePath) ? transitionStorePath.replace(/\.json$/, "") + "-inner-legs.json" : null;
export function readInnerLegsStore(filePath) {
  try {
    const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return doc?.schema === LEG_STORE_SCHEMA && doc.legs && typeof doc.legs === "object" && !Array.isArray(doc.legs) ? doc.legs : {};
  } catch { return {}; }
}
// Merge: checkpoints are immutable once written (first write wins per bar), capped per leg (latest kept);
// a stored reversal result is never replaced.
export function mergeInnerLegsStore(store, updates) {
  const out = {...store};
  for (const [k, v] of Object.entries(updates ?? {})) {
    if (Array.isArray(v)) {
      const have = Array.isArray(out[k]) ? out[k].filter(validCheckpoint) : [];
      const seen = new Set(have.map(c => c.barMs));
      out[k] = [...have, ...v.filter(c => validCheckpoint(c) && !seen.has(c.barMs))].sort((a, b) => a.barMs - b.barMs).slice(-LEG_STORE_MAX_CHECKPOINTS);
    } else if (!out[k]) out[k] = v;
  }
  return out;
}
export function writeInnerLegsStore(filePath, legs) {
  try {
    fs.mkdirSync(path.dirname(filePath), {recursive: true});
    const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({schema: LEG_STORE_SCHEMA, legs}));
    fs.renameSync(temp, filePath);
    return true;
  } catch (err) {
    console.warn(`[engine22 A18] inner-legs store write failed: ${err?.message || err}`);
    return false;
  }
}
