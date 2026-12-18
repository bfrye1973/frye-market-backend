// Engine 22 owner 12/18 ~12:42 AZ (issue #475): "Yes it topped out at 7383.75. No make micro a down fibs, then submicro abc fib into micro a fib"
// on the Wave Reader proposal 12:44 AZ: Submicro W5 COMPLETE at 7383.75 ESH7; Submicro a-b-c DOWN: a 7383.75 -> 7348.50, b 7368.50, c boxes
// 7346.75 / 7333.25 / 7323.75 / 7311.50; wrong if a 10m close above 7383.75. CASCADE (owner 11:13 AZ): Minute (i) end 7383.75 owner-confirmed
// (status only). Micro (not built), Minor and up unchanged. Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, SUBMICRO_ABC_DOWN_1218_DECISION_ID, MINUTE_I_END_CONFIRMED_1218_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {applyCountGateV1, cardMustHoldLineV1, cardIsLiveV1} from "../logic/engine22/gate/countGateV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_ABC_DOWN_1218_DECISION_ID);
const decM = A.document.policyDecisions.find(d => d.id === MINUTE_I_END_CONFIRMED_1218_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null, storePath: null}).ownerNov29LowerDegree;
const S = x => x - K; // ESH7 -> stored

test("anchors load clean; decisions carry the owner's words, the standing OK and the Wave Reader call (CANDIDATE)", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.match(dec.ownerQuote, /^Yes it topped out at 7383\.75/);
  assert.equal(dec.ownerQuoteAz, "2026-12-18 12:42");
  assert.match(dec.ownerStandingOk, /for today and monday/);
  assert.match(decM.ownerStandingOk, /if submicro 5 is complete/);
  assert.deepEqual([dec.callBy, dec.callStatus, dec.ownerDirected, dec.degrees, decM.degrees], ["WAVE_READER", "CANDIDATE", true, ["submicro"], ["minute"]]);
  assert.equal(decM.effectiveFromUtc, dec.effectiveFromUtc);
  const pts = ["submicro.r1218.w5.high", "submicro.r1218c.a.end", "submicro.r1218c.b.high"].map(r => A.document.anchors.find(x => x.cardRole === r));
  assert.deepEqual(pts.map(a => [a.price + K, a.dateAz, a.timeAz]), [[7383.75, "2026-12-18", "10:20"], [7348.5, "2026-12-18", "10:50"], [7368.5, "2026-12-18", "12:00"]]);
  for (const a of pts.slice(1)) assert.equal(a.publishFromUtc, dec.effectiveFromUtc);
});

test("before the decision: Submicro W5 UP card, Minute (i) end CANDIDATE; after: Submicro c DOWN with four boxes, Minute (i) end CONFIRMED; others unchanged", () => {
  const b = build(T - 60000), r = build(T + 60000), s = r.submicro, m = r.minute;
  assert.equal(b.submicro.stage, "SUBMICRO_W5_UP_END_CANDIDATE_1218");
  assert.equal(b.minute.w1End.status, "CANDIDATE");
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.status], ["C", "DOWN", "SUBMICRO_C_DOWN_AFTER_W5_1218", "SUBMICRO_C_DOWN_DEVELOPING"]);
  assert.deepEqual([s.priorWave.wave, s.priorWave.status, s.priorWave.end.price + K], ["W5", "COMPLETE", 7383.75]);
  assert.deepEqual(s.waves.map(w => [w.wave, w.length ?? null]), [["A", 35.25], ["B", 20], ["C", null]]);
  assert.equal(s.bRatioOfA, 0.57);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K, l.status]), [[0.618, 7346.75, "WATCH"], [1, 7333.25, "WATCH"], [1.272, 7323.75, "WATCH"], [1.618, 7311.5, "WATCH"]]);
  assert.ok(s.levels.length <= 6 && s.levels.every(l => l.ratio <= 1.618));
  assert.equal(s.waveEnd, undefined); // no wave end on the c card: Engine 3 never reads the c as complete
  assert.deepEqual([s.readerInvalidation.price + K, s.readerInvalidation.type, s.mustHold.price + K], [7383.75, "CLOSE_ABOVE", 7383.75]);
  assert.deepEqual([cardMustHoldLineV1(s).type, cardMustHoldLineV1(s).price + K], ["CLOSE_ABOVE", 7383.75]);
  assert.deepEqual([s.next.rows.length, s.next.rows[0].wave, s.next.rows[0].direction, s.next.rows[0].levels.length], [1, "B", "UP", 0]);
  assert.deepEqual([s.publishFromUtc, s.publishedAtUtc, s.callBy, s.callStatus], [dec.effectiveFromUtc, dec.effectiveFromUtc, "WAVE_READER", "CANDIDATE"]);
  // Minute: status only
  assert.deepEqual([m.w1End.status, m.w1.high.waveEndStatus, m.waves[0].inner[4].status], ["CONFIRMED", "CONFIRMED", "COMPLETE"]);
  assert.deepEqual(m.levels.map(l => l.price), b.minute.levels.map(l => l.price));
  assert.deepEqual([m.w1NotDone.price, m.w1NotDone.type, m.hardLimit.price, m.activeWave, m.direction], [b.minute.w1NotDone.price, "CLOSE_ABOVE", b.minute.hardLimit.price, "W2", "DOWN"]);
  assert.match(m.w1NotDone.label, /EMERGENCY RECOUNT/);
  for (const d of ["primary", "intermediate", "minor", "subminute", "micro"]) assert.deepEqual(r[d], b[d], d);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify([s, m])));
});

