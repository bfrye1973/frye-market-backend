// Owner ticket safety fixes (owner Dec 11, 2026, after a 3-lot LIVE short with partial stops):
// total cap, no orders against an open position, Protect position, Close any size, move a 3-lot stop.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "owner-ticket-"));
import { ownerPlaceOrder, ownerProtectPosition, ownerClosePosition, ownerMoveStop, _resetOwnerTicketMemory } from "../logic/trading/ironbeam/ownerOrders.js";

const ENV = { ENGINE8_PAPER_DATA_DIR: TMP, OWNER_ORDER_KEY: "owner-key-123456", OWNER_ORDER_TICKET_ENABLED: "1", IRONBEAM_DEMO_USERNAME: "u", IRONBEAM_DEMO_PASSWORD: "p", IRONBEAM_DEMO_API_KEY: "k",
  IRONBEAM_LIVE_USERNAME: "lu", IRONBEAM_LIVE_PASSWORD: "lp", IRONBEAM_LIVE_API_KEY: "lk", IRONBEAM_LIVE_CONFIRMED: "YES" };
const quiet = async () => ({ ok: true });
beforeEach(() => { _resetOwnerTicketMemory(); fs.rmSync(path.join(TMP, "ironbeam"), { recursive: true, force: true }); });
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
    if (/\/order\/[^/]+\/[A-Z_]+$/.test(url)) return json(200, { orders: st.orders });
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

test("LIVE cap 3 (owner Dec 15): a 4th LIVE sell is refused (cap counts orders still waiting)", async () => {
  const b = broker();
  const go = (o) => ownerPlaceOrder({ ...SHORT, ...o }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal((await go({ limitPrice: 7102 })).ok, true);
  assert.equal((await go({})).ok, true);
  assert.equal((await go({ limitPrice: 7100 })).ok, true);
  const r = await go({});
  assert.equal(r.error, "TOTAL_OVER_CAP");
  assert.equal(r.room, 0);
  assert.equal(places(b).length, 3);
});

test("open SHORT 3: another sell is over the cap; a BUY is refused (use CLOSE POSITION)", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -3, price: 7098 } });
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

test("review: a waiting entry's bracket stop does NOT count as protecting the position", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -1, price: 7098 },
    orders: [{ orderId: "E1", exchSym: "XCME:MES.Z26", orderType: "LIMIT", status: "NEW", side: "SELL", quantity: 1, limitPrice: 7105,
      childOrders: [{ orderId: "E1-SL", orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: 7115 }] }] });
  const r = await ownerProtectPosition({ account: "DEMO", stopPrice: 7110 }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.quantity, 1);
});

test("review: no price -> Protect refused (never a wrong-side stop)", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -1, price: 7098 } });
  const f = async (url, init) => (url.includes("/market/quotes") ? { ok: true, status: 200, text: async () => JSON.stringify({ Quotes: [] }) } : b.fetchImpl(url, init));
  assert.equal((await ownerProtectPosition({ account: "LIVE", stopPrice: 7105 }, { env: ENV, send: quiet, fetchImpl: f })).error, "NO_PRICE_TO_CHECK_STOP_TRY_AGAIN_IN_15S");
});

test("review: cancelling the stop of an open position needs explicit confirmation", async () => {
  const { ownerCancelGroup } = await import("../logic/trading/ironbeam/ownerOrders.js");
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -3, price: 7098 },
    orders: [{ orderId: "S1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "BUY", quantity: 3, stopPrice: 7105 }] });
  assert.equal((await ownerCancelGroup({ account: "LIVE", orderId: "S1" }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl })).error, "THIS_IS_YOUR_POSITION_STOP_CONFIRM_TO_CANCEL");
  assert.equal(b.st.orders[0].status, "NEW");
  assert.equal((await ownerCancelGroup({ account: "LIVE", orderId: "S1", confirmNoStop: true }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl })).ok, true);
});

