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
  zoneCheck,
  NEAR_ZONE_PCT_OF_WIDTH,
} from "../logic/dailyTradeReview/buildDailyTradeReview.js";
import { ZONE_BUFFER_PCT_OF_WIDTH, zoneBufferPoints } from "../logic/engine3/v7/zoneBuffer.js";
import { makeDailyTradeReviewRouter } from "../routes/dailyTradeReview.js";

const S1 = "intraday_scalp@10m";

// Owner §8 buffer for a zone width, from the shared constant (never typed here).
// Widths used below are wide enough that pct x width is above the 2-pt minimum.
const r2 = (v) => Math.round(v * 100) / 100;
const band8 = (width) => r2(zoneBufferPoints(width));

/* ---------- synthetic fixture builders ---------- */

function doctor({ dir = "NEUTRAL", e4 = null, allow = false, e8 = null, zone = "OBSERVING_ZONE_REACTION", price = 1000, planId = null, tradeId = null }) {
  const stages = [
    { engine: "engine26A", state: "PASS_CONTEXT", status: zone, direction: dir, zoneId: "Z-SYN", currentPrice: price },
    { engine: "engine3", state: dir === "NEUTRAL" ? "REACTION_WAITING" : "REACTION_CONFIRMED", direction: dir, quality: "GOOD" },
  ];
  let first = dir === "NEUTRAL" ? "engine3" : "engine4";
  let root = dir === "NEUTRAL" ? "ENGINE3_STRATEGY1_NOT_QUALIFIED" : "ENGINE4_PARTICIPATION_NOT_CONFIRMED";
  if (e4) stages.push({ engine: "engine4", state: e4, participationState: e4 === "PASS" ? "PARTICIPATION_CONFIRMED" : "WAITING", direction: dir });
  if (allow) {
    stages.push({ engine: "engine6", state: "PASS", decision: "FAST_INTRADAY_PAPER_ALLOW", direction: dir, allowed: true });
    stages.push({ engine: "engine9", state: "PASS", status: "OFFICIAL_PLAN_READY", direction: dir, planId });
    if (e8 === "BLOCKED") {
      stages.push({ engine: "engine8", state: "BLOCKED", status: "DUPLICATE_ORDER_BLOCKED", direction: dir, blockers: ["OPEN_TRADE_ALREADY_EXISTS_FOR_STRATEGY"] });
      first = "engine8";
      root = "ENGINE8_NOT_EXECUTABLE";
    } else {
      stages.push({ engine: "engine8", state: "PASS", status: "READY_TO_CREATE_PAPER_ORDER", direction: dir, blockers: [], orderCreated: Boolean(tradeId), tradeId });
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
      [S1]: {
        padding: "x".repeat(5000),
        // Decoy zone bounds under another key; the real ones are in engine26LocationCandidate.
        engine26TradePlanPreview: { entryZoneLow: 1, entryZoneHigh: 2 },
        engine26LocationCandidate:
          cycle.zoneLo === null
            ? { status: "LOCATION_DETECTED" }
            : { status: cycle.zone, zoneId: "Z-SYN", entryZoneLow: cycle.zoneLo ?? 990, entryZoneHigh: cycle.zoneHi ?? 1030, location: { lo: -1, hi: -1 } },
        engine28APipelineDoctor: doctor(cycle),
      },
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
    openingPlan: { officialStopPrice: 955, planId: "E9P-SYN-1" },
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

// Synthetic zone in every cycle unless overridden: 990-1030 (width 40, approach band 6).
// Session for Tue 2099-03-03 (CST): 2099-03-02 15:00 AZ -> 2099-03-03 15:00 AZ.
const D = "2099-03-03";
const PRIOR = "2099-03-02";
function buildReplayFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e28-dtr-"));
  writeReplay(root, PRIOR, "1400", { dir: "SHORT", e4: "PASS", allow: true }); // before session: ignored
  writeReplay(root, PRIOR, "1530", { dir: "LONG", e4: "PASS", allow: true }); // maintenance hour: skipped
  writeReplay(root, PRIOR, "1601", { dir: "NEUTRAL" });
  writeReplay(root, PRIOR, "1957", { dir: "LONG", e4: "WAITING", price: 1001 });
  writeReplay(root, PRIOR, "2001", { dir: "LONG", e4: "PASS", allow: true, price: 1002, planId: "E9P-SYN-1" }); // filled -> TRD-SYN-1 (plan id)
  writeReplay(root, PRIOR, "2004", { dir: "LONG", e4: "WAITING", price: 1003 });
  writeReplay(root, D, "0807", { dir: "LONG", e4: "WAITING", price: 1040 });
  writeReplay(root, D, "0810", { dir: "LONG", e4: "WAITING", price: 1038 });
  writeReplay(root, D, "0813", { dir: "NEUTRAL", price: 1036 });
  writeReplay(root, D, "0816", { dir: "SHORT", e4: "PASS", allow: true, e8: "BLOCKED", zone: "INSIDE_LOCATION", price: 1012 }); // flip + refused
  // Same SHORT approval, different timeline episode (Engine 8 ready, no fill), zone missing.
  writeReplay(root, D, "0819", { dir: "SHORT", e4: "PASS", allow: true, zone: null, zoneLo: null, price: 1018 });
  writeReplay(root, D, "0822", { dir: "SHORT", e4: "WAITING", zone: "INSIDE_LOCATION", price: 1020 });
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

test("review: taken trade, approvals by Engine 6 run, exact fill match, refusal, flips, zone, summary", async () => {
  const root = buildReplayFixture();
  const notExecuted = [
    // Same refusal as the 08:16 SHORT approval: attached to it, not listed twice.
    { tradeId: "MISSED-SYN-0816", direction: "SHORT", status: "CLOSED", approvalTime: "2099-03-03T15:16:30Z", failedEngine: "ENGINE8_EXECUTION_ERROR", entryPrice: 1012, contracts: 3, realizedPoints: 30, realizedDollars: 150, legs: [] },
    { tradeId: "MISSED-SYN-OTHER", direction: "LONG", status: "CLOSED", approvalTime: "2099-03-03T19:00:00Z", failedEngine: "ENGINE8_EXECUTION_ERROR", entryPrice: 1050, contracts: 3, realizedPoints: 9, realizedDollars: 45, legs: [] },
    { tradeId: "MISSED-SYN-OLD", direction: "LONG", status: "CLOSED", approvalTime: "2099-03-01T16:00:00Z", failedEngine: "X" },
  ];
  const r = await buildDailyTradeReview({ date: D, now: new Date("2099-03-04T00:00:00Z"), ...deps(root, [syntheticTrade()], notExecuted) });

  assert.equal(r.session.finished, true);
  assert.equal(r.coverage.skippedClosedMarket, 1);
  assert.equal(r.coverage.cyclesRead, 13);
  assert.equal(r.tradesTaken.length, 1);
  assert.equal(r.tradesTaken[0].sessionStatus, "CLOSED");

  assert.deepEqual(r.approvals.map((a) => [a.startAz, a.endAz, a.direction, a.outcome, a.fillMatch]), [
    ["20:01", "20:01", "LONG", "FILLED", "ENGINE9_PLAN_ID"],
    ["08:16", "08:19", "SHORT", "NOT_FILLED", null],
    ["08:46", "08:46", "LONG", "NOT_FILLED", null],
  ]);
  const refused = r.approvals[1];
  assert.equal(refused.cycles, 2);
  assert.equal(refused.refusedBy, "engine8");
  assert.deepEqual(refused.engine8Blockers, ["OPEN_TRADE_ALREADY_EXISTS_FOR_STRATEGY"]);
  assert.equal(refused.openTradeAtApproval.tradeId, "TRD-SYN-1");
  assert.equal(refused.zone, "IN_ZONE"); // price test at the approval cycles; one cycle had no zone bounds
  assert.equal(refused.zoneUnknownCycles, 1);
  assert.deepEqual(refused.engine26AStatuses, ["INSIDE_LOCATION"]);
  // Engine 26A status said OBSERVING_ZONE_REACTION, but price 1002 is inside 990-1030.
  assert.equal(r.approvals[0].zone, "IN_ZONE");
  assert.deepEqual(r.approvals[0].engine26AStatuses, ["OBSERVING_ZONE_REACTION"]);
  assert.equal(refused.trackedTradeId, "MISSED-SYN-0816");
  assert.equal(r.approvals[2].zone, "OUT_OF_ZONE");
  assert.equal(r.approvals[2].outOfZone, true);
  assert.deepEqual(
    [r.approvals[2].zoneCheck.side, r.approvals[2].zoneCheck.distancePoints, r.approvals[2].zoneCheck.band],
    ["ABOVE", 24, band8(1030 - 990)]
  );
  assert.equal(r.approvals[0].tradeId, "TRD-SYN-1");
  assert.equal(r.approvals[0].openTradeAtApproval, null);

  assert.deepEqual(r.trackedNotExecuted.map((t) => [t.tradeId, t.matchedApprovalId]), [
    ["MISSED-SYN-0816", "AP-02"],
    ["MISSED-SYN-OTHER", null],
  ]);

  assert.deepEqual(r.engine3Flips.flips.map((f) => [f.fromLastAz, f.toAz, f.from, f.to]), [
    ["08:10", "08:16", "LONG", "SHORT"],
    ["08:22", "08:31", "SHORT", "LONG"],
  ]);
  assert.deepEqual(r.engine3Flips.windows.map((w) => [w.startAz, w.endAz, w.flips]), [["08:10", "08:31", 2]]);

  assert.deepEqual(
    { ...r.summary },
    { trades: 1, closedTrades: 1, wins: 1, losses: 0, carriedTrades: 0, openTrades: 0, actualPoints: 69, totalPoints: 194, dollars: 970, approvals: 3, approvalsNotFilled: 2, outOfZoneApprovals: 1, nearZoneApprovals: 0, zoneUnknownApprovals: 0, engine3Flips: 2, trackedNotExecuted: 2 }
  );
  // The 08:16 approval spans two timeline episodes; both carry its flags.
  const eps = r.episodes.filter((e) => e.approvalId === "AP-02");
  assert.deepEqual(eps.map((e) => e.startAz), ["08:16", "08:19"]);
  assert.ok(eps.every((e) => e.flags.approvedNotFilled));
  assert.equal(eps[0].flags.engine3Flip, true);
  assert.equal(r.lessons.status, "PHASE_2_PENDING");
});

function cyc(iso, extra = {}) {
  return { ok: true, timeUtc: iso, azTime: iso, price: 1000, e3Direction: "LONG", e4State: "PARTICIPATION_CONFIRMED", e6Allowed: true, e6Direction: "LONG", e6Decision: "FAST_INTRADAY_PAPER_ALLOW", firstFailingEngine: null, e8State: "PASS", e8Blockers: [], zoneStatus: "INSIDE_LOCATION", zoneLow: 990, zoneHigh: 1030, ...extra };
}

test("blocked approval is never matched to a fill by time; exact Engine 8 tradeId wins over time", async () => {
  const blocked = cyc("2099-03-03T16:00:00.000Z", { e8State: "BLOCKED", firstFailingEngine: "engine8", rootCause: "ENGINE8_NOT_EXECUTABLE", e8Blockers: ["X"] });
  const passed = cyc("2099-03-03T18:00:00.000Z", { e8TradeId: "TRD-EXACT", e8OrderCreated: true });
  const near = { ...syntheticTrade(), tradeId: "TRD-NEAR", entry: { time: "2099-03-03T16:03:00.000Z", price: 1000, qty: 3 }, openingPlan: {}, status: "OPEN", summary: {} };
  const exact = { ...syntheticTrade(), tradeId: "TRD-EXACT", entry: { time: "2099-03-03T19:30:00.000Z", price: 1000, qty: 3 }, openingPlan: {}, status: "OPEN", summary: {} };
  const nearer = { ...near, tradeId: "TRD-TIME", entry: { time: "2099-03-03T18:01:00.000Z", price: 1000, qty: 3 } };
  const r = await buildDailyTradeReview({
    date: D,
    now: new Date("2099-03-04T00:00:00Z"),
    replay: { cycles: [blocked, cyc("2099-03-03T17:00:00.000Z", { e6Allowed: false }), passed], skippedClosed: 0 },
    loadTrades: async () => [near, nearer, exact],
  });
  assert.deepEqual(r.approvals.map((a) => [a.outcome, a.tradeId, a.fillMatch]), [
    ["NOT_FILLED", null, null],
    ["FILLED", "TRD-EXACT", "ENGINE8_TRADE_ID"],
  ]);
});

test("zone price test (owner §8): §8 buffer on the approach side only", () => {
  assert.equal(NEAR_ZONE_PCT_OF_WIDTH, ZONE_BUFFER_PCT_OF_WIDTH);
  const z = (price, direction) => zoneCheck({ price, low: 990, high: 1030, direction });
  const B = band8(40); // width 40 -> §8 band
  assert.deepEqual([z(990, "LONG").zone, z(1030, "SHORT").zone, z(1010, "SHORT").zone], ["IN_ZONE", "IN_ZONE", "IN_ZONE"]);
  // LONG band edge inclusive; one tick beyond is out.
  assert.deepEqual([z(1030 + B, "LONG").zone, z(1030 + B, "LONG").distancePoints, z(1030 + B, "LONG").band], ["NEAR_ZONE", B, B]);
  assert.equal(z(1030 + B + 0.25, "LONG").zone, "OUT_OF_ZONE");
  assert.equal(z(986, "LONG").zone, "OUT_OF_ZONE"); // far side for a LONG: the real line
  assert.deepEqual([z(990 - B, "SHORT").zone, z(990 - B, "SHORT").side], ["NEAR_ZONE", "BELOW"]);
  assert.equal(z(990 - B - 0.25, "SHORT").zone, "OUT_OF_ZONE");
  assert.equal(z(1031, "SHORT").zone, "OUT_OF_ZONE"); // far side for a SHORT
  assert.equal(z(1010, "NONE").zone, "UNKNOWN");
  assert.equal(zoneCheck({ price: null, low: 990, high: 1030, direction: "LONG" }).zone, "UNKNOWN");
  assert.equal(zoneCheck({ price: 1000, low: null, high: 1030, direction: "LONG" }).zone, "UNKNOWN");
  // Dec 1 shape (synthetic copy of the owner's numbers): 7325.25-7378.50, §8 band.
  const d = (price, direction) => zoneCheck({ price, low: 7325.25, high: 7378.5, direction });
  assert.deepEqual([d(7352, "LONG").zone, d(7382.75, "LONG").zone, d(7364.25, "SHORT").zone, d(7406.25, "LONG").zone], ["IN_ZONE", "NEAR_ZONE", "IN_ZONE", "OUT_OF_ZONE"]);
  assert.equal(d(7406.25, "LONG").distancePoints, 27.75);
  assert.equal(d(7406.25, "LONG").band, band8(7378.5 - 7325.25));
});

test("approval zone is UNKNOWN without zone bounds; MIXED when cycles disagree; NEAR counts as in zone", async () => {
  const r = await buildDailyTradeReview({
    date: D,
    now: new Date("2099-03-04T00:00:00Z"),
    replay: {
      cycles: [
        cyc("2099-03-03T16:00:00.000Z", { zoneLow: null, zoneHigh: null, e8State: "BLOCKED", firstFailingEngine: "engine8" }),
        cyc("2099-03-03T16:30:00.000Z", { e6Allowed: false }),
        cyc("2099-03-03T17:00:00.000Z", { e6Direction: "SHORT", price: 1000, e8State: "BLOCKED", firstFailingEngine: "engine8" }),
        cyc("2099-03-03T17:03:00.000Z", { e6Direction: "SHORT", price: 1040, e8State: "BLOCKED", firstFailingEngine: "engine8" }),
        cyc("2099-03-03T17:30:00.000Z", { e6Allowed: false }),
        cyc("2099-03-03T18:00:00.000Z", { price: 1034, e8State: "BLOCKED", firstFailingEngine: "engine8" }),
      ],
      skippedClosed: 0,
    },
  });
  assert.deepEqual(r.approvals.map((a) => [a.direction, a.zone, a.outOfZone]), [
    ["LONG", "UNKNOWN", null],
    ["SHORT", "MIXED", null],
    ["LONG", "NEAR_ZONE", false],
  ]);
  assert.equal(r.approvals[1].zoneCheck.distancePoints, 10); // worst cycle shown
  assert.deepEqual([r.summary.outOfZoneApprovals, r.summary.nearZoneApprovals, r.summary.zoneUnknownApprovals], [0, 1, 1]);
});

test("overnight trade: CARRIED with no result on the opening day, full result on the closing day", async () => {
  // Opens Wed 2099-03-04 13:00 AZ, P1 Wed 14:00 AZ, closes Thu 2099-03-05 09:00 AZ.
  const t = {
    ...syntheticTrade(),
    tradeId: "TRD-ON",
    entry: { time: "2099-03-04T20:00:00.000Z", price: 1000, qty: 3 },
    summary: { closeTime: "2099-03-05T16:00:00.000Z" },
    events: [
      { eventType: "BLOCK_1_EXIT", ts: "2099-03-04T21:00:00.000Z", price: 1010, qtyClosed: 1, blockId: "BLOCK_1", exitReason: "TARGET" },
      { eventType: "FINAL_EXIT", ts: "2099-03-05T16:00:00.000Z", price: 990, qtyClosed: 2, blockId: "BLOCK_3", stopReason: "STOP" },
    ],
  };
  const replay = { cycles: [], skippedClosed: 0 };
  const day1 = await buildDailyTradeReview({ date: "2099-03-04", now: new Date("2099-03-06T00:00:00Z"), replay, loadTrades: async () => [t], dollarsPerPointFor: () => 5 });
  const r1 = day1.tradesTaken[0];
  assert.equal(r1.sessionStatus, "CARRIED");
  assert.equal(r1.result, "CARRIED");
  assert.equal(r1.totalPoints, null);
  assert.equal(r1.dollars, null);
  assert.deepEqual(r1.exits.map((x) => x.label), ["P1"]);
  assert.equal(r1.sessionClosedPoints, 10);
  assert.deepEqual([day1.summary.wins, day1.summary.losses, day1.summary.totalPoints, day1.summary.dollars, day1.summary.carriedTrades], [0, 0, 0, 0, 1]);

  const day2 = await buildDailyTradeReview({ date: "2099-03-05", now: new Date("2099-03-06T00:00:00Z"), replay, loadTrades: async () => [t], dollarsPerPointFor: () => 5 });
  const r2 = day2.tradesTaken[0];
  assert.equal(r2.sessionStatus, "CLOSED");
  assert.equal(r2.entry.inSession, false);
  assert.deepEqual(r2.exits.map((x) => x.label), ["P3"]);
  assert.equal(r2.priorSessionExits, 1);
  assert.equal(r2.totalPoints, -10); // +10 - 20
  assert.equal(r2.dollars, -50);
  assert.deepEqual([day2.summary.wins, day2.summary.losses, day2.summary.totalPoints], [0, 1, -10]);
});

test("no lookahead: a session in progress only uses cycles and journal events up to now", async () => {
  const root = buildReplayFixture();
  const r = await buildDailyTradeReview({ date: D, now: new Date("2099-03-03T15:20:00Z"), ...deps(root) }); // 08:20 AZ
  assert.equal(r.session.finished, false);
  assert.equal(r.coverage.lastCycleAz, `${D} 08:19:05`);
  assert.equal(r.engine3Flips.flips.length, 1);
  assert.ok(r.approvals.every((a) => a.startAz !== "08:46"));
  const t = r.tradesTaken[0];
  assert.equal(t.sessionStatus, "OPEN");
  assert.equal(t.exits.length, 0); // exits at 11:51 / 13:58 AZ have not happened yet
  assert.equal(r.summary.totalPoints, 0);
  assert.equal(r.summary.openTrades, 1);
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

test("route: validates date, defaults to last finished session, reads each snapshot once, journal always fresh", async () => {
  const root = buildReplayFixture();
  let reads = 0;
  let trades = [syntheticTrade()];
  const d = deps(root);
  const counting = {
    ...d,
    readReplaySnapshot: async (...a) => {
      reads += 1;
      return d.readReplaySnapshot(...a);
    },
    loadTrades: async () => trades,
  };
  const now = new Date("2099-03-04T00:00:00Z");
  const router = makeDailyTradeReviewRouter({ deps: counting, now: () => now });
  await withServer(router, async (url) => {
    assert.equal((await fetch(`${url}?date=bad`)).status, 400);
    assert.equal((await fetch(`${url}?date=2199-01-01`)).status, 400);

    const def = await (await fetch(url)).json();
    assert.equal(def.date, D);
    assert.equal(def.defaultDate, D);
    assert.equal(def.summary.totalPoints, 194);
    const before = reads;
    assert.ok(before >= 13);

    trades = []; // a later journal change shows up without re-reading Replay
    const again = await (await fetch(`${url}?date=${D}`)).json();
    assert.equal(reads, before);
    assert.equal(again.replayCache.filesRead, 0);
    assert.equal(again.summary.trades, 0);
    assert.equal(again.approvals[0].outcome, "NO_FILL_FOUND");
  });
});

test("route: one Replay walk at a time across dates", async () => {
  const root = buildReplayFixture();
  const d = deps(root);
  let active = 0;
  let maxActive = 0;
  const slow = {
    ...d,
    listReplayTimes: async (x) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 30));
      const out = await d.listReplayTimes(x);
      active -= 1;
      return out;
    },
  };
  const router = makeDailyTradeReviewRouter({ deps: slow, now: () => new Date("2099-03-10T00:00:00Z") });
  await withServer(router, async (url) => {
    const rs = await Promise.all(["2099-03-03", "2099-03-04", "2099-03-05", "2099-03-03"].map((x) => fetch(`${url}?date=${x}`)));
    assert.ok(rs.every((r) => r.status === 200));
  });
  assert.equal(maxActive, 1);
  assert.ok(router._stats.walks <= 4);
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
