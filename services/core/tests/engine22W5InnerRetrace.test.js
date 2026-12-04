// Engine 22 W5 inner retrace (owner 2026-12-03 12:20 AZ: "update the retrace level so system knows when to get in";
// 12:21 AZ: "7432 at 11:00 was wave 1 end point"). Inner-2 retracement of inner 1 (owner anchor overrides the AUTO pivot),
// statuses, inner-3 targets, inner 4 generic, alerts, wave-read inputs, chart lines. Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, FALLBACK_CARD_ANCHORS} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {loadPreRecount} from "./fixtures/engine22PreRecount20261203.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateInnerRetraceV1, INNER_RETRACE_FROM_UTC} from "../logic/engine22/legs/buildCorrectionInnerLegsV1.js";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests} from "../logic/engine22/transition/transitionAlertsV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-ir-"));
const writeTmp = (name, doc) => { const p = path.join(tmp, name); fs.writeFileSync(p, JSON.stringify(doc)); return p; };
const clone = x => JSON.parse(JSON.stringify(x));
const J = x => JSON.parse(JSON.stringify(x));
// Owner degree recount 12/03 22:44Z: this file tests the earlier count, so it runs on the anchor file as it stood before the
// recount (fixture helper; the recount itself: engine22DegreeRecount20261203.test.js).
const PRE_DEGREE_RECOUNT = loadPreRecount(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE);
const fileDoc = PRE_DEGREE_RECOUNT.doc;
const LIVE = PRE_DEGREE_RECOUNT.anchors;
// Without the owner inner-1 anchor (as before 12:21 AZ).
const NO_I1 = (() => { const d = clone(fileDoc); d.anchors = d.anchors.filter(a => a.id !== "submicro-w5-inner1-high");
  d.policyDecisions = d.policyDecisions.filter(x => x.id !== "submicro-w5-inner1-high-7432"); return loadOwnerAnchors({filePath: writeTmp("noi1.json", d)}); })();
const T = 600000, q = v => Math.round(v / 0.25) * 0.25, ms = iso => Date.parse(iso);
const ARM = ms(INNER_RETRACE_FROM_UTC), OWNER = ms("2026-12-03T19:21:00Z");
const bar = (iso, {o, h, l, c}) => ({time: ms(iso) / 1000, open: o, high: h, low: l, close: c});
function tape(pivots) {
  const [t0, p0] = pivots[0];
  const out = [{time: ms(t0) / 1000, open: p0 + 1, high: p0 + 2, low: p0, close: p0 + 1.5}];
  for (let i = 1; i < pivots.length; i++) {
    const a = ms(pivots[i - 1][0]), p = pivots[i - 1][1], b = ms(pivots[i][0]), v = pivots[i][1], n = (b - a) / T;
    for (let j = 1; j <= n; j++) {
      const x0 = q(p + (v - p) * (j - 1) / n), x1 = j === n ? v : q(p + (v - p) * j / n);
      out.push({time: (a + j * T) / 1000, open: x0, high: Math.max(x0, x1), low: Math.min(x0, x1), close: x1});
    }
  }
  return out;
}
// 12/03 synthetic: W4 low 7318 (05:15 AZ bar 12:10Z), dip 7316 (above the 7315.50 kill line), inner 1 to 7432.25 (10:50 AZ),
// then inner 2 down in a-b-c: a 7395, b 7415, c 7370, and a turn up (break of the counter swing, then a higher low).
const BASE = [["2026-12-03T12:10:00Z", 7318], ["2026-12-03T12:50:00Z", 7316], ["2026-12-03T17:50:00Z", 7432.25], ["2026-12-03T18:10:00Z", 7426],
  ["2026-12-03T18:20:00Z", 7429], ["2026-12-03T18:40:00Z", 7420]];
const INNER2 = [...BASE, ["2026-12-03T19:30:00Z", 7395], ["2026-12-03T20:10:00Z", 7415], ["2026-12-03T21:20:00Z", 7370], ["2026-12-03T22:00:00Z", 7392],
  ["2026-12-03T22:20:00Z", 7382], ["2026-12-03T22:50:00Z", 7400], ["2026-12-03T23:10:00Z", 7393], ["2026-12-03T23:50:00Z", 7410]];
