// Engine 22 owner 12/18 ~10:57 / ~11:00 AZ (issue #475): "please update submicro right now show wave 5 could possible be done show wave 5 fibs up";
// "that was dead on ... put these in submicro now" on the Wave Reader proposal: Submicro W1-W5 UP from 7236.00 ESH7, W5 end CANDIDATE 7383.75,
// W5 boxes 7381.75 (TOUCHED) / 7403.50 / 7423.50, cap 7438.75. Submicro only. Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic bars.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, SUBMICRO_W5_UP_1218_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {applyCountGateV1, cardMustHoldLineV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_W5_UP_1218_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = (bars, {currentPrice = null, storePath = null} = {}) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice, storePath}).ownerNov29LowerDegree;
const S = x => x - K; // ESH7 -> stored

test("anchors load clean; decision carries the owner's words and the Wave Reader call (CANDIDATE)", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual(dec.ownerQuotes.map(q => q.az), ["2026-12-18 10:50", "2026-12-18 10:57", "2026-12-18 11:00"]);
  assert.match(dec.ownerQuote, /put these in submicro now$/);
  assert.deepEqual([dec.callBy, dec.callStatus, dec.ownerDirected, dec.degrees], ["WAVE_READER", "CANDIDATE", true, ["submicro"]]);
  const pts = ["w1.start", "w1.end", "w2.low", "w3.high", "w4.low", "w5.high"].map(r => A.document.anchors.find(x => x.cardRole === `submicro.r1218.${r}`));
  assert.deepEqual(pts.map(a => [a.price + K, a.timeAz]), [[7236, "06:40"], [7292.75, "07:50"], [7268, "08:00"], [7360, "09:10"], [7346.75, "09:20"], [7383.75, "10:20"]]);
  for (const a of pts) assert.equal(a.publishFromUtc, dec.effectiveFromUtc);
});

test("before the decision: the 12/17 Submicro card; after: Submicro W5 UP end CANDIDATE with the three W5 boxes; other degrees unchanged", () => {
  const b = build(T - 60000), r = build(T + 60000), s = r.submicro;
  assert.equal(b.submicro.stage, "SUBMICRO_A_DOWN_IN_MINUTE_II_1217");
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.waveEnd.status, s.waveEnd.price + K], ["W5", "UP", "SUBMICRO_W5_UP_END_CANDIDATE_1218", "CANDIDATE", 7383.75]);
  assert.deepEqual(s.waves.map(w => w.length), [56.75, 24.75, 92, 13.25, 37]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K, l.status]), [[0.618, 7381.75, "TOUCHED"], [1, 7403.5, "WATCH"], [0.618, 7423.5, "WATCH"]]);
  assert.equal(s.levels[0].touchedAtUtc, "2026-12-18T17:30:00.000Z"); // the 10:20 AZ bar close, before the decision time
  assert.ok(s.levels.length <= 6 && s.levels.every(l => l.ratio <= 1.618 && l.price < s.w5MaxBelow));
  assert.equal(s.w5MaxBelow + K, 7438.75);
  assert.deepEqual([s.readerInvalidation.price + K, s.readerInvalidation.type, s.mustHold.price + K, s.endConfirm.price + K, s.endConfirm.type, s.w5Extending.price + K, s.w5Extending.type],
    [7268, "CLOSE_BELOW", 7268, 7346.75, "CLOSE_BELOW", 7383.75, "CLOSE_ABOVE"]);
  assert.equal(s.killRule.ownerRemoved, true);
  assert.deepEqual([s.next.rows.length, s.next.rows[0].levels.length], [1, 0]);
  assert.deepEqual([s.publishFromUtc, s.publishedAtUtc], [dec.effectiveFromUtc, dec.effectiveFromUtc]);
  for (const d of ["minor", "minute", "micro", "subminute"]) assert.deepEqual(r[d], b[d], d);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(s)));
});

test("readers: Engine 3 v7 reads W5 UP, invalid on a 10m close below 7268.00; Engine 29 3 levels; count gate must hold close below 7268.00", () => {
  const t = T + 60000, cw = shown(build(t), t);
  assert.deepEqual(cw.ownerNov29LowerDegree.submicro.levels.map(l => l.displayPrice), [7381.75, 7403.5, 7423.5]);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.levels.map(l => l.price), r.invalidation.price, r.invalidation.when, r.expectation.state],
      ["W5", "UP", [7381.75, 7403.5, 7423.5], 7268, "CLOSE_BELOW", "ACTIVE"]);
    assert.equal(r.levels[0].touched, true);
    if (r6) assert.deepEqual([r.waveEnd.status, r.waveEnd.price, r.complete], ["CANDIDATE", 7383.75, false]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount], [true, "W5", 3]);
  assert.deepEqual([cardMustHoldLineV1(build(t).submicro).type, cardMustHoldLineV1(build(t).submicro).price + K], ["CLOSE_BELOW", 7268]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  assert.equal(g.degreesChecked.find(x => x.degree === "submicro").live, true);
});

test("touches: bars before the decision time (and a live price) change nothing; no submicro A8 store entry", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-w5-")), storePath = path.join(dir, "touches.json");
  const p = touch([bar(T - 1200000, S(7430), S(7250), S(7420)), bar(T - 600000, S(7425), S(7260), S(7265))], {currentPrice: S(7440), storePath});
  assert.deepEqual(p.submicro.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH"]);
  assert.deepEqual([p.submicro.highSoFar, p.submicro.countDead, p.submicro.w5Extending.status], [undefined, undefined, "WATCHING"]);
  const saved = fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, "utf8")) : {};
  assert.deepEqual(Object.keys(saved.models ?? {}).filter(k => /submicro/i.test(k)), []);
  fs.rmSync(dir, {recursive: true, force: true});
});

test("lines after the decision: high to 7404 touches 7403.50; close above 7383.75 = still extending (not dead); close below W4 = confirm met; close below 7268 = dead, Engine 3 cancels", () => {
  const x = touch([bar(T, S(7404), S(7380), S(7390))]);
  assert.deepEqual(x.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH"]);
  assert.deepEqual([x.submicro.status, x.submicro.w5Extending.status, x.submicro.highSoFar.price + K, x.submicro.countDead], ["SUBMICRO_W5_EXTENDING", "BROKEN", 7404, undefined]);
  const c = touch([bar(T, S(7360), S(7340), S(7345))]);
  assert.deepEqual([c.submicro.status, c.submicro.endConfirm.status, c.submicro.waveEnd.status, c.submicro.countDead], ["SUBMICRO_W5_END_CONFIRM_MET_OWNER_TO_CONFIRM", "MET", "CANDIDATE", undefined]);
  const wick = touch([bar(T, S(7360), S(7260), S(7350))]); // wick below W2 and W4, close above both
  assert.deepEqual([wick.submicro.countDead, wick.submicro.endConfirm.status], [undefined, "WATCHING"]);
  const d = touch([bar(T, S(7300), S(7250), S(7260))]);
  assert.deepEqual([d.submicro.status, d.submicro.countDead.reason, d.submicro.readerInvalidation.status], ["COUNT_DEAD", "SUBMICRO_W5_CLOSE_BELOW_W2", "BROKEN"]);
  const now = T + 4 * 3600000, r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: shown(d, now)}, now, r6: true});
  assert.equal(r.expectation.state, "CANCELLED");
});
