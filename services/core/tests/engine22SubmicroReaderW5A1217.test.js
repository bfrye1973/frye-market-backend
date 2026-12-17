// Engine 22 owner 12/17 16:34 AZ: "have the reader update the current submicro levels on his own" / "i want him to update submicro
// strategy card" + Wave Reader call 12/17 16:40 AZ (CANDIDATE): Submicro (1)-(5) complete 6922.25 -> 7276.75 ESH7, A DOWN six boxes.
// Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars (made-up prices). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, SUBMICRO_READER_W5_A_1217_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {cardMustHoldLineV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_READER_W5_A_1217_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = t => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: build(t)}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});

test("anchors file loads clean; decision carries the owner's words, the Wave Reader call and a publish time", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.equal(dec.ownerQuote, "Owner 12/17 16:34 AZ: have the reader update the current submicro levels on his own");
  assert.equal(dec.ownerQuoteAz, "2026-12-17 16:34");
  assert.deepEqual([dec.callBy, dec.callLabel, dec.callStatus], ["WAVE_READER", "Wave Reader call 12/17 16:40 AZ", "CANDIDATE"]);
  const pts = Object.fromEntries(["w3.high", "w4.low", "w5.high"].map(r => [r, A.document.anchors.find(x => x.cardRole === `submicro.r1217.${r}`)]));
  assert.deepEqual(Object.values(pts).map(a => [a.price + K, a.ownerPrice, a.ownerPriceContract, a.dateAz, a.timeAz]),
    [[7058.5, 7058.5, "ESH7", "2026-12-16", "11:50"], [7019.5, 7019.5, "ESH7", "2026-12-16", "14:00"], [7276.75, 7276.75, "ESH7", "2026-12-17", "14:00"]]);
  for (const a of Object.values(pts)) assert.equal(a.publishFromUtc, dec.effectiveFromUtc);
});

test("before the decision: the (3) UP card, unchanged", () => {
  const b = build(T - 60000).submicro;
  assert.deepEqual([b.activeWave, b.direction, b.stage], ["W3", "UP", "W3_UP_DEVELOPING"]);
  assert.equal(b.submicroReaderW5A1217, undefined);
});

test("after: Submicro A DOWN, six boxes = retrace of (1)-(5) from the shared ladder; 1.000 = hard limit, display only", () => {
  const r = build(T + 60000).submicro;
  assert.deepEqual([r.degree, r.activeWave, r.direction, r.stage], ["submicro", "A", "DOWN", "A_DOWN_DEVELOPING"]);
  assert.deepEqual(r.waves.map(w => [w.mark, w.to.price + K]), [["(1)", 7017.75], ["(2)", 6948.75], ["(3)", 7058.5], ["(4)", 7019.5], ["(5)", 7276.75]]);
  assert.deepEqual([r.impulse.length, r.impulse.w1Length, r.impulse.w3Length, r.impulse.w5Length], [354.5, 95.5, 109.75, 257.25]);
  const shared = retraceSixBoxLevelsV1({impulseStart: 6858.5, impulseEnd: 7213, hardLimit: 6858.5, levelType: "A_RETRACEMENT_OF_1_TO_5"});
  assert.deepEqual(r.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(r.levels.map(l => l.ratio), [0.236, 0.382, 0.5, 0.618, 0.786, 1]);
  assert.deepEqual(r.levels.map(l => l.price + K), [7193, 7141.25, 7099.5, 7057.75, 6998, 6922.25]);
  assert.deepEqual(r.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.equal(r.levels[5].isHardLimit, true);
  assert.deepEqual([r.hardLimit.price + K, r.hardLimit.type, r.invalidation.price + K], [6922.25, "CLOSE_BELOW", 6922.25]);
  assert.deepEqual([r.mustHold.price + K, r.mustHold.type, r.w5End.status], [7276.75, "CLOSE_ABOVE", "CANDIDATE"]);
  assert.equal(r.killRule.ownerRemoved, true); // stop line unchanged (OFF)
  assert.deepEqual([r.next.rows.length, r.next.rows[0].wave, r.next.rows[0].direction, r.next.rows[0].levels.length], [1, "B", "UP", 0]);
  assert.deepEqual([r.publishFromUtc, r.publishedAtUtc], [dec.effectiveFromUtc, dec.effectiveFromUtc]);
  assert.ok(r.levels.every(l => l.ratio <= 1.618));
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(r)));
  // count gate reads the W5-end must hold as a 10m close above
  const mh = cardMustHoldLineV1(r);
  assert.deepEqual([mh.price + K, mh.type, mh.timeframe], [7276.75, "CLOSE_ABOVE", "10m"]);
});