const upTo = (bars, t) => bars.filter(b => b.time * 1000 + T <= t);
const lower = (t, a = LIVE) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a});
const view = (t, bars, a = LIVE, extra = {}) => applyOwnerTransitionsV1({currentWavelength: applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {},
  currentPrice: 7400, ownerNov29LowerDegree: lower(t, a)}, currentPrice: 7400, bars10m: bars, evaluationTimeMs: t}), bars10m: bars, evaluationTimeMs: t, ownerAnchors: a, ...extra});
const ir = (t, pivots = INNER2, a = LIVE) => view(t, upTo(tape(pivots), t), a).ownerNov29LowerDegree.submicro.innerRetrace;

test("owner anchor submicro-w5-inner1-high 7432.00 @ 11:00 AZ (feed 7432.25 @ 10:50) from 19:21Z; fails closed; Sheet row 40", () => {
  assert.equal(LIVE.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(LIVE.errors, []);
  const a = LIVE.cardAnchorsAt(OWNER)["submicro.w5.inner1.high"];
  assert.deepEqual([a.price, a.dateAz, a.timeAz, a.anchorId], [7432, "2026-12-03", "11:00", "submicro-w5-inner1-high"]);
  assert.equal(LIVE.cardAnchorsAt(OWNER - 1)["submicro.w5.inner1.high"], undefined);
  const raw = fileDoc.anchors.find(x => x.id === "submicro-w5-inner1-high");
  assert.deepEqual([raw.status, raw.publishFromUtc, raw.loggedInSheet.map(x => x.row)], ["OWNER_APPROVED", "2026-12-03T19:21:00Z", [40]]);
  assert.match(raw.source, /10m high 7432\.25 @ 10:50 AZ/);
  assert.equal(loadOwnerAnchors({filePath: "/nonexistent/owner-anchors.json"}).cardAnchorsAt(Date.parse("2026-12-03T22:43:00Z"))["submicro.w5.inner1.high"].price, 7432);
  const role = d => d.anchors.find(x => x.id === "submicro-w5-inner1-high");
  for (const [name, edit, err] of [
    ["belowW4Low", d => { role(d).price = 7300; }, "W5_INNER1_NOT_ABOVE_W4_LOW:submicro.w5.inner1.high"],
    ["beforeW4Low", d => { role(d).timeAz = "05:00"; }, "W5_INNER1_NOT_AFTER_W4_LOW:submicro.w5.inner1.high"],
    ["early", d => { role(d).publishFromUtc = "2026-12-03T17:00:00Z"; }, "PUBLISH_FROM_BEFORE_W5_INNER_POINT:submicro.w5.inner1.high"],
  ]) {
    const d = clone(fileDoc); edit(d);
    const l = loadOwnerAnchors({filePath: writeTmp(`bad-${name}.json`, d)});
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(l.errors.includes(err), `${name}: ${l.errors}`);
  }
});

test("point in time: nothing before 12:20 AZ (19:20Z); before the owner anchor (19:21Z) the views equal the file without it", () => {
  for (const iso of ["2026-12-03T18:40:00Z", "2026-12-03T19:19:59Z"]) {
    const t = ms(iso), v = view(t, upTo(tape(INNER2), t));
    assert.equal(v.ownerNov29LowerDegree.submicro.innerRetrace, undefined, iso);
    assert.equal(v.ownerTransitions.innerRetraceChecks, undefined, iso);
  }
  for (const iso of ["2026-12-03T19:20:00Z", "2026-12-03T19:20:59Z"]) {
    const t = ms(iso), b = upTo(tape(INNER2), t);
    assert.deepEqual(J(view(t, b)), J(view(t, b, NO_I1)), iso);
  }
});

test("AUTO pivot before the owner anchor: confirmed swing 7432.25 (10:50 AZ) -> 7405.25 / 7388.50 / 7375.25 / 7361.75 / 7342.50, labelled AUTO", () => {
  const r = ir(ms("2026-12-03T19:20:30Z"));
  assert.deepEqual([r.innerWave, r.pivotSource, r.points.inner1High.method, r.measuredLeg.from.price, r.measuredLeg.to.price, r.measuredLeg.length], [2, "AUTO", "SWING_PIVOT", 7318, 7432.25, 114.25]);
  assert.deepEqual(r.levels.map(l => [l.label, l.price]), [["0.236", 7405.25], ["0.382", 7388.5], ["0.500", 7375.25], ["0.618", 7361.75], ["0.786", 7342.5]]);
});

test("owner inner-1 7432.00 overrides AUTO from 19:21Z: 7405.00 / 7388.50 / 7375.00 / 7361.50 / 7342.50, hard limit 7315.50, statuses", () => {
  const r = ir(OWNER);
  assert.deepEqual([r.innerWave, r.pivotSource, r.points.inner1High.source, r.measuredLeg.label], [2, "OWNER", "OWNER", "inner 1: 7318.00 -> 7432.00 (114.00)"]);
  assert.deepEqual(r.levels.map(l => [l.label, l.price]), [["0.236", 7405], ["0.382", 7388.5], ["0.500", 7375], ["0.618", 7361.5], ["0.786", 7342.5]]);
  for (const l of r.levels) assert.equal(l.price, q(7432 - 114 * l.ratio), l.label);
  assert.deepEqual([r.hardLimit.price, r.zone.from, r.zone.to], [7315.5, 7361.5, 7388.5]);
  // 19:21Z: the 19:10 bar's low reached 7405.00 (0.236) and closed on it: TOUCHED, not BROKEN; the zone is not reached.
  assert.deepEqual([r.status, r.levels.map(l => l.status)], ["INNER2_RETRACE_WATCH", ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]]);
  assert.deepEqual([r.researchOnly, r.noExecution, r.noPermissionCreated], [true, true, true]);
  // No buy/sell wording anywhere except the research disclaimer itself.
  assert.doesNotMatch(JSON.stringify({...r, note: undefined}), /\b(buy|sell)\b/i);
  assert.match(r.note, /^Research only: .*never Engine 6 permission\.$/);
  // 19:40Z: closed lows through 7405 (0.236) -> TOUCHED; closes below it -> BROKEN; not yet in the 0.382-0.618 zone.
  const r2 = ir(ms("2026-12-03T19:40:00Z"));
  assert.deepEqual([r2.status, r2.levels[0].status, r2.levels[1].status], ["INNER2_RETRACE_WATCH", "BROKEN", "WATCH"]);
  // The c leg trades into 7388.50-7361.50: INNER2_RETRACE_ZONE_ACTIVE.
  const r3 = ir(ms("2026-12-03T21:10:00Z")); // c leg under 7388.50 by the 21:00 bar
  assert.equal(r3.status, "INNER2_RETRACE_ZONE_ACTIVE");
  assert.equal(r3.levels[1].status, "BROKEN");
  assert.ok(r3.zone.firstTradedAt);
});

