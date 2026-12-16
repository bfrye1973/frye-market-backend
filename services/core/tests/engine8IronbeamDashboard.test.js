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

// Synthetic trades (made-up 2099 dates and prices; never real account data — public repo).
const SYN = [
  F("s1", "BUY", 1, 1000, "2099-03-02T07:00:00", "a1"), F("s2", "SELL", 1, 1020, "2099-03-02T08:00:00", "a2"),
  F("s3", "SELL", 2, 1050, "2099-03-03T09:00:00", "b1"), F("s4", "BUY", 2, 1060, "2099-03-03T09:30:00", "b1-SL"),
  F("s5", "SELL", 1, 1100, "2099-03-03T10:00:00", "c1", "XCME:MES.M99"), F("s6", "BUY", 1, 1080, "2099-03-03T10:40:00", "c1-TP", "XCME:MES.M99"),
  F("s7", "BUY", 1, 990, "2099-03-04T08:35:00", "d1"), F("s8", "SELL", 1, 985, "2099-03-04T08:57:00", "d1-SL"),
];
const recorded = Object.fromEntries(SYN.map((f) => [f.orderUpdateId, f]));
const TYPES = { "b1-SL": { type: "STOP", parentOrderId: "b1" }, "c1-TP": { type: "LIMIT", parentOrderId: "c1" }, "d1-SL": { type: "STOP", parentOrderId: "d1" }, a2: { type: "MARKET", parentOrderId: null } };

test("journal: every recorded trade, FIFO per contract (synthetic): net +$75, 2 wins, 2 losses, stop/target/manual labels", () => {
  const j = buildOwnerJournal({ recordedFills: recorded, orderTypes: TYPES });
  assert.equal(j.summary.netUsd, 75);
  assert.equal(j.summary.wins, 2);
  assert.equal(j.summary.losses, 2);
  assert.equal(j.summary.openQty, 0);
  assert.equal(j.trades.find((t) => t.pnlUsd === -100).closedBy, "STOP");
  assert.equal(j.trades.find((t) => t.contract === "MESM99").closedBy, "TARGET");
  assert.equal(j.trades.find((t) => t.pnlUsd === 100 && t.contract === "MESH27").closedBy, "MANUAL_CLOSE");
  assert.ok(j.firstFillAz.startsWith("2099-03-02T07:00"));
});

test("account: today's P/L = value now - start of day - cash added; since start = value - deposits", async () => {
  const env = mk();
  assert.equal((await ownerSetDeposits({ account: "LIVE", total: 50000 }, { env })).ok, true);
  assert.equal(readOwnerDeposits(env, "LIVE").total, 50000);
  assert.equal((await ownerSetDeposits({ account: "LIVE", total: -5 }, { env })).error, "DEPOSITS_TOTAL_INVALID");
  const clientImpl = { getBalance: async (t) => ({ ok: true, balance: t === "START_OF_DAY"
    ? { netLiquidity: 50100, totalEquity: 50100, cashBalance: 50100, openTradeEquity: 0, cashAddedToday: 0 }
    : { netLiquidity: 50075, totalEquity: 50075, cashBalance: 50075, openTradeEquity: 0, cashAddedToday: 0, marginInfo: { marginOW: { initialTotalMargin: 0 } } } }) };
  const a = await ownerAccount({ account: "LIVE", env, clientImpl });
  assert.equal(a.ok, true);
  assert.equal(a.value, 50075);
  assert.equal(a.todayPnl, -25);
  assert.equal(a.sinceStart, 75);
  const dep = await ownerAccount({ account: "LIVE", env, clientImpl: { getBalance: async (t) => ({ ok: true, balance: t === "START_OF_DAY" ? { netLiquidity: 1000 } : { netLiquidity: 11000, cashAddedToday: 9999 } }) } });
  assert.equal(dep.todayPnl, 1); // a deposit is not profit
  assert.equal((await ownerAccount({ account: "LIVE", env, clientImpl: { getBalance: async () => ({ ok: false, error: "X" }) } })).ok, false);
});

test("fill recorder: alert per NEW LIVE fill (stop vs target), saves order types, keeps a dated backup", async () => {
  const env = mk();
  const sent = [];
  const send = async (m) => { sent.push(m); return { ok: true }; };
  let shown = [SYN[6]];
  const orders = [{ orderId: "d1", orderType: "LIMIT", status: "FILLED" }, { orderId: "d1-SL", orderType: "STOP", parentOrderId: "d1", status: "FILLED" }];
  const clientFor = () => ({ getFills: async () => ({ ok: true, fills: shown }), getOrders: async () => ({ ok: true, orders }) });
  const t0 = Date.parse("2099-03-04T15:36:00Z");
  await recordIronbeamFills({ env, clientFor, nowMs: t0, send });
  shown = [SYN[6], SYN[7]];
  await recordIronbeamFills({ env, clientFor, nowMs: t0 + 3 * 60_000, send });
  assert.deepEqual(sent.map((m) => m.title), ["Ironbeam LIVE: FILLED", "Ironbeam LIVE: STOPPED OUT"]);
  assert.equal(sent[1].message, "SELL 1 MESH27 @ 985.00");
  assert.equal(readRecordedFills(env, "LIVE").orderTypes["d1-SL"].type, "STOP");
  const dir = path.join(env.ENGINE8_PAPER_DATA_DIR, "ironbeam");
  assert.ok(fs.readdirSync(dir).some((f) => f === "live-fills.backup-2099-03-04.json"));
  await recordIronbeamFills({ env, clientFor, nowMs: t0 + 6 * 60_000, send });
  assert.equal(sent.length, 2); // no repeat alerts
  assert.equal(fillAlertText({ side: "BUY", fillQuantity: 2, fillPrice: 1180, exchSym: "XCME:MES.H27", orderId: "x" }, { x: { type: "LIMIT", parentOrderId: "p" } }).title, "Ironbeam LIVE: TARGET HIT");
});

test("journal route reads the recorded fills; dashboard combines every part and never throws", async () => {
  const env = mk();
  const dir = path.join(env.ENGINE8_PAPER_DATA_DIR, "ironbeam");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "live-fills.json"), JSON.stringify({ fills: recorded, orderTypes: TYPES }));
  const j = await ownerJournal({ account: "LIVE", env });
  assert.equal(j.ok, true);
  assert.equal(j.summary.netUsd, 75);
  const fetchImpl = async () => ({ ok: false, status: 503, text: async () => "" }); // Ironbeam down
  const d = await ownerDashboard({ account: "LIVE", env, fetchImpl });
  assert.equal(d.ok, true);
  assert.equal(d.journal.summary.netUsd, 75);
  assert.equal(d.status.ok, false);
  assert.equal(d.accountInfo.ok, false);
});
