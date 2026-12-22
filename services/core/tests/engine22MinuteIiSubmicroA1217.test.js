// Engine 22 owner 12/17 17:45-18:03 AZ ("same thing"; "start bottom wave at that number. so know minute 1 is complete. do minute 2 fibs
// done with submicro abc down"; "yes wave 1 start at 6948.75"; "micro stays blank i guess for now") on the Wave Reader proposal 17:50 AZ.
// Minute (i) complete 6922.25 -> 7276.75, Minute (ii) DOWN six boxes, Submicro A DOWN six boxes, Micro blank.
// Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars (made-up prices). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, MINUTE_II_SUBMICRO_A_1217_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {applyCountGateV1, cardMustHoldLineV1, cardIsLiveV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === MINUTE_II_SUBMICRO_A_1217_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const I_END = Date.parse("2026-12-17T21:00:00Z"); // (i) end bar start, 12/17 14:00 AZ
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = cw => applyContractRollDisplayV1({currentWavelength: cw, ownerAnchors: A, evaluationTimeMs: T + 60000,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = (bars, {currentPrice = null, storePath = null} = {}) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice, storePath}).ownerNov29LowerDegree;

test("anchors load clean; decision carries the owner's words, the Wave Reader call (CANDIDATE) and a publish time", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual(dec.ownerQuotes.map(q => q.az), ["2026-12-17 17:45", "2026-12-17 17:46", "2026-12-17 18:03", "2026-12-17 18:03"]);
  assert.deepEqual(dec.ownerQuotes.map(q => q.quote), ["same thing", "start bottom wave at that number. so know minute 1 is complete. do minute 2 fibs done with submicro abc down",
    "yes wave 1 start at 6948.75", "micro stays blank i guess for now"]);
  assert.deepEqual([dec.callBy, dec.callStatus, dec.ownerDirected], ["WAVE_READER", "CANDIDATE", true]);
  const pts = ["i.start", "w1.start", "w1.end", "w2.low", "w3.high", "w4.low", "i.end"].map(r => A.document.anchors.find(x => x.cardRole === `minute.r1217.${r}`));
  assert.deepEqual(pts.map(a => [a.price + K, a.ownerPrice, a.dateAz, a.timeAz]), [[6922.25, 6922.25, "2026-12-15", "18:40"], [6948.75, 6948.75, "2026-12-16", "09:10"],
    [7058.5, 7058.5, "2026-12-16", "11:50"], [7019.5, 7019.5, "2026-12-16", "14:00"], [7129.5, 7129.5, "2026-12-17", "05:20"], [7100.5, 7100.5, "2026-12-17", "06:50"],
    [7276.75, 7276.75, "2026-12-17", "14:00"]]);
  for (const a of pts) assert.equal(a.publishFromUtc, dec.effectiveFromUtc);
});

test("before the decision: Minute (i) UP, Submicro (3) UP, Micro unchanged", () => {
  const b = build(T - 60000);
  assert.deepEqual([b.minute.activeWave, b.minute.direction, b.submicro.activeWave, b.submicro.direction], ["W1", "UP", "W3", "UP"]);
  assert.equal(b.micro.activeWave, "C");
});

