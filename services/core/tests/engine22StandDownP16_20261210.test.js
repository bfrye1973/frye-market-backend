// Engine 22 P16 "Stand down, but never go quiet" (owner 12/10 11:13 AZ). Synthetic fixtures only: every price is made up for the test
// (a Minute-like card, (i) 5000.00 -> 5400.00, must hold 5180.00 broken by a 10m close at 5175.00). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests} from "../logic/engine22/transition/transitionAlertsV1.js";
import {resetStatusChangeStateForTests} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {waveReadFibLevelsV1, buildWaveReadInputsResponse, extractWaveReadState} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {applyStandDownV1, cardWatchLinesV1, evaluateStandDownV1, resetStandDownMemoryForTests, standDownReminderText, isRthAzV1,
  STANDDOWN_REMINDER_KIND, STANDDOWN_EXTREME_KIND} from "../logic/engine22/gate/standDownV1.js";
import {normalizeEngine22Submicro, normalizeEngine22Fib, readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";

const ms = iso => Date.parse(iso);
const iso = t => new Date(t).toISOString().replace(".000Z", "Z");
const MIN = 60000, BAR = 10 * MIN;
const ENV = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES", PUSHOVER_MIN_INTERVAL_SEC: "0", ENGINE22_ALERT_PRIORITY: "1", PUSHOVER_APP_TOKEN: "tok-secret", PUSHOVER_USER_KEY: "user-secret"};
const T0 = ms("2026-12-09T17:00:00Z"); // Wednesday 10:00 AZ (RTH): the kill bar closed here
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "e22-standdown-"));
const clone = x => JSON.parse(JSON.stringify(x));

const minuteCard = () => ({
  degree: "minute", activeWave: "W3", direction: "UP", stage: "W3_UP_CANDIDATE_AFTER_W2_C_END",
  w1: {low: {price: 5000}, high: {price: 5400}}, w2Low: {price: 5190.25, status: "CANDIDATE"},
  waves: [{wave: 1, mark: "(i)", from: {price: 5000}, to: {price: 5400}}, {wave: 2, mark: "(ii)", from: {price: 5400}, to: {price: 5190.25}}],
  abc: {a: {start: 5400, end: 5300, length: 100}, b: {price: 5390}, c: {status: "END_CANDIDATE"}},
  killRule: {rule: "10m close below 5000.00", price: 5000, type: "CLOSE_BELOW", timeframe: "10m", armedFromUtc: "2026-12-01T00:00:00Z"},
  hardLimit: {price: 5000, label: "HARD LIMIT 5000.00"},
  mustHold: {price: 5180, timeframe: "10m", type: "CLOSE_BELOW", rule: "10m close below 5180.00", status: "BROKEN", brokenAtUtc: iso(T0),
    nextIfBroken: [{price: 5170, label: "(ii) C 2.0"}, {price: 5152.75, label: "(ii) 0.618"}]},
  w2Backstop: {levels: [[0.236, 5305.5], [0.382, 5247.25], [0.5, 5200], [0.618, 5152.75], [0.786, 5085.5]].map(([ratio, price]) => ({ratio, price})),
    hardLimit: 5000, label: "(ii) retrace backstop: ..."},
  levels: [], invalidLevels: [{ratio: 1, price: 5590}],
});
const cards = () => ({minute: minuteCard(), submicro: {degree: "submicro", activeWave: null, stage: "SUPERSEDED_BY_SUBMINUTE_ABC", levels: [], readerRedirect: "subminute"}});
const killedGate = (since = T0) => ({schema: "engine22.countGate.v1", status: "KILLED", reasons: ["KILLED:minute"], statusSinceUtc: iso(since),
  degreesChecked: [{degree: "minute", state: "KILLED", killLine: 5000, killType: "CLOSE_BELOW", killKind: "MUST_HOLD", firedLine: 5180, killClose: 5175,
    killBarStartUtc: iso(since - BAR), killBarCloseUtc: iso(since), killSource: "MUST_HOLD_ES_10M_COMPLETED_OHLC", countKey: "k", mustHold: {rule: "10m close below 5180.00", countKey: "mk"}}]});
