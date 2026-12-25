// Engine 22 owner 12/24 09:43 AZ ("Make that line 7510 if 7510   breaks our whole Model is broken we will have reevaluate it"; 09:50
// "Yes", relayed by the Engine 22 Manager). Decision count-line-7510-20261224. MINUTE (ii) DOWN: wrong-if moves from a 10m close above
// the (i) end 7434.50 ESH7 to a 10m close above 7510.00 ESH7 (stored 7446.25); the old line + its 12/23 13:50 AZ break stay as history.
// MICRO B UP: adds the same upper line; start line 7344.25 stays. SUBMICRO: unchanged. Live anchors file; synthetic bars.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, COUNT_LINE_7510_1224_DECISION_ID, MICRO_B_SUBMICRO_C_1223_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, applyCountLine7510_1224V1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {countHealthV1} from "../logic/engine22/health/cardHealthV1.js";
import {deadDegreesV1} from "../logic/engine22/gate/standDownV1.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";

const A = loadOwnerAnchors(), K = 63.75, S = x => x - K;
const dec = A.document.policyDecisions.find(d => d.id === COUNT_LINE_7510_1224_DECISION_ID);
const prev = A.document.policyDecisions.find(d => d.id === MICRO_B_SUBMICRO_C_1223_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const OLD_BREAK = Date.parse("2026-12-23T20:40:00Z"); // 12/23 13:40 AZ bar, close 7435.50 ESH7
const touch = (bars, t = T + 60000) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(t))},
  bars10m: bars, evaluationTimeMs: t + 4 * 3600000, currentPrice: null}).ownerNov29LowerDegree;
const health = c => countHealthV1(c, {degrees: ["minor", "minute", "micro", "submicro"]});

test("anchors load clean; owner's words quoted; line 7510.00 ESH7 = 7446.25 stored; switch after the 12/23 decision", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz, dec.status, dec.degrees],
    ["Make that line 7510 if 7510   breaks our whole Model is broken we will have reevaluate it", "2026-12-24 09:43", "OWNER_APPROVED", ["minute", "micro"]]);
  assert.deepEqual([dec.line.type, dec.line.timeframe, dec.line.esh7, dec.line.stored, dec.line.esh7 - K], ["CLOSE_ABOVE", "10m", 7510, 7446.25, 7446.25]);
  assert.ok(T > Date.parse(prev.effectiveFromUtc) && T >= Date.parse(dec.publishFromUtc));
  assert.deepEqual([dec.previousLines[0].esh7, dec.previousLines[0].stored, dec.previousLines[0].brokenCloseEsh7], [7434.5, 7370.75, 7435.5]);
});

test("before the switch: every card unchanged; after: only Minute / Micro change, Submicro / Minor identical", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.equal(b.minute.w1NotDone.price + K, 7434.5);
  assert.equal(b.micro.bWrongIfAbove, undefined);
  for (const d of ["submicro", "minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
  const { w1NotDone: _w, previousLines: _p, lineUpdate: _u, countLine7510_1224: _f, ...restR } = r.minute;
  const { w1NotDone: _w2, ...restB } = b.minute;
  assert.deepEqual(restR, restB, "Minute: only the upper line changes");
  const { bWrongIfAbove: _a, lineUpdate: _u2, countLine7510_1224: _f2, ...mR } = r.micro;
  assert.deepEqual(mR, b.micro, "Micro: only the upper line is added");
});

test("MINUTE: line 7510.00 close-above; (i) end 7434.50, boxes, hard limit 6922.25 unchanged; old line kept as history, not counted", () => {
  const m = build(T + 60000).minute, b = build(T - 60000).minute;
  assert.deepEqual([m.w1NotDone.price + K, m.w1NotDone.type, m.w1NotDone.timeframe, m.w1NotDone.ownerLine, m.w1NotDone.fromUtc],
    [7510, "CLOSE_ABOVE", "10m", true, dec.effectiveFromUtc]);
  assert.equal(m.w1.high.price + K, 7434.5);
  assert.equal(m.hardLimit.price + K, 6922.25);
  assert.deepEqual(m.levels, b.levels);
  assert.deepEqual([m.previousLines.length, m.previousLines[0].price + K, m.previousLines[0].status, m.previousLines[0].counted, m.previousLines[0].brokenCloseAz],
    [1, 7434.5, "REPLACED_BY_OWNER", false, "2026-12-23 13:50"]);
  assert.equal(m.lineUpdate.quote, dec.ownerQuote);
  assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(m)));
});

test("MICRO B: adds the 7510.00 close-above line; start line 7344.25 (close below) stays the reader line", () => {
  const m = build(T + 60000).micro;
  assert.deepEqual([m.bWrongIfAbove.price + K, m.bWrongIfAbove.type, m.bWrongIfAbove.ownerLine], [7510, "CLOSE_ABOVE", true]);
  assert.deepEqual([m.readerInvalidation.price + K, m.readerInvalidation.type, m.mustHold.price + K], [7344.25, "CLOSE_BELOW", 7344.25]);
  assert.deepEqual([m.activeWave, m.direction, m.stage], ["B", "UP", "MICRO_B_UP_STILL_RUNNING_1223"]);
});