test("review: two clicks at once can't pass the cap; an order not yet listed still counts", async () => {
  const b = broker();
  const slow = async (url, init) => {
    // Ironbeam doesn't list new orders yet: hide them from the order list.
    if (/\/order\/[^/]+\/[A-Z_]+$/.test(url)) return { ok: true, status: 200, text: async () => JSON.stringify({ orders: [] }) };
    return b.fetchImpl(url, init);
  };
  const go = () => ownerPlaceOrder({ ...SHORT, quantity: 2 }, { env: ENV, send: quiet, fetchImpl: slow });
  const [a, c] = await Promise.all([go(), go()]);
  assert.equal([a, c].filter((x) => x.ok).length, 1);
  assert.equal([a, c].find((x) => !x.ok).error, "TOTAL_OVER_CAP");
});

test("review: a timeout on place says 'may have been sent', and that order still counts", async () => {
  const b = broker();
  let first = true;
  const f = async (url, init) => {
    if (url.includes("/place") && first) { first = false; return { ok: false, status: 504, text: async () => "" }; }
    if (/\/order\/[^/]+\/[A-Z_]+$/.test(url)) return { ok: true, status: 200, text: async () => JSON.stringify({ orders: [] }) };
    return b.fetchImpl(url, init);
  };
  const r = await ownerPlaceOrder({ ...SHORT, quantity: 2 }, { env: ENV, send: quiet, fetchImpl: f });
  assert.equal(r.error, "UNCLEAR_MAY_HAVE_BEEN_SENT_CHECK_BEFORE_RESENDING");
  assert.equal(r.sent, 0); // per-contract orders (Dec 22): stopped at the first unclear one
  // The unclear 1-contract order still counts: 1 + 3 > cap 3.
  assert.equal((await ownerPlaceOrder({ ...SHORT, quantity: 3 }, { env: ENV, send: quiet, fetchImpl: f })).error, "TOTAL_OVER_CAP");
});

test("review: blank or bad size is an error, not 1 contract", async () => {
  const b = broker();
  assert.equal((await ownerPlaceOrder({ ...SHORT, quantity: "" }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl })).error, "SIZE_MUST_BE_A_WHOLE_NUMBER_1_OR_MORE");
  assert.equal((await ownerPlaceOrder({ ...SHORT, quantity: 1.5 }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl })).error, "SIZE_MUST_BE_A_WHOLE_NUMBER_1_OR_MORE");
});

test("edit one order: move ONE stop and ONE target; the other contract's stop is untouched", async () => {
  const { ownerEditOrder } = await import("../logic/trading/ironbeam/ownerOrders.js");
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -2, price: 7081 }, last: 7071,
    orders: [
      { orderId: "S1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: 7090 },
      { orderId: "S2", parentOrderId: "F1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: 7090 },
      { orderId: "T2", parentOrderId: "F1", exchSym: "XCME:MES.Z26", orderType: "LIMIT", status: "NEW", side: "BUY", quantity: 1, limitPrice: 7030.5 }] });
  const f = async (url, init) => {
    if (url.includes("/update/")) { const body = JSON.parse(init.body); const o = b.st.orders.find((x) => x.orderId === body.orderId); if (body.stopPrice !== undefined) o.stopPrice = body.stopPrice; if (body.limitPrice !== undefined) o.limitPrice = body.limitPrice; return { ok: true, status: 200, text: async () => "{}" }; }
    return b.fetchImpl(url, init);
  };
  const go = (orderId, price) => ownerEditOrder({ account: "LIVE", orderId, price }, { env: ENV, send: quiet, fetchImpl: f });
  assert.equal((await go("S2", 7085)).ok, true);
  assert.equal(b.st.orders.find((x) => x.orderId === "S1").stopPrice, 7090);
  assert.equal(b.st.orders.find((x) => x.orderId === "S2").stopPrice, 7085);
  assert.equal((await go("T2", 7040)).ok, true);
  assert.equal(b.st.orders.find((x) => x.orderId === "T2").limitPrice, 7040);
  assert.equal((await go("S1", 7065)).error, "BUY_STOP_MUST_BE_ABOVE_PRICE");
  assert.equal((await go("T2", 7080)).error, "BUY_TARGET_MUST_BE_BELOW_PRICE");
  assert.equal((await go("S1", 7085.1)).error, "PRICE_MUST_BE_ON_0.25_TICK");
  assert.equal((await go("ZZ", 7085)).error, "NO_WORKING_ORDER_WITH_THAT_ID");
});

