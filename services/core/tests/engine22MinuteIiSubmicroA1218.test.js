// Engine 22 owner 12/18 09:21-09:25 AZ ("price is at midline on zone so most likely its going to end at 7358"; "this is a spot where most likely
// it's going to end. yes this is update submicro"; 7360.00 confirmed; "we need to wait to see if its going to end") + Wave Reader 09:30 AZ.
// Minute (i) 6922.25 -> 7360.00, (ii) DOWN; Submicro A DOWN from 7360.00; Micro blank; replaces the void 12/17 decision.
// The end is set in ONE place (anchor minute.r1218.i.end); every box / line is derived from it (test "one-line change").
// Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars (made-up prices). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, MINUTE_II_SUBMICRO_A_1218_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {applyCountGateV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === MINUTE_II_SUBMICRO_A_1218_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const role = r => A.document.anchors.find(x => x.cardRole === `minute.r1218.${r}`);
const END = role("i.end"), S = role("i.start").price, F = role("w4.low").price;
const endBarMs = Date.parse(`${END.dateAz}T${END.timeAz}:00-07:00`);
const build = (t, anchors = A) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = (bars, {currentPrice = null, storePath = null} = {}) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice, storePath}).ownerNov29LowerDegree;

test("anchors load clean; decision carries the owner's words, the Wave Reader call and supersedes the 12/17 decision", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual(dec.ownerQuotes.map(q => [q.az, q.quote]), [["2026-12-18 09:21", "price is at midline on zone so most likely its going to end at 7358"],
    ["2026-12-18 09:23", "this is a spot where most likely it's going to end. yes this is update submicro"]]);
  assert.deepEqual([dec.callBy, dec.callStatus, dec.ownerDirected, dec.supersedes], ["WAVE_READER", "CANDIDATE", true, "minute-ii-submicro-a-20261217"]);
  const old = A.document.policyDecisions.find(d => d.id === "minute-ii-submicro-a-20261217");
  assert.equal(old.supersededBy, MINUTE_II_SUBMICRO_A_1218_DECISION_ID);
  const pts = ["i.start", "w1.start", "w1.end", "w2.low", "w3.high", "w4.low"].map(role);
  assert.deepEqual(pts.map(a => [a.price + K, a.dateAz, a.timeAz]), [[6922.25, "2026-12-15", "18:40"], [6948.75, "2026-12-16", "09:10"],
    [7058.5, "2026-12-16", "11:50"], [7019.5, "2026-12-16", "14:00"], [7276.75, "2026-12-17", "14:00"], [7218.5, "2026-12-17", "19:40"]]);
  for (const a of [...pts, END]) assert.equal(a.publishFromUtc, dec.effectiveFromUtc);
});

test("at build: the end is 7360.00 ESH7 (12/18 09:10 AZ) and the boxes are the Wave Reader's numbers", () => {
  // If the owner moves the end to a new high, only this test's numbers and the one anchor change.
  assert.deepEqual([END.price + K, END.dateAz, END.timeAz], [7360, "2026-12-18", "09:10"]);
  const p = build(T + 60000);
  assert.deepEqual(p.minute.levels.map(l => l.price + K), [7256.75, 7192.75, 7141.25, 7089.5, 7016, 6922.25]);
  assert.deepEqual(p.submicro.levels.map(l => l.price + K), [7326.5, 7306, 7289.25, 7272.5, 7248.75, 7218.5]);
});

test("before the decision: the 12/17 cards; after: Minute (ii) DOWN and Submicro A DOWN derived from the end anchor; Micro blank kept", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([b.minute.stage, b.submicro.stage], ["MINUTE_II_DOWN_AFTER_I_1217", "SUBMICRO_A_DOWN_IN_MINUTE_II_1217"]);
  const m = r.minute, s = r.submicro;
  assert.deepEqual([m.activeWave, m.direction, m.stage, s.activeWave, s.direction, s.stage], ["W2", "DOWN", "MINUTE_II_DOWN_AFTER_I_1218", "A", "DOWN", "SUBMICRO_A_DOWN_IN_MINUTE_II_1218"]);
  const mShared = retraceSixBoxLevelsV1({impulseStart: S, impulseEnd: END.price, hardLimit: S, levelType: "MINUTE_W2_RETRACEMENT_OF_W1"});
  const sShared = retraceSixBoxLevelsV1({impulseStart: F, impulseEnd: END.price, levelType: "SUBMICRO_A_RETRACEMENT_OF_W5"});
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price]), mShared.map(l => [l.ratio, l.price]));
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), sShared.map(l => [l.ratio, l.price]));
  assert.deepEqual(m.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.deepEqual([m.hardLimit.price, m.hardLimit.type, m.w1NotDone.price, m.w1NotDone.type], [S, "CLOSE_BELOW", END.price, "CLOSE_ABOVE"]);
  assert.deepEqual([s.mustHold.price, s.mustHold.type, s.readerInvalidation.price, s.readerInvalidation.type, s.parentMustHold.price], [END.price, "CLOSE_ABOVE", END.price, "CLOSE_ABOVE", S]);
  assert.deepEqual([m.next.rows[0].wave, m.next.rows[0].levels.length, s.next.rows[0].wave, s.next.rows[0].levels.length], ["W3", 0, "B", 0]);
  assert.deepEqual([m.publishedAtUtc, s.publishedAtUtc, m.ownerDecision.id], [dec.effectiveFromUtc, dec.effectiveFromUtc, dec.id]);
  assert.deepEqual(r.micro, b.micro); // Micro blank, unchanged
  for (const d of ["minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
  for (const c of [m, s]) { assert.ok(c.levels.length <= 6 && c.levels.every(l => l.ratio <= 1.618)); assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(c))); }
});

