// Engine 22: Rule C1 count gate (owner 2026-12-07 08:10 AZ; "build count gate" 16:56 AZ). WAVE_RULES.md P10 (old 6a).
// countGate OK / KILLED / UNKNOWN: KILLED only from a closed 10m bar's close past a live owner kill line (stored, no
// reset on price), UNKNOWN on stale / missing data or a missing kill line, Replay point in time, one phone alert per
// transition (behind ENGINE22_TRANSITION_ALERTS_ENABLED). Engine 6 output unchanged. Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {applyCountGateV1, evaluateCountGateV1, countGateViewV1, countGateUnavailableV1, globexSessionV1, cardKillLineV1, cardIsLiveV1, cardMustHoldLineV1,
  buildCountGateAlert, countGateEvents, resetCountGateMemoryForTests, COUNT_GATE_SCHEMA} from "../logic/engine22/gate/countGateV1.js";
import {unavailableCountGateWithAlertV1} from "../logic/engine22/gate/countGateUnavailableAlertV1.js";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests} from "../logic/engine22/transition/transitionAlertsV1.js";
import {buildWaveReadInputsResponse, extractWaveReadState} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-gate-"));
const LIVE = loadOwnerAnchors();
const T = 600000, ms = x => Date.parse(x);
const OK_GUARD = {status: "OK"};
// Synthetic 10m tape: chop around 7250; `marks` = {barStartIso: close} (low = min(close, 7245)).
const tape = (fromIso, untilIso, marks = {}, px = 7250) => {
  const out = [], m = Object.fromEntries(Object.entries(marks).map(([k, v]) => [ms(k), v]));
  for (let t = ms(fromIso); t < ms(untilIso); t += T) {
    const c = m[t] ?? px;
    out.push({time: t / 1000, open: px, high: Math.max(px + 6, c), low: Math.min(px - 5, c), close: c});
  }
  return out;
};
const cw = (t, bars) => {
  const b = bars.filter(x => x.time * 1000 + T <= t), px = b.length ? b[b.length - 1].close : 7250;
  const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})},
    currentPrice: px, bars10m: b, evaluationTimeMs: t});
  return applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: LIVE});
};
const gate = (t, bars, {storePath = null, nowMs = t} = {}) => {
  if (!storePath) resetCountGateMemoryForTests();
  return applyCountGateV1({currentWavelength: cw(t, bars), bars10m: bars, evaluationTimeMs: t, storePath, nowMs, contractGuard: OK_GUARD});
};
const NOW = ms("2026-12-08T00:05:00Z"); // 12/07 17:05 AZ, Globex open (Mon 18:05 CT)
const BASE = tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z");

test("today 12/07 evening: OK; Minute (ii) and Submicro kill 10m close < 6982.50 checked; Micro / Minor not live", () => {
  const g = gate(NOW, BASE);
  assert.equal(g.schema, COUNT_GATE_SCHEMA);
  assert.deepEqual([g.status, g.reasons, g.dataAgeSec, g.lastClosed10mBarCloseUtc, g.publishedAtUtc], ["OK", [], 300, "2026-12-08T00:00:00Z", "2026-12-08T00:05:00Z"]);
  assert.deepEqual(g.degreesChecked.map(d => [d.degree, d.live, d.killLine, d.killType ?? null, d.state]),
    [["minor", false, null, null, "NOT_LIVE"], ["minute", true, 6982.5, "CLOSE_BELOW", "OK"], ["micro", false, null, null, "NOT_LIVE"], ["submicro", true, 6982.5, "CLOSE_BELOW", "OK"]]);
  assert.equal(g.degreesChecked[1].watchFromUtc, "2026-12-07T15:32:00Z");
  assert.deepEqual([g.removesPermissionOnly, g.noPermissionCreated, g.noExecution, g.alert], [true, true, true, undefined]);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(g)));
});

test("KILLED at the kill bar's close, not before; killedAtUtc = bar close (no backdating)", () => {
  const kb = "2026-12-08T01:00:00Z", bars = tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z", {[kb]: 6980});
  const close = ms(kb) + T;
  for (const t of [ms(kb), ms(kb) + 5 * 60000, close - 1]) assert.equal(gate(t, bars).status, "OK", new Date(t).toISOString());
  const g = gate(close, bars);
  assert.equal(g.status, "KILLED");
  assert.deepEqual(g.reasons, ["KILLED:minute", "KILLED:submicro"]);
  const m = g.degreesChecked.find(d => d.degree === "minute");
  assert.deepEqual([m.state, m.killedAtUtc, m.killBarStartUtc, m.killBarCloseUtc, m.killClose, m.killLine], ["KILLED", "2026-12-08T01:10:00Z", kb, "2026-12-08T01:10:00Z", 6980, 6982.5]);
  assert.equal(g.statusSinceUtc, "2026-12-08T01:10:00Z");
  // A wick below the line with a close above it is not a kill.
  assert.equal(gate(close, tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z").map(b => b.time * 1000 === ms(kb) ? {...b, low: 6970} : b)).status, "OK");
});

test("persistence: KILLED stays after price returns and after the kill bar leaves the bar window; no reset on price", () => {
  const store = path.join(tmp, "persist-count-gate.json"), kb = "2026-12-08T01:00:00Z";
  const bars = tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z", {[kb]: 6980});
  // At the close: KILLED, but not stored yet (finalisation 60 s); 60 s later it is stored.
  const atClose = gate(ms(kb) + T, bars, {storePath: store});
  assert.deepEqual([atClose.status, atClose.degreesChecked[1].killFinal, fs.existsSync(store) && Object.keys(JSON.parse(fs.readFileSync(store, "utf8")).kills).length],
    ["KILLED", false, 0]);
  assert.equal(gate(ms(kb) + T + 60000, bars, {storePath: store}).degreesChecked[1].killFinal, true);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(store, "utf8")).kills).length, 2);
  // Later (before the 12/08 13:12Z recount, which gives Submicro a new count): price back at 7250, and the window no longer holds the kill bar.
  const later = ms("2026-12-08T12:00:00Z"), window = tape("2026-12-08T04:00:00Z", "2026-12-08T12:30:00Z");
  const g = gate(later, window, {storePath: store});
  assert.equal(g.status, "KILLED");
  assert.deepEqual(g.degreesChecked.filter(d => d.state === "KILLED").map(d => [d.degree, d.killBarCloseUtc, d.killSource]),
    [["minute", "2026-12-08T01:10:00Z", "ES_10M_COMPLETED_OHLC"], ["submicro", "2026-12-08T01:10:00Z", "ES_10M_COMPLETED_OHLC"]]);
  // Replay before the kill bar closed still shows OK even though the store holds the kill (point in time).
  assert.equal(gate(ms(kb) + T - 1, tape("2026-12-07T15:00:00Z", "2026-12-08T01:00:00Z"), {storePath: store, nowMs: later}).status, "OK");
});

