// Engine 20 — full-chain backtest harness (#986). Synthetic prices only (public repo; no licensed data).
// One made-up session: price climbs into a zone from below, buyers take and hold the midline on 10m closes with
// heavy 5m volume, then run to the next zone. The real engine functions must take the trade, size it, and manage it
// to P1 and P2 with Engine 9's rules.
import test from "node:test";
import assert from "node:assert/strict";
import { runStrategy1Chain, summarizeBacktest, engine4ForEngine6, buildTradePlan, visitIds, BACKTEST_SWITCHES } from "../logic/engine20/chain.js";
import { engine4V8ReplayTodTable } from "../logic/engine4/v8/replay.js";

const MIN = 60000;
const T0 = Date.UTC(2099, 0, 5, 14, 0); // aligned to 10 min
const ZONES = [{ low: 900, high: 940 }, { low: 1000, high: 1040 }, { low: 1100, high: 1140 }];

// 5m closes: 14 quiet days at 960, a ramp into the zone, the take + hold of the midline, then the run to the next zone.
function scenario({ runTo = 1125, afterRun = [] } = {}) {
  const closes = [], vols = [];
  const push = (c, v = 100) => { closes.push(c); vols.push(v); };
  for (let i = 0; i < 14 * 288; i++) push(960 + (i % 2 ? 0.5 : -0.5));
  for (let k = 1; k <= 20; k++) push(960 + k * 2, 60);             // ramp to 1000
  for (const c of [1004, 1006, 1008, 1010, 1012, 1014]) push(c, 60); // in the zone, below the midline
  for (const c of [1018, 1024, 1025, 1026]) push(c, 400);            // buyers take (1024) and hold (1026) with volume
  for (let c = 1027; c <= runTo; c += 3) push(c, 150);                 // the run to the next zone
  for (const c of afterRun) push(c, 150);
  for (let i = 0; i < 40; i++) push(closes.at(-1), 80);
  return { closes, vols };
}

function series({ closes, vols }) {
  const b5 = closes.map((c, i) => {
    const o = i ? closes[i - 1] : c, startMs = T0 + i * 5 * MIN;
    return { startMs, closeTimeMs: startMs + 5 * MIN, time: startMs / 1000, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.25, close: c, volume: vols[i] };
  });
  const b10 = [];
  for (let i = 0; i + 1 < b5.length; i += 2) {
    const a = b5[i], b = b5[i + 1];
    b10.push({ startMs: a.startMs, closeTimeMs: b.closeTimeMs, open: a.open, high: Math.max(a.high, b.high), low: Math.min(a.low, b.low), close: b.close, volume: a.volume + b.volume });
  }
  const b1 = [];
  for (const b of b5) for (let k = 0; k < 5; k++) {
    const o = b.open + ((b.close - b.open) * k) / 5, c = b.open + ((b.close - b.open) * (k + 1)) / 5;
    b1.push({ time: (b.startMs + k * MIN) / 1000, open: o, high: Math.max(o, c) + 0.25, low: Math.min(o, c) - 0.25, close: c });
  }
  return { b5, b10, b1 };
}

function run(sc, opts = {}) {
  const { b5, b10, b1 } = series(sc);
  const hist = b5.map((b) => ({ time: b.time, volume: b.volume }));
  const todCache = new Map();
  const todTableAt = (t) => { const k = Math.floor(t / 86400e3); if (!todCache.has(k)) todCache.set(k, engine4V8ReplayTodTable(hist, k * 86400e3)); return todCache.get(k); };
  const fromMs = T0 + 13 * 86400e3;
  return runStrategy1Chain({
    segments: [{ contract: "ESH99", fromMs, toMs: b10.at(-1).closeTimeMs, isLast: true, bars10m: b10, bars5m: b5, mgmtBars1m: b1,
      mgmtBars5m: b5.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })), oneMinuteFromMs: opts.fiveMinuteOnly ? Infinity : fromMs }],
    zonesAt: () => ({ zones: ZONES, sha: "synthetic" }),
    e22At: (ms) => ({ read: true, countKilled: false, degree: "MINUTE", wave: "W3", direction: "UP", barCloseUtc: new Date(ms).toISOString() }),
    todTableAt, aiAt: opts.aiAt ?? (() => null), tradeRule: opts.tradeRule ?? "CODE",
  });
}

