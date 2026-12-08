// Engine 22: Minute (ii) C wave-end CANDIDATE + phone alert (owner "build the wave end alert", 2026-12-07 13:03 AZ; from 20:03Z).
// Running C low on closed 10m bars after the owner C-low point (7241.25 @ 07:30 AZ), touches at the bar close, waveEnd CANDIDATE
// within 3.00 pts of a C-ladder / Minute (ii) retrace level, KILLED on a 10m close below 6982.50, WAVE_END_CANDIDATE alert
// (dedupe per level, PUSHOVER_MIN_INTERVAL_SEC, behind ENGINE22_TRANSITION_ALERTS_ENABLED). Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {MINUTE_W2_C_WAVE_END_FROM_UTC, zoneConfluenceV1, evaluateMinuteW2CWaveEndV1} from "../logic/engine22/wave/minuteW2CWaveEndV1.js";
import {dispatchTransitionAlertsV1, waveEndCandidateEvents, buildWaveEndCandidateAlert, resetTransitionAlertsForTests} from "../logic/engine22/transition/transitionAlertsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-we-"));
const LIVE = loadOwnerAnchors();
const T = 600000, ms = iso => Date.parse(iso), iso = m => new Date(m).toISOString();
const FROM = ms(MINUTE_W2_C_WAVE_END_FROM_UTC);
const OWNER_CLOSE = ms("2026-12-07T14:40:00Z"); // owner C low 7241.25 @ 07:30 AZ bar -> close 14:40Z
// Synthetic 10m tape from the owner bar close: chop 7245-7256; `drops` = {barStartIso: low[, close]}.
const tape = (drops = {}, until = "2026-12-08T02:00:00Z") => {
  const out = [], byMs = Object.fromEntries(Object.entries(drops).map(([k, v]) => [ms(k), v]));
  for (let t = OWNER_CLOSE; t < ms(until); t += T) {
    const d = byMs[t];
    const low = Array.isArray(d) ? d[0] : d ?? 7245, close = Array.isArray(d) ? d[1] : d !== undefined ? d + 4 : 7250;
    out.push({time: t / 1000, open: 7250, high: Math.max(7256, close), low, close});
  }
  return out;
};
const view = (t, bars, {storePath = null, transitions = false, prev = null} = {}) => {
  const b = bars.filter(x => x.time * 1000 + T <= t), px = b.length ? b[b.length - 1].close : 7250;
  const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})},
    currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath, previousWavelength: prev});
  return transitions ? applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: LIVE}) : v;
};
const sub = v => v.ownerNov29LowerDegree.submicro, min = v => v.ownerNov29LowerDegree.minute;
const D1 = "2026-12-07T19:50:00Z"; // 12:50 AZ bar: low 7209.50 (0.5 retrace 7210.50)
const D1C = "2026-12-07T20:00:00Z";