test("reset only by a new owner count: a later effective time (new count key) is OK again; the same count stays KILLED", () => {
  const kills = {};
  const bars = tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z", {"2026-12-08T01:00:00Z": 6980});
  const t = ms("2026-12-08T02:00:00Z"), v = cw(t, bars);
  const first = evaluateCountGateV1({cards: v.ownerNov29LowerDegree, ownerTransitions: v.ownerTransitions, contractGuard: OK_GUARD, bars10m: bars, evaluationTimeMs: t, stored: {kills}});
  assert.equal(first.gate.status, "KILLED");
  // Same count, price back up, kill bar gone from the bars: still KILLED from the store.
  const later = ms("2026-12-08T06:00:00Z"), calm = tape("2026-12-08T03:00:00Z", "2026-12-08T07:00:00Z");
  assert.equal(evaluateCountGateV1({cards: v.ownerNov29LowerDegree, bars10m: calm, evaluationTimeMs: later, stored: first.store}).gate.status, "KILLED");
  // Owner recount: new count with a later effective time for both dead degrees -> OK.
  const re = c => ({...c, killRule: {...c.killRule, proposedFromUtc: "2026-12-08T05:00:00Z", ownerApprovedFromUtc: "2026-12-08T05:00:00Z"}, recountFromUtc: "2026-12-08T05:00:00Z"});
  const cards = {...v.ownerNov29LowerDegree, minute: re(v.ownerNov29LowerDegree.minute), submicro: {...re(v.ownerNov29LowerDegree.submicro), waveEnd: {...v.ownerNov29LowerDegree.submicro.waveEnd, status: "DEVELOPING"}}};
  const r = evaluateCountGateV1({cards, bars10m: calm, evaluationTimeMs: later, stored: first.store});
  assert.equal(r.gate.status, "OK");
  // Only one degree recounted: still KILLED (every dead degree needs a new count).
  const half = {...v.ownerNov29LowerDegree, minute: re(v.ownerNov29LowerDegree.minute)};
  assert.deepEqual(evaluateCountGateV1({cards: half, bars10m: calm, evaluationTimeMs: later, stored: first.store}).gate.reasons, ["KILLED:submicro"]);
});

test("UNKNOWN: stale bars (> 20 min in session), no bars, missing cards, missing kill line, contract mismatch, anchor fallback", () => {
  const v = cw(NOW, BASE), cards = v.ownerNov29LowerDegree;
  const ev = (o = {}) => evaluateCountGateV1({cards, ownerTransitions: v.ownerTransitions, contractGuard: OK_GUARD, bars10m: BASE, evaluationTimeMs: NOW, ...o}).gate;
  const upTo = iso => BASE.filter(b => b.time * 1000 < ms(iso));
  assert.equal(ev({bars10m: upTo("2026-12-07T23:50:00Z")}).status, "OK"); // last bar 23:40Z closes 23:50Z: 15 min ago
  assert.equal(ev({bars10m: upTo("2026-12-07T23:40:00Z")}).status, "UNKNOWN"); // closes 23:40Z: 25 min ago
  const stale = ev({bars10m: upTo("2026-12-07T23:30:00Z")}); // last bar 23:20Z closes 23:30Z: 35 min ago
  assert.deepEqual([stale.status, stale.reasons, stale.dataAgeSec], ["UNKNOWN", ["ENGINE22_10M_BARS_STALE"], 2100]);
  assert.deepEqual(ev({bars10m: []}).reasons, ["NO_CLOSED_10M_BARS"]);
  assert.deepEqual(ev({cards: null}).reasons, ["ENGINE22_OWNER_CARDS_MISSING"]);
  assert.deepEqual(ev({contractGuard: {status: "CONTRACT_MISMATCH"}}).reasons, ["CONTRACT_MISMATCH_KILL_RULES_PAUSED"]);
  assert.deepEqual(ev({cards: {...cards, anchorSource: "FALLBACK_BUILT_IN"}}).reasons, ["OWNER_ANCHORS_FALLBACK_BUILT_IN"]);
  const noKill = ev({cards: {...cards, minute: {...cards.minute, killRule: null, kill: null}}});
  assert.deepEqual([noKill.status, noKill.reasons, noKill.degreesChecked.find(d => d.degree === "minute").missingReason], ["UNKNOWN", ["KILL_LINE_MISSING:minute"], "NO_KILL_RULE_ON_CARD"]);
  // KILLED wins over UNKNOWN (both block); reasons carry both.
  const both = evaluateCountGateV1({cards, bars10m: tape("2026-12-07T15:00:00Z", "2026-12-08T00:00:00Z", {"2026-12-07T23:00:00Z": 6970}), evaluationTimeMs: ms("2026-12-08T00:40:00Z"), contractGuard: OK_GUARD}).gate;
  assert.deepEqual([both.status, both.reasons], ["KILLED", ["KILLED:minute", "KILLED:submicro", "ENGINE22_10M_BARS_STALE"]]);
  // Fallback gates (Engine 22 failed / not ES) are UNKNOWN; the endpoint view of a missing / old gate is UNKNOWN.
  assert.deepEqual([countGateUnavailableV1("ENGINE22_WAVE_BUILD_FAILED", NOW).status, countGateViewV1(null, NOW).reasons], ["UNKNOWN", ["COUNT_GATE_NOT_IN_SNAPSHOT"]]);
  const old = countGateViewV1(ev(), NOW + 21 * 60000);
  assert.deepEqual([old.status, old.publishedStatus, old.reasons], ["UNKNOWN", "OK", ["SNAPSHOT_STALE"]]);
  assert.equal(countGateViewV1(ev(), NOW + 60000).status, "OK");
});

test("Globex session: halt and weekend are closed (no stale check); Sunday open gets a 20-min grace", () => {
  assert.deepEqual(globexSessionV1(ms("2026-12-07T22:30:00Z")), {open: false, openedAtMs: null}); // Mon 16:30 CT halt
  assert.equal(globexSessionV1(ms("2026-12-08T00:05:00Z")).openedAtMs, ms("2026-12-07T23:00:00Z"));
  assert.equal(globexSessionV1(ms("2026-12-12T18:00:00Z")).open, false); // Saturday
  const sun = ms("2026-12-13T23:10:00Z"); // Sun 17:10 CT, last bar Friday
  assert.equal(globexSessionV1(sun).openedAtMs, ms("2026-12-13T23:00:00Z"));
  const v = cw(NOW, BASE), fri = tape("2026-12-11T20:00:00Z", "2026-12-11T22:00:00Z");
  const ev = t => evaluateCountGateV1({cards: v.ownerNov29LowerDegree, contractGuard: OK_GUARD, bars10m: fri, evaluationTimeMs: t}).gate;
  assert.equal(ev(sun).status, "OK");
  assert.equal(ev(ms("2026-12-12T18:00:00Z")).status, "OK");
  assert.deepEqual(ev(ms("2026-12-13T23:25:00Z")).reasons, ["ENGINE22_10M_BARS_STALE"]);
});

