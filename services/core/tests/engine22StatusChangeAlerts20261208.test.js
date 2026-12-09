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
  touchedAt: null, touchEvidenceType: touched.includes(r) ? "CLOSED_BAR" : null}));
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
    mustHold: {price: 7190.00, status: "WATCHING", rule: "10m close below 7190.00", stopsNewTrades: true},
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
  if (step === 6) sub.levels = levels([0.236, 0.382, 0.5, 0.618]).map(l => l.ratio === 0.618 ? {...l, touchEvidenceType: "LIVE_PRICE"} : l); // live quote only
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
const EXPECTED = [
  ["STATUS_CHANGE:subminute:20261208T1610Z", "Engine 22: Subminute wave end", "ES Engine 22: Subminute (C) end CANDIDATE 7212.75 at 0.786 (7214.00). Stop line 7190.00; confirms on 10m close >7273.25. Research only."],
  ["STATUS_CHANGE:subminute:20261208T1800Z", "Engine 22: Subminute confirm line", "ES Engine 22: Subminute 10m close 7274.00 above 7273.25 (confirm line; owner confirms). Stop line 7190.00; confirms on 10m close >7273.25. Research only."],
  ["STATUS_CHANGE:subminute:20261208T2000Z", "Engine 22: Subminute level reached", "ES Engine 22: Subminute level 0.236 7261.25 reached; level 0.382 7252.00 reached. Must hold 7212.75; stop line 7190.00; confirms on 10m close >7273.25. Research only."],
  ["STATUS_CHANGE:subminute:20261208T2100Z", "Engine 22: Subminute level reached", "ES Engine 22: Subminute level 0.5 7244.50 reached; in the best zone 7244.50-7237.00 (low so far 7243.00). Must hold 7212.75; stop line 7190.00; confirms on 10m close >7273.25. Research only."],
  ["STATUS_CHANGE:subminute:20261208T2220Z", "Engine 22: Subminute wick past a line", "ES Engine 22: Subminute must hold 7212.75 breached by wick (low 7211.00), close held; level 0.618 7237.00 reached; level 0.786 7226.25 reached. Must hold 7212.75; stop line 7190.00; confirms on 10m close >7273.25. Research only."],
  ["STATUS_CHANGE:subminute:20261208T2240Z", "Engine 22: Subminute line broken", "ES Engine 22: Subminute must hold 7212.75 BROKEN (10m close 7209.25); Subminute (1) / (2) from 7212.75 void: 10m close below the (C) low; owner to set the new (C). Must hold 7212.75; stop line 7190.00; confirms on 10m close >7273.25. Research only."],
  ["STATUS_CHANGE:minute:20261208T2300Z", "Engine 22: Minute wave end", "ES Engine 22: Minute (ii) C end candidate 7209.50 failed: 10m close 7188.50 below the owner invalidation 7190.00. Must hold 7190.00. Research only."],
  ["STATUS_CHANGE:subminute:20261208T2300Z", "Engine 22: Subminute line broken", "ES Engine 22: Subminute A-B-C pattern DEAD (owner recounts). Must hold 7212.75; stop line 7190.00; confirms on 10m close >7273.25. Research only."],
];

async function runDay({statePath, env = ENV, steps = RUN, sent, extra = {}, restartAt = -1}) {
  const outs = [];
  for (const [i, [iso, step]] of steps.entries()) {
    if (i === restartAt) { resetTransitionAlertsForTests(); resetStatusChangeStateForTests(); }
    const t = ms(iso);
    outs.push(await dispatchTransitionAlertsV1({fibLevels: () => (extra[i] ?? day)(step), env, statePath, evaluationTimeMs: t, nowMs: t,
      send: async m => { sent.push(m); return {ok: true}; }, log: () => {}}));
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
  assert.ok(!sent.some(m => /must hold 7190\.00 BROKEN/.test(m.message)));
  const all = JSON.stringify(sent);
  assert.ok(!all.includes("tok-secret") && !all.includes("user-secret") && !/\b(buy|sell)\b/i.test(all));
  assert.ok(sent.every(m => m.message.length <= 1024 && m.message.endsWith("Research only.")));
});

