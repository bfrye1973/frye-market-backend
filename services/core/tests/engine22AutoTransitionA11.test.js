// Engine 22 A11 Part 2 (issue #479): auto-transition on owner count invalidation, transitionState
// for Engines 3/6, Pushover (mocked, flag default off, deduped), owner-only confirm/reject.
// Synthetic bars only. No network: Pushover is always a mock here.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, validateOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {preRecountDoc} from "./fixtures/engine22PreRecount20261203.js";
import {
  evaluateOwnerTransitionsV1, applyOwnerTransitionsV1, validateTransitionRules, findKillBar, PROPOSED_LABEL, defaultTransitionStorePath,
} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {
  dispatchTransitionAlertsV1, transitionAlertsEnabled, buildTransitionAlert, confirmIssueUrl, resetTransitionAlertsForTests, PUSHOVER_URL_MAX,
} from "../logic/engine22/transition/transitionAlertsV1.js";
import {
  parseDecisionComment, isOwnerEvent, parseTransitionId, applyTransitionDecision, runFromEnv,
} from "../scripts/engine22ApplyTransitionDecision.js";
import {transitionRows} from "../scripts/engine22SheetRowsFromAnchors.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a11p2-"));
const writeTmp = (name, doc) => { const p = path.join(tmp, name); fs.writeFileSync(p, typeof doc === "string" ? doc : JSON.stringify(doc)); return p; };
// A14: from 2026-12-02T00:00Z the live Submicro count is the W3-high count (W4 kill rules). The A11
// scenarios below run on the W2-low counts at later synthetic times, so they use the live file without
// the W3-high card role (pre-A14 view). A14 behaviour is covered in engine22SubmicroW4A14.test.js.
// Owner degree recount 12/03 22:44Z: these scenarios run on the file as it stood before the recount (fixture helper).
const fileDoc = (() => {
  const d = preRecountDoc(JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8")));
  for (const a of d.anchors) if (typeof a.cardRole === "string" && a.cardRole.endsWith(".w3.high")) delete a.cardRole;
  return d;
})();
const clone = x => JSON.parse(JSON.stringify(x));
const sec = iso => Date.parse(iso) / 1000;
const bar = (iso, close, {high = close + 1, low = close - 1} = {}) => ({time: sec(iso), open: close, high, low, close});
// The first case replayed: the flat count as it stood on Nov 30 (rule CURRENT, no W2 lows yet).
const flatRule = () => ({...clone(fileDoc.transitionRules[0]), state: "CURRENT"});
// Nov 30 state = main's anchor file (f6e885f) + the flat rule as it was then (CURRENT).
const MAIN_DOC = JSON.parse(fs.readFileSync(new URL("./fixtures/engine22OwnerAnchorsMainF6e885f.json", import.meta.url), "utf8"));
function nov30Doc() {
  const d = clone(MAIN_DOC);
  d.transitionRules = [flatRule()];
  for (const k of ["decidedOn", "decidedAtUtc", "decisionSource", "confirmedTransitionId", "resultAnchorIds", "note"]) delete d.transitionRules[0][k];
  return d;
}
const NOV30 = loadOwnerAnchors({filePath: writeTmp("nov30.json", nov30Doc())});
const KILL_BAR = "2026-12-01T16:00:00Z"; // 09:00 AZ bar, close 7415.50 > 7412.75
const KILL_CLOSE_MS = Date.parse(KILL_BAR) + 600000;
const DAY_BARS = [bar("2026-12-01T15:40:00Z", 7400, {high: 7414}), bar("2026-12-01T15:50:00Z", 7410, {high: 7413.5}), bar(KILL_BAR, 7415.5), bar("2026-12-01T16:10:00Z", 7418)];
const cwAt = (t, anchors = NOV30) => ({symbol: "ES", degrees: {}, currentPrice: 7415.5,
  ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors})});

test("rules validate; the live file carries the first case as CONFIRMED", () => {
  assert.deepEqual(validateTransitionRules(fileDoc.transitionRules).errors, []);
  assert.equal(fileDoc.transitionRules[0].state, "CONFIRMED");
  assert.deepEqual(validateOwnerAnchors(fileDoc).errors, []);
  const bad = [{...flatRule(), killRule: {timeframe: "10m", type: "WICK_ABOVE", price: 7412.75}}, {...flatRule(), id: "x", degrees: ["minor"]}, {...flatRule(), id: "y", state: "PROPOSED"}];
  const v = validateTransitionRules(bad);
  assert.deepEqual(v.errors, ["transitionRules[0]:KILL_RULE_INVALID", "transitionRules[1]:DEGREES_INVALID", "transitionRules[2]:STATE_INVALID"]);
  assert.equal(v.rules.length, 0);
});

test("closed-bar kill: 10m close 7415.50 above 7412.75 -> PROPOSED, observable only at the bar close (no lookahead)", () => {
  const rules = [flatRule()];
  // Before the kill bar closes (even with the bar in the list): nothing.
  for (const t of [KILL_CLOSE_MS - 1, Date.parse(KILL_BAR) + 5 * 60000]) {
    const r = evaluateOwnerTransitionsV1({rules, bars10m: DAY_BARS, evaluationTimeMs: t});
    assert.deepEqual(r.transitions, [], new Date(t).toISOString());
    assert.equal(r.degrees.micro.transitionState, "CURRENT");
  }
  // Wicks above the level without a close above never count.
  assert.equal(findKillBar(rules[0], DAY_BARS.slice(0, 2), KILL_CLOSE_MS + 3600000), null);
  // At the bar close: proposed, within this one snapshot cycle.
  const r = evaluateOwnerTransitionsV1({rules, bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS});
  assert.equal(r.transitions.length, 1);
  const t = r.transitions[0];
  assert.equal(t.id, "micro-submicro-flat-to-w3-20261201@2026-12-01T16:00:00.000Z");
  assert.equal(t.id, fileDoc.transitionRules[0].confirmedTransitionId); // the owner's own confirmed case
  assert.equal(t.transitionState, "PROPOSED_PENDING_OWNER");
  assert.deepEqual([t.invalidation.status, t.invalidation.rule, t.invalidation.closePrice, t.invalidation.barStartAz, t.invalidation.observedAtUtc],
    ["INVALIDATED", "10m close above 7412.75", 7415.5, "2026-12-01 09:00 AZ", "2026-12-01T16:10:00.000Z"]);
  for (const d of ["micro", "submicro"]) assert.equal(r.degrees[d].transitionState, "PROPOSED_PENDING_OWNER");
  assert.equal(r.noPermissionCreated, true);
  // A bar before watchFromUtc never counts.
  assert.deepEqual(evaluateOwnerTransitionsV1({rules, bars10m: [bar("2026-11-30T07:50:00Z", 7500)], evaluationTimeMs: KILL_CLOSE_MS}).transitions, []);
  // CLOSE_BELOW works the same way.
  const below = {...flatRule(), id: "below", killRule: {timeframe: "10m", type: "CLOSE_BELOW", price: 7223.5}};
  assert.equal(evaluateOwnerTransitionsV1({rules: [below], bars10m: [bar(KILL_BAR, 7223.5)], evaluationTimeMs: KILL_CLOSE_MS}).transitions.length, 0);
  assert.equal(evaluateOwnerTransitionsV1({rules: [below], bars10m: [bar(KILL_BAR, 7223.25)], evaluationTimeMs: KILL_CLOSE_MS}).transitions.length, 1);
});

test("store keeps a proposal after the bar rolls off, never shows it before it was observable, REJECTED/CONFIRMED rules", () => {
  const storePath = path.join(tmp, "store", "transitions.json");
  const rules = [flatRule()];
  evaluateOwnerTransitionsV1({rules, bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS, storePath});
  const later = evaluateOwnerTransitionsV1({rules, bars10m: [], evaluationTimeMs: KILL_CLOSE_MS + 86400000, storePath});
  assert.equal(later.transitions.length, 1);
  assert.equal(later.degrees.micro.transitionState, "PROPOSED_PENDING_OWNER");
  // A Replay run earlier than the kill bar's close does not see the stored proposal.
  assert.deepEqual(evaluateOwnerTransitionsV1({rules, bars10m: [], evaluationTimeMs: KILL_CLOSE_MS - 1, storePath}).transitions, []);
  // Owner rejected: back to CURRENT. Owner confirmed: CONFIRMED.
  const rejected = [{...flatRule(), state: "REJECTED"}]; // decidedAtUtc 17:54Z (from the live rule)
  assert.equal(evaluateOwnerTransitionsV1({rules: rejected, bars10m: DAY_BARS, evaluationTimeMs: Date.parse("2026-12-01T17:54:00Z")}).degrees.micro.transitionState, "CURRENT");
  assert.equal(evaluateOwnerTransitionsV1({rules: rejected, bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS}).degrees.micro.transitionState, "PROPOSED_PENDING_OWNER");
  // M2: the live CONFIRMED rule counts only from its decidedAtUtc (17:54Z); before it, PROPOSED.
  const pre = evaluateOwnerTransitionsV1({rules: fileDoc.transitionRules, bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS});
  assert.equal(pre.degrees.submicro.transitionState, "PROPOSED_PENDING_OWNER");
  const conf = evaluateOwnerTransitionsV1({rules: fileDoc.transitionRules, bars10m: DAY_BARS, evaluationTimeMs: Date.parse("2026-12-01T17:54:00Z")});
  assert.equal(conf.degrees.submicro.transitionState, "CONFIRMED");
  assert.deepEqual(conf.transitions, []);
  // Corrupt store: ignored, never throws.
  fs.writeFileSync(storePath, "{bad");
  assert.deepEqual(evaluateOwnerTransitionsV1({rules, bars10m: [], evaluationTimeMs: KILL_CLOSE_MS + 1, storePath}).transitions, []);
  assert.equal(defaultTransitionStorePath("/var/data/replay/engine22-owner-price-touches.json"), "/var/data/replay/engine22-owner-transitions.json");
});