test("the card DISPLAYS the Wave Reader's ESH7 numbers; Engine 3 v7 and Engine 29 read A DOWN", () => {
  const cw = shown(T + 60000), s = cw.ownerNov29LowerDegree.submicro;
  assert.deepEqual(s.levels.map(l => l.displayPrice), [7193, 7141.25, 7099.5, 7057.75, 6998, 6922.25]);
  assert.equal(s.mustHold.displayPrice, 7276.75);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: T + 60000, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.corrective], ["A", "DOWN", true]);
    assert.deepEqual(r.levels.map(l => l.price), [7193, 7141.25, 7099.5, 7057.75, 6998]);
    assert.deepEqual([r.invalidation.price, r.invalidation.when], [6922.25, "CLOSE_BELOW"]);
    assert.deepEqual([r.expectedNext.wave, r.expectedNext.direction], ["B", "UP"]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: T + 60000, barsContract: "ESH7"});
  assert.equal(e.available, true, e.reason);
  assert.deepEqual([e.wave, e.levelCount, e.levels[0].price, e.levels[0].originalPrice], ["A", 5, 7193, 7129.25]);
});

test("other degrees unchanged by the decision", () => {
  const b = build(T - 60000), r = build(T + 60000);
  for (const d of ["micro", "minor", "minute", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("touch layer: lows TOUCH boxes; close above the (5) end = W5 not done; close below the (1) start = count dead; wicks are not", () => {
  const r = build(T + 60000), now = T + 4 * 3600000;
  const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
  const run = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {schema: r.schema, submicro: structuredClone(r.submicro)}},
    bars10m: bars, evaluationTimeMs: now, currentPrice: null}).ownerNov29LowerDegree.submicro;
  // ESZ6 frame (synthetic): low 7120 reaches 0.236 (7129.25) only; wick 7215 above the (5) end 7213 but close 7200 below it
  const a = run([bar(T + 600000, 7150, 7120, 7130), bar(T + 1200000, 7215, 7190, 7200)]);
  assert.deepEqual(a.levels.map(l => l.status === "TOUCHED"), [true, false, false, false, false, false]);
  assert.equal(a.aLowSoFar.price, 7120);
  assert.deepEqual([a.w5NotDone, a.countDead], [undefined, undefined]);
  const w = run([bar(T + 600000, 7220, 7205, 7214)]);
  assert.deepEqual([w.status, w.w5NotDone.reason, w.mustHold.status, w.countVoid.reason], ["W5_NOT_DONE", "SUBMICRO_W5_END_CLOSE_ABOVE", "BROKEN", "SUBMICRO_W5_NOT_DONE"]);
  const d = run([bar(T + 600000, 6870, 6850, 6855)]);
  assert.deepEqual([d.status, d.countDead.reason], ["COUNT_DEAD", "SUBMICRO_A_CLOSE_BELOW_W1_START"]);
});

// Reviewer #956 blocker: the A DOWN card is skipped by the general A8 support-touch ladder, so only its own block marks touches
// (from the (5) end bar on). Bars during wave 5 (even a low far below every box) and a live price below the boxes touch nothing
// before A starts; nothing for this card is written to the saved touch store.
test("A8 skip: bars before the (5) end bar and a live price below the boxes touch nothing; bars after do; no submicro store entry", () => {
  const r = build(T + 60000), now = T + 4 * 3600000;
  const W5 = Date.parse("2026-12-17T21:00:00Z"); // (5) end bar start, 12/17 14:00 AZ
  const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a1217-"));
  const run = (bars, storePath = null) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {schema: r.schema, submicro: structuredClone(r.submicro)}},
    bars10m: bars, evaluationTimeMs: now, currentPrice: 1, storePath}).ownerNov29LowerDegree.submicro;
  // ESZ6 frame (synthetic): wave-5 bars with lows far below the boxes, all before the (5) end bar; closes above the hard limit.
  const before = [bar(Date.parse("2026-12-17T02:50:00Z"), 7000, 6870, 6990), bar(W5 - 600000, 7210, 7000, 7205)];
  const storePath = path.join(dir, "touches.json");
  const a = run(before, storePath);
  assert.deepEqual(a.levels.map(l => l.status === "TOUCHED"), [false, false, false, false, false, false]);
  assert.equal(a.aLowSoFar, undefined);
  const saved = fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, "utf8")) : {};
  assert.deepEqual(Object.keys(saved.models ?? {}).filter(k => /submicro/i.test(k)), []); // no a8 ladder entry for this card
  // after the (5) end bar: a low reaching 0.236 / 0.382 touches those two only
  const b = run([...before, bar(W5 + 1200000, 7150, 7075, 7100)]);
  assert.deepEqual(b.levels.map(l => l.status === "TOUCHED"), [true, true, false, false, false, false]);
  assert.equal(b.aLowSoFar.price, 7075);
  fs.rmSync(dir, {recursive: true, force: true});
});
