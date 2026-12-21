// Owner ticket: close part of a position + split stops (owner Dec 21, 2026).
// Rule sheet: docs/strategy1/OWNER_TICKET_CLOSE_PART_RULE_SHEET.md. Synthetic prices only.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "owner-closepart-"));
import { ownerClosePart, ownerSplitStops, _resetOwnerTicketMemory } from "../logic/trading/ironbeam/ownerOrders.js";

const ENV = { ENGINE8_PAPER_DATA_DIR: TMP, OWNER_ORDER_TICKET_ENABLED: "1", IRONBEAM_LIVE_USERNAME: "lu", IRONBEAM_LIVE_PASSWORD: "lp", IRONBEAM_LIVE_API_KEY: "lk", IRONBEAM_LIVE_CONFIRMED: "YES" };
const quiet = async () => ({ ok: true });
const FAST = { pollMs: 0 };
beforeEach(() => { _resetOwnerTicketMemory(); fs.rmSync(path.join(TMP, "ironbeam"), { recursive: true, force: true }); });

const SYM = "XCME:MES.H99";
// Fake Ironbeam: signed position quantity (negative = short); market orders change it by their size.
function broker({ qty = -2, orders, last = 2094, failMarket = false, failStop = false, stuckCancel = false } = {}) {
  const st = { qty, calls: [], orders: orders ?? [{ orderId: "E1", exchSym: SYM, orderType: "LIMIT", status: "FILLED", side: "SELL", quantity: 2, limitPrice: 2094.25,
    childOrders: [{ orderId: "E1-SL", parentOrderId: "E1", exchSym: SYM, orderType: "STOP", status: "NEW", side: "BUY", quantity: 2, stopPrice: 2120 },
      { orderId: "E1-TP", parentOrderId: "E1", exchSym: SYM, orderType: "LIMIT", status: "NEW", side: "BUY", quantity: 2, limitPrice: 2073 }] }] };
  let n = 0;
  const all = () => st.orders.flatMap((o) => [o, ...(o.childOrders || [])]);
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    st.calls.push({ url, method: init.method, body });
    const json = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data) });
    if (url.endsWith("/auth")) return json(200, { token: "t" });
    if (url.includes("/market/quotes")) return json(200, { Quotes: [{ s: SYM, l: last, b: last - 0.25, a: last }] });
    if (url.includes("/positions")) return json(200, { positions: st.qty ? [{ exchSym: SYM, side: st.qty < 0 ? "SHORT" : "LONG", quantity: st.qty, price: 2094.25 }] : [] });
    if (/\/order\/[^/]+\/[A-Z_]+$/.test(url)) return json(200, { orders: st.orders });
    if (url.includes("/place")) {
      const id = "N" + ++n;
      if (body.orderType === "1") {
        if (failMarket) return json(500, { error: "rejected" });
        st.qty += body.side === "BUY" ? body.quantity : -body.quantity;
        st.orders.push({ orderId: id, exchSym: SYM, orderType: "MARKET", status: "FILLED", side: body.side, quantity: body.quantity });
        return json(200, { orderId: id });
      }
      if (body.orderType === "3" && failStop) return json(500, { error: "rejected" });
      st.orders.push({ orderId: id, exchSym: body.exchSym, orderType: body.orderType === "3" ? "STOP" : "LIMIT", status: "NEW", side: body.side, quantity: body.quantity, stopPrice: body.stopPrice ?? 0 });
      return json(200, { orderId: id });
    }
    if (url.includes("/cancel/")) { const id = decodeURIComponent(url.split("/cancel/")[1]); if (!stuckCancel) for (const o of all()) if (o.orderId === id) o.status = "CANCELLED"; return json(200, {}); }
    return json(404, {});
  };
  return { st, fetchImpl, newStops: () => st.orders.filter((o) => o.orderType === "STOP" && o.status === "NEW"), markets: () => st.calls.filter((c) => c.url.includes("/place") && c.body.orderType === "1") };
}
const go = (b, req, env = ENV) => ownerClosePart({ account: "LIVE", ...req }, { env, send: quiet, fetchImpl: b.fetchImpl, ...FAST });
const split = (b, env = ENV) => ownerSplitStops({ account: "LIVE" }, { env, send: quiet, fetchImpl: b.fetchImpl, ...FAST });

