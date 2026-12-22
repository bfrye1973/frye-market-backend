// Engine 22 owner 12/22 14:32-14:54 AZ ("Remember, for the submicro, you need an ABC up, like I just did, for every move in the micro." /
// "Most of the time, you always see them ending on 0.618 to give you a heads up." / "Submicro A is done." / "And micro A is done. So the
// best way to do this is update B up on micro, and that will tell you where C submicro should end."). Decision micro-b-submicro-abc-20261222.
// MICRO: A DOWN complete 7434.50 -> 7344.25, B UP six boxes (retrace of A). SUBMICRO: A DOWN complete; A-B-C up inside Micro B, C running,
// c = a (42.50) from the B end 7368.00. Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic bars.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, MICRO_B_SUBMICRO_ABC_1222_DECISION_ID, MICRO_INTRADAY_RULER_1222_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1, applyMicroBSubmicroAbc1222V1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {buildTwoLaneCardsV1, withLanesOnCardsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === MICRO_B_SUBMICRO_ABC_1222_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === MICRO_INTRADAY_RULER_1222_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
const MICRO_B_SIX = [[0.236, 7365.5], [0.382, 7378.75], [0.5, 7389.5], [0.618, 7400], [0.786, 7415.25], [1, 7434.5]];
const SUB_C_SIX = [[0.618, 7394.25], [0.786, 7401.5], [1, 7410.5], [1.272, 7422], [1.382, 7426.75], [1.618, 7436.75]];

test("anchors load clean; decision carries the owner's words (14:32 ... 14:54), both rulers in ESH7, a switch after #1054", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuoteAz, dec.status, dec.degrees, dec.publishFromUtc], ["2026-12-22 14:52", "OWNER_APPROVED", ["micro", "submicro"], "2026-12-22T21:52:00Z"]);
  assert.match(dec.ownerQuote, /update B up on micro/);
  assert.deepEqual(dec.ownerQuotes.map(q => q.az.slice(0, 16)), ["2026-12-22 14:32", "2026-12-22 14:40", "2026-12-22 14:45", "2026-12-22 14:50", "2026-12-22 14:52", "2026-12-22 14:54", "2026-12-22 15:15"]);
  const m = dec.rulers.micro, s = dec.rulers.submicro;
  assert.deepEqual([m.fromEsh7, m.toEsh7, m.lengthPts, m.fromAz, m.toAz], [7434.5, 7344.25, 90.25, "2026-12-21 07:30", "2026-12-22 10:30"]);
  assert.deepEqual([s.fromEsh7, s.toEsh7, s.projectFromEsh7, s.lengthPts, s.toAz, s.projectFromAz], [7344.25, 7386.75, 7368, 42.5, "2026-12-22 11:40", "2026-12-22 13:10"]);
  assert.ok(T > Date.parse(prev.effectiveFromUtc) && T >= Date.parse(dec.publishFromUtc));
  const card = A.cardAnchorsAt(T + 60000);
  assert.deepEqual(["micro.r1222.a.end", "submicro.r1222.a.end", "submicro.r1222.b.end"].map(r => [card[r].price + K, card[r].dateAz, card[r].timeAz]),
    [[7344.25, "2026-12-22", "10:30"], [7386.75, "2026-12-22", "11:40"], [7368, "2026-12-22", "13:10"]]);
});

