// Engine 28 Daily Trade Review (issue #493) — synthetic fixtures only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import express from "express";

import { extractJsonPaths } from "../logic/dailyTradeReview/extractJsonPaths.js";
import {
  esSessionWindow,
  lastFinishedSessionDate,
  zonedWallTimeToUtc,
} from "../logic/dailyTradeReview/esSessionWindow.js";
import {
  buildDailyTradeReview,
  summarizeTrade,
  findEngine3Flips,
} from "../logic/dailyTradeReview/buildDailyTradeReview.js";
import { makeDailyTradeReviewRouter } from "../routes/dailyTradeReview.js";

const S1 = "intraday_scalp@10m";

/* ---------- synthetic fixture builders ---------- */

function doctor({ dir = "NEUTRAL", e4 = null, allow = false, e8 = null, zone = "OBSERVING_ZONE_REACTION", price = 1000 }) {
  const stages = [
    { engine: "engine26A", state: "PASS_CONTEXT", status: zone, direction: dir, zoneId: "Z-SYN", currentPrice: price },
    { engine: "engine3", state: dir === "NEUTRAL" ? "REACTION_WAITING" : "REACTION_CONFIRMED", direction: dir, quality: "GOOD" },
  ];
  let first = dir === "NEUTRAL" ? "engine3" : "engine4";
  let root = dir === "NEUTRAL" ? "ENGINE3_STRATEGY1_NOT_QUALIFIED" : "ENGINE4_PARTICIPATION_NOT_CONFIRMED";
  if (e4) stages.push({ engine: "engine4", state: e4, participationState: e4 === "PASS" ? "PARTICIPATION_CONFIRMED" : "WAITING", direction: dir });
  if (allow) {
    stages.push({ engine: "engine6", state: "PASS", decision: "FAST_INTRADAY_PAPER_ALLOW", direction: dir, allowed: true });
    if (e8 === "BLOCKED") {
      stages.push({ engine: "engine8", state: "BLOCKED", status: "DUPLICATE_ORDER_BLOCKED", direction: dir, blockers: ["OPEN_TRADE_ALREADY_EXISTS_FOR_STRATEGY"] });
      first = "engine8";
      root = "ENGINE8_NOT_EXECUTABLE";
    } else {
      stages.push({ engine: "engine8", state: "PASS", status: "READY_TO_CREATE_PAPER_ORDER", direction: dir, blockers: [] });
      first = null;
      root = null;
    }
  }
  return { engine: "engine28a.pipelineDoctor.v1", pipelineStatus: first ? "BLOCKED" : "PASS", firstFailingEngine: first, rootCause: root, stages };
}

function snapshot(date, hhmm, cycle) {
  const azTime = `${date} ${hhmm.slice(0, 2)}:${hhmm.slice(2)}:05`;
  // Noise the reader must skip: big arrays, strings with braces/escaped quotes,
  // and a decoy Pipeline Doctor under another strategy.
  return JSON.stringify({
    schema: "engine12.multiStrategyReplay.v1",
    replayContract: "CANONICAL_MULTI_STRATEGY_REPLAY",
    note: 'decoy "engine28APipelineDoctor": {"firstFailingEngine":"x"} \\" }',
    azTime,
    snapshotTime: zonedWallTimeToUtc(date, Number(hhmm.slice(0, 2)), Number(hhmm.slice(2)), "America/Phoenix").toISOString(),
    currentPrice: cycle.price ?? 1000,
    engine25Context: { rows: Array.from({ length: 200 }, (_, i) => ({ i, s: `{[${i}]}` })) },
    strategies: {
      "subminute_scalp@10m": { engine28APipelineDoctor: { firstFailingEngine: "DECOY" } },
      [S1]: { padding: "x".repeat(5000), engine28APipelineDoctor: doctor(cycle) },
    },
  });
}

