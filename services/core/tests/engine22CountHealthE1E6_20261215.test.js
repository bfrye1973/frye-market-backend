// Engine 22 E1 + E6 (owner 12/15 11:29 AZ, WAVE_RULES §E). Synthetic fixtures only: made-up prices. Research only.
//  E1: card health (ALIVE / AT_RISK / DEAD) is its own signal: a dead card starts the P16 stand-down even when the gate is OK
//      (12/15: stop line owner-removed, cards said COUNT DEAD, nothing reminded the owner).
//  E6: dead-count reminders are emergency alarms (priority 2, repeat every 2 min) until the owner taps Acknowledge; after that a
//      priority-1 reminder every 30 min (all hours) until he answers.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {cardHealthV1, countHealthV1, HEALTH} from "../logic/engine22/health/cardHealthV1.js";
import {deadDegreesV1, evaluateStandDownV1, applyStandDownV1, resetStandDownMemoryForTests, DEFAULT_ETH_MIN} from "../logic/engine22/gate/standDownV1.js";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests, E6_RETRY_SEC} from "../logic/engine22/transition/transitionAlertsV1.js";
import {resetStatusChangeStateForTests} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {resetCountGateMemoryForTests} from "../logic/engine22/gate/countGateV1.js";

const ms = s => Date.parse(s), MIN = 60000, BAR = 10 * MIN;
const okGate = {schema: "engine22.countGate.v1", status: "OK", reasons: [],
  degreesChecked: [{degree: "minute", state: "OWNER_REMOVED", ownerRemoved: true}, {degree: "micro", state: "OWNER_REMOVED", ownerRemoved: true}]};
const deadMinute = () => ({degree: "minute", stage: "W2_END_CANDIDATE_P14_A", status: "KILLED_MINUTE_II_HARD_LIMIT",
  headline: "MINUTE — KILLED_MINUTE_II_HARD_LIMIT: 10m close 6979.00 below the Minute (ii) hard limit 6982.50", hardLimit: {price: 6982.5},
  killRule: {price: 6982.5, ownerRemoved: true}, levels: []});
const deadMicro = () => ({degree: "micro", stage: "MICRO_B_DOWN_AFTER_A_1214", status: "OK", headline: "SUBMICRO — COUNT DEAD: 10m close 6979.00",
  countVoid: {reason: "MINUTE_II_HARD_LIMIT_CLOSE_BELOW", label: "COUNT DEAD"}, hardLimit: {price: 6975}, levels: []});
const aliveMinor = () => ({degree: "minor", stage: "W3_UP", status: "OK", headline: "MINOR 3 UP", hardLimit: {price: 6899}, levels: []});

test("E1: card health — every way a card can die is DEAD; an owner-removed kill line alone is not; near the hard limit = AT_RISK", () => {
  assert.equal(cardHealthV1(deadMinute()).state, HEALTH.DEAD);
  assert.deepEqual(cardHealthV1(deadMinute()).reasons, ["CARD_SAYS_DEAD"]);
  assert.equal(cardHealthV1(deadMicro()).state, HEALTH.DEAD);
  assert.equal(cardHealthV1({countDead: {reason: "X", line: 7000}}).line, 7000);
  assert.equal(cardHealthV1({waveEnd: {status: "KILLED"}}).state, HEALTH.DEAD);
  assert.equal(cardHealthV1({killRule: {firedAtUtc: "2026-12-15T16:00:00Z"}}).state, HEALTH.DEAD);
  assert.equal(cardHealthV1({killRule: {firedAtUtc: "2026-12-15T16:00:00Z", ownerRemoved: true}, status: "OK"}).state, HEALTH.ALIVE);
  assert.equal(cardHealthV1({ownerCountStatus: "OWNER_RECOUNT_PENDING"}).state, HEALTH.DEAD);
  // Owner-preset void (12/11 06:43: parent still running) = AT_RISK, not DEAD.
  const pv = cardHealthV1({status: "ABC_VOID_MINUTE_II_RUNNING", headline: "SUBMICRO — P14 A-B-C VOID (10m close 6988.00 below A 6990.50): Minute (ii) still running",
    countVoid: {reason: "P14_CLOSE_BELOW_A", ownerPreset: "PARENT_STILL_RUNNING"}});
  assert.deepEqual([pv.state, pv.reasons[0]], [HEALTH.AT_RISK, "VOID_PARENT_STILL_RUNNING:P14_CLOSE_BELOW_A"]);
  assert.equal(cardHealthV1({...deadMinute(), supersededBy: "x"}).state, null);
  assert.equal(cardHealthV1(aliveMinor(), {currentPrice: 6902}).state, HEALTH.AT_RISK);
  assert.equal(cardHealthV1(aliveMinor(), {currentPrice: 7000}).state, HEALTH.ALIVE);
  const h = countHealthV1({minor: aliveMinor(), minute: deadMinute(), micro: deadMicro()}, {degrees: ["minor", "minute", "subminute", "micro"], currentPrice: 7000});
  assert.deepEqual([h.dead, h.atRisk, h.byDegree.minor.state, h.principle, h.separateFromGate], [["minute", "micro"], [], "ALIVE", "E1", true]);
});

