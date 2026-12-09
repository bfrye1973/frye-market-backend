// Engine 22 status-change phone alerts (owner 12/08 18:55 AZ "start phone alerts"; WAVE_RULES.md P5, P6, P10, P14).
// Synthetic published `fibLevels` objects shaped like 12/07-12/08 (A 7212.25, B 7273.25, C 7212.75 at the 0.786, (1) up, (2) pullback,
// a wick below a line, a 10m close below a line). No market data: every price is made up for the test. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests} from "../logic/engine22/transition/transitionAlertsV1.js";
import {collectStatusElementsV1, diffStatusV1, resetStatusChangeStateForTests} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-status-"));
const ms = iso => Date.parse(iso);
const ENV = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES", PUSHOVER_MIN_INTERVAL_SEC: "0", PUSHOVER_APP_TOKEN: "tok-secret", PUSHOVER_USER_KEY: "user-secret"};
const clone = x => JSON.parse(JSON.stringify(x));

// Subminute (1) C 7212.75 -> 7276.25 (63.50): (2) retrace levels rounded to 0.25.
const LV = [[0.236, 7261.25], [0.382, 7252.00], [0.5, 7244.50], [0.618, 7237.00], [0.786, 7226.25]];
const levels = touched => LV.map(([r, p]) => ({key: `r${r * 1000}`, ratio: r, price: p, status: touched.includes(r) ? "TOUCHED" : "WATCH",
  touchedAt: null, touchEvidenceType: touched.includes(r) ? "ES_10M_COMPLETED_OHLC" : null}));
const mh = (status, extra = {}) => ({price: 7212.75, status, rule: "10m close below 7212.75", stopsNewTrades: false, ...extra});
// The published object for one moment of the day (what wave-read-inputs `fibLevels` carries).
function day(step) {
  const sub = {
    degree: "subminute", status: "OK", activeWave: "W2", direction: "DOWN",
    killRule: {rule: "10m close below 7190.00", price: 7190.00},
    abcStatus: {status: "CANDIDATE", a: {price: 7212.25, status: "CANDIDATE"}, b: {price: 7273.25, status: "CANDIDATE"},
      c: {price: step >= 1 ? 7212.75 : null, status: "CANDIDATE"}, confirm: {price: 7273.25, status: "NOT_YET", closeAboveClose: null, closeAboveUtc: null}},
    waveEnd: {status: "DEVELOPING", price: null, wave: "(C)", level: null, levelPrice: null, legId: "A7212.25-B7273.25"},
    levels: [],
  };
  const minute = {degree: "minute", status: "OK", activeWave: "W3",
    mustHold: {price: 7190.00, status: "WATCHING", rule: "10m close below 7190.00"},
    waveEnd: {status: "CANDIDATE", price: 7209.50, wave: "C", label: "(ii) C end CANDIDATE 7209.50 — owner confirms", legId: "ii"}, levels: []};
  if (step >= 1) sub.waveEnd = {...sub.waveEnd, status: "CANDIDATE", price: 7212.75, level: "0.786", levelPrice: 7214.00, publishedAtUtc: "2026-12-08T16:10:00Z"};
  if (step >= 2) sub.abcStatus.confirm = {price: 7273.25, status: "CLOSE_ABOVE_B_SEEN", closeAboveClose: 7274.00, closeAboveUtc: "2026-12-08T18:00:00Z"};
  if (step >= 3) {
    const t = step >= 7 ? [0.236, 0.382, 0.5, 0.618, 0.786] : step >= 5 ? [0.236, 0.382, 0.5] : step >= 4 ? [0.236, 0.382] : [];
    sub.levels = levels(t);
    sub.completionLevels = {status: step >= 9 ? "BROKEN" : step >= 7 ? "BREACHED_BY_WICK" : step >= 5 ? "TOUCHED" : "HOLDING",
      runningLow: step >= 9 ? 7208.00 : step >= 7 ? 7211.00 : step >= 5 ? 7243.00 : step >= 4 ? 7250.00 : 7276.25, mustHold: 7212.75,
      bestZone: {high: 7244.50, low: 7237.00}, deepest: 7226.25, break: 7276.25, confirmLine: 7273.25, patternDies: 7190.00,
      waveEnd: {degree: "subminute", wave: "(C)", price: 7212.75, status: "CANDIDATE"}};
    sub.w1MustHold = mh("WATCHING");
  }
  if (step === 6) sub.levels = levels([0.236, 0.382, 0.5, 0.618]).map(l => l.ratio === 0.618 ? {...l, touchEvidenceType: "ES_CURRENT_PRICE"} : l); // live quote only
  if (step >= 7) sub.w1MustHold = mh("BREACHED_BY_WICK", {wickLow: 7211.00});
  if (step >= 9) {
    sub.w1MustHold = mh("BROKEN", {wickLow: 7211.00, brokenClose: 7209.25, brokenAtUtc: "2026-12-08T22:40:00Z"});
    sub.countVoid = {status: "COUNT_VOID", reason: "W2_BELOW_W1_START", since: "2026-12-08T22:40:00Z", cLowSoFar: 7208.00,
      label: "Subminute (1) / (2) from 7212.75 void: 10m close below the (C) low; owner to set the new (C)"};
    sub.levels = [];
  }
  if (step >= 10) {
    minute.mustHold = {...minute.mustHold, status: "BROKEN", brokenClose: 7188.50, brokenAtUtc: "2026-12-08T23:00:00Z"};
    minute.waveEnd = {...minute.waveEnd, status: "NOT_DONE", statusChangedAtUtc: "2026-12-08T23:00:00Z",
      label: "(ii) C end candidate 7209.50 failed: 10m close 7188.50 below the owner invalidation 7190.00 — count wrong, owner to recount"};
    sub.abcStatus = {...sub.abcStatus, status: "DEAD", patternDeadAtUtc: "2026-12-08T23:00:00Z"};
  }
  return {minute, subminute: sub, intermediate: {degree: "intermediate", status: "UNAVAILABLE", levels: []}, note: "synthetic"};
}
// The count gate's own record for one moment (only what the status alerts read: degreesChecked).
const gateAt = step => ({degreesChecked: step >= 10
  ? [{degree: "minute", state: "KILLED", killLine: 6982.5, firedLine: 7190.00, killKind: "MUST_HOLD", mustHold: {price: 7190.00, state: "BROKEN"}},
     {degree: "subminute", state: "KILLED", killLine: 7190.00, firedLine: 7190.00, killKind: "KILL_LINE"}]
  : [{degree: "minute", state: "OK", killLine: 6982.5, mustHold: {price: 7190.00, state: "HOLDING"}}, {degree: "subminute", state: "OK", killLine: 7190.00}]});