test("cards: owner count INVALIDATED, alternate W2 point + W3 levels labeled 'ALTERNATE PROPOSED, needs owner confirm'", () => {
  const cw = cwAt(KILL_CLOSE_MS);
  const out = applyOwnerTransitionsV1({currentWavelength: cw, bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS, ownerAnchors: NOV30});
  assert.notEqual(out, cw);
  assert.equal(cw.ownerTransitions, undefined); // input untouched
  const exp = {micro: [7581.25, 7678.5, 7802.25], submicro: [7558.75, 7650, 7766]};
  for (const d of ["micro", "submicro"]) {
    const c = out.ownerNov29LowerDegree[d];
    assert.equal(c.stage, "W2_DOWN_DEVELOPING_NOT_COMPLETE", d); // owner count still shown, marked invalidated
    assert.equal(c.ownerCountStatus, "INVALIDATED", d);
    assert.equal(c.transitionState, "PROPOSED_PENDING_OWNER", d);
    assert.equal(c.proposedAlternate.label, PROPOSED_LABEL, d);
    assert.equal(c.proposedAlternate.label, "ALTERNATE PROPOSED, needs owner confirm");
    assert.equal(c.proposedAlternate.w2Low.price, 7223.5, d);
    assert.deepEqual(c.proposedAlternate.levels.map(l => l.price), exp[d], d);
    assert.equal(c.proposedAlternate.earlyWarning, 7359.25, d);
    assert.equal(c.proposedAlternate.confirmed, false, d);
    assert.equal(c.noPermissionCreated, true, d);
  }
  assert.deepEqual(out.ownerNov29LowerDegree.transitionStates, {micro: "PROPOSED_PENDING_OWNER", submicro: "PROPOSED_PENDING_OWNER"});
  // Map: the alternate W2 point, labeled; the owner's own nodes are unaffected.
  const map = buildEngine22WorkingWaveNodesV1({currentWavelength: out});
  for (const d of ["micro", "submicro"]) {
    const n = map.degrees[d].nodes.find(x => x.anchorField === "proposedAlternate.w2Low");
    assert.equal(n.price, 7223.5, d);
    assert.match(n.label, /ALTERNATE PROPOSED, needs owner confirm/);
    assert.equal(n.marketAtUtc, "2026-11-27T15:00:00.000Z");
    assert.equal(n.plotAllowed, false);
  }
  const before = buildEngine22WorkingWaveNodesV1({currentWavelength: cw});
  for (const d of ["primary", "intermediate", "minor", "minute", "subminute"]) assert.deepEqual(map.degrees[d], before.degrees[d], d);
  // No break: CURRENT, no alternate. Live file: CONFIRMED (Part 1 card W3).
  const calm = applyOwnerTransitionsV1({currentWavelength: cw, bars10m: DAY_BARS.slice(0, 2), evaluationTimeMs: KILL_CLOSE_MS, ownerAnchors: NOV30});
  assert.equal(calm.ownerNov29LowerDegree.micro.transitionState, "CURRENT");
  assert.equal(calm.ownerNov29LowerDegree.micro.proposedAlternate, null);
  const live = loadOwnerAnchors();
  const now = applyOwnerTransitionsV1({currentWavelength: cwAt(Date.parse("2026-12-01T18:00:00Z"), live), bars10m: DAY_BARS, evaluationTimeMs: Date.parse("2026-12-01T18:00:00Z"), ownerAnchors: live});
  assert.equal(now.ownerNov29LowerDegree.micro.stage, "W3_UP_DEVELOPING");
  assert.equal(now.ownerNov29LowerDegree.micro.transitionState, "CONFIRMED");
  // Never throws.
  const bad = {ownerNov29LowerDegree: {get micro() { throw new Error("boom"); }}, degrees: {}};
  assert.equal(applyOwnerTransitionsV1({currentWavelength: bad, ownerAnchors: NOV30}).transitionLayerError, "boom");
});

test("Engine 6: PROPOSED is unconfirmed in the advisory; permission is unchanged (CURRENT vs PROPOSED)", () => {
  const proposed = applyOwnerTransitionsV1({currentWavelength: cwAt(KILL_CLOSE_MS), bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS, ownerAnchors: NOV30});
  const current = applyOwnerTransitionsV1({currentWavelength: cwAt(KILL_CLOSE_MS), bars10m: DAY_BARS.slice(0, 2), evaluationTimeMs: KILL_CLOSE_MS, ownerAnchors: NOV30});
  const snap = cw => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}});
  const a = buildEngine6AdvisoryContext({snapshot: snap(proposed)}), b = buildEngine6AdvisoryContext({snapshot: snap(current)});
  const t = a.wave.ownerLowerDegreeTransition;
  assert.equal(t.available, true);
  assert.equal(t.micro.transitionState, "PROPOSED_PENDING_OWNER");
  assert.equal(t.micro.unconfirmed, true);
  assert.equal(t.micro.ownerConfirmed, false);
  assert.equal(t.micro.proposedAlternate.w2Low, 7223.5);
  assert.equal(t.proposedTreatedAsUnconfirmed, true);
  assert.equal(b.wave.ownerLowerDegreeTransition.micro.transitionState, "CURRENT");
  assert.equal(b.wave.ownerLowerDegreeTransition.micro.unconfirmed, false);
  // Everything except the new transition section is identical, and the no-permission flags hold.
  const drop = x => { const y = clone(x); delete y.wave.ownerLowerDegreeTransition; return y; };
  assert.deepEqual(drop(a), drop(b));
  for (const x of [a, b]) assert.deepEqual([x.noPermissionCreated, x.noEntryVeto, x.noSizingAuthority, x.noExecution], [true, true, true, true]);
  // Engine 6 permission functions: same output whether Engine 22 says CURRENT or PROPOSED.
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: proposed, snapshot: snap(proposed)}), computeTradePermission({...base, engine22: current, snapshot: snap(current)}));
  assert.deepEqual(computeTradePermission({...base, engine22: proposed}), computeTradePermission(base));
  const market = {engine22: proposed, snapshot: snap(proposed)}, market2 = {engine22: current, snapshot: snap(current)};
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market, setup}), computeEngine6Permission({strategyId: "intraday_scalp@10m", market: market2, setup}));
});

test("wave-read feed: transitionState on the ladders and OWNER_COUNT_INVALIDATED / TRANSITION_PROPOSED / TRANSITION_CONFIRMED events", () => {
  const cw = applyOwnerTransitionsV1({currentWavelength: cwAt(KILL_CLOSE_MS), bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS, ownerAnchors: NOV30});
  const snapshot = {ok: true, symbol: "ES", now: new Date(KILL_CLOSE_MS + 60000).toISOString(),
    emaPosture: {tenMinute: {bars: DAY_BARS}}, strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}};
  const st = extractWaveReadState({snapshot, ownerAnchors: NOV30});
  const r = buildWaveReadInputsResponse(st, {nowMs: KILL_CLOSE_MS + 120000, since: "2026-12-01T15:00:00Z"});
  assert.equal(r.fibLevels.micro.transitionState, "PROPOSED_PENDING_OWNER");
  assert.deepEqual(r.fibLevels.submicro.proposedAlternate.levels.map(l => l.price), [7558.75, 7650, 7766]);
  const ev = r.events.filter(e => ["OWNER_COUNT_INVALIDATED", "TRANSITION_PROPOSED"].includes(e.type));
  assert.deepEqual(ev.map(e => e.type).sort(), ["OWNER_COUNT_INVALIDATED", "TRANSITION_PROPOSED"]);
  for (const e of ev) assert.equal(e.time, "2026-12-01T16:10:00.000Z");
  // Confirmed (live file): a TRANSITION_CONFIRMED event (first seen by the cursor).
  const live = loadOwnerAnchors();
  const cw2 = applyOwnerTransitionsV1({currentWavelength: cwAt(KILL_CLOSE_MS + 7200000, live), bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS + 7200000, ownerAnchors: live});
  const st2 = extractWaveReadState({snapshot: {...snapshot, now: new Date(KILL_CLOSE_MS + 7200000).toISOString(), strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw2}}}}, ownerAnchors: live});
  const first = buildWaveReadInputsResponse(st2, {nowMs: KILL_CLOSE_MS + 7260000, since: "2026-12-01T15:00:00Z"});
  const confirmed = st2._candidates.filter(e => e.type === "TRANSITION_CONFIRMED");
  assert.equal(confirmed.length, 1);
  assert.equal(confirmed[0].transitionId, fileDoc.transitionRules[0].confirmedTransitionId);
  assert.equal(first.status, "OK");
});