test("Minute (ii) DOWN: (i) complete with its inner (1)-(5); six boxes from the shared ladder; kill below 6922.25; (i) not done above 7276.75", () => {
  const m = build(T + 60000).minute;
  assert.deepEqual([m.activeWave, m.direction, m.stage], ["W2", "DOWN", "MINUTE_II_DOWN_AFTER_I_1217"]);
  assert.deepEqual([m.w1.low.price + K, m.w1.high.price + K, m.w1.length, m.w1End.status], [6922.25, 7276.75, 354.5, "CANDIDATE"]);
  assert.deepEqual(m.innerOfW1.waves.map(w => [w.mark, w.to.price + K, w.length]), [["(1)", 7058.5, 109.75], ["(2)", 7019.5, 39], ["(3)", 7129.5, 110], ["(4)", 7100.5, 29], ["(5)", 7276.75, 176.25]]);
  assert.equal(m.innerOfW1.waves[0].from.price + K, 6948.75);
  const shared = retraceSixBoxLevelsV1({impulseStart: 6858.5, impulseEnd: 7213, hardLimit: 6858.5, levelType: "MINUTE_W2_RETRACEMENT_OF_W1"});
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(m.levels.map(l => l.price + K), [7193, 7141.25, 7099.5, 7057.75, 6998, 6922.25]);
  assert.deepEqual(m.levels.map(l => l.displayOnly === true), [false, false, false, false, false, true]);
  assert.deepEqual([m.hardLimit.price + K, m.hardLimit.type, m.mustHold.price + K, m.mustHold.type], [6922.25, "CLOSE_BELOW", 6922.25, "CLOSE_BELOW"]);
  assert.deepEqual([m.w1NotDone.price + K, m.w1NotDone.type], [7276.75, "CLOSE_ABOVE"]);
  assert.equal(m.killRule.ownerRemoved, true); // stop line unchanged (OFF)
  assert.deepEqual([m.next.rows.length, m.next.rows[0].wave, m.next.rows[0].levels.length], [1, "W3", 0]);
  assert.deepEqual([m.publishFromUtc, m.publishedAtUtc], [dec.effectiveFromUtc, dec.effectiveFromUtc]);
  assert.deepEqual([cardMustHoldLineV1(m).type, cardMustHoldLineV1(m).price + K], ["CLOSE_BELOW", 6922.25]);
});

test("Submicro A DOWN from 7276.75: six boxes = retrace of (5) 7100.50 -> 7276.75; wrong if a close above 7276.75; NEXT B UP, no numbers", () => {
  const s = build(T + 60000).submicro;
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.parentDegree, s.parentWave], ["A", "DOWN", "SUBMICRO_A_DOWN_IN_MINUTE_II_1217", "minute", "W2"]);
  assert.deepEqual(s.levels.map(l => l.ratio), [0.236, 0.382, 0.5, 0.618, 0.786, 1]);
  assert.deepEqual(s.levels.map(l => l.price + K), [7235.25, 7209.5, 7188.75, 7167.75, 7138.25, 7100.5]);
  assert.deepEqual([s.mustHold.price + K, s.mustHold.type, s.aWrongIf.type], [7276.75, "CLOSE_ABOVE", "CLOSE_ABOVE"]);
  assert.deepEqual([s.next.rows[0].wave, s.next.rows[0].direction, s.next.rows[0].levels.length], ["B", "UP", 0]);
  assert.equal(s.killRule.ownerRemoved, true);
  for (const c of [s, build(T + 60000).minute]) {
    assert.ok(c.levels.length <= 6 && c.levels.every(l => l.ratio <= 1.618));
    assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(c)));
  }
});

test("Micro is blank: no owner count, no levels, not live; Minor and Subminute unchanged", () => {
  const b = build(T - 60000), r = build(T + 60000);
  assert.deepEqual([r.micro.activeWave, r.micro.direction, r.micro.stage, r.micro.levels.length, r.micro.live, r.micro.killRule, r.micro.mustHold],
    [null, null, "NO_OWNER_COUNT", 0, false, null, null]);
  assert.equal(cardIsLiveV1(r.micro), false);
  assert.equal(r.micro.publishedAtUtc, dec.effectiveFromUtc);
  for (const d of ["minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
});

test("readers: the shown cards display the ESH7 numbers; Engine 3 v7 / Engine 29 read Submicro A DOWN; count gate: Micro not live", () => {
  const cw = shown({ownerNov29LowerDegree: build(T + 60000)}), p = cw.ownerNov29LowerDegree;
  assert.deepEqual(p.minute.levels.map(l => l.displayPrice), [7193, 7141.25, 7099.5, 7057.75, 6998, 6922.25]);
  assert.deepEqual(p.submicro.levels.map(l => l.displayPrice), [7235.25, 7209.5, 7188.75, 7167.75, 7138.25, 7100.5]);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: T + 60000, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.levels.length, r.levels[0].price], ["A", "DOWN", 6, 7235.25]);
    // owner 18:30 AZ follow-up: Engine 3 v7 reads the A wrong-if (10m close ABOVE 7276.75), not the removed stop line
    assert.deepEqual([r.invalidation.price, r.invalidation.when], [7276.75, "CLOSE_ABOVE"]);
    assert.match(r.text, /invalid on a 10m close above 7276\.75/);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: T + 60000, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount], [true, "A", 6]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: T + 60000, nowMs: T + 60000, contractGuard: {status: "OK"}});
  const micro = g.degreesChecked.find(d => d.degree === "micro");
  assert.deepEqual([micro.live, micro.state], [false, "NOT_LIVE"]);
});

