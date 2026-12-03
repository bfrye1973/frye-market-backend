// Engine 22 A16 (owner 2026-12-02 10:20 AZ): "B topped out this morning at 6:30, 7439. Update Submicro flat
// for C down with fibs so the system knows what is going on." Scenario 1 chosen, W4 EXPANDED FLAT, C down.
// Synthetic bars only (no market data).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, FALLBACK_CARD_ANCHORS, w4BRuleError} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {loadPreRecount} from "./fixtures/engine22PreRecount20261203.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1, validateTransitionRules} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a16-"));
const writeTmp = (name, doc) => { const p = path.join(tmp, name); fs.writeFileSync(p, JSON.stringify(doc)); return p; };
// Owner degree recount 12/03 22:44Z: this file tests the earlier count, so it runs on the anchor file as it stood before the
// recount (fixture helper; the recount itself: engine22DegreeRecount20261203.test.js).
const PRE_DEGREE_RECOUNT = loadPreRecount(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE);
const fileDoc = PRE_DEGREE_RECOUNT.doc;
const clone = x => JSON.parse(JSON.stringify(x));
const LIVE = PRE_DEGREE_RECOUNT.anchors;
// Pre-A16 file: no B-high role, no flat rule, W3-extending rule still CURRENT (as on main before A16).
const preDoc = () => {
  const d = clone(fileDoc);
  d.anchors = d.anchors.filter(a => a.id !== "submicro-w4-b-high");
  d.transitionRules = d.transitionRules.filter(r => r.id !== "submicro-w4-flat-invalid-20261202");
  const r = d.transitionRules.find(x => x.id === "submicro-w3-extending-20261202");
  r.state = "CURRENT";
  for (const k of ["decidedOn", "decidedAtUtc", "decisionSource", "rejectedTransitionId", "replacedByRuleIds", "replacedFromUtc"]) delete r[k];
  return d;
};
const PRE = loadOwnerAnchors({filePath: writeTmp("pre.json", preDoc())});
const PUB = Date.parse("2026-12-02T17:25:00Z");
const sec = iso => Date.parse(iso) / 1000;
const bar = (iso, {o, h, l, c}) => ({time: sec(iso), open: o, high: h, low: l, close: c});
const lower = (t, a = LIVE) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a});
const cw = (t, a = LIVE) => ({symbol: "ES", degrees: {}, currentPrice: 7395, ownerNov29LowerDegree: lower(t, a)});
const J = x => JSON.parse(JSON.stringify(x));
// Morning tape: 06:30 AZ (13:30Z) B bar closes above 7428.25; 07:50 repeats the high; C starts down.
const TAPE = [
  bar("2026-12-02T13:30:00Z", {o: 7425, h: 7438.25, l: 7424, c: 7431}),
  bar("2026-12-02T14:50:00Z", {o: 7430, h: 7438.25, l: 7426, c: 7429}),
  bar("2026-12-02T16:00:00Z", {o: 7400, h: 7402, l: 7389.75, c: 7392}),
  bar("2026-12-02T17:10:00Z", {o: 7392, h: 7395, l: 7386, c: 7390}),
];
const touches = (t, bars, a = LIVE, price = 7300) => applyOwnerPriceTouchesV1({currentWavelength: cw(t, a), currentPrice: price, bars10m: bars, evaluationTimeMs: t});
const view = (t, bars, a = LIVE) => applyOwnerTransitionsV1({currentWavelength: touches(t, bars, a), bars10m: bars, evaluationTimeMs: t, ownerAnchors: a});