// [evaluation time, fixture step]: one evaluation a few minutes after each 10m close, plus a second one inside the same bar.
const RUN = [
  ["2026-12-08T15:03:00Z", 0],  // seed (08:00 AZ bar)
  ["2026-12-08T16:13:00Z", 1],  // 09:00 AZ bar closed: (C) end CANDIDATE 7212.75 at 0.786
  ["2026-12-08T16:16:00Z", 1],  // same bar again: nothing
  ["2026-12-08T18:02:00Z", 2],  // (1) up: 10m close above B 7273.25
  ["2026-12-08T19:03:00Z", 3],  // (1) top: (2) levels published (WATCH) + completion HOLDING: silent
  ["2026-12-08T20:03:00Z", 4],  // (2) pullback: 0.236 + 0.382 reached
  ["2026-12-08T21:03:00Z", 5],  // 0.5 reached, in the best zone
  ["2026-12-08T21:12:00Z", 6],  // live quote touches 0.618 (provisional): not alerted on its first bar
  ["2026-12-08T21:21:00Z", 5],  // 21:20Z bar: the live touch is gone (flicker): nothing
  ["2026-12-08T22:23:00Z", 7],  // wick below the (C) must hold 7212.75, close held; 0.618 + 0.786 reached
  ["2026-12-08T22:33:00Z", 8],  // nothing new (step 8 = step 7)
  ["2026-12-08T22:43:00Z", 9],  // 10m close below 7212.75: BROKEN, count void
  ["2026-12-08T23:03:00Z", 10], // 10m close below the 7190.00 line: Minute must hold (gate phones it), Minute (ii) C not done, A-B-C dead
];
const EXPECTED = [ // [id, title, message, priority with ENGINE22_ALERT_PRIORITY=2]
  ["STATUS_CHANGE:20261208T1610Z", "Engine 22: Subminute wave end", "ES Engine 22: Subminute (C) end CANDIDATE 7212.75 at 0.786 (7214.00). Kill line 7190.00; confirms on 10m close >7273.25. Research only.", 2],
  ["STATUS_CHANGE:20261208T1800Z", "Engine 22: Subminute confirm line", "ES Engine 22: Subminute 10m close 7274.00 above 7273.25 (confirm line; owner confirms). Kill line 7190.00; confirms on 10m close >7273.25. Research only.", 2],
  ["STATUS_CHANGE:20261208T2000Z", "Engine 22: Subminute level reached", "ES Engine 22: Subminute level 0.236 7261.25 reached; level 0.382 7252.00 reached. Must hold 7212.75; kill line 7190.00; confirms on 10m close >7273.25. Research only.", 0],
  ["STATUS_CHANGE:20261208T2100Z", "Engine 22: Subminute level reached", "ES Engine 22: Subminute level 0.5 7244.50 reached; in the best zone 7244.50-7237.00 (low so far 7243.00). Must hold 7212.75; kill line 7190.00; confirms on 10m close >7273.25. Research only.", 0],
  ["STATUS_CHANGE:20261208T2220Z", "Engine 22: Subminute level reached", "ES Engine 22: Subminute level 0.618 7237.00 reached; level 0.786 7226.25 reached; must hold 7212.75 breached by wick (low 7211.00), close held. Must hold 7212.75; kill line 7190.00; confirms on 10m close >7273.25. Research only.", 0],
  ["STATUS_CHANGE:20261208T2240Z", "Engine 22: Subminute line broken", "ES Engine 22: Subminute must hold 7212.75 BROKEN (10m close 7209.25); Subminute (1) / (2) from 7212.75 void: 10m close below the (C) low; owner to set the new (C). Must hold 7212.75; kill line 7190.00; confirms on 10m close >7273.25. Research only.", 2],
  // One bar, two degrees = one message, most serious first; the Minute must hold 7190.00 the count gate phoned is left out.
  ["STATUS_CHANGE:20261208T2300Z", "Engine 22: Subminute line broken (+1 more)", "ES Engine 22: Subminute A-B-C pattern DEAD (owner recounts); Minute (ii) C end candidate 7209.50 failed: 10m close 7188.50 below the owner invalidation 7190.00. Subminute: must hold 7212.75; kill line 7190.00; confirms on 10m close >7273.25. Research only.", 2],
];

// Like the 3-min cron: every skipped 10m bar between two listed evaluations is also read (with the earlier state), so nothing is a gap.
async function runDay({statePath, env = ENV, steps = RUN, sent, extra = {}, restartAt = -1, fill = true}) {
  const outs = [];
  let lastT = null, lastStep = null, lastI = null;
  const one = (t, step, i) => dispatchTransitionAlertsV1({fibLevels: () => (extra[i] ?? day)(step), countGate: gateAt(step), env, statePath,
    evaluationTimeMs: t, nowMs: t, send: async m => { sent.push(m); return {ok: true}; }, log: () => {}});
  for (const [i, [iso, step]] of steps.entries()) {
    if (i === restartAt) { resetTransitionAlertsForTests(); resetStatusChangeStateForTests(); }
    const t = ms(iso);
    if (fill && lastT !== null) for (let f = lastT + 10 * 60000; f < t - 60000 && Math.floor((f - 60000) / 600000) < Math.floor((t - 60000) / 600000); f += 10 * 60000) {
      const o = await one(f, lastStep, lastI);
      assert.deepEqual(o.sent, [], `filler ${new Date(f).toISOString()}`);
    }
    outs.push(await one(t, step, i));
    lastT = t; lastStep = step; lastI = i;
  }
  return outs;
}
const reset = () => { resetTransitionAlertsForTests(); resetStatusChangeStateForTests(); };

