// Engine 22 W5 UP (owner 2026-12-02 20:49 AZ; close-out 21:57 AZ): Submicro W4 COMPLETE at 7376.00 (17:00 AZ =
// 00:00Z, owner value; feed wick 7375.50 @ 16:50 AZ), W5 UP started. Engine 22 proposed it first (A18 "SUBMICRO W4 END PROPOSED 7375.50 — W5 UP").
// Anchor submicro-w4-low from 2026-12-03T03:49Z; W5 card, W5 kill rule, inner 1-2-3-4-5, nesting (proposal only).
// Synthetic bars only (no market data).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, FALLBACK_CARD_ANCHORS, w4LowRuleError} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {loadPreRecount} from "./fixtures/engine22PreRecount20261203.js";
import {buildOwnerNov29LowerDegreeResearchV1, W5_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1, validateTransitionRules} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {collectPublishedWorkingNodeEventsV1} from "../logic/engine22/history/collectPublishedWorkingNodeEventsV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {applyTransitionDecision} from "../scripts/engine22ApplyTransitionDecision.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-w5-"));
const writeTmp = (name, doc) => { const p = path.join(tmp, name); fs.writeFileSync(p, JSON.stringify(doc)); return p; };
const clone = x => JSON.parse(JSON.stringify(x));
// Owner degree recount 12/03 22:44Z: this file tests the earlier count, so it runs on the anchor file as it stood before the
// recount (fixture helper; the recount itself: engine22DegreeRecount20261203.test.js).
const PRE_DEGREE_RECOUNT = loadPreRecount(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE);
const fileDoc = PRE_DEGREE_RECOUNT.doc;
const LIVE = PRE_DEGREE_RECOUNT.anchors;
const DECIDED = ["decidedOn", "decidedAtUtc", "decisionSource", "rejectedTransitionId", "confirmedTransitionId", "resolution", "resultAnchorIds"];
const reopen = r => { r.state = "CURRENT"; for (const k of DECIDED) delete r[k]; };
// Pre-W5 file: no owner W4 low, no W5 kill rules, the W4 rules not replaced or decided (as on main before this PR).
const preDoc = () => {
  const d = clone(fileDoc);
  d.anchors = d.anchors.filter(a => a.cardRole !== "submicro.w4.low");
  d.policyDecisions = d.policyDecisions.filter(x => !["submicro-w4-complete-7376-w5-up", "submicro-w4-recount-7318-diagonal"].includes(x.id));
  d.transitionRules = d.transitionRules.filter(r => !r.id.startsWith("submicro-w5-"));
  for (const r of d.transitionRules) if (r.replacedFromUtc === "2026-12-03T03:49:00Z") { delete r.replacedFromUtc; delete r.replacedByRuleIds; }
  reopen(d.transitionRules.find(r => r.id === "submicro-w4-overlap-20261202"));
  return d;
};
const PRE = loadOwnerAnchors({filePath: writeTmp("pre.json", preDoc())});
// Pre-recount file (as at the 12/02 21:57 AZ close-out): 7376.00 still current, no 7318.00, no recount decisions.
const preRecountDoc = () => {
  const d = clone(fileDoc);
  d.anchors = d.anchors.filter(a => a.id !== "submicro-w4-low");
  const a = d.anchors.find(x => x.id === "submicro-w4-low-7376");
  a.status = "OWNER_APPROVED"; for (const k of ["supersededFromUtc", "supersededOn", "supersededBy", "supersededReason"]) delete a[k];
  d.policyDecisions = d.policyDecisions.filter(x => x.id !== "submicro-w4-recount-7318-diagonal");
  d.transitionRules = d.transitionRules.filter(r => r.id !== "submicro-w5-below-7315-50-20261203");
  reopen(d.transitionRules.find(r => r.id === "submicro-w4-overlap-20261202"));
  reopen(d.transitionRules.find(r => r.id === "submicro-w5-below-w4-low-20261203"));
  return d;
};
const PRE_RECOUNT = loadOwnerAnchors({filePath: writeTmp("pre-recount.json", preRecountDoc())});
const RECOUNT = Date.parse("2026-12-03T18:33:00Z");
const PUB = Date.parse("2026-12-03T03:49:00Z");
const T = 600000, q = v => Math.round(v / 0.25) * 0.25;
const ms = iso => Date.parse(iso);
const sec = iso => ms(iso) / 1000;
const bar = (iso, {o, h, l, c}) => ({time: sec(iso), open: o, high: h, low: l, close: c});
// Piecewise-linear synthetic path through pivots (10m bars; pivot = the bar that starts at that time).
function tape(pivots) {
  const [t0, p0] = pivots[0];
  const out = [{time: ms(t0) / 1000, open: p0 + 1.5, high: p0 + 2.5, low: p0, close: p0 + 2}];
  for (let i = 1; i < pivots.length; i++) {
    const a = ms(pivots[i - 1][0]), p = pivots[i - 1][1], b = ms(pivots[i][0]), v = pivots[i][1], n = (b - a) / T;
    for (let j = 1; j <= n; j++) {
      const x0 = q(p + (v - p) * (j - 1) / n), x1 = j === n ? v : q(p + (v - p) * j / n);
      out.push({time: (a + j * T) / 1000, open: x0, high: Math.max(x0, x1), low: Math.min(x0, x1), close: x1});
    }
  }
  return out;
}
// W5 inner 1-2-3-4-5 from the W4 low (synthetic; owner low 7376.00 @ 00:00Z): 1 = 7412.00, 2 = 7392.00, 3 = 7460.00, 4 = 7432.00, 5 = 7490.00.
const W5_PIVOTS = [
  ["2026-12-03T00:00:00Z", 7376.00], ["2026-12-03T01:30:00Z", 7412.00], ["2026-12-03T02:30:00Z", 7392.00],
  ["2026-12-03T05:00:00Z", 7460.00], ["2026-12-03T06:00:00Z", 7432.00], ["2026-12-03T08:00:00Z", 7490.00], ["2026-12-03T09:00:00Z", 7465.00],
];
const W5_TAPE = tape(W5_PIVOTS);
const upTo = (bars, t) => bars.filter(b => b.time * 1000 + T <= t);
const lower = (t, a = LIVE) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a});
const cw = (t, a = LIVE) => ({symbol: "ES", degrees: {}, currentPrice: 7400, ownerNov29LowerDegree: lower(t, a)});
const J = x => JSON.parse(JSON.stringify(x));
const touches = (t, bars, a = LIVE, price = 7400) => applyOwnerPriceTouchesV1({currentWavelength: cw(t, a), currentPrice: price, bars10m: bars, evaluationTimeMs: t});
const view = (t, bars, a = LIVE, storePath = null) => applyOwnerTransitionsV1({currentWavelength: touches(t, bars, a), bars10m: bars, evaluationTimeMs: t, ownerAnchors: a, storePath});
const nodes = (t, a = LIVE, wave = cw(t, a)) => buildEngine22WorkingWaveNodesV1({currentWavelength: wave, symbol: "ES"});