test("E1: dead cards start the stand-down with the gate OK (the 12/15 silence)", () => {
  resetStandDownMemoryForTests();
  const cards = {minor: aliveMinor(), minute: deadMinute(), micro: deadMicro()};
  assert.deepEqual(deadDegreesV1({countGate: okGate, cards}), ["minute", "micro"]);
  const t = ms("2026-12-15T17:02:00Z");
  const bars = [0, 1, 2].map(i => ({time: (t - 4 * BAR + i * BAR) / 1000, open: 7000, high: 7002, low: 6990, close: 6996}));
  const {standDown} = evaluateStandDownV1({countGate: okGate, cards, bars10m: bars, currentPrice: 6996, evaluationTimeMs: t, env: {}});
  assert.equal(standDown.active, true);
  assert.match(String(standDown.episodeKey), /^CARD:minute\+micro/);
  // All cards alive -> no stand-down.
  assert.equal(evaluateStandDownV1({countGate: okGate, cards: {minor: aliveMinor()}, bars10m: bars, currentPrice: 6996, evaluationTimeMs: t, env: {}}).standDown.active, false);
  assert.equal(DEFAULT_ETH_MIN, 30);
});

test("E6: emergency alarm until Acknowledge, then a priority-1 reminder every 30 min; the receipt is checked with Pushover", async () => {
  resetTransitionAlertsForTests(); resetStandDownMemoryForTests(); resetStatusChangeStateForTests(); resetCountGateMemoryForTests();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-e6-"));
  const statePath = path.join(dir, "t-alerts.json"), storePath = path.join(dir, "t-standdown.json");
  const env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES", PUSHOVER_MIN_INTERVAL_SEC: "0"};
  const sent = [];
  const send = async m => { sent.push(m); return {ok: true, receipt: m.priority === 2 ? `r${sent.length}` : undefined}; };
  let acked = false; const checked = [];
  const getReceipt = async r => { checked.push(r); return {ok: true, acknowledged: acked ? 1 : 0, acknowledged_at: acked ? 1797359000 : 0}; };
  const cards = {minute: deadMinute(), micro: deadMicro()};
  const run = async t => {
    const bars = [0, 1, 2].map(i => ({time: (t - 4 * BAR + i * BAR) / 1000, open: 7000, high: 7002, low: 6990, close: 6996}));
    const sd = applyStandDownV1({countGate: okGate, cards, bars10m: bars, currentPrice: 6996, evaluationTimeMs: t, nowMs: t, storePath, alertsStatePath: statePath, env});
    await dispatchTransitionAlertsV1({standDown: sd, env, send, statePath, evaluationTimeMs: t, nowMs: t, log: () => {}, getReceipt});
  };
  const t0 = ms("2026-12-15T17:02:00Z"); // Tue 10:02 AZ (regular session)
  await run(t0);
  const rem = () => sent.filter(m => /COUNT DEAD/.test(m.title ?? ""));
  assert.equal(rem().length, 1);
  assert.deepEqual([rem()[0].priority, rem()[0].retry, rem()[0].expire], [2, E6_RETRY_SEC, 1800]);
  assert.match(rem()[0].title, /tap Acknowledge/);
  // Not acknowledged: 30 min later another emergency alarm.
  await run(t0 + 30 * MIN);
  assert.equal(rem().length, 2);
  assert.equal(rem()[1].priority, 2);
  assert.ok(checked.length >= 1);
  // Owner taps Acknowledge: the next reminder is priority 1 (no repeat), still every 30 min.
  acked = true;
  await run(t0 + 31 * MIN);
  await run(t0 + 60 * MIN);
  assert.equal(rem().length, 3);
  assert.deepEqual([rem()[2].priority, rem()[2].retry], [1, undefined]);
  assert.match(rem()[2].title, /still waiting for your recount/);
  // Overnight (ETH) the interval is 30 min too.
  const night = ms("2026-12-16T09:02:00Z"); // Wed 02:02 AZ
  await run(night); await run(night + 30 * MIN);
  assert.ok(rem().length >= 5);
});