test("the real chain takes the LONG, sizes 3 (risk <= 40), C1 exits at P1 (80% rule), C2 + C3 at P2", () => {
  const out = run(scenario());
  assert.equal(out.trades.length, 1, JSON.stringify(out.visits.map((v) => v.saidNo), null, 1));
  const t = out.trades[0];
  assert.equal(t.side, "LONG");
  // Engine 6 saw the 10m close's bar (1026); Engine 8 fills later in the cycle (~95 s, measured) at the next 1m close
  assert.equal(t.checkedAtUtc, "2099-01-19T16:30:00.000Z");
  assert.equal(t.entryPrice, 1026.2, "fill = the 1m close after the bar Engine 6 saw (live fetches fresh bars at step 4)");
  assert.equal(t.entryTimeUtc, "2099-01-19T16:31:35.000Z");
  assert.equal(t.stop, 997.5, "0.25% beyond the far edge (1000)");
  assert.equal(t.contracts, 3);
  assert.equal(t.p1, 1084, "gap midline 1020 -> 1120 is 100 > 80: P1 = 80% of the way to the zone edge 1100");
  assert.equal(t.p2, 1120);
  assert.deepEqual(t.exits.map((x) => [x.qty, x.price, x.reason]), [[1, 1084, "TARGET_EXIT"], [1, 1120, "TARGET_EXIT"], [1, 1120, "TARGET_EXIT"]]);
  const pts = Math.round(((1084 - 1026.2) + 2 * (1120 - 1026.2)) * 100) / 100;
  assert.equal(t.points, pts);
  assert.equal(t.dollars, Math.round(pts * 5 * 100) / 100);
  assert.equal(t.status, "CLOSED");
  assert.equal(t.mgmtBars, "1m");
  assert.equal(t.engine4Side, "BUYERS");
});

test("after P1 the stop locks 50% of the best profit: a drop back stops C2 + C3 at the lock, not at entry", () => {
  // run to 1100 (P1 1084 filled, best ~ +74), then fall back through the lock (1026 + 37 = 1063)
  const out = run(scenario({ runTo: 1100, afterRun: [1090, 1080, 1070, 1060, 1050] }));
  const t = out.trades[0];
  assert.equal(t.exits[0].price, 1084);
  assert.equal(t.exits[1].reason, "STOP_EXIT");
  assert.equal(t.exits[1].stopReason, "PROFIT_LOCK_STOP");
  assert.ok(t.exits[1].price > 1026 && t.exits[1].price < 1084, `lock stop ${t.exits[1].price}`);
});

test("5m management weeks: same trade managed on 5m bars, flagged", () => {
  const t = run(scenario(), { fiveMinuteOnly: true }).trades[0];
  assert.equal(t.mgmtBars, "5m");
  assert.ok(t.approximations.includes("FILL_ON_5M_APPROX"));
  assert.ok(t.approximations.includes("5M_MANAGEMENT"));
  assert.equal(t.contracts, 3);
});

test("deterministic: the same inputs twice give the same calls and trades", () => {
  const a = run(scenario()), b = run(scenario());
  assert.deepEqual(a.trades, b.trades);
  assert.deepEqual(a.visits, b.visits);
});

test("AI rule: no saved AI answers -> no trades; BOTH needs the AI to agree with the code GO", () => {
  assert.equal(run(scenario(), { tradeRule: "AI" }).trades.length, 0);
  assert.equal(run(scenario(), { tradeRule: "BOTH" }).trades.length, 0);
  const agree = run(scenario(), { tradeRule: "BOTH", aiAt: () => ({ aiSide: "LONG" }) });
  assert.equal(agree.trades.length, 1);
  const disagree = run(scenario(), { tradeRule: "BOTH", aiAt: () => ({ aiSide: "SHORT" }) });
  assert.equal(disagree.trades.length, 0);
});

test("a visit with no trade says which engine said no", () => {
  // no volume: Engine 4 never confirms, so Engine 6 refuses
  const sc = scenario(); sc.vols = sc.vols.map((v, i) => (i >= 14 * 288 ? 30 : v));
  const out = run(sc);
  assert.equal(out.trades.length, 0);
  const saidNo = out.visits.filter((v) => v.saidNo).map((v) => v.saidNo.engine);
  assert.ok(saidNo.includes("E6"), JSON.stringify(saidNo));
});

