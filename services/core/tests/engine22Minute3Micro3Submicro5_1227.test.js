// Engine 22 owner 12/27 11:28 / 11:47 / 12:00 AZ ("could this be the count i changed it blue is micro and and black submicro" / "perfect
// now u can update submicro and micro" / "Yes go ahead", relayed by the Engine 22 Manager; blue = MINUTE, black = MICRO). Decision
// minute3-micro3-submicro5-20261227. MINUTE W3 UP 6922.25 / 7276.75 / 7218.50; MICRO W3 UP 7218.50 / 7434.50 / 7344.25; SUBMICRO W3 UP
// 7344.25 / 7398.75 / 7353.75 (changed 14:45 AZ after the owner's 14:43 "Can't you just update sub micro and micro?": the Manager's pick B,
// not the owner's labels). Live anchors file; synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, MINUTE3_MICRO3_SUBMICRO5_1227_DECISION_ID, MICRO_B_SUBMICRO_C_1223_DECISION_ID, COUNT_LINE_7510_1224_DECISION_ID}
  from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, applyMinute3Micro3Submicro5_1227V1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {buildTwoLaneCardsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {cage} from "../logic/engine3/v8/decide.js";
import {lastWaveAtTarget} from "../logic/engine3/v8/stayOut.js";
import {engine22ForV8} from "../logic/engine3/v8/runEngine3V8.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === MINUTE3_MICRO3_SUBMICRO5_1227_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === MICRO_B_SUBMICRO_C_1223_DECISION_ID);
const line = A.document.policyDecisions.find(d => d.id === COUNT_LINE_7510_1224_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
const MINUTE = [[0.618, 7437.5], [1, 7573], [1.272, 7669.5], [1.618, 7792], [2, 7927.5], [2.618, 8146.5]];
const MICRO = [[0.382, 7426.75], [0.5, 7452.25], [0.618, 7477.75], [1, 7560.25], [1.272, 7619], [1.618, 7693.75]];
const SUB = [[0.382, 7374.5], [0.5, 7381], [0.618, 7387.5], [1, 7408.25], [1.272, 7423], [1.618, 7442]];
const pts = c => c.waves.filter(w => w.from || w.to).map(w => [w.mark, w.direction, w.status, w.from.price + K, w.to ? w.to.price + K : null]);

test("anchors load clean; owner's words quoted; rulers in ESH7; switch after the 12/23 and 12/24 decisions", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz, dec.status, dec.degrees],
    ["perfect now u can update submicro and micro", "2026-12-27 11:47", "OWNER_APPROVED", ["minute", "micro", "submicro"]]);
  assert.deepEqual(dec.ownerQuotes.map(q => [q.az, q.quote]), [
    ["2026-12-27 11:28", "could this be the count i changed it blue is micro and and black submicro"],
    ["2026-12-27 11:47", "perfect now u can update submicro and micro"], ["2026-12-27 12:00", "Yes go ahead"],
    ["2026-12-27 14:43", "Can't you just update sub micro and micro?"]]);
  const {minute: n, micro: m, submicro: s} = dec.rulers;
  assert.deepEqual([n.fromEsh7, n.toEsh7, n.projectFromEsh7, n.lengthPts], [6922.25, 7276.75, 7218.5, 354.5]);
  assert.deepEqual([m.fromEsh7, m.toEsh7, m.projectFromEsh7, m.lengthPts], [7218.5, 7434.5, 7344.25, 216]);
  assert.deepEqual([s.wave, s.fromEsh7, s.toEsh7, s.projectFromEsh7, s.lengthPts], ["W3", 7344.25, 7398.75, 7353.75, 54.5]);
  assert.ok(T > Date.parse(prev.effectiveFromUtc) && T > Date.parse(line.effectiveFromUtc) && T >= Date.parse(dec.publishFromUtc));
  assert.ok(T <= Date.parse("2026-12-27T23:00:00Z"), "provisional start is before the 16:00 AZ open (reset at merge if merged after 15:50 AZ)");
  assert.ok(dec.warnings.some(w => w.degree === "micro" && w.code === "OWNER_200_POINT_LIMIT"), "Micro W1 216.00 > 200 is shown, not hidden");
  const card = A.cardAnchorsAt(T + 60000);
  assert.deepEqual(["minute.r1227.w1.start", "minute.r1227.w1.end", "minute.r1227.w2.low", "micro.r1227.w1.end", "micro.r1227.w2.low",
    "submicro.r1227.w1.end", "submicro.r1227.w2.low"].map(r => [card[r].price + K, card[r].dateAz, card[r].timeAz]), [
    [6922.25, "2026-12-15", "18:40"], [7276.75, "2026-12-17", "14:00"], [7218.5, "2026-12-17", "19:40"], [7434.5, "2026-12-21", "07:30"],
    [7344.25, "2026-12-22", "10:30"], [7398.75, "2026-12-22", "16:10"], [7353.75, "2026-12-22", "19:30"]]);
  assert.equal(card["submicro.r1227.w3.high"], undefined, "the 11:50 Submicro W5 points are gone");
  assert.equal(card["submicro.r1227.w4.low"], undefined);
});

