// Engine 22 owner 12/23 06:53-06:54 AZ ("iam liking idea 2" / "Yeah", relayed by the Engine 22 Manager). Decision
// micro-c-submicro-a-7406-20261223. MICRO: B UP complete 7344.25 -> 7406.50 (a 7398.75 / b 7353.75 / c 7406.50); C DOWN six boxes =
// Micro A (90.25) x ratio from the B end 7406.50. SUBMICRO: A DOWN inside Micro C, six boxes = retrace of the a-b-c up 7344.25 -> 7406.50.
// Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic bars.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, MICRO_C_SUBMICRO_A_1223_DECISION_ID, MICRO_C_SUBMICRO_A_1222_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1, applyMicroCSubmicroA1223V1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {buildTwoLaneCardsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === MICRO_C_SUBMICRO_A_1223_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === MICRO_C_SUBMICRO_A_1222_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
// Computed by hand: 7406.50 - 90.25 x ratio, 0.25 rounding (stored then + 63.75).
const MICRO_C_SIX = [[0.618, 7350.75], [0.786, 7335.5], [1, 7316.25], [1.272, 7291.75], [1.382, 7281.75], [1.618, 7260.5]];
const SUB_A_SIX = [[0.236, 7391.75], [0.382, 7382.75], [0.5, 7375.5], [0.618, 7368], [0.786, 7357.5], [1, 7344.25]];

test("anchors load clean; decision carries the owner's words (06:53 / 06:54), rulers in ESH7, switch after 12/22 Micro C", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz, dec.status, dec.degrees], ["Yeah", "2026-12-23 06:54", "OWNER_APPROVED", ["micro", "submicro"]]);
  assert.deepEqual(dec.ownerQuotes.map(q => q.quote), ["iam liking idea 2", "Yeah"]);
  const m = dec.rulers.micro, s = dec.rulers.submicro;
  assert.deepEqual([m.fromEsh7, m.toEsh7, m.projectFromEsh7, m.lengthPts, m.projectFromAz], [7434.5, 7344.25, 7406.5, 90.25, "2026-12-23 06:30"]);
  assert.deepEqual([s.fromEsh7, s.toEsh7, s.lengthPts], [7344.25, 7406.5, 62.25]);
  assert.ok(T > Date.parse(prev.effectiveFromUtc) && T >= Date.parse(dec.publishFromUtc));
  const card = A.cardAnchorsAt(T + 60000);
  assert.deepEqual([card["micro.r1223.b.end"].price + K, card["micro.r1223.b.end"].dateAz, card["micro.r1223.b.end"].timeAz], [7406.5, "2026-12-23", "06:30"]);
  assert.deepEqual([card["submicro.r1223.b.end"].price + K, card["submicro.r1223.b.end"].dateAz, card["submicro.r1223.b.end"].timeAz], [7353.75, "2026-12-22", "19:30"]);
});

test("before the switch: 12/22 Micro C / Submicro A from 7398.75 unchanged; Minute / Minor / Subminute never change", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([b.micro.stage, b.submicro.stage, b.micro.readerInvalidation.price + K], ["MICRO_C_DOWN_AFTER_B_COMPLETE_1222", "SUBMICRO_A_DOWN_IN_MICRO_C_1222", 7398.75]);
  for (const d of ["minute", "minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("MICRO C DOWN from 7406.50: B = a-b-c 7398.75 / 7353.75 / 7406.50; six boxes; cap 1.618; wrong if close above 7406.50", () => {
  const m = build(T + 60000).micro, b = build(T - 60000).micro;
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.microCSubmicroA1223], ["C", "DOWN", "MICRO_C_DOWN_FROM_B_ABC_END_1223", true]);
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), MICRO_C_SIX);
  assert.ok(m.levels.length === 6 && m.levels.every(l => l.ratio <= 1.618 && l.status === "WATCH"));
  assert.deepEqual([m.lowSoFar.price + K, m.lowSoFar.timeAz], [7380.75, "06:40"]);
  assert.deepEqual(m.waves.map(w => [w.wave, w.direction, w.status, w.from.price + K, w.to ? w.to.price + K : null]),
    [["A", "DOWN", "COMPLETE", 7434.5, 7344.25], ["B", "UP", "COMPLETE", 7344.25, 7406.5], ["C", "DOWN", "DEVELOPING", 7406.5, null]]);
  assert.deepEqual(m.bComplete.legs.map(p => p.price + K), [7344.25, 7398.75, 7353.75, 7406.5]);
  assert.deepEqual([m.ruler.length, m.ruler.projectedFrom.price + K], [90.25, 7406.5]);
  assert.deepEqual([m.readerInvalidation.price + K, m.readerInvalidation.type, m.mustHold.price + K], [7406.5, "CLOSE_ABOVE", 7406.5]);
  assert.deepEqual([m.hardLimit, m.killRule], [b.hardLimit, b.killRule]);
  assert.deepEqual([m.publishFromUtc, m.ownerDecision.fromUtc], [dec.publishFromUtc, dec.effectiveFromUtc]);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(m)));
});

