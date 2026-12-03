// Engine 22 A14 (owner 2026-12-01 ~17:00 AZ, again 20:34 AZ): Submicro W3 complete at 7428.25, W4 DOWN.
// Card role submicro.w3.high, W4 DOWN developing card, W4 kill rules, automatic W3-end proposal.
// Research only. Synthetic bars only (no market data).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, validateOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, FALLBACK_CARD_ANCHORS} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {loadPreRecount} from "./fixtures/engine22PreRecount20261203.js";
import {buildOwnerNov29LowerDegreeResearchV1, buildW4RetracementLevelsV1, COUNT_BREAK_ZONE_LABEL} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1, validateTransitionRules, KILL_RULE_ARMED_LABEL, PROPOSED_LABEL} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateW3EndTestV1, parseW3EndRuleId, w3EndRuleId} from "../logic/engine22/transition/evaluateW3EndProposalV1.js";
import {buildTransitionAlert, confirmIssueUrl} from "../logic/engine22/transition/transitionAlertsV1.js";
import {applyTransitionDecision} from "../scripts/engine22ApplyTransitionDecision.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a14-"));
const writeTmp = (name, doc) => { const p = path.join(tmp, name); fs.writeFileSync(p, typeof doc === "string" ? doc : JSON.stringify(doc)); return p; };
// Owner degree recount 12/03 22:44Z: this file tests the earlier count, so it runs on the anchor file as it stood before the
// recount (fixture helper; the recount itself: engine22DegreeRecount20261203.test.js).
const PRE_DEGREE_RECOUNT = loadPreRecount(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE);
const fileDoc = PRE_DEGREE_RECOUNT.doc;
const clone = x => JSON.parse(JSON.stringify(x));
const LIVE = PRE_DEGREE_RECOUNT.anchors;
// Pre-A14 view: the same file without the W3-high card role (and the A14 rules are then not watching).
// (Later W4 roles, A15 first low / A16 B high, hang off the W3 high and are stripped with it.)
const noRoleDoc = () => { const d = clone(fileDoc); for (const a of d.anchors) if (["submicro.w3.high", "submicro.w4.first.low", "submicro.w4.b.high"].includes(a.cardRole)) delete a.cardRole; return d; };
// Pre-A16 view: the W3-extending rule as it was before the owner rejected its proposal (A16, 12/02 17:25Z).
const preA16Doc = () => {
  const d = clone(fileDoc);
  const r = d.transitionRules.find(x => x.id === "submicro-w3-extending-20261202");
  r.state = "CURRENT";
  for (const k of ["decidedOn", "decidedAtUtc", "decisionSource", "rejectedTransitionId"]) delete r[k];
  return d;
};
const NO_ROLE = loadOwnerAnchors({filePath: writeTmp("no-role.json", noRoleDoc())});
const W4_FROM = Date.parse("2026-12-02T00:00:00Z");
const W3_HIGH_MS = Date.parse("2026-12-01T20:45:00Z"); // 13:45 AZ
const sec = iso => Date.parse(iso) / 1000;
const bar = (iso, {o, h, l, c}) => ({time: sec(iso), open: o, high: h, low: l, close: c});
const lower = (t, a = LIVE) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a});
const cw = (t, a = LIVE) => ({symbol: "ES", degrees: {}, currentPrice: 7400, ownerNov29LowerDegree: lower(t, a)});
const transitions = (t, bars10m, a = LIVE, bars5m = []) => applyOwnerTransitionsV1({currentWavelength: cw(t, a), bars10m, bars5m, evaluationTimeMs: t, ownerAnchors: a});
const J = x => JSON.parse(JSON.stringify(x));