test("12/07-12/08 shaped day: exactly the expected alerts, in order, once each", async () => {
  reset();
  const sent = [];
  const outs = await runDay({statePath: path.join(tmp, "day.json"), sent});
  assert.deepEqual(outs.flatMap(o => o.sent), EXPECTED.map(e => e[0]));
  assert.deepEqual(sent.map(m => [m.title, m.message]), EXPECTED.map(e => [e[1], e[2]]));
  // Nothing at the seed, nothing when the same bar is read again, nothing for the silent publish of new levels or the flicker.
  for (const i of [0, 2, 4, 7, 8, 10]) assert.deepEqual(outs[i].sent, [], `run ${i}`);
  // The Minute must hold 7190.00 (a count-gate line, stopsNewTrades) is phoned by the count gate, not here.
  assert.ok(!sent.some(m => /must hold 7190\.00 BROKEN/.test(m.message)) && !sent.some(m => /stop line/.test(m.message)));
  const all = JSON.stringify(sent);
  assert.ok(!all.includes("tok-secret") && !all.includes("user-secret") && !/\b(buy|sell)\b/i.test(all));
  assert.ok(sent.every(m => m.message.length <= 1024 && m.message.endsWith("Research only.")));
});

test("priority: line broken / wave end / confirm at ENGINE22_ALERT_PRIORITY; level reached and wick at normal (0)", async () => {
  reset();
  const sent = [];
  await runDay({statePath: path.join(tmp, "prio.json"), sent, env: {...ENV, ENGINE22_ALERT_PRIORITY: "2", ENGINE22_ALERT_RETRY_SEC: "60", ENGINE22_ALERT_EXPIRE_SEC: "3600"}});
  assert.deepEqual(sent.map(m => m.priority), EXPECTED.map(e => e[3]));
  assert.deepEqual([sent[0].retry, sent[0].expire, sent[2].retry], [60, 3600, undefined]);
  // Priority env unset: nothing passed (Pushover default, as before).
  reset();
  const s2 = [];
  await runDay({statePath: path.join(tmp, "prio2.json"), sent: s2});
  assert.ok(s2.every(m => m.priority === undefined));
});

test("a brand-new degree card alerts with no code change (seeded silently, then its changes alert)", async () => {
  reset();
  const sent = [];
  const withNew = step => {
    const d = day(step);
    if (step >= 3) d.nanominute = {degree: "nanominute", status: "OK", levels: [{key: "r500", ratio: 0.5, price: 7250.00, status: step >= 4 ? "TOUCHED" : "WATCH"}],
      waveEnd: {status: step >= 5 ? "CANDIDATE" : "DEVELOPING", wave: "(v)", price: step >= 5 ? 7243.00 : null, level: step >= 5 ? "0.5" : null, levelPrice: step >= 5 ? 7244.5 : null}};
    return d;
  };
  const extra = Object.fromEntries(RUN.map((_, i) => [i, withNew]));
  const outs = await runDay({statePath: path.join(tmp, "new.json"), sent, extra});
  const ids = outs.flatMap(o => o.sent);
  // Same bars as without the new card (its changes ride in the bar's one message): 20:00Z adds its level, 21:00Z its wave end.
  assert.deepEqual(ids, EXPECTED.map(e => e[0]));
  const m20 = sent.find(m => /level 0\.236 7261\.25/.test(m.message)), m21 = sent.find(m => /level 0\.5 7244\.50 reached/.test(m.message));
  assert.match(m20.message, /; Nanominute level 0\.5 7250\.00 reached\./);
  assert.match(m21.message, /^ES Engine 22: Nanominute \(v\) end CANDIDATE 7243\.00 at 0\.5 \(7244\.50\); Subminute level 0\.5/);
  assert.equal(m21.title, "Engine 22: Nanominute wave end (+1 more)");
});

test("restart mid-day (memory lost, state on disk) never resends; later changes still alert", async () => {
  reset();
  const sent = [], statePath = path.join(tmp, "restart.json");
  // Restart right after the 22:20Z wick alert, then the same bar is read again.
  const steps = [...RUN.slice(0, 10), RUN[9], ...RUN.slice(10)];
  const outs = await runDay({statePath, sent, steps, restartAt: 10});
  assert.deepEqual(outs[10].sent, []);
  assert.deepEqual(outs.flatMap(o => o.sent), EXPECTED.map(e => e[0]));
  assert.equal(sent.length, EXPECTED.length);
  // State file lost too (claims kept): the next run reseeds silently, nothing resent.
  fs.rmSync(statePath.replace(/\.json$/, "") + "-status.json");
  reset();
  const again = await runDay({statePath, sent, steps: [RUN[12]]});
  assert.deepEqual([again[0].sent, sent.length], [[], EXPECTED.length]);
});

