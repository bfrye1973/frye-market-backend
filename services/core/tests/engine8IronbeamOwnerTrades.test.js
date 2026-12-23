// Owner "Today's trades" (#921): read-only fills -> FIFO round trips. Synthetic fills and a
// mocked client only; never calls Ironbeam.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import express from "express";
import { tradingDay, buildOwnerTrades, contractOf, closedByFromType, orderTypeName } from "../logic/trading/ironbeam/ownerTrades.js";
import { ownerFills, _resetOwnerTicketMemory } from "../logic/trading/ironbeam/ownerOrders.js";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "owner-trades-"));
const AZ = (s) => Date.parse(`${s}-07:00`); // Arizona wall time -> ms
const NOW = AZ("2099-03-04T12:00:00"); // a Wednesday
const SYM = "XCME:MES.H99";
const fill = (id, side, qty, price, at, orderId, extra = {}) => ({ fillId: id, side, fillQuantity: qty, fillPrice: price, timeOrderEvent: AZ(at), orderId, exchSym: SYM, ...extra });

// Synthetic day: LONG 1 stopped out; SHORT 2 -> one at target, one closed at market; LONG 1 still open.
const LIVE_FILLS = [
  fill("f1", "BUY", 1, 1000, "2099-03-04T07:00:00", "E1"),
  fill("f2", "SELL", 1, 996.5, "2099-03-04T07:20:00", "E1-SL"),
  fill("f3", "SELL", 2, 1010, "2099-03-04T08:00:00", "E2"),
  fill("f4", "BUY", 1, 1004, "2099-03-04T08:30:00", "E2-TP"),
  fill("f5", "BUY", 1, 1012.25, "2099-03-04T09:00:00", "X1"),
  fill("f6", "BUY", 1, 1001, "2099-03-04T10:00:00", "E3"),
];
const ORDERS = [
  { orderId: "E1", orderType: "2", childOrders: [{ orderId: "E1-SL", orderType: "3" }] },
  { orderId: "E2", orderType: "LIMIT", childOrders: [{ orderId: "E2-SL", orderType: "STOP" }, { orderId: "E2-TP", orderType: "LIMIT" }] },
  { orderId: "X1", orderType: "1" },
  { orderId: "E3", orderType: "1" },
];

function mockClient({ fills = LIVE_FILLS, orders = ORDERS, fillsFail = null, ordersFail = null, throwOn = null } = {}) {
  const calls = [];
  const c = {
    async getFills() { calls.push("getFills"); if (throwOn === "fills") throw new Error("boom"); return fillsFail ? { ok: false, error: fillsFail } : { ok: true, fills }; },
    async getOrders(s) { calls.push(`getOrders:${s}`); return ordersFail ? { ok: false, error: ordersFail } : { ok: true, orders }; },
  };
  // Anything that could place, change or cancel an order fails the test.
  for (const m of ["placeEntryWithStop", "placeMarketBracket", "placeFlattenOrder", "placeProtectiveStop", "moveStop", "moveLimit", "cancelOrder"]) c[m] = () => { throw new Error(`WRITE_CALLED:${m}`); };
  return { c, calls };
}
function writeRecorded(acc, fills) {
  const dir = path.join(TMP, "ironbeam");
  fs.mkdirSync(dir, { recursive: true });
  const obj = {};
  for (const f of fills) obj[`id:${f.fillId}`] = { ...f, recordedAt: "x" };
  fs.writeFileSync(path.join(dir, `${acc.toLowerCase()}-fills.json`), JSON.stringify({ fills: obj }));
}
const ENV = { ENGINE8_PAPER_DATA_DIR: TMP };
beforeEach(() => { _resetOwnerTicketMemory(); fs.rmSync(path.join(TMP, "ironbeam"), { recursive: true, force: true }); });