test("health + stand-down: the 12/23 close 7435.50 no longer kills Minute; a wick above 7510 = alive; a close above 7510 = Minute + Micro dead", () => {
  const real = [bar(OLD_BREAK, S(7436), S(7429), S(7435.5)), bar(OLD_BREAK + 600000, S(7499.25), S(7480), S(7497.25))];
  // Before the switch, the old break kills Minute (today's live state).
  const pre = touch(real, T - 60000);
  assert.equal(pre.minute.countVoid?.reason, "MINUTE_I_NOT_DONE");
  assert.deepEqual(health(pre).dead, ["minute"]);
  // After the switch: alive, stand-down clears.
  const a = touch(real);
  assert.deepEqual([a.minute.countVoid ?? null, a.micro.countVoid ?? null], [null, null]);
  assert.deepEqual(health(a).dead, []);
  assert.deepEqual(deadDegreesV1({cards: a}), []);
  // A wick above 7510 with a close under it: still alive.
  const w = touch([...real, bar(T, S(7515), S(7500), S(7508))]);
  assert.deepEqual([w.minute.countVoid ?? null, w.micro.countVoid ?? null], [null, null]);
  // A 10m close above 7510.00 after the switch: whole count dead.
  const k = touch([...real, bar(T, S(7515), S(7500), S(7511))]);
  assert.deepEqual([k.minute.countVoid?.reason, k.micro.countVoid?.reason], ["MINUTE_COUNT_WRONG_ABOVE_OWNER_LINE", "MICRO_B_WRONG_CLOSE_ABOVE_OWNER_LINE"]);
  assert.deepEqual([k.minute.w1NotDone.status, k.micro.bWrongIfAbove.status], ["BROKEN", "BROKEN"]);
  assert.equal(k.submicro.countVoid ?? null, null, "Submicro has its own lines");
  assert.deepEqual(health(k).dead, ["minute", "micro"]);
  assert.deepEqual(deadDegreesV1({cards: k}), ["minute", "micro"]);
  // The start line still works: close below 7344.25 = Micro B wrong.
  const lo = touch([bar(T, S(7350), S(7340), S(7342))]);
  assert.equal(lo.micro.countVoid?.reason, "MICRO_B_WRONG_CLOSE_BELOW");
});

test("readers: Engine 3 v8 Micro reader + count gate still read the cards after the switch", () => {
  const t = T + 60000;
  const cw = applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: build(t)}, ownerAnchors: A, evaluationTimeMs: t,
    guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
  const mr = readMicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t});
  assert.equal(mr.read, true, mr.reason);
  assert.deepEqual([mr.wave, mr.direction, mr.broken], ["B", "UP", false]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  for (const d of ["minute", "micro"]) assert.equal(g.degreesChecked.find(x => x.degree === d)?.live, true, d);
  // wave-read-inputs publishes the owner line on both cards (ESH7 display 7510.00); Submicro has none.
  const fl = waveReadFibLevelsV1(cw);
  for (const d of ["minute", "micro"]) assert.deepEqual([fl[d]?.ownerLine?.price + K, fl[d]?.ownerLine?.displayPrice, fl[d]?.ownerLine?.type], [7510, 7510, "CLOSE_ABOVE"], d);
  assert.equal(fl.submicro?.ownerLine, undefined);
  const flPre = waveReadFibLevelsV1(applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: build(T - 60000)}, ownerAnchors: A, evaluationTimeMs: T - 60000,
    guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}}));
  assert.equal(flPre.minute?.ownerLine, undefined);
});

test("fail closed: wrong roll, line not above the old line, before the switch -> cards unchanged", () => {
  const pre = build(T - 60000);
  const d = {id: dec.id, fromMs: T, fromUtc: dec.effectiveFromUtc, publishUtc: dec.publishFromUtc, quote: dec.ownerQuote, quoteAz: dec.ownerQuoteAz,
    quotes: dec.ownerQuotes, line: dec.line, previousLines: dec.previousLines, rollCoefficient: K};
  assert.notEqual(applyCountLine7510_1224V1(pre, d, T + 60000), pre);
  assert.equal(applyCountLine7510_1224V1(pre, {...d, line: {...dec.line, stored: 7446}}, T + 60000), pre);
  assert.equal(applyCountLine7510_1224V1(pre, {...d, line: {...dec.line, stored: S(7400), esh7: 7400}}, T + 60000).minute, pre.minute);
  assert.equal(applyCountLine7510_1224V1(pre, d, T - 60000), pre);
});
