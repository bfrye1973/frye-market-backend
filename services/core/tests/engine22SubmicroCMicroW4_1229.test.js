// Engine 22 owner 12/29 09:16 / 09:34 AZ ("I want you to make the sub Micro showing be ended. C is currently intact." / "we need this abc
// down in submicro now", relayed by the Engine 22 Manager with Brian's 30-minute chart). Decision submicro-c-micro-w4-20261229.
// SUBMICRO a-b-c DOWN (Brian's count): A 7499.75 -> 7441.00, B -> 7488.00, C running. MICRO W4 DOWN from 7499.75 (the Manager's addition,
// not Brian's words). Minute W3 UP unchanged. Live anchors file + live wave-counts file; synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {loadOwnerAnchors, SUBMICRO_C_MICRO_W4_1229_DECISION_ID, MINUTE3_MICRO3_SUBMICRO5_1227_DECISION_ID}
  from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, applySubmicroCMicroW4_1229V1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {buildTwoLaneCardsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {cage, wave5AtTarget} from "../logic/engine3/v8/decide.js";
import {engine22ForV8} from "../logic/engine3/v8/runEngine3V8.js";
import {buildWaveCards} from "../logic/engine22/cards/buildWaveCards.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_C_MICRO_W4_1229_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === MINUTE3_MICRO3_SUBMICRO5_1227_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
const MICRO = [[0.236, 7463], [0.382, 7440.25], [0.5, 7422], [0.618, 7403.75], [0.786, 7377.5], [1, 7344.25]];
const SUB = [[0.618, 7451.75], [0.786, 7441.75], [1, 7429.25], [1.272, 7413.25], [1.382, 7406.75], [1.618, 7393]];
const pts = c => c.waves.filter(w => w.from || w.to).map(w => [w.mark, w.direction, w.status, w.from.price + K, w.to ? w.to.price + K : null]);

test("anchors load clean; owner's words quoted; rulers in ESH7; Micro marked as the Manager's addition; switch after 12/27", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz, dec.status, dec.degrees], ["we need this abc down in submicro now", "2026-12-29 09:34", "OWNER_APPROVED", ["micro", "submicro"]]);
  assert.deepEqual(dec.ownerQuotes.map(q => [q.az, q.quote]), [
    ["2026-12-29 09:16", "I want you to make the sub Micro showing be ended. C is currently intact."], ["2026-12-29 09:34", "we need this abc down in submicro now"]]);
  assert.deepEqual([dec.cardCalls.submicro.callBy, dec.cardCalls.micro.callBy, dec.cardCalls.micro.callStatus], ["OWNER", "ENGINE22_MANAGER", "BOT_COUNT_NOT_PROVEN"]);
  const {micro: m, submicro: s} = dec.rulers;
  assert.deepEqual([m.wave, m.fromEsh7, m.toEsh7, m.lengthPts], ["W4", 7344.25, 7499.75, 155.5]);
  assert.deepEqual([s.wave, s.fromEsh7, s.toEsh7, s.projectFromEsh7, s.lengthPts], ["C", 7499.75, 7441, 7488, 58.75]);
  assert.ok(T > Date.parse(prev.effectiveFromUtc) && T >= Date.parse(dec.publishFromUtc));
  for (const c of ["MANAGER_ADDITION_NOT_OWNER", "OWNER_200_POINT_LIMIT", "BOXES_PAST_W1_LIMIT"]) assert.ok(dec.warnings.some(w => w.degree === "micro" && w.code === c), c);
  for (const c of ["C_NOT_PROVEN", "BOXES_PAST_MICRO_LIMIT"]) assert.ok(dec.warnings.some(w => w.degree === "submicro" && w.code === c), c);
  const card = A.cardAnchorsAt(T + 60000);
  assert.deepEqual(["micro.r1229.w3.high", "submicro.r1229.a.end", "submicro.r1229.b.end"].map(r => [card[r].price + K, card[r].dateAz, card[r].timeAz]),
    [[7499.75, "2026-12-24", "10:20"], [7441, "2026-12-28", "07:40"], [7488, "2026-12-29", "00:20"]]);
});