test("before the switch: Minute (ii) DOWN / Micro B UP / Submicro C UP unchanged; Minor / Subminute never change", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([b.minute.activeWave, b.minute.direction, b.micro.activeWave, b.micro.direction, b.submicro.activeWave, b.submicro.direction],
    ["W2", "DOWN", "B", "UP", "C", "UP"]);
  for (const d of ["minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("MINUTE W3 UP (blue): W1 6922.25 -> 7276.75, W2 7218.50; six boxes = W1 354.50 x ratio from W2; wrong if close below 7218.50", () => {
  const n = build(T + 60000).minute, b = build(T - 60000).minute;
  assert.deepEqual([n.activeWave, n.direction, n.stage, n.minute3Micro3Submicro5_1227, n.parentDegree, n.parentWave],
    ["W3", "UP", "MINUTE_W3_UP_RUNNING_1227", true, "minor", "W1"]);
  assert.deepEqual(n.levels.map(l => [l.ratio, l.price + K]), MINUTE);
  assert.deepEqual(n.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.equal(n.levels[0].touchBarStartUtc, "2026-12-23T20:50:00.000Z");
  assert.deepEqual(pts(n), [["W1", "UP", "COMPLETE", 6922.25, 7276.75], ["W2", "DOWN", "COMPLETE", 7276.75, 7218.5], ["W3", "UP", "DEVELOPING", 7218.5, null]]);
  assert.deepEqual([n.highSoFar.price + K, n.highSoFar.dateAz, n.highSoFar.timeAz], [7499.75, "2026-12-24", "10:20"]);
  assert.deepEqual([n.readerInvalidation.price + K, n.readerInvalidation.type, n.mustHold.price + K], [7218.5, "CLOSE_BELOW", 7218.5]);
  assert.equal(n.w1NotDone, undefined, "the 7510 upper line ends with the old count");
  assert.equal(n.endedLines[0].price + K, 7510);
  assert.deepEqual([n.next.rows[0].wave, n.next.rows[0].direction, n.next.rows[0].levels.length], ["W4", "DOWN", 0]);
  assert.deepEqual(n.killRule, b.killRule);
  assert.deepEqual([n.publishFromUtc, n.ownerDecision.fromUtc], [dec.publishFromUtc, dec.effectiveFromUtc]);
  assert.ok(n.levelsLabel.includes(n.rulerLabel));
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(n)));
});

test("MICRO W3 UP (black): W1 7218.50 -> 7434.50, W2 7344.25; boxes = W1 216.00 x ratio from W2, cap 1.618; wrong if close below 7344.25", () => {
  const m = build(T + 60000).micro;
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.parentDegree, m.parentWave], ["W3", "UP", "MICRO_W3_UP_IN_MINUTE_W3_1227", "minute", "W3"]);
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), MICRO);
  assert.ok(m.levels.length === 6 && m.levels.every(l => l.ratio <= 1.618));
  assert.deepEqual(m.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual(pts(m), [["W1", "UP", "COMPLETE", 7218.5, 7434.5], ["W2", "DOWN", "COMPLETE", 7434.5, 7344.25], ["W3", "UP", "DEVELOPING", 7344.25, null]]);
  assert.deepEqual([m.readerInvalidation.price + K, m.w4Limit.price + K, m.highSoFar.price + K], [7344.25, 7434.5, 7499.75]);
  assert.equal(m.bWrongIfAbove, undefined, "the 7510 upper line ends with Micro B");
  assert.equal(m.warnings[0].code, "OWNER_200_POINT_LIMIT");
  assert.deepEqual([m.next.rows[0].wave, m.next.rows[0].direction, m.next.rows[0].levels.length], ["W4", "DOWN", 0]);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(m)));
});

