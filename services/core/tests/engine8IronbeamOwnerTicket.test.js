// Owner order ticket (owner Dec 10, 2026): owner's own Ironbeam orders from the dashboard.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "owner-ticket-"));
import { ownerKeyOk, ownerPlaceOrder, ownerMoveStop, ownerCancelAll, ownerStatus, _resetOwnerTicketMemory } from "../logic/trading/ironbeam/ownerOrders.js";

function stubFetch() {
  const calls = [];
  const orders = [];
  let n = 0;
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method: init.method, body });
    const json = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data) });
    if (url.endsWith("/auth")) return json(200, { token: "t" });
    if (url.includes("/place")) {
      const id = "P" + ++n;
      orders.push({ orderId: id, exchSym: body.exchSym, orderType: body.orderType === "2" ? "LIMIT" : "MARKET", status: "NEW", side: body.side, quantity: body.quantity, limitPrice: body.limitPrice ?? 0,
        childOrders: [{ orderId: id + "-SL", parentOrderId: id, exchSym: body.exchSym, orderType: "STOP", status: "NEW", side: body.side === "BUY" ? "SELL" : "BUY", quantity: body.quantity, stopPrice: body.stopLoss }] });
      return json(200, { orderId: id, status: "OK" });
    }
    if (url.includes("/update/")) {
      const all = orders.flatMap((o) => [o, ...(o.childOrders || [])]);
      const o = all.find((x) => x.orderId === body.orderId); if (o) o.stopPrice = body.stopPrice;
      return json(200, { status: "OK" });
    }
    if (url.includes("/cancel/")) { const id = decodeURIComponent(url.split("/cancel/")[1]); for (const o of orders.flatMap((o) => [o, ...(o.childOrders || [])])) if (o.orderId === id) o.status = "CANCELLED"; return json(200, { status: "OK" }); }
    if (url.includes("/positions")) return json(200, { positions: [] });
    if (/\/order\/[^/]+\/[A-Z_]+$/.test(url)) return json(200, { orders });
    return json(404, {});
  };
  return { fetchImpl, calls, orders };
}

const KEY = "owner-key-123456";
const ENV = { ENGINE8_PAPER_DATA_DIR: TMP, OWNER_ORDER_KEY: KEY, OWNER_ORDER_TICKET_ENABLED: "1", IRONBEAM_DEMO_USERNAME: "u", IRONBEAM_DEMO_PASSWORD: "p", IRONBEAM_DEMO_API_KEY: "k",
  IRONBEAM_LIVE_USERNAME: "lu", IRONBEAM_LIVE_PASSWORD: "lp", IRONBEAM_LIVE_API_KEY: "lk", IRONBEAM_LIVE_CONFIRMED: "YES" };
const quiet = async () => ({ ok: true });
beforeEach(() => { _resetOwnerTicketMemory(); fs.rmSync(path.join(TMP, "ironbeam"), { recursive: true, force: true }); });
const ORDER = { account: "DEMO", contract: "MESH27", side: "BUY", quantity: 1, entryType: "LIMIT", limitPrice: 7312, stopPrice: 7272, targetPrice: 7362 };

test("key check: right key only; no key configured = closed", () => {
  assert.equal(ownerKeyOk(KEY, ENV), true);
  assert.equal(ownerKeyOk("wrong-key-123456", ENV), false);
  assert.equal(ownerKeyOk("", ENV), false);
  assert.equal(ownerKeyOk(KEY, {}), false);
});

test("refused: ticket off, kill switch on, live not confirmed, bad account", async () => {
  const s = stubFetch();
  assert.equal((await ownerPlaceOrder(ORDER, { env: { ...ENV, OWNER_ORDER_TICKET_ENABLED: "0" }, send: quiet, fetchImpl: s.fetchImpl })).error, "OWNER_ORDER_TICKET_DISABLED");
  assert.equal((await ownerPlaceOrder(ORDER, { env: { ...ENV, IRONBEAM_KILL_SWITCH: "1" }, send: quiet, fetchImpl: s.fetchImpl })).error, "KILL_SWITCH_ON");
  assert.equal((await ownerPlaceOrder({ ...ORDER, account: "LIVE" }, { env: { ...ENV, IRONBEAM_LIVE_CONFIRMED: "" }, send: quiet, fetchImpl: s.fetchImpl })).error, "LIVE_NOT_CONFIRMED");
  assert.equal((await ownerPlaceOrder({ ...ORDER, account: "X" }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl })).error, "ACCOUNT_MUST_BE_DEMO_OR_LIVE");
  assert.equal(s.calls.filter((c) => c.url.includes("/place")).length, 0);
});

