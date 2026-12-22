// Engine 22 owner 12/18 12:03-12:04 AZ (issue #475): "tell reader to minute wave 1 fibs in when should be around 7381" on the Wave Reader
// proposal 12:10 AZ (relayed by the Engine 22 Manager): MINUTE only. (i) 6922.25 -> 7383.75 ESH7 (end CANDIDATE), inner (1)-(5),
// (ii) DOWN six boxes 7274.75 / 7207.50 / 7153.00 / 7098.50 / 7021.00 / 6922.25. Submicro, Micro, Minor and up unchanged.
// Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars (made-up prices). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, MINUTE_II_1218_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {applyCountGateV1, cardMustHoldLineV1, cardIsLiveV1} from "../logic/engine22/gate/countGateV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === MINUTE_II_1218_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const I_END = Date.parse("2026-12-18T17:20:00Z"); // (i) end bar start, 12/18 10:20 AZ
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice: null, storePath: null}).ownerNov29LowerDegree;
const S = x => x - K; // ESH7 -> stored

test("anchors load clean; decision carries the owner's words, the standing OK and the Wave Reader call (CANDIDATE)", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz], ["tell reader to minute wave 1 fibs in when should be around 7381", "2026-12-18 12:04"]);
  assert.match(dec.ownerStandingOk, /for today and monday/);
  assert.deepEqual([dec.callBy, dec.callStatus, dec.ownerDirected, dec.degrees], ["WAVE_READER", "CANDIDATE", true, ["minute"]]);
  const pts = ["i.start", "w1.start", "w1.end", "w2.low", "w3.high", "w4.low", "i.end"].map(r => A.document.anchors.find(x => x.cardRole === `minute.r1218.${r}`));
  assert.deepEqual(pts.map(a => [a.price + K, a.dateAz, a.timeAz]), [[6922.25, "2026-12-15", "18:40"], [6948.75, "2026-12-16", "09:10"], [7058.5, "2026-12-16", "11:50"],
    [7019.5, "2026-12-16", "14:00"], [7276.75, "2026-12-17", "14:00"], [7218.5, "2026-12-17", "19:40"], [7383.75, "2026-12-18", "10:20"]]);
  for (const a of pts) assert.equal(a.publishFromUtc, dec.effectiveFromUtc);
});

test("before the decision: the dead 12/17 Minute card; after: Minute (ii) DOWN from 7383.75 with six boxes; every other degree unchanged", () => {
  const b = build(T - 60000), r = build(T + 60000), m = r.minute;
  assert.equal(b.minute.stage, "MINUTE_II_DOWN_AFTER_I_1217");
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.w1.high.price + K, m.w1.high.waveEndStatus, m.w1.length], ["W2", "DOWN", "MINUTE_II_DOWN_AFTER_I_1218", 7383.75, "CANDIDATE", 461.5]);
  assert.deepEqual(m.waves[0].inner.map(w => [w.mark, w.to.price + K, w.length]),
    [["(1)", 7058.5, 109.75], ["(2)", 7019.5, 39], ["(3)", 7276.75, 257.25], ["(4)", 7218.5, 58.25], ["(5)", 7383.75, 165.25]]);
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), [[0.236, 7274.75], [0.382, 7207.5], [0.5, 7153], [0.618, 7098.5], [0.786, 7021], [1, 6922.25]]);
  assert.equal(m.levels[5].displayOnly, true);
  assert.deepEqual([m.w1NotDone.price + K, m.w1NotDone.type, m.hardLimit.price + K, m.hardLimit.type], [7383.75, "CLOSE_ABOVE", 6922.25, "CLOSE_BELOW"]);
  assert.deepEqual([cardMustHoldLineV1(m).type, cardMustHoldLineV1(m).price + K], ["CLOSE_BELOW", 6922.25]);
  assert.equal(m.killRule.ownerRemoved, true);
  assert.deepEqual([m.next.rows.length, m.next.rows[0].mark, m.next.rows[0].levels.length], [1, "(iii)", 0]);
  assert.deepEqual([m.publishFromUtc, m.publishedAtUtc, m.ownerDecision.id], [dec.effectiveFromUtc, dec.effectiveFromUtc, MINUTE_II_1218_DECISION_ID]);
  for (const d of ["primary", "intermediate", "minor", "subminute", "micro", "submicro"]) assert.deepEqual(r[d], b[d], d);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(m)));
});

test("readers: Engine 3 v7 / Engine 29 still read Submicro W5 UP; wave-read fibs show the Minute boxes; count gate Minute live; Engine 6 advisory reads", () => {
  const t = T + 60000, cw = shown(build(t), t);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction], ["W5", "UP"]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave], [true, "W5"]);
  const f = waveReadFibLevelsV1(cw).minute;
  assert.ok(f, "wave-read minute fibs");
  assert.equal(cardIsLiveV1(build(t).minute), true);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  assert.equal(g.degreesChecked.find(x => x.degree === "minute").live, true);
  const adv = buildEngine6AdvisoryContext({snapshot: {strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}}});
  assert.equal(adv.wave.ownerLowerDegreeTransition.available, true);
});

test("touches: only bars after the (i) end bar; a low to 7270 touches 0.236; close above 7383.75 = (i) not done; close below 6922.25 = dead; wicks are not", () => {
  const before = touch([bar(I_END - 600000, S(7390), S(7000), S(7380))]);
  assert.deepEqual(before.minute.levels.map(l => l.status).filter(s => s === "TOUCHED"), []);
  const x = touch([bar(I_END + 600000, S(7300), S(7270), S(7290))]);
  assert.deepEqual([x.minute.levels[0].status, x.minute.levels[1].status, x.minute.lowSoFar.price + K], ["TOUCHED", x.minute.levels[1].status, 7270]);
  assert.notEqual(x.minute.levels[1].status, "TOUCHED");
  const v = touch([bar(T, S(7400), S(7380), S(7390))]);
  assert.deepEqual([v.minute.status, v.minute.countVoid.reason, v.minute.w1NotDone.status], ["MINUTE_I_NOT_DONE", "MINUTE_I_NOT_DONE", "BROKEN"]);
  const wick = touch([bar(T, S(7400), S(6900), S(7300))]);
  assert.deepEqual([wick.minute.countVoid, wick.minute.countDead], [undefined, undefined]);
  const d = touch([bar(T, S(6950), S(6890), S(6900))]);
  assert.deepEqual([d.minute.status, d.minute.countDead.reason, d.minute.mustHold.status], ["COUNT_DEAD", "MINUTE_II_CLOSE_BELOW_I_START", "BROKEN"]);
  assert.equal(d.submicro.stage, "SUBMICRO_W5_UP_END_CANDIDATE_1218"); // the Submicro card has its own lines
});