test("anchor role: submicro.w3.high loads; fail closed on a W3 high not above / not after the W2 low or published before its time", () => {
  assert.equal(LIVE.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(LIVE.errors, []);
  assert.equal(LIVE.cardAnchorsAt(W4_FROM)["submicro.w3.high"].price, 7428.25);
  assert.equal(LIVE.cardAnchorsAt(W4_FROM - 1)["submicro.w3.high"], undefined);
  assert.equal(loadOwnerAnchors({filePath: "/nonexistent/owner-anchors.json"}).cardAnchorsAt(Date.parse("2026-12-03T22:43:00Z"))["submicro.w3.high"].price, 7428.25); // fallback carries the same slice
  const role = d => d.anchors.find(a => a.cardRole === "submicro.w3.high");
  const cases = [
    ["below", d => { role(d).price = 7200; }, "W3_HIGH_NOT_ABOVE_W2_LOW:submicro.w3.high"],
    ["before", d => { role(d).dateAz = "2026-11-26"; }, "W3_HIGH_NOT_AFTER_W2_LOW:submicro.w3.high"],
    ["early", d => { role(d).publishFromUtc = "2026-12-01T20:00:00Z"; }, "PUBLISH_FROM_BEFORE_W3_HIGH:submicro.w3.high"],
    ["noTime", d => { role(d).timeAz = null; }, "CARD_ROLE_TIME_MISSING:submicro.w3.high"],
    ["noW2", d => { const w2 = d.anchors.find(a => a.cardRole === "submicro.w2.low"); w2.publishFromUtc = "2026-12-02T01:00:00Z"; }, "W3_HIGH_WITHOUT_W2_LOW:submicro.w3.high"],
  ];
  for (const [name, edit, err] of cases) {
    const d = clone(fileDoc); edit(d);
    const l = loadOwnerAnchors({filePath: writeTmp(`bad-${name}.json`, d)});
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(l.errors.includes(err), `${name}: ${l.errors}`);
    // Fallback = same cards as the file at every time (no W4 view off a bad anchor; the built-in one is the owner's).
    for (const t of [W4_FROM - 1, W4_FROM, W4_FROM + 3600000]) assert.deepEqual(J(lower(t, l)).submicro, J(lower(t)).submicro, `${name}@${t}`);
  }
});

test("point in time: every card before 2026-12-02T00:00Z is byte-identical to the file without the role", () => {
  for (const iso of ["2026-11-30T12:00:00Z", "2026-12-01T17:54:00Z", "2026-12-01T18:31:00Z", "2026-12-01T21:30:00Z", "2026-12-01T23:59:59Z"]) {
    const t = Date.parse(iso);
    assert.deepEqual(J(lower(t)), J(lower(t, NO_ROLE)), iso);
    assert.deepEqual(J(transitions(t, [])), J(transitions(t, [], NO_ROLE)), `transitions ${iso}`);
  }
  assert.equal(lower(W4_FROM - 1).submicro.stage, "W3_UP_DEVELOPING");
  assert.equal(lower(W4_FROM).submicro.stage, "W4_DOWN_DEVELOPING");
  assert.equal(lower(W4_FROM).micro.stage, "W3_UP_DEVELOPING"); // Micro unchanged (no micro.w3.high)
});

test("Submicro W4 DOWN card: headline, W4 retracement 7380/7350/7326/7301.75, count-break zone, hard floor, rule note, next", () => {
  const s = lower(W4_FROM).submicro;
  assert.equal(s.headline, "SUBMICRO W4 DOWN — W3 COMPLETE AT 7428.25 (OWNER 12/01)");
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.parentLabel], ["W4", "DOWN", "W4_DOWN_DEVELOPING", "Micro W3"]);
  assert.deepEqual([s.w3High.price, s.w3High.dateAz, s.w3High.timeAz, s.w3.length, s.w3.origin], [7428.25, "2026-12-01", "13:45", 204.75, 7223.5]);
  // Existing Fib engine, Math.round(v/0.25)*0.25.
  const round = v => Math.round(v / 0.25) * 0.25;
  assert.deepEqual(s.levels.map(l => [l.label, l.price, l.priority, l.status]), [
    ["0.236", 7380, "PRIMARY", "WATCH"], ["0.382", 7350, "PRIMARY", "WATCH"], ["0.500", 7326, "SECONDARY", "WATCH"], ["0.618", 7301.75, "REFERENCE", "WATCH"]]);
  for (const l of s.levels) assert.equal(l.price, round(7428.25 - 204.75 * l.ratio));
  assert.deepEqual(s.levels.filter(l => l.countBreakZone).map(l => [l.price, l.zoneLabel]), [[7326, COUNT_BREAK_ZONE_LABEL], [7301.75, COUNT_BREAK_ZONE_LABEL]]);
  assert.equal(COUNT_BREAK_ZONE_LABEL, "BELOW W1 HIGH: COUNT BREAK ZONE");
  assert.deepEqual([s.hardFloor.price, s.hardFloor.label, s.structuralReference, s.structuralReferenceLabel],
    [7340.5, "W1 high: W4 must not close below", 7340.5, "W1 high: W4 must not close below"]);
  assert.deepEqual([s.earlyWarning, s.earlyWarningLabel], [7359.25, "Owner early warning: inside the normal W4 zone"]);
  assert.equal(s.w5MaxLength, 204.75);
  assert.match(s.ruleNote, /^W5 must be shorter than 204\.75/);
  assert.deepEqual([s.next.label, s.next.levels], ["W5 projection after W4 low confirmed", []]);
  // W3 map kept as collapsed history (extension + locked W2 retracement).
  assert.equal(s.w3History.collapsed, true);
  assert.equal(s.w3History.stage, "W3_UP_DEVELOPING");
  assert.deepEqual(s.w3History.levels.map(l => l.price), [7351.5, 7391.25, 7430.75, 7558.75, 7650, 7766, 7894]);
  assert.equal(s.w3History.retracementLevels.length, 5);
  assert.deepEqual([s.noExecution, s.noPermissionCreated, s.completionConfirmed], [true, true, false]);
  // Generic helper (also used by the W3-end proposal): fails closed on a bad leg.
  assert.equal(buildW4RetracementLevelsV1({w2Low: 7428.25, w3High: 7223.5}), null);
});

