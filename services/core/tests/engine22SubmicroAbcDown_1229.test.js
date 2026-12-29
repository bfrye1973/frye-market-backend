// Engine 22 owner 12/29 09:16 / 09:34 / 09:38 AZ ("I want you to make the sub Micro showing be ended. C is currently intact." / "we need
// this abc down in submicro now" / "No, don't worry about that right now. Just worry about some Micro room", relayed by the Engine 22
// Manager). Decision submicro-abc-down-20261229. SUBMICRO ONLY: A-B-C DOWN 7499.75 / 7441.00 / 7488.00 ESH7, C running (Brian's own count).
// Micro W3 UP and Minute W3 UP never change. Live anchors file; synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, SUBMICRO_ABC_DOWN_1229_DECISION_ID, MINUTE3_MICRO3_SUBMICRO5_1227_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, applySubmicroAbcDown1229V1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {buildTwoLaneCardsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {cage, wave5AtTarget} from "../logic/engine3/v8/decide.js";
import {engine22ForV8} from "../logic/engine3/v8/runEngine3V8.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_ABC_DOWN_1229_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === MINUTE3_MICRO3_SUBMICRO5_1227_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
const BOXES = [[0.618, 7451.75], [0.786, 7441.75], [1, 7429.25], [1.272, 7413.25], [1.382, 7406.75], [1.618, 7393]];
const pts = c => c.waves.map(w => [w.mark, w.direction, w.status, w.from.price + K, w.to ? w.to.price + K : null]);

test("anchors load clean; Brian's words quoted; ruler = Submicro A in ESH7; publish = decision time; switch after the 12/27 decision", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz, dec.status, dec.degrees, dec.callBy], ["we need this abc down in submicro now", "2026-12-29 09:34", "OWNER_APPROVED", ["submicro"], "OWNER"]);
  assert.deepEqual(dec.ownerQuotes.map(q => [q.az, q.quote]), [
    ["2026-12-29 09:16", "I want you to make the sub Micro showing be ended. C is currently intact."],
    ["2026-12-29 09:34", "we need this abc down in submicro now"],
    ["2026-12-29 09:38", "No, don't worry about that right now. Just worry about some Micro room"]]);
  const r = dec.rulers.submicro;
  assert.deepEqual([r.degree, r.wave, r.fromEsh7, r.toEsh7, r.projectFromEsh7, r.lengthPts, r.ratios], ["submicro", "C", 7499.75, 7441, 7488, 58.75, [0.618, 0.786, 1, 1.272, 1.382, 1.618]]);
  assert.equal(dec.publishFromUtc, "2026-12-29T16:34:00Z");
  assert.ok(T > Date.parse(prev.effectiveFromUtc) && T >= Date.parse(dec.publishFromUtc));
  const card = A.cardAnchorsAt(T + 60000);
  assert.deepEqual(["submicro.r1229.a.start", "submicro.r1229.a.end", "submicro.r1229.b.end"].map(x => [card[x].price + K, card[x].dateAz, card[x].timeAz]),
    [[7499.75, "2026-12-24", "10:20"], [7441, "2026-12-28", "07:40"], [7488, "2026-12-29", "00:20"]]);
});

test("before the switch: Submicro W3 UP (bot count) unchanged; Minute / Micro / Minor / Subminute never change at the switch", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([b.submicro.activeWave, b.submicro.direction, b.submicro.stage], ["W3", "UP", "SUBMICRO_W3_UP_IN_MICRO_W3_1227"]);
  for (const d of ["minor", "minute", "micro", "subminute"]) assert.deepEqual(r[d], b[d], d);
  assert.deepEqual([r.micro.activeWave, r.micro.direction, r.micro.stage], ["W3", "UP", "MICRO_W3_UP_IN_MINUTE_W3_1227"]);
});