test("before the switch: Micro W3 UP / Submicro W3 UP unchanged; Minute / Minor / Subminute never change", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([b.micro.activeWave, b.micro.direction, b.submicro.activeWave, b.submicro.direction], ["W3", "UP", "W3", "UP"]);
  for (const d of ["minute", "minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("SUBMICRO C DOWN (Brian's count): A 7499.75 -> 7441.00, B 7488.00; boxes = A 58.75 x ratio from B; wrong if close above 7488.00", () => {
  const c = build(T + 60000), s = c.submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.parentDegree, s.parentWave, s.correctionType, s.completionConfirmed],
    ["C", "DOWN", "SUBMICRO_C_DOWN_IN_MICRO_W4_1229", "micro", "W4", "ZIGZAG", false]);
  assert.deepEqual([s.callBy, /BOT COUNT/.test(s.headline)], ["OWNER", false]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K]), SUB);
  assert.ok(s.levels.length === 6 && s.levels.every(l => l.ratio <= 1.618));
  assert.deepEqual(s.levels.map(l => l.status), Array(6).fill("WATCH"), "low so far 7455.00 has not reached 7451.75");
  assert.deepEqual(s.levels.map(l => l.pastParentLimit === true), [false, false, true, true, true, true], "1.000 and lower are under Micro's 7434.50");
  assert.deepEqual(pts(s), [["A", "DOWN", "COMPLETE", 7499.75, 7441], ["B", "UP", "COMPLETE", 7441, 7488], ["C", "DOWN", "DEVELOPING", 7488, null]]);
  assert.deepEqual([s.readerInvalidation.price + K, s.readerInvalidation.type, s.cProof.price + K, s.lowSoFar.price + K], [7488, "CLOSE_ABOVE", 7441, 7455]);
  assert.ok(/not proven until a 10m close below 7377\.25|not proven until a 10m close below/.test(s.headline));
  assert.deepEqual(s.fiveUpComplete.legs.map(p => p.price + K), [7344.25, 7398.75, 7353.75, 7499.75]);
  assert.ok(s.ruler.length < c.micro.ruler.length);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(s)));
});

test("MICRO W4 DOWN (Manager's addition): W3 7344.25 -> 7499.75; six boxes = retrace of W3; wrong if close above 7499.75; limit 7434.50", () => {
  const c = build(T + 60000), m = c.micro;
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.parentDegree, m.parentWave], ["W4", "DOWN", "MICRO_W4_DOWN_IN_MINUTE_W3_1229", "minute", "W3"]);
  assert.deepEqual([m.callBy, /BOT COUNT/.test(m.headline), /not Brian/i.test(m.callLabel)], ["ENGINE22_MANAGER", true, true]);
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), MICRO);
  assert.deepEqual(m.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.equal(m.levels[0].touchBarStartUtc, "2026-12-28T05:30:00.000Z");
  assert.deepEqual(m.levels.map(l => l.pastLimit === true), [false, false, true, true, true, true]);
  assert.equal(m.levels[5].displayOnly, true);
  assert.deepEqual(pts(m), [["W1", "UP", "COMPLETE", 7218.5, 7434.5], ["W2", "DOWN", "COMPLETE", 7434.5, 7344.25], ["W3", "UP", "COMPLETE", 7344.25, 7499.75],
    ["W4", "DOWN", "DEVELOPING", 7499.75, null]]);
  assert.deepEqual([m.readerInvalidation.price + K, m.readerInvalidation.type, m.hardLimit.price + K, m.hardLimit.type, m.lowSoFar.price + K],
    [7499.75, "CLOSE_ABOVE", 7434.5, "CLOSE_BELOW", 7441]);
  assert.deepEqual([m.next.rows[0].wave, m.next.rows[0].direction, m.next.rows[0].levels.length], ["W5", "UP", 0]);
  const minuteP = c.minute.levels.map(l => l.price), all = [...minuteP, ...m.levels.map(l => l.price)];
  assert.ok(m.levels.every(l => !minuteP.includes(l.price)) && c.submicro.levels.every(l => !all.includes(l.price)));
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(m)));
});