test("status: open P/L of the position (SHORT 2 @ 7081, last 7071 = +10 pts = +$100)", async () => {
  const { ownerStatus } = await import("../logic/trading/ironbeam/ownerOrders.js");
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -2, price: 7081 }, last: 7071 });
  const st = await ownerStatus({ account: "LIVE", env: ENV, fetchImpl: b.fetchImpl });
  assert.equal(st.ok, true);
  assert.deepEqual(st.pnl[0], { symbol: "XCME:MES.Z26", side: "SHORT", quantity: 2, avgPrice: 7081, last: 7071, pointsEach: 10, openPnlUsd: 100, priceSource: "IRONBEAM", ironbeamFrozen: false, ironbeamLast: 7071 });
  assert.equal(st.totalOpenPnlUsd, 100);
  const flat = await ownerStatus({ account: "LIVE", env: ENV, fetchImpl: broker().fetchImpl });
  assert.equal(flat.totalOpenPnlUsd, 0);
});

test("review: waiting bracket stays in order; unreadable size refused; entry wording", async () => {
  const { ownerEditOrder } = await import("../logic/trading/ironbeam/ownerOrders.js");
  // BUY entry 7000 waiting, stop 6995, target 7010; market 7012.
  const b = broker({ last: 7012, orders: [
    { orderId: "E", exchSym: "XCME:MES.Z26", orderType: "LIMIT", status: "NEW", side: "BUY", quantity: 1, limitPrice: 7000 },
    { orderId: "ES", parentOrderId: "E", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "SELL", quantity: 1, stopPrice: 6995 },
    { orderId: "ET", parentOrderId: "E", exchSym: "XCME:MES.Z26", orderType: "LIMIT", status: "NEW", side: "SELL", quantity: 1, limitPrice: 7020 },
    { orderId: "Q0", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "SELL", quantity: 0, stopPrice: 6990 }] });
  const f = async (url, init) => {
    if (url.includes("/update/")) { const body = JSON.parse(init.body); const o = b.st.orders.find((x) => x.orderId === body.orderId); if (body.stopPrice !== undefined) o.stopPrice = body.stopPrice; if (body.limitPrice !== undefined) o.limitPrice = body.limitPrice; return { ok: true, status: 200, text: async () => "{}" }; }
    return b.fetchImpl(url, init);
  };
  const go = (orderId, price) => ownerEditOrder({ account: "DEMO", orderId, price }, { env: ENV, send: quiet, fetchImpl: f });
  assert.equal((await go("E", 6990)).error, "ENTRY_WOULD_PASS_ITS_OWN_STOP");
  assert.equal((await go("ES", 7005)).error, "STOP_WOULD_PASS_ITS_ENTRY");
  assert.equal((await go("ET", 6998)).error, "SELL_TARGET_MUST_BE_ABOVE_PRICE");
  assert.equal((await go("Q0", 6985)).error, "ORDER_SIZE_UNREADABLE_NOTHING_CHANGED");
  const ok = await go("E", 7002);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.match(ok.summary, /^entry /);
  assert.equal((await go("E", 7011.75)).error, "BUY_ENTRY_MUST_BE_BELOW_PRICE"); // bid 7011.75: never marketable
});

test("review: entry edit uses held stop/target too; no stop found = refused", async () => {
  const { ownerEditOrder } = await import("../logic/trading/ironbeam/ownerOrders.js");
  const b = broker({ last: 7012, orders: [
    { orderId: "E", exchSym: "XCME:MES.Z26", orderType: "LIMIT", status: "NEW", side: "BUY", quantity: 1, limitPrice: 7000 },
    { orderId: "ES", parentOrderId: "E", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "HELD", side: "SELL", quantity: 1, stopPrice: 6995 },
    { orderId: "N", exchSym: "XCME:MES.Z26", orderType: "LIMIT", status: "NEW", side: "BUY", quantity: 1, limitPrice: 7001 }] });
  const go = (orderId, price) => ownerEditOrder({ account: "DEMO", orderId, price }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal((await go("E", 6990)).error, "ENTRY_WOULD_PASS_ITS_OWN_STOP");
  assert.equal((await go("N", 6999)).error, "ENTRY_STOP_NOT_FOUND_NOTHING_CHANGED");
});

test("Dec 11 #2: a waiting order missing from ANY but listed under NEW still counts (cap refuses)", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -2, price: 7081 } });
  const waiting = { orderId: "W7086", exchSym: "XCME:MES.Z26", orderType: "LIMIT", status: "NEW", side: "SELL", quantity: 1, limitPrice: 7086 };
  const f = async (url, init) => {
    if (/\/order\/[^/]+\/ANY$/.test(url)) return { ok: true, status: 200, text: async () => JSON.stringify({ orders: [] }) };
    if (/\/order\/[^/]+\/NEW$/.test(url)) return { ok: true, status: 200, text: async () => JSON.stringify({ orders: [waiting] }) };
    return b.fetchImpl(url, init);
  };
  const r = await ownerPlaceOrder(SHORT, { env: ENV, send: quiet, fetchImpl: f });
  assert.equal(r.error, "TOTAL_OVER_CAP");
  assert.equal(r.alreadyOpen, 3);
});

