// Engine 22: owner degree shift 2026-12-07 08:18-08:34 AZ (Master Sheet Minute History rows 34-36; lines owner-approved 08:46 AZ via the
// coordinator), from 15:32Z. Minute (i) = 6982.50 (11/25 07:00, wick) -> 7438.25 (12/02 10:00) = 455.75 (Micro ①-⑤ inside, ⑤ 7438.25);
// Minute (ii) DOWN CANDIDATE: A 7315.50, B 7433.50, C falling (low so far 7241.25 @ 12/07 07:30). Old Minute (i)/(ii) 6899 -> 7314.25 ->
// 6983.75 = Minor 1 / Minor 2. Minute (iv)/(v) retired. Synthetic bars only. Research only: earlier views byte-identical, Engine 6
// permission unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, validateOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, RECOUNT_1207_UTC} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, MINUTE_W2_LINES_APPROVED_FROM_UTC, MINUTE_W2_STAGE, MICRO_W5_COMPLETE_W1_STAGE, SUBMICRO_PARENT_W2_C_STAGE, MINOR_SHIFT_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {readSubmicroCard, normalizeEngine22Submicro, normalizeEngine22Fib} from "../logic/engine3/v7/sourceEngine22.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {loadPre1207, loadPre1604} from "./fixtures/engine22PreRecount20261203.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-1207-"));
const fileDoc = JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8"));
const LIVE = loadOwnerAnchors();
const PRE = loadPre1207(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE).anchors;
const FALLBACK = loadOwnerAnchors({filePath: path.join(tmp, "missing.json")});
const T = 600000, q = v => Math.round(v / 0.25) * 0.25, ms = iso => Date.parse(iso);
const R = ms(RECOUNT_1207_UTC), AFTER = R + 3 * T;
const load = doc => { const p = path.join(tmp, `d${Math.random().toString(36).slice(2)}.json`); fs.writeFileSync(p, JSON.stringify(doc)); return loadOwnerAnchors({filePath: p}); };
// Synthetic 10m tape after the publish time: chop near 7255, optionally one bar down to 7233 (through C 1.618 7235).
const tape = (drop = false) => { const out = []; for (let i = 0; i < 12; i++) { const s = R + i * T; const d = drop && i === 4;
  out.push({time: s / 1000, open: 7255, high: 7262, low: d ? 7233 : 7250, close: d ? 7238 : 7256}); } return out; };
