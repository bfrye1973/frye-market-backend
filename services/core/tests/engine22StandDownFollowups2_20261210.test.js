// Engine 22 P16 follow-ups, round 2 (Sentinel review of #745). Synthetic fixtures only: prices are made up for the test. Research only.
//  1. A build-failure (UNKNOWN) run never overwrites a stored KILLED episode; after recovery the KILLED record continues exactly.
//  2. During the failure the reminder keeps the real start / reason, adds "engine data unavailable since <t>", never prints "?".
//  3. Good Friday 2026 = abbreviated equity session (Globex closed 08:15 CT), not a full closure.
//  4. The archive seed uses only bars of the live contract (roll), else PARTIAL_WINDOW.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests} from "../logic/engine22/transition/transitionAlertsV1.js";
import {resetStatusChangeStateForTests} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {applyStandDownV1, resetStandDownMemoryForTests, standDownReminderText} from "../logic/engine22/gate/standDownV1.js";
import {globexOpenAtV1, resetCountGateMemoryForTests} from "../logic/engine22/gate/countGateV1.js";
import {unavailableCountGateAndStandDownV1} from "../logic/engine22/gate/countGateUnavailableAlertV1.js";

const ms = iso => Date.parse(iso);
const iso = t => new Date(t).toISOString().replace(".000Z", "Z");
const MIN = 60000, BAR = 10 * MIN;
const ENV = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES", PUSHOVER_MIN_INTERVAL_SEC: "0", ENGINE22_ALERT_PRIORITY: "1"};
const reset = () => { resetTransitionAlertsForTests(); resetStandDownMemoryForTests(); resetStatusChangeStateForTests(); resetCountGateMemoryForTests(); };
const sender = () => { const sent = []; return {sent, send: async m => { sent.push(m); return {ok: true}; }}; };
const reminders = sent => sent.filter(m => /STAND DOWN since/.test(m.message));
const R = [0.236, 0.382, 0.5, 0.618, 0.786];
const card = () => ({degree: "minute", activeWave: "W3", stage: "W3_UP_CANDIDATE", killRule: {price: 6982.5}, hardLimit: {price: 6982.5},
  mustHold: {price: 7190, type: "CLOSE_BELOW", timeframe: "10m", rule: "10m close below 7190.00", status: "BROKEN"},
  w2Backstop: {levels: R.map(r => ({ratio: r, price: Math.round((7438.25 - 455.75 * r) / 0.25) * 0.25})), hardLimit: 6982.5, label: "(ii) retrace backstop"}, levels: []});
const T0 = ms("2026-12-09T20:30:00Z"); // 13:30 AZ: the kill bar closed
const killed = () => ({schema: "engine22.countGate.v1", status: "KILLED", reasons: ["KILLED:minute"], statusSinceUtc: iso(T0),
  degreesChecked: [{degree: "minute", state: "KILLED", killKind: "MUST_HOLD", killType: "CLOSE_BELOW", firedLine: 7190, killLine: 6982.5, killClose: 7180.5,
    killBarStartUtc: iso(T0 - BAR), killBarCloseUtc: iso(T0)}]});
const series = closes => closes.map((c, i) => ({time: (T0 - BAR + i * BAR) / 1000, open: c, high: c + 1, low: c - 1, close: c}));