test("A8: W4 levels TOUCHED on closed 10m lows from the W3-high time only (no live quote); W3 history keeps its touches", () => {
  const t = Date.parse("2026-12-02T04:00:00Z");
  const bars = [
    bar("2026-12-01T20:30:00Z", {o: 7400, h: 7425, l: 7375, c: 7420}),  // before 13:45 AZ: never a W4 touch
    bar("2026-12-01T20:40:00Z", {o: 7420, h: 7428.25, l: 7419, c: 7422}), // W3 high bar: W3 0.5 7391.25 history touch only from the W2 low window
    bar("2026-12-02T03:10:00Z", {o: 7395, h: 7396, l: 7379.75, c: 7390}), // W4 0.236 7380.00 touched (closed)
    bar("2026-12-02T03:50:00Z", {o: 7390, h: 7391, l: 7360, c: 7365}),  // not closed at 04:00? (03:50 + 10m = 04:00, closed)
    bar("2026-12-02T03:55:00Z", {o: 7365, h: 7366, l: 7300, c: 7301}),  // unfinished at 04:00 -> ignored
  ];
  const out = applyOwnerPriceTouchesV1({currentWavelength: cw(t), currentPrice: 7340, bars10m: bars, evaluationTimeMs: t});
  const s = out.ownerNov29LowerDegree.submicro;
  assert.equal(out.touchLayerError, undefined);
  assert.deepEqual(s.levels.map(l => [l.price, l.status, l.touchedAt]), [
    [7380, "TOUCHED", "2026-12-02T03:10:00.000Z"], [7350, "WATCH", null], [7326, "WATCH", null], [7301.75, "WATCH", null]]);
  // The live quote 7340 is below 7350 but never counts for W4.
  assert.equal(s.levels[1].touchEvidenceType, null);
  assert.equal(s.levels[0].touchEvidence.evidenceClass, "COMPLETED_CANDLE");
  // History: W3 extension touched from the W2 low on (resistance, 10m highs).
  assert.deepEqual(s.w3History.levels.slice(0, 3).map(l => [l.price, l.status]), [[7351.5, "TOUCHED"], [7391.25, "TOUCHED"], [7430.75, "WATCH"]]);
  // Earlier evaluation (before the W3-high card is published): no W4 ladder at all.
  const early = applyOwnerPriceTouchesV1({currentWavelength: cw(W4_FROM - 1), currentPrice: 7340, bars10m: bars.slice(0, 2), evaluationTimeMs: W4_FROM - 1});
  assert.equal(early.ownerNov29LowerDegree.submicro.stage, "W3_UP_DEVELOPING");
});