test("one-line change: a new end high in the one anchor moves every box and line; nothing else to edit", () => {
  const doc = structuredClone(A.document), a = doc.anchors.find(x => x.cardRole === "minute.r1218.i.end");
  a.price = END.price + 10; a.timeAz = "09:40"; // synthetic new high (made-up), stored frame
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-1218-")), p = path.join(dir, "a.json");
  fs.writeFileSync(p, JSON.stringify(doc));
  const B = loadOwnerAnchors({filePath: p});
  assert.equal(B.errors.length, 0, B.errors.join(","));
  const r = build(T + 60000, B);
  assert.deepEqual(r.minute.levels.map(l => l.price), retraceSixBoxLevelsV1({impulseStart: S, impulseEnd: END.price + 10, hardLimit: S}).map(l => l.price));
  assert.deepEqual(r.submicro.levels.map(l => l.price), retraceSixBoxLevelsV1({impulseStart: F, impulseEnd: END.price + 10}).map(l => l.price));
  assert.deepEqual([r.minute.w1NotDone.price, r.submicro.readerInvalidation.price, r.submicro.aStart.timeAz], [END.price + 10, END.price + 10, "09:40"]);
  fs.rmSync(dir, {recursive: true, force: true});
});

test("readers on the shown cards: Engine 3 v7 reads A DOWN, invalid on a close ABOVE the end; Engine 29 6 levels; count gate Micro not live", () => {
  const t = T + 60000, cw = shown(build(t), t), e = END.price + K;
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.levels.length, r.invalidation.price, r.invalidation.when, r.expectation.state], ["A", "DOWN", 6, e, "CLOSE_ABOVE", "ACTIVE"]);
  }
  const l = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([l.available, l.wave, l.levelCount], [true, "A", 6]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  assert.deepEqual(["micro", "minute", "submicro"].map(d => g.degreesChecked.find(x => x.degree === d)?.live), [false, true, true]);
});

test("touches: only bars after the end bar count (no A8 ladder); a live price below the boxes touches nothing; no micro A8 store entry", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-1218t-")), storePath = path.join(dir, "touches.json");
  const before = [bar(endBarMs - 3600000, 7300, 6870, 7290), bar(endBarMs - 600000, 7290, 7150, 7280)]; // synthetic, ESZ6 frame
  const p = touch(before, {currentPrice: 1, storePath});
  for (const d of ["minute", "submicro"]) {
    assert.deepEqual(p[d].levels.map(l => l.status === "TOUCHED"), [false, false, false, false, false, false], d);
    assert.equal(p[d].lowSoFar, undefined, d);
  }
  const saved = fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, "utf8")) : {};
  assert.deepEqual(Object.keys(saved.models ?? {}).filter(k => /micro/i.test(k)), []);
  fs.rmSync(dir, {recursive: true, force: true});
  const lo = tick4(retraceSixBoxLevelsV1({impulseStart: F, impulseEnd: END.price})[1].price - 0.25); // just through Submicro 0.382
  const a = touch([bar(T + 600000, END.price - 5, lo, lo + 5)]);
  assert.deepEqual(a.submicro.levels.map(l => l.status === "TOUCHED"), [true, true, false, false, false, false]);
});

test("lines: close above the end = (i) not done + A wrong (countVoid both); close below 6922.25 = Minute dead + Submicro void, Engine 3 cancels", () => {
  const w = touch([bar(T + 600000, END.price + 5, END.price - 5, END.price + 0.25)]);
  assert.deepEqual([w.minute.countVoid.reason, w.submicro.countVoid.reason, w.submicro.readerInvalidation.status], ["MINUTE_I_NOT_DONE", "SUBMICRO_A_WRONG_CLOSE_ABOVE", "BROKEN"]);
  const d = touch([bar(T + 600000, S + 5, S - 30, S - 22.25)]);
  assert.deepEqual([d.minute.status, d.submicro.countVoid.reason], ["COUNT_DEAD", "SUBMICRO_A_PARENT_MINUTE_COUNT_DEAD"]);
  const now = T + 4 * 3600000, r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: shown(d, now)}, now, r6: true});
  assert.deepEqual([r.expectation.state, r.expectation.reason], ["CANCELLED", "ENGINE22_SUBMICRO_COUNT_VOID"]);
  const q = touch([bar(T + 600000, END.price - 5, END.price - 20, END.price - 10)]);
  assert.deepEqual([q.minute.countVoid, q.minute.countDead, q.submicro.countVoid], [undefined, undefined, undefined]);
});

function tick4(x) { return Math.round(x * 4) / 4; }