test("INNER2_COMPLETE_PROPOSED: inner 2 a-b-c done + reversal test met; inner-3 targets 7370 + 114 x 1 / 1.618 / 2 / 2.618; never before", () => {
  const before = ir(ms("2026-12-03T22:30:00Z"));
  assert.notEqual(before.status, "INNER2_COMPLETE_PROPOSED");
  const t = ms("2026-12-04T00:00:00Z"), v = view(t, upTo(tape(INNER2), t)), r = v.ownerNov29LowerDegree.submicro.innerRetrace;
  assert.equal(r.status, "INNER2_COMPLETE_PROPOSED");
  assert.deepEqual([r.innerLeg.inner.a.price, r.innerLeg.inner.b.price, r.innerLeg.inner.c.price, r.reversalTest], [7395, 7415, 7370, "MET"]);
  assert.equal(r.proposal.proposedLow, 7370);
  assert.equal(r.label, "SUBMICRO W5 INNER 2 COMPLETE PROPOSED 7370.00 — inner 2 a-b-c done, reversal test met (owner decides)");
  assert.deepEqual(r.nextTargets.levels.map(l => [l.ratio, l.price, l.provisional, l.beyondW5Cap === true]),
    [[1, 7484, true, false], [1.618, q(7370 + 114 * 1.618), true, true], [2, 7598, true, true], [2.618, q(7370 + 114 * 2.618), true, true]]);
  assert.equal(r.innerLeg.minSwingNote, "engine choice, not owner-confirmed");
  // Proposal only: no transition state; one event for the alert path.
  const s = v.ownerNov29LowerDegree.submicro;
  assert.equal(s.transitionState, "CURRENT");
  assert.deepEqual(v.ownerTransitions.innerRetraceEvents.map(e => [e.id, e.kind, e.innerWave]), [[r.proposal.eventId, "INNER_RETRACE", 2]]);
});

