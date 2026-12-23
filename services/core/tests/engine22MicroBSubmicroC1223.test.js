// Engine 22 owner 12/23 07:59 AZ ("Yes, you are correct. Price ran to 7413. It tried to to talk more liquidity", relayed by the Engine 22
// Manager, to "drop #1067 and build Micro B still going up instead"). Decision micro-b-submicro-c-20261223. MICRO: B UP still running from
// 7344.25 (a 7398.75 / b 7353.75 / c up); six boxes = retrace of Micro A 90.25. SUBMICRO: C UP from 7353.75 = a 54.50 x ratio from b;
// the 1.618 box 7442.00 is past the Micro A start 7434.50 -> kept, NOT ALLOWED (display only). Live anchors file; synthetic bars.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, MICRO_B_SUBMICRO_C_1223_DECISION_ID, MICRO_C_SUBMICRO_A_1222_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1, applyMicroBSubmicroC1223V1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {buildTwoLaneCardsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === MICRO_B_SUBMICRO_C_1223_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === MICRO_C_SUBMICRO_A_1222_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
const MICRO_B_SIX = [[0.236, 7365.5], [0.382, 7378.75], [0.5, 7389.5], [0.618, 7400], [0.786, 7415.25], [1, 7434.5]];
const SUB_C_SIX = [[0.618, 7387.5], [0.786, 7396.5], [1, 7408.25], [1.272, 7423], [1.382, 7429], [1.618, 7442]];

test("anchors load clean; owner's words (07:59) quoted; rulers in ESH7; switch after the 12/22 Micro C decision", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz, dec.status, dec.degrees],
    ["Yes, you are correct. Price ran to 7413. It tried to to talk more liquidity", "2026-12-23 07:59", "OWNER_APPROVED", ["micro", "submicro"]]);
  const m = dec.rulers.micro, s = dec.rulers.submicro;
  assert.deepEqual([m.fromEsh7, m.toEsh7, m.lengthPts], [7434.5, 7344.25, 90.25]);
  assert.deepEqual([s.fromEsh7, s.toEsh7, s.projectFromEsh7, s.lengthPts, s.projectFromAz], [7344.25, 7398.75, 7353.75, 54.5, "2026-12-22 19:30"]);
  assert.ok(T > Date.parse(prev.effectiveFromUtc) && T >= Date.parse(dec.publishFromUtc));
  const card = A.cardAnchorsAt(T + 60000), b = card["submicro.r1223.b.end"];
  assert.deepEqual([b.price + K, b.dateAz, b.timeAz], [7353.75, "2026-12-22", "19:30"]);
});

test("before the switch: 12/22 Micro C DOWN / Submicro A DOWN unchanged; Minute / Minor / Subminute never change", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([b.micro.activeWave, b.micro.direction, b.submicro.activeWave, b.submicro.direction], ["C", "DOWN", "A", "DOWN"]);
  for (const d of ["minute", "minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("MICRO B UP running: A complete; a / b / c inside; six boxes = retrace of A 90.25; wrong if close below 7344.25; NEXT C DOWN", () => {
  const m = build(T + 60000).micro, b = build(T - 60000).micro;
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.microBSubmicroAbc1222, m.microBSubmicroC1223, m.microCSubmicroA1222],
    ["B", "UP", "MICRO_B_UP_STILL_RUNNING_1223", true, true, undefined]);
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), MICRO_B_SIX);
  const shared = retraceSixBoxLevelsV1({impulseStart: S(7434.5), impulseEnd: S(7344.25), levelType: "X"});
  assert.deepEqual(m.levels.map(l => l.price), shared.map(l => l.price));
  assert.deepEqual(m.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.deepEqual(m.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH"]);
  assert.deepEqual([m.highSoFar.price + K, m.highSoFar.dateAz, m.highSoFar.timeAz], [7413.75, "2026-12-23", "07:40"]);
  assert.deepEqual(m.waves.map(w => [w.wave, w.direction, w.status, w.from ? w.from.price + K : null]),
    [["A", "DOWN", "COMPLETE", 7434.5], ["B", "UP", "DEVELOPING", 7344.25], ["C", "DOWN", "NEXT", null]]);
  assert.deepEqual(m.bLegs.map(l => [l.wave, l.direction, l.status, l.from.price + K, l.to ? l.to.price + K : null]),
    [["a", "UP", "COMPLETE", 7344.25, 7398.75], ["b", "DOWN", "COMPLETE", 7398.75, 7353.75], ["c", "UP", "DEVELOPING", 7353.75, null]]);
  assert.deepEqual([m.readerInvalidation.price + K, m.readerInvalidation.type], [7344.25, "CLOSE_BELOW"]);
  assert.deepEqual([m.next.rows[0].wave, m.next.rows[0].direction, m.next.rows[0].levels.length], ["C", "DOWN", 0]);
  assert.deepEqual([m.hardLimit, m.killRule], [b.hardLimit, b.killRule]);
  assert.deepEqual([m.publishFromUtc, m.ownerDecision.fromUtc], [dec.publishFromUtc, dec.effectiveFromUtc]);
  assert.ok(m.levelsLabel.includes(m.rulerLabel));
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(m)));
});