test("results sheet: counts, $, R, drawdown, losing streak, sample-size bucket", () => {
  const trades = [
    { tradeId: "a", side: "LONG", entryTimeUtc: "2099-01-05T15:00:00Z", exitTimeUtc: "2099-01-05T16:00:00Z", points: 60, r: 0.7, contracts: 3, minutesInTrade: 60, reachedP1: true },
    { tradeId: "b", side: "SHORT", entryTimeUtc: "2099-01-06T15:00:00Z", exitTimeUtc: "2099-01-06T16:00:00Z", points: -30, r: -1, contracts: 1, minutesInTrade: 20 },
    { tradeId: "c", side: "SHORT", entryTimeUtc: "2099-01-07T03:00:00Z", exitTimeUtc: "2099-01-07T04:00:00Z", points: -45, r: -0.5, contracts: 3, minutesInTrade: 30 },
  ];
  const s = summarizeBacktest(trades, [{ traded: true }, { traded: false, saidNo: { engine: "E4" } }]);
  assert.equal(s.trades, 3); assert.equal(s.wins, 1); assert.equal(s.losses, 2);
  assert.equal(s.points, -15); assert.equal(s.dollars, -75);
  assert.equal(s.profitFactor, 0.8);
  assert.equal(s.maxDrawdownPoints, 75); assert.equal(s.longestLosingStreak, 2);
  assert.equal(s.sampleSize, "TOO_FEW_TO_JUDGE (< 30 trades)");
  assert.deepEqual(s.noTradeByEngine, { E4: 1 });
  assert.equal(s.splits.short.trades, 2);
});

test("helpers: Engine 26 ids, Engine 4 -> Engine 6 record copies fields only, 26B + Engine 9 plan", () => {
  const ids = visitIds({ low: 1000, high: 1040, id: "Z1000-1040" }, 5);
  assert.equal(ids.visitId, "E20V-1000-1040-5");
  const e = engine4ForEngine6({ side: null, nextState: { bar1: { startMs: 1 } } }, { ids, visit: { active: true, startedAtMs: 0 }, nowMs: 10 });
  assert.equal(e.bar1, null, "no confirmed side -> no bars passed");
  // Gate 1: live's 26B entry point picks the target zone (nearest owner zone below for a SHORT) and the stop (0.25% past the edge)
  const { geometry, plan, targetZone, stop } = buildTradePlan({ side: "SHORT", zone: { low: 1100, high: 1140, midline: 1120 },
    zones: [{ low: 1100, high: 1140 }, { low: 1060, high: 1080 }, { low: 900, high: 940 }, { low: 1200, high: 1240 }], ids, nowMs: 0 });
  assert.equal(geometry.geometryReady, true);
  assert.deepEqual([targetZone.low, targetZone.high], [1060, 1080]);
  assert.equal(stop, 1143, "1140 + 0.25% = 1142.85, outward to the tick");
  assert.equal(plan.officialStopPrice, 1143);
  assert.equal(geometry.target1Price, 1080, "gap 50 <= 80: P1 = the target zone's near edge");
  assert.equal(plan.managementReady, true);
  assert.equal(BACKTEST_SWITCHES.STRATEGY1_RISK40_SIZING_ENABLED, "1");
});

