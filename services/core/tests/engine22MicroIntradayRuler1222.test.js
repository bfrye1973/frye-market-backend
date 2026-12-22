// Engine 22 owner 12/22 10:50 / 10:54 AZ ("Whoever did the micro fibs did not do the intraday fibs. They did the long-term fibs." /
// "whoever writes the fibs, have them redo the fibs for micro now, for intraday level."). Decision micro-intraday-ruler-20261222,
// WAVE_RULES P3 Intraday ruler (PR #1053). MICRO card only: Micro A DOWN boxes move from the Minute (i) ruler 6922.25 -> 7434.50 to the
// Micro's own last swing = Submicro 1-5 up 7236.00 -> 7434.50 (198.50, ESH7). Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic bars.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, MICRO_INTRADAY_RULER_1222_DECISION_ID, MINUTE_I_END_SUBMICRO_SIX_1222_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1, applyMicroIntradayRuler1222V1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {buildTwoLaneCardsV1, withLanesOnCardsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === MICRO_INTRADAY_RULER_1222_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === MINUTE_I_END_SUBMICRO_SIX_1222_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
const MICRO_SIX = [[0.236, 7387.75], [0.382, 7358.75], [0.5, 7335.25], [0.618, 7311.75], [0.786, 7278.5], [1, 7236]];
const OLD_MICRO = [7313.5, 7238.75, 7178.5, 7118, 7031.75, 6922.25];

test("anchors load clean; decision carries the owner's words (10:50, 10:54), the ruler in ESH7, and a switch time after #1050", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz, dec.status, dec.degrees],
    ["whoever writes the fibs, have them redo the fibs for micro now, for intraday level.", "2026-12-22 10:54", "OWNER_APPROVED", ["micro"]]);
  assert.deepEqual(dec.ownerQuotes.map(q => q.az), ["2026-12-22 10:50", "2026-12-22 10:54"]);
  assert.deepEqual([dec.ruler.fromEsh7, dec.ruler.toEsh7, dec.ruler.lengthPts, dec.ruler.fromAz, dec.ruler.toAz], [7236, 7434.5, 198.5, "2026-12-18 06:40", "2026-12-21 07:30"]);
  assert.ok(T > Date.parse(prev.effectiveFromUtc));
});

test("before the decision: the 07:10 Micro card (Minute (i) ruler) unchanged; Minute / Submicro / Minor / Subminute never change", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual(b.micro.levels.map(l => l.price + K), OLD_MICRO);
  for (const d of ["minute", "submicro", "minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("Micro A DOWN: six boxes = retrace of the Micro wave 7236.00 -> 7434.50 (shared function); 1.000 = Micro wave start, display only", () => {
  const m = build(T + 60000).micro;
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.microIntradayRuler1222, m.submicroMicroADown1222], ["A", "DOWN", "MICRO_A_DOWN_AFTER_MINUTE_I_1222", true, true]);
  const shared = retraceSixBoxLevelsV1({impulseStart: S(7236), impulseEnd: S(7434.5), levelType: "MICRO_A_RETRACEMENT_OF_MICRO_WAVE"});
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), MICRO_SIX);
  assert.deepEqual(m.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.equal(m.levels[5].isHardLimit, false);
  assert.match(m.levels[5].displayLabel, /start of the Micro wave 7172\.25/); // stored frame; the dashboard shows 7236.00
  assert.deepEqual(m.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual(m.levels.slice(0, 2).map(l => l.touchBarStartUtc), ["2026-12-21T15:00:00.000Z", "2026-12-22T15:00:00.000Z"]);
  assert.deepEqual([m.lowSoFar.price + K, m.lowSoFar.dateAz, m.lowSoFar.timeAz], [7344.25, "2026-12-22", "10:30"]);
  // The ruler is on the card (P3 (4)).
  assert.deepEqual([m.ruler.degree, m.ruler.from.price + K, m.ruler.to.price + K, m.ruler.length, m.w1.length], ["micro", 7236, 7434.5, 198.5, 198.5]);
  assert.equal(m.rulerLabel, "measured from 7172.25 → 7370.75, 198.50 pts, Micro wave = Submicro 1–5");
  assert.ok(m.levelsLabel.includes(m.rulerLabel));
  // Unchanged: wrong-if, NEXT, parent count-dead line, stop line.
  assert.deepEqual([m.aWrongIf.price + K, m.aWrongIf.type, m.readerInvalidation.price + K, m.mustHold.price + K], [7434.5, "CLOSE_ABOVE", 7434.5, 7434.5]);
  assert.deepEqual([m.hardLimit.price + K, m.hardLimit.type], [6922.25, "CLOSE_BELOW"]);
  assert.deepEqual([m.next.rows.length, m.next.rows[0].wave, m.next.rows[0].direction, m.next.rows[0].levels.length], [1, "B", "UP", 0]);
  assert.equal(m.killRule.ownerRemoved, true);
  assert.deepEqual([m.publishFromUtc, m.publishedAtUtc, m.levelsUpdate.id], [dec.effectiveFromUtc, dec.effectiveFromUtc, dec.id]);
  assert.deepEqual(m.previousLevels.prices.map(p => p + K), OLD_MICRO);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(m)));
});