test("trading day: 16:00 AZ prior day -> 15:00 AZ; break shows the session that just ended; weekend shows Friday", () => {
  assert.deepEqual([tradingDay(NOW).startAz, tradingDay(NOW).endAz], ["2099-03-03T16:00:00-07:00", "2099-03-04T15:00:00-07:00"]);
  assert.equal(tradingDay(AZ("2099-03-04T15:30:00")).startAz, "2099-03-03T16:00:00-07:00");
  assert.equal(tradingDay(AZ("2099-03-04T16:00:00")).startAz, "2099-03-04T16:00:00-07:00");
  assert.equal(tradingDay(AZ("2099-03-07T11:00:00")).startAz, "2099-03-05T16:00:00-07:00"); // Saturday
  assert.equal(tradingDay(AZ("2099-03-08T10:00:00")).endAz, "2099-03-06T15:00:00-07:00"); // Sunday before open
  assert.equal(tradingDay(AZ("2099-03-08T16:05:00")).startAz, "2099-03-08T16:00:00-07:00"); // Sunday open
});

test("labels: order types and how-closed mapping", () => {
  assert.equal(contractOf(SYM), "MESH99");
  assert.deepEqual(["1", "2", "3", "4", "STOP", "x"].map(orderTypeName), ["MARKET", "LIMIT", "STOP", "STOP_LIMIT", "STOP", null]);
  assert.deepEqual(["STOP", "STOP_LIMIT", "LIMIT", "MARKET", null].map(closedByFromType), ["STOP", "STOP", "TARGET", "MANUAL_CLOSE", "OTHER"]);
});

test("FIFO round trips, how each closed, $5/pt P/L, open remainder, summary", () => {
  const r = buildOwnerTrades({ liveFills: LIVE_FILLS, orders: ORDERS.flatMap((o) => [o, ...(o.childOrders || [])]), nowMs: NOW });
  const t = r.trades.map((x) => [x.side, x.qty, x.entryPrice, x.exitPrice, x.closedBy, x.points, x.pnlUsd, x.result]);
  assert.deepEqual(t, [
    ["LONG", 1, 1000, 996.5, "STOP", -3.5, -17.5, "LOSS"],
    ["SHORT", 1, 1010, 1004, "TARGET", 6, 30, "WIN"],
    ["SHORT", 1, 1010, 1012.25, "MANUAL_CLOSE", -2.25, -11.25, "LOSS"],
    ["LONG", 1, 1001, null, null, null, null, "OPEN"],
  ]);
  assert.deepEqual(r.summary, { trades: 3, wins: 1, losses: 2, flat: 0, netPoints: 0.25, netUsd: 1.25, openQty: 1, beforeFees: true });
  assert.deepEqual(r.fills.map((f) => f.role), ["ENTRY", "STOP", "ENTRY", "TARGET", "MANUAL_CLOSE", "ENTRY"]);
  assert.equal(r.trades[0].entryTimeAz, "2099-03-04T07:00:00-07:00");
  assert.equal(r.fills[0].contract, "MESH99");
});

test("a 3-lot stopped out by one fill is one row of 3; partial exits split FIFO across entries", () => {
  const fills = [
    fill("a", "SELL", 3, 1000, "2099-03-04T07:00:00", "S"),
    fill("b", "BUY", 3, 1002, "2099-03-04T07:10:00", "S-SL"),
    fill("c", "BUY", 1, 990, "2099-03-04T08:00:00", "L1"),
    fill("d", "BUY", 1, 992, "2099-03-04T08:01:00", "L2"),
    fill("e", "SELL", 2, 995, "2099-03-04T08:30:00", "TP"),
  ];
  const r = buildOwnerTrades({ liveFills: fills, orders: [{ orderId: "S-SL", orderType: "3" }, { orderId: "TP", orderType: "2", parentOrderId: "L1" }], nowMs: NOW });
  assert.deepEqual(r.trades.map((x) => [x.side, x.qty, x.entryPrice, x.exitPrice, x.closedBy, x.pnlUsd]), [
    ["SHORT", 3, 1000, 1002, "STOP", -30],
    ["LONG", 1, 990, 995, "TARGET", 25],
    ["LONG", 1, 992, 995, "TARGET", 15],
  ]);
  assert.equal(r.summary.netUsd, 10);
});