const lower = (t, a = LIVE) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a});
const view = (t, a = LIVE, bars = tape()) => {
  const b = bars.filter(x => x.time * 1000 + T <= t), px = b.length ? b[b.length - 1].close : 7255;
  return applyOwnerTransitionsV1({currentWavelength: applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: lower(t, a)}, currentPrice: px, bars10m: b, evaluationTimeMs: t}), bars10m: b, evaluationTimeMs: t, ownerAnchors: a});
};
const fib = (t, v, a = LIVE) => buildWaveReadInputsResponse(extractWaveReadState({snapshot: {ok: true, symbol: "ES", now: new Date(t).toISOString(),
  emaPosture: {tenMinute: {bars: []}}, strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: v}}}}, ownerAnchors: a}),
  {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"}).fibLevels;
const pt = c => Object.fromEntries(Object.entries(c).sort().map(([r, a]) => [r, [a.price, a.dateAz, a.timeAz]]));

test("anchor file: 12/07 slices from 15:32Z; earlier windows identical to the pre-12/07 file; fallback carries the same", () => {
  assert.equal(RECOUNT_1207_UTC, "2026-12-07T15:32:00Z");
  assert.deepEqual([LIVE.source, LIVE.errors], [ANCHOR_SOURCE_FILE, []]);
  for (const iso of ["2026-12-06T21:30:00Z", "2026-12-06T23:30:00Z", "2026-12-07T15:31:59Z"]) assert.deepEqual(LIVE.cardAnchorsAt(ms(iso)), PRE.cardAnchorsAt(ms(iso)), iso);
  const now = pt(LIVE.cardAnchorsAt(R));
  assert.deepEqual(Object.fromEntries(Object.entries(now).filter(([r]) => /^(minute|minor)\.|micro\.w5/.test(r))), {
    "micro.w5.high": [7438.25, "2026-12-02", "10:00"], "minor.w1.high": [7314.25, "2026-11-23", "08:30"], "minor.w1.low": [6899, "2026-11-20", null],
    "minor.w2.low": [6983.75, "2026-11-25", "07:00"], "minute.w1.high": [7438.25, "2026-12-02", "10:00"], "minute.w1.low": [6982.5, "2026-11-25", "07:00"],
    "minute.w2.a.low": [7315.5, "2026-12-03", "05:30"], "minute.w2.b.high": [7433.5, "2026-12-03", "10:30"]});
  // Retired from 15:32Z: the Minute (iii) high and the (iv) legs; old Minute (i)/(ii) values now sit on Minor.
  for (const r of ["minute.w2.low", "minute.w3.high", "minute.w4.a.low", "minute.w4.b.high", "minute.w4.c.low"]) assert.equal(LIVE.cardAnchorsAt(R)[r], undefined, r);
  assert.deepEqual(LIVE.cardAnchorsAt(R)["minute.w2.b.high"].legLowSoFar, {price: 7241.25, dateAz: "2026-12-07", timeAz: "07:30", kind: "C low so far (owner)"});
  const byId = Object.fromEntries(fileDoc.anchors.map(a => [a.id, a]));
  for (const id of ["minute-w1-high", "minute-w1-low-6899-1400", "minute-w2-low-6983-75", "minute-w3-high-7437-25", "micro-w5-high-7437-25",
    "minute-w4-a-low-7315-50", "minute-w4-b-high-7433-50", "minute-w4-c-low-7278-75"])
    assert.deepEqual([byId[id].status, byId[id].supersededFromUtc], ["SUPERSEDED", RECOUNT_1207_UTC], id);
  for (const a of fileDoc.anchors.filter(x => x.publishFromUtc === RECOUNT_1207_UTC))
    assert.deepEqual([a.status === "SUPERSEDED" ? a.supersededFromUtc : a.status, a.decisionDate, a.sourceContract, a.basis, a.loggedInSheet.every(l => l.tab === "Minute History" && [34, 35, 36].includes(l.row))],
      // Owner 09:04 AZ (16:04Z): Minor 2 low 6983.75 -> 6982.50 (test at the end of this file).
      [a.id === "minor-w2-low-6983-75" ? "2026-12-07T16:04:00Z" : "OWNER_APPROVED", "2026-12-07", "ESZ6", "UNVERIFIED", true], a.id);
  const noRefs = c => { const {"primary.structuralReference": p, "intermediate.structuralReference": i, ...rest} = pt(c); return rest; };
  for (const iso of ["2026-12-07T15:31:00Z", RECOUNT_1207_UTC, "2026-12-08T00:00:00Z"]) assert.deepEqual(noRefs(FALLBACK.cardAnchorsAt(ms(iso))), noRefs(LIVE.cardAnchorsAt(ms(iso))), iso);
});

test("validation fails closed on a bad 12/07 anchor (whole file falls back)", () => {
  const edit = (id, f) => d => { f(d.anchors.find(a => a.id === id)); return d; };
  const cases = {
    "A above the (i) high": [edit("minute-w2-a-low-7315-50", a => { a.price = 7440; }), "W2_A_LOW_OUTSIDE_W1:minute.w2.a.low"],
    "A before the (i) high": [edit("minute-w2-a-low-7315-50", a => { a.dateAz = "2026-12-01"; }), "W2_A_LOW_NOT_AFTER_W1_HIGH:minute.w2.a.low"],
    "B at/above the A start, no pattern named": [edit("minute-w2-b-high-7433-50", a => { a.price = 7438.25; }), "W2_B_NOT_BELOW_A_START_PATTERN_NOT_NAMED:minute.w2.b.high"],
    "bad pattern": [edit("minute-w2-b-high-7433-50", a => { a.correctionType = "TRIANGLE"; }), "CORRECTION_TYPE_INVALID:minute.w2.b.high"],
    "C low so far after publish": [edit("minute-w2-b-high-7433-50", a => { a.legLowSoFar.timeAz = "09:00"; }), "LEG_LOW_SO_FAR_INVALID:minute.w2.b.high"],
    "C low so far beyond the (i) start": [edit("minute-w2-b-high-7433-50", a => { a.legLowSoFar.price = 6980; }), "W2_C_LOW_SO_FAR_BEYOND_W1_START:minute.w2.b.high"],
  };
  for (const [name, [mut, code]] of Object.entries(cases)) {
    const d = mut(JSON.parse(JSON.stringify(fileDoc)));
    assert.ok(validateOwnerAnchors(d).errors.includes(code), `${name}: ${validateOwnerAnchors(d).errors}`);
    assert.equal(load(d).source, ANCHOR_SOURCE_FALLBACK, name);
  }
});

test("cards from 15:32Z: Minute (ii) one list + hard limit 6982.50; Micro ①-⑤ = Minute (i); Submicro = every C fib; Minor 1 / 2", () => {
  const c = lower(R);
  const m = c.minute;
  assert.deepEqual([m.stage, m.headline, m.activeWave, m.direction, m.w1.length], [MINUTE_W2_STAGE, "MINUTE (ii) DOWN — CANDIDATE", "W2", "DOWN", 455.75]);
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price]), [[0.236, 7330.75], [0.382, 7264.25], [0.5, 7210.5], [0.618, 7156.5], [0.786, 7080]]);
  assert.deepEqual(m.levels.map(l => l.price), [0.236, 0.382, 0.5, 0.618, 0.786].map(r => q(7438.25 - 455.75 * r)));
  assert.deepEqual(m.levels.map(l => l.cConfirms), [null, null, null, null, null]); // no C target within 3.00 pts of a (ii) level
  assert.deepEqual(m.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]); // A reached 0.236; C so far reached 0.382
  assert.deepEqual([m.hardLimit.price, m.hardLimit.rule], [6982.5, "W2_NEVER_BEYOND_W1_START"]);
  // Point in time: PROPOSED from 15:32Z, OWNER_APPROVED from the owner's 08:46 AZ OK (15:46Z).
  assert.deepEqual([m.killRule.rule, m.killRule.status, m.confirmRule.rule, m.confirmRule.status, m.killRule.wiredToTransitionEngine],
    ["10m close below 6982.50", "PROPOSED", "5 waves up + 10m close above 7319.75", "PROPOSED", false]);
  assert.deepEqual([m.abc.a.length, m.abc.b.percentOfA, m.abc.c.status, m.abc.c.lowSoFar], [122.75, 96, "IN_PROGRESS", 7241.25]);
  assert.deepEqual([m.waveEnd.status, m.waveEnd.price], ["DEVELOPING", null]);
  assert.ok(!JSON.stringify([m.headline, m.levelsLabel, m.next, m.waves]).includes("(iv)"));
  assert.ok(!JSON.stringify([m.headline, m.levelsLabel, m.next, m.waves]).includes("(v)"));
  const mi = c.micro;
  assert.deepEqual([mi.stage, mi.headline, mi.parentLabel, mi.waves.map(w => w.to.price)],
    [MICRO_W5_COMPLETE_W1_STAGE, "MICRO ⑤ COMPLETE AT 7438.25 = MINUTE (i) END — MINUTE (ii) DOWN", "Minute (i)", [7340.5, 7223.5, 7428.25, 7380.5, 7438.25]]);
  const s = c.submicro;
  assert.deepEqual([s.stage, s.activeWave, s.direction, s.parentLabel], [SUBMICRO_PARENT_W2_C_STAGE, "C", "DOWN", "Minute (ii) C"]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price, l.status, l.displayTag ?? null]), [[0.618, 7357.75, "TOUCHED", "passed"], [1, 7310.75, "TOUCHED", "passed"],
    [1.272, 7277.25, "TOUCHED", "passed"], [1.618, 7235, "WATCH", "next"], [2, 7188, "WATCH", null], [2.618, 7112.25, "WATCH", null]]);
  assert.deepEqual(s.levels.map(l => l.price), [0.618, 1, 1.272, 1.618, 2, 2.618].map(r => q(7433.5 - 122.75 * r)));
  assert.ok(s.levels.every(l => l.live === true && !l.belowFloor));
  assert.equal(s.belowFloorLevels, undefined);
  assert.deepEqual([s.hardLimit.price, s.waveEnd.status, s.waveEnd.price, s.waveEnd.level, s.waveEnd.touchedAt, s.waveEnd.publishFromUtc, s.waveEnd.scope],
    [6982.5, "DEVELOPING", null, null, null, RECOUNT_1207_UTC, "MINUTE_W2_C"]);
  assert.deepEqual([s.expectedNext.wave, s.expectedNext.direction, s.expectedNext.active], ["(iii)", "UP", false]);
  const n = c.minor;
  assert.deepEqual([n.stage, n.headline, n.waves.map(w => [w.mark, w.to.price])],
    [MINOR_SHIFT_STAGE, "MINOR 1 / MINOR 2: 6899 -> 7314.25 -> 6983.75; NOW MINUTE (ii) DOWN", [["1", 7314.25], ["2", 6983.75]]]);
});

