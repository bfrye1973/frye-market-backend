// Engine 22 A15 (owner 2026-12-02 04:51-04:55 AZ, issue #502 / #475 comment 7344508235):
// Submicro W4 first low 7380.50 (owner-confirmed price), dual scenario until price decides:
//   1) W4 ABC building (7380.50 = W4 wave A low): B-up map, B high from a confirmed pivot, C targets.
//   2) W4 complete at 7380.50, W5 up: W5 map, cap below 7585.25, minimum above 7428.25.
// Research only. Synthetic bars only (no market data). SCENARIO maps, never trade permission.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, FALLBACK_CARD_ANCHORS} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {loadPreRecount} from "./fixtures/engine22PreRecount20261203.js";
import {buildOwnerNov29LowerDegreeResearchV1, buildW4CTargetsV1, buildW4DualScenarioV1, COUNT_BREAK_ZONE_LABEL, SCENARIO_LABEL} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a15-"));
const writeTmp = (name, doc) => { const p = path.join(tmp, name); fs.writeFileSync(p, typeof doc === "string" ? doc : JSON.stringify(doc)); return p; };
// Owner degree recount 12/03 22:44Z: this file tests the earlier count, so it runs on the anchor file as it stood before the
// recount (fixture helper; the recount itself: engine22DegreeRecount20261203.test.js).
const PRE_DEGREE_RECOUNT = loadPreRecount(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE);
const fileDoc = PRE_DEGREE_RECOUNT.doc;
const clone = x => JSON.parse(JSON.stringify(x));
const J = x => JSON.parse(JSON.stringify(x));
const LIVE = PRE_DEGREE_RECOUNT.anchors;
const noRoleDoc = () => { const d = clone(fileDoc); for (const a of d.anchors) if (a.cardRole === "submicro.w4.first.low") delete a.cardRole; return d; };
const NO_ROLE = loadOwnerAnchors({filePath: writeTmp("no-role.json", noRoleDoc())});
const FROM = Date.parse("2026-12-02T11:55:00Z");
const LOW_BAR = "2026-12-02T07:10:00Z"; // 00:10 AZ
const sec = iso => Date.parse(iso) / 1000;
const bar = (iso, {h, l, c, o = c}) => ({time: sec(iso), open: o, high: h, low: l, close: c});
const lower = (t, a = LIVE) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a});
const cw = (t, a = LIVE) => ({symbol: "ES", degrees: {}, currentPrice: 7400, ownerNov29LowerDegree: lower(t, a)});
const touch = (t, bars10m, extra = {}) => applyOwnerPriceTouchesV1({currentWavelength: cw(t, extra.anchors ?? LIVE), currentPrice: extra.price ?? 7400, bars10m, evaluationTimeMs: t, ...(extra.storePath ? {storePath: extra.storePath} : {})});
const m10 = (iso, n) => new Date(Date.parse(iso) + n * 600000).toISOString();