test("anchor: submicro.w4.b.high 7438.25 (owner said 7439, priceToConfirm) from 17:25Z; generic B rule fails closed", () => {
  assert.equal(LIVE.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(LIVE.errors, []);
  const b = LIVE.cardAnchorsAt(PUB)["submicro.w4.b.high"];
  assert.deepEqual([b.price, b.dateAz, b.timeAz, b.correctionType, b.priceToConfirm, b.ownerSaidPrice, b.ownerChosenScenario],
    [7438.25, "2026-12-02", "06:30", "EXPANDED_FLAT", true, 7439, "W4_ABC_BUILDING"]);
  assert.equal(LIVE.cardAnchorsAt(PUB - 1)["submicro.w4.b.high"], undefined);
  assert.equal(loadOwnerAnchors({filePath: "/nonexistent/owner-anchors.json"}).cardAnchorsAt(Date.parse("2026-12-03T22:43:00Z"))["submicro.w4.b.high"].price, 7438.25);
  // Generic rule: zigzag B below the A start; flat B up to 1.618 x A (7457.75); expanded flat above the A start.
  const leg = {aStart: 7428.25, aLow: 7380.5};
  assert.equal(w4BRuleError({...leg, b: 7438.25, correctionType: "EXPANDED_FLAT"}), null);
  assert.equal(w4BRuleError({...leg, b: 7457.75, correctionType: "FLAT"}), null);
  assert.equal(w4BRuleError({...leg, b: 7458, correctionType: "FLAT"}), "FLAT_B_ABOVE_1618_OF_A");
  assert.equal(w4BRuleError({...leg, b: 7420, correctionType: "EXPANDED_FLAT"}), "EXPANDED_FLAT_B_NOT_ABOVE_A_START");
  assert.equal(w4BRuleError({...leg, b: 7420, correctionType: "ZIGZAG"}), null);
  assert.equal(w4BRuleError({...leg, b: 7438.25, correctionType: "ZIGZAG"}), "ZIGZAG_B_NOT_BELOW_A_START");
  const role = d => d.anchors.find(a => a.cardRole === "submicro.w4.b.high");
  for (const [name, edit, err] of [
    ["zigzag", d => { role(d).correctionType = "ZIGZAG"; }, "ZIGZAG_B_NOT_BELOW_A_START:submicro.w4.b.high"],
    ["tooHigh", d => { role(d).price = 7460; }, "FLAT_B_ABOVE_1618_OF_A:submicro.w4.b.high"],
    ["type", d => { role(d).correctionType = "TRIANGLE"; }, "CORRECTION_TYPE_INVALID:submicro.w4.b.high"],
    ["beforeA", d => { role(d).timeAz = "00:00"; }, "W4_B_HIGH_NOT_AFTER_A_LOW:submicro.w4.b.high"],
    ["early", d => { role(d).publishFromUtc = "2026-12-02T13:00:00Z"; }, "PUBLISH_FROM_BEFORE_W4_B_HIGH:submicro.w4.b.high"],
  ]) {
    const d = clone(fileDoc); edit(d);
    const l = loadOwnerAnchors({filePath: writeTmp(`bad-${name}.json`, d)});
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(l.errors.includes(err), `${name}: ${l.errors}`);
    for (const t of [PUB - 1, PUB, PUB + 3600000]) assert.deepEqual(J(lower(t, l)).submicro, J(lower(t)).submicro, `${name}@${t}`);
  }
  assert.deepEqual(validateTransitionRules(fileDoc.transitionRules).errors, []);
});

test("point in time: before 17:25Z cards, touches and transitions are byte-identical to the pre-A16 file", () => {
  for (const iso of ["2026-12-02T11:55:00Z", "2026-12-02T13:45:00Z", "2026-12-02T17:00:00Z", "2026-12-02T17:24:59Z"]) {
    const t = Date.parse(iso), bars = TAPE.filter(b => b.time * 1000 + 600000 <= t);
    assert.deepEqual(J(lower(t)), J(lower(t, PRE)), iso);
    assert.deepEqual(J(view(t, bars)), J(view(t, bars, PRE)), `view ${iso}`);
  }
  // Before publish the A15 dual view still reads the 06:30 close above 7428.25 as scenario 1 BROKEN.
  const s = view(PUB - 60000, TAPE).ownerNov29LowerDegree.submicro;
  assert.equal(s.scenarios.w4AbcBuilding.status, "BROKEN");
  assert.equal(s.transitionState, "PROPOSED_PENDING_OWNER"); // the W3_EXTENDING proposal, as it was
});

test("card from 17:25Z: W4 EXPANDED FLAT — C DOWN, A/B, flat limit 7457.75, C-down Fibs, confluence, Option B NOT CHOSEN", () => {
  const s = lower(PUB).submicro;
  assert.equal(s.headline, "SUBMICRO W4 EXPANDED FLAT — C DOWN (OWNER 12/02)");
  assert.equal(s.stage, "W4_DOWN_DEVELOPING");
  assert.deepEqual([s.w4Pattern, s.w4ActiveSubwave, s.w4BHigh.price, s.w4BHigh.percentOfA, s.w4BHigh.priceToConfirm, s.w4BHigh.ownerSaidPrice],
    ["EXPANDED_FLAT", "C", 7438.25, 121, true, 7439]);
  const sc = s.scenarios, s1 = sc.w4AbcBuilding, s2 = sc.w4CompleteW5Up;
  assert.deepEqual([sc.ownerChosenScenario, sc.labelStatus, sc.decider.status], ["W4_ABC_BUILDING", "OWNER_CHOSE_SCENARIO_1", "OWNER_CHOSE_SCENARIO_1"]);
  assert.deepEqual([s1.status, s1.label, s1.pattern], ["OWNER_CHOSEN", "W4 EXPANDED FLAT — C DOWN", "EXPANDED_FLAT"]);
  assert.deepEqual([s1.waveA.high, s1.waveA.low, s1.waveA.length], [7428.25, 7380.5, 47.75]);
  assert.deepEqual([s1.bCeiling.price, s1.bCeiling.rule, s1.bCeiling.killRule], [7457.75, "FLAT_B_MAX_1618_OF_A", "FLAT_INVALID"]);
  // C down from B 7438.25 = B - 47.75 x ratio, Math.round(v/0.25)*0.25.
  const round = v => Math.round(v / 0.25) * 0.25;
  assert.deepEqual(s1.cTargets.levels.map(l => [l.label, l.price, l.status]), [
    ["1.000", 7390.5, "WATCH"], ["1.272", 7377.5, "WATCH"], ["1.618", 7361, "WATCH"], ["2.000", 7342.75, "WATCH"]]);
  for (const l of s1.cTargets.levels) assert.equal(l.price, round(7438.25 - 47.75 * l.ratio));
  assert.deepEqual(s1.cTargets.confluence.map(c => [c.label, c.price, c.nearestC.price, c.distance]), [
    ["W4 0.382", 7350, 7342.75, 7.25], ["Owner early warning", 7359.25, 7361, 1.75], ["Engine 26 zone top (12/02)", 7378.5, 7377.5, 1]]);
  assert.deepEqual([s2.status, s2.ownerDecision], ["NOT_CHOSEN", "NOT_CHOSEN"]);
  assert.deepEqual(sc.decider.rules.map(r => [r.id, r.price]), [["CLOSE_ABOVE_FLAT_B_MAX", 7457.75], ["CLOSE_BELOW_W1_HIGH", 7340.5]]);
  assert.equal(s.next.label, "W5 projection after C low confirmed by owner");
  assert.equal(s.hardFloor.price, 7340.5);
  assert.deepEqual([s.noExecution, s.noPermissionCreated], [true, true]);
});

test("touches: the 06:30 close above 7428.25 is not a break for the flat; C TOUCHED on closed lows after the B bar; above 7457.75 BROKEN", () => {
  const t = Date.parse("2026-12-02T17:30:00Z");
  const s = touches(t, TAPE).ownerNov29LowerDegree.submicro;
  const sc = s.scenarios;
  assert.deepEqual([sc.w4AbcBuilding.status, sc.w4CompleteW5Up.status, sc.decider.status, sc.decider.events], ["OWNER_CHOSEN", "NOT_CHOSEN", "OWNER_CHOSE_SCENARIO_1", []]);
  assert.deepEqual(sc.w4AbcBuilding.cTargets.levels.map(l => [l.price, l.status, l.touchedAt]), [
    [7390.5, "TOUCHED", "2026-12-02T16:00:00.000Z"], [7377.5, "WATCH", null], [7361, "WATCH", null], [7342.75, "WATCH", null]]);
  // Live quote 7300 never touches C (closed bars only).
  assert.equal(sc.w4AbcBuilding.cTargets.levels[3].touchEvidenceType, null);
  // A close above the flat limit breaks scenario 1 (owner decides); below 7380.50 is the C leg.
  const up = touches(t + 1200000, [...TAPE, bar("2026-12-02T17:30:00Z", {o: 7440, h: 7460, l: 7439, c: 7458})]).ownerNov29LowerDegree.submicro.scenarios;
  assert.deepEqual([up.w4AbcBuilding.status, up.decider.status, up.decider.events.map(e => e.id)], ["BROKEN", "SCENARIO_1_BROKEN_OWNER_TO_DECIDE", ["CLOSE_ABOVE_B_CEILING"]]);
  const dn = touches(t + 1200000, [...TAPE, bar("2026-12-02T17:30:00Z", {o: 7385, h: 7386, l: 7376, c: 7378})]).ownerNov29LowerDegree.submicro.scenarios;
  assert.deepEqual([dn.w4AbcBuilding.status, dn.w4CompleteW5Up.status, dn.decider.status], ["C_LEG", "NOT_CHOSEN", "OWNER_CHOSE_SCENARIO_1"]);
  assert.equal(dn.w4AbcBuilding.cTargets.levels[1].status, "TOUCHED"); // 1.272 7377.50
});

test("rules: W3-extending proposal rejected by the owner at 17:25Z; flat-invalid 7457.75 and overlap 7340.50 armed", () => {
  const rule = fileDoc.transitionRules.find(r => r.id === "submicro-w3-extending-20261202");
  assert.deepEqual([rule.state, rule.decidedAtUtc, rule.rejectedTransitionId], ["REJECTED", "2026-12-02T17:25:00.000Z", "submicro-w3-extending-20261202@2026-12-02T13:30:00.000Z"]);
  const t = Date.parse("2026-12-02T17:30:00Z");
  const s = view(t, TAPE).ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.transitionState, s.watchLabel], ["CURRENT", "KILL RULE ARMED"]);
  assert.deepEqual(s.armedRules.map(r => [r.rule, r.alternateLabel]), [
    ["10m close below 7340.50", "W4 overlapped W1: 5-wave count invalid, possible diagonal"],
    ["10m close above 7457.75", "Flat invalid: W3 extending or W5 up, owner decides"]]);
  const up = view(t + 1200000, [...TAPE, bar("2026-12-02T17:30:00Z", {o: 7440, h: 7460, l: 7439, c: 7458})]).ownerNov29LowerDegree.submicro;
  assert.deepEqual([up.transitionState, up.proposedAlternate.alternateType, up.proposedAlternate.alternateLabel, up.transitionId],
    ["PROPOSED_PENDING_OWNER", "COUNT_INVALID", "Flat invalid: W3 extending or W5 up, owner decides", "submicro-w4-flat-invalid-20261202@2026-12-02T17:30:00.000Z"]);
  // A close above 7457.75 BEFORE 17:25Z never counts for the flat rule.
  const early = view(t, [...TAPE.slice(0, 2), bar("2026-12-02T16:00:00Z", {o: 7440, h: 7460, l: 7439, c: 7458})]).ownerNov29LowerDegree.submicro;
  assert.equal(early.transitionState, "CURRENT");
});