test("fail closed: ruler mismatch, ratio above 1.618, point out of order, B past the A start, before the switch -> cards unchanged", () => {
  const card = A.cardAnchorsAt(T + 60000), pre = build(T - 60000);
  const d = {...dec, fromMs: T, fromUtc: dec.effectiveFromUtc, publishUtc: dec.publishFromUtc, rollCoefficient: K, quotes: dec.ownerQuotes};
  assert.notEqual(applySubmicroCMicroW4_1229V1(pre, card, d, T + 60000), pre);
  const r = (deg, x) => ({...d, rulers: {...dec.rulers, [deg]: {...dec.rulers[deg], ...x}}});
  assert.equal(applySubmicroCMicroW4_1229V1(pre, card, r("submicro", {projectFromEsh7: 7491}), T + 60000), pre, "Brian's drawn 7491 is not the wick");
  assert.equal(applySubmicroCMicroW4_1229V1(pre, card, r("micro", {lengthPts: 150}), T + 60000), pre);
  assert.equal(applySubmicroCMicroW4_1229V1(pre, card, r("submicro", {ratios: [0.618, 2]}), T + 60000), pre);
  assert.equal(applySubmicroCMicroW4_1229V1(pre, card, r("submicro", {ratios: [0.382, 0.618, 1, 1.272, 1.382, 1.618, 1.5]}), T + 60000), pre);
  const late = {...card, "submicro.r1229.a.end": {...card["submicro.r1229.a.end"], dateAz: "2026-12-29", timeAz: "01:00"}};
  assert.equal(applySubmicroCMicroW4_1229V1(pre, late, d, T + 60000), pre);
  const high = {...card, "submicro.r1229.b.end": {...card["submicro.r1229.b.end"], price: S(7500)}};
  assert.equal(applySubmicroCMicroW4_1229V1(pre, high, d, T + 60000), pre, "B past the A start");
  assert.equal(applySubmicroCMicroW4_1229V1(pre, {...card, "micro.r1229.w3.high": undefined}, d, T + 60000), pre);
  assert.equal(applySubmicroCMicroW4_1229V1(pre, card, d, T - 60000), pre);
  const other = {...pre, micro: {...pre.micro, stage: "SOMETHING_ELSE"}};
  assert.equal(applySubmicroCMicroW4_1229V1(other, card, d, T + 60000), other);
});