test("Replay (evaluation time not live) sends nothing and touches no state; switch off sends nothing", async () => {
  reset();
  const sent = [], statePath = path.join(tmp, "replay.json");
  for (const [iso, step] of RUN) {
    const t = ms(iso);
    const o = await dispatchTransitionAlertsV1({fibLevels: () => day(step), env: ENV, statePath, evaluationTimeMs: t, nowMs: t + 3 * 3600000,
      send: async m => { sent.push(m); return {ok: true}; }, log: () => {}});
    assert.deepEqual(o.skipped, [{reason: "NOT_LIVE_EVALUATION"}]);
  }
  assert.equal(sent.length, 0);
  assert.ok(!fs.existsSync(statePath.replace(/\.json$/, "") + "-status.json"));
  reset();
  const outs = await runDay({statePath: path.join(tmp, "off.json"), sent, env: {...ENV, ENGINE22_TRANSITION_ALERTS_ENABLED: ""}});
  assert.ok(outs.every(o => o.enabled === false) && sent.length === 0);
});

test("rate limit + queue: high first, a newer bar replaces an older queued item for the same element, drops are logged, stale items expire into one line", async () => {
  const {statusChangeEventsV1} = await import("../logic/engine22/transition/statusChangeAlertsV1.js");
  reset();
  const logs = [], statePath = path.join(tmp, "queue-status.json");
  const ev = (iso, step, isDone = () => null) => statusChangeEventsV1({fibLevels: day(step), countGate: gateAt(step), evaluationTimeMs: ms(iso), nowMs: ms(iso),
    statePath, isDone, log: x => logs.push(x)});
  ev("2026-12-08T22:03:00Z", 5);  // seed (best zone, 0.5 reached)
  ev("2026-12-08T22:13:00Z", 5);
  let q = ev("2026-12-08T22:23:00Z", 7);  // normal: 0.618 / 0.786 reached + wick (nothing sent yet)
  assert.deepEqual(q.map(p => [p.id, p.high]), [["STATUS_CHANGE:20261208T2220Z", false]]);
  q = ev("2026-12-08T22:33:00Z", 7);
  q = ev("2026-12-08T22:43:00Z", 9);  // high: must hold BROKEN + count void; the w1MustHold change replaces the queued wick phrase
  assert.deepEqual(q.map(p => [p.id, p.high]), [["STATUS_CHANGE:20261208T2240Z", true], ["STATUS_CHANGE:20261208T2220Z", false]]);
  assert.ok(!q[1].alert.message.includes("breached by wick") && /level 0\.618 7237\.00 reached/.test(q[1].alert.message));
  // Send attempts exhausted: dropped with a log line.
  q = ev("2026-12-08T22:53:00Z", 9, id => (id === "STATUS_CHANGE:20261208T2240Z" ? "GAVE_UP" : null));
  assert.deepEqual([q.map(p => p.id), logs.some(l => /dropped STATUS_CHANGE:20261208T2240Z \(send attempts exhausted\)/.test(l))], [["STATUS_CHANGE:20261208T2220Z"], true]);
  // Still unsent more than 3 bars after its bar: stale, dropped (logged) and counted in ONE normal "expired" line (never sent late).
  q = ev("2026-12-08T23:03:00Z", 9);
  assert.deepEqual(q.map(p => [p.id, p.high, p.alert.message]), [["STATUS_CHANGE:EXPIRED:20261208T2300Z", false,
    "ES Engine 22: 1 status alert expired while alerts were off (not sent late). Research only."]]);
  assert.ok(logs.some(l => /dropped STATUS_CHANGE:20261208T2220Z \(normal priority, more than 3 bars old, not sent\)/.test(l)));
  assert.ok(!JSON.stringify(logs).includes("secret"));
  // Through the dispatcher: one message per bar, PUSHOVER_MIN_INTERVAL_SEC spacing; a held one waits in the queue, then goes.
  reset();
  const sent = [], env = {...ENV, PUSHOVER_MIN_INTERVAL_SEC: "1800"}, sp = path.join(tmp, "rate.json");
  const go = (iso, step) => dispatchTransitionAlertsV1({fibLevels: () => day(step), countGate: gateAt(step), env, statePath: sp, evaluationTimeMs: ms(iso), nowMs: ms(iso),
    send: async m => { sent.push(m); return {ok: true}; }, log: () => {}});
  await go("2026-12-08T22:13:00Z", 5); // seed
  assert.deepEqual((await go("2026-12-08T22:23:00Z", 7)).sent, ["STATUS_CHANGE:20261208T2220Z"]);
  await go("2026-12-08T22:33:00Z", 7);
  const held = await go("2026-12-08T22:43:00Z", 9);
  assert.deepEqual([held.sent, held.skipped.filter(x => x.reason === "MIN_INTERVAL").map(x => x.id)], [[], ["STATUS_CHANGE:20261208T2240Z"]]);
  assert.deepEqual((await go("2026-12-08T22:53:00Z", 9)).sent, ["STATUS_CHANGE:20261208T2240Z"]);
  assert.equal(sent.length, 2);
});

test("walker: ids are degree + path + level key; history copies are not live; owner-anchor touches are silent", () => {
  const d = day(5);
  d.subminute.voidedLevels = [{key: "r500", ratio: 0.5, price: 1, status: "TOUCHED"}];
  d.subminute.levels[4] = {...d.subminute.levels[4], status: "TOUCHED", touchEvidenceType: "OWNER_W2_LOW_SO_FAR"};
  const els = collectStatusElementsV1(d);
  assert.ok(els.some(e => e.id === "subminute:levels.[r500]" && e.status === "TOUCHED"));
  assert.ok(!els.some(e => /voided/i.test(e.id)));
  const prev = diffStatusV1({elements: collectStatusElementsV1(day(4)), barCloseMs: ms("2026-12-08T20:00:00Z")}).next;
  const {changes} = diffStatusV1({prev, elements: els, barCloseMs: ms("2026-12-08T21:00:00Z")});
  assert.deepEqual(changes.map(c => c.id), ["subminute:levels.[r500]", "subminute:completionLevels"]);
});