function writeReplay(root, date, hhmm, cycle) {
  const dir = path.join(root, "replay", "es", date);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${hhmm}.json`), snapshot(date, hhmm, cycle));
}

// Synthetic trade: LONG 3 @ 1000, P1 1069 (owner adj), P2/P3 1062.5 (owner adj) -> +194 pts.
function syntheticTrade() {
  return {
    tradeId: "TRD-SYN-1",
    strategyId: S1,
    accountMode: "PAPER",
    assetType: "FUTURES",
    symbol: "ES",
    direction: "LONG",
    status: "CLOSED",
    createdAt: "2099-03-03T03:01:04.000Z",
    entry: { time: "2099-03-03T03:01:04.000Z", price: 1000, qty: 3 },
    qty: { originalQty: 3, remainingQty: 0 },
    riskBasis: { dollarsPerPoint: 5 },
    openingPlan: { officialStopPrice: 955 },
    summary: { openTime: "2099-03-03T03:01:04.000Z", closeTime: "2099-03-03T20:58:36.000Z", realizedPoints: 194, realizedPnL: 970 },
    events: [
      { eventType: "ENTRY_FILLED", ts: "2099-03-03T03:01:04.000Z", price: 1000, qtyClosed: 0 },
      { eventType: "BLOCK_1_EXIT", ts: "2099-03-03T18:51:00.000Z", price: 1069, qtyClosed: 1, blockId: "BLOCK_1", exitReason: "OWNER_ADJUSTMENT" },
      { eventType: "BLOCK_2_EXIT", ts: "2099-03-03T20:58:25.000Z", price: 1062.5, qtyClosed: 1, blockId: "BLOCK_2", exitReason: "OWNER_ADJUSTMENT" },
      { eventType: "FINAL_EXIT", ts: "2099-03-03T20:58:36.000Z", price: 1062.5, qtyClosed: 1, blockId: "BLOCK_3", exitReason: "OWNER_ADJUSTMENT" },
      { eventType: "TRADE_CLOSED", ts: "2099-03-03T20:58:36.000Z", price: 1062.5, qtyClosed: 0 },
    ],
  };
}

// Session for Tue 2099-03-03 (CST): 2099-03-02 15:00 AZ -> 2099-03-03 15:00 AZ.
const D = "2099-03-03";
const PRIOR = "2099-03-02";
function buildReplayFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e28-dtr-"));
  writeReplay(root, PRIOR, "1400", { dir: "SHORT", e4: "PASS", allow: true }); // before session: ignored
  writeReplay(root, PRIOR, "1530", { dir: "LONG", e4: "PASS", allow: true }); // maintenance hour: skipped
  writeReplay(root, PRIOR, "1601", { dir: "NEUTRAL" });
  writeReplay(root, PRIOR, "1957", { dir: "LONG", e4: "WAITING", price: 1001 });
  writeReplay(root, PRIOR, "2001", { dir: "LONG", e4: "PASS", allow: true, price: 1002 }); // filled -> TRD-SYN-1
  writeReplay(root, PRIOR, "2004", { dir: "LONG", e4: "WAITING", price: 1003 });
  writeReplay(root, D, "0807", { dir: "LONG", e4: "WAITING", price: 1040 });
  writeReplay(root, D, "0810", { dir: "LONG", e4: "WAITING", price: 1038 });
  writeReplay(root, D, "0813", { dir: "NEUTRAL", price: 1036 });
  writeReplay(root, D, "0816", { dir: "SHORT", e4: "PASS", allow: true, e8: "BLOCKED", zone: "INSIDE_LOCATION", price: 1012 }); // flip + refused
  writeReplay(root, D, "0819", { dir: "SHORT", e4: "WAITING", zone: "INSIDE_LOCATION", price: 1018 });
  writeReplay(root, D, "0831", { dir: "LONG", e4: "WAITING", price: 1027 }); // flip back
  writeReplay(root, D, "0846", { dir: "LONG", e4: "PASS", allow: true, e8: "BLOCKED", zone: "LOCATION_DETECTED", price: 1054 }); // out of zone
  writeReplay(root, D, "1000", { dir: "SHORT", e4: "WAITING", price: 1050 }); // 74 min after last LONG: not a flip
  writeReplay(root, D, "1500", { dir: "SHORT", e4: "PASS", allow: true }); // at close: next session
  fs.writeFileSync(path.join(root, "replay", "es", D, "README.txt"), "not a snapshot");
  return root;
}

function deps(root, trades = [syntheticTrade()], notExecuted = []) {
  const esDir = path.join(root, "replay", "es");
  return {
    listReplayTimes: async (d) => {
      const dir = path.join(esDir, d);
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter((n) => /^\d{4}\.json$/.test(n)).map((n) => n.slice(0, 4)).sort();
    },
    readReplaySnapshot: async (d, t) => {
      try {
        return fs.readFileSync(path.join(esDir, d, `${t}.json`));
      } catch {
        return null;
      }
    },
    loadTrades: async () => trades,
    loadNotExecuted: async () => notExecuted,
    dollarsPerPointFor: (t) => t?.riskBasis?.dollarsPerPoint ?? null,
  };
}

/* ---------- field reader ---------- */

test("extractJsonPaths reads only the requested paths and skips decoys", () => {
  const raw = snapshot(D, "0816", { dir: "SHORT", e4: "PASS", allow: true, e8: "BLOCKED", zone: "INSIDE_LOCATION", price: 1012 });
  const { found, missing } = extractJsonPaths(raw, [
    ["azTime"],
    ["currentPrice"],
    ["strategies", S1, "engine28APipelineDoctor"],
    ["strategies", S1, "notThere"],
  ]);
  assert.equal(found.azTime, `${D} 08:16:05`);
  assert.equal(found.currentPrice, 1012);
  assert.equal(found[`strategies.${S1}.engine28APipelineDoctor`].firstFailingEngine, "engine8");
  assert.deepEqual(missing, [`strategies.${S1}.notThere`]);
  assert.deepEqual(extractJsonPaths(JSON.stringify(JSON.parse(raw)), [["note"]]).found.note, JSON.parse(raw).note);
});

test("extractJsonPaths matches JSON.parse on nested values and rejects broken JSON", () => {
  const obj = { a: { b: { c: [1, { d: "}" }], e: null } }, z: true };
  const out = extractJsonPaths(Buffer.from(JSON.stringify(obj, null, 2)), [["a", "b"], ["z"]]);
  assert.deepEqual(out.found["a.b"], obj.a.b);
  assert.equal(out.found.z, true);
  assert.throws(() => extractJsonPaths('{"a": "unterminated', [["a"]]));
  assert.throws(() => extractJsonPaths("[1,2]", [["a"]]));
});

/* ---------- session window ---------- */

test("session window: prior 16:00 CT close to 16:00 CT close (15:00 AZ winter, 14:00 AZ summer)", () => {
  const w = esSessionWindow("2099-03-03");
  assert.equal(w.startAz, "2099-03-02 15:00");
  assert.equal(w.endAz, "2099-03-03 15:00");
  assert.equal(w.tradingDay, true);
  const s = esSessionWindow("2099-07-14");
  assert.equal(s.endAz, "2099-07-14 14:00");
  assert.equal(esSessionWindow("2099-03-07").tradingDay, false); // Saturday
  assert.throws(() => esSessionWindow("2099-02-30"));
});

test("last finished session skips weekends and the session in progress", () => {
  assert.equal(lastFinishedSessionDate(new Date("2099-03-03T21:59:00Z")), "2099-03-02"); // Tue 14:59 AZ
  assert.equal(lastFinishedSessionDate(new Date("2099-03-03T22:00:00Z")), "2099-03-03"); // Tue 15:00 AZ
  assert.equal(lastFinishedSessionDate(new Date("2099-03-08T18:00:00Z")), "2099-03-06"); // Sunday -> Friday
});

/* ---------- trades ---------- */

test("trade row: each exit, owner adjustment, best per-contract and total points, MES $", () => {
  const row = summarizeTrade(syntheticTrade(), { dollarsPerPoint: 5 });
  assert.equal(row.entry.price, 1000);
  assert.equal(row.entry.timeAz, "2099-03-02 20:01");
  assert.deepEqual(row.exits.map((x) => [x.label, x.price, x.ownerAdjustment, x.points]), [
    ["P1", 1069, true, 69],
    ["P2", 1062.5, true, 62.5],
    ["P3", 1062.5, true, 62.5],
  ]);
  assert.equal(row.actualPoints, 69);
  assert.equal(row.totalPoints, 194);
  assert.equal(row.dollars, 970);
  assert.equal(row.result, "WIN");
  assert.equal(row.instrument, "MES");
});

test("flip detector ignores NEUTRAL gaps and changes farther apart than 30 min", () => {
  const c = (hhmm, d) => ({ ok: true, e3Direction: d, timeUtc: `2099-03-03T${hhmm}:00.000Z`, price: 1 });
  const out = findEngine3Flips([c("15:00", "LONG"), c("15:05", "NEUTRAL"), c("15:10", "SHORT"), c("16:00", "LONG"), c("16:20", "SHORT")]);
  assert.deepEqual(out.flips.map((f) => [f.from, f.to, f.gapMinutes]), [["LONG", "SHORT", 10], ["LONG", "SHORT", 20]]);
  assert.equal(out.windows.length, 2);
});

/* ---------- full review ---------- */

test("review: taken trade, filled approval, refused approval, flips, out-of-zone, summary", async () => {
  const root = buildReplayFixture();
  const notExecuted = [
    { tradeId: "MISSED-SYN-1", direction: "SHORT", status: "CLOSED", approvalTime: "2099-03-03T16:00:00Z", failedEngine: "ENGINE8_EXECUTION_ERROR", entryPrice: 1010, contracts: 3, realizedPoints: 30, realizedDollars: 150, legs: [] },
    { tradeId: "MISSED-SYN-OLD", direction: "LONG", status: "CLOSED", approvalTime: "2099-03-01T16:00:00Z", failedEngine: "X" },
  ];
  const r = await buildDailyTradeReview({ date: D, now: new Date("2099-03-04T00:00:00Z"), ...deps(root, [syntheticTrade()], notExecuted) });

  assert.equal(r.session.finished, true);
  assert.equal(r.coverage.skippedClosedMarket, 1);
  assert.equal(r.coverage.cyclesRead, 12);
  assert.equal(r.tradesTaken.length, 1);
  assert.deepEqual(r.trackedNotExecuted.map((t) => t.tradeId), ["MISSED-SYN-1"]);

  assert.deepEqual(r.approvals.map((a) => [a.startAz, a.direction, a.outcome]), [
    ["20:01", "LONG", "FILLED"],
    ["08:16", "SHORT", "NOT_FILLED"],
    ["08:46", "LONG", "NOT_FILLED"],
  ]);
  const refused = r.approvals[1];
  assert.equal(refused.refusedBy, "engine8");
  assert.deepEqual(refused.engine8Blockers, ["OPEN_TRADE_ALREADY_EXISTS_FOR_STRATEGY"]);
  assert.equal(refused.openTradeAtApproval.tradeId, "TRD-SYN-1");
  assert.equal(refused.outOfZone, false);
  assert.equal(r.approvals[2].outOfZone, true);
  assert.equal(r.approvals[0].tradeId, "TRD-SYN-1");

  assert.deepEqual(r.engine3Flips.flips.map((f) => [f.fromLastAz, f.toAz, f.from, f.to]), [
    ["08:10", "08:16", "LONG", "SHORT"],
    ["08:19", "08:31", "SHORT", "LONG"],
  ]);
  assert.deepEqual(r.engine3Flips.windows.map((w) => [w.startAz, w.endAz, w.flips]), [["08:10", "08:31", 2]]);

  assert.deepEqual(
    { ...r.summary },
    { trades: 1, wins: 1, losses: 0, openTrades: 0, actualPoints: 69, totalPoints: 194, dollars: 970, approvals: 3, approvalsNotFilled: 2, outOfZoneApprovals: 2, engine3Flips: 2, trackedNotExecuted: 1 }
  );
  const ep = r.episodes.find((e) => e.startAz === "08:16");
  assert.equal(ep.flags.approvedNotFilled, true);
  assert.equal(ep.flags.engine3Flip, true);
  assert.equal(ep.priceLow, 1012);
  assert.equal(r.lessons.status, "PHASE_2_PENDING");
});

test("no lookahead: a session in progress only uses cycles and trades up to now", async () => {
  const root = buildReplayFixture();
  const r = await buildDailyTradeReview({ date: D, now: new Date("2099-03-03T15:20:00Z"), ...deps(root) }); // 08:20 AZ
  assert.equal(r.session.finished, false);
  assert.equal(r.coverage.lastCycleAz, `${D} 08:19:05`);
  assert.equal(r.engine3Flips.flips.length, 1);
  assert.ok(r.approvals.every((a) => a.startAz !== "08:46"));
  // Trade closed after "now": counted as opened in session, its exits are journal facts already recorded.
  assert.equal(r.tradesTaken.length, 1);
});

test("missing doctor and missing snapshot become data-gap episodes, not errors", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e28-dtr-gap-"));
  const dir = path.join(root, "replay", "es", D);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "0800.json"), JSON.stringify({ azTime: `${D} 08:00:00`, strategies: {} }));
  fs.writeFileSync(path.join(dir, "0803.json"), "{ broken");
  const r = await buildDailyTradeReview({ date: D, now: new Date("2099-03-04T00:00:00Z"), ...deps(root, []) });
  assert.equal(r.coverage.cyclesMissingDoctor, 2);
  assert.deepEqual(r.episodes.map((e) => e.missingReason), ["PIPELINE_DOCTOR_MISSING", "SNAPSHOT_UNREADABLE"]);
  assert.equal(r.summary.approvals, 0);
});

test("weekend date returns an empty review", async () => {
  const root = buildReplayFixture();
  const r = await buildDailyTradeReview({ date: "2099-03-07", now: new Date("2099-03-09T00:00:00Z"), ...deps(root, []) });
  assert.equal(r.session.tradingDay, false);
  assert.equal(r.coverage.cyclesRead, 0);
});

/* ---------- route ---------- */

async function withServer(router, fn) {
  const app = express();
  app.use("/api/v1", router);
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    return await fn(`http://127.0.0.1:${srv.address().port}/api/v1/daily-trade-review`);
  } finally {
    srv.close();
  }
}