test("an order with a status name we don't know counts as OPEN (fail safe)", async () => {
  const b = broker({ orders: [{ orderId: "H1", exchSym: "XCME:MES.Z26", orderType: "LIMIT", status: "HELD_BY_EXCHANGE", side: "SELL", quantity: 3, limitPrice: 7090 }] });
  assert.equal((await ownerPlaceOrder(SHORT, { env: ENV, send: quiet, fetchImpl: b.fetchImpl })).error, "TOTAL_OVER_CAP");
});

test("ticket ledger: a sent order Ironbeam never lists stays OPEN (unconfirmed) until filled/cancelled or dismissed", async () => {
  const { ownerStatus, ownerDismissSent } = await import("../logic/trading/ironbeam/ownerOrders.js");
  const b = broker();
  let hide = true;
  const f = async (url, init) => {
    if (hide && /\/order\/[^/]+\/[A-Z_]+$/.test(url)) return { ok: true, status: 200, text: async () => JSON.stringify({ orders: [] }) };
    return b.fetchImpl(url, init);
  };
  const first = await ownerPlaceOrder({ ...SHORT, quantity: 3 }, { env: ENV, send: quiet, fetchImpl: f });
  assert.equal(first.ok, true);
  _resetOwnerTicketMemory(); // 20 s memory gone (e.g. server restart): the disk ledger still counts it
  const st = await ownerStatus({ account: "LIVE", env: ENV, fetchImpl: f });
  // Per-contract orders (Dec 22): 3 contracts = 3 separate 1-contract orders.
  assert.equal(st.unconfirmed.length, 3);
  assert.deepEqual(st.unconfirmed.map((u) => u.qty), [1, 1, 1]);
  assert.equal((await ownerPlaceOrder(SHORT, { env: ENV, send: quiet, fetchImpl: f })).error, "TOTAL_OVER_CAP");
  // Ironbeam now shows them cancelled -> ledger clears itself.
  hide = false;
  for (const id of first.orderIds) b.st.orders.find((o) => o.orderId === id).status = "CANCELLED";
  const st2 = await ownerStatus({ account: "LIVE", env: ENV, fetchImpl: f });
  assert.equal(st2.unconfirmed.length, 0);
  // Dismiss path.
  hide = true;
  const again = await ownerPlaceOrder(SHORT, { env: ENV, send: quiet, fetchImpl: f });
  assert.equal(again.ok, true);
  assert.equal((await ownerDismissSent({ account: "LIVE", orderId: again.orderId }, { env: ENV })).ok, true);
  _resetOwnerTicketMemory();
  assert.equal((await ownerStatus({ account: "LIVE", env: ENV, fetchImpl: f })).unconfirmed.length, 0);
});

test("HOLD #1: cancel answered PENDING_CANCEL -> Close still closes (and alerts), never leaves the position without a stop", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -1, price: 7081 },
    orders: [{ orderId: "S1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: 7090 }] });
  const alerts = [];
  const f = async (url, init) => {
    if (url.includes("/cancel/")) { b.st.orders[0].status = "PENDING_CANCEL"; return { ok: true, status: 200, text: async () => "{}" }; }
    return b.fetchImpl(url, init);
  };
  const r = await ownerClosePosition({ account: "LIVE" }, { env: ENV, send: async (m) => { alerts.push(m.title); }, fetchImpl: f, pollMs: 0 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(b.st.position, null);
  assert.ok(alerts.some((t) => /still cancelling/.test(t)));
});

test("HOLD #1b: a finished row with an odd status (CALCULATED) doesn't block Close", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -1, price: 7081 },
    orders: [{ orderId: "S1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: 7090 },
      { orderId: "OLD", exchSym: "XCME:MES.Z26", orderType: "LIMIT", status: "CALCULATED", side: "BUY", quantity: 1, limitPrice: 7030 }] });
  const r = await ownerClosePosition({ account: "LIVE" }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl, pollMs: 0 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(b.st.position, null);
});

