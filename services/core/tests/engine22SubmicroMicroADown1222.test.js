// Engine 22 owner 12/22 ~07:05 / ~07:10 AZ (issue #475): "Complete wave 5.  Now do fibs for micro a down and fibs for submicro a down does this make
// sense?" / "Put these in right now so I can make sure they're correct in strategy card". Submicro W5 COMPLETE at 7434.50 ESH7 (12/21 07:30 AZ wick),
// Submicro a DOWN (retrace of W5 7346.75 -> 7434.50 at 0.618 / 0.786 / 1.0 / 1.272 / 1.618), Micro A DOWN (six-box retrace of Minute (i)
// 6922.25 -> 7434.50). Submicro + Micro only; Minute unchanged. Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, SUBMICRO_A_DOWN_1222_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {applyCountGateV1, cardMustHoldLineV1, cardIsLiveV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_A_DOWN_1222_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const S = x => x - K; // ESH7 -> stored
const touch = (bars, {currentPrice = null, storePath = null} = {}) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice, storePath}).ownerNov29LowerDegree;
const W5_BAR = Date.parse("2026-12-21T14:30:00Z"); // 12/21 07:30 AZ

test("anchors load clean; decision carries the owner's words and the Wave Reader call (CANDIDATE); the W5 end anchor is 7434.50 ESH7", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual(dec.ownerQuotes.map(q => q.az), ["2026-12-22 07:05", "2026-12-22 07:10"]);
  assert.match(dec.ownerQuote, /^Put these in right now/);
  assert.deepEqual([dec.callBy, dec.callStatus, dec.ownerDirected, dec.degrees], ["WAVE_READER", "CANDIDATE", true, ["submicro", "micro"]]);
  const a = A.document.anchors.find(x => x.cardRole === "submicro.r1222.w5.high");
  assert.deepEqual([a.price + K, a.ownerPrice, a.dateAz, a.timeAz, a.waveEndStatus, a.publishFromUtc], [7434.5, 7434.5, "2026-12-21", "07:30", "CONFIRMED", dec.effectiveFromUtc]);
});

test("before the decision: Micro blank, Submicro W5 UP plain card, unchanged; Minute / Minor / Subminute never change", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([b.micro.stage, b.submicro.stage], ["NO_OWNER_COUNT", "SUBMICRO_W5_UP_END_CANDIDATE_1218"]);
  for (const d of ["minor", "minute", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("Submicro a DOWN: W5 complete at 7434.50; the owner's five boxes 7380.25 / 7365.50 / 7346.75 / 7323.00 / 7292.50 (nothing past 1.618)", () => {
  const s = build(T + 60000).submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.parentDegree, s.parentWave], ["A", "DOWN", "SUBMICRO_A_DOWN_AFTER_W5_COMPLETE_1222", "micro", "A"]);
  assert.deepEqual([s.w5Complete.status, s.w5Complete.ownerConfirmed, s.w5Complete.price + K, s.w5Complete.length, s.aStart.price + K], ["COMPLETE", true, 7434.5, 87.75, 7434.5]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K]), [[0.618, 7380.25], [0.786, 7365.5], [1, 7346.75], [1.272, 7323], [1.618, 7292.5]]);
  assert.ok(s.levels.length <= 6 && s.levels.every(l => l.ratio <= 1.618 && l.displayOnly === undefined));
  // touches reached before the decision time are recorded (0.618 by the 12/22 05:40 AZ bar low 7379.25; low so far 7366.25 at 06:10 AZ)
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.equal(s.levels[0].touchedAtUtc, "2026-12-22T12:50:00.000Z");
  assert.deepEqual([s.lowSoFar.price + K, s.lowSoFar.timeAz], [7366.25, "06:10"]);
  assert.deepEqual([s.mustHold.price + K, s.mustHold.type, s.readerInvalidation.price + K, s.readerInvalidation.type, s.aWrongIf.type], [7434.5, "CLOSE_ABOVE", 7434.5, "CLOSE_ABOVE", "CLOSE_ABOVE"]);
  assert.deepEqual([s.next.rows.length, s.next.rows[0].wave, s.next.rows[0].direction, s.next.rows[0].levels.length], [1, "B", "UP", 0]);
  assert.equal(s.killRule.ownerRemoved, true); // stop line unchanged (OFF)
  assert.deepEqual([s.publishFromUtc, s.publishedAtUtc], [dec.effectiveFromUtc, dec.effectiveFromUtc]);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(s)));
});