test("kill rules armed from 00:00Z: KILL RULE ARMED; the 7223.50 rule is replaced; overlap -> COUNT_INVALID; above 7428.25 -> W3_EXTENDING", () => {
  assert.deepEqual(validateTransitionRules(fileDoc.transitionRules).errors, []);
  const calm = [bar("2026-12-02T00:10:00Z", {o: 7400, h: 7405, l: 7395, c: 7400})];
  const before = transitions(W4_FROM - 60000, []).ownerNov29LowerDegree.submicro;
  assert.deepEqual([before.watching, before.watchRuleId ?? before.watchStatus, before.watchLabel], [true, "WATCHING", undefined]);
  const armed = transitions(W4_FROM + 1200000, calm);
  const s = armed.ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.transitionState, s.watching, s.watchStatus, s.watchLabel], ["CURRENT", true, "WATCHING", KILL_RULE_ARMED_LABEL]);
  assert.deepEqual(s.armedRules.map(r => [r.rule, r.alternateType]), [["10m close below 7340.50", "COUNT_INVALID"], ["10m close above 7428.25", "W3_EXTENDING"]]);
  assert.equal(armed.ownerTransitions.degrees.submicro.watchRuleId, "submicro-w4-overlap-20261202");
  // Old rule (close below 7223.50) no longer watches: a close at 7220 is an overlap break, not W2 extending.
  const deep = transitions(W4_FROM + 1200000, [bar("2026-12-02T00:10:00Z", {o: 7400, h: 7401, l: 7210, c: 7220})]).ownerNov29LowerDegree.submicro;
  assert.deepEqual([deep.transitionState, deep.proposedAlternate.alternateType, deep.proposedAlternate.alternateLabel],
    ["PROPOSED_PENDING_OWNER", "COUNT_INVALID", "W4 overlapped W1: 5-wave count invalid, possible diagonal"]);
  assert.equal(deep.transitionId, "submicro-w4-overlap-20261202@2026-12-02T00:10:00.000Z");
  // A close AT 7340.50 is not below it; a bar that only wicks below never breaks (close rule).
  const wick = transitions(W4_FROM + 1200000, [bar("2026-12-02T00:10:00Z", {o: 7345, h: 7350, l: 7330, c: 7340.5})]).ownerNov29LowerDegree.submicro;
  assert.equal(wick.transitionState, "CURRENT");
  // Close above 7428.25 -> W3 extending, next 7430.75 / 7558.75.
  const up = transitions(W4_FROM + 1200000, [bar("2026-12-02T00:10:00Z", {o: 7420, h: 7431, l: 7419, c: 7428.5})]).ownerNov29LowerDegree.submicro;
  assert.deepEqual([up.proposedAlternate.alternateType, up.proposedAlternate.alternateLabel, up.proposedAlternate.stage, up.proposedAlternate.activeWave],
    ["W3_EXTENDING", "W3 not complete: extending", "W3_EXTENDING_PROPOSED_PENDING_OWNER", "W3"]);
  assert.deepEqual(up.proposedAlternate.levels.map(l => l.price), [7430.75, 7558.75]);
  assert.equal(up.stage, "W4_DOWN_DEVELOPING"); // owner count still shown; the alternate is PROPOSED
  // Pushover text (flag-gated sender, mocked elsewhere): next levels.
  const msg = buildTransitionAlert(transitions(W4_FROM + 1200000, [bar("2026-12-02T00:10:00Z", {o: 7420, h: 7431, l: 7419, c: 7428.5})]).ownerTransitions.transitions[0],
    {submicro: up}).message;
  assert.ok(msg.includes("Submicro next levels: 7430.75 / 7558.75"), msg);
  // A bar before 00:00Z never counts for the A14 rules.
  const pre = transitions(W4_FROM + 1200000, [bar("2026-12-01T23:50:00Z", {o: 7420, h: 7431, l: 7419, c: 7430})]).ownerNov29LowerDegree.submicro;
  assert.equal(pre.transitionState, "CURRENT");
});