test("Replay point in time: 12/06 Minute (iv) kill 7278.75 at 18:00 AZ -> KILLED at 21:35 AZ (case #13), never before the close", () => {
  const kb = "2026-12-07T00:50:00Z"; // 17:50 AZ bar, closes 18:00 AZ
  const bars = tape("2026-12-06T22:30:00Z", "2026-12-07T05:00:00Z", {[kb]: 7270}, 7290);
  // Before the kill bar closed: no kill, but the 12/06 Minor 1 (W1 up developing) card carried no kill line -> UNKNOWN
  // (stand down), never KILLED before the close.
  const before = gate(ms("2026-12-07T00:59:00Z"), bars);
  assert.deepEqual([before.status, before.reasons], ["UNKNOWN", ["KILL_LINE_MISSING:minor"]]);
  assert.deepEqual(before.degreesChecked.filter(d => d.live).map(d => [d.degree, d.state]), [["minor", "KILL_LINE_MISSING"], ["minute", "OK"], ["submicro", "OK"]]);
  const at = gate(ms("2026-12-07T04:35:00Z"), bars); // 21:35 AZ, when the paper SHORT opened
  assert.equal(at.status, "KILLED");
  const m = at.degreesChecked.find(d => d.degree === "minute");
  assert.deepEqual([m.killLine, m.killBarCloseUtc, m.killClose], [7278.75, "2026-12-07T01:00:00Z", 7270]);
  // The 12/07 recount (from 15:32Z) is a new count: OK on a calm tape.
  assert.equal(gate(ms("2026-12-07T16:00:00Z"), [...bars, ...tape("2026-12-07T05:00:00Z", "2026-12-07T16:00:00Z", {}, 7250)]).status, "OK");
});

test("card waveEnd KILLED (#662) and A11 kill transitions count; NESTING / W3_END proposals do not", () => {
  const v = cw(NOW, BASE), c = v.ownerNov29LowerDegree;
  const sub = {...c.submicro, waveEnd: {...c.submicro.waveEnd, status: "KILLED", statusChangedAtUtc: "2026-12-07T22:10:00Z", statusBar: {startUtc: "2026-12-07T22:00:00Z", close: 6981}}};
  // The kill bar has left the gate's window: the card's KILLED is trusted. With the bar in the window closing 7250, it is a revised bar: ignored.
  const noBar = BASE.filter(b => b.time * 1000 !== ms("2026-12-07T22:00:00Z"));
  const g = evaluateCountGateV1({cards: {...c, submicro: sub}, contractGuard: OK_GUARD, bars10m: noBar, evaluationTimeMs: NOW}).gate;
  assert.deepEqual([g.status, g.reasons, g.degreesChecked.find(d => d.degree === "submicro").killSource], ["KILLED", ["KILLED:submicro"], "CARD_WAVE_END_KILLED"]);
  assert.equal(evaluateCountGateV1({cards: {...c, submicro: sub}, contractGuard: OK_GUARD, bars10m: BASE, evaluationTimeMs: NOW}).gate.status, "OK");
  const tr = kind => ({transitions: [{id: "x", ruleId: "r", kind, degrees: ["minute"], transitionState: "PROPOSED_PENDING_OWNER",
    invalidation: {barStartUtc: "2026-12-07T21:00:00Z", observedAtUtc: "2026-12-07T21:10:00Z", closePrice: 7500, rule: "10m close above 7499"}}]});
  assert.equal(evaluateCountGateV1({cards: c, ownerTransitions: tr(undefined), contractGuard: OK_GUARD, bars10m: BASE, evaluationTimeMs: NOW}).gate.status, "KILLED");
  for (const k of ["NESTING", "W3_END"]) assert.equal(evaluateCountGateV1({cards: c, ownerTransitions: tr(k), contractGuard: OK_GUARD, bars10m: BASE, evaluationTimeMs: NOW}).gate.status, "OK");
});

test("kill line reader: type from the rule text, 10m only", () => {
  assert.deepEqual(cardKillLineV1({killRule: {price: 7315.5, rule: "10m close below 7315.50", armedFromUtc: "2026-12-03T22:44:00Z"}}),
    {price: 7315.5, type: "CLOSE_BELOW", timeframe: "10m", rule: "10m close below 7315.50", watchFromUtc: "2026-12-03T22:44:00Z"});
  assert.deepEqual(cardKillLineV1({killRule: {price: 7000, timeframe: "1h", type: "CLOSE_BELOW", armedFromUtc: "2026-12-03T22:44:00Z"}}), {missing: "KILL_TIMEFRAME_NOT_10M"});
});