test("Pushover: flag default off; mocked send; one alert per transition; message has degree, break, count, levels, issue URL", async () => {
  resetTransitionAlertsForTests();
  const cw = applyOwnerTransitionsV1({currentWavelength: cwAt(KILL_CLOSE_MS), bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS, ownerAnchors: NOV30});
  const calls = [];
  const send = async a => { calls.push(a); return {ok: true, status: 200}; };
  const args = {ownerTransitions: cw.ownerTransitions, cards: cw.ownerNov29LowerDegree, send, evaluationTimeMs: KILL_CLOSE_MS, nowMs: KILL_CLOSE_MS + 1000};
  assert.equal(transitionAlertsEnabled({}), false);
  assert.equal(transitionAlertsEnabled({ENGINE22_TRANSITION_ALERTS_ENABLED: "NO"}), false);
  const off = await dispatchTransitionAlertsV1({...args, env: {}});
  assert.equal(off.enabled, false);
  assert.equal(calls.length, 0);
  const env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES"};
  // Replay / past evaluation: never alerts.
  assert.deepEqual((await dispatchTransitionAlertsV1({...args, env, nowMs: KILL_CLOSE_MS + 3 * 3600000})).skipped, [{reason: "NOT_LIVE_EVALUATION"}]);
  const statePath = path.join(tmp, "alerts", "sent.json");
  const first = await dispatchTransitionAlertsV1({...args, env, statePath});
  assert.deepEqual(first.sent, ["micro-submicro-flat-to-w3-20261201@2026-12-01T16:00:00.000Z"]);
  const again = await dispatchTransitionAlertsV1({...args, env, statePath});
  assert.deepEqual(again.sent, []);
  // Dedupe survives a restart (state file).
  resetTransitionAlertsForTests();
  assert.deepEqual((await dispatchTransitionAlertsV1({...args, env, statePath})).sent, []);
  assert.equal(calls.length, 1);
  const m = calls[0];
  assert.match(m.title, /Micro \+ Submicro/);
  for (const s of ["10m close above 7412.75", "close 7415.50", "2026-12-01 09:00 AZ", "W2 complete at 7223.50; W3 UP", "W2 low 7223.50", "early warning 7359.25",
    "Micro W3 targets: 7581.25 / 7678.50 / 7802.25", "Submicro W3 targets: 7558.75 / 7650.00 / 7766.00", "confirm or reject"]) assert.ok(m.message.includes(s), s);
  assert.ok(m.url.startsWith("https://github.com/bfrye1973/frye-market-backend/issues/new?title="));
  assert.ok(m.url.length <= PUSHOVER_URL_MAX);
  assert.ok(decodeURIComponent(m.url).includes("Engine 22 transition: micro-submicro-flat-to-w3-20261201@2026-12-01T16:00:00.000Z"));
  // Failure: retried, at most 3 attempts; PUSHOVER disabled is not an attempt; a throwing send never throws.
  resetTransitionAlertsForTests();
  let n = 0;
  const failing = async () => { n++; throw new Error("network"); };
  // M3: retries only after the backoff (5 min, then 10 min), at most 3 attempts.
  const at = ms => ({...args, env, send: failing, evaluationTimeMs: ms, nowMs: ms});
  const f1 = await dispatchTransitionAlertsV1(at(KILL_CLOSE_MS));
  assert.equal(f1.failed.length, 1);
  assert.deepEqual((await dispatchTransitionAlertsV1(at(KILL_CLOSE_MS + 60000))).skipped.map(x => x.reason), ["BACKOFF"]);
  await dispatchTransitionAlertsV1(at(KILL_CLOSE_MS + 5 * 60000));
  await dispatchTransitionAlertsV1(at(KILL_CLOSE_MS + 16 * 60000));
  assert.deepEqual((await dispatchTransitionAlertsV1(at(KILL_CLOSE_MS + 60 * 60000))).skipped.map(x => x.reason), ["MAX_ATTEMPTS"]);
  assert.equal(n, 3);
  resetTransitionAlertsForTests();
  const skipped = await dispatchTransitionAlertsV1({...args, env, send: async () => ({ok: true, skipped: "disabled"})});
  assert.deepEqual(skipped.skipped.map(s => s.reason), ["PUSHOVER_DISABLED"]);
  resetTransitionAlertsForTests();
});

test("no secrets: the alert module never reads Pushover keys itself and the repo files hold none", () => {
  const src = ["../logic/engine22/transition/transitionAlertsV1.js", "../logic/engine22/transition/evaluateOwnerTransitionsV1.js", "../scripts/engine22ApplyTransitionDecision.js", "../../../.github/workflows/engine22-transition-confirm.yml"]
    .map(p => fs.readFileSync(new URL(p, import.meta.url), "utf8")).join("\n");
  assert.ok(!/PUSHOVER_(APP_TOKEN|USER_KEY)/.test(src));
  assert.ok(!/secrets\.(?!GITHUB_TOKEN)/.test(src));
  const url = confirmIssueUrl({id: "x@2026-12-01T16:00:00.000Z", invalidation: {rule: "r", barStartAz: "a", closePrice: 1}, alternate: {label: "l".repeat(900)}});
  assert.ok(url.length <= PUSHOVER_URL_MAX);
});

test("confirm path: owner-only, exact confirm/reject, transition id from the issue, PR content from the pre-registered rule", () => {
  for (const [b, v] of [["confirm", "confirm"], [" Confirm\n", "confirm"], ["REJECT", "reject"], ["confirm please", null], ["confirmed", null], ["", null], [null, null], ["yes", null]])
    assert.equal(parseDecisionComment(b), v, String(b));
  assert.equal(isOwnerEvent({commentAuthor: "bfrye1973", issueAuthor: "bfrye1973", isPullRequest: false}), true);
  assert.equal(isOwnerEvent({commentAuthor: "someone", issueAuthor: "bfrye1973", isPullRequest: false}), false);
  assert.equal(isOwnerEvent({commentAuthor: "bfrye1973", issueAuthor: "someone", isPullRequest: false}), false);
  assert.equal(isOwnerEvent({commentAuthor: "bfrye1973", issueAuthor: "bfrye1973", isPullRequest: true}), false);
  const id = "micro-submicro-flat-to-w3-20261201@2026-12-01T16:00:00.000Z";
  assert.equal(parseTransitionId({title: `E22 transition ${id}`, body: `Engine 22 transition: ${id}\nBroke: x`}), id);
  assert.equal(parseTransitionId({title: "E22 transition other@2026-12-01T16:00:00.000Z", body: `Engine 22 transition: ${id}`}), null);
  assert.equal(parseTransitionId({title: "hello", body: "no id"}), null);
  const decidedAtMs = Date.parse("2026-12-01T18:30:00Z");
  const doc = nov30Doc();
  const before = JSON.stringify(doc);
  const c = applyTransitionDecision(doc, {transitionId: id, decision: "confirm", decidedAtMs, issueNumber: 999});
  assert.equal(JSON.stringify(doc), before); // pure
  assert.equal(c.ok, true, String(c.errors));
  const byId = Object.fromEntries(c.doc.anchors.map(a => [a.id, a]));
  for (const d of ["micro", "submicro"]) {
    const a = byId[`${d}-w2-low-2026-12-01`];
    assert.deepEqual([a.cardRole, a.price, a.dateAz, a.timeAz, a.status, a.earlyWarningPrice, a.publishFromUtc],
      [`${d}.w2.low`, 7223.5, "2026-11-27", "08:00", "OWNER_APPROVED", 7359.25, "2026-12-01T18:30:00.000Z"]);
  }
  assert.equal(byId["submicro-w2-flat-a-low"].status, "SUPERSEDED");
  assert.equal(byId["submicro-w2-flat-b-high"].status, "SUPERSEDED");
  assert.equal(c.doc.transitionRules[0].state, "CONFIRMED");
  assert.equal(c.doc.transitionRules[0].confirmedTransitionId, id);
  // The confirmed file is valid and the cards then show W3 UP from the decision time.
  const loaded = loadOwnerAnchors({filePath: writeTmp("confirmed.json", c.doc)});
  assert.deepEqual(loaded.errors, []);
  assert.equal(buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: decidedAtMs, ownerAnchors: loaded}).submicro.stage, "W3_UP_DEVELOPING");
  assert.equal(buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: decidedAtMs - 1, ownerAnchors: loaded}).submicro.stage, "W2_DOWN_DEVELOPING_NOT_COMPLETE");
  // Reject: rule REJECTED, anchors unchanged.
  const r = applyTransitionDecision(doc, {transitionId: id, decision: "reject", decidedAtMs, issueNumber: 999});
  assert.equal(r.ok, true);
  assert.equal(r.doc.transitionRules[0].state, "REJECTED");
  assert.deepEqual(r.doc.anchors, doc.anchors);
  // Refusals: already decided, unknown rule, bar before the watch window, future bar.
  assert.deepEqual(applyTransitionDecision(c.doc, {transitionId: id, decision: "reject", decidedAtMs}).errors, ["RULE_ALREADY_CONFIRMED"]);
  assert.deepEqual(applyTransitionDecision(doc, {transitionId: "nope@2026-12-01T16:00:00.000Z", decision: "confirm", decidedAtMs}).errors, ["RULE_NOT_FOUND"]);
  assert.deepEqual(applyTransitionDecision(doc, {transitionId: "micro-submicro-flat-to-w3-20261201@2026-11-29T16:00:00.000Z", decision: "confirm", decidedAtMs}).errors, ["TRANSITION_BAR_INVALID"]);
  assert.deepEqual(applyTransitionDecision(doc, {transitionId: "micro-submicro-flat-to-w3-20261201@2026-12-05T16:00:00.000Z", decision: "confirm", decidedAtMs}).errors, ["TRANSITION_BAR_INVALID"]);
});