test("owner confirm: W3_EXTENDING ends the W3-high slice (card back to W3 UP); COUNT_INVALID -> INVALIDATED_CONFIRMED", () => {
  const decidedAtMs = Date.parse("2026-12-02T02:00:00Z");
  const r = applyTransitionDecision(preA16Doc(), {transitionId: "submicro-w3-extending-20261202@2026-12-02T00:10:00.000Z", decision: "confirm", decidedAtMs, issueNumber: 21});
  assert.equal(r.ok, true, String(r.errors));
  const w3 = r.doc.anchors.find(a => a.id === "submicro-w3-high");
  assert.deepEqual([w3.status, w3.supersededFromUtc, w3.cardRole], ["SUPERSEDED", "2026-12-02T02:00:00.000Z", "submicro.w3.high"]);
  assert.deepEqual(r.doc.transitionRules.find(x => x.id === "submicro-w3-extending-20261202").resultAnchorIds, {submicro: "submicro-w2-low"});
  const after = loadOwnerAnchors({filePath: writeTmp("ext.json", r.doc)});
  assert.deepEqual(after.errors, []);
  assert.equal(lower(decidedAtMs - 1, after).submicro.stage, "W4_DOWN_DEVELOPING");
  assert.equal(lower(decidedAtMs, after).submicro.stage, "W3_UP_DEVELOPING");
  assert.equal(transitions(decidedAtMs, [], after).ownerNov29LowerDegree.submicro.transitionState, "CONFIRMED");
  // COUNT_INVALID (overlap): decision only; the W4 card turns INVALIDATED_CONFIRMED (recount pending).
  // The overlap rule as it stood before the owner recount 12/03 (owner later resolved it: diagonal accepted, REJECTED at 18:33Z).
  const open = clone(fileDoc), ov = open.transitionRules.find(x => x.id === "submicro-w4-overlap-20261202");
  ov.state = "CURRENT";
  for (const k of ["decidedOn", "decidedAtUtc", "decisionSource", "rejectedTransitionId", "resolution"]) delete ov[k];
  const c = applyTransitionDecision(open, {transitionId: "submicro-w4-overlap-20261202@2026-12-02T00:10:00.000Z", decision: "confirm", decidedAtMs, issueNumber: 22});
  assert.equal(c.ok, true, String(c.errors));
  const ci = loadOwnerAnchors({filePath: writeTmp("ci.json", c.doc)});
  const s = transitions(decidedAtMs, [], ci).ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.ownerCountStatus, s.levels.length, s.structuralReference, s.confirmedAlternate.recountPending], ["INVALIDATED_CONFIRMED", 0, 7340.5, true]);
});

// Synthetic W3 top after 00:00Z on the pre-A14 view (no owner W3 high): 7500 high, swing low 7470,
// close 7462 below it, then a lower swing high 7474 confirmed by two lower bars.
const TAPE = [
  ["00:00", 7470, 7480, 7465, 7478], ["00:10", 7478, 7500, 7475, 7490], ["00:20", 7490, 7492, 7480, 7482], ["00:30", 7482, 7484, 7470, 7472],
  ["00:40", 7472, 7478, 7471, 7476], ["00:50", 7476, 7477, 7473, 7474], ["01:00", 7474, 7473, 7460, 7462], ["01:10", 7462, 7466, 7461, 7465],
  ["01:20", 7465, 7474, 7464, 7470], ["01:30", 7470, 7471, 7465, 7466], ["01:40", 7466, 7467, 7463, 7464],
].map(([t, o, h, l, c]) => bar(`2026-12-02T${t}:00Z`, {o, h, l, c}));
const SEEN_MS = Date.parse("2026-12-02T01:50:00Z"); // close of the 01:40 bar confirms the 01:20 lower high