test("SUBMICRO A-B-C DOWN: A 7499.75 -> 7441.00, B 7488.00, C running; six boxes = B - A 58.75 x ratio; wrong if close above 7488.00", () => {
  const c = build(T + 60000), s = c.submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.status, s.submicroAbcDown1229, s.completionConfirmed, s.callBy, s.ownerDirected],
    ["C", "DOWN", "SUBMICRO_ABC_DOWN_C_RUNNING_1229", "SUBMICRO_C_DOWN_DEVELOPING", true, false, "OWNER", true]);
  assert.equal(s.minute3Micro3Submicro5_1227, undefined, "the 12/27 W3 touch block does not run on this card");
  assert.ok(/Brian's own count/.test(s.callLabel) && /Brian's own count/.test(s.headline) && !/BOT COUNT/.test(s.headline));
  assert.deepEqual(pts(s), [["A", "DOWN", "COMPLETE", 7499.75, 7441], ["B", "UP", "COMPLETE", 7441, 7488], ["C", "DOWN", "DEVELOPING", 7488, null]]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K]), BOXES);
  assert.ok(s.levels.length === 6 && s.levels.every(l => l.ratio <= 1.618 && l.status === "WATCH"), "six boxes, none touched (low so far 7455.00)");
  assert.deepEqual(s.levels.map(l => l.belowMicroW1End === true), [false, false, true, true, true, true], "1.000 and lower are under the Micro W1 end 7434.50");
  assert.deepEqual([s.lowSoFar.price + K, s.lowSoFar.dateAz, s.lowSoFar.timeAz], [7455, "2026-12-29", "09:00"]);
  assert.deepEqual([s.readerInvalidation.price + K, s.readerInvalidation.type, s.mustHold.price + K, s.cWrongIf.type], [7488, "CLOSE_ABOVE", 7488, "CLOSE_ABOVE"]);
  assert.deepEqual([s.cProof.price + K, s.cProof.type, s.cProof.status, s.cNotProven], [7441, "CLOSE_BELOW", "NOT_YET", true]);
  assert.ok(/not proven until a 10-minute close below/.test(s.cProof.label) && /C not proven/.test(s.headline));
  assert.deepEqual([s.microRecountLine.price + K, s.microRecountLine.status, s.microRecountLine.price], [7434.5, "WATCHING", c.micro.w4Limit.price]);
  assert.deepEqual([s.ownerTarget.price + K, s.ownerTarget.displayOnly], [7408.25, true]);
  assert.ok(!s.levels.some(l => l.price === s.ownerTarget.price), "owner target is not a seventh box");
  assert.equal(s.parentLabel, `Pullback from the ${(7499.75 - K).toFixed(2)} high; Micro card not changed (Brian 12/29 09:38)`);
  assert.deepEqual([s.parentDegree, s.parentWave], ["micro", null]);
  assert.ok(!/wave 4|W4/.test(JSON.stringify([s.parentLabel, s.headline, s.next, s.expectedNext, s.waves])), "no Micro wave 4 on the card");
  assert.deepEqual(s.priorMove.points.map(p => [p.wave, p.price + K, `${p.dateAz} ${p.timeAz}`]), [["W1 start", 7344.25, "2026-12-22 10:30"], ["W1", 7398.75, "2026-12-22 16:10"],
    ["W2", 7353.75, "2026-12-22 19:30"], ["W3", 7464.5, "2026-12-23 16:20"], ["W4", 7440, "2026-12-23 18:00"], ["W5", 7499.75, "2026-12-24 10:20"]]);
  assert.deepEqual([s.ruler.length, s.ruler.from.price + K, s.ruler.to.price + K, s.ruler.projectedFrom.price + K], [58.75, 7499.75, 7441, 7488]);
  assert.ok(s.levelsLabel.includes(s.rulerLabel) && /Submicro A/.test(s.rulerLabel));
  assert.ok(s.ruler.length < (7499.75 - 7344.25), "ruler smaller than the Micro W3 it sits in");
  const parent = [...c.micro.levels, ...c.minute.levels].map(l => l.price);
  assert.ok(s.levels.every(l => !parent.includes(l.price)), "no box equals a Micro / Minute box");
  assert.equal(s.bComplete.retraceOfA, 0.8);
  assert.deepEqual([s.next.rows.length, s.next.rows[0].direction, s.next.rows[0].levels.length, s.next.rows[0].wave], [1, "UP", 0, null]);
  assert.deepEqual(s.killRule, build(T - 60000).submicro.killRule, "stop line state unchanged");
  assert.deepEqual([s.publishFromUtc, s.publishedAtUtc, s.ownerDecision.fromUtc], [dec.publishFromUtc, dec.publishFromUtc, dec.effectiveFromUtc]);
  assert.equal(s.supersedes.stage, "SUBMICRO_W3_UP_IN_MICRO_W3_1227");
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(s)));
});