test("SUBMICRO A DOWN from 7406.50: shared retrace of 7344.25 -> 7406.50 (62.25); 06:40 touches recorded; 1.000 display only", () => {
  const c = build(T + 60000), s = c.submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.parentDegree, s.parentWave], ["A", "DOWN", "SUBMICRO_A_DOWN_IN_MICRO_C_1223", "micro", "C"]);
  const shared = retraceSixBoxLevelsV1({impulseStart: S(7344.25), impulseEnd: S(7406.5), levelType: "X"});
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K]), SUB_A_SIX);
  assert.deepEqual(s.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual([s.lowSoFar.price + K, s.ruler.length, s.readerInvalidation.price + K], [7380.75, 62.25, 7406.5]);
  assert.deepEqual([s.next.rows[0].wave, s.next.rows[0].direction, s.next.rows[0].levels.length], ["B", "UP", 0]);
  const micro = new Set(c.micro.levels.map(l => l.price)), minute = new Set((c.minute.levels ?? []).map(l => l.price));
  assert.ok(s.levels.every(l => !micro.has(l.price) && !minute.has(l.price)) && c.micro.levels.every(l => !minute.has(l.price)));
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(s)));
});

test("fail closed: ruler mismatch, ratio above 1.618, missing point, before the switch -> cards unchanged", () => {
  const card = A.cardAnchorsAt(T + 60000), pre = build(T - 60000);
  const d = {...dec, fromMs: T, fromUtc: dec.effectiveFromUtc, publishUtc: dec.publishFromUtc, rollCoefficient: K, quotes: dec.ownerQuotes};
  assert.notEqual(applyMicroCSubmicroA1223V1(pre, card, d, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1223V1(pre, card, {...d, rulers: {...dec.rulers, micro: {...dec.rulers.micro, projectFromEsh7: 7406}}}, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1223V1(pre, card, {...d, rulers: {...dec.rulers, micro: {...dec.rulers.micro, ratios: [0.618, 2]}}}, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1223V1(pre, card, {...d, rulers: {...dec.rulers, submicro: {...dec.rulers.submicro, lengthPts: 62}}}, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1223V1(pre, {...card, "submicro.r1223.b.end": undefined}, d, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1223V1(pre, card, d, T - 60000), pre);
});

test("readers: ESH7 on the shown cards; owner lanes C DOWN / A DOWN from 7406.50; Engine 3 v7 / v8 / Engine 29; gate live", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.micro.levels.map(l => l.displayPrice), MICRO_C_SIX.map(x => x[1]));
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), SUB_A_SIX.map(x => x[1]));
  const two = buildTwoLaneCardsV1({cards: p, bars10m: [], evaluationTimeMs: t, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"}});
  const om = two.degrees.micro.owner, os = two.degrees.submicro.owner;
  assert.equal(om.available, true, om.reason);
  assert.deepEqual([om.wave, om.direction, om.status, om.from.price + K, om.wrongIf.price + K], ["C", "DOWN", "RUNNING", 7406.5, 7406.5]);
  assert.equal(os.available, true, os.reason);
  assert.deepEqual([os.wave, os.direction, os.status, os.from.price + K, os.expectedNext.text, os.wrongIf.price + K], ["A", "DOWN", "RUNNING", 7406.5, "B UP", 7406.5]);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.equal(r.wave, "A");
  }
  assert.equal(readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"}).available, true);
  const mr = readMicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  assert.equal(mr.read, true, mr.reason);
  assert.deepEqual([mr.wave, mr.direction, mr.broken], ["C", "DOWN", false]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  for (const d of ["micro", "submicro"]) assert.equal(g.degreesChecked.find(x => x.degree === d)?.live, true, d);
});

test("touches after the switch: lows touch boxes; close above 7406.50 = both counts wrong; close 7400 (old line) or a wick alone is not", () => {
  const a = touch([bar(T, S(7380), S(7366), S(7370))]);
  assert.deepEqual(a.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH"]);
  assert.equal(a.submicro.lowSoFar.price + K, 7366);
  assert.deepEqual(a.micro.levels.map(l => l.status), ["WATCH", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  const b = touch([bar(T, S(7360), S(7334), S(7340))]);
  assert.deepEqual(b.micro.levels.map(l => l.status).slice(0, 3), ["TOUCHED", "TOUCHED", "WATCH"]);
  const c = touch([bar(T, S(7410), S(7400), S(7408))]);
  assert.deepEqual([c.micro.countVoid?.reason, c.submicro.countVoid?.reason], ["MICRO_C_WRONG_CLOSE_ABOVE", "SUBMICRO_A_WRONG_CLOSE_ABOVE"]);
  const n = touch([bar(T, S(7410), S(7395), S(7400))]);
  assert.deepEqual([n.micro.countVoid ?? null, n.submicro.countVoid ?? null], [null, null]);
});