test("confirm CLI: ignores non-owner / non-exact comments, writes only on a valid owner confirm", () => {
  const filePath = writeTmp("cli.json", nov30Doc());
  const logs = [];
  const id = "micro-submicro-flat-to-w3-20261201@2026-12-01T16:00:00.000Z";
  const env = {COMMENT_BODY: "confirm", COMMENT_AUTHOR: "bfrye1973", ISSUE_AUTHOR: "bfrye1973", ISSUE_TITLE: `E22 transition ${id}`, ISSUE_BODY: `Engine 22 transition: ${id}`, ISSUE_NUMBER: "5", IS_PULL_REQUEST: "false"};
  const raw = fs.readFileSync(filePath, "utf8");
  assert.equal(runFromEnv({...env, COMMENT_AUTHOR: "intruder"}, {filePath, log: s => logs.push(s)}).ignored, true);
  assert.equal(runFromEnv({...env, COMMENT_BODY: "confirm!"}, {filePath, log: s => logs.push(s)}).ignored, true);
  assert.equal(fs.readFileSync(filePath, "utf8"), raw);
  const ok = runFromEnv(env, {filePath, log: s => logs.push(s), nowMs: Date.parse("2026-12-01T18:30:00Z")});
  assert.equal(ok.ok, true);
  assert.match(ok.branch, /^engine22-transition-confirm-micro-submicro-flat-to-w3-20261201-2026-12-01$/);
  assert.equal(JSON.parse(fs.readFileSync(filePath, "utf8")).transitionRules[0].state, "CONFIRMED");
  // Second confirm on the same transition: refused, file unchanged.
  const after = fs.readFileSync(filePath, "utf8");
  assert.equal(runFromEnv(env, {filePath, log: s => logs.push(s)}).ok, false);
  assert.equal(fs.readFileSync(filePath, "utf8"), after);
});

test("workflow: owner-only guard, untrusted text via env, opens a PR, never merges", () => {
  const y = fs.readFileSync(new URL("../../../.github/workflows/engine22-transition-confirm.yml", import.meta.url), "utf8");
  assert.match(y, /github\.event\.comment\.user\.login == 'bfrye1973'/);
  assert.match(y, /github\.event\.issue\.user\.login == 'bfrye1973'/);
  assert.match(y, /github\.event\.issue\.pull_request == null/);
  assert.match(y, /gh pr create/);
  assert.match(y, /--label owner-merge/);
  assert.ok(!/gh pr merge|--auto|merge_method/.test(y));
  // Untrusted fields appear only in env:, never inside run: scripts.
  const runBlocks = y.split(/\n\s+run: /).slice(1).map(b => b.split(/\n\s+- (name|uses):/)[0]);
  for (const b of runBlocks) assert.ok(!/github\.event\.(comment|issue)\.(body|title)/.test(b));
});

test("Master Sheet: transition rows (INVALIDATED + PROPOSED per degree), deduped", () => {
  const cw = applyOwnerTransitionsV1({currentWavelength: cwAt(KILL_CLOSE_MS), bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS, ownerAnchors: NOV30});
  const rows = transitionRows(cw.ownerTransitions);
  assert.deepEqual(rows.map(r => r.tab), ["Micro History", "Micro History", "Submicro History", "Submicro History"]);
  assert.deepEqual(rows[0].values.slice(0, 5), ["2026-12-01 TRANSITION PROPOSED / UNCONFIRMED", `Owner count INVALIDATED — ${flatRule().ownerCount}`, "2026-12-01", "09:00", 7415.5]);
  assert.deepEqual(rows[1].values.slice(2, 5), ["2026-11-27", "08:00", 7223.5]);
  assert.match(rows[1].values[1], /needs owner confirm/);
  const existing = {"Micro History": rows.slice(0, 2).map(r => r.values)};
  assert.deepEqual(transitionRows(cw.ownerTransitions, {existingRowsByTab: existing}).map(r => r.tab), ["Submicro History", "Submicro History"]);
});