const okGate = () => ({schema: "engine22.countGate.v1", status: "OK", reasons: [], degreesChecked: [{degree: "minute", state: "OK"}]});
// Flat closed 10m bars from the kill bar to `until` (low/high/close near 5175 unless overridden by start time).
function bars(until, over = {}) {
  const out = [];
  for (let t = T0 - BAR; t + BAR <= until; t += BAR) {
    const o = over[iso(t)] ?? {};
    out.push({time: t / 1000, open: 5176, high: o.h ?? 5178, low: o.l ?? 5172, close: o.c ?? (t === T0 - BAR ? 5175 : 5176)});
  }
  return out;
}
function sender() {
  const sent = [];
  const send = async msg => { sent.push(msg); return {ok: true, receipt: null}; };
  return {sent, send};
}
const reset = () => { resetTransitionAlertsForTests(); resetStandDownMemoryForTests(); resetStatusChangeStateForTests(); };
// One snapshot run: standDown (store) + dispatch, like buildEngine22WaveStrategy.
async function run({t, gate = killedGate(), c = cards(), dir = null, send, env = ENV, over = {}, withFib = false}) {
  const statePath = dir ? path.join(dir, "e22-transitions-alerts.json") : null;
  const sd = applyStandDownV1({countGate: gate, cards: c, bars10m: bars(t, over), currentPrice: 5176, evaluationTimeMs: t, nowMs: t,
    storePath: dir ? path.join(dir, "e22-transitions-standdown.json") : null, alertsStatePath: statePath, env});
  const out = await dispatchTransitionAlertsV1({countGate: null, standDown: sd, env, send, statePath, evaluationTimeMs: t, nowMs: t,
    cards: c, ...(withFib ? {fibLevels: () => waveReadFibLevelsV1({ownerNov29LowerDegree: c}, {standDown: sd})} : {}), log: () => {}});
  return {sd, out};
}
const reminders = sent => sent.filter(m => /STAND DOWN since/.test(m.message));

test("dead card map: only numbers on the card, one per price, never the dead targets", () => {
  const lines = cardWatchLinesV1(minuteCard(), "minute");
  const prices = lines.map(l => l.price).sort((a, b) => a - b);
  assert.deepEqual(prices, [5000, 5085.5, 5152.75, 5170, 5180, 5190.25, 5200, 5247.25, 5300, 5305.5, 5390, 5400]);
  assert.ok(!prices.includes(5590), "invalidated (iii) targets are not published");
  assert.equal(lines.find(l => l.price === 5085.5).label, "Minute (ii) 0.786");
});

test("KILLED in RTH: reminder at once, then every 30 min; message format; priority from env", async () => {
  reset();
  const {sent, send} = sender();
  for (let t = T0 + MIN; t <= T0 + 91 * MIN; t += 3 * MIN) await run({t, send});
  const r = reminders(sent);
  assert.equal(r.length, 4, r.map(x => x.message).join("\n"));
  assert.equal(r[0].priority, 1);
  assert.match(r[0].message, /^ES Engine 22: STAND DOWN since 12\/09 10:00 AZ \(Minute 10m close 5175\.00 below must hold 5180\.00\) — price 5176\.00 — since then high 5178\.00 \/ low 5172\.00 — nearest lines: above 5180\.00, below 5170\.00 — owner recount needed$/);
  assert.ok(!/\b(buy|sell)\b/i.test(r[0].message));
});

test("ETH: every 60 min; none during the daily halt or the weekend", async () => {
  reset();
  const {sent, send} = sender();
  const a = ms("2026-12-09T21:01:00Z"); // 14:01 AZ: ETH, Globex open until 15:00 AZ
  for (let t = a; t <= ms("2026-12-10T01:02:00Z"); t += 3 * MIN) await run({t, send});
  const times = reminders(sent).length;
  // 21:01 (ETH), halt 22:00-23:00Z (none), 23:01, 00:01 -> 3 (01:01 slot also due) -> 4 with 01:01
  assert.equal(times, 4);
  reset();
  const s2 = sender();
  for (let t = ms("2026-12-12T18:00:00Z"); t <= ms("2026-12-12T20:00:00Z"); t += 3 * MIN) await run({t, send: s2.send}); // Saturday
  assert.equal(reminders(s2.sent).length, 0);
  assert.equal(isRthAzV1(ms("2026-12-09T13:30:00Z")), true);
  assert.equal(isRthAzV1(ms("2026-12-09T20:00:00Z")), false);
});