test("anchor: submicro.w4.low 7376.00 (owner close-out, 12/02 17:00 AZ, ESZ6, OWNER_APPROVED) from 03:49Z; fails closed", () => {
  assert.equal(LIVE.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(LIVE.errors, []);
  const a = LIVE.cardAnchorsAt(PUB)["submicro.w4.low"];
  assert.deepEqual([a.price, a.dateAz, a.timeAz, a.anchorId, a.correctionType], [7376, "2026-12-02", "17:00", "submicro-w4-low-7376", "EXPANDED_FLAT"]);
  // The 7376.00 slice is history after the owner recount (18:33Z), never rewritten: in force 03:49Z-18:33Z.
  const raw = fileDoc.anchors.find(x => x.id === "submicro-w4-low-7376");
  assert.deepEqual([raw.status, raw.sourceContract, raw.publishFromUtc, raw.supersededFromUtc, raw.supersededBy], ["SUPERSEDED", "ESZ6", "2026-12-03T03:49:00Z", "2026-12-03T18:33:00Z", "submicro-w4-low"]);
  assert.equal(LIVE.cardAnchorsAt(RECOUNT - 1)["submicro.w4.low"].price, 7376);
  // The feed wick 7375.50 @ 16:50 AZ is recorded in the source; the owner value is used.
  assert.match(raw.source, /feed wick printed 7375\.50 @ 16:50 AZ/);
  assert.deepEqual([raw.feedWick.price, raw.feedWick.timeAz, raw.loggedInSheet.map(x => x.row)], [7375.5, "16:50", [38, 37, 39]]); // row 38 close-out, row 37 the 20:49 call, row 39 records the supersede
  assert.equal(LIVE.cardAnchorsAt(PUB - 1)["submicro.w4.low"], undefined);
  assert.equal(loadOwnerAnchors({filePath: "/nonexistent/owner-anchors.json"}).cardAnchorsAt(Date.parse("2026-12-03T22:43:00Z"))["submicro.w4.low"].price, 7318);
  assert.equal(w4LowRuleError({low: 7376, bHigh: 7438.25, w1High: 7340.5}), null);
  assert.equal(w4LowRuleError({low: 7440, bHigh: 7438.25, w1High: 7340.5}), "W4_LOW_NOT_BELOW_B_HIGH");
  assert.equal(w4LowRuleError({low: 7340.5, bHigh: 7438.25, w1High: 7340.5}), "W4_LOW_BREACHES_W1_HIGH");
  const role = d => d.anchors.find(x => x.cardRole === "submicro.w4.low");
  for (const [name, edit, err] of [
    ["aboveB", d => { role(d).price = 7438.25; }, "W4_LOW_NOT_BELOW_B_HIGH:submicro.w4.low"],
    ["overlap", d => { role(d).price = 7340.25; }, "W4_LOW_BREACHES_W1_HIGH:submicro.w4.low"],
    ["atW1High", d => { role(d).price = 7340.5; }, "W4_LOW_BREACHES_W1_HIGH:submicro.w4.low"],
    ["beforeB", d => { role(d).timeAz = "06:00"; }, "W4_LOW_NOT_AFTER_B_HIGH:submicro.w4.low"],
    ["early", d => { role(d).publishFromUtc = "2026-12-02T23:00:00Z"; }, "PUBLISH_FROM_BEFORE_W4_LOW_END:submicro.w4.low"],
    ["contract", d => { role(d).sourceContract = "ES"; }, null],
  ]) {
    const d = clone(fileDoc); edit(d);
    const l = loadOwnerAnchors({filePath: writeTmp(`bad-${name}.json`, d)});
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, name);
    if (err) assert.ok(l.errors.includes(err), `${name}: ${l.errors}`);
    // The fallback carries the same owner values: the cards do not change.
    for (const t of [PUB - 1, PUB, PUB + 3600000]) assert.deepEqual(J(lower(t, l)).submicro, J(lower(t)).submicro, `${name}@${t}`);
  }
  // Without its B high in force the W4 low is inactive for that degree only (no file error).
  const noB = clone(fileDoc); noB.anchors = noB.anchors.filter(x => x.id !== "submicro-w4-b-high");
  const lb = loadOwnerAnchors({filePath: writeTmp("noB.json", noB)});
  assert.deepEqual([lb.source, lb.cardAnchorsAt(PUB)["submicro.w4.low"]], [ANCHOR_SOURCE_FILE, undefined]);
  assert.deepEqual(validateTransitionRules(fileDoc.transitionRules).errors, []);
});