// ---- Nesting rule (owner 2026-12-01 11:25 AZ: five Submicro waves make one Micro wave) ----
const w5EndAnchor = (extra = {}) => ({id: "submicro-w5-end-synthetic", degree: "submicro", wave: "W5 end (synthetic)", cardRole: "submicro.w5.end",
  price: 7600, dateAz: "2026-12-03", timeAz: "10:00", basis: "UNVERIFIED", sourceContract: "ESZ6", source: "synthetic", sourceId: "SYNTHETIC_W5_END",
  decisionDate: "2026-12-03", status: "OWNER_APPROVED", parentDegree: "micro", parentWave: "W3", direction: "UP",
  parentWaveStart: {price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30"}, publishFromUtc: "2026-12-03T17:00:00Z", ...extra}); // Micro W3 start (owner mapping)
const withW5 = (extra, docExtra = {}) => { const d = clone(fileDoc); d.anchors.push(w5EndAnchor(extra)); Object.assign(d, docExtra); return d; };
const W5_MS = Date.parse("2026-12-03T17:00:00Z");
const NEST_ID = "nest-submicro-w5-micro-w3@2026-12-03T17:00:00.000Z";

test("nesting: owner-marked Submicro W5 end proposes 'Micro W3 complete; W4 next' (PROPOSED, owner confirms)", () => {
  const loaded = loadOwnerAnchors({filePath: writeTmp("w5.json", withW5())});
  assert.deepEqual(loaded.errors, []);
  const run = (t, anchors = loaded) => applyOwnerTransitionsV1({currentWavelength: cwAt(t, anchors), bars10m: [], evaluationTimeMs: t, ownerAnchors: anchors});
  // Not visible before the W5 end. The 12/01 confirmation does not carry over to the mapped Micro count (M5).
  const before = run(W5_MS - 1).ownerNov29LowerDegree.micro;
  assert.deepEqual([before.transitionState, before.watching, before.watchStatus], ["CURRENT", true, "WATCHING"]); // Micro W3 kill rule armed 12/01 19:26Z
  const out = run(W5_MS);
  const m = out.ownerNov29LowerDegree.micro;
  assert.equal(m.transitionState, "PROPOSED_PENDING_OWNER");
  assert.equal(m.transitionId, NEST_ID);
  assert.equal(m.proposedAlternate.label, PROPOSED_LABEL);
  assert.equal(m.proposedAlternate.alternateLabel, "Micro W3 complete at 7600.00; Micro W4 next");
  assert.equal(m.proposedAlternate.kind, "NESTING");
  assert.deepEqual(m.proposedAlternate.levels.map(l => l.price), [7454.25, 7364.25, 7291.5, 7218.5]); // W4 retracements of 6982.75 -> 7600
  assert.equal(m.proposedAlternate.direction, "DOWN");
  assert.equal(out.ownerNov29LowerDegree.submicro.transitionState, "CONFIRMED"); // Submicro is not the proposed degree
  const t = out.ownerTransitions.transitions.find(x => x.id === NEST_ID);
  assert.equal(t.invalidation.status, "PARENT_WAVE_COMPLETE");
  assert.equal(t.invalidation.rule, "5 Submicro waves complete Micro W3");
  // Map shows the proposed wave end; the alert names the nesting rule.
  const map = buildEngine22WorkingWaveNodesV1({currentWavelength: out});
  assert.match(map.degrees.micro.nodes.find(n => n.anchorField === "proposedAlternate.completedWave.end").label, /W3 end — ALTERNATE PROPOSED, needs owner confirm/);
  const alert = buildTransitionAlert(t, out.ownerNov29LowerDegree);
  assert.match(alert.title, /Micro wave complete\?/);
  assert.ok(alert.message.includes("5 Submicro waves make 1 Micro wave"));
  assert.ok(alert.message.includes("Micro W4 levels: 7454.25 / 7364.25 / 7291.50 / 7218.50"));
  // Owner decisions recorded in the file.
  const conf = loadOwnerAnchors({filePath: writeTmp("w5c.json", withW5({}, {nestingDecisions: [{transitionId: NEST_ID, state: "CONFIRMED", decidedAtUtc: "2026-12-03T17:30:00Z"}]}))});
  assert.equal(run(W5_MS, conf).ownerNov29LowerDegree.micro.transitionState, "PROPOSED_PENDING_OWNER"); // M2: before decidedAtUtc
  const D_MS = Date.parse("2026-12-03T17:30:00Z");
  assert.equal(run(D_MS, conf).ownerNov29LowerDegree.micro.transitionState, "CONFIRMED");
  assert.equal(run(D_MS, conf).ownerNov29LowerDegree.micro.transitionId, NEST_ID);
  const rej = loadOwnerAnchors({filePath: writeTmp("w5r.json", withW5({}, {nestingDecisions: [{transitionId: NEST_ID, state: "REJECTED", decidedAtUtc: "2026-12-03T17:30:00Z"}]}))});
  assert.equal(run(D_MS, rej).ownerNov29LowerDegree.micro.proposedAlternate, null);
});

test("M4: a bad W5 end disables only the nesting transition (file still loads); non-approved one is ignored", () => {
  for (const [name, extra, err] of [["wrongSide", {price: 6900}, "submicro.w5.end:W5_END_WRONG_SIDE"],
    ["beforeStart", {dateAz: "2026-11-24"}, "submicro.w5.end:W5_END_NOT_AFTER_PARENT_START"],
    ["badParent", {parentDegree: "minor"}, "submicro.w5.end:W5_END_PARENT_INVALID"],
    ["noStart", {parentWaveStart: null}, "submicro.w5.end:W5_END_PARENT_START_INVALID"],
    ["noPublish", {publishFromUtc: undefined}, "submicro.w5.end:W5_END_PUBLISH_FROM_REQUIRED"]]) {
    const l = loadOwnerAnchors({filePath: writeTmp(`w5-${name}.json`, withW5(extra))});
    assert.deepEqual(l.errors, [], name); // the file still loads: cards unaffected
    assert.equal(l.source, "OWNER_ANCHORS_FILE", name);
    const out = applyOwnerTransitionsV1({currentWavelength: cwAt(W5_MS, l), bars10m: [], evaluationTimeMs: W5_MS, ownerAnchors: l});
    assert.ok(out.ownerTransitions.errors.includes(err), `${name}: ${out.ownerTransitions.errors}`);
    assert.equal(out.ownerTransitions.transitions.length, 0, name);
    assert.equal(out.ownerNov29LowerDegree.micro.stage, "W3_UP_DEVELOPING", name);
  }
  const cand = loadOwnerAnchors({filePath: writeTmp("w5-cand.json", withW5({status: "CANDIDATE"}))});
  assert.deepEqual(cand.errors, []);
  assert.equal(cand.cardAnchors["submicro.w5.end"], undefined);
});

test("nesting confirm/reject via the Action script", () => {
  const doc = withW5();
  const decidedAtMs = Date.parse("2026-12-03T18:00:00Z");
  const c = applyTransitionDecision(doc, {transitionId: NEST_ID, decision: "confirm", decidedAtMs, issueNumber: 7});
  assert.equal(c.ok, true, String(c.errors));
  const a = c.doc.anchors.find(x => x.id === "micro-w3-end-2026-12-03");
  assert.deepEqual([a.price, a.status, a.degree, a.cardRole], [7600, "OWNER_APPROVED", "micro", undefined]);
  assert.deepEqual(c.doc.nestingDecisions.map(d => [d.transitionId, d.state]), [[NEST_ID, "CONFIRMED"]]);
  assert.deepEqual(applyTransitionDecision(c.doc, {transitionId: NEST_ID, decision: "reject", decidedAtMs}).errors, ["NESTING_ALREADY_DECIDED"]);
  const r = applyTransitionDecision(doc, {transitionId: NEST_ID, decision: "reject", decidedAtMs});
  assert.equal(r.ok, true);
  assert.deepEqual(r.doc.anchors, doc.anchors);
  assert.deepEqual(applyTransitionDecision(doc, {transitionId: "nest-submicro-w5-micro-w3@2026-12-03T16:00:00.000Z", decision: "confirm", decidedAtMs}).errors, ["TRANSITION_BAR_INVALID"]);
  assert.deepEqual(applyTransitionDecision(fileDoc, {transitionId: NEST_ID, decision: "confirm", decidedAtMs}).errors, ["W5_END_ANCHOR_NOT_FOUND"]);
});

test("generic nested sequence origin (inactive in the live file): new Submicro W1 inside the parent wave, no targets", () => {
  assert.equal(loadOwnerAnchors().cardAnchors["submicro.sequence.origin"], undefined); // live file: not set (owner to confirm mapping)
  const origin = {id: "submicro-seq-synthetic", degree: "submicro", wave: "W1 origin (synthetic)", cardRole: "submicro.sequence.origin",
    price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30", basis: "UNVERIFIED", sourceContract: "ESZ6", source: "synthetic", sourceId: "SYNTHETIC_SEQ",
    decisionDate: "2026-12-01", status: "OWNER_APPROVED", parentDegree: "micro", parentWave: "W3", activeWave: "W1", direction: "UP", publishFromUtc: "2026-12-01T19:00:00Z"};
  const d = clone(fileDoc); d.anchors.push(origin);
  const l = loadOwnerAnchors({filePath: writeTmp("seq.json", d)});
  assert.deepEqual(l.errors, []);
  const b = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: Date.parse(t), ownerAnchors: l});
  assert.equal(b("2026-12-01T18:59:00Z").submicro.stage, "W3_UP_DEVELOPING");
  const s = b("2026-12-01T19:00:00Z").submicro;
  assert.deepEqual([s.stage, s.activeWave, s.parentLabel, s.structuralReference, s.levels.length, s.targetsPending],
    ["W1_UP_DEVELOPING", "W1", "Micro W3", 6982.75, 0, "OWNER_TO_MARK_W1_HIGH"]);
  assert.equal(s.history.previousSequence.stage, "W3_UP_DEVELOPING");
  // Origin must equal the parent wave start (Micro W2 low) when that is active.
  const bad = clone(d); bad.anchors.at(-1).price = 6990;
  assert.ok(loadOwnerAnchors({filePath: writeTmp("seq-bad.json", bad)}).errors.includes("SEQUENCE_ORIGIN_NOT_PARENT_WAVE_START:submicro.sequence.origin"));
  // M2: Micro W2 low not approved -> sequence inactive, file still loads.
  const m2 = clone(d); m2.anchors.filter(a => a.cardRole === "micro.w2.low").at(-1).status = "CANDIDATE";
  const lm2 = loadOwnerAnchors({filePath: writeTmp("seq-m2.json", m2)});
  assert.deepEqual(lm2.errors, []);
  assert.equal(lm2.cardAnchors["submicro.sequence.origin"], undefined);
});

// ---- Part 2 review fixes (#481 HOLD @ dddbf40) ----
import {collectPublishedWorkingNodeEventsV1} from "../logic/engine22/history/collectPublishedWorkingNodeEventsV1.js";
import {buildCurrentWavelength} from "../logic/engine22/wave/buildCurrentWavelength.js";

test("H1: one transition and one alert per rule, even after the kill bar rolls out of a 120-bar window (300+ bars later)", async () => {
  resetTransitionAlertsForTests();
  const dir = fs.mkdtempSync(path.join(tmp, "h1-"));
  const storePath = path.join(dir, "transitions.json"), statePath = path.join(dir, "alerts.json");
  const start = Date.parse("2026-12-01T15:00:00Z");
  // Kill at bar 6 (close 7415.50), then 320 more bars, many of which also close above 7412.75.
  const bars = Array.from({length: 330}, (_, i) => bar(new Date(start + i * 600000).toISOString(), i < 6 ? 7400 : i === 6 ? 7415.5 : 7410 + (i % 7)));
  const ids = new Set();
  let sends = 0;
  const send = async () => { sends++; return {ok: true}; };
  for (let i = 7; i < bars.length; i++) {
    const now = start + (i + 1) * 600000; // bar i has just closed
    const window = bars.slice(Math.max(0, i - 119), i + 1); // the snapshot's 120 closed 10m bars
    const r = evaluateOwnerTransitionsV1({rules: [flatRule()], bars10m: window, evaluationTimeMs: now, storePath});
    for (const t of r.transitions) ids.add(t.id);
    await dispatchTransitionAlertsV1({ownerTransitions: r, cards: {}, send, env: {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES"},
      statePath, evaluationTimeMs: now, nowMs: now});
  }
  assert.deepEqual([...ids], ["micro-submicro-flat-to-w3-20261201@2026-12-01T16:00:00.000Z"]);
  assert.equal(sends, 1);
  // A fresh process (memory cleared) with the same files: still nothing new.
  resetTransitionAlertsForTests();
  const now = start + 400 * 600000;
  const r = evaluateOwnerTransitionsV1({rules: [flatRule()], bars10m: bars.slice(-120), evaluationTimeMs: now, storePath});
  assert.equal(r.transitions[0].id, "micro-submicro-flat-to-w3-20261201@2026-12-01T16:00:00.000Z");
  assert.equal((await dispatchTransitionAlertsV1({ownerTransitions: r, cards: {}, send, env: {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES"}, statePath, evaluationTimeMs: now, nowMs: now})).sent.length, 0);
  assert.equal(sends, 1);
  resetTransitionAlertsForTests();
});

test("M3: an O_EXCL claim stops a concurrent run from sending; a failed state write is logged and not resent", async () => {
  resetTransitionAlertsForTests();
  const dir = fs.mkdtempSync(path.join(tmp, "m3-"));
  const statePath = path.join(dir, "alerts.json");
  const r = evaluateOwnerTransitionsV1({rules: [flatRule()], bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS});
  let sends = 0;
  const send = async () => { sends++; return {ok: true}; };
  const args = {ownerTransitions: r, cards: {}, send, env: {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES"}, statePath, evaluationTimeMs: KILL_CLOSE_MS, nowMs: KILL_CLOSE_MS};
  // Another run already claimed attempt 1 for this rule.
  fs.mkdirSync(`${statePath}.claims`, {recursive: true});
  fs.writeFileSync(path.join(`${statePath}.claims`, "micro-submicro-flat-to-w3-20261201.attempt1"), "{}");
  // Its claim counts as an attempt made (outcome unknown): no send now, retry only after the backoff.
  assert.deepEqual((await dispatchTransitionAlertsV1(args)).skipped.map(x => x.reason), ["BACKOFF"]);
  assert.equal(sends, 0);
  // Two runs at once on a clean directory: exactly one send.
  const dir2 = fs.mkdtempSync(path.join(tmp, "m3b-"));
  const a2 = {...args, statePath: path.join(dir2, "alerts.json")};
  await Promise.all([dispatchTransitionAlertsV1(a2), (async () => { resetTransitionAlertsForTests(); return dispatchTransitionAlertsV1(a2); })()]);
  assert.equal(sends, 1);
  // State write fails (state path inside a file): logged, no send (claim cannot be made), never throws.
  resetTransitionAlertsForTests();
  const blocker = path.join(dir, "not-a-dir");
  fs.writeFileSync(blocker, "x");
  const warns = [], orig = console.warn;
  console.warn = m => warns.push(String(m));
  try {
    const out = await dispatchTransitionAlertsV1({...args, statePath: path.join(blocker, "alerts.json")});
    assert.deepEqual(out.skipped.map(x => x.reason), ["CLAIMED_BY_OTHER_RUN"]);
  } finally { console.warn = orig; }
  assert.equal(sends, 1);
  assert.ok(warns.some(w => /alert claim failed/.test(w)));
  resetTransitionAlertsForTests();
});

test("H2: the wave-history journal accepts the published nodes (live anchors 2026-12-01T20:00Z, and with a PROPOSED alternate)", () => {
  const t = Date.parse("2026-12-01T20:00:00Z");
  const cw = applyOwnerTransitionsV1({currentWavelength: buildCurrentWavelength({symbol: "ES", currentPrice: 7415.5, evaluationTimeMs: t}),
    bars10m: DAY_BARS, evaluationTimeMs: t, ownerAnchors: loadOwnerAnchors()});
  const packet = buildEngine22WorkingWaveNodesV1({currentWavelength: cw});
  const events = collectPublishedWorkingNodeEventsV1({directory: fs.mkdtempSync(path.join(tmp, "h2-")), packet, publishedAt: new Date(t).toISOString()});
  // Same as the #480 head 0467bc4 with the same inputs: 32 events in all, 5 of them the owner W3-count
  // nodes (Micro W1 high + W2 low, Submicro W1 low/high + W2 low). dddbf40 threw EVENT_UNSAFE here.
  assert.equal(events.length, 32);
  const own = events.filter(e => String(e.sourceReference).includes("ownerNov29LowerDegree"));
  assert.deepEqual(own.map(e => [e.degree, e.price]).sort(), [["micro", 6982.75], ["micro", 7314.25], ["submicro", 7005.25], ["submicro", 7223.5], ["submicro", 7340.5]]);
  // Nov 30 replay with the alternate proposed: the proposed node is journaled too, nothing throws.
  const prop = applyOwnerTransitionsV1({currentWavelength: cwAt(KILL_CLOSE_MS), bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS, ownerAnchors: NOV30});
  const p2 = buildEngine22WorkingWaveNodesV1({currentWavelength: prop});
  for (const d of ["micro", "submicro"]) for (const m of p2.degrees[d].models) assert.equal(m.scenarioStatus, "RESEARCH_ONLY");
  assert.ok(p2.degrees.micro.models.some(m => m.proposalStatus === "PROPOSED_PENDING_OWNER"));
  const e2 = collectPublishedWorkingNodeEventsV1({directory: fs.mkdtempSync(path.join(tmp, "h2b-")), packet: p2, publishedAt: new Date(KILL_CLOSE_MS).toISOString()});
  assert.ok(e2.some(e => /ALTERNATE PROPOSED/.test(e.label)));
});

test("M1: confirming on the live anchor file supersedes the CURRENT slice from the decision time and keeps card roles", () => {
  const live = clone(fileDoc);
  // Synthetic armed rule on the current Submicro count (W2 7223.50): alternate W2 7300 at 12/01 10:00 AZ.
  live.transitionRules.push({id: "synthetic-submicro-rule", degrees: ["submicro"], watchFromUtc: "2026-12-01T18:31:00Z", state: "CURRENT",
    countAnchorIds: {submicro: "submicro-w2-low"}, killRule: {timeframe: "10m", type: "CLOSE_BELOW", price: 7223.25},
    alternate: {type: "W2_COMPLETE_W3_UP", label: "synthetic", w2Low: {price: 7300, dateAz: "2026-12-01", timeAz: "10:00"}, earlyWarningPrice: 7350}});
  const decidedAtMs = Date.parse("2026-12-02T18:00:00Z");
  const r = applyTransitionDecision(live, {transitionId: "synthetic-submicro-rule@2026-12-02T16:00:00.000Z", decision: "confirm", decidedAtMs, issueNumber: 9});
  assert.equal(r.ok, true, String(r.errors));
  const roles = r.doc.anchors.filter(a => a.cardRole === "submicro.w2.low");
  assert.deepEqual(roles.map(a => [a.id, a.status, a.supersededFromUtc ?? null, a.publishFromUtc ?? null]), [
    ["submicro-w2-low", "SUPERSEDED", "2026-12-02T18:00:00.000Z", "2026-12-01T17:54:00Z"],
    ["submicro-w2-low-2026-12-02", "OWNER_APPROVED", null, "2026-12-02T18:00:00.000Z"]]);
  // Older slices untouched; every card role still present; micro roles unchanged.
  assert.deepEqual(r.doc.anchors.filter(a => a.cardRole === "micro.w2.low"), live.anchors.filter(a => a.cardRole === "micro.w2.low"));
  assert.equal(r.doc.anchors.filter(a => a.cardRole).length, live.anchors.filter(a => a.cardRole).length + 1);
  assert.deepEqual(r.doc.transitionRules.at(-1).resultAnchorIds, {submicro: "submicro-w2-low-2026-12-02"});
  const loaded = loadOwnerAnchors({filePath: writeTmp("m1.json", r.doc)});
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.cardAnchorsAt(decidedAtMs - 1)["submicro.w2.low"].price, 7223.5);
  assert.equal(loaded.cardAnchorsAt(decidedAtMs)["submicro.w2.low"].price, 7300);
  assert.equal(loaded.cardAnchorsAt(Date.parse("2026-12-01T18:00:00Z"))["micro.w2.low"].price, 7223.5);
  // After confirm the new count is CONFIRMED; before the decision the rule still proposes.
  const cards = t => applyOwnerTransitionsV1({currentWavelength: cwAt(t, loaded), bars10m: [bar("2026-12-02T16:00:00Z", 7220)], evaluationTimeMs: t, ownerAnchors: loaded}).ownerNov29LowerDegree.submicro;
  assert.equal(cards(decidedAtMs).transitionState, "CONFIRMED");
  assert.equal(cards(decidedAtMs - 60000).transitionState, "PROPOSED_PENDING_OWNER");
});

test("M5: per-degree watch status; the 12/01 confirmation does not carry over to the mapped Micro count; Engine 6 ownerConfirmed null", () => {
  const live = loadOwnerAnchors();
  const at = t => applyOwnerTransitionsV1({currentWavelength: cwAt(t, live), bars10m: DAY_BARS, evaluationTimeMs: t, ownerAnchors: live});
  const w = at(Date.parse("2026-12-01T18:00:00Z")).ownerNov29LowerDegree;
  assert.deepEqual([w.micro.transitionState, w.submicro.transitionState], ["CONFIRMED", "CONFIRMED"]); // the 7223.50 count it produced
  // Before the kill rules were armed (19:26Z): not watched.
  const pre = at(Date.parse("2026-12-01T19:25:00Z")).ownerNov29LowerDegree;
  assert.deepEqual([pre.micro.transitionState, pre.micro.watching, pre.micro.watchStatus], ["CURRENT", false, "NO_KILL_RULE_REGISTERED"]);
  assert.deepEqual([pre.submicro.transitionState, pre.submicro.watching, pre.submicro.watchStatus], ["CONFIRMED", false, "NO_KILL_RULE_REGISTERED"]);
  // Without the 12/01 19:26Z rules (as on fc01a43) the mapped counts stay unwatched.
  const noRules = clone(fileDoc); noRules.transitionRules = noRules.transitionRules.slice(0, 1);
  const nr = loadOwnerAnchors({filePath: writeTmp("m5-norules.json", noRules)});
  const out = applyOwnerTransitionsV1({currentWavelength: cwAt(Date.parse("2026-12-01T20:00:00Z"), nr), bars10m: DAY_BARS, evaluationTimeMs: Date.parse("2026-12-01T20:00:00Z"), ownerAnchors: nr});
  const m = out.ownerNov29LowerDegree.micro, s = out.ownerNov29LowerDegree.submicro;
  assert.deepEqual([m.transitionState, m.watching, m.watchStatus], ["CURRENT", false, "NO_KILL_RULE_REGISTERED"]);
  assert.deepEqual([s.transitionState, s.watching, s.watchStatus], ["CONFIRMED", false, "NO_KILL_RULE_REGISTERED"]);
  const adv = buildEngine6AdvisoryContext({snapshot: {strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: out}}}}}).wave.ownerLowerDegreeTransition;
  assert.deepEqual([adv.micro.ownerConfirmed, adv.micro.watching, adv.micro.watchStatus], [null, false, "NO_KILL_RULE_REGISTERED"]);
  assert.equal(adv.submicro.ownerConfirmed, true);
  // Nov 30 replay: the flat rule watches both degrees.
  const n = applyOwnerTransitionsV1({currentWavelength: cwAt(KILL_CLOSE_MS - 600000), bars10m: DAY_BARS.slice(0, 2), evaluationTimeMs: KILL_CLOSE_MS - 600000, ownerAnchors: NOV30}).ownerNov29LowerDegree;
  assert.deepEqual([n.micro.watching, n.micro.watchStatus, n.submicro.watching], [true, "WATCHING", true]);
});

test("Low: kill price range-checked; anchorsOnConfirm no longer exists", () => {
  for (const price of [48070, 500]) assert.deepEqual(validateTransitionRules([{...flatRule(), killRule: {timeframe: "10m", type: "CLOSE_ABOVE", price}}]).errors, ["transitionRules[0]:KILL_RULE_INVALID"]);
  const src = fs.readFileSync(new URL("../logic/engine22/transition/evaluateOwnerTransitionsV1.js", import.meta.url), "utf8");
  assert.ok(!src.includes("anchorsOnConfirm"));
  const y = fs.readFileSync(new URL("../../../.github/workflows/engine22-transition-confirm.yml", import.meta.url), "utf8");
  assert.match(y, /actions\/checkout@[0-9a-f]{40}/);
  assert.match(y, /actions\/setup-node@[0-9a-f]{40}/);
  assert.match(y, /persist-credentials: false/);
});

// ---- 12/01 kill rules (armed 19:26Z) + re-review fixes on fc01a43 ----
test("kill rules armed 19:26Z: both degrees 'KILL RULE ARMED'; closed-bar breaks propose the owner's alternates", () => {
  const live = loadOwnerAnchors();
  const T = Date.parse("2026-12-01T20:00:00Z");
  const run = (bars, t = T) => applyOwnerTransitionsV1({currentWavelength: cwAt(t, live), bars10m: bars, evaluationTimeMs: t, ownerAnchors: live});
  const calm = run([bar("2026-12-01T19:40:00Z", 7300)]).ownerNov29LowerDegree;
  for (const d of ["micro", "submicro"]) assert.deepEqual([calm[d].watching, calm[d].watchStatus], [true, "WATCHING"], d);
  assert.deepEqual([calm.micro.transitionState, calm.submicro.transitionState], ["CURRENT", "CONFIRMED"]);
  // Submicro: close 7223.25 (< 7223.50) on a closed bar; a close AT 7223.50 or a wick below does not count.
  assert.equal(run([bar("2026-12-01T19:40:00Z", 7223.5, {low: 7200})]).ownerTransitions.transitions.length, 0);
  assert.equal(run([bar("2026-12-01T19:20:00Z", 7200)]).ownerTransitions.transitions.length, 0); // before the arm time
  const sub = run([bar("2026-12-01T19:40:00Z", 7223.25)]);
  const sc = sub.ownerNov29LowerDegree.submicro;
  assert.equal(sc.transitionState, "PROPOSED_PENDING_OWNER");
  assert.equal(sc.transitionId, "submicro-w3-from-7223-50-20261201@2026-12-01T19:40:00.000Z");
  assert.deepEqual([sc.invalidation.rule, sc.invalidation.closePrice], ["10m close below 7223.50", 7223.25]);
  assert.deepEqual([sc.proposedAlternate.label, sc.proposedAlternate.alternateLabel, sc.proposedAlternate.alternateType],
    ["ALTERNATE PROPOSED, needs owner confirm", "Submicro W2 extending deeper (W3 not started)", "W2_EXTENDING"]);
  assert.deepEqual(sc.proposedAlternate.levels.map(l => [l.label, l.price]), [["0.618", 7133.25], ["0.786", 7077]]);
  assert.equal(sc.proposedAlternate.structuralReference, 7005.25);
  assert.equal(sub.ownerNov29LowerDegree.micro.transitionState, "CURRENT"); // Micro rule not broken
  // Micro: close below 6982.75.
  const mic = run([bar("2026-12-01T19:40:00Z", 6982.5)]).ownerNov29LowerDegree.micro;
  assert.equal(mic.transitionState, "PROPOSED_PENDING_OWNER");
  assert.deepEqual([mic.proposedAlternate.alternateType, mic.proposedAlternate.alternateLabel, mic.proposedAlternate.structuralReference],
    ["COUNT_INVALID", "Micro count invalid; Primary ⑤ in question, back to the 6899 structural reference", 6899]);
  // Watch levels verified: Submicro W2 retracement of 7005.25 -> 7340.50 (0.786 rounds to 7077.00, not 7076.75).
  const t = x => Math.round(x * 4) / 4;
  assert.deepEqual([t(7340.5 - 335.25 * 0.618), t(7340.5 - 335.25 * 0.786)], [7133.25, 7077]);
  // Alerts stay off by default (flag unset).
  assert.equal(transitionAlertsEnabled({}), false);
  // Alert message for these types names the structural reference and levels.
  const msg = buildTransitionAlert(sub.ownerTransitions.transitions[0], sub.ownerNov29LowerDegree).message;
  assert.ok(msg.includes("Structural reference 7005.25.") && msg.includes("Submicro W2 support watch: 7133.25 / 7077.00"), msg);
});

test("confirm W2_EXTENDING / COUNT_INVALID on the live file; decisionDate untouched, past cards byte-identical (re-review M1)", () => {
  const doc = clone(fileDoc);
  const decidedAtMs = Date.parse("2026-12-02T18:00:00Z");
  const r = applyTransitionDecision(doc, {transitionId: "submicro-w3-from-7223-50-20261201@2026-12-02T16:00:00.000Z", decision: "confirm", decidedAtMs, issueNumber: 11});
  assert.equal(r.ok, true, String(r.errors));
  const w2 = r.doc.anchors.find(a => a.id === "submicro-w2-low");
  assert.deepEqual([w2.status, w2.supersededFromUtc, w2.decisionDate, w2.cardRole], ["SUPERSEDED", "2026-12-02T18:00:00.000Z", "2026-12-01", "submicro.w2.low"]);
  assert.deepEqual(r.doc.transitionRules.find(x => x.id === "submicro-w3-from-7223-50-20261201").resultAnchorIds, {submicro: null});
  const before = loadOwnerAnchors(), after = loadOwnerAnchors({filePath: writeTmp("ext.json", r.doc)});
  assert.deepEqual(after.errors, []);
  const card = (a, t) => JSON.parse(JSON.stringify(buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: Date.parse(t), ownerAnchors: a})));
  assert.deepEqual(card(after, "2026-12-01T19:00:00Z"), card(before, "2026-12-01T19:00:00Z")); // past card unchanged
  assert.equal(card(after, "2026-12-02T18:00:00Z").submicro.stage, "W2_DOWN_DEVELOPING_NOT_COMPLETE"); // W2 extending from the decision
  const s = applyOwnerTransitionsV1({currentWavelength: cwAt(decidedAtMs, after), bars10m: [], evaluationTimeMs: decidedAtMs, ownerAnchors: after}).ownerNov29LowerDegree.submicro;
  assert.equal(s.transitionState, "CONFIRMED");
  // W2_COMPLETE_W3_UP confirm (Nov 30 replay) also leaves decisionDate alone on superseded anchors.
  const c = applyTransitionDecision(nov30Doc(), {transitionId: "micro-submicro-flat-to-w3-20261201@2026-12-01T16:00:00.000Z", decision: "confirm", decidedAtMs: Date.parse("2026-12-01T18:30:00Z")});
  assert.equal(c.doc.anchors.find(a => a.id === "submicro-w2-flat-a-low").decisionDate, "2026-11-30");
  // Micro COUNT_INVALID: decision recorded, anchors unchanged.
  const m = applyTransitionDecision(doc, {transitionId: "micro-w3-from-6982-75-20261201@2026-12-02T16:00:00.000Z", decision: "confirm", decidedAtMs, issueNumber: 12});
  assert.equal(m.ok, true, String(m.errors));
  assert.deepEqual(m.doc.anchors, doc.anchors);
  assert.deepEqual(m.doc.transitionRules.find(x => x.id === "micro-w3-from-6982-75-20261201").resultAnchorIds, {micro: "micro-w2-low-6982-75"});
});

test("alert recovery: failed send + failed state write -> a restart retries after the backoff (no permanent block, no double send)", async () => {
  resetTransitionAlertsForTests();
  const dir = fs.mkdtempSync(path.join(tmp, "rec-"));
  const statePath = path.join(dir, "alerts.json");
  const r = evaluateOwnerTransitionsV1({rules: [flatRule()], bars10m: DAY_BARS, evaluationTimeMs: KILL_CLOSE_MS});
  const env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES"};
  let sends = 0, fail = true;
  const send = async () => { sends++; return fail ? {ok: false, error: "network"} : {ok: true}; };
  const go = ms => dispatchTransitionAlertsV1({ownerTransitions: r, cards: {}, send, env, statePath, evaluationTimeMs: ms, nowMs: ms});
  // Attempt 1 fails and the state file cannot be written (simulated by deleting it right after).
  await go(KILL_CLOSE_MS);
  fs.rmSync(statePath, {force: true});
  resetTransitionAlertsForTests(); // restart
  assert.deepEqual((await go(KILL_CLOSE_MS + 60000)).skipped.map(x => x.reason), ["BACKOFF"]);
  fail = false;
  assert.equal((await go(KILL_CLOSE_MS + 5 * 60000)).sent.length, 1); // attempt 2 after the 5-min backoff
  fs.rmSync(statePath, {force: true});
  resetTransitionAlertsForTests(); // restart again, state lost: the sent marker prevents a resend
  assert.deepEqual((await go(KILL_CLOSE_MS + 30 * 60000)).skipped.map(x => x.reason), ["ALREADY_SENT"]);
  assert.equal(sends, 2);
  resetTransitionAlertsForTests();
});

test("a W5-end price off the 0.25 tick disables only the nesting transition", () => {
  const l = loadOwnerAnchors({filePath: writeTmp("w5-tick.json", withW5({price: 7600.1}))});
  assert.deepEqual(l.errors, []);
  const out = applyOwnerTransitionsV1({currentWavelength: cwAt(W5_MS, l), bars10m: [], evaluationTimeMs: W5_MS, ownerAnchors: l});
  assert.ok(out.ownerTransitions.errors.includes("submicro.w5.end:W5_END_PRICE_INVALID"));
  assert.ok(!out.ownerTransitions.transitions.some(t => t.kind === "NESTING"));
});

// ---- Follow-up: owner-confirmed COUNT_INVALID / W2_EXTENDING views ----
test("confirmed COUNT_INVALID: Micro shows INVALIDATED_CONFIRMED with 6899, no W3 targets, recount pending; past cards unchanged; a recount ends it", () => {
  const decidedAtMs = Date.parse("2026-12-02T18:00:00Z");
  const r = applyTransitionDecision(clone(fileDoc), {transitionId: "micro-w3-from-6982-75-20261201@2026-12-02T16:00:00.000Z", decision: "confirm", decidedAtMs, issueNumber: 12});
  assert.equal(r.ok, true, String(r.errors));
  const after = loadOwnerAnchors({filePath: writeTmp("ci.json", r.doc)}), before = loadOwnerAnchors();
  const kill = [bar("2026-12-02T16:00:00Z", 6982.5)];
  const view = (a, t, bars = kill) => JSON.parse(JSON.stringify(applyOwnerTransitionsV1({currentWavelength: cwAt(t, a), bars10m: bars, evaluationTimeMs: t, ownerAnchors: a})));
  const m = view(after, decidedAtMs).ownerNov29LowerDegree.micro;
  assert.deepEqual([m.transitionState, m.ownerCountStatus, m.structuralReference, m.levels.length, m.earlyWarning], ["CONFIRMED", "INVALIDATED_CONFIRMED", 6899, 0, null]);
  // Kept as history, not shown (A12 dual maps at this time: W3 extension + locked W2 retracement).
  assert.deepEqual(m.invalidatedCountLevels.map(l => l.price), [7141.5, 7190.5, 7239.25, 7398, 7511, 7654.5, 7813.25]);
  assert.deepEqual([m.retracementLevels, m.invalidatedRetracementLevels.map(l => l.price)], [[], [7216.25, 7155.5, 7106.75, 7057.75, 6987.75]]);
  assert.deepEqual([m.confirmedAlternate.alternateType, m.confirmedAlternate.recountPending, m.confirmedAlternate.decidedOn], ["COUNT_INVALID", true, "2026-12-02"]);
  assert.equal(m.confirmedAlternate.label, "Micro count invalid; Primary ⑤ in question, back to the 6899 structural reference");
  // Point in time: before the decision the alternate is only proposed; a day earlier the card is byte-identical.
  assert.equal(view(after, decidedAtMs - 60000).ownerNov29LowerDegree.micro.transitionState, "PROPOSED_PENDING_OWNER");
  const t0 = Date.parse("2026-12-01T19:00:00Z");
  assert.deepEqual(view(after, t0, []), view(before, t0, []));
  // Engine 6 advisory sees it; permission flags unchanged.
  const adv = buildEngine6AdvisoryContext({snapshot: {strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: view(after, decidedAtMs)}}}}});
  assert.deepEqual([adv.wave.ownerLowerDegreeTransition.micro.ownerCountStatus, adv.wave.ownerLowerDegreeTransition.micro.recountPending, adv.noPermissionCreated], ["INVALIDATED_CONFIRMED", true, true]);
  // The owner marks a recount (synthetic new Micro W2 slice from 12/03): the confirmed view ends there.
  const rc = clone(r.doc), RC = "2026-12-03T18:00:00Z";
  const cur = rc.anchors.find(a => a.id === "micro-w2-low-6982-75");
  Object.assign(cur, {status: "SUPERSEDED", supersededFromUtc: RC});
  rc.anchors.push({...cur, id: "micro-w2-low-synthetic-recount", status: "OWNER_APPROVED", price: 7000, dateAz: "2026-11-25", timeAz: "08:00", publishFromUtc: RC,
    supersededFromUtc: undefined, sourceId: "SYNTHETIC_RECOUNT"});
  delete rc.anchors.at(-1).supersededFromUtc;
  const recount = loadOwnerAnchors({filePath: writeTmp("ci-recount.json", rc)});
  assert.deepEqual(recount.errors, []);
  const mr = view(recount, Date.parse(RC)).ownerNov29LowerDegree.micro;
  assert.deepEqual([mr.ownerCountStatus, mr.confirmedAlternate, mr.levels.length > 0, mr.w2Low.price], ["CURRENT", undefined, true, 7000]);
  assert.equal(view(recount, Date.parse(RC) - 1).ownerNov29LowerDegree.micro.ownerCountStatus, "INVALIDATED_CONFIRMED");
});

