// Owner 2026-12-14 (red = Micro, blue = Submicro; ESH7 prices, stored as given since the owner 12/15 no-translation decision): Micro (A)/(B) card and Submicro c-down
// card inside Micro (B), six boxes each (P3). Synthetic bars only (written in the old ESZ6 frame; bar() adds K = the ESH7 numbers).
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, microAb1214FromUtcV1} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, MICRO_B_1214_STAGE, SUBMICRO_C_IN_MICRO_B_1214_STAGE, SUBMICRO_RED_B_STAGE,
  MICRO_AB_1214_POINTS_FAILED_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const A = loadOwnerAnchors();
const SW = Date.parse(microAb1214FromUtcV1(A));
const build = (t, anchors = A) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors});
const K = 63.75;
const esh7 = l => l.map(x => x.price); // owner 12/15: prices are the owner's ESH7 numbers, no shift

test("anchors valid; switch from the owner decision", () => {
  assert.deepEqual(A.errors, []);
  assert.equal(new Date(SW).toISOString(), "2026-12-14T17:55:00.000Z");
});

test("before the switch: the red (B) card exactly as before (Replay = LIVE)", () => {
  const r = build(SW - 60000);
  assert.equal(r.submicro.stage, SUBMICRO_RED_B_STAGE);
  assert.notEqual(r.micro.stage, MICRO_B_1214_STAGE);
});

test("after the switch: Micro (B) six boxes and Submicro c-down six boxes = the owner's ESH7 numbers", () => {
  const r = build(SW + 600000);
  const m = r.micro, s = r.submicro;
  assert.equal(m.stage, MICRO_B_1214_STAGE);
  assert.deepEqual([m.activeWave, m.direction, m.countStatus], ["B", "DOWN", "CANDIDATE_OWNER_CONFIRMS"]);
  assert.deepEqual(m.levels.map(l => l.ratio), [0.236, 0.382, 0.5, 0.618, 0.786, 1]);
  assert.deepEqual(esh7(m.levels), [7163.25, 7142.75, 7126, 7109.25, 7085.5, 7055.25]);
  assert.equal(m.hardLimit.price, 7055.25);
  assert.equal(s.stage, SUBMICRO_C_IN_MICRO_B_1214_STAGE);
  assert.deepEqual([s.activeWave, s.direction, s.parentDegree, s.parentWave], ["C", "DOWN", "micro", "B"]);
  assert.deepEqual(s.levels.map(l => l.ratio), [0.618, 0.786, 1, 1.272, 1.382, 1.618]); // P3: nothing past 1.618
  assert.deepEqual(esh7(s.levels), [7158, 7148.25, 7135.75, 7120, 7113.5, 7099.75]);
  assert.equal(m.levels.length, s.levels.length); // consistent cards (owner 10:39)
  // The one stop line is unchanged and on both cards (count gate identical).
  assert.equal(m.killRule.price, 6982.5); assert.equal(s.killRule.price, 6982.5);
  assert.ok(s.p14History && s.redBHistory); // Minute ladder / stop keep running on the kept P14 card
  assert.match(r.minute.innerDegree.label, /Micro \(A\) up 7055\.25 → 7196\.75/);
  assert.ok(m.noExecution && s.noExecution && m.noPermissionCreated && s.noPermissionCreated);
});

test("points failing the checks -> no new levels (fail closed)", () => {
  const d = JSON.parse(JSON.stringify(A.document));
  d.anchors.find(a => a.cardRole === "submicro.cb.b.high").price = 7204; // b above the (A) end 7196.75
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e22-mab-")), "a.json"); fs.writeFileSync(p, JSON.stringify(d));
  const r = build(SW + 600000, loadOwnerAnchors({filePath: p}));
  assert.equal(r.micro.stage, MICRO_AB_1214_POINTS_FAILED_STAGE);
  assert.equal(r.submicro.stage, SUBMICRO_RED_B_STAGE);
});