test("SUBMICRO W3 UP (Manager's pick B, bot count): W2 7353.75; boxes = W1 54.50 x ratio from W2, all touched; wrong if close below 7353.75", () => {
  const c = build(T + 60000), s = c.submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.parentDegree, s.parentWave, s.completionConfirmed],
    ["W3", "UP", "SUBMICRO_W3_UP_IN_MICRO_W3_1227", "micro", "W3", false]);
  assert.deepEqual([s.callBy, /BOT COUNT|NOT Brian/i.test(s.callLabel), /BOT COUNT/.test(s.headline)], ["ENGINE22_MANAGER", true, true]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K]), SUB);
  assert.ok(s.levels.length === 6 && s.levels.every(l => l.ratio <= 1.618));
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED"]);
  assert.deepEqual(s.levels.map(l => l.touchBarStartUtc), ["2026-12-23T04:40:00.000Z", "2026-12-23T07:10:00.000Z", "2026-12-23T07:20:00.000Z",
    "2026-12-23T14:40:00.000Z", "2026-12-23T18:20:00.000Z", "2026-12-23T20:50:00.000Z"]);
  assert.equal(s.allBoxesUsed, true);
  assert.ok(/all six boxes used/.test(s.headline) && /All six boxes are used/.test(s.boxesNote));
  assert.deepEqual(pts(s), [["W1", "UP", "COMPLETE", 7344.25, 7398.75], ["W2", "DOWN", "COMPLETE", 7398.75, 7353.75], ["W3", "UP", "DEVELOPING", 7353.75, null]]);
  assert.deepEqual([s.readerInvalidation.price + K, s.readerInvalidation.type, s.w2Low.price + K, s.highSoFar.price + K, s.w4Limit.price + K], [7353.75, "CLOSE_BELOW", 7353.75, 7499.75, 7398.75]);
  assert.equal(s.waveEnd, undefined);
  assert.equal(s.w5WrongIf, undefined);
  assert.deepEqual([s.next.rows[0].wave, s.next.rows[0].direction, s.next.rows[0].levels.length], ["W4", "DOWN", 0]);
  const all = [c.minute, c.micro].flatMap(x => x.levels.map(l => l.price));
  assert.ok(s.levels.every(l => !all.includes(l.price)) && c.micro.levels.every(l => !c.minute.levels.some(x => x.price === l.price)));
  assert.ok(s.ruler.length < c.micro.ruler.length && c.micro.ruler.length < c.minute.ruler.length);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(s)));
});

test("fail closed: ruler mismatch, ratio above 1.618, point out of order, broken P1, box clash, before the switch -> cards unchanged", () => {
  const card = A.cardAnchorsAt(T + 60000), pre = build(T - 60000);
  const d = {...dec, fromMs: T, fromUtc: dec.effectiveFromUtc, publishUtc: dec.publishFromUtc, rollCoefficient: K, quotes: dec.ownerQuotes};
  assert.notEqual(applyMinute3Micro3Submicro5_1227V1(pre, card, d, T + 60000), pre);
  const r = (deg, x) => ({...d, rulers: {...dec.rulers, [deg]: {...dec.rulers[deg], ...x}}});
  assert.equal(applyMinute3Micro3Submicro5_1227V1(pre, card, r("submicro", {projectFromEsh7: 7354}), T + 60000), pre);
  assert.equal(applyMinute3Micro3Submicro5_1227V1(pre, card, r("submicro", {projectFromEsh7: 7440}), T + 60000), pre, "the old W5 ruler is refused");
  assert.equal(applyMinute3Micro3Submicro5_1227V1(pre, card, r("micro", {lengthPts: 200}), T + 60000), pre);
  assert.equal(applyMinute3Micro3Submicro5_1227V1(pre, card, r("micro", {ratios: [0.618, 2]}), T + 60000), pre);
  assert.equal(applyMinute3Micro3Submicro5_1227V1(pre, card, r("submicro", {ratios: [0.382, 0.618, 1, 1.272, 1.382, 1.618, 2]}), T + 60000), pre);
  const late = {...card, "submicro.r1227.w2.low": {...card["submicro.r1227.w2.low"], dateAz: "2026-12-22", timeAz: "16:00"}};
  assert.equal(applyMinute3Micro3Submicro5_1227V1(pre, late, d, T + 60000), pre);
  const below = {...card, "submicro.r1227.w2.low": {...card["submicro.r1227.w2.low"], price: S(7344)}};
  assert.equal(applyMinute3Micro3Submicro5_1227V1(pre, below, d, T + 60000), pre, "Submicro W2 below the W1 start");
  assert.equal(applyMinute3Micro3Submicro5_1227V1(pre, {...card, "micro.r1227.w2.low": undefined}, d, T + 60000), pre);
  assert.equal(applyMinute3Micro3Submicro5_1227V1(pre, card, d, T - 60000), pre);
  const other = {...pre, micro: {...pre.micro, stage: "SOMETHING_ELSE"}};
  assert.equal(applyMinute3Micro3Submicro5_1227V1(other, card, d, T + 60000), other);
});