test("phone alert: once per transition into KILLED / UNKNOWN, never for OK, flag off = nothing, live only, no buy/sell", async () => {
  resetTransitionAlertsForTests();
  const sent = [], send = async m => { sent.push(m); return {ok: true}; };
  const env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES"}, statePath = path.join(tmp, "alerts.json");
  const store = path.join(tmp, "alert-count-gate.json"), kb = "2026-12-08T01:00:00Z";
  const bars = tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z", {[kb]: 6980});
  const run = async (t, g, e = env) => dispatchTransitionAlertsV1({countGate: g, env: e, send, statePath, evaluationTimeMs: t, nowMs: t, log: () => {}});
  const ok = gate(NOW, BASE, {storePath: store});
  assert.deepEqual([countGateEvents(ok), (await run(NOW, ok)).sent], [[], []]);
  // At the bar close: KILLED but the alert waits for the kill to be final (close + 60 s).
  const t0 = ms(kb) + T, k0 = gate(t0, bars, {storePath: store});
  assert.deepEqual([k0.status, k0.alert.ready, k0.alert.waitReason, (await run(t0, k0)).sent], ["KILLED", false, "KILL_NOT_FINAL_UNTIL_CLOSE_PLUS_60S", []]);
  const t1 = t0 + 60000, k1 = gate(t1, bars, {storePath: store});
  assert.deepEqual((await run(t1, k1, {})).sent, []); // flag off
  assert.deepEqual((await run(t1, k1)).sent, ["COUNT_GATE:KILLED:minute@6982.50@2026-12-07T15:32:00Z+submicro@6982.50@2026-12-07T15:32:00Z"]);
  const k2 = gate(t1 + T, bars, {storePath: store});
  assert.deepEqual((await run(t1 + T, k2)).skipped.map(x => x.reason), ["ALREADY_SENT"]);
  assert.equal(sent.length, 1);
  assert.match(sent[0].title, /NO NEW TRADES – recount needed/);
  assert.match(sent[0].message, /Minute: 10m close 6980\.00 past kill 6982\.50 \(bar closed 18:10 AZ\)/);
  // Replay of the same moment never alerts.
  assert.deepEqual((await dispatchTransitionAlertsV1({countGate: k1, env, send, statePath, evaluationTimeMs: t1, nowMs: t1 + 3600000})).skipped.map(x => x.reason), ["NOT_LIVE_EVALUATION"]);
  // UNKNOWN episode: debounced (>= 2 live runs and >= 5 min), then one alert; a new episode alerts again.
  const st2 = path.join(tmp, "unknown-count-gate.json");
  const u = t => gate(t, BASE.filter(b => b.time * 1000 < ms("2026-12-07T23:20:00Z")), {storePath: st2});
  const u1 = u(NOW), u2 = u(NOW + 2 * 60000), u3 = u(NOW + T);
  assert.deepEqual([u1.status, u1.alert.ready, u2.alert.ready, u3.alert.ready, u3.alert.runs, u3.statusSinceUtc], ["UNKNOWN", false, false, true, 3, "2026-12-08T00:05:00Z"]);
  assert.deepEqual([(await run(NOW, u1)).sent, (await run(NOW + 2 * 60000, u2)).sent], [[], []]);
  assert.equal((await run(NOW + T, u3)).sent.length, 1);
  assert.deepEqual((await run(NOW + 2 * T, u(NOW + 2 * T))).sent, []);
  assert.match(sent[1].title, /NO NEW TRADES – count data unknown/);
  gate(NOW + 3 * T, BASE, {storePath: st2}); // OK again
  const stale = t => gate(t, BASE.filter(b => b.time * 1000 < ms("2026-12-07T23:50:00Z")), {storePath: st2});
  stale(NOW + 7 * T);
  const u5 = stale(NOW + 8 * T);
  assert.deepEqual([u5.statusSinceUtc, u5.alert.ready], ["2026-12-08T01:15:00Z", true]);
  assert.equal((await run(NOW + 8 * T, u5)).sent.length, 1);
  for (const m of sent) assert.ok(!/\b(buy|sell|long entry|short entry)\b/i.test(`${m.title} ${m.message}`));
  assert.ok(!JSON.stringify(sent).includes("token") && !JSON.stringify(sent).includes("user key"));
  assert.match(buildCountGateAlert({status: "UNKNOWN", gate: {reasons: ["NO_CLOSED_10M_BARS"]}}).message, /UNKNOWN: NO_CLOSED_10M_BARS/);
});

test("Sentinel #672 (1): W2_DOWN_DEVELOPING_NOT_COMPLETE is live; 12/03 23:30Z Submicro kill 7318.00 is checked", () => {
  assert.equal(cardIsLiveV1({activeWave: "W2", stage: "W2_DOWN_DEVELOPING_NOT_COMPLETE"}), true);
  assert.equal(cardIsLiveV1({activeWave: "W5", stage: "W5_COMPLETE_PARENT_W1_END"}), false);
  const t = ms("2026-12-03T23:30:00Z"), kb = "2026-12-03T23:10:00Z";
  const bars = tape("2026-12-03T20:00:00Z", "2026-12-04T01:00:00Z", {[kb]: 7310}, 7330);
  const v = cw(t, bars), sub = v.ownerNov29LowerDegree.submicro;
  assert.equal(sub.stage, "W2_DOWN_DEVELOPING_NOT_COMPLETE");
  const g = evaluateCountGateV1({cards: v.ownerNov29LowerDegree, contractGuard: OK_GUARD, bars10m: bars, evaluationTimeMs: t}).gate;
  const d = g.degreesChecked.find(x => x.degree === "submicro");
  assert.deepEqual([d.live, d.killLine, d.state, d.killBarCloseUtc], [true, 7318, "KILLED", "2026-12-03T23:20:00Z"]);
  assert.equal(g.status, "KILLED");
});

test("Sentinel #672 (2): one failed bar fetch is not UNKNOWN (last close kept in the store); 20 min without bars is", () => {
  const store = path.join(tmp, "flaky-count-gate.json");
  assert.equal(gate(NOW, BASE, {storePath: store}).status, "OK");
  const blip = gate(NOW + T, [], {storePath: store});
  assert.deepEqual([blip.status, blip.lastClosed10mBarSource, blip.lastClosed10mBarCloseUtc, blip.dataAgeSec], ["OK", "GATE_STORE", "2026-12-08T00:00:00Z", 900]);
  assert.deepEqual(gate(NOW + 2 * T, [], {storePath: store}).reasons, ["ENGINE22_10M_BARS_STALE"]);
  // Replay never reads the live store's last bar.
  assert.deepEqual(gate(NOW + T, [], {storePath: store, nowMs: NOW + 5 * 3600000}).reasons, ["NO_CLOSED_10M_BARS"]);
});