test("HOLD #2: a stop being cancelled is NOT protection (Protect adds one)", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.Z26", side: "SHORT", quantity: -1, price: 7081 }, last: 7080,
    orders: [{ orderId: "S1", exchSym: "XCME:MES.Z26", orderType: "STOP", status: "PENDING_CANCEL", side: "BUY", quantity: 1, stopPrice: 7090 }] });
  const r = await ownerProtectPosition({ account: "LIVE", stopPrice: 7090 }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.quantity, 1);
});

test("HOLD #3: an unconfirmed order in another contract month still counts toward the LIVE cap", async () => {
  const b = broker();
  const hide = async (url, init) => (/\/order\/[^/]+\/[A-Z_]+$/.test(url) ? { ok: true, status: 200, text: async () => JSON.stringify({ orders: [] }) } : b.fetchImpl(url, init));
  assert.equal((await ownerPlaceOrder({ ...SHORT, quantity: 2 }, { env: ENV, send: quiet, fetchImpl: hide })).ok, true);
  _resetOwnerTicketMemory();
  assert.equal((await ownerPlaceOrder({ ...SHORT, contract: "MESH27", quantity: 2 }, { env: ENV, send: quiet, fetchImpl: hide })).error, "TOTAL_OVER_CAP");
});

test("Dec 15: Ironbeam shows the OLD stop on the first read-back -> still confirmed after a re-read", async () => {
  const b = broker({ position: { exchSym: "XCME:MES.H27", side: "LONG", quantity: 2, price: 7015 },
    orders: [{ orderId: "S1", exchSym: "XCME:MES.H27", orderType: "STOP", status: "NEW", side: "SELL", quantity: 2, stopPrice: 6970 }] });
  let pending = null, reads = 0;
  const f = async (url, init) => {
    if (url.includes("/update/")) { pending = JSON.parse(init.body).stopPrice; reads = 0; return { ok: true, status: 200, text: async () => "{}" }; }
    if (pending !== null && /\/order\/[^/]+\/ANY$/.test(url)) {
      reads++;
      if (reads >= 2) { b.st.orders[0].stopPrice = pending; pending = null; } // shows up on the 2nd read
    }
    return b.fetchImpl(url, init);
  };
  const r = await ownerMoveStop({ account: "LIVE", stopPrice: 7005 }, { env: ENV, send: quiet, fetchImpl: f });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(b.st.orders[0].stopPrice, 7005);
});

test("Dec 22: 3 contracts go out as 3 separate 1-contract brackets, each with the same stop and target", async () => {
  const b = broker();
  const r = await ownerPlaceOrder({ ...SHORT, quantity: 3 }, { env: ENV, send: quiet, fetchImpl: b.fetchImpl });
  assert.equal(r.ok, true, JSON.stringify(r));
  const places = b.st.calls.filter((c) => c.url.includes("/place"));
  assert.equal(places.length, 3);
  for (const p of places) { assert.equal(p.body.quantity, 1); assert.equal(p.body.stopLoss, 7111); assert.equal(p.body.takeProfit, 7030); }
  assert.equal(r.orderIds.length, 3);
});

test("Dec 22: second of 3 refused -> stops there, reports 1 of 3 sent", async () => {
  const b = broker();
  let n = 0;
  const f = async (url, init) => {
    if (url.includes("/place") && ++n === 2) return { ok: false, status: 400, text: async () => JSON.stringify({ error: "rejected" }) };
    return b.fetchImpl(url, init);
  };
  const r = await ownerPlaceOrder({ ...SHORT, quantity: 3 }, { env: ENV, send: quiet, fetchImpl: f });
  assert.equal(r.error, "PARTLY_SENT");
  assert.equal(r.sent, 1);
  assert.equal(n, 2);
});