test("earlier views byte-identical (before 15:32Z the 12/06 cards, touches and fibLevels are the pre-12/07 ones)", () => {
  for (const iso of ["2026-12-06T21:30:00Z", "2026-12-06T23:30:00Z", "2026-12-07T15:31:00Z"]) {
    const t = ms(iso);
    assert.equal(JSON.stringify(view(t)), JSON.stringify(view(t, PRE)), iso);
    assert.equal(JSON.stringify(fib(t, view(t))), JSON.stringify(fib(t, view(t, PRE), PRE)), iso);
  }
});

test("touch layer: closed 10m bars mark C 1.618 when reached; next moves to 2.0; no wave-end state machine on the (ii) C card", () => {
  const v = view(R + 8 * T, LIVE, tape(true)).ownerNov29LowerDegree.submicro;
  assert.deepEqual(v.levels.map(l => [l.ratio, l.status, l.displayTag ?? null]), [[0.618, "TOUCHED", "passed"], [1, "TOUCHED", "passed"], [1.272, "TOUCHED", "passed"],
    [1.618, "TOUCHED", "passed"], [2, "WATCH", "next"], [2.618, "WATCH", null]]);
  assert.equal(v.levels.find(l => l.ratio === 1.618).touchedAt, new Date(R + 4 * T).toISOString());
  assert.equal(v.waveEnd.status, "DEVELOPING");
  // Point in time: before the dropping bar closes, 1.618 is still next.
  assert.equal(view(R + 4 * T, LIVE, tape(true)).ownerNov29LowerDegree.submicro.levels.find(l => l.ratio === 1.618).status, "WATCH");
});