test("Sentinel #672 (3): unreadable / other-schema store -> UNKNOWN COUNT_GATE_STORE_UNREADABLE and never overwritten", () => {
  for (const [name, body] of [["bad.json", "{not json"], ["other.json", JSON.stringify({schema: "x.v1", kills: {}})]]) {
    const store = path.join(tmp, `corrupt-${name}`);
    fs.writeFileSync(store, body);
    const g = gate(NOW, BASE, {storePath: store});
    assert.deepEqual([g.status, g.reasons], ["UNKNOWN", ["COUNT_GATE_STORE_UNREADABLE"]]);
    const kb = "2026-12-08T01:00:00Z";
    const k = gate(ms(kb) + T + 60000, tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z", {[kb]: 6980}), {storePath: store});
    assert.deepEqual([k.status, k.reasons], ["KILLED", ["KILLED:minute", "KILLED:submicro", "COUNT_GATE_STORE_UNREADABLE"]]);
    assert.equal(fs.readFileSync(store, "utf8"), body);
  }
});

test("Sentinel #672 (A, final): corrupt store -> one alert across separate snapshot processes; a new corruption alerts again", async () => {
  const store = path.join(tmp, "corrupt-alert-count-gate.json"), statePath = path.join(tmp, "corrupt-alerts.json"), body = "{broken";
  fs.writeFileSync(store, body);
  const sent = [], send = async m => { sent.push(m); return {ok: true}; };
  // Each run = a fresh process: module memory and the alert module's in-memory dedupe reset; only files carry over.
  const run = async t => {
    resetCountGateMemoryForTests(); resetTransitionAlertsForTests();
    const g = applyCountGateV1({currentWavelength: cw(t, BASE), bars10m: BASE, evaluationTimeMs: t, storePath: store, nowMs: t, contractGuard: OK_GUARD});
    await dispatchTransitionAlertsV1({countGate: g, env: {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES"}, send, statePath, evaluationTimeMs: t, nowMs: t, log: () => {}});
    return g;
  };
  const gs = [];
  for (let i = 0; i < 3; i++) gs.push(await run(NOW + i * 3 * 60000));
  for (const g of gs) assert.deepEqual([g.status, g.reasons, g.alert.ready], ["UNKNOWN", ["COUNT_GATE_STORE_UNREADABLE"], true]);
  assert.equal(new Set(gs.map(g => g.alert.id)).size, 1);
  assert.match(gs[0].alert.id, /^COUNT_GATE:UNKNOWN:COUNT_GATE_STORE_UNREADABLE:[0-9a-f]{16}$/);
  assert.equal(sent.length, 1);
  assert.match(sent[0].message, /COUNT_GATE_STORE_UNREADABLE/);
  assert.equal(fs.readFileSync(store, "utf8"), body);
  // A different corruption: new fingerprint -> one more alert.
  fs.writeFileSync(store, JSON.stringify({schema: "other.v1"}));
  const g2 = await run(NOW + 10 * 60000);
  assert.notEqual(g2.alert.id, gs[0].alert.id);
  assert.equal(sent.length, 2);
  await run(NOW + 13 * 60000);
  assert.equal(sent.length, 2);
  // Replay never makes it ready.
  resetCountGateMemoryForTests();
  assert.equal(applyCountGateV1({currentWavelength: cw(NOW, BASE), bars10m: BASE, evaluationTimeMs: NOW, storePath: store, nowMs: NOW + 5 * 3600000, contractGuard: OK_GUARD}).alert?.ready ?? false, false);
});

test("Sentinel #672 re-review (B): UNKNOWN runs count snapshot times, not gate calls (3 ES strategies per snapshot)", () => {
  const store = path.join(tmp, "runs-count-gate.json"), bars = BASE.filter(b => b.time * 1000 < ms("2026-12-07T23:20:00Z"));
  const at = t => [1, 2, 3].map(() => gate(t, bars, {storePath: store})).at(-1);
  assert.deepEqual([at(NOW).alert.runs, at(NOW + 5 * 60000).alert.runs], [1, 2]);
  assert.equal(at(NOW + 5 * 60000).alert.ready, true);
});

test("Sentinel #672 (4, 6): A11 kills of a replaced count never count; a bar closing after the watch time counts even if it started before", () => {
  const v = cw(NOW, BASE), c = v.ownerNov29LowerDegree;
  const tr = obs => ({transitions: [{id: "x", ruleId: "r", degrees: ["minute"], transitionState: "PROPOSED_PENDING_OWNER",
    invalidation: {barStartUtc: new Date(ms(obs) - T).toISOString(), observedAtUtc: obs, closePrice: 7300, rule: "10m close below 7315.50"}}]});
  assert.equal(evaluateCountGateV1({cards: c, ownerTransitions: tr("2026-12-04T18:00:00Z"), contractGuard: OK_GUARD, bars10m: BASE, evaluationTimeMs: NOW}).gate.status, "OK");
  assert.equal(evaluateCountGateV1({cards: c, ownerTransitions: tr("2026-12-07T15:40:00Z"), contractGuard: OK_GUARD, bars10m: BASE, evaluationTimeMs: NOW}).gate.status, "KILLED");
  // Minute (ii) watched from 15:32Z (proposed time, before the 15:46Z owner OK): the 15:30Z bar closes 15:40Z -> counts.
  const bars = tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z", {"2026-12-07T15:30:00Z": 6980, "2026-12-07T15:20:00Z": 6970});
  const g = evaluateCountGateV1({cards: c, contractGuard: OK_GUARD, bars10m: bars, evaluationTimeMs: NOW}).gate;
  assert.deepEqual(g.degreesChecked.filter(d => d.live).map(d => [d.degree, d.watchFromUtc, d.killBarStartUtc, d.killBarCloseUtc]),
    [["minute", "2026-12-07T15:32:00Z", "2026-12-07T15:30:00Z", "2026-12-07T15:40:00Z"], ["submicro", "2026-12-07T15:32:00Z", "2026-12-07T15:30:00Z", "2026-12-07T15:40:00Z"]]);
});

test("Sentinel #672 (5): Engine 22 build failure / GATE_ERROR UNKNOWN alerts once per episode, debounced", async () => {
  const store = path.join(tmp, "unavail-count-gate.json"), calls = [];
  const dispatch = a => { calls.push(a.countGate.alert.id); return Promise.resolve({}); };
  const g = t => unavailableCountGateWithAlertV1({reason: "ENGINE22_WAVE_BUILD_FAILED", evaluationTimeMs: t, storePath: store, nowMs: t, dispatch});
  const a = g(NOW), b = g(NOW + 2 * 60000), c = g(NOW + T);
  assert.deepEqual([a.status, a.reasons, a.alert.ready, b.alert.ready, c.alert.ready, c.statusSinceUtc], ["UNKNOWN", ["ENGINE22_WAVE_BUILD_FAILED"], false, false, true, "2026-12-08T00:05:00Z"]);
  assert.deepEqual(calls, ["COUNT_GATE:UNKNOWN:2026-12-08T00:05:00Z"]);
  // Replay: no episode, no alert.
  const r = unavailableCountGateWithAlertV1({reason: "X", evaluationTimeMs: NOW, storePath: store, nowMs: NOW + 5 * 3600000, dispatch});
  assert.deepEqual([r.alert.ready, calls.length], [false, 1]);
  // GATE_ERROR path of applyCountGateV1 carries the same episode tracking.
  const e = applyCountGateV1({currentWavelength: {get ownerNov29LowerDegree() { throw new Error("boom"); }}, evaluationTimeMs: NOW + 2 * T, nowMs: NOW + 2 * T, storePath: store});
  assert.deepEqual([e.status, e.reasons, e.alert.ready], ["UNKNOWN", ["GATE_ERROR: boom"], true]);
});

test("wave-read-inputs: countGate from the snapshot; UNKNOWN when the snapshot is stale or unavailable", () => {
  const g = gate(NOW, BASE), v = cw(NOW, BASE);
  const snapshot = {now: new Date(NOW).toISOString(), strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: v, countGate: g}}}};
  const state = extractWaveReadState({snapshot, ownerAnchors: LIVE});
  assert.equal(state.status, "OK");
  const body = buildWaveReadInputsResponse(state, {nowMs: NOW + 60000});
  assert.deepEqual([body.countGate.status, body.countGate.snapshotAgeSec, body.countGate.degreesChecked.length], ["OK", 60, 4]);
  assert.equal(buildWaveReadInputsResponse(state, {nowMs: NOW + 25 * 60000}).countGate.status, "UNKNOWN");
  assert.equal(buildWaveReadInputsResponse({status: "UNAVAILABLE", reason: "SNAPSHOT_NOT_READY"}).countGate.status, "UNKNOWN");
});

test("Engine 6 permission byte-identical with or without the countGate field", () => {
  const v = cw(NOW, BASE), g = gate(NOW, BASE);
  const killed = gate(ms("2026-12-08T01:10:00Z"), tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z", {"2026-12-08T01:00:00Z": 6980}));
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  const e22 = cg => ({currentWavelength: v, ...(cg ? {countGate: cg} : {})});
  const snap = x => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: x}}});
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const cg of [g, killed, countGateUnavailableV1("X", NOW)]) {
    assert.deepEqual(computeTradePermission({...base, engine22: e22(cg), snapshot: snap(e22(cg))}), computeTradePermission({...base, engine22: e22(null), snapshot: snap(e22(null))}));
    for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
      assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: e22(cg), snapshot: snap(e22(cg))}, setup}),
        computeEngine6Permission({strategyId, market: {engine22: e22(null), snapshot: snap(e22(null))}, setup}), strategyId);
  }
});