test("one point published twice (abc.c and abcStatus.c) gives one phrase", async () => {
  const {packChanges, composeStatusAlert} = await import("../logic/engine22/transition/statusChangeAlertsV1.js");
  const ch = (id, node) => ({id, degree: "subminute", path: id.split(":")[1], key: "c", status: "CONFIRMED", cls: "CONFIRM", from: "CANDIDATE", node});
  const a = composeStatusAlert(packChanges([ch("subminute:abc.c", {status: "CONFIRMED"}), ch("subminute:abcStatus.c", {price: 7212.75, status: "CONFIRMED"})]));
  assert.equal(a.message, "ES Engine 22: Subminute c 7212.75 CONFIRMED. Research only.");
});

test("the published fibLevels carries the status elements (mustHold, w1MustHold, completionLevels, waveEnd, countVoid, abc confirm)", () => {
  const card = {degree: "subminute", activeWave: "W2", levels: [{key: "r500", ratio: 0.5, price: 7244.5, status: "TOUCHED"}],
    waves: [{wave: 1, mark: "(1)", status: "CANDIDATE"}], w1MustHold: {price: 7212.75, status: "BREACHED_BY_WICK", wickBreach: {low: 7211, closeUtc: "x"}},
    completionLevels: {status: "DEEP", mustHold: {price: 7212.75}, bestZone: {high: 7244.5, low: 7237}, deepest: {price: 7226.25}, break: {price: 7276.25},
      confirmLine: {price: 7273.25}, waveEnd: {degree: "subminute", wave: "(C)", price: 7212.75, status: "CANDIDATE"}},
    countVoid: {reason: "W2_BELOW_W1_START", since: "2026-12-08T22:40:00Z", label: "void"},
    abc: {status: "CANDIDATE", a: {price: 7212.25, status: "CANDIDATE"}, b: {price: 7273.25, status: "CANDIDATE"}, c: {price: 7212.75, status: "CANDIDATE"},
      confirm: {price: 7273.25, status: "CLOSE_ABOVE_B_SEEN", closeAbove: {close: 7274, closeUtc: "2026-12-08T18:00:00Z"}}}};
  const fl = waveReadFibLevelsV1({ownerNov29LowerDegree: {subminute: card}});
  const s = fl.subminute;
  assert.deepEqual([s.w1MustHold.status, s.w1MustHold.wickLow, s.completionLevels.status, s.completionLevels.deepest, s.completionLevels.waveEnd.status,
    s.countVoid.status, s.abcStatus.confirm.status, s.abcStatus.confirm.closeAboveClose],
    ["BREACHED_BY_WICK", 7211, "DEEP", 7226.25, "CANDIDATE", "COUNT_VOID", "CLOSE_ABOVE_B_SEEN", 7274]);
  assert.deepEqual(collectStatusElementsV1(fl).map(e => e.id).sort(), ["subminute:abc.c", "subminute:abcStatus", "subminute:abcStatus.a", "subminute:abcStatus.b",
    "subminute:abcStatus.c", "subminute:abcStatus.confirm", "subminute:completionLevels", "subminute:completionLevels.waveEnd", "subminute:countVoid",
    "subminute:levels.[r500]", "subminute:w1MustHold", "subminute:waves.[hcfa70af579f0]"]);
});

// Integration: the real 12/08 cards (owner anchors file) + synthetic 10m bars + the real count gate, through the published fibLevels
// and the dispatcher, evaluated every 3 min like the cron.
async function realDay({drops, from, until, tag, env = ENV}) {
  const {loadOwnerAnchors} = await import("../logic/engine22/anchors/readOwnerAnchorsV1.js");
  const {buildOwnerNov29LowerDegreeResearchV1} = await import("../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js");
  const {applyOwnerPriceTouchesV1} = await import("../logic/engine22/wave/applyOwnerPriceTouchesV1.js");
  const {applyCountGateV1} = await import("../logic/engine22/gate/countGateV1.js");
  const LIVE = loadOwnerAnchors(), T = 600000, dir = fs.mkdtempSync(path.join(tmp, `${tag}-`));
  const bars = until => { const out = []; for (let t = ms("2026-12-08T22:00:00Z"); t < until; t += T) {
    const d = drops[new Date(t).toISOString().replace(".000Z", "Z")]; out.push({time: t / 1000, open: 7245, high: 7250, low: d?.[0] ?? 7240, close: d?.[1] ?? 7244}); } return out; };
  reset();
  const sent = [], runs = [];
  for (let t = ms(from); t <= ms(until); t += 3 * 60000) {
    const b = bars(t).filter(x => x.time * 1000 + T <= t), px = b.length ? b[b.length - 1].close : 7244;
    const cw = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
      ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})},
      currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath: path.join(dir, "touch.json")});
    const countGate = applyCountGateV1({currentWavelength: cw, bars10m: b, freshnessBars10m: b, evaluationTimeMs: t, storePath: path.join(dir, "gate.json"), nowMs: t});
    const o = await dispatchTransitionAlertsV1({cards: cw.ownerNov29LowerDegree, countGate, fibLevels: () => waveReadFibLevelsV1(cw), env,
      statePath: path.join(dir, "alerts.json"), evaluationTimeMs: t, nowMs: t, send: async m => { sent.push(m); return {ok: true}; }, log: () => {}});
    runs.push([new Date(t).toISOString(), o.sent]);
  }
  return {sent, runs};
}

test("real 12/08 cards + synthetic bars: wick then 10m close below (C) 7212.75; the replaced Submicro card never alerts", async () => {
  const {sent, runs} = await realDay({drops: {"2026-12-08T23:00:00Z": [7211, 7215], "2026-12-08T23:20:00Z": [7205, 7209]},
    from: "2026-12-08T22:51:00Z", until: "2026-12-08T23:45:00Z", tag: "real"});
  assert.deepEqual(runs.filter(r => r[1].length).map(r => r[1]).flat(), ["STATUS_CHANGE:20261208T2310Z", "STATUS_CHANGE:20261208T2330Z"]);
  assert.equal(sent[0].message, "ES Engine 22: Subminute level 0.618 7235.50 reached; level 0.786 7225.50 reached; must hold 7212.75 breached by wick (low 7211.00), close held. Must hold 7212.75; kill line 7190.00; confirms on 10m close >7273.25. Research only.");
  assert.match(sent[1].message, /^ES Engine 22: Subminute must hold 7212\.75 BROKEN \(10m close 7209\.00\); Subminute \(1\) \/ \(2\) from 7212\.75 void/);
  assert.ok(!/Submicro/.test(JSON.stringify(sent)) && !/\b(buy|sell)\b/i.test(JSON.stringify(sent)));
});