test("before the switch: the Micro A DOWN and Submicro A DOWN cards unchanged; Minute / Minor / Subminute never change", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([b.micro.activeWave, b.micro.direction, b.micro.microIntradayRuler1222], ["A", "DOWN", true]);
  assert.deepEqual([b.submicro.activeWave, b.submicro.direction], ["A", "DOWN"]);
  for (const d of ["minute", "minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("MICRO B UP: A complete 7434.50 -> 7344.25; six boxes = shared retrace of A; 1.000 = A start, display only; ruler on the card", () => {
  const m = build(T + 60000).micro, b = build(T - 60000).micro;
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.microBSubmicroAbc1222], ["B", "UP", "MICRO_B_UP_AFTER_A_COMPLETE_1222", true]);
  assert.equal(m.submicroMicroADown1222, undefined); // the A DOWN touch block no longer runs on it
  const shared = retraceSixBoxLevelsV1({impulseStart: S(7434.5), impulseEnd: S(7344.25), levelType: "MICRO_B_RETRACEMENT_OF_MICRO_A"});
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), MICRO_B_SIX);
  assert.deepEqual(m.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.equal(m.levels[5].isHardLimit, false);
  assert.deepEqual(m.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual(m.levels.slice(0, 3).map(l => l.touchBarStartUtc), ["2026-12-22T18:20:00.000Z", "2026-12-22T18:40:00.000Z", "2026-12-22T20:50:00.000Z"]);
  assert.deepEqual([m.highSoFar.price + K, m.highSoFar.timeAz], [7389.75, "13:50"]);
  assert.deepEqual([m.aComplete.status, m.aComplete.from.price + K, m.aComplete.to.price + K, m.aComplete.length], ["COMPLETE", 7434.5, 7344.25, 90.25]);
  assert.deepEqual(m.waves.map(w => [w.wave, w.direction, w.status]), [["A", "DOWN", "COMPLETE"], ["B", "UP", "DEVELOPING"], ["C", "DOWN", "NEXT"]]);
  assert.deepEqual([m.ruler.degree, m.ruler.from.price + K, m.ruler.to.price + K, m.ruler.length], ["micro", 7434.5, 7344.25, 90.25]);
  assert.equal(m.rulerLabel, "measured from 7370.75 → 7280.50, 90.25 pts, Micro A"); // stored frame; the dashboard shows ESH7
  assert.ok(m.levelsLabel.includes(m.rulerLabel));
  // Wrong-if: a 10m close below the B start. Parent count-dead line and stop line carried unchanged.
  assert.deepEqual([m.readerInvalidation.price + K, m.readerInvalidation.type, m.mustHold.price + K, m.mustHold.type], [7344.25, "CLOSE_BELOW", 7344.25, "CLOSE_BELOW"]);
  assert.deepEqual(m.hardLimit, b.hardLimit);
  assert.equal(m.hardLimit.price + K, 6922.25);
  assert.deepEqual(m.killRule, b.killRule);
  assert.equal(m.killRule.ownerRemoved, true);
  assert.deepEqual([m.next.rows.length, m.next.rows[0].wave, m.next.rows[0].direction, m.next.rows[0].levels.length], [1, "C", "DOWN", 0]);
  assert.deepEqual([m.publishFromUtc, m.publishedAtUtc, m.ownerDecision.fromUtc], ["2026-12-22T21:52:00Z", "2026-12-22T21:52:00Z", dec.effectiveFromUtc]);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(m)));
});

test("SUBMICRO C UP inside Micro B: A DOWN complete; A-B-C up; six boxes c = a x ratio from B 7368.00; 0.618 heads-up; cap 1.618", () => {
  const s = build(T + 60000).submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.parentDegree, s.parentWave], ["C", "UP", "SUBMICRO_C_UP_IN_MICRO_B_1222", "micro", "B"]);
  assert.deepEqual([s.aDownComplete.status, s.aDownComplete.from.price + K, s.aDownComplete.to.price + K], ["COMPLETE", 7434.5, 7344.25]);
  assert.deepEqual(s.waves.slice(0, 3).map(w => [w.wave, w.direction, w.from.price + K, w.to ? w.to.price + K : null, w.status]),
    [["A", "UP", 7344.25, 7386.75, "COMPLETE"], ["B", "DOWN", 7386.75, 7368, "COMPLETE"], ["C", "UP", 7368, null, "DEVELOPING"]]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K]), SUB_C_SIX);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), SUB_C_SIX.map(([r]) => [r, Math.round((S(7368) + 42.5 * r) * 4) / 4]));
  assert.ok(s.levels.every(l => l.ratio <= 1.618) && s.levels.length === 6);
  assert.equal(s.levels.find(l => l.ratio === 0.618).headsUp, true);
  assert.match(s.levels.find(l => l.ratio === 0.618).displayLabel, /heads-up/);
  assert.deepEqual(s.levels.map(l => l.status), ["WATCH", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]); // high 7389.75 < 0.618 7394.25
  assert.deepEqual([s.highSoFar.price + K, s.highSoFar.timeAz], [7389.75, "13:50"]);
  assert.deepEqual([s.ruler.degree, s.ruler.length, s.ruler.projectedFrom.price + K], ["submicro", 42.5, 7368]);
  assert.ok(s.levelsLabel.includes(s.rulerLabel));
  assert.deepEqual([s.readerInvalidation.price + K, s.readerInvalidation.type], [7368, "CLOSE_BELOW"]);
  assert.deepEqual([s.next.rows[0].wave, s.next.rows[0].degree, s.next.rows[0].direction, s.next.rows[0].levels.length], ["C", "micro", "DOWN", 0]);
  assert.match(s.headline, /SUBMICRO C UP — inside Micro B UP/);
  // P3 Intraday ruler: no box shared with the Micro or the Minute card; Submicro ruler smaller than the Micro ruler.
  const c = build(T + 60000), micro = new Set(c.micro.levels.map(l => l.price)), minute = new Set((c.minute.levels ?? []).map(l => l.price));
  assert.ok(s.levels.every(l => !micro.has(l.price) && !minute.has(l.price)));
  assert.ok(c.micro.levels.every(l => !minute.has(l.price)));
  assert.ok(s.ruler.length < c.micro.ruler.length);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(s)));
});