// ---- Owner 12/08 07:58 AZ ("stop new trades until wave count is fixed"; WAVE_RULES.md P5.5 / P10): a broken must hold, a 10m close
// past it at any degree, stops new trades (KILLED) until the owner fixes the count; a wick alone never does. Cards from 13:12Z 12/08.
const T1208 = "2026-12-08T15:00:00Z"; // 08:00 AZ, Tuesday Globex open
const TAPE1208 = (marks = {}) => tape("2026-12-07T15:00:00Z", "2026-12-08T17:00:00Z", marks);

test("12/08 cards: OK; Minute kill 6982.50 + MUST HOLD 7209.50 checked, Submicro kill 7209.50 checked", () => {
  const t = ms("2026-12-08T14:05:00Z"), g = gate(t, TAPE1208());
  assert.equal(g.status, "OK");
  const m = g.degreesChecked.find(d => d.degree === "minute"), s = g.degreesChecked.find(d => d.degree === "submicro");
  assert.deepEqual([m.live, m.killLine, m.state, m.mustHold.price, m.mustHold.type, m.mustHold.watchFromUtc, m.mustHold.state],
    [true, 6982.5, "OK", 7209.5, "CLOSE_BELOW", "2026-12-08T13:12:00Z", "HOLDING"]);
  assert.deepEqual([s.live, s.killLine, s.killType, s.watchFromUtc, s.state, s.mustHold], [true, 7209.5, "CLOSE_BELOW", "2026-12-08T13:12:00Z", "OK", undefined]);
});

test("(a) Submicro kill 7209.50: a 10m close below -> KILLED at the bar close (Minute must hold BROKEN too); not before the close", () => {
  const bars = TAPE1208({[T1208]: 7205}), close = ms(T1208) + T;
  for (const t of [ms(T1208), close - 1]) assert.equal(gate(t, bars).status, "OK");
  const g = gate(close, bars);
  assert.deepEqual([g.status, g.reasons, g.statusSinceUtc], ["KILLED", ["KILLED:minute", "KILLED:submicro"], "2026-12-08T15:10:00Z"]);
  const s = g.degreesChecked.find(d => d.degree === "submicro"), m = g.degreesChecked.find(d => d.degree === "minute");
  assert.deepEqual([s.killKind, s.firedLine, s.killClose, s.killBarCloseUtc, s.killSource], ["KILL_LINE", 7209.5, 7205, "2026-12-08T15:10:00Z", "ES_10M_COMPLETED_OHLC"]);
  // Minute: its kill line stays 6982.50; the must hold fired.
  assert.deepEqual([m.killLine, m.killKind, m.firedLine, m.killClose, m.mustHold.state, m.mustHold.brokenAtUtc], [6982.5, "MUST_HOLD", 7209.5, 7205, "BROKEN", "2026-12-08T15:10:00Z"]);
  assert.match(g.label, /minute 10m close 7205\.00 past must hold 7209\.50; submicro 10m close 7205\.00 past 7209\.50/);
  const a = buildCountGateAlert({status: "KILLED", gate: g});
  assert.match(a.message, /Minute: 10m close 7205\.00 past must hold 7209\.50 \(bar closed 08:10 AZ\)/);
  assert.match(a.message, /Submicro: 10m close 7205\.00 past kill 7209\.50/);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(g) + a.message));
});