test("point in time: before 03:49Z cards, touches, transitions, nodes and wave-read inputs are byte-identical to the pre-W5 file", () => {
  for (const iso of ["2026-12-02T17:30:00Z", "2026-12-02T23:59:00Z", "2026-12-03T01:00:00Z", "2026-12-03T03:48:59Z"]) {
    const t = ms(iso), bars = upTo(W5_TAPE, t);
    assert.deepEqual(J(lower(t)), J(lower(t, PRE)), iso);
    const a = view(t, bars), b = view(t, bars, PRE);
    assert.deepEqual(J(a), J(b), `view ${iso}`);
    assert.deepEqual(J(nodes(t, LIVE, a)), J(nodes(t, PRE, b)), `nodes ${iso}`);
    const snap = c => ({ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: []}},
      strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
    const r = x => buildWaveReadInputsResponse(extractWaveReadState({snapshot: snap(x), ownerAnchors: LIVE}), {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"});
    assert.deepEqual(J(r(a)).fibLevels, J(r(b)).fibLevels, `inputs ${iso}`);
    assert.equal(a.ownerNov29LowerDegree.submicro.stage, "W4_DOWN_DEVELOPING");
  }
});

test("card from 03:49Z: W5 UP headline, W4 expanded flat as history (C 1.30 x A), W5 fibs from 7376.00, clusters, minimum, cap 7580.75", () => {
  const s = lower(PUB).submicro;
  assert.equal(s.stage, W5_STAGE);
  assert.equal(s.headline, "SUBMICRO W5 UP — W4 COMPLETE AT 7376.00 (OWNER 12/02)");
  assert.deepEqual([s.activeWave, s.direction, s.parentLabel, s.w4Low.price, s.w4Low.timeAz, s.w4CompletionConfirmed], ["W5", "UP", "Micro W3", 7376, "17:00", true]);
  assert.deepEqual(s.w4, {pattern: "EXPANDED_FLAT", collapsed: true, a: {start: 7428.25, end: 7380.5, length: 47.75},
    b: {price: 7438.25, percentOfA: 121, priceToConfirm: true, ownerSaidPrice: 7439}, c: {start: 7438.25, end: 7376, length: 62.25, ratioOfA: 1.3},
    label: "W4 expanded flat (history): A 7428.25 -> 7380.50, B 7438.25, C -> 7376.00 (1.30 x A)"});
  assert.deepEqual([s.w4History.collapsed, s.w4History.stage, s.w4History.w4BHigh.price], [true, "W4_DOWN_DEVELOPING", 7438.25]);
  // W5 fibs from 7376.00 (owner close-out): x W3 204.75, x W1 335.25, x (7005.25 -> 7428.25 = 423); Math.round(v / 0.25) * 0.25.
  assert.deepEqual(s.levels.map(l => [l.key, l.basis, l.ratio, l.price, l.status]), [
    ["w3e0382", "W3", 0.382, 7454.25, "WATCH"], ["w3e0500", "W3", 0.5, 7478.5, "WATCH"], ["w3e0618", "W3", 0.618, 7502.5, "WATCH"],
    ["w1e0382", "W1", 0.382, 7504, "WATCH"], ["w3e0786", "W3", 0.786, 7537, "WATCH"], ["w13e0382", "W1_START_TO_W3_HIGH", 0.382, 7537.5, "WATCH"],
    ["w1e0500", "W1", 0.5, 7543.75, "WATCH"]]);
  for (const l of s.levels) assert.equal(l.price, q(7376 + l.ratio * {W3: 204.75, W1: 335.25, W1_START_TO_W3_HIGH: 7428.25 - 7005.25}[l.basis]), l.key);
  assert.equal(s.levels.find(l => l.key === "w3e0786").fibEngineRatio, false); // 0.786 is not in the engine's extension table: same formula
  assert.deepEqual(s.targetClusters.map(c => [c.prices, c.label]), [[[7502.5, 7504], "W5 target cluster 7502.50 / 7504.00"], [[7537, 7537.5], "W5 target cluster 7537.00 / 7537.50"]]);
  assert.deepEqual([s.minimum.above, s.minimum.status, s.truncationFlag.active], [7428.25, "NOT_CLEARED", true]);
  assert.deepEqual([s.cap.below, s.cap.rule, s.w5MaxLength], [7580.75, "W5_SHORTER_THAN_W3", 204.75]);
  assert.equal(s.cap.below, 7376 + 204.75);
  assert.deepEqual([s.killRule.rule, s.killRule.alternate, s.hardFloor.price, s.structuralReference], ["10m close below 7376.00", "W4 still extending (C deeper), floor 7340.50", 7340.5, 7376]);
  assert.match(s.nesting.label, /When SUBMICRO W5 completes, Micro W3 is complete: proposed to the owner only, never auto-confirmed/);
  assert.deepEqual([s.completionConfirmed, s.noExecution, s.noPermissionCreated], [false, true, true]);
  // Micro unchanged.
  assert.deepEqual(J(lower(PUB).micro), J(lower(PUB, PRE).micro));
});

test("touches: W5 targets on CLOSED 10m highs after the W4-low bar (no live quote); W3 high cleared; cap reached flagged", () => {
  const t = ms("2026-12-03T05:10:00Z");
  const s = touches(t, upTo(W5_TAPE, t), LIVE, 7600).ownerNov29LowerDegree.submicro; // live quote 7600 never touches
  // Only 0.382 x W3 7454.25 is reached by a closed 10m high (the path tops 7460.00 in the 05:00 bar).
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  const first = W5_TAPE.find(b => b.high >= 7454.25);
  assert.deepEqual([s.levels[0].touchedAt, s.levels[0].touchEvidenceType], [new Date(first.time * 1000).toISOString(), "ES_10M_COMPLETED_OHLC"]);
  assert.equal(s.minimum.status, "CLEARED");
  assert.equal(s.truncationFlag.active, false);
  assert.ok(Date.parse(s.minimum.clearedBy.barStartUtc) < ms("2026-12-03T05:00:00Z"));
  assert.equal(s.cap.status, "OK");
  // Before the high clears 7428.25: possible truncation stays flagged.
  const e = touches(ms("2026-12-03T03:00:00Z"), upTo(W5_TAPE, ms("2026-12-03T03:00:00Z"))).ownerNov29LowerDegree?.submicro;
  assert.equal(e.stage, "W4_DOWN_DEVELOPING"); // before publish: still the W4 card
  const s2 = touches(PUB + 60000, upTo(W5_TAPE, PUB + 60000)).ownerNov29LowerDegree.submicro;
  assert.deepEqual([s2.minimum.status, s2.truncationFlag.active], ["NOT_CLEARED", true]);
  const up = [...upTo(W5_TAPE, t), bar("2026-12-03T05:10:00Z", {o: 7460, h: 7504, l: 7459, c: 7500}), bar("2026-12-03T05:20:00Z", {o: 7500, h: 7581, l: 7499, c: 7570})];
  const s3 = touches(ms("2026-12-03T05:40:00Z"), up).ownerNov29LowerDegree.submicro;
  assert.deepEqual(s3.levels.slice(1).map(l => [l.price, l.status, l.touchedAt]), [[7478.5, "TOUCHED", "2026-12-03T05:10:00.000Z"], [7502.5, "TOUCHED", "2026-12-03T05:10:00.000Z"],
    [7504, "TOUCHED", "2026-12-03T05:10:00.000Z"], [7537, "TOUCHED", "2026-12-03T05:20:00.000Z"], [7537.5, "TOUCHED", "2026-12-03T05:20:00.000Z"], [7543.75, "TOUCHED", "2026-12-03T05:20:00.000Z"]]);
  assert.equal(s3.cap.status, "REACHED_COUNT_RULE_BROKEN_OWNER_RECOUNTS");
  // The W4 history keeps its touches (same store ids as the W4 card).
  assert.equal(s3.w4History.stage, "W4_DOWN_DEVELOPING");
});

test("rules: W5 kill rule armed from publish (10m close below 7376.00 -> W4 still extending, floor 7340.50); W4 rules superseded", () => {
  const t = ms("2026-12-03T04:30:00Z"), bars = upTo(W5_TAPE, t);
  const s = view(t, bars).ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.stage, s.transitionState, s.watchLabel], [W5_STAGE, "CURRENT", "KILL RULE ARMED"]);
  assert.deepEqual(s.armedRules.map(r => [r.ruleId, r.rule, r.alternateLabel]), [
    ["submicro-w5-below-w4-low-20261203", "10m close below 7376.00", "W4 still extending (C deeper); floor 7340.50"]]);
  // A close below 7376.00 after publish: alternate proposed, owner confirms (never auto-confirmed).
  const dn = [...bars, bar("2026-12-03T04:30:00Z", {o: 7380, h: 7381, l: 7330, c: 7335})];
  const v = view(ms("2026-12-03T04:40:00Z"), dn);
  const p = v.ownerNov29LowerDegree.submicro;
  assert.deepEqual([p.transitionState, p.proposedAlternate.alternateType, p.proposedAlternate.stage, p.proposedAlternate.structuralReference, p.transitionId],
    ["PROPOSED_PENDING_OWNER", "W4_EXTENDING", "W4_EXTENDING_PROPOSED_PENDING_OWNER", 7340.5, "submicro-w5-below-w4-low-20261203@2026-12-03T04:30:00.000Z"]);
  assert.deepEqual(p.proposedAlternate.levels.map(l => l.price), [7361, 7342.75]);
  // The close is also below 7340.50, but the overlap rule no longer watches the W5 count: one proposal only.
  assert.deepEqual(v.ownerTransitions.transitions.map(x => x.ruleId), ["submicro-w5-below-w4-low-20261203"]);
  // A close below 7376.00 BEFORE publish never counts for the W5 rule.
  const early = [...upTo(W5_TAPE, ms("2026-12-03T03:30:00Z")), bar("2026-12-03T03:30:00Z", {o: 7380, h: 7381, l: 7370, c: 7372})];
  assert.equal(view(ms("2026-12-03T04:00:00Z"), early).ownerNov29LowerDegree.submicro.transitionState, "CURRENT");
});