test("fail closed: ESH7 ruler not matching the anchors, or a box equal to a Minute box -> card unchanged", () => {
  const base = build(T + 60000), card = A.cardAnchorsAt(T + 60000), d = {...dec, fromMs: T, fromUtc: dec.effectiveFromUtc, rollCoefficient: K};
  const pre = {...base, micro: build(T - 60000).micro};
  assert.equal(applyMicroIntradayRuler1222V1(pre, card, {...d, ruler: {...dec.ruler, fromEsh7: 7236.25}}, T + 60000), pre);
  const clash = {...pre, minute: {...pre.minute, levels: [{price: S(7335.25)}]}};
  assert.equal(applyMicroIntradayRuler1222V1(clash, card, d, T + 60000), clash);
  assert.equal(applyMicroIntradayRuler1222V1(pre, card, {...d, rollCoefficient: null}, T + 60000), pre);
});

test("readers: shown Micro card in ESH7; two-lane owner lane boxes = the new six; Engine 3 v7 / Engine 29 Submicro reads unchanged; gate live", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.micro.levels.map(l => l.displayPrice), MICRO_SIX.map(x => x[1]));
  assert.deepEqual(p.micro.ruler.from.displayPrice, 7236);
  const two = buildTwoLaneCardsV1({cards: p, bars10m: [], evaluationTimeMs: t, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"}});
  const own = two.degrees.micro.owner;
  assert.equal(own.available, true, own.reason);
  assert.deepEqual(own.boxes.map(b => [b.ratio, b.price + K, b.displayOnly]), MICRO_SIX.map(([r, x], i) => [r, x, i === 5]));
  const laned = withLanesOnCardsV1(cw, two).ownerNov29LowerDegree.micro.lanes;
  assert.deepEqual(laned.owner.boxes.map(b => b.displayPrice), MICRO_SIX.map(x => x[1]));
  const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  assert.equal(r.read, true, r.reasonIfNot);
  assert.deepEqual([r.wave, r.levels.length, r.levels[0].price], ["A", 6, 7413.75]);
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount], [true, "A", 6]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  assert.equal(g.degreesChecked.find(x => x.degree === "micro")?.live, true);
});

test("touches after the decision: a low at 7330 touches 0.5; close above 7434.50 = Micro A wrong; close below 6922.25 = count dead", () => {
  const a = touch([bar(T, S(7340), S(7330), S(7335))]);
  assert.deepEqual(a.micro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.equal(a.micro.lowSoFar.price + K, 7330);
  const c = touch([bar(T, S(7450), S(7430), S(7440))]);
  assert.equal(c.micro.countVoid.reason, "MICRO_A_WRONG_CLOSE_ABOVE");
  const d = touch([bar(T, S(6930), S(6900), S(6910))]);
  assert.deepEqual([d.micro.status, d.micro.countDead.reason], ["COUNT_DEAD", "MICRO_A_CLOSE_BELOW_I_START"]);
});
