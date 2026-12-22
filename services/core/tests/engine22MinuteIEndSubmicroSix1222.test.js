// Engine 22 owner 12/22 09:53 AZ ("We are making this live right now": two-lane cards rule sheet, "Fix first"). Decision
// minute-i-end-submicro-six-20261222. MINUTE: WAVE_RULES P1 (12/19 13:14 "minute 1 will end when submicro 1-5 end") + Submicro W5 complete
// 7434.50 ESH7 (12/22 07:05 "Complete wave 5") -> Minute (i) UP COMPLETE 6922.25 -> 7434.50, (ii) DOWN six boxes (shared ladder).
// SUBMICRO A DOWN: six boxes on one ruler = retrace of W5 7346.75 -> 7434.50 (replaces the five 0.618 / 0.786 / 1.0 / 1.272 / 1.618).
// Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, MINUTE_I_END_SUBMICRO_SIX_1222_DECISION_ID, SUBMICRO_A_DOWN_1222_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1, MINUTE_II_1219_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {applyCountGateV1, cardIsLiveV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === MINUTE_I_END_SUBMICRO_SIX_1222_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === SUBMICRO_A_DOWN_1222_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
const SUB_SIX = [[0.236, 7413.75], [0.382, 7401], [0.5, 7390.75], [0.618, 7380.25], [0.786, 7365.5], [1, 7346.75]];
const MIN_SIX = [[0.236, 7313.5], [0.382, 7238.75], [0.5, 7178.5], [0.618, 7118], [0.786, 7031.75], [1, 6922.25]];

test("anchors load clean; decision carries the owner's words (09:53 go, P1 12/19 13:14, W5 complete 12/22 07:05) and a switch time after the 07:10 card", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz, dec.status, dec.degrees], ["We are making this live right now", "2026-12-22 09:53", "OWNER_APPROVED", ["minute", "submicro"]]);
  assert.deepEqual(dec.ownerQuotes.map(q => q.az), ["2026-12-19 13:14", "2026-12-22 07:05", "2026-12-11 07:08", "2026-12-22 09:53"]);
  assert.ok(T > Date.parse(prev.effectiveFromUtc));
});

test("before the decision: Minute (i) tied card and the five-box Submicro a DOWN card unchanged; Micro / Minor / Subminute never change", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.equal(b.minute.stage, "MINUTE_I_UP_TIED_TO_SUBMICRO_1219");
  assert.deepEqual(b.submicro.levels.map(l => l.ratio), [0.618, 0.786, 1, 1.272, 1.618]);
  for (const d of ["micro", "minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("Minute: (i) UP COMPLETE 6922.25 -> 7434.50 (512.25); (ii) DOWN six boxes from the shared ladder = Micro A ruler; 1.000 hard limit display only", () => {
  const c = build(T + 60000), m = c.minute;
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.status, m.minuteIi1219, m.minuteIEnd1222], ["W2", "DOWN", MINUTE_II_1219_STAGE, "MINUTE_II_DOWN_DEVELOPING", true, true]);
  assert.deepEqual([m.w1.low.price + K, m.w1.high.price + K, m.w1.high.waveEndStatus, m.w1.length, m.w1End.status, m.iEndConfirmed.ownerConfirmed],
    [6922.25, 7434.5, "CONFIRMED", 512.25, "COMPLETE", true]);
  assert.deepEqual(m.waves[0].inner.map(w => w.status), Array(5).fill("COMPLETE"));
  const shared = retraceSixBoxLevelsV1({impulseStart: S(6922.25), impulseEnd: S(7434.5), hardLimit: S(6922.25), levelType: "MINUTE_W2_RETRACEMENT_OF_W1"});
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), MIN_SIX);
  assert.deepEqual(m.levels.map(l => l.price), c.micro.levels.map(l => l.price)); // one ruler
  assert.deepEqual(m.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.ok(m.levels.every(l => l.status === "WATCH"));
  assert.deepEqual([m.lowSoFar.price + K, m.lowSoFar.dateAz, m.lowSoFar.timeAz], [7355.5, "2026-12-22", "09:20"]);
  assert.deepEqual([m.w1NotDone.price + K, m.w1NotDone.type, m.hardLimit.price + K, m.hardLimit.type], [7434.5, "CLOSE_ABOVE", 6922.25, "CLOSE_BELOW"]);
  assert.deepEqual([m.next.rows.length, m.next.rows[0].wave, m.next.rows[0].direction, m.next.rows[0].levels.length], [1, "W3", "UP", 0]);
  assert.equal(m.killRule.ownerRemoved, true); // stop line unchanged (OFF)
  assert.deepEqual([m.publishFromUtc, m.publishedAtUtc, m.ownerDecision.id], [dec.effectiveFromUtc, dec.effectiveFromUtc, dec.id]);
  assert.equal(cardIsLiveV1(m), true);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(m)));
});