test("before 20:03Z nothing changes (old DEVELOPING card, owner low so far 7241.25)", () => {
  const s = sub(view(FROM - 60000, tape({[D1]: 7209.5})));
  assert.deepEqual([s.waveEnd.status, s.waveEnd.price, s.status, s.cLowRunning, s.abc.c.lowSoFar], ["DEVELOPING", null, "DEVELOPING", undefined, 7241.25]);
  assert.match(s.waveEnd.label, /no C end until C's inner a-b-c completes/);
});

test("today: 7209.50 on the 12:50 AZ bar -> CANDIDATE at (ii) 0.5 7210.50; touches at the bar close; publish never before the state start", () => {
  const v = view(FROM + 7 * 60000, tape({[D1]: 7209.5})), s = sub(v), m = min(v);
  const we = s.waveEnd;
  assert.deepEqual([we.status, we.price, we.level, we.levelDetail.list, we.levelDetail.price, we.levelDetail.distance, we.wave, we.scope],
    ["CANDIDATE", 7209.5, "(ii) 0.5", "MINUTE_W2_RETRACE", 7210.5, 1, "C", "MINUTE_W2_C"]);
  assert.deepEqual([we.touchedAt, we.observedAtUtc, we.touchBar.startUtc, we.publishFromUtc, we.publishedAtUtc], [D1C, "2026-12-07T20:00:00Z", D1, MINUTE_W2_C_WAVE_END_FROM_UTC, MINUTE_W2_C_WAVE_END_FROM_UTC]);
  assert.deepEqual([we.kill, we.confirm, we.expectedNext, we.zoneConfluence, we.autoConfirm, we.cVsA.reached], [6982.5, 7319.75, "Minute (iii) UP after (ii) completes — owner confirms", null, false, true]);
  assert.match(we.label, /CANDIDATE 7209.50 at \(ii\) 0.5 \(7210.50\).*owner confirms/);
  assert.ok(!/inner a-b-c completes/.test(we.label) && !/\b(buy|sell)\b/i.test(JSON.stringify(we)));
  assert.equal(s.status, "END_CANDIDATE");
  assert.deepEqual([s.cLowRunning.price, s.abc.c.lowSoFar, m.abc.c.lowSoFar], [7209.5, 7209.5, 7209.5]);
  assert.match(s.abc.label, /low so far 7209\.50/);
  // C ladder: 1.618 7235 reached by the same bar (close), 2.0 next; owner-point touches unchanged.
  assert.deepEqual(s.levels.map(l => [l.ratio, l.status, l.touchedAt ?? null, l.displayTag ?? null]), [[0.618, "TOUCHED", "2026-12-07T14:40:00Z", "passed"],
    [1, "TOUCHED", "2026-12-07T14:40:00Z", "passed"], [1.272, "TOUCHED", "2026-12-07T14:40:00Z", "passed"], [1.618, "TOUCHED", "2026-12-07T20:00:00Z", "passed"],
    [2, "WATCH", null, "next"], [2.618, "WATCH", null, null]]);
  assert.equal(s.levels.find(l => l.ratio === 1.618).touchBarStartUtc, "2026-12-07T19:50:00Z");
  // Minute (ii) retrace: 0.5 TOUCHED at the bar close; 0.236 / 0.382 keep their owner touches.
  assert.deepEqual(m.levels.map(l => [l.ratio, l.status, l.touchEvidenceType]), [[0.236, "TOUCHED", "OWNER_A_LOW"], [0.382, "TOUCHED", "OWNER_C_LOW_SO_FAR"],
    [0.5, "TOUCHED", "ES_10M_COMPLETED_OHLC"], [0.618, "WATCH", null], [0.786, "WATCH", null]]);
  assert.equal(m.levels.find(l => l.ratio === 0.5).touchedAt, "2026-12-07T20:00:00Z");
  // The full pipeline (transition layer) keeps the waveEnd.
  assert.equal(sub(view(FROM + 7 * 60000, tape({[D1]: 7209.5}), {transitions: true})).waveEnd.status, "CANDIDATE");
});

test("CANDIDATE timing: not before the bar close; publish = the close of the bar that made it true", () => {
  const b = "2026-12-07T21:00:00Z", close = ms(b) + T, bars = tape({[b]: 7211});
  const before = sub(view(close - 1, bars));
  assert.deepEqual([before.waveEnd.status, before.cLowRunning.price], ["DEVELOPING", 7241.25]);
  assert.equal(min(view(close - 1, bars)).levels.find(l => l.ratio === 0.5).status, "WATCH");
  const at = sub(view(close, bars)).waveEnd;
  assert.deepEqual([at.status, at.price, at.level, at.publishFromUtc, at.publishedAtUtc, at.touchedAt], ["CANDIDATE", 7211, "(ii) 0.5", "2026-12-07T21:10:00Z", "2026-12-07T21:10:00Z", "2026-12-07T21:10:00Z"]);
  // 3.00-pt band: 7213.50 is within (3.00 above 7210.50); 7213.75 is not.
  assert.equal(sub(view(close, tape({[b]: 7213.5}))).waveEnd.status, "CANDIDATE");
  assert.equal(sub(view(close, tape({[b]: 7213.75}))).waveEnd.status, "DEVELOPING");
});

test("a lower low steps price / level / publish time; between levels = DEVELOPING with the last candidate kept", () => {
  const b2 = "2026-12-07T22:00:00Z", b3 = "2026-12-07T23:00:00Z", b4 = "2026-12-08T00:00:00Z";
  const bars = tape({[D1]: 7209.5, [b2]: 7208.25, [b3]: 7199, [b4]: 7187});
  const a = sub(view(ms(b2) + T, bars)).waveEnd; // same rung, lower low
  assert.deepEqual([a.status, a.price, a.level, a.publishedAtUtc], ["CANDIDATE", 7208.25, "(ii) 0.5", "2026-12-07T22:10:00Z"]);
  const mid = sub(view(ms(b3) + T, bars)).waveEnd; // 7199: 11.50 from 0.5, 11.00 from C 2.0 -> no level
  assert.deepEqual([mid.status, mid.price, mid.lastCandidate.price, mid.lastCandidate.level], ["DEVELOPING", null, 7208.25, "(ii) 0.5"]);
  assert.match(mid.label, /low so far 7199\.00/);
  const c = sub(view(ms(b4) + T, bars));
  assert.deepEqual([c.waveEnd.status, c.waveEnd.price, c.waveEnd.level, c.waveEnd.levelDetail.list, c.waveEnd.publishedAtUtc], ["CANDIDATE", 7187, "C 2.0", "C_LADDER", "2026-12-08T00:10:00Z"]);
  assert.deepEqual(c.waveEnd.rungs.map(r => r.level), ["(ii) 0.5", "C 2.0"]);
  assert.equal(c.levels.find(l => l.ratio === 2).touchedAt, "2026-12-08T00:10:00Z");
});

test("KILLED on a 10m close below 6982.50 (stored, never reverts); never CONFIRMED automatically", () => {
  const k = "2026-12-07T22:00:00Z", bars = tape({[D1]: 7209.5, [k]: [6975, 6980]});
  assert.equal(sub(view(ms(k) + T - 1, bars)).waveEnd.status, "CANDIDATE");
  const s = sub(view(ms(k) + T, bars));
  assert.deepEqual([s.waveEnd.status, s.waveEnd.statusChangedAtUtc, s.waveEnd.statusBar.close, s.status, s.expectedNext.active], ["KILLED", "2026-12-07T22:10:00Z", 6980, "COUNT_DEAD", false]);
  assert.match(s.waveEnd.label, /KILLED: 10m close 6980.00 below 6982.50/);
  // A close above the confirm line does not confirm (owner confirms).
  const up = sub(view(ms("2026-12-07T22:10:00Z"), tape({[D1]: 7209.5, "2026-12-07T21:00:00Z": [7250, 7330]}))).waveEnd;
  assert.equal(up.status, "CANDIDATE");
});

test("persistence: running-low steps survive the bar window; Replay never sees a step before its close", () => {
  const store = path.join(tmp, "touches.json");
  view(FROM + 7 * 60000, tape({[D1]: 7209.5}), {storePath: store});
  const later = sub(view(ms("2026-12-08T01:00:00Z"), [], {storePath: store})).waveEnd; // no bars at all
  assert.deepEqual([later.status, later.price, later.touchedAt], ["CANDIDATE", 7209.5, "2026-12-07T20:00:00Z"]);
  const replay = sub(view(FROM + 60000, [], {storePath: store})); // 20:04Z with the stored 19:50Z step (closed 20:00Z): visible
  assert.equal(replay.waveEnd.price, 7209.5);
  const ctxCard = sub(view(FROM + 60000, []));
  const early = evaluateMinuteW2CWaveEndV1({submicro: ctxCard, minute: min(view(FROM + 60000, [])), bars10m: [], now: FROM + 60000,
    stored: {steps: [{price: 7200, barStartUtc: "2026-12-07T20:00:00Z", closeUtc: "2026-12-07T20:10:00Z"}]}});
  assert.equal(early.cLow.price, 7241.25); // stored step closes after now: not seen
});

test("zone confluence shape (zones not reachable in the builder -> null on the card)", () => {
  assert.deepEqual(zoneConfluenceV1(7209.5, [{zoneId: "E26-NEG", low: 7186, high: 7226, midline: 7206}]), {zoneId: "E26-NEG", low: 7186, high: 7226, midline: 7206, distanceToMid: 3.5});
  assert.equal(zoneConfluenceV1(7230, [{zoneId: "E26-NEG", low: 7186, high: 7226}]), null);
  const s = sub(view(FROM + 7 * 60000, tape({[D1]: 7209.5})));
  assert.deepEqual([s.waveEnd.zoneConfluence, s.waveEnd.zoneConfluenceStatus], [null, "ZONES_NOT_REACHABLE_IN_BUILDER"]);
});

test("Engine 3 / 4 shared reader keeps scope / level; CANDIDATE is a siren only (no A++)", () => {
  const t = FROM + 7 * 60000, v = view(t, tape({[D1]: 7209.5}));
  const c = readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: t, bars10m: [], r6: true});
  assert.deepEqual([c.waveEnd.status, c.waveEnd.price, c.waveEnd.scope, c.waveEnd.level, c.waveEnd.wave, c.waveEnd.aPlusPlusEligible, c.complete, c.expectedSide],
    ["CANDIDATE", 7209.5, "MINUTE_W2_C", "(ii) 0.5", "C", false, false, "LONG"]);
  // A wave end published after the reader's now is not seen.
  assert.equal(readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: FROM - 1, bars10m: [], r6: true}).waveEnd.status, "NOT_YET_PUBLISHED");
});

