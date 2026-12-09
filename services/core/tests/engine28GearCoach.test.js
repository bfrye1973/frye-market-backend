// Engine 28 Gear Coach — synthetic bars and synthetic journal trades only (no market data).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import express from "express";

import {
  GEARS, gearIndex, againstGear, classifyExit, tradeEvents, tradeOutcome, meterReading, prepareBars, completedWindow,
  rebuildMeterAt, sinceAt, makeLightCache, cockpitFromLive, cockpitFromHistory, summarize, SOURCE, LIVE_MAX_LAG_SEC,
} from "../logic/engine28GearCoach/gearCoachCore.js";
import { runGearCoach } from "../logic/engine28GearCoach/gearCoachRun.js";
import { gearCoachEnabled, writeGearCoachLog, readGearCoachLog } from "../logic/engine28GearCoach/gearCoachStore.js";
import { makeEngine28GearCoachRouter, startEngine28GearCoachJob, BACKSTOP_EVERY_MS } from "../routes/engine28GearCoach.js";
import { computeEsMeterFromBars, TF_CONFIG } from "../logic/futuresMeter/esMarketMeterCore.js";
import { gearFromMasterScore } from "../logic/traderView/buildTraderView.js";
import { createLearningService } from "../logic/learning/learningEngines.js";
import { synthBars, TF_SEC } from "./fixtures/gearCoach/syntheticBars.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const T = Date.parse("2099-01-07T18:03:00Z") / 1000; // synthetic Wednesday, mid-bar
const allTf = (c) => Object.fromEntries(["10m", "30m", "1h", "4h", "1d"].map((tf) => [tf, c]));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "gear-coach-test-"));

/** Bars per timeframe: `n` completed bars before asOf plus `future` bars after it (must never be used). */
function barsAround(asOfSec, { n = 700, future = 3, shortTf = null, shortN = 100 } = {}) {
  const out = {};
  for (const tf of Object.keys(TF_SEC)) {
    const step = TF_SEC[tf];
    const lastCompletedStart = Math.floor(asOfSec / step) * step - step;
    const count = tf === shortTf ? shortN : n;
    out[tf] = synthBars(tf, count + future + 1, lastCompletedStart + (future + 1) * step, { phase: tf.length, amp: 30 });
  }
  return out;
}