test("history: the 7376.00 kill fired on the 02:50 AZ close 7361.25 (W4 still extending proposed); owner recount record, point in time", () => {
  const killBar = bar("2026-12-03T09:50:00Z", {o: 7368, h: 7369, l: 7359, c: 7361.25});
  const t = ms("2026-12-03T10:10:00Z"), bars = [...upTo(W5_TAPE, ms("2026-12-03T09:50:00Z")), killBar];
  const p = view(t, bars).ownerNov29LowerDegree.submicro;
  assert.deepEqual([p.headline, p.transitionState, p.proposedAlternate.alternateType, p.transitionId],
    ["SUBMICRO W5 UP — W4 COMPLETE AT 7376.00 (OWNER 12/02)", "PROPOSED_PENDING_OWNER", "W4_EXTENDING", "submicro-w5-below-w4-low-20261203@2026-12-03T09:50:00.000Z"]);
  // Until the recount, the file view equals the close-out file (the recount never shows early).
  for (const iso of ["2026-12-03T03:49:00Z", "2026-12-03T10:10:00Z", "2026-12-03T18:32:59Z"]) {
    const x = ms(iso), b = bars.filter(y => y.time * 1000 + T <= x);
    assert.deepEqual(J(view(x, b)), J(view(x, b, PRE_RECOUNT)), iso);
    assert.deepEqual(J(nodes(x, LIVE, view(x, b))), J(nodes(x, PRE_RECOUNT, view(x, b, PRE_RECOUNT))), `nodes ${iso}`);
  }
  // The owner decisions are recorded, not dropped: kill confirmed (C extended), overlap proposal resolved (diagonal accepted).
  const R = Object.fromEntries(fileDoc.transitionRules.map(r => [r.id, r]));
  assert.deepEqual([R["submicro-w5-below-w4-low-20261203"].state, R["submicro-w5-below-w4-low-20261203"].confirmedTransitionId, R["submicro-w5-below-w4-low-20261203"].decidedAtUtc],
    ["CONFIRMED", "submicro-w5-below-w4-low-20261203@2026-12-03T09:50:00.000Z", "2026-12-03T18:33:00Z"]);
  const ov = R["submicro-w4-overlap-20261202"];
  assert.deepEqual([ov.state, ov.resolution, ov.rejectedTransitionId, ov.decidedAtUtc], ["REJECTED", "DIAGONAL_ACCEPTED_BY_OWNER", "submicro-w4-overlap-20261202@2026-12-03T12:00:00.000Z", "2026-12-03T18:33:00Z"]);
  assert.deepEqual(validateTransitionRules(fileDoc.transitionRules).errors, []);
});