test("phone alert: one WAVE_END_CANDIDATE per level, min interval, switch off = nothing; no keys, no buy / sell", async () => {
  resetTransitionAlertsForTests();
  const env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES", PUSHOVER_MIN_INTERVAL_SEC: "900", PUSHOVER_APP_TOKEN: "tok-secret", PUSHOVER_USER_KEY: "user-secret"};
  const sent = [], logs = [];
  const send = async m => { sent.push(m); return {ok: true}; };
  const statePath = path.join(tmp, "alerts.json");
  const go = async (t, bars, e = env) => dispatchTransitionAlertsV1({ownerTransitions: null, cards: view(t, bars).ownerNov29LowerDegree, env: e, send, statePath,
    evaluationTimeMs: t, nowMs: t, log: x => logs.push(x)});
  const bars = tape({[D1]: 7209.5, "2026-12-07T22:00:00Z": 7208, "2026-12-07T23:00:00Z": 7187});
  const off = await go(FROM + 7 * 60000, bars, {...env, ENGINE22_TRANSITION_ALERTS_ENABLED: ""});
  assert.deepEqual([off.enabled, sent.length], [false, 0]);
  assert.equal(waveEndCandidateEvents(view(FROM - 60000, bars).ownerNov29LowerDegree).length, 0); // before the state start: no event
  const r1 = await go(FROM + 7 * 60000, bars);
  assert.deepEqual([r1.sent, sent.length], [["WAVE_END_CANDIDATE:MINUTE_W2_C:B7433.50-C7241.25-20261207T1440Z:MINUTE_W2_RETRACE:r500"], 1]);
  assert.equal(sent[0].message, "ES Engine 22: Minute (ii) C end CANDIDATE 7209.50 at (ii) 0.5 (7210.50), zone not checked. Confirm >7319.75 (5 waves up), kill <6982.50. Owner confirms. Research only.");
  const r2 = await go(ms("2026-12-07T22:10:00Z"), bars); // lower low, same rung: no new alert
  assert.deepEqual([r2.sent, r2.skipped.map(x => x.reason), sent.length], [[], ["ALREADY_SENT"], 1]);
  const r3 = await go(ms("2026-12-07T23:10:00Z"), bars); // new rung C 2.0
  assert.deepEqual([r3.sent, sent.length], [["WAVE_END_CANDIDATE:MINUTE_W2_C:B7433.50-C7241.25-20261207T1440Z:C_LADDER:c2000"], 2]);
  assert.match(sent[1].message, /CANDIDATE 7187.00 at C 2.0 \(7188.00\)/);
  // Min interval: a new rung within PUSHOVER_MIN_INTERVAL_SEC of the last wave-end send waits (retried later).
  resetTransitionAlertsForTests();
  const st2 = path.join(tmp, "alerts2.json"), quick = tape({[D1]: 7209.5, "2026-12-07T20:10:00Z": 7187});
  const g2 = t => dispatchTransitionAlertsV1({cards: view(t, quick).ownerNov29LowerDegree, env, send, statePath: st2, evaluationTimeMs: t, nowMs: t, log: x => logs.push(x)});
  await g2(FROM + 7 * 60000); // 0.5 sent at 20:10Z; 900 s gap -> next wave-end send from 20:25Z
  const wait = await g2(ms("2026-12-07T20:20:00Z"));
  assert.deepEqual(wait.skipped.map(x => x.reason), ["MIN_INTERVAL"]);
  assert.deepEqual((await g2(ms("2026-12-07T20:25:00Z"))).sent, ["WAVE_END_CANDIDATE:MINUTE_W2_C:B7433.50-C7241.25-20261207T1440Z:C_LADDER:c2000"]);
  const all = JSON.stringify([sent, logs]);
  assert.ok(!all.includes("tok-secret") && !all.includes("user-secret") && !/\b(buy|sell)\b/i.test(all));
  assert.ok(logs.every(l => /^\[engine22 alert\] (SENT|FAILED|SKIPPED) WAVE_END_CANDIDATE:/.test(l)));
  // A re-anchored C leg (new owner C-low point / B) is a new leg: the same rung alerts again (Sentinel #662).
  resetTransitionAlertsForTests();
  const st3 = path.join(tmp, "alerts3.json"), t3 = FROM + 7 * 60000, cards3 = view(t3, tape({[D1]: 7209.5})).ownerNov29LowerDegree;
  const g3 = c => dispatchTransitionAlertsV1({cards: c, env: {...env, PUSHOVER_MIN_INTERVAL_SEC: "0"}, send, statePath: st3, evaluationTimeMs: t3, nowMs: t3, log: x => logs.push(x)});
  assert.equal((await g3(cards3)).sent.length, 1);
  assert.deepEqual((await g3(cards3)).skipped.map(x => x.reason), ["ALREADY_SENT"]);
  const reanchored = {...cards3, submicro: {...cards3.submicro, waveEnd: {...cards3.submicro.waveEnd, legId: "B7433.50-C7230.00-20261207T2100Z"}}};
  assert.deepEqual((await g3(reanchored)).sent, ["WAVE_END_CANDIDATE:MINUTE_W2_C:B7433.50-C7230.00-20261207T2100Z:MINUTE_W2_RETRACE:r500"]);
  // Zone text when a caller has zone info.
  assert.match(buildWaveEndCandidateAlert({scope: "MINUTE_W2_C", price: 7209.5, level: "(ii) 0.5", levelPrice: 7210.5, zone: {low: 7186, high: 7226}, kill: 6982.5, confirm: 7319.75}).message,
    /in zone 7186.00-7226.00/);
});