test("hard limit: a 10m close below 7315.50 -> INNER2_HARD_LIMIT_BROKEN (no proposal)", () => {
  const t = ms("2026-12-03T21:30:00Z");
  const bars = [...upTo(tape(INNER2.slice(0, 7)), ms("2026-12-03T21:00:00Z")), bar("2026-12-03T21:00:00Z", {o: 7330, h: 7331, l: 7310, c: 7312})];
  const r = view(t, bars).ownerNov29LowerDegree.submicro.innerRetrace;
  assert.deepEqual([r.status, r.hardLimit.brokenAt, r.proposal], ["INNER2_HARD_LIMIT_BROKEN", "2026-12-03T21:00:00.000Z", undefined]);
});

test("generic inner 4: retrace of inner 3, hard limit = inner-1 high (DIAGONAL card: the inner-2 low); owner inner-2 low gives inner-3 targets", () => {
  const card = view(OWNER, upTo(tape(INNER2), OWNER)).ownerNov29LowerDegree.submicro;
  const mk = (extra, structure) => ({...card, waveStructure: structure, innerOwnerAnchors: {...card.innerOwnerAnchors, ...extra}});
  const i2 = {price: 7370, dateAz: "2026-12-03", timeAz: "14:20", anchorId: "x2"}, i3 = {price: 7470, dateAz: "2026-12-03", timeAz: "17:00", anchorId: "x3"};
  const bars = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T18:00:00Z", 7432], ["2026-12-03T21:20:00Z", 7370], ["2026-12-04T00:00:00Z", 7470], ["2026-12-04T01:00:00Z", 7450]]);
  const now = ms("2026-12-04T01:30:00Z");
  // Before the inner-3 swing exists: the owner inner-2 low ends inner 2 and gives the inner-3 targets.
  const r2 = evaluateInnerRetraceV1({card: mk({inner2Low: i2}, "DIAGONAL"), bars10m: bars, evaluationTimeMs: ms("2026-12-03T22:30:00Z")});
  assert.deepEqual([r2.innerWave, r2.status, r2.nextTargets.levels.map(l => l.price), r2.nextTargets.levels[0].provisional], [2, "INNER2_COMPLETE_OWNER_MARKED", [7484, q(7370 + 114 * 1.618), 7598, q(7370 + 114 * 2.618)], false]);
  const diag = evaluateInnerRetraceV1({card: mk({inner2Low: i2, inner3High: i3}, "DIAGONAL"), bars10m: bars, evaluationTimeMs: now});
  assert.deepEqual([diag.innerWave, diag.measuredLeg.length, diag.levels.map(l => l.price), diag.hardLimit.price],
    [4, 100, [7470 - 23.5, q(7470 - 38.2), 7420, q(7470 - 61.8), q(7470 - 78.6)], 7370]);
  const plain = evaluateInnerRetraceV1({card: mk({inner2Low: i2, inner3High: i3}, undefined), bars10m: bars, evaluationTimeMs: now});
  assert.deepEqual([plain.innerWave, plain.hardLimit.price, plain.status.startsWith("INNER4_")], [4, 7432, true]);
});

test("alert: one Pushover per INNER2_COMPLETE_PROPOSED event through the A11 alert path; research wording", async () => {
  resetTransitionAlertsForTests();
  const t = ms("2026-12-04T00:00:00Z"), v = view(t, upTo(tape(INNER2), t));
  const sent = [], send = async m => { sent.push(m); return {ok: true}; };
  const statePath = path.join(tmp, "alerts.json"), env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "1"};
  const a = await dispatchTransitionAlertsV1({ownerTransitions: v.ownerTransitions, cards: v.ownerNov29LowerDegree, env, send, statePath, evaluationTimeMs: t, nowMs: t});
  assert.equal(a.sent.length, 1);
  assert.equal(sent[0].title, "Engine 22: Submicro W5 inner 2 complete proposed");
  assert.match(sent[0].message, /COMPLETE PROPOSED 7370\.00/);
  assert.match(sent[0].message, /Research only, not a trade signal\./);
  assert.doesNotMatch(sent[0].message, /\b(buy|sell)\b/i);
  resetTransitionAlertsForTests(); // memory cleared: the state file still dedupes
  const b = await dispatchTransitionAlertsV1({ownerTransitions: v.ownerTransitions, cards: v.ownerNov29LowerDegree, env, send, statePath, evaluationTimeMs: t + T, nowMs: t + T});
  assert.deepEqual([b.sent.length, b.skipped.map(x => x.reason), sent.length], [0, ["ALREADY_SENT"], 1]);
  const off = await dispatchTransitionAlertsV1({ownerTransitions: v.ownerTransitions, env: {}, send, evaluationTimeMs: t, nowMs: t});
  assert.deepEqual([off.enabled, sent.length], [false, 1]);
});