test("priority: line broken / wave end / confirm at ENGINE22_ALERT_PRIORITY; level reached and wick at normal (0)", async () => {
  reset();
  const sent = [];
  await runDay({statePath: path.join(tmp, "prio.json"), sent, env: {...ENV, ENGINE22_ALERT_PRIORITY: "2", ENGINE22_ALERT_RETRY_SEC: "60", ENGINE22_ALERT_EXPIRE_SEC: "3600"}});
  assert.deepEqual(sent.map(m => m.priority), [2, 2, 0, 0, 0, 2, 2, 2]);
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
  assert.deepEqual(ids.filter(x => x.includes(":nanominute:")), ["STATUS_CHANGE:nanominute:20261208T2000Z", "STATUS_CHANGE:nanominute:20261208T2100Z"]);
  assert.ok(sent.some(m => m.message === "ES Engine 22: Nanominute level 0.5 7250.00 reached. Research only."));
  assert.ok(sent.some(m => m.title === "Engine 22: Nanominute wave end" && /\(v\) end CANDIDATE 7243.00 at 0.5 \(7244.50\)/.test(m.message)));
  // The other degrees' alerts are unchanged.
  assert.deepEqual(ids.filter(x => !x.includes(":nanominute:")), EXPECTED.map(e => e[0]));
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

test("rate limit: two degrees changing on one bar go out one PUSHOVER_MIN_INTERVAL_SEC apart; the queued one is not lost", async () => {
  reset();
  const sent = [], statePath = path.join(tmp, "rate.json"), env = {...ENV, PUSHOVER_MIN_INTERVAL_SEC: "120"};
  const go = iso => dispatchTransitionAlertsV1({fibLevels: () => day(iso[1]), env, statePath, evaluationTimeMs: ms(iso[0]), nowMs: ms(iso[0]),
    send: async m => { sent.push(m); return {ok: true}; }, log: () => {}});
  await go(RUN[11]); // seed at step 9
  const a = await go(RUN[12]);
  assert.deepEqual([a.sent, a.skipped.map(x => x.reason)], [["STATUS_CHANGE:minute:20261208T2300Z"], ["MIN_INTERVAL"]]);
  const b = await go(["2026-12-08T23:06:00Z", 10]);
  assert.deepEqual(b.sent, ["STATUS_CHANGE:subminute:20261208T2300Z"]);
});

test("walker: ids are degree + path + level key; history copies are not live; owner-anchor touches are silent", () => {
  const d = day(5);
  d.subminute.voidedLevels = [{key: "r500", ratio: 0.5, price: 1, status: "TOUCHED"}];
  d.subminute.levels[4] = {...d.subminute.levels[4], status: "TOUCHED", touchEvidenceType: "OWNER_W2_LOW_SO_FAR"};
  const els = collectStatusElementsV1(d);
  assert.ok(els.some(e => e.id === "subminute:levels.[r500]" && e.status === "TOUCHED"));
  assert.ok(!els.some(e => /voided/i.test(e.id)));
  const prev = diffStatusV1({elements: collectStatusElementsV1(day(4)), barCloseMs: ms("2026-12-08T20:00:00Z")}).next;
  const {events} = diffStatusV1({prev, elements: els, barCloseMs: ms("2026-12-08T21:00:00Z")});
  assert.deepEqual(events[0].changes.map(c => c.id), ["subminute:levels.[r500]", "subminute:completionLevels"]);
});

test("one point published twice (abc.c and abcStatus.c) gives one phrase", async () => {
  const {buildStatusChangeAlert} = await import("../logic/engine22/transition/statusChangeAlertsV1.js");
  const ch = (id, node) => ({id, path: id.split(":")[1], key: "c", status: "CONFIRMED", cls: "CONFIRM", from: "CANDIDATE", node});
  const a = buildStatusChangeAlert({degree: "subminute", changes: [ch("subminute:abc.c", {status: "CONFIRMED"}), ch("subminute:abcStatus.c", {price: 7212.75, status: "CONFIRMED"})]});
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
    "subminute:levels.[r500]", "subminute:w1MustHold", "subminute:waves.[0]"]);
});

// Integration: the real 12/08 cards (owner anchors file) + synthetic 10m bars, through the published fibLevels and the dispatcher.
test("real 12/08 cards + synthetic bars: Subminute wick then 10m close below (C) 7212.75 alert from the published object", async () => {
  const {loadOwnerAnchors} = await import("../logic/engine22/anchors/readOwnerAnchorsV1.js");
  const {buildOwnerNov29LowerDegreeResearchV1} = await import("../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js");
  const {applyOwnerPriceTouchesV1} = await import("../logic/engine22/wave/applyOwnerPriceTouchesV1.js");
  const LIVE = loadOwnerAnchors(), T = 600000;
  const drops = {"2026-12-08T23:00:00Z": [7211, 7215], "2026-12-08T23:20:00Z": [7205, 7209]}; // wick only, then a close below
  const bars = until => { const out = []; for (let t = ms("2026-12-08T22:00:00Z"); t < until; t += T) {
    const d = drops[new Date(t).toISOString().replace(".000Z", "Z")]; out.push({time: t / 1000, open: 7245, high: 7250, low: d?.[0] ?? 7240, close: d?.[1] ?? 7244}); } return out; };
  const view = t => applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: 7244,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})},
    currentPrice: 7244, bars10m: bars(t).filter(x => x.time * 1000 + T <= t), evaluationTimeMs: t});
  reset();
  const sent = [], statePath = path.join(tmp, "real.json");
  const go = iso => dispatchTransitionAlertsV1({fibLevels: () => waveReadFibLevelsV1(view(ms(iso))), env: ENV, statePath, evaluationTimeMs: ms(iso), nowMs: ms(iso),
    send: async m => { sent.push(m); return {ok: true}; }, log: () => {}});
  assert.deepEqual((await go("2026-12-08T22:51:00Z")).sent, []);
  assert.deepEqual((await go("2026-12-08T23:11:00Z")).sent, ["STATUS_CHANGE:subminute:20261208T2310Z"]);
  assert.equal(sent[0].message, "ES Engine 22: Subminute must hold 7212.75 breached by wick (low 7211.00), close held; level 0.618 7235.50 reached; level 0.786 7225.50 reached. Must hold 7212.75; stop line 7190.00; confirms on 10m close >7273.25. Research only.");
  const r = await go("2026-12-08T23:31:00Z");
  assert.ok(r.sent.includes("STATUS_CHANGE:subminute:20261208T2330Z"));
  const broken = sent.find(m => m.title === "Engine 22: Subminute line broken");
  assert.match(broken.message, /^ES Engine 22: Subminute must hold 7212.75 BROKEN \(10m close 7209.00\); Subminute \(1\) \/ \(2\) from 7212.75 void/);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(sent)));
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