test("Engine 6 permission byte-identical with or without the wave-end state", () => {
  const t = FROM + 7 * 60000, v = view(t, tape({[D1]: 7209.5})), b = view(t, tape());
  assert.notEqual(JSON.stringify(v.ownerNov29LowerDegree.submicro.waveEnd), JSON.stringify(b.ownerNov29LowerDegree.submicro.waveEnd));
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
    assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
      computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
});

test("Sentinel #662: a stored closed-bar touch is never shown before its bar closes (Replay)", () => {
  const store = path.join(tmp, "replay-touches.json"), b = "2026-12-07T21:00:00Z", bars = tape({[b]: 7233});
  const live = sub(view(ms("2026-12-07T21:20:00Z"), bars, {storePath: store}));
  assert.deepEqual([live.levels.find(l => l.ratio === 1.618).status, live.levels.find(l => l.ratio === 1.618).touchedAt], ["TOUCHED", "2026-12-07T21:10:00Z"]);
  for (const t of [ms("2026-12-07T21:05:00Z"), ms("2026-12-07T21:10:00Z") - 1]) {
    const r = sub(view(t, [], {storePath: store})), l = r.levels.find(x => x.ratio === 1.618);
    assert.deepEqual([l.status, l.touchedAt ?? null, r.waveEnd.status, r.cLowRunning.price], ["WATCH", null, "DEVELOPING", 7241.25], iso(t));
  }
  const at = sub(view(ms("2026-12-07T21:10:00Z"), [], {storePath: store})).levels.find(x => x.ratio === 1.618);
  assert.deepEqual([at.status, at.touchedAt, at.touchBarStartUtc], ["TOUCHED", "2026-12-07T21:10:00Z", "2026-12-07T21:00:00Z"]);
});