test("readers on the shown cards (ESH7): Engine 3 v7 (R6 on/off) / v8 Micro / Engine 29 / owner lanes / count gate", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.micro.levels.map(l => l.displayPrice), MICRO.map(x => x[1]));
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), SUB.map(x => x[1]));
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction], ["C", "DOWN"]);
    assert.deepEqual([r.invalidation.price, r.invalidation.when], [7488, "CLOSE_ABOVE"]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.equal(e.available, true, JSON.stringify(e).slice(0, 200));
  const mr = readMicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  assert.equal(mr.read, true, mr.reason);
  assert.deepEqual([mr.wave, mr.direction, mr.broken], ["W4", "DOWN", false]);
  const mb = readMicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t + 1200000,
    bars10m: [{startMs: t, closeTimeMs: t + 600000, close: 7430, high: 7436, low: 7428}]});
  assert.deepEqual([mb.read, mb.broken], [true, true], "a 10m close below 7434.50 = Micro W4 broke its limit");
  const two = buildTwoLaneCardsV1({cards: p, bars10m: [], evaluationTimeMs: t, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"}});
  const om = two.degrees.micro.owner, os = two.degrees.submicro.owner;
  assert.equal(om.available, true, om.reason);
  assert.deepEqual([om.wave, om.direction], ["W4", "DOWN"]);
  assert.equal(os.available, true, os.reason);
  assert.deepEqual([os.wave, os.direction], ["C", "DOWN"]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  for (const d of ["minute", "micro", "submicro"]) assert.equal(g.degreesChecked.find(x => x.degree === d)?.live, true, d);
});

test("touches after the switch: lows touch boxes; close above 7488 = Submicro wrong; above 7499.75 = Micro too; below 7434.50 = Micro dead; wick alone not", () => {
  const a = touch([bar(T, S(7456), S(7440), S(7445))]);
  assert.deepEqual(a.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual(a.micro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual([a.submicro.lowSoFar.price + K, a.micro.lowSoFar.price + K], [7440, 7440]);
  assert.deepEqual([a.submicro.countVoid ?? null, a.micro.countVoid ?? null, a.micro.countDead ?? null], [null, null, null]);
  const b = touch([bar(T, S(7492), S(7485), S(7490))]);
  assert.deepEqual([b.submicro.countVoid?.reason, b.micro.countVoid ?? null], ["SUBMICRO_C_WRONG_CLOSE_ABOVE", null]);
  const c = touch([bar(T, S(7505), S(7495), S(7502))]);
  assert.deepEqual([c.submicro.countVoid?.reason, c.micro.countVoid?.reason], ["SUBMICRO_C_WRONG_CLOSE_ABOVE", "MICRO_W4_WRONG_CLOSE_ABOVE"]);
  const d = touch([bar(T, S(7440), S(7425), S(7430))]);
  assert.deepEqual([d.micro.countDead?.reason, d.submicro.countVoid ?? null], ["MICRO_W4_CLOSE_BELOW_W1_END", null]);
  const n = touch([bar(T, S(7495), S(7430), S(7470))]);
  assert.deepEqual([n.submicro.countVoid ?? null, n.micro.countVoid ?? null, n.micro.countDead ?? null], [null, null, null], "wicks alone");
});

test("Engine 3 v8 cage on the new cards: Submicro C DOWN (not W5) -> no end-of-wave-5 lock on either side", () => {
  const t = T + 60000, cw = shown(build(t), t);
  const card = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  const e22 = engine22ForV8(card);
  assert.deepEqual([e22.countKilled, e22.submicro.wave, e22.submicro.direction], [false, "C", "DOWN"]);
  assert.equal(wave5AtTarget(e22).atTarget, false);
  const z = {low: 7440, high: 7460, midline: 7450, width: 20, id: "TEST"};
  const run = eng => cage({z, price: 7455, atZone: true, healthy: true, activeMove: null, ema: 7460,
    trend: {ok: true, side: "BELOW", blocks: null, len: 10, ema: 7465, last1hClose: 7455}, engine22: eng, now: t});
  const lock = (res, name, side) => res.locks.find(l => l.name === name && l.side === side)?.pass;
  const out = run(e22);
  for (const side of ["LONG", "SHORT"]) {
    assert.equal(lock(out, "NOT_AT_END_OF_WAVE5", side), true, side);
    assert.equal(lock(out, "WAVE5_NEEDS_1H_TURN", side), true, side);
  }
});

test("the new calculator (switched off) reads the same two counts from wave-counts.json: Submicro C DOWN, Micro W4 DOWN, same boxes", () => {
  const doc = JSON.parse(fs.readFileSync(new URL("../data/engine22/wave-counts.json", import.meta.url), "utf8"));
  const s = doc.counts.find(c => c.id === "submicro-20261229"), m = doc.counts.find(c => c.id === "micro-20261229");
  assert.deepEqual([s.madeBy, s.words, s.saidAz, m.madeBy, m.replaces, m.brianPart.points], ["owner", "we need this abc down in submicro now", "2026-12-29 09:34", "bot", "micro-20261227", 3]);
  assert.deepEqual([s.publishFromUtc, m.publishFromUtc], [dec.effectiveFromUtc, dec.effectiveFromUtc], "the seed starts with the cards");
  const out = buildWaveCards({document: doc, bars10m: [], barContract: "ESH7", currentPrice: null, evaluationTimeMs: T + 60000});
  const cs = out.cards.submicro, cm = out.cards.micro;
  assert.deepEqual([cs.status, cs.wave, cs.direction, cm.status, cm.wave, cm.direction], ["RUNNING", "C", "DOWN", "RUNNING", "4", "DOWN"]);
  assert.deepEqual(cs.levels.map(l => [l.ratio, l.price]), SUB);
  assert.deepEqual(cm.levels.map(l => [l.ratio, l.price]), MICRO);
});