test("Sentinel #708 repro: real 12/08 cards, bar low 7185 close 7188 at 23:00Z -> the gate alert + ONE status message, no contradiction", async () => {
  const {sent, runs} = await realDay({drops: {"2026-12-08T23:00:00Z": [7185, 7188]}, from: "2026-12-08T22:51:00Z", until: "2026-12-08T23:30:00Z", tag: "repro"});
  const ids = runs.flatMap(r => r[1]);
  assert.equal(ids.filter(x => x.startsWith("STATUS_CHANGE:")).length, 1);
  assert.equal(ids.filter(x => !x.startsWith("STATUS_CHANGE:")).length, 1); // the count gate's own KILLED alert
  assert.equal(sent.length, 2);
  const st = sent.find(m => /^ES Engine 22: (?!.*NO NEW TRADES)/.test(m.message) && m.title.startsWith("Engine 22: Subminute"));
  // The gate's lines (7190.00 kill / must hold) are not repeated; the old Submicro card (live: false) says nothing.
  assert.ok(st && !/7190\.00 BROKEN/.test(st.message) && !/Submicro/.test(st.message), JSON.stringify(sent));
  assert.ok(!(/DEVELOPING/.test(st.message) && /NOT DONE|not done/.test(st.message)), st.message);
});

test("reading fibLevels for alerts never mutates the cards (Engine 6 / Engine 3 inputs unchanged)", async () => {
  reset();
  const cw = {ownerNov29LowerDegree: {subminute: {degree: "subminute", levels: [{key: "r500", ratio: 0.5, price: 7244.5, status: "TOUCHED"}],
    w1MustHold: {price: 7212.75, status: "WATCHING"}, completionLevels: {status: "HOLDING", mustHold: {price: 7212.75}}}}};
  const before = JSON.stringify(cw);
  await dispatchTransitionAlertsV1({fibLevels: () => waveReadFibLevelsV1(cw), env: ENV, statePath: path.join(tmp, "mut.json"),
    evaluationTimeMs: ms("2026-12-08T20:03:00Z"), nowMs: ms("2026-12-08T20:03:00Z"), send: async () => ({ok: true}), log: () => {}});
  assert.equal(JSON.stringify(cw), before);
});

test("corrupt state file: one normal alert (per corruption), then a silent reseed; later changes alert again", async () => {
  reset();
  const sent = [], logs = [], statePath = path.join(tmp, "corrupt.json"), sp = statePath.replace(/\.json$/, "") + "-status.json";
  const go = (iso, step) => dispatchTransitionAlertsV1({fibLevels: () => day(step), countGate: gateAt(step), env: {...ENV, ENGINE22_ALERT_PRIORITY: "2"}, statePath,
    evaluationTimeMs: ms(iso), nowMs: ms(iso), send: async m => { sent.push(m); return {ok: true}; }, log: x => logs.push(x)});
  await go("2026-12-08T20:03:00Z", 4); // seed
  fs.writeFileSync(sp, "{not json");
  const a = await go("2026-12-08T20:13:00Z", 5); // a real change on this bar is NOT phoned (memory lost): reseed + one notice
  assert.equal(a.sent.length, 1);
  assert.match(a.sent[0], /^STATUS_CHANGE:STORE_UNREADABLE:[0-9a-f]{12}$/);
  assert.deepEqual([sent[0].message, sent[0].priority], ["ES Engine 22: status-alert memory was unreadable; statuses re-read now without alerts (changes before this were not phoned). Research only.", 0]);
  assert.ok(logs.some(l => /state file unreadable \(fingerprint [0-9a-f]{12}\): reseeding, one alert/.test(l)));
  assert.equal(JSON.parse(fs.readFileSync(sp, "utf8")).schema, "engine22.statusChangeAlerts.v2");
  // The same corruption again (same fingerprint): reseeded, not phoned twice.
  fs.writeFileSync(sp, "{not json");
  assert.deepEqual((await go("2026-12-08T20:23:00Z", 5)).sent, []);
  const b = await go("2026-12-08T20:33:00Z", 7); // after the reseed, changes alert again
  assert.deepEqual(b.sent, ["STATUS_CHANGE:20261208T2030Z"]);
});

test("gap restart: more than 3 bars missed -> silent reseed + one normal 'alerts resumed' line; 3 or fewer -> normal diff", async () => {
  reset();
  const sent = [], statePath = path.join(tmp, "gap.json");
  const go = (iso, step) => dispatchTransitionAlertsV1({fibLevels: () => day(step), countGate: gateAt(step), env: {...ENV, ENGINE22_ALERT_PRIORITY: "2"}, statePath,
    evaluationTimeMs: ms(iso), nowMs: ms(iso), send: async m => { sent.push(m); return {ok: true}; }, log: () => {}});
  await go("2026-12-08T20:03:00Z", 4); // seed at 20:00Z
  const g = await go("2026-12-08T20:53:00Z", 7); // 20:10-20:40 missed (4 bars): the step-7 changes are not phoned
  assert.deepEqual(g.sent, ["STATUS_CHANGE:RESUMED:20261208T2050Z"]);
  assert.deepEqual([sent[0].message, sent[0].priority], ["ES Engine 22: alerts resumed, 4 closed 10m bars missed; statuses re-read now without alerts. Research only.", 0]);
  const n = await go("2026-12-08T21:33:00Z", 9); // 21:00-21:20 missed (3 bars): a normal diff
  assert.deepEqual(n.sent, ["STATUS_CHANGE:20261208T2130Z"]);
  assert.match(sent[1].message, /must hold 7212\.75 BROKEN/);
});