test("route: lists saved runs and serves one run; bad ids refused", async () => {
  const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
  const express = (await import("express")).default;
  const { makeEngine20BacktestRouter } = await import("../routes/engine20Backtest.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e20-"));
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify({ runs: [{ runId: "E20R-1" }] }));
  fs.writeFileSync(path.join(dir, "E20R-1.json"), JSON.stringify({ runId: "E20R-1", rules: {} }));
  const app = express(); app.use("/api/v1", makeEngine20BacktestRouter({ env: { ENGINE20_RUNS_DIR: dir } }));
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}/api/v1/engine20/backtest`;
  try {
    assert.equal((await (await fetch(`${base}/runs`)).json()).runs[0].runId, "E20R-1");
    assert.equal((await (await fetch(`${base}/runs/E20R-1`)).json()).run.runId, "E20R-1");
    assert.equal((await fetch(`${base}/runs/..%2Fetc`)).status, 400);
    assert.equal((await fetch(`${base}/runs/E20R-2`)).status, 404);
  } finally { srv.close(); }
});

test("job helper: 1m management only from the day a full 1m history runs to the end", async () => {
  const { oneMinuteFrom } = await import("../jobs/engine20Backtest.js");
  const day = (d) => Array.from({ length: 1380 }, (_, i) => ({ time: Date.parse(`${d}T00:00:00Z`) / 1000 - 2 * 3600 + i * 60 })); // session: the day before 22:00Z on
  const bars = [...day("2099-01-06"), ...day("2099-01-08"), ...day("2099-01-09")]; // Jan 7 missing
  const from = Date.parse("2099-01-05T07:00:00Z"), to = Date.parse("2099-01-09T23:00:00Z");
  assert.equal(new Date(oneMinuteFrom(bars, from, to)).toISOString(), "2099-01-07T22:00:00.000Z");
  assert.equal(oneMinuteFrom([], from, to), Infinity);
});

test("job helper: a window that ends after the last bar does not throw away the 1m history (Dec 20 run fix)", async () => {
  const { oneMinuteFrom } = await import("../jobs/engine20Backtest.js");
  const day = (d) => Array.from({ length: 1380 }, (_, i) => ({ time: Date.parse(`${d}T00:00:00Z`) / 1000 - 2 * 3600 + i * 60 }));
  const bars = [...day("2099-01-06"), ...day("2099-01-07")];
  const from = Date.parse("2099-01-06T07:00:00Z"), to = Date.parse("2099-01-09T07:00:00Z"); // window runs 2 days past the data
  assert.equal(new Date(oneMinuteFrom(bars, from, to)).toISOString(), "2099-01-05T22:00:00.000Z");
});

test("a trade records what the AI said at the code's GO", () => {
  const t = run(scenario(), { aiAt: () => ({ aiSide: "LONG" }) }).trades[0];
  assert.equal(t.aiAtCodeGo, "LONG");
  const t2 = run(scenario()).trades[0];
  assert.equal(t2.aiAtCodeGo, "NONE");
});

test("FOMC / CPI (old whole-day list): the GO is refused (EVENT_WINDOW), nothing else changes", async () => {
  const { eventDayLookup } = await import("../logic/engine20/chain.js");
  const sc = scenario();
  const { b5, b10, b1 } = series(sc);
  const hist = b5.map((b) => ({ time: b.time, volume: b.volume }));
  const fromMs = T0 + 13 * 86400e3;
  const base = { segments: [{ contract: "ESH99", fromMs, toMs: b10.at(-1).closeTimeMs, isLast: true, bars10m: b10, bars5m: b5, mgmtBars1m: b1,
      mgmtBars5m: b5.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })), oneMinuteFromMs: fromMs }],
    zonesAt: () => ({ zones: ZONES, sha: "s" }), e22At: (ms) => ({ read: true, countKilled: false, degree: "MINUTE", wave: "W3", direction: "UP", barCloseUtc: new Date(ms).toISOString() }),
    todTableAt: (t) => engine4V8ReplayTodTable(hist, Math.floor(t / 86400e3) * 86400e3) };
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const goDay = day(run(sc).trades[0].entryTimeUtc ? Date.parse(run(sc).trades[0].entryTimeUtc) : 0);
  const out = runStrategy1Chain({ ...base, eventDayAt: eventDayLookup([{ sessionDate: goDay, event: "CPI" }], day) });
  assert.equal(out.trades.length, 0);
  assert.ok(out.visits.some((v) => v.saidNo?.engine === "EVENT_WINDOW" && v.saidNo.reasons[0] === "NO_NEW_TRADE_CPI_WINDOW"));
  assert.equal(runStrategy1Chain({ ...base, eventDayAt: eventDayLookup([{ sessionDate: "2000-01-01", event: "FOMC" }], day) }).trades.length, 1);
});

test("1m download pieces never skip a day, even when the provider's end date is exclusive (Dec 20 run fix)", async () => {
  const { load1m, perSessionCounts } = await import("../jobs/engine20Backtest.js");
  // a provider that returns 1m bars from 00:00Z of startDate up to (not including) 00:00Z of endDate
  const load = async (_s, _r, from, to) => {
    const out = []; for (let t = Date.parse(`${from}T00:00:00Z`) / 1000; t < Date.parse(`${to}T00:00:00Z`) / 1000; t += 60) out.push({ time: t });
    return out;
  };
  const bars = await load1m(load, "ESX", "2099-01-05", "2099-01-20");
  const counts = perSessionCounts(bars);
  for (const d of ["2099-01-06", "2099-01-12", "2099-01-13", "2099-01-19", "2099-01-20"]) assert.ok(counts[d] >= 1380, `${d}: ${counts[d]}`);
  assert.equal(new Set(bars.map((b) => b.time)).size, bars.length, "no duplicate bars");
});

test("zones route: versions in effect per session, same rule as the job, low/high put in order", async () => {
  const { zoneVersionsInEffect, makeEngine20BacktestRouter } = await import("../routes/engine20Backtest.js");
  const { zonesAtFactory } = await import("../jobs/engine3V8Backtest.js");
  const hist = [
    { sha: "a", committed: "2099-01-05T10:00:00-07:00", zones: [{ low: 10, high: 20 }] },          // 17:00Z -> from Jan 5 22:00Z
    { sha: "b", committed: "2099-01-06T23:30:00Z", zones: [{ low: 40, high: 30 }] },               // after the open -> from Jan 7 22:00Z
    { sha: "c", committed: "2099-01-07T23:59:00Z", zones: [{ low: 1, high: 2 }] },                 // same session open as d -> never used
    { sha: "d", committed: "2099-01-08T05:00:00Z", zones: [{ low: 5, high: 6 }] },                 // -> from Jan 8 22:00Z
  ];
  const v = zoneVersionsInEffect(hist);
  assert.deepEqual(v.map((x) => x.sha), ["a", "b", "d"]);
  assert.equal(v[0].fromMs, Date.parse("2099-01-05T22:00:00Z"));
  assert.equal(v[1].fromMs, Date.parse("2099-01-07T22:00:00Z"));
  assert.deepEqual(v[1].zones[0], { low: 30, high: 40 });
  assert.equal(v[0].toMs, v[1].fromMs);
  assert.equal(v.at(-1).toMs, null);
  // every version shown is the one the job used for that session
  const at = zonesAtFactory(hist);
  for (const ms of [Date.parse("2099-01-06T03:00:00Z"), Date.parse("2099-01-07T12:00:00Z"), Date.parse("2099-01-08T01:00:00Z"), Date.parse("2099-01-09T01:00:00Z")]) {
    const shown = v.find((x) => x.fromMs <= ms && (x.toMs === null || ms < x.toMs));
    assert.equal(shown.sha, at(ms).sha, new Date(ms).toISOString());
  }
  const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
  const express = (await import("express")).default;
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e20z-")), "z.json"); fs.writeFileSync(f, JSON.stringify({ versions: hist }));
  const app = express(); app.use("/api/v1", makeEngine20BacktestRouter({ zonesFile: f }));
  const srv = app.listen(0);
  try {
    const j = await (await fetch(`http://127.0.0.1:${srv.address().port}/api/v1/engine20/backtest/zones`)).json();
    assert.equal(j.ok, true); assert.equal(j.versions.length, 3); assert.equal(j.priceBasis, "RAW_CONTRACT");
  } finally { srv.close(); }
});