test("a fill through flat flips: closes the old side and opens the rest", () => {
  const fills = [fill("a", "BUY", 1, 1000, "2099-03-04T07:00:00", "A"), fill("b", "SELL", 3, 1001, "2099-03-04T07:05:00", "B")];
  const r = buildOwnerTrades({ liveFills: fills, nowMs: NOW });
  assert.deepEqual(r.trades.map((x) => [x.side, x.qty, x.closedBy, x.open]), [["LONG", 1, "OTHER", false], ["SHORT", 2, null, true]]);
});

test("merge: recorded + live de-duplicated by fillKey; other days and bad rows left out", () => {
  const recorded = { "id:f1": { ...LIVE_FILLS[0] }, "id:old": fill("old", "BUY", 1, 900, "2099-03-03T14:00:00", "OLD"), "id:nt": { fillId: "nt", side: "BUY", fillQuantity: 1, fillPrice: 1 } };
  const r = buildOwnerTrades({ liveFills: [LIVE_FILLS[0], { side: "BUY", fillQuantity: 0, fillPrice: 5, timeOrderEvent: AZ("2099-03-04T07:00:00") }], recordedFills: recorded, nowMs: NOW });
  assert.equal(r.fills.length, 1);
  assert.ok(r.warnings.includes("RECORDED_FILLS_WITHOUT_TIME_SKIPPED:1"));
  assert.ok(r.warnings.includes("UNREADABLE_FILLS_SKIPPED:1"));
});