test("Engine 3/4 shared reader and wave-read inputs: invalidation 6982.50, next 1.618 7235, LONG expectation active (owner OK 08:46 AZ)", () => {
  const before = readSubmicroCard({engine22WaveStrategy: {currentWavelength: view(R - 60000)}, now: R - 60000, bars10m: [], r6: true});
  assert.deepEqual([before.stage, before.invalidation.price, before.nextLevel, before.expectedSide], ["PARENT_W4_C_TARGETS", 7278.75, null, "LONG"]);
  const v = view(AFTER), ews = {currentWavelength: v};
  const c = readSubmicroCard({engine22WaveStrategy: ews, now: AFTER, bars10m: [], r6: true});
  assert.deepEqual([c.read, c.wave, c.direction, c.complete, c.nextLevel, c.invalidation.price, c.invalidation.when, c.expectedSide, c.expectation.state, c.waveEnd.status, c.waveEnd.aPlusPlusEligible],
    [true, "C", "DOWN", false, {ratio: 1.618, price: 7235}, 6982.5, "CLOSE_BELOW", "LONG", "ACTIVE", "UNKNOWN", false]);
  assert.ok(!c.levels.some(l => l.price === 7278.75)); // no floor at 7278.75 any more
  const dead = readSubmicroCard({engine22WaveStrategy: ews, now: AFTER, bars10m: [{startMs: AFTER - 2 * T, closeTimeMs: AFTER - T, close: 6980}], r6: true});
  assert.deepEqual([dead.expectation.state, dead.expectedSide], ["CANCELLED", null]);
  assert.deepEqual([normalizeEngine22Submicro({engine22WaveStrategy: ews, now: AFTER, seen: {}}).wave, normalizeEngine22Fib({engine22WaveStrategy: ews, now: AFTER}).reason],
    ["B_OR_UNKNOWN", "ENGINE22_FIB_NOT_IN_SNAPSHOT"]);
  const f = fib(AFTER, v);
  assert.deepEqual([f.minute.stage, f.minute.levels.map(l => l.price), f.minute.hardLimit.price, f.minute.killRule.price, f.minute.confirmRule.price, f.minute.cLowSoFar.price],
    [MINUTE_W2_STAGE, [7330.75, 7264.25, 7210.5, 7156.5, 7080], 6982.5, 6982.5, 7319.75, 7241.25]);
  assert.deepEqual([f.submicro.stage, f.submicro.levels.map(l => l.price), f.minor.stage, f.minor.labelStatus],
    [SUBMICRO_PARENT_W2_C_STAGE, [7357.75, 7310.75, 7277.25, 7235, 7188, 7112.25], MINOR_SHIFT_STAGE, "NAVIGATOR_DEFAULT_OWNER_MAY_RENAME"]);
});