test("recount from 18:33Z: W4 low 7318.00 (05:15 AZ) DIAGONAL, C 2.52 x A, W5 fibs from 7318, cap 7522.75, W3 high cleared, kill 7315.50 (no floor)", () => {
  const a = LIVE.cardAnchorsAt(RECOUNT)["submicro.w4.low"];
  assert.deepEqual([a.price, a.dateAz, a.timeAz, a.anchorId, a.waveStructure], [7318, "2026-12-03", "05:15", "submicro-w4-low", "DIAGONAL"]);
  const raw = fileDoc.anchors.find(x => x.id === "submicro-w4-low");
  assert.deepEqual([raw.status, raw.publishFromUtc, raw.loggedInSheet.map(x => x.row)], ["OWNER_APPROVED", "2026-12-03T18:33:00Z", [39]]);
  assert.match(raw.source, /10m low 7317\.75 @ 05:10 AZ; lowest wick 7315\.50 @ 05:50 AZ/);
  // Diagonal: W4 may overlap W1 but stays above the W2 low; without the owner label the overlap still fails closed.
  assert.equal(w4LowRuleError({low: 7318, bHigh: 7438.25, w1High: 7340.5, w2Low: 7223.5, waveStructure: "DIAGONAL"}), null);
  assert.equal(w4LowRuleError({low: 7318, bHigh: 7438.25, w1High: 7340.5}), "W4_LOW_BREACHES_W1_HIGH");
  assert.equal(w4LowRuleError({low: 7220, bHigh: 7438.25, w1High: 7340.5, w2Low: 7223.5, waveStructure: "DIAGONAL"}), "DIAGONAL_W4_LOW_NOT_ABOVE_W2_LOW");
  for (const [name, edit, err] of [
    ["noDiagonal", d => { delete d.anchors.find(x => x.id === "submicro-w4-low").waveStructure; }, "W4_LOW_BREACHES_W1_HIGH:submicro.w4.low"],
    ["belowW2", d => { d.anchors.find(x => x.id === "submicro-w4-low").price = 7220; }, "DIAGONAL_W4_LOW_NOT_ABOVE_W2_LOW:submicro.w4.low"],
    ["badStructure", d => { d.anchors.find(x => x.id === "submicro-w4-low").waveStructure = "TRIANGLE"; }, "WAVE_STRUCTURE_INVALID:submicro.w4.low"],
  ]) {
    const d = clone(fileDoc); edit(d);
    const l = loadOwnerAnchors({filePath: writeTmp(`rc-${name}.json`, d)});
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(l.errors.includes(err), `${name}: ${l.errors}`);
    assert.deepEqual(J(lower(RECOUNT, l)).submicro, J(lower(RECOUNT)).submicro, name);
  }
  const s = lower(RECOUNT).submicro;
  assert.equal(s.headline, "SUBMICRO W5 UP — W4 COMPLETE AT 7318.00 (OWNER 12/03) — DIAGONAL");
  assert.deepEqual([s.stage, s.waveStructure, s.w4Low.price, s.w4.c.length, s.w4.c.ratioOfA], [W5_STAGE, "DIAGONAL", 7318, 120.25, 2.52]);
  assert.equal(s.w4.label, "W4 expanded flat (history): A 7428.25 -> 7380.50, B 7438.25, C -> 7318.00 (2.52 x A)");
  assert.deepEqual(s.levels.map(l => [l.key, l.price]), [["w3e0382", 7396.25], ["w3e0500", 7420.5], ["w3e0618", 7444.5], ["w1e0382", 7446],
    ["w3e0786", 7479], ["w13e0382", 7479.5], ["w1e0500", 7485.75]]);
  for (const l of s.levels) assert.equal(l.price, q(7318 + l.ratio * {W3: 204.75, W1: 335.25, W1_START_TO_W3_HIGH: 423}[l.basis]), l.key);
  // 0.5 x W1 = 7318 + 167.625 = 7485.625 -> Math.round(29942.5) * 0.25 = 7485.75 (the owner message said 7485.50).
  assert.deepEqual(s.targetClusters.map(c => c.prices), [[7444.5, 7446], [7479, 7479.5]]);
  assert.deepEqual([s.cap.below, s.minimum.status, s.minimum.clearedBy.high, s.minimum.clearedBy.close, s.truncationFlag.active], [7522.75, "CLEARED", 7432.25, 7429, false]);
  assert.deepEqual([s.killRule.rule, s.killRule.alternate, s.hardFloor, s.structuralReference], ["10m close below 7315.50", "C still extending: no floor, owner recounts", null, 7315.5]);
  // Earlier slices unchanged by the recount.
  assert.deepEqual(J(lower(RECOUNT - 1)), J(lower(RECOUNT - 1, PRE_RECOUNT)));
});