test("ownerFills: Ironbeam + recorded merged; read-only calls only (getFills, getOrders ANY)", async () => {
  writeRecorded("LIVE", [LIVE_FILLS[0], fill("r9", "SELL", 1, 1003, "2099-03-04T05:00:00", "R9")]);
  const m = mockClient();
  const r = await ownerFills({ account: "live", env: ENV, clientImpl: m.c, nowMs: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.source, "IRONBEAM+RECORDED");
  assert.equal(r.account, "LIVE");
  assert.equal(r.fills.length, 7); // 6 live + 1 recorded-only (f1 not twice)
  assert.deepEqual(m.calls, ["getFills", "getOrders:ANY"]);
  assert.equal(r.fills[0].fromIronbeamNow, false);
});

test("ownerFills: Ironbeam unreachable or throwing -> RECORDED_ONLY with a reason, never throws", async () => {
  writeRecorded("DEMO", LIVE_FILLS.slice(0, 2));
  const a = await ownerFills({ account: "DEMO", env: ENV, clientImpl: mockClient({ fillsFail: "IRONBEAM_TIMEOUT" }).c, nowMs: NOW });
  assert.deepEqual([a.ok, a.source, a.reason, a.summary.trades, a.trades[0].closedBy], [true, "RECORDED_ONLY", "IRONBEAM_TIMEOUT", 1, "OTHER"]);
  const b = await ownerFills({ account: "DEMO", env: ENV, clientImpl: mockClient({ throwOn: "fills" }).c, nowMs: NOW });
  assert.deepEqual([b.ok, b.source, b.reason], [true, "RECORDED_ONLY", "IRONBEAM_READ_EXCEPTION"]);
  const c = await ownerFills({ account: "DEMO", env: ENV, clientImpl: mockClient({ ordersFail: "IRONBEAM_TIMEOUT" }).c, nowMs: NOW });
  assert.equal(c.source, "IRONBEAM+RECORDED");
  assert.ok(c.warnings.some((w) => w.startsWith("ORDER_TYPES_UNAVAILABLE")));
  assert.equal((await ownerFills({ account: "X", env: ENV, clientImpl: mockClient().c })).error, "ACCOUNT_MUST_BE_DEMO_OR_LIVE");
});

test("ownerFills: no Ironbeam login configured -> RECORDED_ONLY (no network)", async () => {
  const r = await ownerFills({ account: "LIVE", env: ENV, fetchImpl: async () => { throw new Error("network must not be used"); }, nowMs: NOW });
  assert.deepEqual([r.ok, r.source, r.reason], [true, "RECORDED_ONLY", "IRONBEAM_ACCOUNT_ID_MISSING"]);
});

test("route GET /fills: owner key required; GET only (no new POST); answers RECORDED_ONLY without a login", async () => {
  const saved = { ...process.env };
  for (const k of Object.keys(process.env)) if (k.startsWith("IRONBEAM_") || k === "OWNER_ORDER_KEY") delete process.env[k];
  process.env.OWNER_ORDER_KEY = "synthetic-key-0001";
  process.env.ENGINE8_PAPER_DATA_DIR = TMP;
  try {
    const { default: router } = await import("../routes/ironbeamOwnerOrders.js");
    const posts = router.stack.filter((l) => l.route?.methods?.post).map((l) => l.route.path);
    assert.ok(!posts.includes("/fills"));
    assert.ok(router.stack.some((l) => l.route?.path === "/fills" && l.route.methods.get));
    const app = express(); app.use("/o", router);
    const srv = http.createServer(app); await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${srv.address().port}/o/fills`;
    try {
      assert.equal((await fetch(`${base}?account=LIVE`)).status, 401);
      const res = await fetch(`${base}?account=LIVE`, { headers: { "X-Owner-Order-Key": "synthetic-key-0001" } });
      const j = await res.json();
      assert.equal(res.status, 200);
      assert.deepEqual([j.ok, j.source, Array.isArray(j.trades), typeof j.summary.netUsd], [true, "RECORDED_ONLY", true, "number"]);
      assert.equal(res.headers.get("cache-control"), "no-store");
    } finally { srv.close(); }
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

test("Ironbeam fill SHAPE (field names as Ironbeam returns them; values synthetic): nanosecond timeOrderEvent + ISO fillDate is kept", async () => {
  const { buildOwnerTrades, fillTimeMs, epochToMs } = await import("../logic/trading/ironbeam/ownerTrades.js");
  const ms = Date.parse("2099-03-04T15:35:45.356Z");
  const shape = { orderId: "SYN-ORDER-1", strategyId: 0, accountId: "ACCT", exchSym: "XCME:MES.H27", status: "FILLED", side: "SELL",
    quantity: 1, price: 1000, fillQuantity: 1, fillTotalQuantity: 1, fillPrice: 1005, avgFillPrice: 1005,
    fillDate: "2099-03-04T15:35:45.356+00:00", timeOrderEvent: ms * 1e6 + 477800, orderUpdateId: "SYN-UPDATE-1" };
  assert.equal(fillTimeMs(shape), ms);
  assert.equal(fillTimeMs({ timeOrderEvent: ms * 1e6 + 477800 }), ms); // nanoseconds alone
  assert.equal(epochToMs(Math.floor(ms / 1000)), Math.floor(ms / 1000) * 1000); // seconds
  assert.equal(epochToMs(ms * 1000 + 477), ms); // microseconds
  const out = buildOwnerTrades({ liveFills: [shape], nowMs: Date.parse("2099-03-04T16:30:00Z") });
  assert.equal(out.fills.length, 1);
  assert.equal(out.fills[0].price, 1005); // the fill price, not the order's 1000
  assert.equal(out.fills[0].contract, "MESH27");
  assert.deepEqual(out.warnings, []);
});

test("a live fill whose time lands outside today is reported, never dropped silently", async () => {
  const { buildOwnerTrades } = await import("../logic/trading/ironbeam/ownerTrades.js");
  const odd = { orderId: "o1", exchSym: "XCME:MES.H27", side: "BUY", fillQuantity: 1, fillPrice: 1000, fillDate: "2099-02-01T15:00:00Z" };
  const out = buildOwnerTrades({ liveFills: [odd], nowMs: Date.parse("2099-03-04T16:30:00Z") });
  assert.equal(out.fills.length, 0);
  assert.ok(out.warnings.includes("IRONBEAM_FILLS_OUTSIDE_TODAY:1"));
});

test("Dec 23: last night's stop-out + this morning's new short are NOT one fake LONG; Today matches the Journal", () => {
  // Yesterday 13:15 short 2 (two 1-lot fills), stopped out 00:17 today (session starts 16:00 yesterday), new short 2 at 07:54.
  const recorded = {
    a: fill("a", "SELL", 1, 1070, "2099-03-03T13:15:00", "S1"),
    b: fill("b", "SELL", 1, 1069.5, "2099-03-03T13:15:05", "S2"),
    c: fill("c", "BUY", 2, 1081, "2099-03-04T00:17:00", "SL"),
  };
  const live = [fill("c", "BUY", 2, 1081, "2099-03-04T00:17:00", "SL"), fill("d", "SELL", 1, 1102.25, "2099-03-04T07:54:00", "N1"), fill("e", "SELL", 1, 1102.5, "2099-03-04T07:54:01", "N2")];
  const out = buildOwnerTrades({ liveFills: live, recordedFills: recorded, nowMs: AZ("2099-03-04T07:56:00") });
  const closed = out.trades.filter((t) => !t.open);
  assert.deepEqual(closed.map((t) => [t.side, t.entryPrice, t.exitPrice]), [["SHORT", 1070, 1081], ["SHORT", 1069.5, 1081]]);
  assert.equal(out.summary.netUsd, -112.5);
  assert.equal(out.summary.openQty, 2);
  assert.ok(out.trades.filter((t) => t.open).every((t) => t.side === "SHORT"));
  assert.equal(out.trades.some((t) => t.side === "LONG"), false);
  // Today's fills only (yesterday's entries are not listed as today's fills).
  assert.deepEqual(out.fills.map((f) => f.price), [1081, 1102.25, 1102.5]);
  assert.equal(out.fills.some((f) => "timeMs" in f), false);
});

test("Dec 23: a trade opened AND closed yesterday is not in Today", () => {
  const recorded = { a: fill("a", "SELL", 1, 1070, "2099-03-03T09:00:00", "S1"), b: fill("b", "BUY", 1, 1060, "2099-03-03T10:00:00", "T1") };
  const out = buildOwnerTrades({ liveFills: [], recordedFills: recorded, nowMs: AZ("2099-03-04T07:56:00") });
  assert.equal(out.trades.length, 0);
  assert.equal(out.summary.trades, 0);
});

test("Dec 23 review: exit fill from Ironbeam with no time still counts today; open lot from before today warns", () => {
  const recorded = { a: fill("a", "SELL", 1, 1070, "2099-03-03T13:15:00", "S1"), z: fill("z", "SELL", 1, 1050, "2099-03-01T09:00:00", "OLD") };
  const live = [{ fillId: "x", side: "BUY", fillQuantity: 1, fillPrice: 1060, orderId: "T1", exchSym: SYM }];
  const out = buildOwnerTrades({ liveFills: live, recordedFills: recorded, nowMs: AZ("2099-03-04T07:56:00") });
  // FIFO: the old lot (1050) closes first at 1060 -> shown, since the exit is today's (no time, live).
  assert.equal(out.trades.filter((t) => !t.open).length, 1);
  assert.ok(out.warnings.some((w) => w.startsWith("OPEN_FROM_BEFORE_TODAY:1")));
  assert.equal(out.trades.some((t) => "_entryMs" in t || "_exitLiveNoTime" in t), false);
});