test("Gate 0 (Dec 21): Engine 6 gets the harness journal like live — one valid GO gives one trade; the same GO again is GO_ALREADY_TRADED", async () => {
  const { harnessJournal } = await import("../logic/engine20/chain.js");
  const { decideEngine6V2 } = await import("../logic/engine6/v2/engine6V2.js");
  // one valid GO in the synthetic day -> exactly one trade, and no GO died on missing trade history
  const out = run(scenario());
  assert.equal(out.trades.length, 1);
  assert.ok(!out.visits.some((v) => (v.saidNo?.reasons ?? []).includes("TRADE_HISTORY_UNAVAILABLE")));
  // the journal Engine 6 sees: every trade the harness opened, with direction and entry time
  const t = out.trades[0];
  const j = harnessJournal(out.trades, null);
  assert.deepEqual(j.map((x) => [x.tradeId, x.direction, x.entry.entryTime, x.status]), [[t.tradeId, t.side, t.entryTimeUtc, "CLOSED"]]);
  const openRow = { tradeId: "E20T-open", side: "SHORT", entryTimeUtc: "2099-01-20T10:00:00.000Z" };
  assert.equal(harnessJournal(out.trades, { row: openRow }).at(-1).status, "OPEN");
  // the same GO again: a journal entry at/after the GO's start = GO_ALREADY_TRADED (the live rule)
  const goStart = Date.parse(t.entryTimeUtc) - 10 * 60000;
  const v8 = { go: { active: true, side: "LONG", key: t.goKey, startMs: goStart }, identity: { contract: "ESH7", candidateId: "c", zoneId: "z", visitId: "v" } };
  const again = decideEngine6V2({ engine3V8: v8, engine4V8: {}, strategyTrades: j, openTradeDirection: null, nowMs: Date.parse(t.entryTimeUtc) + 3600e3 });
  assert.deepEqual(again.reasons, ["GO_ALREADY_TRADED"]);
  // no journal at all is still refused (the bug this gate fixes would have looked like this on every GO)
  assert.deepEqual(decideEngine6V2({ engine3V8: v8, engine4V8: {}, strategyTrades: null, nowMs: goStart }).reasons, ["TRADE_HISTORY_UNAVAILABLE"]);
});