test("recount rules: only the 7315.50 kill is armed (W1-overlap rule does not apply); a close below proposes C still extending, no floor; W3 high stays cleared", () => {
  const recTape = tape([["2026-12-03T12:10:00Z", 7318.00], ["2026-12-03T12:50:00Z", 7316.00], ["2026-12-03T17:40:00Z", 7432.25], ["2026-12-03T18:30:00Z", 7400.00]]);
  const t = ms("2026-12-03T18:50:00Z"), bars = upTo(recTape, t);
  const v = view(t, bars), s = v.ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.transitionState, s.watchLabel, s.armedRules.map(r => [r.ruleId, r.rule])], ["CURRENT", "KILL RULE ARMED",
    [["submicro-w5-below-7315-50-20261203", "10m close below 7315.50"]]]);
  assert.deepEqual([s.minimum.status, s.truncationFlag.active], ["CLEARED", false]);
  // A close below 7340.50 (W1 high) no longer matters; a close below 7315.50 does.
  const dn = [...bars, bar("2026-12-03T18:50:00Z", {o: 7330, h: 7331, l: 7310, c: 7312})];
  const p = view(ms("2026-12-03T19:00:00Z"), dn).ownerNov29LowerDegree.submicro;
  assert.deepEqual([p.transitionState, p.proposedAlternate.alternateType, p.proposedAlternate.hardFloor, p.proposedAlternate.noFloor, p.proposedAlternate.alternateLabel],
    ["PROPOSED_PENDING_OWNER", "W4_EXTENDING", null, true, "C still extending below 7315.50: no floor, owner recounts"]);
  const mid = view(ms("2026-12-03T19:00:00Z"), [...bars, bar("2026-12-03T18:50:00Z", {o: 7400, h: 7401, l: 7330, c: 7335})]).ownerNov29LowerDegree.submicro;
  assert.equal(mid.transitionState, "CURRENT");
  // Inner waves: the 7316.00 wick (above the 7315.50 kill line) does not break the W5 start; a wick below 7315.50 does.
  assert.deepEqual([s.innerWaves.innerCountValid, s.innerWaves.breachPrice, s.innerWaves.start.price], [true, 7315.5, 7318]);
  const brk = view(t, upTo(tape([["2026-12-03T12:10:00Z", 7318.00], ["2026-12-03T12:50:00Z", 7315.00], ["2026-12-03T17:40:00Z", 7432.25], ["2026-12-03T18:30:00Z", 7400.00]]), t)).ownerNov29LowerDegree.submicro;
  assert.deepEqual([brk.innerWaves.innerCountValid, brk.innerWaves.innerCountInvalidReasons[0].code], [false, "INNER_WAVE_BELOW_W5_START"]);
  // Chart: W4 Low 7318.00 (05:15 AZ) node; lines without a hard floor (diagonal).
  const n = nodes(t, LIVE, v).degrees.submicro;
  assert.deepEqual(n.nodes.at(-1).label === "W4 Low" && [n.nodes.at(-1).price, n.nodes.at(-1).ownerArizonaTime, n.nodes.at(-1).marketAtUtc], [7318, "2026-12-03 05:15 AZ", "2026-12-03T12:15:00.000Z"]);
  assert.deepEqual(n.levelLines.filter(l => l.kind !== "W5_TARGET").map(l => [l.kind, l.price, l.status]),
    [["TRUNCATION_LINE", 7428.25, "TOUCHED"], ["CAP", 7522.75, "WATCH"], ["INVALIDATION", 7315.5, "WATCH"]]);
  for (const x of n.nodes) assert.deepEqual([x.waveCompletionConfirmed, x.lifecycle], [false, "DEVELOPING"]);
  // wave-read inputs: every engine reads the W5 fibs from 7318 in fibLevels.
  const snapshot = {ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: v}}}};
  const f = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"}).fibLevels.submicro;
  assert.deepEqual([f.headline, f.w4Low.price, f.cap.below, f.killRule.price, f.minimum.status, f.hardFloor], ["SUBMICRO W5 UP — W4 COMPLETE AT 7318.00 (OWNER 12/03) — DIAGONAL", 7318, 7522.75, 7315.5, "CLEARED", null]);
  assert.deepEqual(f.levels.map(l => l.price), [7396.25, 7420.5, 7444.5, 7446, 7479, 7479.5, 7485.75]);
  // Engine 6 permission byte-identical (vs the file without any owner W4 low).
  const b = view(t, bars, PRE);
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: v, snapshot: snap(v)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: b, snapshot: snap(b)}, setup}));
});

test("owner confirm of the 7315.50 kill ends the 7318.00 slice at the decision; earlier views unchanged", () => {
  const id = "submicro-w5-below-7315-50-20261203@2026-12-03T18:50:00.000Z", at = ms("2026-12-03T19:30:00Z");
  const r = applyTransitionDecision(fileDoc, {transitionId: id, decision: "confirm", decidedAtMs: at, issueNumber: 1});
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const a = r.doc.anchors.find(x => x.id === "submicro-w4-low");
  assert.deepEqual([a.status, a.supersededFromUtc], ["SUPERSEDED", "2026-12-03T19:30:00.000Z"]);
  const l = loadOwnerAnchors({filePath: writeTmp("confirmed.json", r.doc)});
  assert.deepEqual(l.errors, []);
  assert.equal(lower(at, l).submicro.stage, "W4_DOWN_DEVELOPING");
  assert.deepEqual(J(lower(at - 1, l)), J(lower(at - 1)));
});