test("(b) Minute mustHold BROKEN counts on its own (Minute kill line stays 6982.50): from the bars, from the card status, from the store", () => {
  const bars = TAPE1208({[T1208]: 7205}), t = ms(T1208) + T + 60000, v = cw(t, bars);
  const minuteOnly = {...v.ownerNov29LowerDegree, submicro: null};
  assert.equal(v.ownerNov29LowerDegree.minute.mustHold.status, "BROKEN"); // the card's own evaluation (#681)
  const first = evaluateCountGateV1({cards: minuteOnly, contractGuard: OK_GUARD, bars10m: bars, evaluationTimeMs: t, stored: {kills: {}}});
  assert.deepEqual([first.gate.status, first.gate.reasons], ["KILLED", ["KILLED:minute"]]);
  const m = first.gate.degreesChecked.find(d => d.degree === "minute");
  assert.deepEqual([m.killLine, m.killKind, m.firedLine, m.killFinal], [6982.5, "MUST_HOLD", 7209.5, true]);
  const mhKeys = Object.values(first.store.kills).filter(k => k.killKind === "MUST_HOLD");
  assert.deepEqual(mhKeys.map(k => [k.degree, k.killLine, k.killBarCloseUtc]), [["minute", 7209.5, "2026-12-08T15:10:00Z"]]);
  // Card status alone (bars no longer hold the break, empty store).
  const later = ms("2026-12-08T20:00:00Z"), calm = tape("2026-12-08T16:00:00Z", "2026-12-08T21:00:00Z");
  const byCard = evaluateCountGateV1({cards: minuteOnly, contractGuard: OK_GUARD, bars10m: calm, evaluationTimeMs: later, stored: {kills: {}}}).gate;
  assert.deepEqual([byCard.status, byCard.degreesChecked.find(d => d.degree === "minute").killSource], ["KILLED", "CARD_MUST_HOLD_BROKEN"]);
  // Store alone (card back to WATCHING, bars without the break): still KILLED, no reset on price.
  const watching = {...minuteOnly, minute: {...minuteOnly.minute, mustHold: {...minuteOnly.minute.mustHold, status: "WATCHING", brokenAtUtc: undefined, brokenBar: undefined}}};
  const byStore = evaluateCountGateV1({cards: watching, contractGuard: OK_GUARD, bars10m: calm, evaluationTimeMs: later, stored: first.store}).gate;
  assert.deepEqual([byStore.status, byStore.degreesChecked.find(d => d.degree === "minute").killSource], ["KILLED", "MUST_HOLD_ES_10M_COMPLETED_OHLC"]);
  // Owner fixes the count (new must hold / later time) -> OK.
  const fixed = {...watching, minute: {...watching.minute, recountFromUtc: "2026-12-08T19:00:00Z", mustHold: {...watching.minute.mustHold, price: 7150}}};
  assert.equal(evaluateCountGateV1({cards: fixed, contractGuard: OK_GUARD, bars10m: calm, evaluationTimeMs: later, stored: first.store}).gate.status, "OK");
});

test("wick only below 7209.50 (close held above): BREACHED_BY_WICK on both cards, gate stays OK", () => {
  const bars = TAPE1208().map(b => b.time * 1000 === ms(T1208) ? {...b, low: 7200, close: 7215} : b), t = ms(T1208) + T + 60000;
  const v = cw(t, bars);
  assert.deepEqual([v.ownerNov29LowerDegree.minute.mustHold.status, v.ownerNov29LowerDegree.submicro.status], ["BREACHED_BY_WICK", "HARD_LIMIT_BREACHED_BY_WICK"]);
  const g = gate(t, bars);
  assert.deepEqual([g.status, g.reasons], ["OK", []]);
  assert.equal(g.degreesChecked.find(d => d.degree === "minute").mustHold.state, "BREACHED_BY_WICK");
});

test("must hold reader: none = null; unreadable must hold on a live card = UNKNOWN (stand down)", () => {
  assert.equal(cardMustHoldLineV1({activeWave: "W3"}), null);
  assert.deepEqual(cardMustHoldLineV1({mustHold: {price: 7209.5, timeframe: "10m", rule: "10m close below 7209.50"}, recountFromUtc: "2026-12-08T13:12:00Z"}),
    {price: 7209.5, type: "CLOSE_BELOW", timeframe: "10m", rule: "10m close below 7209.50", watchFromUtc: "2026-12-08T13:12:00Z", cardStatus: null});
  assert.equal(cardMustHoldLineV1({mustHold: {price: 7209.5, type: "CLOSE_BELOW", timeframe: "5m"}, recountFromUtc: "2026-12-08T13:12:00Z"}).missing, "MUST_HOLD_TIMEFRAME_NOT_10M");
  const t = ms("2026-12-08T14:05:00Z"), v = cw(t, TAPE1208());
  const bad = {...v.ownerNov29LowerDegree, minute: {...v.ownerNov29LowerDegree.minute, mustHold: {price: null}}};
  const g = evaluateCountGateV1({cards: bad, contractGuard: OK_GUARD, bars10m: TAPE1208(), evaluationTimeMs: t}).gate;
  assert.deepEqual([g.status, g.reasons], ["UNKNOWN", ["MUST_HOLD_UNREADABLE:minute"]]);
});

test("Sentinel #672 @8285fe0: a must-hold close revised within 60 s leaves no kill (card store, gate store, no alert)", () => {
  const touchStore = path.join(tmp, "revised-touches.json"), gateStore = path.join(tmp, "revised-count-gate.json");
  const close = ms(T1208) + T, bad = TAPE1208({[T1208]: 7205});
  const revised = TAPE1208().map(b => b.time * 1000 === ms(T1208) ? {...b, low: 7205, close: 7215} : b); // same bar, close revised above 7209.50
  const cwS = (t, bars) => {
    const b = bars.filter(x => x.time * 1000 + T <= t), px = b[b.length - 1].close;
    const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
      ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})},
      currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath: touchStore});
    return applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: LIVE});
  };
  const g = (t, bars) => applyCountGateV1({currentWavelength: cwS(t, bars), bars10m: bars, evaluationTimeMs: t, storePath: gateStore, nowMs: t, contractGuard: OK_GUARD});
  // 30 s after the close: shown (KILLED, card BROKEN) but nothing final, nothing stored, no alert.
  const t1 = close + 30000, v1 = cwS(t1, bad);
  assert.equal(v1.ownerNov29LowerDegree.minute.mustHold.status, "BROKEN");
  const g1 = g(t1, bad);
  assert.deepEqual([g1.status, g1.degreesChecked.filter(d => d.state === "KILLED").map(d => [d.degree, d.killFinal])], ["KILLED", [["minute", false], ["submicro", false]]]);
  assert.deepEqual(countGateEvents(g1), []);
  assert.ok(!JSON.stringify(JSON.parse(fs.readFileSync(touchStore, "utf8"))).includes('"close":{"barStartUtc"'), "card close event not stored before close + 60 s");
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(gateStore, "utf8")).kills).length, 0);
  // The gate ignores a card BROKEN that its own closed bars contradict (same bar, close not past the line).
  const contra = evaluateCountGateV1({cards: {...v1.ownerNov29LowerDegree, submicro: null}, contractGuard: OK_GUARD, bars10m: revised, evaluationTimeMs: t1, stored: {kills: {}}}).gate;
  assert.deepEqual([contra.status, contra.degreesChecked.find(d => d.degree === "minute").mustHold.state], ["OK", "HOLDING"]);
  // 90 s after the close the bar is revised to 7215: both degrees OK (only the wick flag remains), no kill stored, no alert.
  const t2 = close + 90000, v2 = cwS(t2, revised);
  assert.deepEqual([v2.ownerNov29LowerDegree.minute.mustHold.status, v2.ownerNov29LowerDegree.submicro.status], ["BREACHED_BY_WICK", "HARD_LIMIT_BREACHED_BY_WICK"]);
  const g2 = g(t2, revised);
  assert.deepEqual([g2.status, g2.reasons, countGateEvents(g2)], ["OK", [], []]);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(gateStore, "utf8")).kills).length, 0);
  // Later, with the bar out of the window, still OK (nothing permanent was kept).
  const t3 = ms("2026-12-08T20:00:00Z"), calm = tape("2026-12-08T16:00:00Z", "2026-12-08T21:00:00Z");
  assert.equal(g(t3, calm).status, "OK");
  // Control: an unrevised close is stored by both ends 60 s after the close and stays KILLED after the bar leaves the window.
  fs.rmSync(touchStore, {force: true}); fs.rmSync(gateStore, {force: true});
  const t4 = close + 60000, g4 = g(t4, bad);
  assert.deepEqual([g4.status, g4.degreesChecked.find(d => d.degree === "minute").killFinal], ["KILLED", true]);
  assert.ok(JSON.stringify(JSON.parse(fs.readFileSync(touchStore, "utf8"))).includes('"close":{"barStartUtc":"2026-12-08T15:00:00Z"'));
  // (Checked at 15:35Z: from 15:41Z the owner moved the line to 7190.00 (owner 12/08 08:41 AZ), a new line = a new count key.)
  const t3b = ms("2026-12-08T15:35:00Z"), calmB = tape("2026-12-08T15:20:00Z", "2026-12-08T15:40:00Z");
  const v5 = cwS(t3b, calmB);
  assert.equal(v5.ownerNov29LowerDegree.minute.mustHold.status, "BROKEN");
  const g5 = applyCountGateV1({currentWavelength: v5, bars10m: calmB, evaluationTimeMs: t3b, storePath: gateStore, nowMs: t3b, contractGuard: OK_GUARD});
  assert.deepEqual([g5.status, g5.degreesChecked.find(d => d.degree === "minute").killSource], ["KILLED", "MUST_HOLD_ES_10M_COMPLETED_OHLC"]);
  // From 15:41Z the cards publish the owner invalidation 7190.00: the stored 7209.50 break belongs to the old line (old count key), so it no
  // longer counts; the 7205 close is above 7190.00.
  const v6 = cwS(t3, calm);
  assert.deepEqual([v6.ownerNov29LowerDegree.minute.mustHold.price, v6.ownerNov29LowerDegree.minute.mustHold.status], [7190, "WATCHING"]);
  assert.equal(applyCountGateV1({currentWavelength: v6, bars10m: calm, evaluationTimeMs: t3, storePath: gateStore, nowMs: t3, contractGuard: OK_GUARD}).status, "OK");
});