test("fail closed: ruler mismatch, ratio above 1.618, seven boxes, point out of order, B past the A start, wrong Micro line, before the switch", () => {
  const card = A.cardAnchorsAt(T + 60000), pre = build(T - 60000);
  const d = {...dec, fromMs: T, fromUtc: dec.effectiveFromUtc, publishUtc: dec.publishFromUtc, rollCoefficient: K, quotes: dec.ownerQuotes, recordedLowSoFar: dec.recordedLowSoFar};
  assert.notEqual(applySubmicroAbcDown1229V1(pre, card, d, T + 60000), pre);
  const r = x => ({...d, rulers: {submicro: {...dec.rulers.submicro, ...x}}});
  assert.equal(applySubmicroAbcDown1229V1(pre, card, r({projectFromEsh7: 7491}), T + 60000), pre, "Brian's drawn 7491 is not the wick");
  assert.equal(applySubmicroAbcDown1229V1(pre, card, r({toEsh7: 7439.75}), T + 60000), pre, "Brian's drawn 7439.75 is not the wick");
  assert.equal(applySubmicroAbcDown1229V1(pre, card, r({lengthPts: 60.25}), T + 60000), pre);
  assert.equal(applySubmicroAbcDown1229V1(pre, card, r({ratios: [0.618, 1, 2]}), T + 60000), pre);
  assert.equal(applySubmicroAbcDown1229V1(pre, card, r({ratios: [0.618, 0.786, 1, 1.272, 1.382, 1.5, 1.618]}), T + 60000), pre);
  assert.equal(applySubmicroAbcDown1229V1(pre, card, r({wave: "W4"}), T + 60000), pre);
  const late = {...card, "submicro.r1229.a.end": {...card["submicro.r1229.a.end"], dateAz: "2026-12-29", timeAz: "01:00"}};
  assert.equal(applySubmicroAbcDown1229V1(pre, late, d, T + 60000), pre);
  const past = {...card, "submicro.r1229.b.end": {...card["submicro.r1229.b.end"], price: S(7500)}};
  assert.equal(applySubmicroAbcDown1229V1(pre, past, d, T + 60000), pre, "B past the A start (P1)");
  assert.equal(applySubmicroAbcDown1229V1(pre, card, {...d, microRecountLine: {...dec.microRecountLine, priceEsh7: 7430}}, T + 60000), pre);
  assert.equal(applySubmicroAbcDown1229V1(pre, {...card, "submicro.r1229.a.start": undefined}, d, T + 60000), pre);
  assert.equal(applySubmicroAbcDown1229V1(pre, card, d, T - 60000), pre);
  const other = {...pre, micro: {...pre.micro, stage: "SOMETHING_ELSE"}};
  assert.equal(applySubmicroAbcDown1229V1(other, card, d, T + 60000), other, "only inside the unchanged Micro W3 UP card");
});