test("restart-safe: no double send after a restart, nor after the stand-down state file is lost", async () => {
  reset();
  const dir = tmpDir();
  const {sent, send} = sender();
  await run({t: T0 + MIN, send, dir});
  assert.equal(reminders(sent).length, 1);
  reset(); // process restart
  await run({t: T0 + 4 * MIN, send, dir});
  assert.equal(reminders(sent).length, 1);
  fs.rmSync(path.join(dir, "e22-transitions-alerts-standdown.json"), {force: true});
  reset();
  await run({t: T0 + 7 * MIN, send, dir});
  assert.equal(reminders(sent).length, 1, "the sent store + claims dedupe the same interval slot");
  await run({t: T0 + 31 * MIN, send, dir});
  assert.equal(reminders(sent).length, 2);
  // Never logs the Pushover keys.
  for (const f of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, f)).isFile()) assert.ok(!/secret/.test(fs.readFileSync(path.join(dir, f), "utf8")));
});

test("new extremes alert once per step beyond the last alerted extreme (closed 10m bars only, no history burst)", async () => {
  reset();
  const {sent, send} = sender();
  const env = {...ENV, ENGINE22_STANDDOWN_REMINDERS_PAUSE_UNTIL: "2026-12-10T00:00:00Z"}; // reminders paused: extremes still alert
  const over = {};
  const lows = [5165, 5159, 5155, 5149];
  await run({t: T0 + MIN, send, env, over: {[iso(T0 - BAR)]: {l: 5170, c: 5175}}}); // seeds low 5170: no alert for history
  assert.equal(sent.length, 0);
  over[iso(T0 - BAR)] = {l: 5170, c: 5175};
  for (let i = 0; i < lows.length; i++) {
    over[iso(T0 + i * BAR)] = {l: lows[i], c: lows[i] + 2};
    await run({t: T0 + (i + 1) * BAR + 2 * MIN, send, env, over: {...over}});
  }
  const ex = sent.filter(m => /new low/.test(m.message));
  assert.deepEqual(ex.map(m => m.title), ["Engine 22: STAND DOWN new low 5159.00", "Engine 22: STAND DOWN new low 5149.00"]);
  assert.equal(reminders(sent).length, 0);
});

test("dead card publishes STANDDOWN_WATCH lines; wick = flag, 10m close through = break, phoned by the #708 path", async () => {
  reset();
  const dir = tmpDir();
  const {sent, send} = sender();
  const env = {...ENV, ENGINE22_STANDDOWN_REMINDERS_ENABLED: "0"};
  const over = {};
  let r = await run({t: T0 + 2 * MIN, send, dir, env, withFib: true, over}); // seeds the status state
  const fl = waveReadFibLevelsV1({ownerNov29LowerDegree: cards()}, {standDown: r.sd});
  const sw = fl.minute.standDownWatch;
  assert.ok(sw.length >= 10 && sw.every(l => l.levelType === "STANDDOWN_WATCH" && l.notWaveEnding === true));
  assert.deepEqual(fl.minute.levels, []);
  assert.equal(fl.submicro.standDownWatch, undefined, "a replaced card gets no map");
  assert.equal(sent.length, 0);
  over[iso(T0 + 10 * MIN)] = {l: 5168, c: 5171}; // wick through 5170, close held
  r = await run({t: T0 + 21 * MIN, send, dir, env, withFib: true, over: {...over}});
  assert.equal(sent.length, 1);
  assert.match(sent[0].message, /stand-down line Minute \(ii\) C 2\.0 5170\.00 touched by wick \(low 5168\.00\), close held \(flag\)/);
  over[iso(T0 + 20 * MIN)] = {l: 5150, c: 5151}; // 10m close below 5170 and 5152.75
  r = await run({t: T0 + 31 * MIN, send, dir, env, withFib: true, over: {...over}});
  assert.equal(sent.length, 2);
  assert.match(sent[1.0].message, /stand-down line Minute \(ii\) 0\.618 5152\.75: 10m close 5151\.00 below \(break, not a wave end\)/);
  assert.equal(sent[1].priority, 1);
  // Stored: the break stays when the bar leaves the window.
  const sd2 = applyStandDownV1({countGate: killedGate(), cards: cards(), bars10m: [], currentPrice: 5160, evaluationTimeMs: T0 + 34 * MIN, nowMs: T0 + 34 * MIN,
    storePath: path.join(dir, "e22-transitions-standdown.json"), env});
  assert.equal(sd2.cards.minute.find(l => l.price === 5152.75).status, "BROKEN");
  assert.equal(sd2.lowSince.price, 5150);
});