test("confirmed W2_EXTENDING: Submicro W2-developing view keeps the owner watch levels 7133.25 / 7077.00", () => {
  const decidedAtMs = Date.parse("2026-12-02T18:00:00Z");
  const r = applyTransitionDecision(clone(fileDoc), {transitionId: "submicro-w3-from-7223-50-20261201@2026-12-02T16:00:00.000Z", decision: "confirm", decidedAtMs, issueNumber: 11});
  const after = loadOwnerAnchors({filePath: writeTmp("ext2.json", r.doc)});
  const s = applyOwnerTransitionsV1({currentWavelength: cwAt(decidedAtMs, after), bars10m: [], evaluationTimeMs: decidedAtMs, ownerAnchors: after}).ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.stage, s.transitionState, s.ownerCountStatus], ["W2_DOWN_DEVELOPING_NOT_COMPLETE", "CONFIRMED", "CURRENT"]);
  assert.deepEqual(s.confirmedAlternate.watchLevels.map(l => [l.label, l.price]), [["0.618", 7133.25], ["0.786", 7077]]);
  assert.deepEqual([s.confirmedAlternate.alternateType, s.confirmedAlternate.recountPending, s.confirmedAlternate.structuralReference], ["W2_EXTENDING", false, 7005.25]);
  assert.ok(s.levels.length > 0); // the W2 support ladder stays
  // Live file (no confirm): no confirmedAlternate on either card.
  const live = loadOwnerAnchors();
  const now = applyOwnerTransitionsV1({currentWavelength: cwAt(decidedAtMs, live), bars10m: [], evaluationTimeMs: decidedAtMs, ownerAnchors: live}).ownerNov29LowerDegree;
  assert.equal(now.submicro.confirmedAlternate, undefined);
  assert.equal(now.micro.confirmedAlternate, undefined);
});