test("chart nodes: Minute (0) / (i) / (ii) A / B / C, Minor 1 / 2, Micro ①-⑤, Submicro C lines only", () => {
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...view(AFTER)}});
  assert.deepEqual(n.degrees.minute.nodes.map(x => [x.label, x.price, x.ownerArizonaTime]), [["(0)", 6982.5, "2026-11-25 07:00 AZ"], ["(i)", 7438.25, "2026-12-02 10:00 AZ"],
    ["(ii) A", 7315.5, "2026-12-03 05:30 AZ"], ["(ii) B", 7433.5, "2026-12-03 10:30 AZ"], ["(ii) C (low so far)", 7241.25, "2026-12-07 07:30 AZ"]]);
  assert.deepEqual(n.degrees.minor.nodes.map(x => [x.label, x.price]), [["1", 7314.25], ["2", 6983.75]]);
  assert.ok(n.degrees.minor.models.filter(m => m.selectedForResearchDisplay).every(m => m.modelVersion.endsWith(".minorShift")));
  assert.deepEqual(n.degrees.micro.nodes.map(x => x.price), [6983.75, 7340.5, 7223.5, 7428.25, 7380.5, 7438.25]);
  assert.deepEqual(n.degrees.submicro.nodes, []);
  assert.deepEqual(n.degrees.submicro.levelLines.map(l => [l.kind, l.price]), [["C_TARGET", 7357.75], ["C_TARGET", 7310.75], ["C_TARGET", 7277.25], ["C_TARGET", 7235],
    ["C_TARGET", 7188], ["C_TARGET", 7112.25], ["HARD_LIMIT", 6982.5], ["CONFIRM", 7319.75]]);
  assert.ok(!JSON.stringify(n.degrees.minute).includes("(iv)"));
});

test("Engine 6 permission byte-identical with the 12/07 degree shift (research context only)", () => {
  const v = view(AFTER), b = view(AFTER, PRE);
  assert.notEqual(JSON.stringify(v.ownerNov29LowerDegree), JSON.stringify(b.ownerNov29LowerDegree));
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
    assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
      computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
});