test("Sentinel #662: chained snapshots without a touch store never shift touchedAt twice", () => {
  // A ladder-layer touch the running low does not own (synthetic bar before the owner point, after B): shifted once to its close.
  const early = [{time: ms("2026-12-07T14:00:00Z") / 1000, open: 7250, high: 7256, low: 7233, close: 7250}, ...tape()];
  let prev = null;
  const seen = [];
  for (let i = 0; i < 4; i++) {
    const v = view(FROM + (7 + 10 * i) * 60000, early, {prev});
    const l = sub(v).levels.find(x => x.ratio === 1.618);
    seen.push([l.status, l.touchedAt, l.touchBarStartUtc]);
    prev = v;
  }
  assert.ok(seen.every(x => JSON.stringify(x) === JSON.stringify(["TOUCHED", "2026-12-07T14:10:00Z", "2026-12-07T14:00:00Z"])), JSON.stringify(seen));
  // Same with running-low touches (step bars).
  prev = null;
  const st = [];
  for (let i = 0; i < 3; i++) { const v = view(FROM + (7 + 10 * i) * 60000, tape({[D1]: 7209.5}), {prev}); st.push(sub(v).levels.find(x => x.ratio === 1.618).touchedAt); prev = v; }
  assert.deepEqual(st, ["2026-12-07T20:00:00Z", "2026-12-07T20:00:00Z", "2026-12-07T20:00:00Z"]);
});