test("auto W3-end proposal: test (b) on closed bars -> 'W3 END PROPOSED 7500.00 — W4 DOWN (needs owner confirm)', never earlier, never confirmed", () => {
  const out = transitions(SEEN_MS, TAPE, NO_ROLE);
  const s = out.ownerNov29LowerDegree.submicro;
  assert.equal(s.stage, "W3_UP_DEVELOPING"); // the owner count is unchanged; the proposal sits beside it
  assert.deepEqual([s.transitionState, s.ownerCountStatus], ["PROPOSED_PENDING_OWNER", "W3_END_PROPOSED"]);
  const p = s.proposedAlternate;
  assert.equal(p.label, PROPOSED_LABEL);
  assert.equal(p.alternateLabel, "W3 END PROPOSED 7500.00 — W4 DOWN (needs owner confirm)");
  assert.deepEqual([p.kind, p.stage, p.activeWave, p.direction, p.confirmed, p.ownerConfirmRequired], ["W3_END", "W4_DOWN_PROPOSED_PENDING_OWNER", "W4", "DOWN", false, true]);
  assert.deepEqual(p.levels.map(l => l.price), buildW4RetracementLevelsV1({w2Low: 7223.5, w3High: 7500}).map(l => l.price));
  assert.equal(p.hardFloor.price, 7340.5);
  assert.equal(s.transitionId, `${w3EndRuleId("submicro", 7500)}@2026-12-02T00:10:00.000Z`);
  assert.deepEqual(parseW3EndRuleId(w3EndRuleId("submicro", 7500)), {degree: "submicro", price: 7500});
  const chk = out.ownerTransitions.w3EndChecks.submicro;
  assert.deepEqual([chk.status, chk.metBy, chk.testB.swingLow.price, chk.testB.breakBar.close, chk.testB.lowerHigh.price], ["MET", "B", 7470, 7462, 7474]);
  // Micro: nested Submicro sequence inside Micro W3 -> Micro W3 cannot end (skipped).
  assert.equal(out.ownerTransitions.w3EndChecks.micro.reason, "NESTED_SUBMICRO_SEQUENCE_INSIDE_MICRO_W3");
  // Point in time: one minute before the confirming bar closes -> not met; unfinished bars never count.
  const early = transitions(SEEN_MS - 60000, TAPE, NO_ROLE).ownerNov29LowerDegree.submicro;
  assert.equal(early.transitionState, "CONFIRMED"); // the 12/01 flat->W3 confirmation on the W2-low count
  // Not armed before 00:00Z (byte-identical history): no w3EndChecks at all.
  assert.equal(transitions(W4_FROM - 1, [], NO_ROLE).ownerTransitions.w3EndChecks, undefined);
  // With the owner W3 high in force (live file) there is never an automatic proposal.
  assert.equal(transitions(SEEN_MS, TAPE.filter(b => b.high < 7428), LIVE).ownerTransitions.w3EndChecks.submicro, undefined);
  // Alert (flag-gated): title + text + confirm link.
  const t = out.ownerTransitions.transitions.find(x => x.kind === "W3_END");
  const a = buildTransitionAlert(t, out.ownerNov29LowerDegree);
  assert.equal(a.title, "Engine 22: Submicro W3 end proposed");
  assert.ok(a.message.includes("W3 end test passed") && a.message.includes("Submicro W4 levels:") && a.message.includes("Research only"), a.message);
  assert.ok(confirmIssueUrl(t).length <= 512);
});