test("anchor: submicro.w4.first.low 7380.50 loads (OWNER_APPROVED price, dual-scenario label status); fallback carries the same slice", () => {
  assert.equal(LIVE.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(LIVE.errors, []);
  const a = LIVE.cardAnchorsAt(FROM)["submicro.w4.first.low"];
  assert.deepEqual([a.price, a.dateAz, a.timeAz, a.labelStatus, a.publishFromUtc], [7380.5, "2026-12-02", "00:10", "DUAL_SCENARIO_OWNER_TO_DECIDE", "2026-12-02T11:55:00Z"]);
  assert.equal(LIVE.cardAnchorsAt(FROM - 1)["submicro.w4.first.low"], undefined);
  assert.equal(loadOwnerAnchors({filePath: "/nonexistent/owner-anchors.json"}).cardAnchorsAt(Date.parse("2026-12-03T22:43:00Z"))["submicro.w4.first.low"].price, 7380.5);
  const doc = fileDoc.anchors.find(x => x.cardRole === "submicro.w4.first.low");
  assert.equal(doc.status, "OWNER_APPROVED");
  assert.deepEqual(doc.scenarioLabels.map(s => s.wave), ["W4 wave A low", "W4 low"]);
  assert.ok(fileDoc.policyDecisions.some(p => p.id === "submicro-w4-first-low-7380-50-dual-scenario"));
});

test("bad anchor -> FALLBACK with the same cards (never a scenario view off a bad anchor)", () => {
  const role = d => d.anchors.find(a => a.cardRole === "submicro.w4.first.low");
  const cases = [
    ["aboveW3", d => { role(d).price = 7430; }, "W4_LOW_NOT_BELOW_W3_HIGH:submicro.w4.first.low"],
    ["overlap", d => { role(d).price = 7340.5; }, "W4_LOW_OVERLAPS_W1:submicro.w4.first.low"],
    ["beforeW3", d => { role(d).dateAz = "2026-12-01"; role(d).timeAz = "13:00"; }, "W4_LOW_NOT_AFTER_W3_HIGH:submicro.w4.first.low"],
    ["early", d => { role(d).publishFromUtc = "2026-12-02T07:00:00Z"; }, "PUBLISH_FROM_BEFORE_W4_LOW:submicro.w4.first.low"],
    ["noTime", d => { role(d).timeAz = null; }, "CARD_ROLE_TIME_MISSING:submicro.w4.first.low"],
  ];
  for (const [name, edit, err] of cases) {
    const d = clone(fileDoc); edit(d);
    const l = loadOwnerAnchors({filePath: writeTmp(`bad-${name}.json`, d)});
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(l.errors.includes(err), `${name}: ${l.errors}`);
    for (const t of [FROM - 1, FROM, FROM + 3600000]) assert.deepEqual(J(lower(t, l)).submicro, J(lower(t)).submicro, `${name}@${t}`);
  }
  // No W3 high in force (e.g. an owner W3_EXTENDING confirm ended its slice): the W4 low is inactive for that
  // degree only; the file still loads and no scenario view is shown.
  const n = clone(fileDoc); const w3 = n.anchors.find(a => a.cardRole === "submicro.w3.high");
  w3.status = "SUPERSEDED"; w3.supersededFromUtc = "2026-12-02T11:00:00Z";
  const nl = loadOwnerAnchors({filePath: writeTmp("w3-ended.json", n)});
  assert.equal(nl.source, ANCHOR_SOURCE_FILE, String(nl.errors));
  assert.equal(nl.cardAnchorsAt(FROM)["submicro.w4.first.low"], undefined);
  assert.equal(lower(FROM, nl).submicro.scenarios, undefined);
  // A non-approved role is inactive for that degree only (no scenarios; the file still loads).
  const d = clone(fileDoc); d.anchors.find(a => a.cardRole === "submicro.w4.first.low").status = "CANDIDATE";
  const c = loadOwnerAnchors({filePath: writeTmp("candidate.json", d)});
  assert.equal(c.source, ANCHOR_SOURCE_FILE);
  assert.equal(lower(FROM, c).submicro.scenarios, undefined);
});

test("card: both scenario maps from 11:55Z with the owner prices; earlier evaluations byte-identical", () => {
  // Before the publish time: identical to the same file without the new role.
  for (const t of [Date.parse("2026-12-01T12:00:00Z"), Date.parse("2026-12-02T01:00:00Z"), FROM - 1])
    assert.deepEqual(J(lower(t)), J(lower(t, NO_ROLE)), `@${t}`);
  const s = lower(FROM).submicro;
  assert.equal(s.stage, "W4_DOWN_DEVELOPING");
  assert.equal(s.headline, "SUBMICRO W4 DOWN — W3 COMPLETE AT 7428.25 (OWNER 12/01)"); // A14 headline unchanged
  assert.equal(s.scenarioHeadline, "SUBMICRO W4 — TWO SCENARIOS FROM 7380.50 (OWNER 12/02): W4 ABC BUILDING OR W4 DONE, W5 UP");
  assert.deepEqual([s.w4FirstLow.price, s.w4FirstLow.labelStatus, s.w4FirstLow.waveLabelOwnerChosen], [7380.5, "DUAL_SCENARIO_OWNER_TO_DECIDE", null]);
  // The A14 W4 retracement map and the overlap floor stay.
  assert.deepEqual(s.levels.map(l => l.price), [7380, 7350, 7326, 7301.75]);
  assert.equal(s.hardFloor.price, 7340.5);
  const sc = s.scenarios;
  assert.equal(sc.label, SCENARIO_LABEL);
  assert.match(sc.label, /never trade permission/);
  assert.deepEqual([sc.ownerChosenScenario, sc.decider.status, sc.noPermissionCreated, sc.notProbabilities], [null, "UNDECIDED", true, true]);
  const s1 = sc.w4AbcBuilding, s2 = sc.w4CompleteW5Up;
  assert.deepEqual([s1.waveLabel, s1.waveA.length], ["W4 wave A low", 47.75]);
  assert.deepEqual(s1.bUpLevels.map(l => [l.ratio, l.price, l.status]),
    [[0.382, 7398.75, "WATCH"], [0.5, 7404.5, "WATCH"], [0.618, 7410, "WATCH"], [0.786, 7418, "WATCH"], [0.9, 7423.5, "WATCH"]]);
  assert.deepEqual([s1.bCeiling.price, s1.bCeiling.killRule], [7428.25, "W3_EXTENDING"]);
  assert.deepEqual([s1.bHigh, s1.cTargets.status, s1.cTargets.levels], [null, "AWAITING_B_HIGH", []]);
  assert.deepEqual([s1.floor.price, s1.countBreakZone.atOrBelow], [7340.5, 7340.5]);
  assert.equal(s2.waveLabel, "W4 low");
  assert.deepEqual(s2.w5Levels.map(l => [l.basis, l.ratio, l.price]),
    [["W3", 0.382, 7458.75], ["W3", 0.5, 7483], ["W3", 0.618, 7507], ["W1", 0.382, 7508.5], ["W1", 0.5, 7548.25]]);
  assert.deepEqual([s2.cap.below, s2.minimum.above, s2.w5Wave2Floor.price], [7585.25, 7428.25, 7380.5]);
  // Micro has no W4 first low: unchanged.
  assert.deepEqual(J(lower(FROM).micro), J(lower(FROM, NO_ROLE).micro));
});

test("pure helpers: rounding Math.round(v/0.25)*0.25, cap drops levels at/above it, C count-break tags, fail closed", () => {
  const m = buildW4DualScenarioV1({w3High: 7428.25, w4Low: 7380.5, w3Length: 204.75, w1Length: 335.25, w1High: 7340.5});
  assert.deepEqual([m.a, m.cap], [47.75, 7585.25]);
  // A shorter W3 (cap 7380.50 + 100 = 7480.50) drops every level at or above it.
  const short = buildW4DualScenarioV1({w3High: 7428.25, w4Low: 7380.5, w3Length: 100, w1Length: 335.25, w1High: 7340.5});
  assert.ok(short.w5.every(l => l.price < 7480.5 && l.price > 7428.25));
  assert.equal(buildW4DualScenarioV1({w3High: 7428.25, w4Low: 7340.5, w3Length: 204.75, w1Length: 335.25, w1High: 7340.5}), null);
  assert.equal(buildW4DualScenarioV1({w3High: 7428.25, w4Low: 7430, w3Length: 204.75, w1Length: 335.25, w1High: 7340.5}), null);
  const c = buildW4CTargetsV1({bHigh: 7410, aLength: 47.75, countBreakAtOrBelow: 7340.5});
  assert.deepEqual(c.map(l => [l.ratio, l.price, l.countBreakZone ?? false]), [[0.618, 7380.5, false], [1, 7362.25, false], [1.272, 7349.25, false], [1.618, 7332.75, true]]);
  assert.equal(c[3].zoneLabel, COUNT_BREAK_ZONE_LABEL);
  assert.deepEqual(buildW4CTargetsV1({bHigh: null, aLength: 47.75}), []);
});

// Synthetic tape after the owner low (00:10 AZ = 07:10Z): up to a B high 7411 at 07:40Z, confirmed by two
// lower-high bars (07:50Z, 08:00Z; confirmed at the 08:00Z bar close 08:10Z), then down.
const TAPE = [
  bar("2026-12-02T06:50:00Z", {h: 7392, l: 7384, c: 7385}),
  bar("2026-12-02T07:00:00Z", {h: 7388, l: 7381, c: 7383}),
  bar(LOW_BAR, {h: 7399, l: 7380.5, c: 7386}),                 // owner low bar: its high never counts (bars after it only)
  bar("2026-12-02T07:20:00Z", {h: 7398, l: 7385, c: 7396}),
  bar("2026-12-02T07:30:00Z", {h: 7405, l: 7395, c: 7403}),    // B 0.382 / 0.5 touched (high)
  bar("2026-12-02T07:40:00Z", {h: 7411, l: 7402, c: 7406}),    // B 0.618 touched; swing high 7411
  bar("2026-12-02T07:50:00Z", {h: 7408, l: 7399, c: 7400}),
  bar("2026-12-02T08:00:00Z", {h: 7401, l: 7390, c: 7391}),    // confirms B high 7411 at 08:10Z
  bar("2026-12-02T08:10:00Z", {h: 7392, l: 7362, c: 7370}),    // C 0.618 (7411-29.5=7381.50) and 1.0 7363.25 touched; close below 7380.50
];

test("touches: closed bars only; B-up/W5 on highs after the owner-low bar; B high from a confirmed pivot; C only after it", () => {
  // Evaluate at 12:00Z (published), tape only up to 07:50Z: B high 7411 not yet confirmed (needs the 08:00Z bar).
  const early = touch(FROM + 300000, TAPE.slice(0, 7)).ownerNov29LowerDegree.submicro.scenarios;
  const s1e = early.w4AbcBuilding;
  // The owner-low bar's high 7399 is ignored: 0.382 7398.75 touched by the 07:30Z bar (7405), not 07:10Z.
  assert.deepEqual(s1e.bUpLevels.map(l => [l.price, l.status, l.touchedAt]), [
    [7398.75, "TOUCHED", "2026-12-02T07:30:00.000Z"], [7404.5, "TOUCHED", "2026-12-02T07:30:00.000Z"],
    [7410, "TOUCHED", "2026-12-02T07:40:00.000Z"], [7418, "WATCH", null], [7423.5, "WATCH", null]]);
  assert.equal(s1e.bUpLevels[0].touchEvidence.evidenceClass, "COMPLETED_CANDLE");
  assert.deepEqual([s1e.bHigh, s1e.cTargets.status, s1e.cTargets.levels.length], [null, "AWAITING_B_HIGH", 0]);
  // No live quote: a quote of 7430 never touches a B or W5 level.
  const q = touch(FROM + 300000, [], {price: 7460}).ownerNov29LowerDegree.submicro.scenarios;
  assert.ok(q.w4AbcBuilding.bUpLevels.every(l => l.status === "WATCH"));
  assert.ok(q.w4CompleteW5Up.w5Levels.every(l => l.status === "WATCH"));
  // Full tape: B high confirmed, locked by the close below 7380.50; C targets from 7411.
  const full = touch(FROM + 300000, TAPE).ownerNov29LowerDegree.submicro.scenarios;
  const s1 = full.w4AbcBuilding;
  assert.deepEqual([s1.bHigh.price, s1.bHigh.barStartUtc, s1.bHigh.confirmedAtUtc, s1.bHigh.locked],
    [7411, "2026-12-02T07:40:00.000Z", "2026-12-02T08:10:00.000Z", true]);
  assert.equal(s1.cTargets.status, "B_HIGH_LOCKED");
  assert.deepEqual(s1.cTargets.levels.map(l => [l.ratio, l.price, l.status, l.countBreakZone ?? false]), [
    [0.618, 7381.5, "TOUCHED", false], [1, 7363.25, "TOUCHED", false], [1.272, 7350.25, "WATCH", false], [1.618, 7333.75, "WATCH", true]]);
  // W5 levels never touched by this tape.
  assert.ok(full.w4CompleteW5Up.w5Levels.every(l => l.status === "WATCH"));
});

test("B high: an unfinished confirming bar does not confirm; a pivot at/above the W3 high is never a B high", () => {
  // At 08:05Z the 08:00Z bar is not closed: no B high.
  const t = Date.parse("2026-12-02T08:05:00Z");
  const pre = applyOwnerPriceTouchesV1({currentWavelength: cw(FROM), currentPrice: 7400, bars10m: TAPE.slice(0, 8), evaluationTimeMs: t});
  assert.equal(pre.ownerNov29LowerDegree.submicro.scenarios.w4AbcBuilding.bHigh, null);
  const over = [...TAPE.slice(0, 5), bar("2026-12-02T07:40:00Z", {h: 7429, l: 7402, c: 7420}),
    bar("2026-12-02T07:50:00Z", {h: 7415, l: 7399, c: 7400}), bar("2026-12-02T08:00:00Z", {h: 7401, l: 7390, c: 7391})];
  const s = touch(FROM + 300000, over).ownerNov29LowerDegree.submicro.scenarios.w4AbcBuilding;
  assert.equal(s.bHigh, null);
});

test("decider: closed 10m closes only, never before the bar close, persisted in the touch store (point in time)", () => {
  const storePath = writeTmp("touches.json", "{}");
  // Live: the close below 7380.50 (08:10Z bar, close 7370) is visible from 08:20Z on.
  const out = touch(FROM + 300000, TAPE, {storePath}).ownerNov29LowerDegree.submicro.scenarios;
  assert.equal(out.decider.status, "SCENARIO_1_C_LEG");
  assert.deepEqual(out.decider.events.map(e => [e.id, e.barStartUtc, e.close, e.observedAtUtc]),
    [["CLOSE_BELOW_W4_FIRST_LOW", "2026-12-02T08:10:00.000Z", 7370, "2026-12-02T08:20:00.000Z"]]);
  assert.deepEqual([out.w4AbcBuilding.status, out.w4CompleteW5Up.status], ["C_LEG", "BROKEN"]);
  // A wick below 7380.50 with a close above it is not an event.
  const wick = [...TAPE.slice(0, 8), bar("2026-12-02T08:10:00Z", {h: 7392, l: 7370, c: 7381})];
  assert.equal(touch(FROM + 300000, wick).ownerNov29LowerDegree.submicro.scenarios.decider.status, "UNDECIDED");
  // Later evaluation with no bars: the store still carries the event and the B high (C targets stay).
  const later = touch(FROM + 7200000, [], {storePath}).ownerNov29LowerDegree.submicro.scenarios;
  assert.equal(later.decider.status, "SCENARIO_1_C_LEG");
  assert.deepEqual([later.w4AbcBuilding.bHigh.price, later.w4AbcBuilding.cTargets.levels.map(l => l.status)], [7411, ["TOUCHED", "TOUCHED", "WATCH", "WATCH"]]);
  // Replay at 08:15Z (bar not closed yet, store holds the event): never visible early.
  const replay = applyOwnerPriceTouchesV1({currentWavelength: cw(FROM), currentPrice: 7400, bars10m: TAPE,
    evaluationTimeMs: Date.parse("2026-12-02T08:15:00Z"), storePath}).ownerNov29LowerDegree.submicro.scenarios;
  assert.equal(replay.decider.status, "UNDECIDED");
  assert.equal(replay.w4AbcBuilding.bHigh.locked, false); // confirmed at 08:10Z, not yet locked
  // ...and the replay never erased the stored event.
  const stored = JSON.parse(fs.readFileSync(storePath, "utf8")).models;
  const entry = Object.entries(stored).find(([k]) => k.startsWith('["a15"'))[1];
  assert.equal(entry.closeBelowLow.close, 7370);
});

test("decider: a 10m close above 7428.25 breaks scenario 1 and meets the W5 minimum; both events -> owner recount", () => {
  const up = [...TAPE.slice(0, 4), bar("2026-12-02T07:30:00Z", {h: 7440, l: 7396, c: 7432}), bar("2026-12-02T07:40:00Z", {h: 7461, l: 7430, c: 7455})];
  const s = touch(FROM + 300000, up).ownerNov29LowerDegree.submicro.scenarios;
  assert.equal(s.decider.status, "SCENARIO_1_BROKEN_OWNER_TO_DECIDE");
  assert.deepEqual([s.w4AbcBuilding.status, s.w4CompleteW5Up.status], ["BROKEN", "MINIMUM_MET_OWNER_TO_DECIDE"]);
  assert.deepEqual(s.w4CompleteW5Up.w5Levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]);
  const both = [...up, bar("2026-12-02T07:50:00Z", {h: 7455, l: 7370, c: 7375})];
  assert.equal(touch(FROM + 300000, both).ownerNov29LowerDegree.submicro.scenarios.decider.status, "BOTH_BROKEN_OWNER_TO_RECOUNT");
  // The A14 W3_EXTENDING kill rule is unchanged (still armed alongside the scenarios).
  const tr = applyOwnerTransitionsV1({currentWavelength: cw(FROM + 300000), bars10m: up, evaluationTimeMs: FROM + 300000, ownerAnchors: LIVE});
  assert.equal(tr.ownerNov29LowerDegree.submicro.proposedAlternate?.alternateType, "W3_EXTENDING");
});