function trade(over = {}) {
  return {
    tradeId: "TRD-SYN-1", strategyId: "intraday_scalp@10m", accountMode: "PAPER", symbol: "ES", assetType: "FUTURES",
    direction: "LONG", status: "CLOSED",
    entry: { time: new Date((T - 3 * 86400) * 1000).toISOString(), price: 7000, qty: 3 },
    summary: { realizedPoints: 30, realizedPnL: 150 },
    events: [
      { eventType: "ENTRY_FILLED", ts: new Date((T - 3 * 86400) * 1000).toISOString(), qty: 3 },
      { eventType: "BLOCK_1_EXIT", blockId: "BLOCK_1", exitReason: "TARGET_EXIT", qtyClosed: 1, price: 7040, ts: new Date((T - 3 * 86400 + 3600) * 1000).toISOString(), executionId: "x1" },
      { eventType: "STOP_EXIT", blockId: "BLOCK_2", exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP", qtyClosed: 2, price: 7020, ts: new Date((T - 3 * 86400 + 7200) * 1000).toISOString(), executionId: "x2" },
    ],
    ...over,
  };
}

test("gear mapping: R <50, N 50-61.99, 1-4 in 7-pt steps, TURBO 90+ (same function as the cockpit)", () => {
  const cases = [[0, "R"], [49.99, "R"], [50, "N"], [61.99, "N"], [62, "1"], [68.99, "1"], [69, "2"], [75.99, "2"], [76, "3"], [82.99, "3"], [83, "4"], [89.99, "4"], [90, "TURBO"], [100, "TURBO"]];
  for (const [s, g] of cases) assert.equal(gearFromMasterScore(s), g, String(s));
  assert.equal(meterReading({ master: { score: 70.5 }, lights: {} }).gear, "2");
  assert.equal(meterReading({ master: { score: null }, lights: {} }).gear, null);
  assert.deepEqual(GEARS.map(gearIndex), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(againstGear("LONG", "R"), true);
  assert.equal(againstGear("LONG", "N"), false);
  assert.equal(againstGear("SHORT", "1"), true);
  assert.equal(againstGear("SHORT", "N"), false);
  assert.equal(againstGear("SHORT", "R"), false);
});

test("journal events: entry, P1 target, stop (stop wins over block), owner adjustment", () => {
  const t = trade({ events: [...trade().events, { eventType: "EXIT", exitReason: "OWNER_ADJUSTMENT", blockId: "BLOCK_3", qtyClosed: 1, price: 7050, ts: new Date((T - 3 * 86400 + 9000) * 1000).toISOString() }] });
  const evs = tradeEvents(t);
  assert.deepEqual(evs.map((e) => e.event), ["ENTRY_FILLED", "BLOCK_1", "STOP", "OWNER_ADJUSTMENT"]);
  assert.ok(evs.every((e) => e.side === "LONG"));
  assert.equal(new Set(evs.map((e) => e.key)).size, 4);
  assert.equal(classifyExit({ eventType: "BLOCK_2_EXIT" }), "BLOCK_2");
  assert.equal(classifyExit({ blockId: "BLOCK_3", exitReason: "TARGET_EXIT" }), "BLOCK_3");
  assert.deepEqual(tradeOutcome(t), { status: "CLOSED", result: "WIN", points: 30, dollars: 150 });
});

test("point-in-time rebuild: completed bars only, later bars never change the reading", () => {
  const bars = prepareBars(barsAround(T));
  const m = rebuildMeterAt(bars, T);
  // Same as computing on hand-cut windows of the last 260 completed bars.
  const manual = {};
  for (const tf of Object.keys(TF_CONFIG)) {
    manual[tf] = bars[tf].filter((b) => b.time + TF_SEC[tf] <= T).slice(-260);
    assert.ok(bars[tf].some((b) => b.time + TF_SEC[tf] > T), `${tf} has bars after the event`);
  }
  const ref = computeEsMeterFromBars(manual);
  assert.equal(m.masterScore, ref.master.score);
  assert.equal(m.gear, gearFromMasterScore(ref.master.score));
  assert.equal(m.lights["10m"].score, ref.lights["10m"].score);
  assert.equal(m.lights.EOD.score, ref.lights["1d"].score);
  assert.equal(m.lights["1H"].capReasons, ref.lights["1h"].reason);
  assert.deepEqual(m.approxReasons, []);
  // Remove every bar after the event: identical result (no lookahead).
  const cut = {};
  for (const tf of Object.keys(TF_SEC)) cut[tf] = bars[tf].filter((b) => b.time + TF_SEC[tf] <= T);
  const m2 = rebuildMeterAt(prepareBars(cut), T);
  assert.equal(m2.masterScore, m.masterScore);
  assert.deepEqual(m2.lights, m.lights);
  assert.deepEqual(m2.since, m.since);
  // The forming 10m bar (started before the event, not finished) is not used.
  const w = completedWindow(bars["10m"], "10m", T);
  assert.ok(w[w.length - 1].time + 600 <= T);
});

test("rebuild labels: short history or missing timeframe -> APPROX reasons; full history -> none", () => {
  const short = rebuildMeterAt(prepareBars(barsAround(T, { shortTf: "4h", shortN: 100 })), T);
  assert.ok(short.approxReasons.includes("4H:SHORT_HISTORY_100_OF_260"), short.approxReasons.join());
  // Fewer than 260 bars because the contract's data starts there (live had the same) -> not APPROX.
  const complete = rebuildMeterAt(prepareBars(barsAround(T, { shortTf: "4h", shortN: 100 })), T, { fullHistory: { "4h": true } });
  assert.deepEqual(complete.approxReasons, []);
  assert.match(complete.lights["4H"].note, /live route had the same/);
  const missing = barsAround(T);
  delete missing["1d"];
  const m = rebuildMeterAt(prepareBars(missing), T);
  assert.ok(m.approxReasons.includes("EOD:NO_BARS"));
  assert.ok(Number.isFinite(m.masterScore), "master still blends the lights it has, as the live route does");
});

test("minutes since: each light's last state change and the last gear shift are real, earlier changes", () => {
  const bars = prepareBars(barsAround(T, { n: 900 }));
  const lightAt = makeLightCache(bars);
  const s = sinceAt(bars, T, { lightAt });
  let checked = 0;
  for (const [tf, label] of [["10m", "10m"], ["30m", "30m"], ["1h", "1H"]]) {
    const l = s.lights[label];
    assert.equal(l.state, lightAt(tf, T).light.state);
    if (l.minutesSinceChange === null) continue;
    const at = Date.parse(l.changedAt) / 1000;
    assert.ok(at <= T);
    assert.equal(l.minutesSinceChange, Math.round((T - at) / 60));
    assert.equal(lightAt(tf, at).light.state, l.state, `${tf} new state from the change`);
    assert.equal(lightAt(tf, at - 1).light.state, l.previousState, `${tf} old state just before`);
    checked += 1;
  }
  assert.ok(checked >= 1, "the synthetic waves produce at least one light change");
  const g = s.gear;
  if (g.minutesSinceShift !== null) {
    const at = Date.parse(g.shiftedAt) / 1000;
    const gearAt = (t) => { const by = {}; for (const tf of Object.keys(TF_CONFIG)) by[tf] = lightAt(tf, t).light; return gearFromMasterScore(computeEsMeterFromBars(Object.fromEntries(Object.keys(TF_CONFIG).map((tf) => [tf, lightAt(tf, t).window]))).master.score); };
    assert.equal(gearAt(at), g.gear);
    assert.equal(gearAt(at - 1), g.previousGear);
  }
});

test("cockpit live: same math as the Engine 25 X-ray page; stale hourly cards -> UNAVAILABLE", () => {
  const nowMs = Date.parse("2099-01-07T18:00:00Z");
  const cards = Array.from({ length: 11 }, () => ({ up: 30, down: 10, advancingVolume: 60, decliningVolume: 40 }));
  const c = cockpitFromLive({
    fullDashboard: { headline: { score: 64.2, label: "CONSTRUCTIVE" }, participationArtifact: { participation: { distributionPressure: { rawPressure: 41.5, pressureLabel: "MODERATE", integratedState: "HOLDING" } } } },
    hourly: { sectorCards: cards, updated_at_utc: "2099-01-07T17:30:00Z" }, nowMs,
  });
  assert.equal(c.marketHealth.value, 64.2);
  assert.equal(c.breadthAdvPct.value, 75);
  assert.equal(c.buyVolumePct.value, 60);
  assert.equal(c.distribution.value, 41.5);
  assert.equal(c.distribution.integratedState, "HOLDING");
  const stale = cockpitFromLive({ fullDashboard: null, hourly: { sectorCards: cards, updated_at_utc: "2099-01-07T15:00:00Z" }, nowMs });
  assert.equal(stale.breadthAdvPct.status, "UNAVAILABLE");
  assert.equal(stale.marketHealth.status, "UNAVAILABLE");
});

test("cockpit history: uses the last stored row at or before the event, never a later one", () => {
  const hist = { history: { "4h": [
    { sourceTimestamp: "2099-01-07T12:00:00Z", pressure: 30, label: "LOW" },
    { sourceTimestamp: "2099-01-07T16:00:00Z", pressure: 45, label: "MODERATE" },
    { sourceTimestamp: "2099-01-07T20:00:00Z", pressure: 80, label: "HIGH" },
  ] } };
  const c = cockpitFromHistory({ eventMs: Date.parse("2099-01-07T18:00:00Z"), distributionHistory: hist });
  assert.equal(c.distribution.value, 45);
  assert.equal(c.breadthAdvPct.status, "UNAVAILABLE");
  assert.equal(c.marketHealth.status, "UNAVAILABLE");
  const none = cockpitFromHistory({ eventMs: Date.parse("2099-01-07T11:00:00Z"), distributionHistory: hist });
  assert.equal(none.distribution.status, "UNAVAILABLE");
  const withReplay = cockpitFromHistory({ eventMs: Date.parse("2099-01-07T18:00:00Z"), replayEngine25: { marketHealth: { score: 55, regime: "MIXED" } }, replayAt: "x" });
  assert.equal(withReplay.marketHealth.value, 55);
  assert.equal(withReplay.marketHealth.status, "APPROX");
});

test("run: recent event -> LIVE capture, old events -> REBUILT; records frozen; failures write nothing", async () => {
  const bars = barsAround(T);
  const old = trade();
  const fresh = trade({ tradeId: "TRD-SYN-2", direction: "SHORT", status: "OPEN", summary: {}, entry: { time: new Date((T - 60) * 1000).toISOString(), price: 7100, qty: 3 }, events: [] });
  let liveCalls = 0, rebuildCalls = 0;
  const captureLive = async () => { liveCalls += 1; return { meter: { master: { score: 45.1, state: "bear" }, lights: { "10m": { ok: true, score: 30, state: "bear", reason: "BELOW_10_20" } } }, fullDashboard: null, hourly: null, bars, nowMs: T * 1000 }; };
  const loadRebuildInputs = async (c) => { rebuildCalls += 1; return { bars, barsContract: allTf(c), distributionHistory: null, replayEngine25At: () => null }; };
  const log = await runGearCoach({ trades: [old, fresh], nowMs: T * 1000, from: "2099-01-01T00:00:00Z", captureLive, loadRebuildInputs });
  assert.equal(liveCalls, 1);
  assert.equal(rebuildCalls, 1);
  const recs = Object.values(log.records);
  assert.equal(recs.length, 4);
  const live = recs.find((r) => r.tradeId === "TRD-SYN-2");
  assert.equal(live.source, SOURCE.LIVE);
  assert.equal(live.gear, "R");
  assert.equal(live.againstGear, false, "SHORT in R is with the gear");
  assert.equal(live.lagSec, 60);
  assert.equal(live.lights["10m"].capReasons, "BELOW_10_20");
  assert.ok(live.since?.lights?.["10m"], "minutes-since block present on LIVE records");
  const rebuilt = recs.filter((r) => r.tradeId === "TRD-SYN-1");
  assert.ok(rebuilt.every((r) => r.source === SOURCE.REBUILT && r.barsContract["4h"] === r.tradeContract && r.contractSource === "EXPIRY_RULE"));
  assert.ok(rebuilt.every((r) => r.lights["30m"].state && r.since.gear));
  // second run: nothing new -> no captures, records unchanged
  const log2 = await runGearCoach({ trades: [old, fresh], prevLog: log, nowMs: T * 1000 + 600e3, from: "2099-01-01T00:00:00Z",
    captureLive: async () => { throw new Error("must not be called"); }, loadRebuildInputs: async () => { throw new Error("must not be called"); } });
  assert.deepEqual(log2.records, log.records);
  // a failed capture writes nothing for that event (retried next run)
  const failed = await runGearCoach({ trades: [fresh], nowMs: T * 1000, from: "2099-01-01T00:00:00Z", captureLive: async () => { throw new Error("down"); }, loadRebuildInputs });
  assert.equal(Object.keys(failed.records).length, 0);
  assert.equal(failed.counts.failed, 1);
  assert.equal(LIVE_MAX_LAG_SEC, 90);
});

test("summary: win rate and $ by gear at entry x side, gear change, trades against the gear", () => {
  const rec = (tradeId, event, gear, time, side) => ({ key: `${tradeId}|${event}|${time}`, tradeId, event, gear, time, side, source: "REBUILT", againstGear: event === "ENTRY_FILLED" ? againstGear(side, gear) : null });
  const records = {};
  for (const r of [
    rec("A", "ENTRY_FILLED", "N", "1", "LONG"), rec("A", "BLOCK_1", "1", "2", "LONG"),
    rec("B", "ENTRY_FILLED", "R", "3", "LONG"), rec("B", "STOP", "R", "4", "LONG"),
    rec("C", "ENTRY_FILLED", "2", "5", "SHORT"), rec("C", "STOP", "3", "6", "SHORT"),
    rec("D", "ENTRY_FILLED", "N", "7", "LONG"),
  ]) records[r.key] = r;
  const trades = [
    { tradeId: "A", side: "LONG", status: "CLOSED", result: "WIN", dollars: 300 },
    { tradeId: "B", side: "LONG", status: "CLOSED", result: "LOSS", dollars: -200 },
    { tradeId: "C", side: "SHORT", status: "CLOSED", result: "LOSS", dollars: -100 },
    { tradeId: "D", side: "LONG", status: "OPEN", result: null, dollars: null },
  ];
  const { summary, trades: rows } = summarize(records, trades);
  assert.equal(summary.closedTradesCounted, 3);
  assert.deepEqual(summary.byGearAtEntry.N.LONG, { trades: 1, wins: 1, losses: 0, winRatePct: 100, dollars: 300 });
  assert.equal(summary.byGearAtEntry.R.LONG.losses, 1);
  assert.equal(summary.byGearAtEntry["2"].SHORT.dollars, -100);
  assert.equal(summary.avgGearChangeSteps, 0.67); // +1, 0, +1
  assert.equal(summary.avgGearChangeWithTradeSteps, 0); // +1, 0, -1 (SHORT against)
  assert.equal(summary.openedAgainstGear.count, 2); // B LONG in R, C SHORT in 2
  assert.equal(rows.find((r) => r.tradeId === "D").gearAtExit, null);
});

test("flag OFF: scheduler does not start, the job writes nothing, the endpoint says NOT_RUN_YET", async () => {
  assert.equal(gearCoachEnabled({}), false);
  assert.equal(gearCoachEnabled({ ENGINE28_GEAR_COACH_ENABLED: "true" }), true);
  let spawned = 0;
  assert.deepEqual(startEngine28GearCoachJob({ env: {}, port: 1, spawnImpl: () => { spawned += 1; } }), { enabled: false });
  assert.equal(spawned, 0);
  const dir = tmp();
  const job = path.join(here, "../logic/engine28GearCoach/job.mjs");
  const r = spawnSync(process.execPath, [job], { env: { PATH: process.env.PATH, ENGINE28_GEAR_COACH_DIR: dir, CORE_BASE_URL: "http://127.0.0.1:9" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(dir), []);
  const app = express();
  app.use("/api/v1", makeEngine28GearCoachRouter({ env: {}, file: path.join(dir, "gear-coach-log.json") }));
  const server = app.listen(0);
  try {
    const j = await (await fetch(`http://127.0.0.1:${server.address().port}/api/v1/engine28/gear-coach`)).json();
    assert.equal(j.status, "NOT_RUN_YET");
    assert.equal(j.enabled, false);
  } finally { server.close(); }
});

test("scheduler (flag ON): polls the journal file each minute, runs on change and every 15 min, one at a time", async () => {
  const env = { ENGINE28_GEAR_COACH_ENABLED: "true" };
  let mtime = 1, t = 0;
  const runs = [];
  const children = [];
  const spawnImpl = (cmd, args) => { runs.push(args[args.length - 1]); const c = { on: (ev, fn) => { if (ev === "close") children.push(fn); }, stdout: null, stderr: null }; return c; };
  const s = startEngine28GearCoachJob({ env, port: 1, spawnImpl, statImpl: async () => ({ mtimeMs: mtime }), now: () => t, log: () => {}, firstDelayMs: 1e9 });
  await s.tick(); // first tick: backstop run (lastRun = 0)
  assert.deepEqual(runs, ["SCHEDULE"]);
  children.shift()();
  t = 60e3; await s.tick(); assert.equal(runs.length, 1, "no change, no run");
  mtime = 2; t = 120e3; await s.tick(); assert.deepEqual(runs, ["SCHEDULE", "JOURNAL_CHANGE"]);
  mtime = 3; t = 180e3; await s.tick(); assert.equal(runs.length, 2, "still running: queued, not doubled");
  children.shift()();
  t = 240e3; await s.tick(); assert.equal(runs[2], "JOURNAL_CHANGE", "queued change runs next");
  children.shift()();
  t = 240e3 + BACKSTOP_EVERY_MS; await s.tick(); assert.equal(runs[3], "SCHEDULE");
  s.stop();
});

test("endpoint and Learning card read the stored log (records per trade + summary)", async () => {
  const dir = tmp();
  const file = path.join(dir, "gear-coach-log.json");
  const bars = barsAround(T);
  const log = await runGearCoach({ trades: [trade()], nowMs: T * 1000, from: "2099-01-01T00:00:00Z", captureLive: async () => { throw new Error("no"); },
    loadRebuildInputs: async (c) => ({ bars, barsContract: allTf(c), distributionHistory: null, replayEngine25At: () => null }) });
  writeGearCoachLog(file, log);
  assert.equal(readGearCoachLog(file).status, "OK");
  const app = express();
  app.use("/api/v1", makeEngine28GearCoachRouter({ env: {}, file }));
  const server = app.listen(0);
  try {
    const j = await (await fetch(`http://127.0.0.1:${server.address().port}/api/v1/engine28/gear-coach`)).json();
    assert.equal(j.status, "OK");
    assert.equal(j.trades.length, 1);
    assert.equal(j.trades[0].entry.event, "ENTRY_FILLED");
    assert.equal(j.trades[0].exits.length, 2);
    assert.ok(j.trades[0].gearAtEntry);
    assert.equal(j.summary.closedTradesCounted, 1);
    const one = await (await fetch(`http://127.0.0.1:${server.address().port}/api/v1/engine28/gear-coach?tradeId=nope`)).json();
    assert.equal(one.trades.length, 0);
  } finally { server.close(); }
  const svc = createLearningService({ env: { ENGINE28_GEAR_COACH_DIR: dir }, fetchImpl: async () => ({ ok: false, status: 404, text: async () => "" }), now: () => T * 1000, readConfluenceEvents: () => [] });
  const d = (await svc.detail("engine28-gear-coach")).engine;
  assert.equal(d.group, "strategy");
  assert.equal(d.source.endpoint, "/api/v1/engine28/gear-coach");
  assert.match(d.latest.markdown, /Gear at entry/);
  assert.match(d.latest.markdown, /REBUILT/);
  const empty = (await createLearningService({ env: { ENGINE28_GEAR_COACH_DIR: tmp() }, fetchImpl: async () => ({ ok: false, status: 404, text: async () => "" }), readConfluenceEvents: () => [] }).detail("engine28-gear-coach")).engine;
  assert.match(empty.reason, /ENGINE28_GEAR_COACH_ENABLED/);
});