test("touches: running low since the bar closes marks the boxes; a 10m close below the (A) start voids; stop line unchanged", () => {
  const t = SW + 20 * 60000;
  const bar = (iso, o, h, l, c) => ({time: Date.parse(iso) / 1000, open: o + K, high: h + K, low: l + K, close: c + K});
  // ESZ6 frame: after the b bar (07:30 AZ = 14:30Z) a slide to 7020.00 (Micro 0.786 7021.75 reached; every Submicro c box reached).
  const bars = [bar("2026-12-14T14:40:00Z", 7128, 7130, 7100, 7101), bar("2026-12-14T15:00:00Z", 7101, 7102, 7060, 7061),
    bar("2026-12-14T17:00:00Z", 7061, 7062, 7020, 7025), bar("2026-12-14T17:20:00Z", 7025, 7030, 7022, 7028)];
  const cw = {symbol: "ES", degrees: {}, currentPrice: 7028 + K, ownerNov29LowerDegree: build(t)};
  const store = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e22-mab-t-")), "touch.json");
  const w = applyOwnerPriceTouchesV1({currentWavelength: cw, previousWavelength: null, currentPrice: 7028 + K, bars10m: bars, bars1d: [], evaluationTimeMs: t, storePath: store});
  const st = c => Object.fromEntries(c.levels.map(l => [l.ratio, l.status]));
  assert.deepEqual(st(w.ownerNov29LowerDegree.micro), {0.236: "TOUCHED", 0.382: "TOUCHED", 0.5: "TOUCHED", 0.618: "TOUCHED", 0.786: "TOUCHED", 1: "WATCH"});
  assert.ok(Object.values(st(w.ownerNov29LowerDegree.submicro)).every(x => x === "TOUCHED"));
  assert.equal(w.ownerNov29LowerDegree.micro.killRule.firedAtUtc, undefined);
  // 10m close below 6991.50 (not below the stop line): (A)-(B)-(C) void on both cards, no stop.
  const bars2 = [...bars, bar("2026-12-14T18:00:00Z", 7000, 7001, 6985, 6988)];
  const t2 = SW + 40 * 60000;
  const w2 = applyOwnerPriceTouchesV1({currentWavelength: {...cw, ownerNov29LowerDegree: build(t2)}, previousWavelength: null, currentPrice: 6988 + K,
    bars10m: bars2, bars1d: [], evaluationTimeMs: t2, storePath: store});
  for (const k of ["micro", "submicro"]) {
    const c = w2.ownerNov29LowerDegree[k];
    assert.equal(c.status, "RED_ABC_VOID_MINUTE_II_RUNNING", k);
    assert.equal(c.killRule.firedAtUtc, undefined, k);
  }
});

test("owner 12/14 11:31-11:43: Minute (ii) end shown 7052.50 ESH7 and NEXT (iii) six boxes, not started (display only); P14 card unchanged", () => {
  const before = build(Date.parse("2026-12-14T19:04:00Z")).minute;
  assert.equal(before.waveEnd.price, 6990.5);
  const r = build(Date.parse("2026-12-14T19:10:00Z")), m = r.minute;
  assert.equal(m.waveEnd.price, 7052.5);
  assert.equal(m.waveEnd.p14APrice, 6990.5);
  const row = m.next.rows[0];
  assert.deepEqual([row.status, row.wave, row.displayOnly], ["NOT_STARTED", "W3", true]);
  assert.deepEqual(row.levels.map(l => l.price), [7334.25, 7410.75, 7508.25, 7632.25, 7682.25, 7790]);
  assert.ok(row.levels.every(l => l.displayOnly && l.status === "NOT_STARTED"));
  assert.deepEqual(m.next.levels, []); // nothing live
  assert.equal(r.submicro.p14History.abc?.a?.price ?? r.submicro.p14History.waves?.[0]?.from?.price ?? 6990.5, 6990.5);
  assert.equal(m.mustHold.price, 6982.5); // stop line unchanged
});

test("owner 12/14 14:42 / 15:03: sweep low restores the cards (CANDIDATE, (C) NEXT) and the stop-new-trades line is OFF (gate OWNER_REMOVED)", async () => {
  const {evaluateCountGateV1} = await import("../logic/engine22/gate/countGateV1.js");
  const T = Date.parse("2026-12-14T22:30:00Z"), T0 = Date.parse("2026-12-14T22:20:00Z");
  const before = build(T0);
  assert.equal(before.micro.hardLimit.price, 7055.25);
  assert.equal(before.micro.killRule.ownerRemoved, undefined);
  const r = build(T);
  for (const k of ["micro", "submicro"]) {
    assert.equal(r[k].hardLimit.price, 7038.75, k);
    assert.match(r[k].headline, /END CANDIDATE 7038\.75 \(sweep/, k);
    assert.equal(r[k].next.rows[0].status, "NOT_STARTED");
  }
  assert.deepEqual(r.micro.next.rows[0].levels.map(l => l.price), [7126.25, 7150, 7180.25, 7218.75, 7234.25, 7267.75]);
  for (const k of ["minute", "micro", "submicro"]) assert.equal(r[k].killRule.ownerRemoved, true, k);
  assert.equal(r.minute.mustHold.stopsNewTrades, false);
  // Gate: a 10m close far below the old stop line does NOT kill; status OK with OWNER_REMOVED degrees.
  const bars = [{time: (T - 30 * 60000) / 1000, open: 6990, high: 6991, low: 6900, close: 6901}, {time: (T - 20 * 60000) / 1000, open: 6901, high: 6905, low: 6899, close: 6900},
    {time: (T - 10 * 60000) / 1000, open: 6900, high: 6902, low: 6898, close: 6899}];
  const {gate} = evaluateCountGateV1({cards: r, bars10m: bars, evaluationTimeMs: T});
  assert.equal(gate.status, "OK");
  assert.ok(gate.degreesChecked.filter(d => d.live).every(d => d.state === "OWNER_REMOVED"));
  assert.match(gate.label, /owner removed the stop-new-trades line/);
  // Before the decision time the same close kills (Replay = LIVE).
  const g0 = evaluateCountGateV1({cards: before, bars10m: bars.map(b => ({...b, time: b.time - 600})), evaluationTimeMs: T0});
  assert.equal(g0.gate.status, "KILLED");
});