test("Sentinel #672: a waveEnd KILLED close revised within 60 s leaves no kill (card store, gate store, no alert)", () => {
  const touchStore = path.join(tmp, "revised-we-touches.json"), gateStore = path.join(tmp, "revised-we-count-gate.json");
  const kb = "2026-12-08T01:00:00Z", close = ms(kb) + T; // 12/07 cards (Minute (ii) C, waveEnd kill 6982.50)
  const bad = tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z", {[kb]: 6980});
  const revised = tape("2026-12-07T15:00:00Z", "2026-12-08T03:00:00Z").map(b => b.time * 1000 === ms(kb) ? {...b, low: 6980, close: 6990} : b);
  const cwS = (t, bars) => {
    const b = bars.filter(x => x.time * 1000 + T <= t), px = b[b.length - 1].close;
    const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
      ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})},
      currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath: touchStore});
    return applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: LIVE});
  };
  const g = (t, bars) => applyCountGateV1({currentWavelength: cwS(t, bars), bars10m: bars, evaluationTimeMs: t, storePath: gateStore, nowMs: t, contractGuard: OK_GUARD});
  const storedKilled = () => Object.values(JSON.parse(fs.readFileSync(touchStore, "utf8")).models ?? {}).some(x => x && typeof x === "object" && x.killed);
  // 30 s after the close: card KILLED, gate KILLED but not final; nothing stored, no alert.
  const t1 = close + 30000, v1 = cwS(t1, bad);
  assert.equal(v1.ownerNov29LowerDegree.submicro.waveEnd.status, "KILLED");
  const g1 = g(t1, bad);
  assert.deepEqual([g1.status, g1.degreesChecked.find(d => d.degree === "submicro").killFinal, countGateEvents(g1)], ["KILLED", false, []]);
  assert.equal(storedKilled(), false, "waveEnd kill not stored before close + 60 s");
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(gateStore, "utf8")).kills).length, 0);
  // Card KILLED contradicted by the gate's own bars (same bar now closes 6990): ignored.
  const sub1 = v1.ownerNov29LowerDegree.submicro;
  const contra = evaluateCountGateV1({cards: {submicro: sub1}, contractGuard: OK_GUARD, bars10m: revised, evaluationTimeMs: t1, stored: {kills: {}}}).gate;
  assert.deepEqual([contra.status, contra.reasons], ["OK", []]);
  // 90 s after the close the bar is revised: card not KILLED, gate OK, nothing stored, no alert; still OK later.
  const t2 = close + 90000, v2 = cwS(t2, revised);
  assert.notEqual(v2.ownerNov29LowerDegree.submicro.waveEnd.status, "KILLED");
  const g2 = g(t2, revised);
  assert.deepEqual([g2.status, g2.reasons, countGateEvents(g2)], ["OK", [], []]);
  assert.equal(storedKilled(), false);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(gateStore, "utf8")).kills).length, 0);
  const t3 = ms("2026-12-08T06:00:00Z"), calm = tape("2026-12-08T03:00:00Z", "2026-12-08T07:00:00Z");
  assert.equal(g(t3, calm).status, "OK");
  // Control: an unrevised close is stored by the card 60 s after the close and the card's KILLED is trusted after the bar left the window.
  fs.rmSync(touchStore, {force: true}); fs.rmSync(gateStore, {force: true});
  const g4 = g(close + 60000, bad);
  assert.deepEqual([g4.status, g4.degreesChecked.find(d => d.degree === "submicro").killFinal], ["KILLED", true]);
  assert.equal(storedKilled(), true);
  fs.rmSync(gateStore, {force: true});
  const v5 = cwS(t3, calm);
  assert.equal(v5.ownerNov29LowerDegree.submicro.waveEnd.status, "KILLED");
  const g5 = evaluateCountGateV1({cards: {submicro: v5.ownerNov29LowerDegree.submicro}, contractGuard: OK_GUARD, bars10m: calm, evaluationTimeMs: t3, stored: {kills: {}}}).gate;
  assert.deepEqual([g5.status, g5.degreesChecked.find(d => d.degree === "submicro").killSource], ["KILLED", "CARD_WAVE_END_KILLED"]);
});
