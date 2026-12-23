// Engine 22 owner 12/22 18:50-18:55 AZ (Recorder session): "Wave C  submicro ended" / "B major ended" + yes to: Submicro C end 7398.75;
// Micro B done, Micro C DOWN running; Submicro A DOWN from 7398.75 inside Micro C. Decision micro-c-submicro-a-20261222.
// MICRO: B UP complete 7344.25 -> 7398.75, C DOWN six boxes (c = a 90.25 from the B end). SUBMICRO: C UP complete 7368.00 -> 7398.75,
// A DOWN six boxes (retrace of Submicro C, 30.75). Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic bars.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, MICRO_C_SUBMICRO_A_1222_DECISION_ID, MICRO_B_SUBMICRO_ABC_1222_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1, applyMicroCSubmicroA1222V1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {buildTwoLaneCardsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === MICRO_C_SUBMICRO_A_1222_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === MICRO_B_SUBMICRO_ABC_1222_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
const MICRO_C_SIX = [[0.618, 7343], [0.786, 7327.75], [1, 7308.5], [1.272, 7284], [1.382, 7274], [1.618, 7252.75]];
const SUB_A_SIX = [[0.236, 7391.5], [0.382, 7387], [0.5, 7383.5], [0.618, 7379.75], [0.786, 7374.5], [1, 7368]];

test("anchors load clean; decision carries the owner's words, both rulers in ESH7, a switch after #1061", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz, dec.status, dec.degrees], ["Wave C  submicro ended", "2026-12-22 18:50", "OWNER_APPROVED", ["micro", "submicro"]]);
  const m = dec.rulers.micro, s = dec.rulers.submicro;
  assert.deepEqual([m.fromEsh7, m.toEsh7, m.projectFromEsh7, m.lengthPts], [7434.5, 7344.25, 7398.75, 90.25]);
  assert.deepEqual([s.fromEsh7, s.toEsh7, s.lengthPts], [7368, 7398.75, 30.75]);
  assert.ok(T > Date.parse(prev.effectiveFromUtc) && T >= Date.parse(dec.publishFromUtc));
  const card = A.cardAnchorsAt(T + 60000);
  for (const r of ["micro.r1222.b.end", "submicro.r1222.c.end"]) assert.deepEqual([card[r].price + K, card[r].dateAz, card[r].timeAz], [7398.75, "2026-12-22", "16:10"], r);
});

test("before the switch: the Micro B UP / Submicro C UP cards unchanged; Minute / Minor / Subminute never change", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([b.micro.activeWave, b.micro.direction, b.submicro.activeWave, b.submicro.direction], ["B", "UP", "C", "UP"]);
  for (const d of ["minute", "minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("MICRO C DOWN: B complete 7344.25 -> 7398.75; six boxes c = a x ratio from the B end; cap 1.618; wrong if close above 7398.75", () => {
  const m = build(T + 60000).micro, b = build(T - 60000).micro;
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.microCSubmicroA1222], ["C", "DOWN", "MICRO_C_DOWN_AFTER_B_COMPLETE_1222", true]);
  assert.equal(m.microBSubmicroAbc1222, undefined); // the B UP touch block no longer runs on it
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), MICRO_C_SIX);
  assert.ok(m.levels.length === 6 && m.levels.every(l => l.ratio <= 1.618));
  assert.deepEqual(m.levels.map(l => l.status), ["WATCH", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual([m.lowSoFar.price + K, m.lowSoFar.timeAz], [7366.25, "19:00"]);
  assert.deepEqual(m.waves.map(w => [w.wave, w.direction, w.from.price + K, w.to ? w.to.price + K : null, w.status]),
    [["A", "DOWN", 7434.5, 7344.25, "COMPLETE"], ["B", "UP", 7344.25, 7398.75, "COMPLETE"], ["C", "DOWN", 7398.75, null, "DEVELOPING"]]);
  assert.deepEqual([m.bComplete.length, m.ruler.length, m.ruler.projectedFrom.price + K], [54.5, 90.25, 7398.75]);
  assert.ok(m.levelsLabel.includes(m.rulerLabel));
  assert.deepEqual([m.readerInvalidation.price + K, m.readerInvalidation.type, m.mustHold.type], [7398.75, "CLOSE_ABOVE", "CLOSE_ABOVE"]);
  assert.deepEqual(m.hardLimit, b.hardLimit);
  assert.deepEqual(m.killRule, b.killRule);
  assert.equal(m.next.rows[0].levels.length, 0);
  assert.deepEqual([m.publishFromUtc, m.ownerDecision.fromUtc], ["2026-12-23T01:55:00Z", dec.effectiveFromUtc]);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(m)));
});