test("refused: stop on the wrong side, off-tick price, non-MES contract, too many contracts", async () => {
  const s = stubFetch();
  const go = (o) => ownerPlaceOrder({ ...ORDER, ...o }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  assert.equal((await go({ stopPrice: 7330 })).error, "IRONBEAM_STOP_WRONG_SIDE_OF_ENTRY");
  assert.equal((await go({ side: "SELL", stopPrice: 7300, targetPrice: 7262 })).error, "IRONBEAM_STOP_WRONG_SIDE_OF_ENTRY");
  assert.equal((await go({ limitPrice: 7312.1 })).error, "LIMIT_PRICE_MUST_BE_ON_0.25_TICK");
  assert.equal((await go({ contract: "ESH27" })).error, "CONTRACT_NOT_MES");
  assert.equal((await go({ account: "LIVE", quantity: 4 })).error, "TOTAL_OVER_CAP"); // LIVE max 3 (owner Dec 15)
  assert.equal(s.calls.filter((c) => c.url.includes("/place")).length, 0);
});

test("good order: one LIMIT bracket with the stop (and target) exactly as typed, GTC", async () => {
  const s = stubFetch();
  const r = await ownerPlaceOrder(ORDER, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  assert.equal(r.ok, true, JSON.stringify(r));
  const place = s.calls.find((c) => c.url.includes("/place"));
  assert.ok(place.url.startsWith("https://demo.ironbeamapi.com/v2/order/u/place"));
  assert.deepEqual(
    { exchSym: place.body.exchSym, side: place.body.side, quantity: place.body.quantity, orderType: place.body.orderType, limitPrice: place.body.limitPrice, stopLoss: place.body.stopLoss, takeProfit: place.body.takeProfit, duration: place.body.duration },
    { exchSym: "XCME:MES.H27", side: "BUY", quantity: 1, orderType: "2", limitPrice: 7312, stopLoss: 7272, takeProfit: 7362, duration: "1" });
  // no target: stop only
  const r2 = await ownerPlaceOrder({ ...ORDER, targetPrice: "" }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  assert.equal(r2.ok, true);
  assert.equal("takeProfit" in s.calls.filter((c) => c.url.includes("/place"))[1].body, false);
});

test("LIVE goes to the live server only with the ticket switch + live confirmation", async () => {
  const s = stubFetch();
  const r = await ownerPlaceOrder({ ...ORDER, account: "LIVE", quantity: 2 }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(s.calls.find((c) => c.url.includes("/place")).url.startsWith("https://live.ironbeamapi.com/v2/order/lu/place"));
});

test("move stop moves every working MES stop; cancel-all cancels working orders; status lists them", async () => {
  const s = stubFetch();
  await ownerPlaceOrder(ORDER, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  const st = await ownerStatus({ account: "DEMO", env: ENV, fetchImpl: s.fetchImpl });
  assert.equal(st.ok, true);
  assert.equal(st.workingOrders.length, 2);
  const m = await ownerMoveStop({ account: "DEMO", stopPrice: 7290 }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  assert.equal(m.ok, true, JSON.stringify(m));
  assert.equal(s.orders[0].childOrders[0].stopPrice, 7290);
  assert.equal((await ownerMoveStop({ account: "DEMO", stopPrice: 7290.3 }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl })).error, "STOP_PRICE_MUST_BE_ON_0.25_TICK");
  const c = await ownerCancelAll({ account: "DEMO" }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  assert.equal(c.ok, true);
  assert.ok(s.orders.flatMap((o) => [o, ...o.childOrders]).every((o) => o.status === "CANCELLED"));
});

test("close position: cancels the stop and target first, then sells the long at market", async () => {
  const { ownerClosePosition } = await import("../logic/trading/ironbeam/ownerOrders.js");
  const orders = [
    { orderId: "S1", exchSym: "XCME:MES.H27", orderType: "STOP", status: "NEW", side: "SELL", quantity: 1, stopPrice: 7040 },
    { orderId: "T1", exchSym: "XCME:MES.H27", orderType: "LIMIT", status: "NEW", side: "SELL", quantity: 1, limitPrice: 7500 },
  ];
  const positions = [{ exchSym: "XCME:MES.H27", quantity: 1, side: "LONG", price: 7052.5 }];
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method: init.method, body });
    const json = (s, d) => ({ ok: s < 300, status: s, text: async () => JSON.stringify(d) });
    if (url.endsWith("/auth")) return json(200, { token: "t" });
    if (url.includes("/cancel/")) { const id = decodeURIComponent(url.split("/cancel/")[1]); orders.find((o) => o.orderId === id).status = "CANCELLED"; return json(200, {}); }
    if (/\/order\/[^/]+\/[A-Z_]+$/.test(url)) return json(200, { orders });
    if (url.includes("/positions")) return json(200, { positions });
    if (url.includes("/place")) { positions[0].quantity = 0; return json(200, { orderId: "F1" }); }
    return json(404, {});
  };
  const r = await ownerClosePosition({ account: "LIVE" }, { env: ENV, send: quiet, fetchImpl });
  assert.equal(r.ok, true, JSON.stringify(r));
  const seq = calls.map((c) => (c.url.includes("/cancel/") ? "cancel" : c.url.includes("/place") ? `place ${c.body.side} ${c.body.quantity} ${c.body.orderType}` : null)).filter(Boolean);
  assert.deepEqual(seq, ["cancel", "cancel", "place SELL 1 1"]);
  assert.ok(calls.find((c) => c.url.includes("/place")).url.startsWith("https://live.ironbeamapi.com/"));
});

test("close position: if an order can't be cancelled, the position is NOT flattened", async () => {
  const { ownerClosePosition } = await import("../logic/trading/ironbeam/ownerOrders.js");
  const orders = [{ orderId: "S1", exchSym: "XCME:MES.H27", orderType: "STOP", status: "NEW", side: "SELL", quantity: 1, stopPrice: 7040 }];
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push(url);
    const json = (s, d) => ({ ok: s < 300, status: s, text: async () => JSON.stringify(d) });
    if (url.endsWith("/auth")) return json(200, { token: "t" });
    if (url.includes("/cancel/")) return json(400, { error: "nope" });
    if (/\/order\/[^/]+\/[A-Z_]+$/.test(url)) return json(200, { orders });
    if (url.includes("/positions")) return json(200, { positions: [{ exchSym: "XCME:MES.H27", quantity: 1, side: "LONG" }] });
    return json(200, { orderId: "X" });
  };
  const r = await ownerClosePosition({ account: "LIVE" }, { env: ENV, send: quiet, fetchImpl });
  assert.equal(r.error, "CLOSE_FAILED_POSITION_OPEN_NO_STOP"); // position open, stop may be gone: say so
  assert.equal(calls.some((u) => u.includes("/place")), false);
});

test("status shows the price of the ticket's contract (right future), never fails status", async () => {
  const base = stubFetch();
  const seen = [];
  const fetchImpl = async (url, init) => {
    if (url.includes("/market/quotes")) {
      seen.push(decodeURIComponent(url.split("symbols=")[1]));
      return { ok: true, status: 200, text: async () => JSON.stringify({ Quotes: [{ s: "XCME:MES.Z26", l: 6991.25, b: 6991, a: 6991.25, hi: 7010, lo: 6950 }], status: "OK" }) };
    }
    return base.fetchImpl(url, init);
  };
  const st = await ownerStatus({ account: "LIVE", contract: "mesz26", env: ENV, fetchImpl });
  assert.equal(st.ok, true);
  assert.deepEqual(seen, ["XCME:MES.Z26"]);
  assert.equal(st.quote.ok, true);
  assert.equal(st.quote.symbol, "XCME:MES.Z26");
  assert.equal(st.quote.last, 6991.25);
  assert.equal(st.quote.bid, 6991);
  assert.equal(base.calls.filter((c) => c.url.endsWith("/auth")).length, 1); // same login as the status read

  const other = await ownerStatus({ account: "LIVE", contract: "MESH27", env: ENV, fetchImpl });
  assert.equal(other.ok, true);
  assert.equal(other.quote.ok, false);
  assert.equal(other.quote.error, "NO_QUOTE_YET");

  const bad = await ownerStatus({ account: "LIVE", contract: "ESZ26", env: ENV, fetchImpl });
  assert.equal(bad.ok, true);
  assert.equal(bad.quote.error, "CONTRACT_NOT_MES");

  const none = await ownerStatus({ account: "LIVE", env: ENV, fetchImpl });
  assert.equal(none.quote, null);
});

test("cancel one order group: only that entry + its stop, the other order stays", async () => {
  const { ownerCancelGroup } = await import("../logic/trading/ironbeam/ownerOrders.js");
  const s = stubFetch();
  await ownerPlaceOrder({ ...ORDER, side: "SELL", limitPrice: 7102, stopPrice: 7111, targetPrice: 7030 }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  await ownerPlaceOrder({ ...ORDER, side: "SELL", limitPrice: 7099, stopPrice: 7111, targetPrice: 7030 }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  const st = await ownerStatus({ account: "DEMO", env: ENV, fetchImpl: s.fetchImpl });
  assert.equal(st.workingOrders.length, 4);
  assert.equal(st.workingOrders.find((o) => o.orderId === "P1-SL").parentOrderId, "P1");
  const r = await ownerCancelGroup({ account: "DEMO", orderId: "P1" }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl });
  assert.equal(r.ok, true);
  assert.deepEqual(r.results.map((x) => x.orderId).sort(), ["P1", "P1-SL"]);
  const after = await ownerStatus({ account: "DEMO", env: ENV, fetchImpl: s.fetchImpl });
  assert.deepEqual(after.workingOrders.map((o) => o.orderId).sort(), ["P2", "P2-SL"]);
  assert.equal((await ownerCancelGroup({ account: "DEMO", orderId: "P9" }, { env: ENV, send: quiet, fetchImpl: s.fetchImpl })).error, "NO_WORKING_ORDER_WITH_THAT_ID");
});