test("outputs: fibLevels.submicro.innerRetrace (zone confluence 3.00 rule), chart lines, Engine 6 permission byte-identical", () => {
  const t = ms("2026-12-04T00:00:00Z"), v = view(t, upTo(tape(INNER2), t));
  const snapshot = {ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: v},
      engine26LocationCandidate: {active: true, status: "ACTIVE", zoneId: "z", location: {lo: 7370, hi: 7382, mid: 7376}}}}};
  const r = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"});
  const f = r.fibLevels.submicro.innerRetrace;
  assert.deepEqual([f.innerWave, f.status, f.pivotSource, f.hardLimit.price, f.levels.map(l => l.price)], [2, "INNER2_COMPLETE_PROPOSED", "OWNER", 7315.5, [7405, 7388.5, 7375, 7361.5, 7342.5]]);
  const conf = r.engine26Zone.confluence.filter(c => c.map === "innerRetrace");
  assert.deepEqual(conf.map(c => [c.price, c.distanceToMidline, c.flag]), [[7375, 1, "HIGH_CONFLUENCE"]]);
  // Chart: one display-only line per level, plus the inner-3 targets.
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: v, symbol: "ES"}).degrees.submicro;
  assert.deepEqual(n.levelLines.filter(l => l.kind === "INNER_RETRACE").map(l => [l.price, l.label]), [[7405, "Inner 2 retrace 0.236"], [7388.5, "Inner 2 retrace 0.382"],
    [7375, "Inner 2 retrace 0.500"], [7361.5, "Inner 2 retrace 0.618"], [7342.5, "Inner 2 retrace 0.786"]]);
  assert.equal(n.levelLines.filter(l => l.kind === "INNER_TARGET").length, 4);
  for (const l of n.levelLines) assert.deepEqual([l.displayOnly, l.noExecution], [true, true]);
  // Engine 6: the same snapshot without the inner-retrace fields gives the same permission.
  const b = clone(v);
  delete b.ownerNov29LowerDegree.submicro.innerRetrace; delete b.ownerTransitions.innerRetraceChecks; delete b.ownerTransitions.innerRetraceEvents;
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  assert.deepEqual(buildEngine6AdvisoryContext({snapshot: snap(v)}), buildEngine6AdvisoryContext({snapshot: snap(b)}));
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: v, snapshot: snap(v)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: b, snapshot: snap(b)}, setup}));
});