test("Submicro A DOWN: six boxes on one ruler (retrace of W5 7346.75 -> 7434.50, shared function); recorded touches 0.236-0.786; wrong-if unchanged", () => {
  const s = build(T + 60000).submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.submicroSix1222], ["A", "DOWN", "SUBMICRO_A_DOWN_AFTER_W5_COMPLETE_1222", true]);
  const shared = retraceSixBoxLevelsV1({impulseStart: S(7346.75), impulseEnd: S(7434.5), levelType: "SUBMICRO_A_RETRACEMENT_OF_W5"});
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K]), SUB_SIX);
  assert.ok(s.levels.length === 6 && s.levels.every(l => l.ratio <= 1.618));
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH"]);
  assert.deepEqual(s.levels.map(l => l.touchedAtUtc ?? null), ["2026-12-21T14:50:00.000Z", "2026-12-21T14:50:00.000Z", "2026-12-21T15:10:00.000Z",
    "2026-12-22T12:50:00.000Z", "2026-12-22T15:00:00.000Z", null]);
  assert.deepEqual([s.lowSoFar.price + K, s.lowSoFar.timeAz], [7355.5, "09:20"]);
  assert.deepEqual([s.aWrongIf.price + K, s.aWrongIf.type, s.readerInvalidation.price + K, s.readerInvalidation.type], [7434.5, "CLOSE_ABOVE", 7434.5, "CLOSE_ABOVE"]);
  assert.deepEqual([s.next.rows[0].wave, s.next.rows[0].direction, s.next.rows[0].levels.length], ["B", "UP", 0]);
  assert.equal(s.killRule.ownerRemoved, true);
  assert.deepEqual([s.publishFromUtc, s.publishedAtUtc, s.levelsUpdate.id], [dec.effectiveFromUtc, dec.effectiveFromUtc, dec.id]);
});

test("readers: shown cards in ESH7; Engine 3 v7 / Engine 29 read Submicro A DOWN with six boxes; count gate: Minute and Submicro live", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), SUB_SIX.map(x => x[1]));
  assert.deepEqual(p.minute.levels.map(l => l.displayPrice), MIN_SIX.map(x => x[1]));
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.levels.length, r.levels[0].price, r.invalidation.price, r.invalidation.when], ["A", "DOWN", 6, 7413.75, 7434.5, "CLOSE_ABOVE"]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount], [true, "A", 6]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  assert.deepEqual(["minute", "submicro"].map(d => g.degreesChecked.find(x => x.degree === d)?.live), [true, true]);
});

test("touches after the decision: a low reaches Minute 0.236 and Submicro 1.000; close above 7434.50 voids Minute (ii) and Submicro A; close below 6922.25 kills Minute", () => {
  const a = touch([bar(T, S(7330), S(7310), S(7320))]);
  assert.deepEqual(a.minute.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual(a.submicro.levels.map(l => l.status), Array(6).fill("TOUCHED"));
  assert.deepEqual([a.minute.lowSoFar.price + K, a.submicro.lowSoFar.price + K], [7310, 7310]);
  const wick = touch([bar(T, S(7440), S(7380), S(7430))]);
  assert.deepEqual([wick.minute.countVoid, wick.submicro.countVoid], [undefined, undefined]);
  const c = touch([bar(T, S(7450), S(7430), S(7440))]);
  assert.deepEqual([c.minute.status, c.minute.countVoid.reason, c.minute.w1NotDone.status, c.submicro.countVoid.reason], ["MINUTE_I_NOT_DONE", "MINUTE_I_NOT_DONE", "BROKEN", "SUBMICRO_A_WRONG_CLOSE_ABOVE"]);
  const d = touch([bar(T, S(6930), S(6900), S(6910))]);
  assert.deepEqual([d.minute.status, d.minute.countDead.reason, d.minute.hardLimit.status], ["COUNT_DEAD", "MINUTE_II_CLOSE_BELOW_I_START", "BROKEN"]);
});