test("standDown block: emergency (what broke, same bar), nearest lines, recount candidates never invented", () => {
  const {standDown: sd} = evaluateStandDownV1({countGate: killedGate(), cards: cards(), bars10m: bars(T0 + 2 * MIN), currentPrice: 5176, evaluationTimeMs: T0 + 2 * MIN, env: ENV});
  assert.equal(sd.active, true);
  assert.equal(sd.sinceUtc, iso(T0));
  assert.deepEqual(sd.emergency.broke[0], {degree: "minute", line: 5180, lineKind: "MUST_HOLD", lineType: "CLOSE_BELOW", rule: "10m close below 5180.00", ruleId: "mk",
    close: 5175, barStartUtc: iso(T0 - BAR), barCloseUtc: iso(T0), barCloseAz: "12/09 10:00 AZ", source: "MUST_HOLD_ES_10M_COMPLETED_OHLC"});
  assert.deepEqual(sd.nearestLines, {above: {price: 5180, label: "Minute must hold"}, below: {price: 5170, label: "Minute (ii) C 2.0"}});
  assert.equal(sd.recountCandidates.label, "no valid alternate published");
  assert.equal(sd.reminder.nextReminderUtc, iso(T0 + 2 * MIN));
  assert.equal(sd.noExecution, true);
  assert.equal(sd.noPermissionCreated, true);
  assert.match(standDownReminderText(sd), /nearest lines: above 5180\.00, below 5170\.00/);
});

test("UNKNOWN gate stands down too; a live card invalidated by the owner stands down with the gate OK", () => {
  const unk = {schema: "engine22.countGate.v1", status: "UNKNOWN", reasons: ["ENGINE22_10M_BARS_STALE"], statusSinceUtc: iso(T0), degreesChecked: []};
  const a = evaluateStandDownV1({countGate: unk, cards: cards(), bars10m: [], currentPrice: 5176, evaluationTimeMs: T0 + MIN, env: ENV}).standDown;
  assert.equal(a.active, true);
  assert.match(a.reason, /count data unknown: ENGINE22_10M_BARS_STALE/);
  const c = cards(); c.minute.ownerCountStatus = "INVALIDATED_CONFIRMED";
  const b = evaluateStandDownV1({countGate: okGate(), cards: c, bars10m: [], currentPrice: 5176, evaluationTimeMs: T0 + MIN, env: ENV}).standDown;
  assert.equal(b.active, true);
  assert.deepEqual(b.deadDegrees, ["minute"]);
});

test("gate back to OK (owner recount) stops reminders", async () => {
  reset();
  const {sent, send} = sender();
  await run({t: T0 + MIN, send});
  assert.equal(reminders(sent).length, 1);
  const c = cards(); c.minute.mustHold = {...c.minute.mustHold, status: "WATCHING"};
  for (let t = T0 + 31 * MIN; t <= T0 + 120 * MIN; t += 3 * MIN) await run({t, send, gate: okGate(), c});
  assert.equal(reminders(sent).length, 1);
  const {standDown} = evaluateStandDownV1({countGate: okGate(), cards: c, evaluationTimeMs: T0 + 40 * MIN, env: ENV});
  assert.equal(standDown.active, false);
});

test("switch off / transition alerts off: nothing sent", async () => {
  reset();
  const a = sender();
  await run({t: T0 + MIN, send: a.send, env: {...ENV, ENGINE22_STANDDOWN_REMINDERS_ENABLED: "off"}});
  await run({t: T0 + 4 * MIN, send: a.send, env: {...ENV, ENGINE22_TRANSITION_ALERTS_ENABLED: "0"}});
  assert.equal(a.sent.length, 0);
});