test("SUBMICRO A DOWN inside Micro C: C UP complete 7368.00 -> 7398.75; six boxes = shared retrace of C; recorded touches", () => {
  const s = build(T + 60000).submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.parentDegree, s.parentWave], ["A", "DOWN", "SUBMICRO_A_DOWN_IN_MICRO_C_1222", "micro", "C"]);
  assert.deepEqual([s.cUpComplete.from.price + K, s.cUpComplete.to.price + K, s.cUpComplete.length], [7368, 7398.75, 30.75]);
  const shared = retraceSixBoxLevelsV1({impulseStart: S(7368), impulseEnd: S(7398.75), levelType: "SUBMICRO_A_RETRACEMENT_OF_SUBMICRO_C"});
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K]), SUB_A_SIX);
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED"]);
  assert.deepEqual(s.waves.map(w => [w.wave, w.direction, w.status]), [["A", "DOWN", "DEVELOPING"], ["B", "UP", "NEXT"], ["C", "DOWN", "NEXT"]]);
  assert.deepEqual([s.readerInvalidation.price + K, s.readerInvalidation.type], [7398.75, "CLOSE_ABOVE"]);
  assert.deepEqual([s.next.rows[0].wave, s.next.rows[0].direction], ["B", "UP"]);
  const c = build(T + 60000), micro = new Set(c.micro.levels.map(l => l.price)), minute = new Set((c.minute.levels ?? []).map(l => l.price));
  assert.ok(s.levels.every(l => !micro.has(l.price) && !minute.has(l.price)));
  assert.ok(c.micro.levels.every(l => !minute.has(l.price)));
  assert.ok(s.ruler.length < c.micro.ruler.length);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(s)));
});

test("fail closed: ruler not matching the anchors, two different end points, a box equal to a Minute box, a missing point", () => {
  const card = A.cardAnchorsAt(T + 60000), pre = build(T - 60000);
  const d = {...dec, fromMs: T, fromUtc: dec.effectiveFromUtc, publishUtc: dec.publishFromUtc, rollCoefficient: K, quotes: dec.ownerQuotes};
  assert.notEqual(applyMicroCSubmicroA1222V1(pre, card, d, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1222V1(pre, card, {...d, rulers: {...dec.rulers, micro: {...dec.rulers.micro, projectFromEsh7: 7399}}}, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1222V1(pre, card, {...d, rulers: {...dec.rulers, submicro: {...dec.rulers.submicro, lengthPts: 31}}}, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1222V1(pre, card, {...d, rulers: {...dec.rulers, micro: {...dec.rulers.micro, ratios: [0.618, 2]}}}, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1222V1(pre, {...card, "submicro.r1222.c.end": {...card["submicro.r1222.c.end"], price: card["submicro.r1222.c.end"].price + 1}}, d, T + 60000), pre);
  const clash = {...pre, minute: {...pre.minute, levels: [{price: S(7343)}]}};
  assert.equal(applyMicroCSubmicroA1222V1(clash, card, d, T + 60000), clash);
  assert.equal(applyMicroCSubmicroA1222V1(pre, {...card, "micro.r1222.b.end": undefined}, d, T + 60000), pre);
  assert.equal(applyMicroCSubmicroA1222V1(pre, card, d, T - 60000), pre);
});

test("readers: ESH7 on the shown cards; owner lanes C DOWN / A DOWN; Engine 3 v7 / v8 / Engine 29; gate live", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.micro.levels.map(l => l.displayPrice), MICRO_C_SIX.map(x => x[1]));
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), SUB_A_SIX.map(x => x[1]));
  const two = buildTwoLaneCardsV1({cards: p, bars10m: [], evaluationTimeMs: t, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"}});
  const om = two.degrees.micro.owner, os = two.degrees.submicro.owner;
  assert.equal(om.available, true, om.reason);
  assert.deepEqual([om.wave, om.direction, om.status, om.from.price + K, om.wrongIf.price + K], ["C", "DOWN", "RUNNING", 7398.75, 7398.75]);
  assert.deepEqual(om.boxes.map(b => [b.ratio, b.price + K]), MICRO_C_SIX);
  assert.equal(os.available, true, os.reason);
  assert.deepEqual([os.wave, os.direction, os.status, os.from.price + K, os.expectedNext.text, os.wrongIf.price + K], ["A", "DOWN", "RUNNING", 7398.75, "B UP", 7398.75]);
  assert.deepEqual(os.boxes.map(b => [b.ratio, b.price + K]), SUB_A_SIX);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.levels.length], ["A", 6]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount, e.levels.map(l => l.price)], [true, "A", 6, SUB_A_SIX.map(x => x[1])]);
  const mr = readMicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  assert.equal(mr.read, true, mr.reason);
  assert.deepEqual([mr.wave, mr.direction, mr.broken], ["C", "DOWN", false]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  for (const d of ["micro", "submicro"]) assert.equal(g.degreesChecked.find(x => x.degree === d)?.live, true, d);
});

test("touches after the switch: lows touch boxes / lower low so far; close above 7398.75 = both counts wrong; a wick alone is not", () => {
  const a = touch([bar(T, S(7350), S(7340), S(7345))]);
  assert.deepEqual(a.micro.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.equal(a.micro.lowSoFar.price + K, 7340);
  assert.deepEqual([a.micro.countVoid ?? null, a.submicro.countVoid ?? null], [null, null]);
  const b = touch([bar(T, S(7402), S(7390), S(7400))]);
  assert.deepEqual([b.micro.countVoid?.reason, b.submicro.countVoid?.reason, b.micro.status], ["MICRO_C_WRONG_CLOSE_ABOVE", "SUBMICRO_A_WRONG_CLOSE_ABOVE", "COUNT_VOID"]);
  const n = touch([bar(T, S(7402), S(7390), S(7397))]);
  assert.deepEqual([n.micro.countVoid ?? null, n.submicro.countVoid ?? null], [null, null]);
});