test("1-2. flap: KILLED -> 3 build-failure runs -> recovery: the KILLED record is untouched and continues exactly", async () => {
  reset();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-sd-flap-"));
  const transition = path.join(dir, "t.json"), storePath = path.join(dir, "t-standdown.json"), statePath = path.join(dir, "t-alerts.json");
  const {sent, send} = sender();
  const closes = [7180.5, 7170, 7150, 7120, 7100];
  const tK = T0 + 4 * BAR + 2 * MIN; // 14:12 AZ (ETH)
  const kRun = async t => {
    const sd = applyStandDownV1({countGate: killed(), cards: {minute: card()}, bars10m: series(closes), currentPrice: 7101, evaluationTimeMs: t, nowMs: t, storePath, alertsStatePath: statePath, env: ENV});
    await dispatchTransitionAlertsV1({standDown: sd, env: ENV, send, statePath, evaluationTimeMs: t, nowMs: t, log: () => {}});
    return sd;
  };
  const before = await kRun(tK);
  assert.equal(before.highLowCoverage, "FULL");
  assert.equal(before.cards.minute.find(l => l.price === 7156.5).status, "BROKEN");
  assert.equal(reminders(sent).length, 1);
  const storeBytes = fs.readFileSync(storePath, "utf8");
  // Three failure runs (gate UNKNOWN, no cards, no bars), 3 min apart; the dispatcher is the real one.
  const dispatch = args => dispatchTransitionAlertsV1({...args, env: ENV, send, log: () => {}});
  let held;
  for (let i = 1; i <= 3; i++) {
    const t = tK + i * 3 * MIN;
    held = unavailableCountGateAndStandDownV1({reason: "ENGINE22_WAVE_BUILD_FAILED", evaluationTimeMs: t, nowMs: t, storePath: path.join(dir, "t-count-gate.json"), dispatch, currentPrice: 7095, env: ENV}).standDown;
    await new Promise(r => setTimeout(r, 30));
    assert.equal(fs.readFileSync(storePath, "utf8"), storeBytes, `failure run ${i} wrote the KILLED record`);
  }
  assert.deepEqual([held.episodeKey, held.sinceUtc, held.status, held.heldKilledReadOnly, held.highLowCoverage], [before.episodeKey, before.sinceUtc, "KILLED", true, "FULL"]);
  assert.deepEqual([held.highSince, held.lowSince], [before.highSince, before.lowSince]);
  assert.deepEqual(held.cards, before.cards);
  assert.equal(held.reminder.ready, true);
  const txt = standDownReminderText(held);
  assert.match(txt, /^ES Engine 22: STAND DOWN since 12\/09 13:30 AZ \(Minute 10m close 7180\.50 below must hold 7190\.00\) — engine data unavailable since 12\/09 14:15 AZ — price 7095\.00 — since then high 7181\.50 \/ low 7099\.00 through 12\/09 14:15 AZ \(frozen: data unavailable\) — nearest lines: above 7156\.50, below 7080\.00 — owner recount needed$/);
  assert.ok(!txt.includes("?"));
  assert.equal(held.highLowFrozen, true);
  assert.equal(reminders(sent).length, 1, "same KILLED episode: the interval is not restarted by the failure");
  // Recovery: KILLED again with the same start; one more bar since.
  closes.push(7110);
  const after = await kRun(tK + 12 * MIN);
  assert.deepEqual([after.episodeKey, after.sinceUtc, after.highLowCoverage], [before.episodeKey, before.sinceUtc, "FULL"]);
  assert.deepEqual([after.highSince, after.lowSince], [before.highSince, before.lowSince]);
  assert.deepEqual(after.cards.minute.map(l => [l.price, l.status, l.crossings]), before.cards.minute.map(l => [l.price, l.status, l.crossings]));
  // A failure 60+ min later: the KILLED reminder cadence continues (one per interval), with the unavailable note.
  const t5 = tK + 110 * MIN; // 16:02 AZ: after the daily halt, an ETH interval later
  const late = unavailableCountGateAndStandDownV1({reason: "ENGINE22_WAVE_BUILD_FAILED", evaluationTimeMs: t5, nowMs: t5, storePath: path.join(dir, "t-count-gate.json"), dispatch, env: ENV}).standDown;
  await new Promise(r => setTimeout(r, 30));
  assert.equal(late.heldKilledReadOnly, true);
  assert.equal(reminders(sent).length, 2);
  assert.match(reminders(sent)[1].message, /STAND DOWN since 12\/09 13:30 AZ \(Minute 10m close 7180\.50 below must hold 7190\.00\) — engine data unavailable since/);
  assert.ok(!reminders(sent)[1].message.includes("?"));
});

test("2b. reminder text leaves unknown values out (never '?')", () => {
  const txt = standDownReminderText({sinceAz: "12/10 11:00 AZ", reason: "count data unknown: X", price: null, highSince: null, lowSince: {price: 7000},
    nearestLines: {above: null, below: null}});
  assert.equal(txt, "ES Engine 22: STAND DOWN since 12/10 11:00 AZ (count data unknown: X) — since then low 7000.00 — owner recount needed");
});

test("3. Good Friday 2026: abbreviated equity session, Globex closed 08:15 CT; Thursday evening open", () => {
  assert.equal(globexOpenAtV1(ms("2026-04-02T23:30:00Z")), true);  // Thu 18:30 CDT
  assert.equal(globexOpenAtV1(ms("2026-04-03T13:10:00Z")), true);  // Fri 08:10 CDT
  assert.equal(globexOpenAtV1(ms("2026-04-03T13:20:00Z")), false); // Fri 08:20 CDT
  assert.equal(globexOpenAtV1(ms("2026-04-05T21:50:00Z")), false); // Sun 16:50 CDT
  assert.equal(globexOpenAtV1(ms("2026-04-05T22:00:00Z")), true);  // Sun 17:00 CDT: reopens
});