test("route: validates date, defaults to last finished session, caches only finished closed days", async () => {
  const root = buildReplayFixture();
  let reads = 0;
  const d = deps(root);
  const counting = { ...d, readReplaySnapshot: async (...a) => { reads += 1; return d.readReplaySnapshot(...a); } };
  let now = new Date("2099-03-04T00:00:00Z");
  const router = makeDailyTradeReviewRouter({ deps: counting, now: () => now });
  await withServer(router, async (url) => {
    assert.equal((await fetch(`${url}?date=bad`)).status, 400);
    assert.equal((await fetch(`${url}?date=2199-01-01`)).status, 400);

    const def = await (await fetch(url)).json();
    assert.equal(def.date, D);
    assert.equal(def.defaultDate, D);
    assert.equal(def.cached, false);
    const before = reads;
    const again = await (await fetch(`${url}?date=${D}`)).json();
    assert.equal(again.cached, true);
    assert.equal(reads, before);
    assert.equal(again.summary.totalPoints, 194);

    now = new Date("2099-03-04T16:00:00Z"); // Wed session in progress: never cached
    const live1 = await (await fetch(`${url}?date=2099-03-04`)).json();
    const live2 = await (await fetch(`${url}?date=2099-03-04`)).json();
    assert.equal(live1.cached, false);
    assert.equal(live2.cached, false);
  });
});

test("route never writes: replay and journal fixtures are unchanged after a request", async () => {
  const root = buildReplayFixture();
  const listing = () => fs.readdirSync(path.join(root, "replay", "es", D)).sort().join(",");
  const before = listing();
  const router = makeDailyTradeReviewRouter({ deps: deps(root), now: () => new Date("2099-03-04T00:00:00Z") });
  await withServer(router, async (url) => {
    assert.equal((await fetch(`${url}?date=${D}`)).status, 200);
  });
  assert.equal(listing(), before);
});