test("readers on the shown cards (ESH7): Engine 3 v7 (R6 on/off) / v8 Micro / Engine 29 / owner lanes / count gate", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.minute.levels.map(l => l.displayPrice), MINUTE.map(x => x[1]));
  assert.deepEqual(p.micro.levels.map(l => l.displayPrice), MICRO.map(x => x[1]));
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), SUB.map(x => x[1]));
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.status, r.corrective, r.expectation.state], ["W3", "UP", "DEVELOPING", false, "ACTIVE"]);
    assert.deepEqual([r.invalidation.price, r.invalidation.when], [7353.75, "CLOSE_BELOW"]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.equal(e.available, true, JSON.stringify(e).slice(0, 200));
  const mr = readMicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  assert.equal(mr.read, true, mr.reason);
  assert.deepEqual([mr.wave, mr.direction, mr.broken], ["W3", "UP", false]);
  const two = buildTwoLaneCardsV1({cards: p, bars10m: [], evaluationTimeMs: t, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"}});
  const om = two.degrees.micro.owner, os = two.degrees.submicro.owner;
  assert.equal(om.available, true, om.reason);
  assert.deepEqual([om.wave, om.direction, om.status], ["W3", "UP", "RUNNING"]);
  assert.equal(os.available, true, os.reason);
  assert.deepEqual([os.wave, os.direction, os.status], ["W3", "UP", "RUNNING"]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  for (const d of ["minute", "micro", "submicro"]) assert.equal(g.degreesChecked.find(x => x.degree === d)?.live, true, d);
});

test("touches after the switch: a high raises the high so far; close below 7353.75 = Submicro wrong; below 7344.25 = Micro too; wick alone not", () => {
  const a = touch([bar(T, S(7512), S(7495), S(7510))]);
  assert.deepEqual(a.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED"]);
  assert.equal(a.submicro.highSoFar.price + K, 7512);
  assert.equal(a.minute.highSoFar.price + K, 7512);
  assert.deepEqual([a.minute.countVoid ?? null, a.micro.countVoid ?? null], [null, null], "the 7510 line is gone: a close above 7510 kills nothing");
  const b = touch([bar(T, S(7360), S(7345), S(7350))]);
  assert.deepEqual([b.minute.countVoid ?? null, b.micro.countVoid ?? null, b.submicro.countVoid?.reason], [null, null, "SUBMICRO_W3_WRONG_CLOSE_BELOW"]);
  const c = touch([bar(T, S(7350), S(7330), S(7340))]);
  assert.deepEqual([c.minute.countVoid ?? null, c.micro.countVoid?.reason, c.submicro.countVoid?.reason], [null, "MICRO_W3_WRONG_CLOSE_BELOW", "SUBMICRO_W3_WRONG_CLOSE_BELOW"]);
  const d = touch([bar(T, S(7230), S(7200), S(7210))]);
  assert.equal(d.minute.countVoid?.reason, "MINUTE_W3_WRONG_CLOSE_BELOW");
  const n = touch([bar(T, S(7400), S(7350), S(7354))]);
  assert.deepEqual([n.minute.countVoid ?? null, n.micro.countVoid ?? null, n.submicro.countVoid ?? null], [null, null, null]);
});

test("Engine 3 v8 cage on the new cards: Submicro W3 (not W5) -> no end-of-wave-5 lock on either side; the same cage still locks on a W5 card", () => {
  const t = T + 60000, cw = shown(build(t), t);
  const card = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  const e22 = engine22ForV8(card);
  assert.deepEqual([e22.countKilled, e22.submicro.wave, e22.submicro.direction], [false, "W3", "UP"]);
  assert.equal(lastWaveAtTarget(e22).atTarget, false);
  const z = {low: 7480, high: 7500, midline: 7490, width: 20, id: "TEST"};
  const run = eng => cage({z, bar: {close: 7488}, ema: 7480, line: {ok: true, color: "YELLOW", reading: 55}, indexes: {ok: true, set: "DAY", need: 5, total: 8, bull: 8, bear: 8},
    trend: {ok: true, side: "ABOVE", blocks: null, len: 10, ema: 7470, last1hClose: 7488}, engine22: eng});
  const lock = (res, name, side) => res.locks.find(l => l.name === name && l.side === side)?.pass;
  const out = run(e22);
  for (const side of ["LONG", "SHORT"]) {
    assert.equal(lock(out, "NOT_AT_END_OF_WAVE_5_OR_C", side), true, side);
  }
  // control: the real cage does lock when Submicro is W5 UP with its 1.0 box touched (the 11:50 count) -> the test can see a lock
  const w5 = {...e22, submicro: {...e22.submicro, wave: "W5", levels: [{ratio: 1, price: 7494.5, touched: true, touchedAt: "2026-12-24T15:40:00Z"}]}};
  const ctl = run(w5);
  assert.equal(lock(ctl, "NOT_AT_END_OF_WAVE_5_OR_C", "LONG"), false);
  assert.equal(lock(ctl, "NOT_AT_END_OF_WAVE_5_OR_C", "SHORT"), true);
});