test("W5 subdivides: inner 1-2-3-4-5 from closed 10m bars; W5 end proposed to the owner only (Micro W3 complete), never auto-confirmed", () => {
  const mid = view(ms("2026-12-03T05:30:00Z"), upTo(W5_TAPE, ms("2026-12-03T05:30:00Z"))).ownerNov29LowerDegree.submicro;
  assert.deepEqual([mid.innerWaves.status, mid.innerWaves.activeInnerWave, mid.innerWaves.minSwing, mid.innerWaves.coverage], ["DEVELOPING", 3, 11.5, "FULL"]);
  // Inner 3 topped at 7460.00 but has not reversed by 0.382 x its length yet: still developing (no early call).
  assert.deepEqual(mid.innerWaves.waves.slice(0, 3).map(w => [w.wave, w.price, w.confirmed]), [[1, 7412, true], [2, 7392, true], [3, 7460, false]]);
  assert.equal(mid.w5End.status, "NOT_MET");
  const t = ms("2026-12-03T09:20:00Z");
  const v = view(t, upTo(W5_TAPE, t)), s = v.ownerNov29LowerDegree.submicro;
  assert.deepEqual(s.innerWaves.waves.map(w => [w.wave, w.price, w.length, w.confirmed]), [
    [1, 7412, 36, true], [2, 7392, 20, true], [3, 7460, 68, true], [4, 7432, 28, true], [5, 7490, 58, true]]);
  assert.deepEqual([s.innerWaves.status, s.innerWaves.innerCountValid, s.innerWaves.flags], ["COMPLETE_PENDING_OWNER", true, []]);
  assert.equal(s.w5End.status, "PROPOSED_NEEDS_OWNER_CONFIRM");
  assert.equal(s.w5End.label, "SUBMICRO W5 END PROPOSED 7490.00 — MICRO W3 COMPLETE PROPOSED (needs owner confirm)");
  assert.equal(s.w5End.truncation, false);
  // Proposal only: no transition state, nothing confirmed.
  assert.deepEqual([s.transitionState, v.ownerNov29LowerDegree.micro.transitionState, v.ownerTransitions.impulseEndChecks.submicro.status],
    ["CURRENT", "CURRENT", "PROPOSED_NEEDS_OWNER_CONFIRM"]);
  // Inner 4 into inner 1 territory is flagged (possible ending diagonal), not invalid; a wick below the W5 start is invalid.
  const diag = tape([...W5_PIVOTS.slice(0, 4), ["2026-12-03T06:00:00Z", 7408.00], ["2026-12-03T08:00:00Z", 7470.00], ["2026-12-03T09:00:00Z", 7448.00]]);
  const d = view(t, upTo(diag, t)).ownerNov29LowerDegree.submicro;
  assert.deepEqual([d.innerWaves.innerCountValid, d.innerWaves.flags.map(f => f.code)], [true, ["INNER_W4_OVERLAPS_INNER_W1"]]);
  const brk = tape([W5_PIVOTS[0], W5_PIVOTS[1], ["2026-12-03T02:30:00Z", 7374.00], ["2026-12-03T04:00:00Z", 7400.00]]);
  const b = view(ms("2026-12-03T04:10:00Z"), upTo(brk, ms("2026-12-03T04:10:00Z"))).ownerNov29LowerDegree.submicro;
  assert.deepEqual([b.innerWaves.status, b.innerWaves.innerCountInvalidReasons[0].code, b.w5End.status], ["INNER_COUNT_INVALID", "INNER_WAVE_BELOW_W5_START", "BLOCKED"]);
});

test("nesting: an owner-marked Submicro W5 end raises 'Micro W3 complete' as PROPOSED_PENDING_OWNER only", () => {
  const d = clone(fileDoc);
  d.anchors.push({id: "submicro-w5-end-synthetic", degree: "submicro", wave: "W5 end (synthetic)", cardRole: "submicro.w5.end", price: 7490,
    dateAz: "2026-12-03", timeAz: "01:00", basis: "UNVERIFIED", sourceContract: "ESZ6", source: "synthetic", sourceId: "SYNTHETIC_W5_END",
    decisionDate: "2026-12-03", status: "OWNER_APPROVED", publishFromUtc: "2026-12-03T09:30:00Z", parentDegree: "micro", parentWave: "W3",
    parentWaveStart: {price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30"}, direction: "UP"});
  const l = loadOwnerAnchors({filePath: writeTmp("w5end.json", d)});
  assert.deepEqual(l.errors, []);
  const t = ms("2026-12-03T09:40:00Z");
  const v = view(t, upTo(W5_TAPE, t), l), m = v.ownerNov29LowerDegree.micro;
  assert.deepEqual([m.transitionState, m.proposedAlternate.kind, m.proposedAlternate.alternateLabel, m.proposedAlternate.ownerConfirmRequired],
    ["PROPOSED_PENDING_OWNER", "NESTING", "Micro W3 complete at 7490.00; Micro W4 next", true]);
  assert.notEqual(m.transitionState, "CONFIRMED");
});

test("outputs: wave-read inputs, chart nodes (W4 Low 7376.00 + W5 lines, journal contract), Engine 6 permission byte-identical", () => {
  const t = ms("2026-12-03T05:10:00Z"), bars = upTo(W5_TAPE, t);
  const a = view(t, bars), b = view(t, bars, PRE);
  const snapshot = {ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: a}}}};
  const r = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"});
  const f = r.fibLevels.submicro;
  assert.deepEqual([f.stage, f.headline, f.w4Low.price, f.minimum.status, f.cap.below, f.killRule.price], [W5_STAGE, "SUBMICRO W5 UP — W4 COMPLETE AT 7376.00 (OWNER 12/02)", 7376, "CLEARED", 7580.75, 7376]);
  // Every engine reads the W5 fibs in fibLevels.submicro.levels.
  assert.deepEqual(f.levels.map(l => [l.price, l.basis]), [[7454.25, "W3"], [7478.5, "W3"], [7502.5, "W3"], [7504, "W1"], [7537, "W3"], [7537.5, "W1_START_TO_W3_HIGH"], [7543.75, "W1"]]);
  assert.deepEqual([f.w4History.c.ratioOfA, f.targetClusters[0].prices, f.innerWaves.activeInnerWave, f.w5End.status], [1.3, [7502.5, 7504], 3, "NOT_MET"]);
  // Owner 12/02 (Q3): 11.5 stays the engine default, labelled as such.
  assert.deepEqual([f.innerWaves.minSwing, f.innerWaves.minSwingNote], [11.5, "engine choice, not owner-confirmed"]);
  // Chart nodes: W4 (a) Low, W4 (b) High and W4 Low under the W5 model; W5 lines display only.
  const p = nodes(t, LIVE, a), s = p.degrees.submicro;
  assert.deepEqual(s.nodes.map(n => [n.label, n.price, n.ownerArizonaTime]), [
    ["W1 Low", 7005.25, "2026-11-25 09:30 AZ"], ["W1 High", 7340.5, "2026-11-27 01:50 AZ"], ["W2 Low", 7223.5, "2026-11-27 08:00 AZ"],
    ["W3 High", 7428.25, "2026-12-01 13:45 AZ"], ["W4 (a) Low", 7380.5, "2026-12-02 00:10 AZ"], ["W4 (b) High (owner said 7439)", 7438.25, "2026-12-02 06:30 AZ"],
    ["W4 Low", 7376, "2026-12-02 17:00 AZ"]]);
  assert.equal(s.nodes.at(-1).marketAtUtc, "2026-12-03T00:00:00.000Z");
  for (const n of s.nodes) assert.deepEqual([n.waveCompletionConfirmed, n.lifecycle, n.approvalStatus, n.noExecution], [false, "DEVELOPING", "RESEARCH", true]);
  assert.ok(s.models.some(m => m.modelVersion.endsWith(".w5Up")));
  assert.equal(s.levelLinesLabel, "W5 up — targets");
  assert.deepEqual(s.levelLines.map(l => [l.kind, l.price, l.status]), [["W5_TARGET", 7454.25, "TOUCHED"], ["W5_TARGET", 7478.5, "WATCH"], ["W5_TARGET", 7502.5, "WATCH"],
    ["W5_TARGET", 7504, "WATCH"], ["W5_TARGET", 7537, "WATCH"], ["W5_TARGET", 7537.5, "WATCH"], ["W5_TARGET", 7543.75, "WATCH"],
    ["TRUNCATION_LINE", 7428.25, "TOUCHED"], ["CAP", 7580.75, "WATCH"], ["INVALIDATION", 7376, "WATCH"], ["HARD_FLOOR", 7340.5, "WATCH"]]);
  for (const l of s.levelLines) assert.deepEqual([l.displayOnly, l.noExecution], [true, true]);
  const events = collectPublishedWorkingNodeEventsV1({directory: fs.mkdtempSync(path.join(tmp, "j-")), packet: p, publishedAt: new Date(t).toISOString()});
  assert.ok(events.some(e => /W4 Low/.test(e.label) && e.price === 7376));
  for (const d of ["primary", "intermediate", "minor", "minute", "subminute", "micro"]) assert.deepEqual(J(p.degrees[d]), J(nodes(t, PRE, b).degrees[d]), d);
  // Engine 6: advisory carries the W5 stage (context only); permission byte-identical.
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  assert.equal(buildEngine6AdvisoryContext({snapshot: snap(a)}).wave.ownerLowerDegreeTransition.submicro.stage, W5_STAGE);
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: a, snapshot: snap(a)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: a, snapshot: snap(a)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: b, snapshot: snap(b)}, setup}));
});