test("W3-end test (a): 10% of W1 within 3 closed bars (5m when given); test is generic for any W3 card", () => {
  const card = {stage: "W3_UP_DEVELOPING", w1: {length: 100, high: {price: 1100}}, w2Low: {price: 1040, dateAz: "2026-12-02", timeAz: "00:00"}};
  const ten = [bar("2026-12-02T07:00:00Z", {o: 1100, h: 1150, l: 1099, c: 1149}), bar("2026-12-02T07:10:00Z", {o: 1149, h: 1150, l: 1135, c: 1139})];
  const five = [bar("2026-12-02T07:00:00Z", {o: 1100, h: 1120, l: 1099, c: 1119}), bar("2026-12-02T07:05:00Z", {o: 1119, h: 1150, l: 1118, c: 1148}),
    bar("2026-12-02T07:10:00Z", {o: 1148, h: 1149, l: 1138, c: 1140}), bar("2026-12-02T07:15:00Z", {o: 1140, h: 1141, l: 1139, c: 1140})];
  const r = evaluateW3EndTestV1({card, bars10m: ten, bars5m: five, evaluationTimeMs: Date.parse("2026-12-02T07:20:00Z")});
  assert.deepEqual([r.status, r.metBy, r.testA.timeframe, r.testA.dropPoints, r.testA.closeAtOrBelow, r.observedAtUtc],
    ["MET", "A", "5m", 10, 1140, "2026-12-02T07:15:00.000Z"]);
  // 10m only: 1139 <= 1140 on the next closed 10m bar.
  const r10 = evaluateW3EndTestV1({card, bars10m: ten, evaluationTimeMs: Date.parse("2026-12-02T07:20:00Z")});
  assert.deepEqual([r10.status, r10.testA.timeframe], ["MET", "10m"]);
  assert.equal(evaluateW3EndTestV1({card, bars10m: ten, evaluationTimeMs: Date.parse("2026-12-02T07:19:59Z")}).status, "NOT_MET");
  assert.equal(evaluateW3EndTestV1({card: {...card, stage: "W4_DOWN_DEVELOPING"}, bars10m: ten}).status, "NOT_APPLICABLE");
});

test("owner decision on a W3-end proposal: confirm adds the W3-high anchor (W4 card from the decision); reject hides it", () => {
  const id = `${w3EndRuleId("submicro", 7500)}@2026-12-02T00:10:00.000Z`;
  const decidedAtMs = Date.parse("2026-12-02T03:00:00Z");
  const c = applyTransitionDecision(noRoleDoc(), {transitionId: id, decision: "confirm", decidedAtMs, issueNumber: 31});
  assert.equal(c.ok, true, String(c.errors));
  const a = c.doc.anchors.find(x => x.id === "submicro-w3-high-2026-12-01");
  assert.deepEqual([a.cardRole, a.price, a.dateAz, a.timeAz, a.publishFromUtc, a.status], ["submicro.w3.high", 7500, "2026-12-01", "17:10", "2026-12-02T03:00:00.000Z", "OWNER_APPROVED"]);
  const after = loadOwnerAnchors({filePath: writeTmp("w3end-confirm.json", c.doc)});
  assert.deepEqual(after.errors, []);
  assert.equal(lower(decidedAtMs, after).submicro.headline, "SUBMICRO W4 DOWN — W3 COMPLETE AT 7500.00 (OWNER 12/01)");
  assert.equal(lower(decidedAtMs - 1, after).submicro.stage, "W3_UP_DEVELOPING");
  // Reject: decision recorded; the same proposal is not shown again from the decision on.
  const r = applyTransitionDecision(noRoleDoc(), {transitionId: id, decision: "reject", decidedAtMs, issueNumber: 32});
  assert.equal(r.ok, true, String(r.errors));
  const rej = loadOwnerAnchors({filePath: writeTmp("w3end-reject.json", r.doc)});
  assert.equal(transitions(decidedAtMs, TAPE, rej).ownerNov29LowerDegree.submicro.transitionState, "CONFIRMED");
  assert.equal(transitions(decidedAtMs, TAPE, rej).ownerTransitions.w3EndChecks.submicro.decision, "REJECTED");
  // A second decision on the same id, or a confirm while an owner W3 high is in force, is refused.
  assert.deepEqual(applyTransitionDecision(r.doc, {transitionId: id, decision: "confirm", decidedAtMs: decidedAtMs + 1}).errors, ["W3_END_ALREADY_DECIDED"]);
  assert.deepEqual(applyTransitionDecision(clone(fileDoc), {transitionId: id, decision: "confirm", decidedAtMs}).errors, ["W3_HIGH_ALREADY_MARKED"]);
});