test("outputs: wave-read-inputs and Engine 6 advisory carry the flat; Engine 6 permission byte-identical", () => {
  const t = Date.parse("2026-12-02T17:30:00Z");
  const a = view(t, TAPE), b = view(t, TAPE, PRE);
  const snapshot = {ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: a}}}};
  const r = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"});
  const f = r.fibLevels.submicro;
  assert.deepEqual([f.headline, f.w4Pattern, f.w4BHigh.price, f.w4BHigh.priceToConfirm], ["SUBMICRO W4 EXPANDED FLAT — C DOWN (OWNER 12/02)", "EXPANDED_FLAT", 7438.25, true]);
  assert.deepEqual(f.scenarios.w4AbcBuilding.cTargets.levels.map(l => l.price), [7390.5, 7377.5, 7361, 7342.75]);
  assert.equal(f.scenarios.w4AbcBuilding.cTargets.confluence.length, 3);
  assert.deepEqual([f.scenarios.ownerChosenScenario, f.scenarios.w4CompleteW5Up.status], ["W4_ABC_BUILDING", "NOT_CHOSEN"]);
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const adv = buildEngine6AdvisoryContext({snapshot: snap(a)}).wave.ownerLowerDegreeTransition.submicro;
  assert.deepEqual([adv.stage, adv.w4Pattern, adv.w4ActiveSubwave, adv.w4BHigh], ["W4_DOWN_DEVELOPING", "EXPANDED_FLAT", "C", 7438.25]);
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: a, snapshot: snap(a)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: a, snapshot: snap(a)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: b, snapshot: snap(b)}, setup}));
});
