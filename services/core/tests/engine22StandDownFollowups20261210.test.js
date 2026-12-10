// Engine 22 P16 follow-ups (Sentinel review of #744). Synthetic fixtures only: prices are made up for the test. Research only.
//  1. A broken stand-down line re-arms on the other side: a reclaim close alerts again, a wick back is a flag.
//  2. CME equity holidays / early closes are CLOSED (shared calendar): no reminders, no UNKNOWN from a holiday's missing bars.
//  3. UNKNOWN waits for the gate's own debounce before its first reminder; KILLED stays immediate.
//  4. Engine 22 build failure (gate UNKNOWN) still computes standDown and sends reminders.
//  5. First deploy seeds high / low since from the bar archive, else labels "since <window start>".
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests} from "../logic/engine22/transition/transitionAlertsV1.js";
import {resetStatusChangeStateForTests} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {applyStandDownV1, evaluateStandDownV1, resetStandDownMemoryForTests, standDownReminderText} from "../logic/engine22/gate/standDownV1.js";
import {evaluateCountGateV1, globexOpenAtV1, globexSessionV1, resetCountGateMemoryForTests} from "../logic/engine22/gate/countGateV1.js";
import {unavailableCountGateAndStandDownV1} from "../logic/engine22/gate/countGateUnavailableAlertV1.js";
import {CME_EQUITY_HOLIDAYS, cmeEquityHolidayClosedV1} from "../logic/calendar/cmeEquityFuturesCalendarV1.js";

const ms = iso => Date.parse(iso);
const iso = t => new Date(t).toISOString().replace(".000Z", "Z");
const MIN = 60000, BAR = 10 * MIN;
const ENV = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES", PUSHOVER_MIN_INTERVAL_SEC: "0", ENGINE22_ALERT_PRIORITY: "1"};
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "e22-sd-fu-"));
const reset = () => { resetTransitionAlertsForTests(); resetStandDownMemoryForTests(); resetStatusChangeStateForTests(); resetCountGateMemoryForTests(); };
const sender = () => { const sent = []; return {sent, send: async m => { sent.push(m); return {ok: true}; }}; };
const reminders = sent => sent.filter(m => /STAND DOWN since/.test(m.message));

// Made-up Minute-like card: (i) 6982.50 -> 7438.25 (455.75); (ii) backstop of (i) rounded to 0.25 (0.618 = 7156.50).
const R = [0.236, 0.382, 0.5, 0.618, 0.786];
const card = () => ({degree: "minute", activeWave: "W3", direction: "UP", stage: "W3_UP_CANDIDATE",
  killRule: {price: 6982.5, rule: "10m close below 6982.50"}, hardLimit: {price: 6982.5},
  mustHold: {price: 7190, type: "CLOSE_BELOW", timeframe: "10m", rule: "10m close below 7190.00", status: "BROKEN"},
  w2Backstop: {levels: R.map(r => ({ratio: r, price: Math.round((7438.25 - 455.75 * r) / 0.25) * 0.25})), hardLimit: 6982.5, label: "(ii) retrace backstop"},
  levels: []});
const T0 = ms("2026-12-09T20:30:00Z"); // Wednesday 13:30 AZ: the kill bar closed here (ETH)
const gate = (since = T0) => ({schema: "engine22.countGate.v1", status: "KILLED", reasons: ["KILLED:minute"], statusSinceUtc: iso(since),
  degreesChecked: [{degree: "minute", state: "KILLED", killKind: "MUST_HOLD", killType: "CLOSE_BELOW", firedLine: 7190, killLine: 6982.5, killClose: 7180.5,
    killBarStartUtc: iso(since - BAR), killBarCloseUtc: iso(since)}]});
// Bars from the kill bar on: closes given per 10m bar (h / l around the close unless set).
const series = rows => rows.map((r, i) => ({time: (T0 - BAR + i * BAR) / 1000, open: r.c, high: r.h ?? r.c + 1, low: r.l ?? r.c - 1, close: r.c}));

