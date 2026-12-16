// Ironbeam page (owner Dec 16, 2026): fill recorder alerts/order types/backup, account math,
// deposits, journal of every trade, one dashboard read. Synthetic data only.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { recordIronbeamFills, readRecordedFills, fillAlertText } from "../logic/trading/ironbeam/ironbeamFillRecorder.js";
import { ownerAccount, ownerSetDeposits, readOwnerDeposits, ownerJournal, ownerDashboard, _resetOwnerTicketMemory } from "../logic/trading/ironbeam/ownerOrders.js";
import { buildOwnerJournal } from "../logic/trading/ironbeam/ownerTrades.js";

const mk = () => ({ ENGINE8_PAPER_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "e8-dash-")), OWNER_ORDER_TICKET_ENABLED: "1", IRONBEAM_LIVE_CONFIRMED: "YES",
  IRONBEAM_LIVE_USERNAME: "L", IRONBEAM_LIVE_PASSWORD: "p", IRONBEAM_LIVE_API_KEY: "k" });
beforeEach(() => _resetOwnerTicketMemory());
const az = (s) => new Date(Date.parse(s + "-07:00")).toISOString();
const F = (id, side, q, p, when, orderId, sym = "XCME:MES.H27") => ({ orderId, exchSym: sym, status: "FILLED", side, quantity: q, price: 0, fillQuantity: q, fillPrice: p, fillDate: az(when), timeOrderEvent: Date.parse(az(when)) * 1e6, orderUpdateId: id });

// The owner's real LIVE trades Dec 11-16 (prices/times as recorded; ids made up).
const REAL = [
  F("u1", "BUY", 1, 7052.5, "2026-12-11T01:25:00", "o1"), F("u2", "SELL", 1, 7101, "2026-12-11T07:59:00", "o2"),
  F("u3", "SELL", 1, 7099, "2026-12-11T12:34:00", "z1", "XCME:MES.Z26"), F("u3b", "SELL", 1, 7099, "2026-12-11T12:34:01", "z1b", "XCME:MES.Z26"), F("u4", "SELL", 1, 7096.75, "2026-12-11T12:38:00", "z2", "XCME:MES.Z26"),
  F("u5", "BUY", 3, 7094.5, "2026-12-11T12:47:00", "z3", "XCME:MES.Z26"), F("u6", "SELL", 1, 7091.25, "2026-12-11T12:49:00", "z4", "XCME:MES.Z26"),
  F("u7", "BUY", 1, 7093, "2026-12-11T12:50:00", "z5", "XCME:MES.Z26"), F("u8", "SELL", 1, 7086, "2026-12-11T12:56:00", "z6", "XCME:MES.Z26"),
  F("u9", "SELL", 1, 7076, "2026-12-11T13:06:00", "z7", "XCME:MES.Z26"), F("u10", "SELL", 1, 7086, "2026-12-11T13:39:00", "z8", "XCME:MES.Z26"),
  F("u11", "BUY", 3, 7085.5, "2026-12-11T13:41:00", "z9", "XCME:MES.Z26"),
  F("u12", "SELL", 1, 7099, "2026-12-13T16:00:00", "z10", "XCME:MES.Z26"), F("u13", "BUY", 1, 7105.25, "2026-12-13T16:00:07", "z10-SL", "XCME:MES.Z26"),
  F("u14", "SELL", 2, 7157, "2026-12-13T16:48:41", "h1"), F("u15", "BUY", 2, 7180, "2026-12-13T18:01:00", "h1-SL"),
  F("u16", "BUY", 2, 7015, "2026-12-15T09:41:00", "h2"), F("u17", "SELL", 2, 7005, "2026-12-15T11:20:00", "h2-SL"),
  F("u18", "SELL", 1, 6976, "2026-12-16T08:35:45", "h3"), F("u19", "BUY", 1, 6985.25, "2026-12-16T08:57:11", "h3-SL"),
];
const recorded = Object.fromEntries(REAL.map((f) => [f.orderUpdateId, f]));
const TYPES = { "z10-SL": { type: "STOP", parentOrderId: "z10" }, "h1-SL": { type: "STOP", parentOrderId: "h1" }, "h2-SL": { type: "STOP", parentOrderId: "h2" }, "h3-SL": { type: "STOP", parentOrderId: "h3" }, o2: { type: "MARKET", parentOrderId: null } };

test("journal: the owner's real Dec 11-16 fills -> net -$160.00 before fees, 6 wins, 6 losses", () => {
  const j = buildOwnerJournal({ recordedFills: recorded, orderTypes: TYPES });
  assert.equal(j.summary.netUsd, -160);
  assert.equal(j.summary.wins, 6);
  assert.equal(j.summary.losses, 6);
  assert.equal(j.summary.openQty, 0);
  const big = j.trades.find((t) => t.pnlUsd === -230);
  assert.equal(big.closedBy, "STOP");
  assert.equal(j.trades.find((t) => t.pnlUsd === 242.5).closedBy, "MANUAL_CLOSE");
  assert.ok(j.firstFillAz.startsWith("2026-12-11T01:25"));
});