test("cards and gate never mutated; Engine 3 shared reader and Engine 6 advisory byte-identical with standDown published", () => {
  const c = cards(); c.subminute = {degree: "subminute", activeWave: "W2", direction: "DOWN", stage: "W2_DOWN", levels: [], killRule: {price: 5180, rule: "10m close below 5180.00"},
    hardLimit: {price: 5185}, waves: [{wave: 1, mark: "(1)", from: {price: 5185}, to: {price: 5240}}]};
  const gate = killedGate();
  const before = JSON.stringify({c, gate});
  const sd = applyStandDownV1({countGate: gate, cards: c, bars10m: bars(T0 + 5 * MIN), currentPrice: 5176, evaluationTimeMs: T0 + 5 * MIN, nowMs: T0 + 5 * MIN, env: ENV});
  assert.equal(JSON.stringify({c, gate}), before);
  assert.equal(sd.active, true);
  const ws = {currentWavelength: {ownerNov29LowerDegree: c, currentPrice: 5176}, countGate: gate};
  const withSd = {...clone(ws), standDown: sd};
  const now = T0 + 5 * MIN;
  const e3 = w => JSON.stringify([normalizeEngine22Submicro({engine22WaveStrategy: w, now}), normalizeEngine22Fib({engine22WaveStrategy: w, now}),
    readSubmicroCard({engine22WaveStrategy: w, now, bars10m: bars(now)})]);
  assert.equal(e3(withSd), e3(clone(ws)));
  const snap = w => ({ok: true, now: iso(now), strategies: {"intraday_scalp@10m": {engine22WaveStrategy: w}}});
  assert.equal(JSON.stringify(buildEngine6AdvisoryContext({snapshot: snap(withSd)})), JSON.stringify(buildEngine6AdvisoryContext({snapshot: snap(clone(ws))})));
});

test("wave-read-inputs publishes the standDown block and the dead-card map; absent standDown keeps the old fibLevels", () => {
  const sd = evaluateStandDownV1({countGate: killedGate(), cards: cards(), bars10m: bars(T0 + 5 * MIN), currentPrice: 5176, evaluationTimeMs: T0 + 5 * MIN, env: ENV}).standDown;
  const cw = {ownerNov29LowerDegree: cards(), currentPrice: 5176};
  const snapshot = {ok: true, now: iso(T0 + 5 * MIN), strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw, countGate: killedGate(), standDown: sd}}}};
  const state = extractWaveReadState({snapshot});
  assert.equal(state.status, "OK", state.reason);
  const res = buildWaveReadInputsResponse(state, {nowMs: T0 + 6 * MIN});
  assert.equal(res.standDown.active, true);
  assert.equal(res.standDown.sinceUtc, iso(T0));
  assert.ok(res.fibLevels.minute.standDownWatch.length > 0);
  const plain = waveReadFibLevelsV1(cw);
  assert.equal(plain.minute.standDownWatch, undefined);
  assert.equal(JSON.stringify(waveReadFibLevelsV1(cw, {standDown: {active: false, cards: {}}})), JSON.stringify(plain));
});

// Live bug 12/10 12:20 AZ: the snapshot had no 10m bars and a 0 / null price, so every line read "above" (above 6982.50 with ES ~7070).
test("no live price: last closed 10m bar (snapshot, else stored) is the price; with none, nearest lines are left out", () => {
  reset();
  const t = T0 + 5 * MIN;
  for (const cp of [null, 0]) {
    const a = evaluateStandDownV1({countGate: killedGate(), cards: cards(), bars10m: bars(t), currentPrice: cp, evaluationTimeMs: t, env: ENV}).standDown;
    assert.deepEqual([a.price, a.priceSource, a.priceAtUtc], [5175, "ES_10M_COMPLETED_OHLC", iso(T0)]);
    assert.deepEqual(a.nearestLines, {above: {price: 5180, label: "Minute must hold"}, below: {price: 5170, label: "Minute (ii) C 2.0"}});
    assert.match(standDownReminderText(a), / — price 5175\.00 \(last 10m close 12\/09 10:00 AZ\) — /);
    const none = evaluateStandDownV1({countGate: killedGate(), cards: cards(), bars10m: [], currentPrice: cp, evaluationTimeMs: t, env: ENV}).standDown;
    assert.deepEqual([none.price, none.priceSource, none.nearestLines], [null, null, {above: null, below: null}]);
    const txt = standDownReminderText(none);
    assert.ok(!/nearest lines|price|\?|none/.test(txt), txt);
  }
  // Snapshot without bars: the last closed bar kept in the store (with its time).
  const dir = tmpDir(), storePath = path.join(dir, "e22-transitions-standdown.json");
  applyStandDownV1({countGate: killedGate(), cards: cards(), bars10m: bars(t), currentPrice: 5176, evaluationTimeMs: t, nowMs: t, storePath, env: ENV});
  const later = applyStandDownV1({countGate: killedGate(), cards: cards(), bars10m: [], currentPrice: 0, evaluationTimeMs: t + 10 * MIN, nowMs: t + 10 * MIN, storePath, env: ENV});
  assert.deepEqual([later.price, later.priceSource, later.priceAtUtc], [5175, "ES_10M_COMPLETED_OHLC_STORED", iso(T0)]);
  assert.equal(later.nearestLines.above.price, 5180);
});