test("1. a broken line re-arms: fall to 7090, rally to 7175 -> the 7156.50 line alerts on the reclaim close; a wick back = flag", async () => {
  reset();
  const dir = tmpDir(), {sent, send} = sender();
  const env = {...ENV, ENGINE22_STANDDOWN_REMINDERS_ENABLED: "0"};
  const statePath = path.join(dir, "t-alerts.json"), storePath = path.join(dir, "t-standdown.json");
  const rows = [{c: 7180.5}, {c: 7178}];
  const step = async () => {
    const t = T0 - BAR + rows.length * BAR + 2 * MIN; // latest bar settled
    const sd = applyStandDownV1({countGate: gate(), cards: {minute: card()}, bars10m: series(rows), currentPrice: rows.at(-1).c, evaluationTimeMs: t, nowMs: t, storePath, alertsStatePath: statePath, env});
    await dispatchTransitionAlertsV1({standDown: sd, env, send, statePath, evaluationTimeMs: t, nowMs: t, log: () => {},
      fibLevels: () => waveReadFibLevelsV1({ownerNov29LowerDegree: {minute: card()}}, {standDown: sd})});
    return sd;
  };
  await step(); // seed
  rows.push({c: 7150, l: 7148}); // close below 7156.50: break
  await step();
  assert.match(sent.at(-1).message, /stand-down line Minute \(ii\) 0\.618 7156\.50: 10m close 7150\.00 below \(break, not a wave end\)/);
  rows.push({c: 7120}, {c: 7090, l: 7088}); // falls on (0.786 7080.00 untouched)
  await step(); await step();
  const n1 = sent.length;
  rows.push({c: 7150, h: 7158}); // wick back above 7156.50, close held below
  let sd = await step();
  assert.equal(sent.length, n1 + 1);
  assert.match(sent.at(-1).message, /stand-down line Minute \(ii\) 0\.618 7156\.50 touched by wick \(high 7158\.00\), close held \(flag\)/);
  rows.push({c: 7175, h: 7176}); // reclaim: 10m close back above 7156.50
  sd = await step();
  assert.equal(sent.length, n1 + 2);
  assert.match(sent.at(-1).message, /7156\.50: 10m close 7175\.00 above \(break, reclaim \/ cross #2, not a wave end\)/);
  assert.equal(sent.at(-1).priority, 1);
  const line = sd.cards.minute.find(l => l.price === 7156.5);
  assert.deepEqual([line.status, line.side, line.crossings, line.legId], ["BROKEN", "BELOW", 2, "x2"]);
});

test("1b. a #744-format store (break without re-arm) migrates without a re-alert", () => {
  const stored = {schema: "engine22.standDownStore.v1", episode: {key: `KILLED:${iso(T0)}`, sinceUtc: iso(T0)}, refPrice: 7180.5,
    lines: {"minute:7156.5": {side: "BELOW", status: "BROKEN", barStartUtc: iso(T0 + BAR), close: 7150, extreme: 7148}}};
  const t = T0 + 4 * BAR;
  const {standDown} = evaluateStandDownV1({countGate: gate(), cards: {minute: card()}, bars10m: series([{c: 7180.5}, {c: 7150}, {c: 7140}, {c: 7130}]),
    evaluationTimeMs: t, stored, env: ENV});
  const l = standDown.cards.minute.find(x => x.price === 7156.5);
  assert.deepEqual([l.status, l.side, l.crossings, l.legId], ["BROKEN", "ABOVE", 1, undefined]); // same #708 signature as #744: no re-alert
});

test("2. CME calendar: holidays / early closes are closed; reminders none; the gate is not UNKNOWN from a holiday's missing bars", async () => {
  // Christmas 2026: Thu 12/24 halts 12:15 CT, closed Fri 12/25, reopens Sun 12/27 17:00 CT. New Year: no 12/31 evening session.
  assert.equal(globexOpenAtV1(ms("2026-12-24T18:10:00Z")), true);  // 12:10 CT
  assert.equal(globexOpenAtV1(ms("2026-12-24T18:15:00Z")), false); // 12:15 CT
  assert.equal(globexOpenAtV1(ms("2026-12-24T23:30:00Z")), false); // 17:30 CT before a CLOSED day
  assert.equal(globexOpenAtV1(ms("2026-12-25T16:00:00Z")), false);
  assert.equal(globexOpenAtV1(ms("2026-12-27T23:00:00Z")), true);  // Sun 17:00 CT
  assert.equal(globexOpenAtV1(ms("2026-12-31T21:00:00Z")), true);  // 15:00 CT regular
  assert.equal(globexOpenAtV1(ms("2026-12-31T23:30:00Z")), false); // no evening session before 1/1
  assert.equal(globexOpenAtV1(ms("2026-11-26T18:30:00Z")), false); // Thanksgiving 12:30 CT
  assert.equal(globexOpenAtV1(ms("2026-11-26T23:30:00Z")), true);  // reopens 17:00 CT
  assert.equal(cmeEquityHolidayClosedV1({ymdCt: "2026-12-10", minuteCt: 600}), null);
  assert.equal(CME_EQUITY_HOLIDAYS["2026-12-25"].type, "CLOSED");
  // Reminders: KILLED all through Christmas Day -> none.
  reset();
  const {sent, send} = sender();
  for (let t = ms("2026-12-25T14:00:00Z"); t <= ms("2026-12-25T22:00:00Z"); t += 30 * MIN) {
    const sd = evaluateStandDownV1({countGate: gate(ms("2026-12-24T18:00:00Z")), cards: {minute: card()}, evaluationTimeMs: t, env: ENV}).standDown;
    assert.equal(sd.reminder.session, "CLOSED");
    await dispatchTransitionAlertsV1({standDown: sd, env: ENV, send, evaluationTimeMs: t, nowMs: t, log: () => {}});
  }
  assert.equal(reminders(sent).length, 0);
  // Gate: last bar 12/24 12:10 CT; on 12/25 no bars -> session closed, not UNKNOWN. On a regular day the same gap is UNKNOWN.
  const bars = [{time: ms("2026-12-24T17:50:00Z") / 1000, open: 1, high: 1, low: 1, close: 1}];
  const cards = {anchorSource: "OWNER_ANCHORS_FILE"};
  assert.equal(evaluateCountGateV1({cards, bars10m: bars, evaluationTimeMs: ms("2026-12-25T16:00:00Z")}).gate.status, "OK");
  assert.equal(evaluateCountGateV1({cards, bars10m: bars, evaluationTimeMs: ms("2026-12-24T20:00:00Z")}).gate.status, "OK");
  const reg = [{time: ms("2026-12-10T17:00:00Z") / 1000, open: 1, high: 1, low: 1, close: 1}];
  assert.equal(evaluateCountGateV1({cards, bars10m: reg, evaluationTimeMs: ms("2026-12-10T18:00:00Z")}).gate.status, "UNKNOWN");
  // After the reopen the 20 min freshness counts from the session open.
  assert.equal(globexSessionV1(ms("2026-12-27T23:10:00Z")).openedAtMs, ms("2026-12-27T23:00:00Z"));
});

test("3. UNKNOWN waits for the gate's debounce before the first reminder; KILLED is immediate", async () => {
  reset();
  const {sent, send} = sender();
  const t = ms("2026-12-10T18:00:00Z");
  const unk = ready => ({schema: "engine22.countGate.v1", status: "UNKNOWN", reasons: ["ENGINE22_10M_BARS_STALE"], statusSinceUtc: iso(t - 2 * MIN), degreesChecked: [],
    alert: {id: "x", ready}});
  let sd = evaluateStandDownV1({countGate: unk(false), evaluationTimeMs: t, env: ENV}).standDown;
  assert.equal(sd.reminder.ready, false);
  assert.equal(sd.reminder.nextReminderUtc, null);
  await dispatchTransitionAlertsV1({standDown: sd, env: ENV, send, evaluationTimeMs: t, nowMs: t, log: () => {}});
  assert.equal(reminders(sent).length, 0);
  sd = evaluateStandDownV1({countGate: unk(true), evaluationTimeMs: t + 6 * MIN, env: ENV}).standDown;
  await dispatchTransitionAlertsV1({standDown: sd, env: ENV, send, evaluationTimeMs: t + 6 * MIN, nowMs: t + 6 * MIN, log: () => {}});
  assert.equal(reminders(sent).length, 1);
  assert.match(sent[0].message, /count data unknown: ENGINE22_10M_BARS_STALE/);
  const k = evaluateStandDownV1({countGate: gate(), cards: {minute: card()}, evaluationTimeMs: T0 + MIN, env: ENV}).standDown;
  assert.equal(k.reminder.ready, true);
});

test("4. Engine 22 build failure: standDown computed and reminders sent after the UNKNOWN debounce", async () => {
  reset();
  const dir = tmpDir(), {sent, send} = sender();
  const storePath = path.join(dir, "e22-transitions-count-gate.json");
  const calls = [];
  const dispatch = args => { calls.push(args); return dispatchTransitionAlertsV1({...args, env: ENV, send, log: () => {}}); };
  const t1 = ms("2026-12-10T18:00:00Z");
  const bars10m = [{time: (t1 - 20 * MIN) / 1000, open: 5100, high: 5105, low: 5095, close: 5101}];
  const a = unavailableCountGateAndStandDownV1({reason: "ENGINE22_WAVE_BUILD_FAILED", evaluationTimeMs: t1, nowMs: t1, storePath, dispatch, bars10m, env: ENV});
  assert.equal(a.gate.status, "UNKNOWN");
  assert.equal(a.standDown.active, true);
  assert.equal(a.standDown.reminder.ready, false);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(reminders(sent).length, 0);
  const t2 = t1 + 6 * MIN;
  const b = unavailableCountGateAndStandDownV1({reason: "ENGINE22_WAVE_BUILD_FAILED", evaluationTimeMs: t2, nowMs: t2, storePath, dispatch, bars10m, env: ENV});
  assert.equal(b.standDown.reminder.ready, true);
  assert.equal(b.standDown.sinceUtc, iso(t1));
  await new Promise(r => setTimeout(r, 50));
  assert.equal(reminders(sent).length, 1);
  assert.match(reminders(sent)[0].message, /STAND DOWN since 12\/10 11:00 AZ \(count data unknown: ENGINE22_WAVE_BUILD_FAILED\) — price 5101\.00/);
  assert.ok(sent.some(m => /count data unknown/.test(m.title)), "the gate's own UNKNOWN alert still goes once");
  assert.ok(fs.existsSync(path.join(dir, "e22-transitions-standdown.json")));
});

test("5. first deploy: high / low since seeded from the bar archive; without it, labelled since <window start>", () => {
  reset();
  const t = T0 + 30 * BAR;
  const recent = series(Array.from({length: 31}, () => ({c: 7100}))).slice(20); // window starts 20 bars after the start
  // Archived bars carry their contract; only the live contract's bars seed (Sentinel #745 follow-up).
  const archived = series(Array.from({length: 31}, (_, i) => ({c: i === 5 ? 7060 : 7100, l: i === 5 ? 7055 : 7099, h: i === 2 ? 7201 : 7101}))).map(b => ({...b, contract: "ESZ6"}));
  const env = {...ENV, REPLAY_DATA_DIR: "/nonexistent-test-root"};
  const seeded = applyStandDownV1({countGate: gate(), cards: {minute: card()}, bars10m: recent, evaluationTimeMs: t, nowMs: t, env,
    readArchiveFn: ({tf}) => (tf === "10m" ? archived : []), liveContract: "ESZ6"});
  assert.equal(seeded.lowSince.price, 7055);
  assert.equal(seeded.highSince.price, 7201);
  assert.equal(seeded.highLowCoverage, "FULL");
  reset();
  const partial = applyStandDownV1({countGate: gate(), cards: {minute: card()}, bars10m: recent, evaluationTimeMs: t, nowMs: t, env: ENV});
  assert.equal(partial.highLowCoverage, "PARTIAL_WINDOW");
  assert.equal(partial.highLowFromUtc, iso(T0 + 20 * BAR));
  assert.match(standDownReminderText(partial), /— since 12\/09 16:50 AZ high 7101\.00 \/ low 7099\.00 —/);
});