test("SUBMICRO C UP from 7353.75: c = a 54.50 x ratio; 1.618 7442.00 kept but NOT ALLOWED (past 7434.50); recorded touches", () => {
  const c = build(T + 60000), s = c.submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.parentDegree, s.parentWave], ["C", "UP", "SUBMICRO_C_UP_IN_MICRO_B_1223", "micro", "B"]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K]), SUB_C_SIX);
  assert.ok(s.levels.length === 6 && s.levels.every(l => l.ratio <= 1.618));
  assert.deepEqual(s.levels.map(l => l.notAllowed === true), [false, false, false, false, false, true]);
  assert.deepEqual(s.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.match(s.levels[5].displayLabel, /NOT ALLOWED/);
  assert.equal(s.limit.price + K, 7434.5);
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual(s.levels.slice(0, 3).map(l => l.touchBarStartUtc), ["2026-12-23T07:20:00.000Z", "2026-12-23T09:20:00.000Z", "2026-12-23T14:40:00.000Z"]);
  assert.equal(s.highSoFar.price + K, 7413.75);
  assert.deepEqual(s.waves.slice(0, 3).map(w => [w.wave, w.direction, w.status, w.from.price + K, w.to ? w.to.price + K : null]),
    [["A", "UP", "COMPLETE", 7344.25, 7398.75], ["B", "DOWN", "COMPLETE", 7398.75, 7353.75], ["C", "UP", "DEVELOPING", 7353.75, null]]);
  assert.deepEqual([s.readerInvalidation.price + K, s.readerInvalidation.type], [7353.75, "CLOSE_BELOW"]);
  assert.deepEqual([s.next.rows[0].mark, s.next.rows[0].direction, s.next.rows[0].levels.length], ["Micro C", "DOWN", 0]);
  const micro = new Set(c.micro.levels.map(l => l.price)), minute = new Set((c.minute.levels ?? []).map(l => l.price));
  assert.ok(s.levels.every(l => !micro.has(l.price) && !minute.has(l.price)) && c.micro.levels.every(l => !minute.has(l.price)));
  assert.ok(s.ruler.length < c.micro.ruler.length);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(s)));
});