test("outputs: wave-read-inputs fibLevels.submicro.scenarios carries both maps; Engine 6 permission identical", () => {
  const t = FROM + 300000;
  const view = a => applyOwnerTransitionsV1({currentWavelength: applyOwnerPriceTouchesV1({currentWavelength: cw(t, a), currentPrice: 7400, bars10m: TAPE, evaluationTimeMs: t}),
    bars10m: [], evaluationTimeMs: t, ownerAnchors: a});
  const withS = view(LIVE), without = view(NO_ROLE);
  const snapshot = {ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: withS}}}};
  const r = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"});
  const f = r.fibLevels.submicro;
  assert.equal(f.w4FirstLow.price, 7380.5);
  const sc = f.scenarios;
  assert.deepEqual(sc.w4AbcBuilding.bUpLevels.map(l => l.price), [7398.75, 7404.5, 7410, 7418, 7423.5]);
  assert.deepEqual(sc.w4CompleteW5Up.w5Levels.map(l => l.price), [7458.75, 7483, 7507, 7508.5, 7548.25]);
  assert.deepEqual([sc.w4CompleteW5Up.capBelow, sc.w4CompleteW5Up.minimumAbove, sc.w4CompleteW5Up.w5Wave2Floor], [7585.25, 7428.25, 7380.5]);
  assert.deepEqual([sc.w4AbcBuilding.bHigh.price, sc.w4AbcBuilding.cTargets.levels.map(l => l.price)], [7411, [7381.5, 7363.25, 7350.25, 7333.75]]);
  assert.equal(sc.decider.status, "SCENARIO_1_C_LEG");
  assert.deepEqual([sc.noPermissionCreated, sc.notProbabilities], [true, true]);
  // Without the role the reader output has no scenarios block.
  const r0 = buildWaveReadInputsResponse(extractWaveReadState({snapshot: {...snapshot, strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: without}}}}, ownerAnchors: NO_ROLE}),
    {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"});
  assert.equal(r0.fibLevels.submicro.scenarios, undefined);
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: withS, snapshot: snap(withS)}), computeTradePermission({...base, engine22: without, snapshot: snap(without)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: withS, snapshot: snap(withS)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: without, snapshot: snap(without)}, setup}));
});