test("SHORT 2, close 1: old stop+target cancelled, BUY 1 at market, one 1-lot stop at the same price", async () => {
  const b = broker();
  const r = await go(b, { quantity: 1 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(b.st.qty, -1);
  assert.deepEqual(b.markets().map((c) => [c.body.side, c.body.quantity]), [["BUY", 1]]);
  assert.deepEqual(b.newStops().map((o) => [o.side, o.quantity, o.stopPrice]), [["BUY", 1, 2120]]);
  assert.equal(r.left, 1);
});

test("Split SHORT 2: no market order, two 1-lot stops at the same price", async () => {
  const b = broker();
  const r = await split(b);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(b.markets().length, 0);
  assert.equal(b.st.qty, -2);
  assert.deepEqual(b.newStops().map((o) => [o.quantity, o.stopPrice]), [[1, 2120], [1, 2120]]);
});

test("Split stops with different prices: closing 1 keeps the tightest stop", async () => {
  const b = broker({ qty: -2, orders: [
    { orderId: "S1", exchSym: SYM, orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: 2120 },
    { orderId: "S2", exchSym: SYM, orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: 2100 }] });
  const r = await go(b, { quantity: 1 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(b.newStops().map((o) => o.stopPrice), [2100]);
});

test("LONG 3, close 2: SELL 2, one stop left", async () => {
  const b = broker({ qty: 3, last: 2100, orders: [{ orderId: "S1", exchSym: SYM, orderType: "STOP", status: "NEW", side: "SELL", quantity: 3, stopPrice: 2080 }] });
  const r = await go(b, { quantity: 2 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(b.st.qty, 1);
  assert.deepEqual(b.markets().map((c) => [c.body.side, c.body.quantity]), [["SELL", 2]]);
  assert.deepEqual(b.newStops().map((o) => [o.side, o.quantity, o.stopPrice]), [["SELL", 1, 2080]]);
});

test("refusals change nothing", async () => {
  const cases = [
    [{ quantity: 2 }, "USE_CLOSE_POSITION_TO_CLOSE_ALL"],
    [{ quantity: 0 }, "QUANTITY_MUST_BE_A_WHOLE_NUMBER_1_OR_MORE"],
    [{ quantity: 1.5 }, "QUANTITY_MUST_BE_A_WHOLE_NUMBER_1_OR_MORE"],
  ];
  for (const [req, err] of cases) {
    const b = broker();
    assert.equal((await go(b, req)).error, err);
    assert.equal(b.st.calls.filter((c) => c.url.includes("/place") || c.url.includes("/cancel/")).length, 0);
  }
  const noStop = broker({ orders: [] });
  assert.equal((await go(noStop, { quantity: 1 })).error, "NO_STOP_ON_POSITION_USE_PROTECT_FIRST_NOTHING_CHANGED");
  const one = broker({ qty: -1, orders: [{ orderId: "S1", exchSym: SYM, orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: 2120 }] });
  assert.equal((await split(one)).error, "ONE_CONTRACT_NOTHING_TO_SPLIT");
  const flat = broker({ qty: 0, orders: [] });
  assert.equal((await go(flat, { quantity: 1 })).error, "NO_OPEN_POSITION");
  const waiting = broker();
  waiting.st.orders.push({ orderId: "W1", exchSym: SYM, orderType: "LIMIT", status: "NEW", side: "SELL", quantity: 1, limitPrice: 2110 });
  assert.equal((await go(waiting, { quantity: 1 })).error, "AN_ENTRY_ORDER_IS_WAITING_CANCEL_IT_FIRST_NOTHING_CHANGED");
  assert.equal(waiting.st.calls.filter((c) => c.url.includes("/cancel/")).length, 0);
  const passed = broker({ last: 2121 });
  assert.equal((await go(passed, { quantity: 1 })).error, "A_STOP_IS_AT_OR_PAST_PRICE_NOTHING_CHANGED");
});

test("market order fails: full position gets its stops back, reported not done", async () => {
  const b = broker({ failMarket: true });
  const r = await go(b, { quantity: 1 });
  assert.equal(r.ok, false);
  assert.equal(r.error, "CLOSE_NOT_CONFIRMED_STOPS_PUT_BACK");
  assert.equal(b.st.qty, -2);
  assert.deepEqual(b.newStops().map((o) => [o.quantity, o.stopPrice]), [[1, 2120], [1, 2120]]);
});

test("new stop rejected: loud POSITION MAY HAVE NO STOP error", async () => {
  const b = broker({ failStop: true });
  const r = await go(b, { quantity: 1 });
  assert.equal(r.error, "STOP_NOT_PLACED_POSITION_MAY_HAVE_NO_STOP");
});

test("old stop cannot be cancelled: nothing bought, no extra stops", async () => {
  const b = broker({ stuckCancel: true });
  const r = await go(b, { quantity: 1 });
  assert.equal(r.error, "COULD_NOT_CANCEL_OLD_STOP_CHECK_IRONBEAM");
  assert.equal(b.markets().length, 0);
  assert.equal(b.st.calls.filter((c) => c.url.includes("/place")).length, 0);
});

test("allowed with the kill switch on; refused with the ticket off", async () => {
  assert.equal((await go(broker(), { quantity: 1 }, { ...ENV, IRONBEAM_KILL_SWITCH: "1" })).ok, true);
  assert.equal((await go(broker(), { quantity: 1 }, { ...ENV, OWNER_ORDER_TICKET_ENABLED: "0" })).error, "OWNER_ORDER_TICKET_DISABLED");
});