test("fail closed: ruler mismatch, ratio above 1.618, box clash, missing point, before the switch -> cards unchanged", () => {
  const card = A.cardAnchorsAt(T + 60000), pre = build(T - 60000);
  const d = {...dec, fromMs: T, fromUtc: dec.effectiveFromUtc, publishUtc: dec.publishFromUtc, rollCoefficient: K, quotes: dec.ownerQuotes,
    recordedTouches: dec.recordedTouches, recordedHighSoFar: dec.recordedHighSoFar};
  assert.notEqual(applyMicroBSubmicroC1223V1(pre, card, d, T + 60000), pre);
  assert.equal(applyMicroBSubmicroC1223V1(pre, card, {...d, rulers: {...dec.rulers, submicro: {...dec.rulers.submicro, projectFromEsh7: 7354}}}, T + 60000), pre);
  assert.equal(applyMicroBSubmicroC1223V1(pre, card, {...d, rulers: {...dec.rulers, submicro: {...dec.rulers.submicro, ratios: [0.618, 2]}}}, T + 60000), pre);
  assert.equal(applyMicroBSubmicroC1223V1(pre, card, {...d, rulers: {...dec.rulers, micro: {...dec.rulers.micro, lengthPts: 90}}}, T + 60000), pre);
  const clash = {...pre, minute: {...pre.minute, levels: [{price: S(7408.25)}]}};
  assert.equal(applyMicroBSubmicroC1223V1(clash, card, d, T + 60000), clash);
  assert.equal(applyMicroBSubmicroC1223V1(pre, {...card, "submicro.r1223.b.end": undefined}, d, T + 60000), pre);
  assert.equal(applyMicroBSubmicroC1223V1(pre, card, d, T - 60000), pre);
});

test("readers: ESH7 on the shown cards; owner lanes B UP / C UP; Engine 3 v7 / v8 / Engine 29; gate live", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.micro.levels.map(l => l.displayPrice), MICRO_B_SIX.map(x => x[1]));
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), SUB_C_SIX.map(x => x[1]));
  const two = buildTwoLaneCardsV1({cards: p, bars10m: [], evaluationTimeMs: t, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"}});
  const om = two.degrees.micro.owner, os = two.degrees.submicro.owner;
  assert.equal(om.available, true, om.reason);
  assert.deepEqual([om.wave, om.direction, om.status, om.from.price + K, om.wrongIf.price + K], ["B", "UP", "RUNNING", 7344.25, 7344.25]);
  assert.equal(os.available, true, os.reason);
  assert.deepEqual([os.wave, os.direction, os.status, os.from.price + K, os.wrongIf.price + K], ["C", "UP", "RUNNING", 7353.75, 7353.75]);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.equal(r.wave, "C");
    assert.ok(!r.levels.some(l => l.price === S(7442) || l.price === 7442), "NOT ALLOWED box is never a level for Engine 3");
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.equal(e.available, true);
  const mr = readMicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  assert.equal(mr.read, true, mr.reason);
  assert.deepEqual([mr.wave, mr.direction, mr.broken], ["B", "UP", false]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  for (const d of ["micro", "submicro"]) assert.equal(g.degreesChecked.find(x => x.degree === d)?.live, true, d);
});

test("touches after the switch: highs touch boxes / raise high so far; close below 7353.75 = Submicro wrong; below 7344.25 = both; wick alone not", () => {
  const a = touch([bar(T, S(7424), S(7410), S(7420))]);
  assert.deepEqual(a.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH"]);
  assert.equal(a.submicro.highSoFar.price + K, 7424);
  assert.deepEqual(a.micro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH"]);
  const b = touch([bar(T, S(7360), S(7350), S(7352))]);
  assert.deepEqual([b.micro.countVoid ?? null, b.submicro.countVoid?.reason], [null, "SUBMICRO_C_WRONG_CLOSE_BELOW"]);
  const c = touch([bar(T, S(7350), S(7340), S(7342))]);
  assert.deepEqual([c.micro.countVoid?.reason, c.submicro.countVoid?.reason], ["MICRO_B_WRONG_CLOSE_BELOW", "SUBMICRO_C_WRONG_CLOSE_BELOW"]);
  const n = touch([bar(T, S(7360), S(7340), S(7356))]);
  assert.deepEqual([n.micro.countVoid ?? null, n.submicro.countVoid ?? null], [null, null]);
});