test("Minute (ii) kill / confirm lines: PROPOSED 15:32Z-15:46Z, OWNER_APPROVED from 15:46Z (owner OK 08:46 AZ); prices unchanged", () => {
  assert.equal(MINUTE_W2_LINES_APPROVED_FROM_UTC, "2026-12-07T15:46:00Z");
  const OK = ms(MINUTE_W2_LINES_APPROVED_FROM_UTC);
  const at = t => { const c = lower(t); return [c.minute.killRule.status, c.minute.confirmRule.status, c.submicro.killRule.status, c.submicro.kill.status, c.submicro.confirm.status,
    c.minute.killRule.price, c.minute.confirmRule.price, /pending owner OK/.test(c.minute.killRule.label)]; };
  assert.deepEqual(at(ms("2026-12-07T15:40:00Z")), ["PROPOSED", "PROPOSED", "PROPOSED", "PROPOSED", "PROPOSED", 6982.5, 7319.75, true]);
  assert.deepEqual(at(OK - 1), ["PROPOSED", "PROPOSED", "PROPOSED", "PROPOSED", "PROPOSED", 6982.5, 7319.75, true]);
  assert.deepEqual(at(OK), ["OWNER_APPROVED", "OWNER_APPROVED", "OWNER_APPROVED", "OWNER_APPROVED", "OWNER_APPROVED", 6982.5, 7319.75, false]);
  assert.equal(lower(OK).minute.killRule.ownerApprovedFromUtc, MINUTE_W2_LINES_APPROVED_FROM_UTC);
  const f = fib(ms("2026-12-07T15:40:00Z"), view(ms("2026-12-07T15:40:00Z")));
  assert.match(f.minute.confirmRule.label, /pending owner OK/);
  const n = t => buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...view(t)}}).degrees.submicro.levelLines.find(l => l.kind === "CONFIRM").label;
  assert.match(n(ms("2026-12-07T15:40:00Z")), /proposed, pending owner OK/);
  assert.match(n(AFTER), /owner OK 12\/07/);
});

test("owner 09:04 AZ (from 16:04Z): everything uses 6982.50 — Minor 2 low and Micro ① start; Micro ① 358.00, ⑤ < ③ holds; no 'owner to confirm' note", () => {
  const P16 = ms("2026-12-07T16:04:00Z");
  const PRE1604 = loadPre1604(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE).anchors;
  for (const iso of ["2026-12-07T15:32:00Z", "2026-12-07T16:03:59Z"]) {
    assert.deepEqual(LIVE.cardAnchorsAt(ms(iso)), PRE1604.cardAnchorsAt(ms(iso)), iso);
    assert.equal(JSON.stringify(view(ms(iso))), JSON.stringify(view(ms(iso), PRE1604)), iso);
  }
  const c = LIVE.cardAnchorsAt(P16);
  assert.deepEqual([c["minor.w2.low"].price, c["minor.w2.low"].timeAz, c["micro.w1.low"].price, c["micro.w1.low"].timeAz, c["minute.w1.low"].price], [6982.5, "07:00", 6982.5, "07:00", 6982.5]);
  const l = lower(P16);
  assert.deepEqual([l.micro.w1.length, l.micro.waves[0].from.price, l.micro.startNote, l.minor.waves[1].to.price, l.minor.waves[1].length], [358, 6982.5, undefined, 6982.5, 331.75]);
  assert.equal(l.micro.ruleNote, "③ 204.75 < ① 358.00, so ⑤ < ③: ⑤ 57.75 passes; ④ 7380.50 stayed above the ① high 7340.50 (no overlap)");
  assert.ok(!/owner to confirm/.test(l.minor.note));
  assert.equal(l.minute.innerDegree.label, "Minute (i) = Micro ①-⑤ (6982.50 -> 7438.25)");
  assert.equal(l.minute.hardLimit.price, l.minor.waves[1].to.price);
  const byId = Object.fromEntries(fileDoc.anchors.map(a => [a.id, a]));
  for (const id of ["minor-w2-low-6982-50", "micro-w1-low-6982-50"]) {
    assert.deepEqual([byId[id].status, byId[id].publishFromUtc, byId[id].loggedInSheet], ["OWNER_APPROVED", "2026-12-07T16:04:00Z", [{tab: "Minute History", row: 38}]], id);
    assert.ok(!/owner to confirm/i.test(byId[id].note), id);
  }
  for (const id of ["minor-w2-low-6983-75", "micro-w1-low-6983-75"]) assert.deepEqual([byId[id].status, byId[id].supersededFromUtc], ["SUPERSEDED", "2026-12-07T16:04:00Z"], id);
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...view(P16 + T)}});
  assert.deepEqual(n.degrees.minor.nodes.map(x => [x.label, x.price]), [["1", 7314.25], ["2", 6982.5]]);
  assert.equal(n.degrees.micro.nodes[0].price, 6982.5);
});