test("touches: bars before the (i) end bar and a live price below the boxes touch nothing; no submicro/micro A8 store entry", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-1217-")), storePath = path.join(dir, "touches.json");
  // ESZ6 frame (synthetic): bars during the (i) up move, one far below every box; closes inside the range.
  const before = [bar(Date.parse("2026-12-17T02:50:00Z"), 7000, 6870, 6990), bar(I_END - 600000, 7210, 7000, 7205)];
  const p = touch(before, {currentPrice: 1, storePath});
  for (const d of ["minute", "submicro"]) {
    assert.deepEqual(p[d].levels.map(l => l.status === "TOUCHED"), [false, false, false, false, false, false], d);
    assert.equal(p[d].lowSoFar, undefined, d);
  }
  const saved = fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, "utf8")) : {};
  assert.deepEqual(Object.keys(saved.models ?? {}).filter(k => /micro/i.test(k)), []);
  fs.rmSync(dir, {recursive: true, force: true});
});

test("touches after the (i) end bar: Submicro 0.236 by a low; close above 7276.75 = void both; close below 6922.25 = Minute count dead; wicks are not", () => {
  // ESZ6 frame (synthetic): low 7162.50 reaches Submicro 0.236 (7171.50) only; Minute 0.236 is 7129.25.
  const a = touch([bar(T + 600000, 7190, 7162.5, 7180), bar(T + 1200000, 7215, 7175, 7200)]);
  assert.deepEqual(a.submicro.levels.map(l => l.status === "TOUCHED"), [true, false, false, false, false, false]);
  assert.deepEqual(a.minute.levels.map(l => l.status === "TOUCHED"), [false, false, false, false, false, false]);
  assert.deepEqual([a.submicro.lowSoFar.price, a.minute.lowSoFar.price, a.submicro.countVoid, a.minute.countVoid], [7162.5, 7162.5, undefined, undefined]);
  const w = touch([bar(T + 600000, 7220, 7205, 7214)]);
  assert.deepEqual([w.submicro.countVoid.reason, w.submicro.mustHold.status, w.minute.countVoid.reason, w.minute.status],
    ["SUBMICRO_A_WRONG_CLOSE_ABOVE", "BROKEN", "MINUTE_I_NOT_DONE", "MINUTE_I_NOT_DONE"]);
  const d = touch([bar(T + 600000, 6870, 6850, 6855)]);
  assert.deepEqual([d.minute.status, d.minute.countDead.reason, d.minute.mustHold.status], ["COUNT_DEAD", "MINUTE_II_CLOSE_BELOW_I_START", "BROKEN"]);
});

// Reviewer #957 note 1: when the Minute count dies (10m close below 6922.25 ESH7), the Submicro A card is void too and Engine 3 cancels.
test("Minute hard limit broken: Minute COUNT_DEAD, Submicro A countVoid, Engine 3 v7 cancels the Submicro read", () => {
  const p = touch([bar(T + 600000, 6870, 6830, 6900 - K)]); // ESZ6 frame: close 6836.25 = 6900.00 ESH7
  assert.deepEqual([p.minute.status, p.minute.countDead.reason], ["COUNT_DEAD", "MINUTE_II_CLOSE_BELOW_I_START"]);
  assert.deepEqual([p.submicro.status, p.submicro.countVoid.reason, p.submicro.parentMustHold.status], ["COUNT_VOID", "SUBMICRO_A_PARENT_MINUTE_COUNT_DEAD", "BROKEN"]);
  const now = T + 4 * 3600000, cw = applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: p}, ownerAnchors: A, evaluationTimeMs: now,
    guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now, r6});
    assert.deepEqual([r.read, r.expectation.state, r.expectation.reason], [true, "CANCELLED", "ENGINE22_SUBMICRO_COUNT_VOID"]);
  }
  // a close above the line leaves both counts alive
  const q = touch([bar(T + 600000, 6870, 6850, 6870)]);
  assert.deepEqual([q.minute.countDead, q.submicro.countVoid], [undefined, undefined]);
});