test("readers: Engine 3 v7 reads Submicro C DOWN (4 levels, wrong on a close above 7383.75); Engine 29 4 levels; gate; wave-read; Engine 6", () => {
  const t = T + 60000, cw = shown(build(t), t);
  assert.deepEqual(cw.ownerNov29LowerDegree.submicro.levels.map(l => l.displayPrice), [7346.75, 7333.25, 7323.75, 7311.5]);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.levels.map(l => l.price), r.invalidation.price, r.invalidation.when, r.expectation.state],
      ["C", "DOWN", [7346.75, 7333.25, 7323.75, 7311.5], 7383.75, "CLOSE_ABOVE", "ACTIVE"]);
    assert.equal(r.complete, false);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount], [true, "C", 4]);
  assert.ok(waveReadFibLevelsV1(cw).minute, "wave-read minute fibs");
  assert.equal(cardIsLiveV1(build(t).minute), true);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  for (const d of ["submicro", "minute"]) assert.equal(g.degreesChecked.find(x => x.degree === d).live, true, d);
  const adv = buildEngine6AdvisoryContext({snapshot: {strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}}});
  assert.equal(adv.wave.ownerLowerDegreeTransition.available, true);
});

test("touches: only bars from the decision time; a low to 7333 touches 7346.75 and 7333.25; close above 7383.75 = void, Engine 3 cancels; a wick is not", () => {
  const before = touch([bar(T - 600000, S(7390), S(7300), S(7360))]);
  assert.deepEqual([before.submicro.levels.map(l => l.status), before.submicro.lowSoFar, before.submicro.countVoid], [["WATCH", "WATCH", "WATCH", "WATCH"], undefined, undefined]);
  const x = touch([bar(T, S(7360), S(7333), S(7340))]);
  assert.deepEqual([x.submicro.levels.map(l => l.status), x.submicro.lowSoFar.price + K], [["TOUCHED", "TOUCHED", "WATCH", "WATCH"], 7333]);
  const wick = touch([bar(T, S(7390), S(7360), S(7380))]);
  assert.equal(wick.submicro.countVoid, undefined);
  const v = touch([bar(T, S(7390), S(7370), S(7385))]);
  assert.deepEqual([v.submicro.status, v.submicro.countVoid.reason, v.submicro.readerInvalidation.status], ["COUNT_VOID", "SUBMICRO_ABC_WRONG_CLOSE_ABOVE", "BROKEN"]);
  assert.equal(v.minute.status, "MINUTE_I_NOT_DONE"); // the Minute card keeps its own line (same price)
  const now = T + 4 * 3600000, r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: shown(v, now)}, now, r6: true});
  assert.equal(r.expectation.state, "CANCELLED");
});