test("account: today's P/L = value now - start of day - cash added; since start = value - deposits", async () => {
  const env = mk();
  assert.equal((await ownerSetDeposits({ account: "LIVE", total: 10999 }, { env })).ok, true);
  assert.equal(readOwnerDeposits(env, "LIVE").total, 10999);
  assert.equal((await ownerSetDeposits({ account: "LIVE", total: -5 }, { env })).error, "DEPOSITS_TOTAL_INVALID");
  const clientImpl = { getBalance: async (t) => ({ ok: true, balance: t === "START_OF_DAY"
    ? { netLiquidity: 10388.25, totalEquity: 10388.25, cashBalance: 10388.25, openTradeEquity: 0, cashAddedToday: 0 }
    : { netLiquidity: 10342, totalEquity: 10342, cashBalance: 10342, openTradeEquity: 0, cashAddedToday: 0, marginInfo: { marginOW: { initialTotalMargin: 0 } } } }) };
  const a = await ownerAccount({ account: "LIVE", env, clientImpl });
  assert.equal(a.ok, true);
  assert.equal(a.value, 10342);
  assert.equal(a.todayPnl, -46.25);
  assert.equal(a.sinceStart, -657);
  const dep = await ownerAccount({ account: "LIVE", env, clientImpl: { getBalance: async (t) => ({ ok: true, balance: t === "START_OF_DAY" ? { netLiquidity: 1000 } : { netLiquidity: 11000, cashAddedToday: 9999 } }) } });
  assert.equal(dep.todayPnl, 1); // a deposit is not profit
  assert.equal((await ownerAccount({ account: "LIVE", env, clientImpl: { getBalance: async () => ({ ok: false, error: "X" }) } })).ok, false);
});

test("fill recorder: alert per NEW LIVE fill (stop vs target), saves order types, keeps a dated backup", async () => {
  const env = mk();
  const sent = [];
  const send = async (m) => { sent.push(m); return { ok: true }; };
  let shown = [REAL[18]];
  const orders = [{ orderId: "h3", orderType: "LIMIT", status: "FILLED" }, { orderId: "h3-SL", orderType: "STOP", parentOrderId: "h3", status: "FILLED" }];
  const clientFor = () => ({ getFills: async () => ({ ok: true, fills: shown }), getOrders: async () => ({ ok: true, orders }) });
  const t0 = Date.parse("2026-12-16T15:36:00Z");
  await recordIronbeamFills({ env, clientFor, nowMs: t0, send });
  shown = [REAL[18], REAL[19]];
  await recordIronbeamFills({ env, clientFor, nowMs: t0 + 3 * 60_000, send });
  assert.deepEqual(sent.map((m) => m.title), ["Ironbeam LIVE: FILLED", "Ironbeam LIVE: STOPPED OUT"]);
  assert.equal(sent[1].message, "BUY 1 MESH27 @ 6985.25");
  assert.equal(readRecordedFills(env, "LIVE").orderTypes["h3-SL"].type, "STOP");
  const dir = path.join(env.ENGINE8_PAPER_DATA_DIR, "ironbeam");
  assert.ok(fs.readdirSync(dir).some((f) => f === "live-fills.backup-2026-12-16.json"));
  await recordIronbeamFills({ env, clientFor, nowMs: t0 + 6 * 60_000, send });
  assert.equal(sent.length, 2); // no repeat alerts
  assert.equal(fillAlertText({ side: "BUY", fillQuantity: 2, fillPrice: 7180, exchSym: "XCME:MES.H27", orderId: "x" }, { x: { type: "LIMIT", parentOrderId: "p" } }).title, "Ironbeam LIVE: TARGET HIT");
});

test("journal route reads the recorded fills; dashboard combines every part and never throws", async () => {
  const env = mk();
  const dir = path.join(env.ENGINE8_PAPER_DATA_DIR, "ironbeam");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "live-fills.json"), JSON.stringify({ fills: recorded, orderTypes: TYPES }));
  const j = await ownerJournal({ account: "LIVE", env });
  assert.equal(j.ok, true);
  assert.equal(j.summary.netUsd, -160);
  const fetchImpl = async () => ({ ok: false, status: 503, text: async () => "" }); // Ironbeam down
  const d = await ownerDashboard({ account: "LIVE", env, fetchImpl });
  assert.equal(d.ok, true);
  assert.equal(d.journal.summary.netUsd, -160);
  assert.equal(d.status.ok, false);
  assert.equal(d.accountInfo.ok, false);
});