test("provisional vs closed evidence: only ES_10M_COMPLETED_OHLC (or owner) is closed; other sources wait one settled bar", () => {
  const lvl = ev => ({subminute: {degree: "subminute", levels: [{key: "r500", ratio: 0.5, price: 7244.5, status: ev ? "TOUCHED" : "WATCH", touchEvidenceType: ev}]}});
  const b = i => ms("2026-12-08T20:00:00Z") + i * 600000;
  for (const ev of ["ES_CURRENT_PRICE", "ES_CONSECUTIVE_SNAPSHOT_RANGE", "PREVIOUS_SNAPSHOT", "ES_SNAPSHOT_OBSERVATION"]) {
    const s0 = diffStatusV1({elements: collectStatusElementsV1(lvl(null)), barCloseMs: b(0)}).next;
    const d1 = diffStatusV1({prev: s0, elements: collectStatusElementsV1(lvl(ev)), barCloseMs: b(1)});
    const d2 = diffStatusV1({prev: d1.next, elements: collectStatusElementsV1(lvl(ev)), barCloseMs: b(2)});
    assert.deepEqual([d1.changes.length, d2.changes.length], [0, 1], ev);
  }
  const s0 = diffStatusV1({elements: collectStatusElementsV1(lvl(null)), barCloseMs: b(0)}).next;
  assert.equal(diffStatusV1({prev: s0, elements: collectStatusElementsV1(lvl("ES_10M_COMPLETED_OHLC")), barCloseMs: b(1)}).changes.length, 1);
  assert.equal(diffStatusV1({prev: s0, elements: collectStatusElementsV1(lvl("OWNER_W2_LOW_ANCHOR")), barCloseMs: b(1)}).changes.length, 0); // owner: silent
});

test("replaced cards (live: false) are skipped; ids never positional; waveEnd keeps the 7 main keys; closed-bar touch dated at the bar close", () => {
  const fl = waveReadFibLevelsV1({ownerNov29LowerDegree: {
    submicro: {degree: "submicro", status: "SUPERSEDED_NEUTRAL", stage: "X_SUPERSEDED", supersededBy: {degree: "subminute"}, readerRedirect: "subminute", levels: [],
      waveEnd: {status: "DEVELOPING", wave: "C", price: null, label: "C: DEVELOPING", level: null}},
    subminute: {degree: "subminute", levels: [{key: "r500", ratio: 0.5, price: 7244.5, status: "TOUCHED", touchEvidenceType: "ES_10M_COMPLETED_OHLC",
      touchedAt: "2026-12-08T20:00:00Z", touchBarStartUtc: "2026-12-08T20:00:00Z"}]}}});
  assert.equal(fl.submicro.live, false);
  assert.equal(fl.subminute.live, undefined);
  assert.deepEqual(fl.submicro.waveEnd, {status: "DEVELOPING", price: null, wave: "C", dateAz: null, timeAz: null, publishedAtUtc: null, label: "C: DEVELOPING"});
  const els = collectStatusElementsV1(fl);
  assert.ok(els.every(e => e.degree !== "submicro"));
  assert.equal(els.find(e => e.id === "subminute:levels.[r500]").time, "2026-12-08T20:10:00.000Z");
  const w = collectStatusElementsV1({x: {degree: "x", waves: [{wave: 1, mark: "(1)", status: "CANDIDATE"}, {wave: 2, mark: "(2)", status: "IN_PROGRESS"}]}});
  assert.ok(w.every(e => !/\[\d+\]/.test(e.id)));
});

test("wave-end siren priority: any move INTO CANDIDATE buzzes; only CANDIDATE -> DEVELOPING is normal", async () => {
  const {changeIsHigh} = await import("../logic/engine22/transition/statusChangeAlertsV1.js");
  const we = (from, to) => ({cls: "WAVE_END", status: to, from});
  for (const from of ["DEVELOPING", "WATCH", "NOT_DONE", "CANDIDATE", null]) assert.equal(changeIsHigh(we(from, "CANDIDATE")), true, `${from} -> CANDIDATE`);
  assert.equal(changeIsHigh(we("CANDIDATE", "DEVELOPING")), false);
  // Through the dispatcher, both directions on a live card.
  reset();
  const sent = [], statePath = path.join(tmp, "siren.json"), env = {...ENV, ENGINE22_ALERT_PRIORITY: "2"};
  const card = st => ({x: {degree: "x", waveEnd: {status: st, wave: "(C)", price: st === "CANDIDATE" ? 7212.75 : null, level: st === "CANDIDATE" ? "0.786" : null,
    levelPrice: st === "CANDIDATE" ? 7214 : null}}});
  const go = (iso, st) => dispatchTransitionAlertsV1({fibLevels: () => card(st), env, statePath, evaluationTimeMs: ms(iso), nowMs: ms(iso),
    send: async m => { sent.push(m); return {ok: true}; }, log: () => {}});
  await go("2026-12-08T16:03:00Z", "DEVELOPING"); // seed
  await go("2026-12-08T16:13:00Z", "CANDIDATE");
  await go("2026-12-08T16:23:00Z", "DEVELOPING");
  assert.deepEqual(sent.map(m => [m.message, m.priority]), [
    ["ES Engine 22: X (C) end CANDIDATE 7212.75 at 0.786 (7214.00). Research only.", 2],
    ["ES Engine 22: X (C) end DEVELOPING. Research only.", 0]]);
  assert.deepEqual([sent[0].retry, sent[0].expire], [60, 3600]);
});