test("4. archive seed only from the live contract; other or unknown contract = PARTIAL_WINDOW", () => {
  const t = T0 + 30 * BAR;
  const recent = series(Array.from({length: 31}, () => 7100)).slice(20);
  const arch = contract => series(Array.from({length: 31}, (_, i) => (i === 5 ? 7055 : 7100))).map(b => ({...b, contract}));
  const env = {...ENV, REPLAY_DATA_DIR: "/nonexistent-test-root"};
  const run = (bars, liveContract) => { reset(); return applyStandDownV1({countGate: killed(), cards: {minute: card()}, bars10m: recent, evaluationTimeMs: t, nowMs: t, env,
    readArchiveFn: () => bars, liveContract}); };
  assert.equal(run(arch("ESH7"), "ESH7").highLowCoverage, "FULL");
  assert.equal(run(arch("ESH7"), "ESH7").lowSince.price, 7054);
  assert.equal(run(arch("ESZ6"), "ESH7").highLowCoverage, "PARTIAL_WINDOW");
  const mixed = arch("ESH7"); mixed[3] = {...mixed[3], contract: "ESZ6"};
  assert.equal(run(mixed, "ESH7").highLowCoverage, "PARTIAL_WINDOW");
  assert.equal(run(arch(null), "ESH7").highLowCoverage, "PARTIAL_WINDOW");
  assert.equal(run(arch("ESH7"), null).highLowCoverage, "PARTIAL_WINDOW");
});

test("1c. KILLED -> OK (owner recount) -> build failure: no held KILLED, no false reminder", async () => {
  reset();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-sd-ended-"));
  const storePath = path.join(dir, "t-standdown.json"), statePath = path.join(dir, "t-alerts.json");
  const {sent, send} = sender();
  const t1 = T0 + 4 * BAR + 2 * MIN;
  const sd1 = applyStandDownV1({countGate: killed(), cards: {minute: card()}, bars10m: series([7180.5, 7170, 7150, 7120, 7100]), currentPrice: 7101,
    evaluationTimeMs: t1, nowMs: t1, storePath, alertsStatePath: statePath, env: ENV});
  await dispatchTransitionAlertsV1({standDown: sd1, env: ENV, send, statePath, evaluationTimeMs: t1, nowMs: t1, log: () => {}});
  assert.equal(reminders(sent).length, 1);
  // Owner recount: gate OK, card watching again.
  const t2 = t1 + 6 * MIN, c = card(); c.mustHold = {...c.mustHold, status: "WATCHING"};
  const sd2 = applyStandDownV1({countGate: {schema: "engine22.countGate.v1", status: "OK", reasons: [], degreesChecked: [{degree: "minute", state: "OK"}]},
    cards: {minute: c}, bars10m: [], evaluationTimeMs: t2, nowMs: t2, storePath, alertsStatePath: statePath, env: ENV});
  assert.equal(sd2.active, false);
  const st = JSON.parse(fs.readFileSync(storePath, "utf8"));
  assert.deepEqual([st.episode.key, st.episode.ended, st.episode.endedKey], [null, true, `KILLED:${iso(T0)}`]);
  // Later build failures (past the gate debounce): a fresh UNKNOWN episode, never the replaced kill.
  const dispatch = args => dispatchTransitionAlertsV1({...args, env: ENV, send, log: () => {}});
  let u;
  for (const k of [1, 3]) {
    const t = t2 + k * 3 * MIN;
    u = unavailableCountGateAndStandDownV1({reason: "ENGINE22_WAVE_BUILD_FAILED", evaluationTimeMs: t, nowMs: t, storePath: path.join(dir, "t-count-gate.json"), dispatch, currentPrice: 7095, env: ENV}).standDown;
    await new Promise(r => setTimeout(r, 30));
  }
  assert.equal(u.heldKilledReadOnly, undefined);
  assert.equal(u.status, "UNKNOWN");
  assert.match(u.episodeKey, /^UNKNOWN:/);
  assert.equal(u.highSince, null);
  const false1 = reminders(sent).filter(m => /12\/09 13:30 AZ/.test(m.message));
  assert.equal(false1.length, 1, "only the reminder sent while the kill was live");
  assert.ok(reminders(sent).slice(1).every(m => /count data unknown: ENGINE22_WAVE_BUILD_FAILED/.test(m.message)));
});