test("readers on the shown card (ESH7): Engine 3 v7 (R6 on/off) / Engine 29 / v8 Micro / owner lane / count gate", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), BOXES.map(x => x[1]));
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.status, r.corrective, r.expectation.state, r.expectedSide], ["C", "DOWN", "DEVELOPING", true, "ACTIVE", "LONG"]);
    assert.deepEqual([r.invalidation.price, r.invalidation.when], [7488, "CLOSE_ABOVE"]);
    assert.deepEqual(r.levels.map(l => l.price), BOXES.map(x => x[1]));
    assert.equal(r.nextLevel.price, 7451.75);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.equal(e.available, true, JSON.stringify(e).slice(0, 200));
  assert.deepEqual([e.wave, e.levelCount], ["C", 6]);
  const mr = readMicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  assert.deepEqual([mr.read, mr.wave, mr.direction, mr.broken], [true, "W3", "UP", false], "Micro still reads W3 UP");
  const two = buildTwoLaneCardsV1({cards: p, bars10m: [], evaluationTimeMs: t, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"}});
  const os = two.degrees.submicro.owner;
  assert.equal(os.available, true, os.reason);
  assert.deepEqual([os.wave, os.direction, os.status, os.from.price + K, os.boxes.length], ["C", "DOWN", "RUNNING", 7488, 6]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  assert.equal(g.degreesChecked.find(x => x.degree === "submicro")?.live, true);
});

test("touches after the switch: lows touch boxes / lower the low; close above 7488 = wrong; close below 7441 = C proven; below 7434.50 = Micro recount flag", () => {
  const a = touch([bar(T, S(7460), S(7450), S(7452))]);
  assert.deepEqual(a.submicro.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual([a.submicro.lowSoFar.price + K, a.submicro.cProof.status, a.submicro.countVoid ?? null], [7450, "NOT_YET", null]);
  const w = touch([bar(T, S(7491), S(7480), S(7489))]);
  assert.deepEqual([w.submicro.countVoid?.reason, w.submicro.readerInvalidation.status], ["SUBMICRO_C_WRONG_CLOSE_ABOVE", "BROKEN"]);
  assert.deepEqual([w.micro.countVoid ?? null, w.minute.countVoid ?? null], [null, null], "Micro / Minute never change here");
  const wick = touch([bar(T, S(7495), S(7480), S(7486))]);
  assert.equal(wick.submicro.countVoid ?? null, null, "a wick above 7488 alone is not");
  const p = touch([bar(T, S(7445), S(7438), S(7440))]);
  assert.deepEqual([p.submicro.cProof.status, p.submicro.cNotProven, p.submicro.microRecountLine.status], ["PROVEN", false, "WATCHING"]);
  const m = touch([bar(T, S(7440), S(7425), S(7430))]);
  assert.deepEqual([m.submicro.cProof.status, m.submicro.microRecountLine.status, m.submicro.microRecountNeeded], ["PROVEN", "HIT", true]);
  assert.deepEqual(m.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual([m.micro.countVoid ?? null, m.micro.stage], [null, "MICRO_W3_UP_IN_MINUTE_W3_1227"], "the Micro card is not changed by the flag");
});

test("Engine 3 v8 cage with Submicro C DOWN: both sides open while C runs (no wave-5 lock); a 10m close above 7488 kills the count and blocks both", () => {
  const t = T + 60000, cw = shown(build(t), t);
  const z = {low: 7450, high: 7470, midline: 7460, width: 20, id: "TEST"};
  const run = eng => cage({z, price: 7458, atZone: true, healthy: true, activeMove: null, ema: 7460,
    trend: {ok: true, side: "ABOVE", blocks: null, len: 10, ema: 7450, last1hClose: 7458}, engine22: eng, now: t});
  const lock = (res, name, side) => res.locks.find(l => l.name === name && (side ? l.side === side : !l.side))?.pass;
  const live = engine22ForV8(readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t}));
  assert.deepEqual([live.countKilled, live.submicro.wave, live.submicro.direction], [false, "C", "DOWN"]);
  assert.equal(wave5AtTarget(live).atTarget, false);
  const out = run(live);
  assert.equal(lock(out, "ENGINE22_COUNT_OK"), true);
  for (const side of ["LONG", "SHORT"]) {
    assert.equal(lock(out, "NOT_AT_END_OF_WAVE5", side), true, side);
    assert.equal(lock(out, "WAVE5_NEEDS_1H_TURN", side), true, side);
  }
  // wrong-if fired: a closed 10m bar closing above 7488.00 (ESH7) after the card is published
  const b10 = [{startMs: t, closeTimeMs: t + 600000, close: 7489}];
  const dead = engine22ForV8(readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t + 700000, bars10m: b10}));
  assert.deepEqual([dead.countKilled, dead.reason], [true, "INVALIDATION_BROKEN_10M_CLOSE"]);
  const blocked = run(dead);
  assert.equal(lock(blocked, "ENGINE22_COUNT_OK"), false);
  assert.deepEqual([blocked.allowed.LONG, blocked.allowed.SHORT], [false, false]);
  // and on the touched card (count void written by Engine 22 itself)
  const w = touch([bar(T, S(7491), S(7480), S(7489))]), wcw = shown(w, T + 4 * 3600000);
  const viaCard = engine22ForV8(readSubmicroCard({engine22WaveStrategy: {currentWavelength: wcw}, now: T + 4 * 3600000}));
  assert.deepEqual([viaCard.countKilled, viaCard.reason], [true, "ENGINE22_SUBMICRO_COUNT_VOID"]);
});
