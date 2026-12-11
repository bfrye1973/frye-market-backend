// Owner ticket safety fixes (owner Dec 11, 2026, after a 3-lot LIVE short with partial stops):
// total cap, no orders against an open position, Protect position, Close any size, move a 3-lot stop.
import test from "node:test";
import assert from "node:assert/strict";
import { ownerPlaceOrder, ownerProtectPosition, ownerClosePosition, ownerMoveStop } from "../logic/trading/ironbeam/ownerOrders.js";

const ENV = { OWNER_ORDER_KEY: "owner-key-123456", OWNER_ORDER_TICKET_ENABLED: "1", IRONBEAM_DEMO_USERNAME: "u", IRONBEAM_DEMO_PASSWORD: "p", IRONBEAM_DEMO_API_KEY: "k",
  IRONBEAM_LIVE_USERNAME: "lu", IRONBEAM_LIVE_PASSWORD: "lp", IRONBEAM_LIVE_API_KEY: "lk", IRONBEAM_LIVE_CONFIRMED: "YES" };
const quiet = async () => ({ ok: true });
const SHORT = { account: "LIVE", contract: "MESZ26", side: "SELL", quantity: 1, entryType: "LIMIT", limitPrice: 7099, stopPrice: 7111, targetPrice: 7030 };

// Fake Ironbeam with a settable position, orders and price.
function broker({ position = null, orders = [], last = 7094 } = {}) {
  const st = { position, orders, calls: [] };
  let n = 0;
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    st.calls.push({ url, method: init.method, body });
    const json = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data) });
    if (url.endsWith("/auth")) return json(200, { token: "t" });
    if (url.includes("/market/quotes")) return json(200, { Quotes: [{ s: "XCME:MES.Z26", l: last, b: last - 0.25, a: last }] });
    if (url.includes("/positions")) return json(200, { positions: st.position ? [st.position] : [] });
    if (/\/order\/[^/]+\/ANY$/.test(url)) return json(200, { orders: st.orders });
    if (url.includes("/place")) {
      const id = "N" + ++n;
      if (body.orderType === "1" && st.position) { st.position = null; return json(200, { orderId: id }); } // market close fills
      st.orders.push({ orderId: id, exchSym: body.exchSym, orderType: body.orderType === "3" ? "STOP" : body.orderType === "2" ? "LIMIT" : "MARKET", status: "NEW", side: body.side, quantity: body.quantity, stopPrice: body.stopPrice ?? 0, limitPrice: body.limitPrice ?? 0,
        childOrders: body.stopLoss ? [{ orderId: id + "-SL", orderType: "STOP", status: "NEW", side: body.side === "BUY" ? "SELL" : "BUY", quantity: body.quantity, stopPrice: body.stopLoss }] : [] });
      return json(200, { orderId: id });
    }
    if (url.includes("/cancel/")) { const id = decodeURIComponent(url.split("/cancel/")[1]); for (const o of st.orders.flatMap((o) => [o, ...(o.childOrders || [])])) if (o.orderId === id) o.status = "CANCELLED"; return json(200, {}); }
    if (url.includes("/update/")) { for (const o of st.orders.flatMap((o) => [o, ...(o.childOrders || [])])) if (o.orderId === body.orderId) o.stopPrice = body.stopPrice; return json(200, {}); }
    return json(404, {});
  };
  return { st, fetchImpl };
}
const places = (b) => b.st.calls.filter((c) => c.url.includes("/place"));

test("the Dec 11 mistake: a 3rd LIVE sell is refused (cap counts orders still waiting)", async () => {
  const b = broker();
  const go = (o) => ownerPlaceOrder({ ...SHORT, ...o }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal((await go({ limitPrice: 7102 })).ok, true);
  assert.equal((await go({})).ok, true);
  const r = await go({});
  assert.equal(r.error, "TOTAL_OVER_CAP");
  assert.equal(r.room, 0);
  assert.equal(places(b).length, 2);
});

test("open SHORT 2: another sell is over the cap; a BUY is refused (use CLOSE POSITION)", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -2, price: 7098 } });
  const go = (o) => ownerPlaceOrder({ ...SHORT, ...o }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal((await go({})).error, "TOTAL_OVER_CAP");
  assert.equal((await go({ side: "BUY", limitPrice: 7090, stopPrice: 7080, targetPrice: 7120 })).error, "OPPOSITE_TO_OPEN_POSITION_USE_CLOSE_POSITION");
  assert.equal(places(b).length, 0);
});

test("can't read Ironbeam: order refused (fails closed)", async () => {
  const b = broker();
  const f = async (url, init) => (url.includes("/positions") ? { ok: false, status: 500, text: async () => "" } : b.fetchImpl(url, init));
  assert.equal((await ownerPlaceOrder(SHORT, { env: ENV, send: quiet, fetchImpl: f })).error, "CANNOT_READ_OPEN_POSITION");
});

test("Protect position: SHORT 3 with a stop for 1 -> one STOP BUY 2 at the owner's price", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -3, price: 7098.25 },
    orders: [{ orderId: "S1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: 7105 }] });
  const r = await ownerProtectPosition({ account: "LIVE", stopPrice: 7105 }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal(r.ok, true, JSON.stringify(r));
  const p = places(b)[0].body;
  assert.deepEqual({ side: p.side, quantity: p.quantity, orderType: p.orderType, stopPrice: p.stopPrice, duration: p.duration }, { side: "BUY", quantity: 2, orderType: "3", stopPrice: 7105, duration: "1" });
  const again = await ownerProtectPosition({ account: "LIVE", stopPrice: 7105 }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal(again.error, "ALREADY_FULLY_PROTECTED_USE_MOVE_STOP");
});

test("Protect position: stop below price for a short refused; works with kill switch on", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -3, price: 7098.25 }, last: 7094 });
  assert.equal((await ownerProtectPosition({ account: "LIVE", stopPrice: 7090 }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl })).error, "STOP_MUST_BE_ABOVE_PRICE_FOR_A_SHORT");
  const r = await ownerProtectPosition({ account: "LIVE", stopPrice: 7105 }, { env: { ...ENV, IRONBEAM_KILL_SWITCH: "1" }, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal(r.ok, true);
  assert.equal(r.quantity, 3);
});

test("Close a LIVE SHORT 3 (above the 2-lot entry cap): stop cancelled, BUY 3 at market", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -3, price: 7098.25 },
    orders: [{ orderId: "S1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "BUY", quantity: 3, stopPrice: 7105 }] });
  const r = await ownerClosePosition({ account: "LIVE" }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal(r.ok, true, JSON.stringify(r));
  const p = places(b)[0].body;
  assert.deepEqual({ side: p.side, quantity: p.quantity, orderType: p.orderType }, { side: "BUY", quantity: 3, orderType: "1" });
  assert.equal(b.st.position, null);
});

test("Close: unknown position side -> nothing cancelled, nothing sent", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "WEIRD", quantity: "3", price: 7098 },
    orders: [{ orderId: "S1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "BUY", quantity: 3, stopPrice: 7105 }] });
  const r = await ownerClosePosition({ account: "LIVE" }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal(r.error, "POSITION_SIDE_UNKNOWN_NOTHING_CHANGED");
  assert.equal(b.st.calls.some((c) => c.url.includes("/cancel/") || c.url.includes("/place")), false);
});

test("Move stop works on a 3-lot LIVE stop", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -3, price: 7098.25 },
    orders: [{ orderId: "S1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "BUY", quantity: 3, stopPrice: 7105 }] });
  const r = await ownerMoveStop({ account: "LIVE", stopPrice: 7100 }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(b.st.orders[0].stopPrice, 7100);
});