test("COUNT_INVALID recount pending: advisory + wave-read never read Micro as W3; a nesting proposal cannot replace it", () => {
  const decidedAtMs = Date.parse("2026-12-02T18:00:00Z");
  const r = applyTransitionDecision(clone(fileDoc), {transitionId: "micro-w3-from-6982-75-20261201@2026-12-02T16:00:00.000Z", decision: "confirm", decidedAtMs, issueNumber: 12});
  // Plus an owner-marked Submicro W5 end that would otherwise propose "Micro W3 complete".
  const doc = clone(r.doc);
  doc.anchors.push(w5EndAnchor({publishFromUtc: "2026-12-03T17:00:00Z"}));
  const a = loadOwnerAnchors({filePath: writeTmp("ci-nest.json", doc)});
  assert.deepEqual(a.errors, []);
  const t = W5_MS;
  const cw = applyOwnerTransitionsV1({currentWavelength: cwAt(t, a), bars10m: [], evaluationTimeMs: t, ownerAnchors: a});
  const m = cw.ownerNov29LowerDegree.micro;
  assert.deepEqual([m.transitionState, m.ownerCountStatus, m.proposedAlternate], ["CONFIRMED", "INVALIDATED_CONFIRMED", null]);
  assert.ok(!cw.ownerTransitions.transitions.some(x => x.kind === "NESTING"));
  assert.ok(cw.ownerTransitions.errors.includes("NESTING_SKIPPED:MICRO_COUNT_INVALID_RECOUNT_PENDING"));
  const adv = buildEngine6AdvisoryContext({snapshot: {strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}}}).wave.ownerLowerDegreeTransition.micro;
  assert.deepEqual([adv.activeWave, adv.direction, adv.stage, adv.ownerCountStatus], [null, null, "COUNT_INVALID_RECOUNT_PENDING", "INVALIDATED_CONFIRMED"]);
  const snapshot = {ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: []}}, strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}};
  const wr = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: a}), {nowMs: t + 60000, since: "2026-12-03T00:00:00Z"});
  assert.deepEqual([wr.fibLevels.micro.activeWave, wr.fibLevels.micro.direction, wr.fibLevels.micro.stage], [null, null, "COUNT_INVALID_RECOUNT_PENDING"]);
  assert.deepEqual(wr.fibLevels.micro.levels, []);
  // Without the confirm, the same W5 end does propose the nesting transition (guard is specific).
  const d2 = clone(fileDoc); d2.anchors.push(w5EndAnchor({publishFromUtc: "2026-12-03T17:00:00Z"}));
  const a2 = loadOwnerAnchors({filePath: writeTmp("nest-only.json", d2)});
  assert.equal(applyOwnerTransitionsV1({currentWavelength: cwAt(t, a2), bars10m: [], evaluationTimeMs: t, ownerAnchors: a2}).ownerNov29LowerDegree.micro.transitionState, "PROPOSED_PENDING_OWNER");
});