test("fail closed: ESH7 ruler not matching the anchors, a box equal to a Minute box, a missing point -> cards unchanged", () => {
  const card = A.cardAnchorsAt(T + 60000), pre = build(T - 60000);
  const d = {...dec, fromMs: T, fromUtc: dec.effectiveFromUtc, publishUtc: dec.publishFromUtc, rollCoefficient: K, quotes: dec.ownerQuotes};
  assert.notEqual(applyMicroBSubmicroAbc1222V1(pre, card, d, T + 60000), pre);
  assert.equal(applyMicroBSubmicroAbc1222V1(pre, card, {...d, rulers: {...dec.rulers, micro: {...dec.rulers.micro, toEsh7: 7344.5}}}, T + 60000), pre);
  assert.equal(applyMicroBSubmicroAbc1222V1(pre, card, {...d, rulers: {...dec.rulers, submicro: {...dec.rulers.submicro, projectFromEsh7: 7368.25}}}, T + 60000), pre);
  assert.equal(applyMicroBSubmicroAbc1222V1(pre, card, {...d, rollCoefficient: null}, T + 60000), pre);
  assert.equal(applyMicroBSubmicroAbc1222V1(pre, card, {...d, rulers: {...dec.rulers, submicro: {...dec.rulers.submicro, ratios: [0.618, 2]}}}, T + 60000), pre);
  const clash = {...pre, minute: {...pre.minute, levels: [{price: S(7400)}]}};
  assert.equal(applyMicroBSubmicroAbc1222V1(clash, card, d, T + 60000), clash);
  assert.equal(applyMicroBSubmicroAbc1222V1(pre, {...card, "submicro.r1222.b.end": undefined}, d, T + 60000), pre);
  assert.equal(applyMicroBSubmicroAbc1222V1(pre, card, d, T - 60000), pre);
});

test("readers: ESH7 on the shown cards; two-lane owner lanes = B UP / C UP with the new boxes; Engine 3 v7 / v8 / Engine 29; gate live", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.micro.levels.map(l => l.displayPrice), MICRO_B_SIX.map(x => x[1]));
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), SUB_C_SIX.map(x => x[1]));
  const two = buildTwoLaneCardsV1({cards: p, bars10m: [], evaluationTimeMs: t, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"}});
  const om = two.degrees.micro.owner, os = two.degrees.submicro.owner;
  assert.equal(om.available, true, om.reason);
  assert.deepEqual([om.wave, om.direction, om.status, om.from.price + K, om.expectedNext.text, om.wrongIf.price + K], ["B", "UP", "RUNNING", 7344.25, "C DOWN", 7344.25]);
  assert.deepEqual(om.boxes.map(b => [b.ratio, b.price + K, b.displayOnly]), MICRO_B_SIX.map(([r, x], i) => [r, x, i === 5]));
  assert.equal(os.available, true, os.reason);
  assert.deepEqual([os.wave, os.direction, os.status, os.from.price + K, os.expectedNext.text, os.wrongIf.price + K], ["C", "UP", "RUNNING", 7368, "C DOWN", 7368]);
  assert.deepEqual(os.boxes.map(b => [b.ratio, b.price + K]), SUB_C_SIX);
  const laned = withLanesOnCardsV1(cw, two).ownerNov29LowerDegree;
  assert.deepEqual(laned.submicro.lanes.owner.boxes.map(b => b.displayPrice), SUB_C_SIX.map(x => x[1]));
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.levels.length, r.levels[0].price], ["C", 6, 7394.25]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount, e.levels.map(l => l.price)], [true, "C", 6, SUB_C_SIX.map(x => x[1])]);
  const mr = readMicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  assert.equal(mr.read, true, mr.reason);
  assert.deepEqual([mr.wave, mr.direction, mr.broken, mr.levels.map(l => l.price)], ["B", "UP", false, MICRO_B_SIX.slice(0, 5).map(x => x[1])]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  for (const d of ["micro", "submicro"]) assert.equal(g.degreesChecked.find(x => x.degree === d)?.live, true, d);
});

test("touches after the switch: highs touch boxes / raise high so far; close below 7368.00 = Submicro C wrong; below 7344.25 = Micro B wrong", () => {
  const a = touch([bar(T, S(7396), S(7390), S(7393))]);
  assert.deepEqual(a.submicro.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.equal(a.submicro.highSoFar.price + K, 7396);
  assert.deepEqual(a.micro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.equal(a.micro.highSoFar.price + K, 7396);
  const b = touch([bar(T, S(7370), S(7360), S(7365))]);
  assert.deepEqual([b.submicro.countVoid?.reason, b.submicro.status, b.micro.countVoid ?? null], ["SUBMICRO_C_WRONG_CLOSE_BELOW", "COUNT_VOID", null]);
  const c = touch([bar(T, S(7350), S(7335), S(7340))]);
  assert.deepEqual([c.micro.countVoid?.reason, c.submicro.countVoid?.reason], ["MICRO_B_WRONG_CLOSE_BELOW", "SUBMICRO_C_WRONG_CLOSE_BELOW"]);
  const n = touch([bar(T, S(7402), S(7380), S(7401))]); // a wick alone below nothing; no close below: no void
  assert.deepEqual([n.micro.countVoid ?? null, n.submicro.countVoid ?? null, n.micro.levels[3].status, n.submicro.levels[1].status], [null, null, "TOUCHED", "TOUCHED"]);
});