test("Gate 0: runs carry a validity status; the Dec 21 go-live-check run is INVALID, unlisted runs are NOT_VERIFIED", async () => {
  const { runValidity, RUN_VALIDITY_FILE, makeEngine20BacktestRouter } = await import("../routes/engine20Backtest.js");
  const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
  const doc = JSON.parse(fs.readFileSync(RUN_VALIDITY_FILE, "utf8"));
  assert.equal(runValidity("E20R-20261221T153507-go-live-check", doc).status, "INVALID");
  assert.equal(runValidity("E20R-29991231T000000", doc).status, "NOT_VERIFIED");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e20v-"));
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify({ runs: [{ runId: "E20R-20261221T153507-go-live-check" }] }));
  fs.writeFileSync(path.join(dir, "E20R-20261221T153507-go-live-check.json"), JSON.stringify({ runId: "x" }));
  const express = (await import("express")).default;
  const app = express(); app.use("/api/v1", makeEngine20BacktestRouter({ env: { ENGINE20_RUNS_DIR: dir } }));
  const srv = app.listen(0);
  try {
    const base = `http://127.0.0.1:${srv.address().port}/api/v1/engine20/backtest/runs`;
    assert.equal((await (await fetch(base)).json()).runs[0].validity.status, "INVALID");
    assert.equal((await (await fetch(`${base}/E20R-20261221T153507-go-live-check`)).json()).validity.status, "INVALID");
  } finally { srv.close(); }
});

test("Gate 1: FOMC / CPI window (owner Dec 10 rule) — CPI 7:30-9:30 ET, FOMC 1:00 PM ET to next weekday 9:30 ET, DST right", async () => {
  const { eventWindowLookup, nyTimeMs } = await import("../logic/engine20/chain.js");
  assert.equal(new Date(nyTimeMs("2026-12-10", 8, 30)).toISOString(), "2026-12-10T13:30:00.000Z"); // EST
  assert.equal(new Date(nyTimeMs("2026-10-28", 14, 0)).toISOString(), "2026-10-28T18:00:00.000Z"); // EDT
  const at = eventWindowLookup([{ date: "2026-12-10", event: "CPI" }, { date: "2026-12-11", event: "FOMC" }]); // Fri FOMC -> Mon 9:30
  const u = (s) => Date.parse(s);
  assert.equal(at(u("2026-12-10T12:29:00Z")), null);
  assert.equal(at(u("2026-12-10T12:30:00Z")).event, "CPI");   // 7:30 ET
  assert.equal(at(u("2026-12-10T14:29:00Z")).event, "CPI");   // 9:29 ET
  assert.equal(at(u("2026-12-10T14:30:00Z")), null);          // 9:30 ET
  assert.equal(at(u("2026-12-11T17:59:00Z")), null);          // 12:59 PM ET Friday, before the window
  assert.equal(at(u("2026-12-11T18:00:00Z")).event, "FOMC");
  assert.equal(at(u("2026-12-13T23:00:00Z")).event, "FOMC");  // Sunday evening session: still blocked
  assert.equal(at(u("2026-12-14T14:30:00Z")), null);          // Monday 9:30 ET
});

test("Gate 1: Engine 6 is re-checked between 10m closes while a GO is active, at live's measured pace (labelled)", () => {
  const out = run(scenario());
  const t = out.trades[0];
  assert.ok(t.approximations.includes("ENGINE6_CHECKED_LIVE_MEASURED_CYCLE_75.5S"), JSON.stringify(t.approximations));
  assert.equal(t.checkCadence, "LIVE_MEASURED");
  assert.equal(out.checkCadence.kind, "LIVE_MEASURED");
  assert.ok(Number.isFinite(t.minutesAfter10mClose) && t.minutesAfter10mClose >= 0 && t.minutesAfter10mClose < 10);
  assert.ok(out.counters.engine6Checks >= 1);
});