test("Micro A DOWN: six boxes from the shared ladder (retrace of Minute (i) 6922.25 -> 7434.50), 1.000 = hard limit display only; wrong above 7434.50", () => {
  const m = build(T + 60000).micro;
  assert.deepEqual([m.activeWave, m.direction, m.stage], ["A", "DOWN", "MICRO_A_DOWN_AFTER_MINUTE_I_1222"]);
  const shared = retraceSixBoxLevelsV1({impulseStart: S(6922.25), impulseEnd: S(7434.5), hardLimit: S(6922.25), levelType: "MICRO_A_RETRACEMENT_OF_MINUTE_I"});
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), [[0.236, 7313.5], [0.382, 7238.75], [0.5, 7178.5], [0.618, 7118], [0.786, 7031.75], [1, 6922.25]]);
  assert.deepEqual(m.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.deepEqual([m.hardLimit.price + K, m.hardLimit.type, m.mustHold.price + K, m.mustHold.type], [6922.25, "CLOSE_BELOW", 7434.5, "CLOSE_ABOVE"]);
  assert.ok(m.levels.every(l => l.ratio <= 1.0) && m.levels.every(l => l.status === "WATCH"));
  assert.deepEqual([m.next.rows[0].wave, m.next.rows[0].direction, m.next.rows[0].levels.length], ["B", "UP", 0]);
  assert.equal(m.killRule.ownerRemoved, true);
  assert.deepEqual([m.publishFromUtc, m.publishedAtUtc], [dec.effectiveFromUtc, dec.effectiveFromUtc]);
  assert.equal(cardIsLiveV1(m), true);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(m)));
});

test("readers: shown cards display ESH7 numbers; Engine 3 v7 / Engine 29 read Submicro A DOWN (5 boxes); count gate: Micro live", () => {
  const t = T + 60000, cw = shown(build(t), t), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), [7380.25, 7365.5, 7346.75, 7323, 7292.5]);
  assert.deepEqual(p.micro.levels.map(l => l.displayPrice), [7313.5, 7238.75, 7178.5, 7118, 7031.75, 6922.25]);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.levels.length, r.levels[0].price, r.invalidation.price, r.invalidation.when], ["A", "DOWN", 5, 7380.25, 7434.5, "CLOSE_ABOVE"]);
    assert.equal(r.levels[0].touched, true);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount], [true, "A", 5]);
  assert.deepEqual([cardMustHoldLineV1(build(t).submicro).type, cardMustHoldLineV1(build(t).micro).type], ["CLOSE_ABOVE", "CLOSE_ABOVE"]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  assert.deepEqual([g.degreesChecked.find(d => d.degree === "micro").live, g.degreesChecked.find(d => d.degree === "submicro").live], [true, true]);
});

test("touches: bars before the W5 end bar and a live price change nothing new; no submicro/micro A8 store entry", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-1222-")), storePath = path.join(dir, "touches.json");
  const p = touch([bar(W5_BAR - 600000, S(7400), S(7100), S(7390))], {currentPrice: S(7000), storePath});
  assert.deepEqual(p.submicro.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]); // only the recorded 0.618
  assert.deepEqual(p.micro.levels.map(l => l.status), ["WATCH", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.equal(p.submicro.lowSoFar.price + K, 7366.25); // recorded floor kept
  assert.equal(p.micro.lowSoFar, undefined);
  const saved = fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, "utf8")) : {};
  assert.deepEqual(Object.keys(saved.models ?? {}).filter(k => /micro/i.test(k)), []);
  fs.rmSync(dir, {recursive: true, force: true});
});

test("touches after the W5 end bar: lows touch boxes and lower the low so far; closes above 7434.50 void both; close below 6922.25 kills Micro and voids Submicro; wicks do not", () => {
  const a = touch([bar(T, S(7390), S(7360), S(7380))]); // low 7360 reaches Submicro 0.786 7365.50 only
  assert.deepEqual(a.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual([a.submicro.lowSoFar.price + K, a.micro.lowSoFar.price + K, a.micro.levels.filter(l => l.status === "TOUCHED").length], [7360, 7360, 0]);
  const b = touch([bar(T, S(7200), S(7170), S(7190))]); // low 7170 reaches Micro 0.236 / 0.382 / 0.5 and Submicro 1.618
  assert.deepEqual(b.micro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual(b.submicro.levels.map(l => l.status), Array(5).fill("TOUCHED"));
  const wick = touch([bar(T, S(7440), S(7380), S(7430))]); // wick above 7434.50, close below
  assert.deepEqual([wick.submicro.countVoid, wick.micro.countVoid], [undefined, undefined]);
  const c = touch([bar(T, S(7450), S(7430), S(7440))]);
  assert.deepEqual([c.submicro.countVoid.reason, c.micro.countVoid.reason, c.submicro.mustHold.status, c.micro.status], ["SUBMICRO_A_WRONG_CLOSE_ABOVE", "MICRO_A_WRONG_CLOSE_ABOVE", "BROKEN", "COUNT_VOID"]);
  const d = touch([bar(T, S(6930), S(6900), S(6910))]);
  assert.deepEqual([d.micro.status, d.micro.countDead.reason, d.micro.hardLimit.status, d.submicro.status, d.submicro.countVoid.reason],
    ["COUNT_DEAD", "MICRO_A_CLOSE_BELOW_I_START", "BROKEN", "COUNT_VOID", "SUBMICRO_A_PARENT_MICRO_COUNT_DEAD"]);
  const now = T + 4 * 3600000, cw = applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: c}, ownerAnchors: A, evaluationTimeMs: now,
    guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now, r6});
    assert.deepEqual([r.read, r.expectation.state], [true, "CANCELLED"]);
  }
});