test("outputs: wave-read-inputs and Engine 6 advisory carry W4_DOWN_DEVELOPING; Engine 6 permission byte-identical", () => {
  const t = Date.parse("2026-12-02T01:00:00Z");
  const view = a => applyOwnerTransitionsV1({currentWavelength: applyOwnerPriceTouchesV1({currentWavelength: cw(t, a), currentPrice: 7400, bars10m: [], evaluationTimeMs: t}),
    bars10m: [], evaluationTimeMs: t, ownerAnchors: a});
  const w4 = view(LIVE), w3 = view(NO_ROLE);
  const snapshot = {ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: w4}}}};
  const r = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"});
  const f = r.fibLevels.submicro;
  assert.deepEqual([f.stage, f.activeWave, f.direction, f.headline], ["W4_DOWN_DEVELOPING", "W4", "DOWN", "SUBMICRO W4 DOWN — W3 COMPLETE AT 7428.25 (OWNER 12/01)"]);
  assert.deepEqual(f.levels.map(l => [l.price, l.priority, l.countBreakZone ?? false]), [[7380, "PRIMARY", false], [7350, "PRIMARY", false], [7326, "SECONDARY", true], [7301.75, "REFERENCE", true]]);
  assert.deepEqual([f.hardFloor.price, f.w3High.price, f.w3Length, f.watchLabel, f.next.label], [7340.5, 7428.25, 204.75, "KILL RULE ARMED", "W5 projection after W4 low confirmed"]);
  assert.equal(f.w3History.levels.length, 7);
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const adv = buildEngine6AdvisoryContext({snapshot: snap(w4)});
  const sub = adv.wave.ownerLowerDegreeTransition.submicro;
  assert.deepEqual([sub.stage, sub.activeWave, sub.w3High, sub.hardFloor, sub.watchLabel], ["W4_DOWN_DEVELOPING", "W4", 7428.25, 7340.5, "KILL RULE ARMED"]);
  assert.deepEqual([adv.noPermissionCreated, adv.noEntryVeto, adv.noExecution], [true, true, true]);
  // Engine 6 permission: same output with the W4 card as with the W3 card.
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: w4, snapshot: snap(w4)}), computeTradePermission({...base, engine22: w3, snapshot: snap(w3)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: w4, snapshot: snap(w4)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: w3, snapshot: snap(w3)}, setup}));
  // Working-wave map: W1 low, W1 high, W2 low and the W3 High node (W4 model).
  const nodes = buildEngine22WorkingWaveNodesV1({currentWavelength: {...w4, symbol: "ES"}, symbol: "ES"});
  const sm = nodes.degrees?.submicro?.models?.find(m => /\.w4Down$/.test(m.modelVersion));
  assert.ok(sm, "W4 model published");
  assert.deepEqual(sm.anchors.map(a => [a.label, a.price]).at(-1), ["W3 High", 7428.25]);
});

test("validation: W3_EXTENDING needs the count anchor; watch label is fixed text", () => {
  const rules = clone(fileDoc.transitionRules);
  const r = rules.find(x => x.id === "submicro-w3-extending-20261202");
  delete r.countAnchorIds;
  assert.ok(validateTransitionRules(rules).errors.some(e => e.endsWith(":W3_EXTENDING_NEEDS_COUNT_ANCHOR")));
  const rules2 = clone(fileDoc.transitionRules);
  rules2.find(x => x.id === "submicro-w4-overlap-20261202").watchLabel = "BUY HERE";
  assert.ok(validateTransitionRules(rules2).errors.some(e => e.endsWith(":WATCH_LABEL_INVALID")));
  assert.deepEqual(validateOwnerAnchors(fileDoc).errors, []);
});