test("Gate 1 cadence: check times = 1m closes at live's measured cycle (75.5 s) — some bars are never seen alone; 5m closes before 1m data", async () => {
  const { engine6CheckTimes, LIVE_CADENCE, CHECK_CADENCES } = await import("../logic/engine20/chain.js");
  const T = Date.UTC(2099, 0, 5, 14, 0), mins = (a) => a.map((x) => (x - T) / MIN);
  assert.equal(LIVE_CADENCE.cycleMs, 75500);
  // 75.5 s cycles back to back: +1 +2 +3 +5 +6 +7 +8 (the bars closing at +4 and +9 are skipped, as BUSY in live)
  assert.deepEqual(mins(engine6CheckTimes({ fromMs: T, untilMs: T + 10 * MIN })), [1, 2, 3, 5, 6, 7, 8]);
  // a cycle shorter than a minute waits for each new 1m close (the cron tick in between sees nothing new)
  assert.deepEqual(mins(engine6CheckTimes({ fromMs: T, untilMs: T + 10 * MIN, cadence: { ...LIVE_CADENCE, cycleMs: 50000 } })), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  // slow cycles (p90 100 s): fewer checks
  assert.deepEqual(mins(engine6CheckTimes({ fromMs: T, untilMs: T + 10 * MIN, cadence: { ...LIVE_CADENCE, cycleMs: 100000 } })), [1, 3, 5, 6, 8]);
  assert.deepEqual(mins(engine6CheckTimes({ fromMs: T, untilMs: T + 10 * MIN, cadence: CHECK_CADENCES.EVERY_1M })), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(engine6CheckTimes({ fromMs: T, untilMs: T + 10 * MIN, cadence: CHECK_CADENCES.TEN_MINUTE_CLOSES_ONLY }), []);
  // no 1m history: the 5m close only
  assert.deepEqual(mins(engine6CheckTimes({ fromMs: T, untilMs: T + 10 * MIN, oneMinuteFromMs: Infinity })), [5]);
  // every check is a bar close strictly after the 10m close and before the next one (nothing is checked before its bar closes)
  for (const c of [LIVE_CADENCE, { ...LIVE_CADENCE, cycleMs: 61000 }, { ...LIVE_CADENCE, cycleMs: 170000 }]) {
    const ts = engine6CheckTimes({ fromMs: T, untilMs: T + 10 * MIN, cadence: c });
    assert.ok(ts.every((x, i) => x % MIN === 0 && x > T && x < T + 10 * MIN && (i === 0 || x > ts[i - 1])), JSON.stringify(mins(ts)));
  }
});

// A GO whose price is past the entry area at its 10m close (16:30) and only comes back inside between 10m closes.
// The entry area for the LONG at 1000-1040 is 1000-1030; 1034 is past it but still inside the zone.
const GO_CLOSE = Date.UTC(2099, 0, 19, 16, 30);
function backInsideAt(insideMinutes) {
  return (b1) => b1.map((b) => {
    const closeMin = (b.time * 1000 + MIN - GO_CLOSE) / MIN; // minutes after the GO's 10m close at which this 1m bar closes
    if (closeMin < 0 || closeMin > 9) return b;
    const c = insideMinutes.includes(closeMin) ? 1026 : 1034;
    return { ...b, open: c, high: c + 0.25, low: c - 0.25, close: c };
  });
}
function runTweaked(sc, tweak1m, cadence) {
  const { b5, b10, b1 } = series(sc);
  const hist = b5.map((b) => ({ time: b.time, volume: b.volume }));
  const todCache = new Map();
  const todTableAt = (t) => { const k = Math.floor(t / 86400e3); if (!todCache.has(k)) todCache.set(k, engine4V8ReplayTodTable(hist, k * 86400e3)); return todCache.get(k); };
  const fromMs = T0 + 13 * 86400e3;
  return runStrategy1Chain({
    segments: [{ contract: "ESH99", fromMs, toMs: b10.at(-1).closeTimeMs, isLast: true, bars10m: b10, bars5m: b5, mgmtBars1m: tweak1m(b1),
      mgmtBars5m: b5.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })), oneMinuteFromMs: fromMs }],
    zonesAt: () => ({ zones: ZONES, sha: "synthetic" }),
    e22At: (ms) => ({ read: true, countKilled: false, degree: "MINUTE", wave: "W3", direction: "UP", barCloseUtc: new Date(ms).toISOString() }),
    todTableAt, ...(cadence ? { checkCadence: cadence } : {}),
  });
}