test("Pushover off: high alerts queued meanwhile never fire hours later; one normal 'N alerts expired' line instead", async () => {
  reset();
  const sent = [], logs = [], statePath = path.join(tmp, "pushoff.json"), env = {...ENV, ENGINE22_ALERT_PRIORITY: "2"};
  let off = true;
  const go = (iso, step) => dispatchTransitionAlertsV1({fibLevels: () => day(step), countGate: gateAt(step), env, statePath, evaluationTimeMs: ms(iso), nowMs: ms(iso),
    send: async m => (off ? {ok: true, skipped: "disabled"} : (sent.push(m), {ok: true})), log: x => logs.push(x)});
  await go("2026-12-08T16:03:00Z", 0);  // seed
  await go("2026-12-08T16:13:00Z", 1);  // high: (C) end CANDIDATE (Pushover off: not sent, stays queued)
  for (const iso of ["2026-12-08T16:23:00Z", "2026-12-08T16:33:00Z", "2026-12-08T16:43:00Z"]) await go(iso, 1);
  assert.equal(sent.length, 0);
  await go("2026-12-08T16:53:00Z", 1);  // 4 bars later: expired
  off = false;
  const r = await go("2026-12-08T17:03:00Z", 1);
  assert.deepEqual(r.sent, ["STATUS_CHANGE:EXPIRED:20261208T1650Z"]);
  assert.deepEqual(sent.map(m => [m.message, m.priority]), [["ES Engine 22: 1 status alert expired while alerts were off (not sent late). Research only.", 0]]);
  assert.ok(logs.some(l => /dropped STATUS_CHANGE:20261208T1610Z \(high priority, more than 3 bars old, not sent\)/.test(l)));
  assert.ok(!JSON.stringify(logs).includes("secret"));
});

test("published waveEnd stays a strict superset of main's (the 7 keys exactly, null included) for every card at several times", async () => {
  const {loadOwnerAnchors} = await import("../logic/engine22/anchors/readOwnerAnchorsV1.js");
  const {buildOwnerNov29LowerDegreeResearchV1} = await import("../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js");
  const {applyOwnerPriceTouchesV1} = await import("../logic/engine22/wave/applyOwnerPriceTouchesV1.js");
  const LIVE = loadOwnerAnchors(), T = 600000;
  // Main's waveEnd (recount block): exactly these 7 keys, null when the card has no value.
  const mainWaveEnd = w => ({status: w.status ?? null, price: typeof w.price === "number" && Number.isFinite(w.price) ? w.price : null, wave: w.wave ?? null,
    dateAz: w.dateAz ?? null, timeAz: w.timeAz ?? null, publishedAtUtc: w.publishedAtUtc ?? null, label: w.label ?? null});
  let checked = 0;
  for (const iso of ["2026-12-03T23:30:00Z", "2026-12-06T22:00:00Z", "2026-12-07T20:11:00Z", "2026-12-08T13:30:00Z", "2026-12-08T22:51:00Z", "2026-12-08T23:31:00Z"]) {
    const t = ms(iso), bars = [];
    for (let x = t - 6 * 3600000; x + T <= t; x += T) bars.push({time: x / 1000, open: 7245, high: 7250, low: x === t - 3 * T ? 7205 : 7240, close: x === t - 3 * T ? 7209 : 7244});
    const cw = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: 7244,
      ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})}, currentPrice: 7244, bars10m: bars, evaluationTimeMs: t});
    const fl = waveReadFibLevelsV1(cw);
    for (const [deg, card] of Object.entries(cw.ownerNov29LowerDegree ?? {})) {
      if (!card?.waveEnd || typeof card.waveEnd !== "object" || !fl[deg]?.waveEnd) continue;
      const want = mainWaveEnd(card.waveEnd), got = fl[deg].waveEnd;
      for (const [k, v] of Object.entries(want)) assert.ok(k in got && Object.is(got[k], v), `${iso} ${deg}.waveEnd.${k}: ${JSON.stringify(v)} vs ${JSON.stringify(got[k])}`);
      checked++;
    }
  }
  assert.ok(checked >= 6, `checked ${checked}`);
  // New keys only when the card carries them; the 7 keys even when null.
  const one = waveReadFibLevelsV1({ownerNov29LowerDegree: {subminute: {degree: "subminute", levels: [], waveEnd: {status: "DEVELOPING", wave: "C"}}}}).subminute.waveEnd;
  assert.deepEqual(one, {status: "DEVELOPING", price: null, wave: "C", dateAz: null, timeAz: null, publishedAtUtc: null, label: null});
});

test("minor: touchedAt + 10 min for a completed-bar touch without its bar start; same-price items keep distinct ids; any return to DEVELOPING is normal", async () => {
  const {changeIsHigh} = await import("../logic/engine22/transition/statusChangeAlertsV1.js");
  const e = collectStatusElementsV1({x: {degree: "x", levels: [{key: "r5", price: 1, status: "TOUCHED", touchEvidenceType: "ES_10M_COMPLETED_OHLC", touchedAt: "2026-12-08T20:00:00Z"}],
    pts: [{price: 7212.75, label: "C", status: "CANDIDATE"}, {price: 7212.75, label: "W1 start", status: "CANDIDATE"}]}});
  assert.equal(e.find(x => x.id === "x:levels.[r5]").time, "2026-12-08T20:10:00.000Z");
  const pts = e.filter(x => x.id.startsWith("x:pts."));
  assert.equal(new Set(pts.map(x => x.id)).size, 2);
  assert.ok(pts.every(x => /^x:pts\.\[p7212\.75-[0-9a-f]{12}\]$/.test(x.id)));
  for (const from of ["CANDIDATE", "NOT_DONE", "KILLED", null]) assert.equal(changeIsHigh({cls: "WAVE_END", status: "DEVELOPING", from}), false, `${from} -> DEVELOPING`);
});