test("M1: a deeper low after the proposed c moves the proposal: 7370 proposed, then 7350 and a turn up -> proposedLow 7350, targets from 7350, new event id + alert", async () => {
  const first = ir(ms("2026-12-04T00:00:00Z"));
  assert.deepEqual([first.status, first.proposal.proposedLow, first.proposal.lowerThanInnerC], ["INNER2_COMPLETE_PROPOSED", 7370, false]);
  const DEEPER = [...INNER2, ["2026-12-04T01:00:00Z", 7350], ["2026-12-04T01:40:00Z", 7372], ["2026-12-04T02:10:00Z", 7362], ["2026-12-04T02:40:00Z", 7380],
    ["2026-12-04T03:00:00Z", 7371], ["2026-12-04T03:40:00Z", 7390]];
  // While price is under the old c and before the turn up, no proposal at 7370 any more (the test measures from 7350).
  const mid = ir(ms("2026-12-04T01:20:00Z"), DEEPER);
  assert.notEqual(mid.proposal?.proposedLow, 7370);
  const t = ms("2026-12-04T04:00:00Z"), v = view(t, upTo(tape(DEEPER), t)), r = v.ownerNov29LowerDegree.submicro.innerRetrace;
  assert.equal(r.innerWave, 2);
  assert.deepEqual([r.status, r.proposal.proposedLow, r.proposal.innerC, r.proposal.lowerThanInnerC], ["INNER2_COMPLETE_PROPOSED", 7350, 7370, true]);
  assert.deepEqual(r.nextTargets.levels.map(l => l.price), [7464, q(7350 + 114 * 1.618), 7578, q(7350 + 114 * 2.618)]);
  assert.notEqual(r.proposal.eventId, first.proposal.eventId);
  assert.match(r.proposal.eventId, /@7350\.00@/);
  // The alert path sends a new Pushover for the new id (the old id stays sent once).
  resetTransitionAlertsForTests();
  const sent = [], send = async m => { sent.push(m); return {ok: true}; }, env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "1"};
  const statePath = path.join(tmp, "alerts-m1.json");
  const t0 = ms("2026-12-04T00:00:00Z"), v0 = view(t0, upTo(tape(INNER2), t0));
  await dispatchTransitionAlertsV1({ownerTransitions: v0.ownerTransitions, env, send, statePath, evaluationTimeMs: t0, nowMs: t0});
  await dispatchTransitionAlertsV1({ownerTransitions: v.ownerTransitions, env, send, statePath, evaluationTimeMs: t, nowMs: t});
  await dispatchTransitionAlertsV1({ownerTransitions: v.ownerTransitions, env, send, statePath, evaluationTimeMs: t + T, nowMs: t + T});
  assert.deepEqual(sent.map(m => /PROPOSED (\d+\.\d+)/.exec(m.message)[1]), ["7370.00", "7350.00"]);
});

test("L2/L3: pivot source on lines (AUTO tagged) and confluence; zoneTouched kept apart from zonePosition", () => {
  // AUTO (before the owner anchor): lines tagged (AUTO).
  const ta = ms("2026-12-03T19:20:30Z"), va = view(ta, upTo(tape(INNER2), ta), NO_I1);
  const la = buildEngine22WorkingWaveNodesV1({currentWavelength: va, symbol: "ES"}).degrees.submicro.levelLines.filter(l => l.kind === "INNER_RETRACE");
  assert.deepEqual([la[0].label, la[0].pivotSource], ["Inner 2 retrace 0.236 (AUTO)", "AUTO"]);
  const to = ms("2026-12-04T00:00:00Z"), vo = view(to, upTo(tape(INNER2), to));
  const lo = buildEngine22WorkingWaveNodesV1({currentWavelength: vo, symbol: "ES"}).degrees.submicro.levelLines.filter(l => l.kind.startsWith("INNER_"));
  for (const l of lo) { assert.equal(l.pivotSource, "OWNER"); assert.doesNotMatch(l.label, /\(AUTO\)/); }
  const snapshot = {ok: true, symbol: "ES", now: new Date(to).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: vo}, engine26LocationCandidate: {active: true, status: "ACTIVE", location: {lo: 7370, hi: 7382, mid: 7376}}}}};
  const rr = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: to + 60000, since: "2026-11-20T00:00:00Z"});
  assert.deepEqual(rr.engine26Zone.confluence.filter(c => c.map === "innerRetrace").map(c => [c.price, c.pivotSource]), [[7375, "OWNER"]]);
  // zonePosition from the latest closed close; zoneTouched = first low at or below 0.382.
  const pos = iso => ir(ms(iso));
  assert.deepEqual([pos("2026-12-03T19:40:00Z").zonePosition, pos("2026-12-03T19:40:00Z").zoneTouched], ["ABOVE_ZONE", null]);
  const inz = pos("2026-12-03T21:10:00Z");
  assert.deepEqual([inz.zonePosition, inz.status, inz.zoneTouched.level], ["IN_ZONE", "INNER2_RETRACE_ZONE_ACTIVE", 7388.5]);
  assert.match(inz.label, /zone touched; last close in the 0\.382-0\.618 zone/);
  const back = pos("2026-12-03T23:00:00Z");
  assert.deepEqual([back.zonePosition, Boolean(back.zoneTouched)], ["ABOVE_ZONE", true]);
  const below = ir(ms("2026-12-03T20:00:00Z"), [...BASE, ["2026-12-03T19:50:00Z", 7350]]);
  assert.deepEqual([below.zonePosition, below.status], ["BELOW_ZONE", "INNER2_RETRACE_ZONE_ACTIVE"]);
});