test("Gate 1 cadence: a GO that can only start between 10m closes enters at live's next check; the fill sees only bars closed by then (no lookahead)", async () => {
  const { CHECK_CADENCES } = await import("../logic/engine20/chain.js");
  const sc = scenario();
  const iso = (m) => new Date(GO_CLOSE + m * MIN).toISOString();
  // past the area at the GO's 10m close (Engine 6 stands down, counted); back inside at +3 and +4
  const live = runTweaked(sc, backInsideAt([3, 4]));
  const t = live.trades[0];
  assert.ok(t, JSON.stringify(live.visits.map((v) => v.saidNo)));
  assert.equal(t.checkedAtUtc, iso(3), "Engine 6 approves at the +3 check");
  assert.equal(t.minutesAfter10mClose, 3);
  assert.equal(t.entryTimeUtc, new Date(GO_CLOSE + 3 * MIN + 95000).toISOString(), "Engine 8 fills ~95 s later in the cycle");
  assert.equal(t.entryPrice, 1026, "the close of the +4 bar: the newest bar closed by the fill, never a later one");
  assert.ok(live.counters.stoodDownPastEntryArea >= 1);
  // back inside only at +4 / +5: live never sees the +4 bar alone (75.5 s cycles check +3 then +5) -> approves at +5, not +4
  const live45 = runTweaked(sc, backInsideAt([4, 5]));
  assert.equal(live45.trades[0].checkedAtUtc, iso(5));
  assert.ok(!live45.trades.some((x) => x.checkedAtUtc === iso(4)));
  // every 1m (comparison cadence, filled at the bar Engine 6 saw) takes +4
  const every = runTweaked(sc, backInsideAt([4, 5]), CHECK_CADENCES.EVERY_1M);
  assert.equal(every.trades[0].checkedAtUtc, iso(4));
  assert.equal(every.trades[0].entryPrice, 1026);
  assert.ok(every.trades[0].approximations.includes("ENGINE6_CHECKED_EVERY_1M_WHILE_GO"));
  // the pre-Gate-1 harness (10m closes only) misses the between-closes entry
  const ten = runTweaked(sc, backInsideAt([3, 4]), CHECK_CADENCES.TEN_MINUTE_CLOSES_ONLY);
  assert.ok(!ten.trades.some((x) => Date.parse(x.checkedAtUtc) > GO_CLOSE && Date.parse(x.checkedAtUtc) < GO_CLOSE + 10 * MIN));
  // no lookahead: bars that close after the fill (+4) cannot change the decision or the fill
  const later = runTweaked(sc, (b1) => backInsideAt([3, 4])(b1).map((b) => {
    const close = b.time * 1000 + MIN;
    return close > GO_CLOSE + 4 * MIN && close <= GO_CLOSE + 9 * MIN ? { ...b, open: 1039, high: 1039.25, low: 1038.75, close: 1039 } : b;
  }));
  assert.deepEqual([later.trades[0].checkedAtUtc, later.trades[0].entryTimeUtc, later.trades[0].entryPrice], [t.checkedAtUtc, t.entryTimeUtc, t.entryPrice]);
});

test("Gate 1: Engine 26's candidate is active only while price is inside the visit's zone + buffer (Engine 6 manager answer 9)", () => {
  // price leaves the zone (and its buffer) at every 1m close of the GO's first 10 minutes: no entry there, counted
  const out = runTweaked(scenario(), (b1) => b1.map((b) => {
    const closeMin = (b.time * 1000 + MIN - GO_CLOSE) / MIN;
    return closeMin >= 0 && closeMin <= 9 ? { ...b, open: 1060, high: 1060.25, low: 1059.75, close: 1060 } : b;
  }));
  assert.ok(!out.trades.some((x) => Date.parse(x.checkedAtUtc) < GO_CLOSE + 10 * MIN));
  assert.ok(out.counters.candidateInactiveChecks >= 1);
});

test("Gate 1: AI rule (research only, not live) builds a GO Engine 6 checks like a real Engine 3 GO — no GO_KEY / CALL / UNHEALTHY refusals", () => {
  const out = run(scenario(), { tradeRule: "AI", aiAt: () => ({ aiSide: "LONG" }) });
  const bad = out.visits.flatMap((v) => v.saidNo?.reasons ?? []).filter((r) => /ENGINE3_GO_KEY_INCONSISTENT|ENGINE3_CALL_NOT_GO_SIDE|ENGINE3_UNHEALTHY_OR_STALE/.test(String(r)));
  assert.deepEqual(bad, []);
  assert.ok(out.trades.length >= 1, JSON.stringify(out.visits.map((v) => v.saidNo)));
  assert.equal(out.trades[0].goHow, "AI_GO_THIS_CYCLE_RESEARCH_ONLY_NOT_LIVE");
  assert.match(out.trades[0].goKey, /^Z1000-1040\|LONG\|\d+$/);
});