test("Sheet: row 39 records the 7376.00 supersede only when OWNER_APPROVED, naming one of its own logged rows, as recordsStatus (Sentinel M1)", async () => {
  const {planSheetSync} = await import("../scripts/engine22SheetRowsFromAnchors.js");
  const anchors = fileDoc.anchors.filter(a => ["submicro-w4-low-7376", "submicro-w4-low"].includes(a.id));
  const r37 = ["2026-12-02 OWNER DECISION", "W4 low (W4 complete; W5 UP started)", "2026-12-02", "16:50", "7375.5", "UNVERIFIED / OWNER_APPROVED · 20:49 call."];
  const r38 = ["2026-12-02 OWNER DECISION (CLOSE-OUT)", "W4 CLOSED (W4 complete; W5 UP active) — supersedes row 37 price/time", "2026-12-02", "17:00", "7376", "UNVERIFIED / OWNER_APPROVED · close-out."];
  const r39 = (b = "W4 low REVISED — C ended deeper (W4 complete; W5 UP) — supersedes row 38", f = "UNVERIFIED / OWNER_APPROVED · recount.") =>
    ["2026-12-03 OWNER DECISION (RECOUNT)", b, "2026-12-03", "5:15", "7318", f];
  const plan = rows => planSheetSync(anchors, {existingRowsByTab: {"Submicro History": {startRow: 37, rows}}});
  const old = p => ({skipped: p.skipped.find(x => x.anchorId === "submicro-w4-low-7376") ?? null, appended: p.rows.some(x => x.anchorId === "submicro-w4-low-7376")});
  // Accepted: owner-approved row 39, "supersedes row 38", row 38 is one of the anchor's own logged rows and is in the read.
  assert.deepEqual(old(plan([r37, r38, r39()])), {skipped: {anchorId: "submicro-w4-low-7376", reason: "LOGGED_IN_SHEET", tab: "Submicro History", sheetRow: 39}, appended: false});
  assert.deepEqual(plan([r37, r38, r39()]).rows, []);
  for (const [name, rows] of [
    ["label missing", [r37, r38, r39("W4 low REVISED — C ended deeper (W4 complete; W5 UP)")]],
    ["wrong N", [r37, r38, r39("W4 low REVISED — C ended deeper — supersedes row 5")]],
    ["N = itself", [r37, r38, r39("W4 low REVISED — supersedes row 39")]],
    ["row 39 CANDIDATE", [r37, r38, r39(undefined, "UNVERIFIED / CANDIDATE · recount.")]],
    ["row 39 REJECTED", [r37, r38, r39(undefined, "UNVERIFIED / REJECTED · recount.")]],
  ]) {
    const o = old(plan(rows));
    assert.deepEqual([o.skipped, o.appended], [null, true], name);
    const row = plan(rows).rows.find(x => x.anchorId === "submicro-w4-low-7376");
    assert.match(row.values[5], /^UNVERIFIED \/ SUPERSEDED · /, name);
  }
  // Row 38 not in the read: N does not name a present logged row -> append.
  const noRow38 = planSheetSync(anchors, {existingRowsByTab: {"Submicro History": {startRow: 39, rows: [r39()]}}});
  assert.equal(noRow38.rows.some(x => x.anchorId === "submicro-w4-low-7376"), true);
  // Without recordsStatus on the entry, row 39 is not accepted as the supersede record.
  const plain = anchors.map(a => a.id !== "submicro-w4-low-7376" ? a : {...a, loggedInSheet: a.loggedInSheet.map(({recordsStatus, ...l}) => l)});
  assert.equal(planSheetSync(plain, {existingRowsByTab: {"Submicro History": {startRow: 37, rows: [r37, r38, r39()]}}}).rows.some(x => x.anchorId === "submicro-w4-low-7376"), true);
});
