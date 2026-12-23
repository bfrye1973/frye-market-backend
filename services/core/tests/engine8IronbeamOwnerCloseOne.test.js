// Owner ticket: close ONE contract by its own bracket (owner Dec 22 2026). Synthetic prices only.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "owner-closeone-"));
import { ownerCloseOne, _resetOwnerTicketMemory } from "../logic/trading/ironbeam/ownerOrders.js";

const ENV = { ENGINE8_PAPER_DATA_DIR: TMP, OWNER_ORDER_TICKET_ENABLED: "1", IRONBEAM_LIVE_USERNAME: "lu", IRONBEAM_LIVE_PASSWORD: "lp", IRONBEAM_LIVE_API_KEY: "lk", IRONBEAM_LIVE_CONFIRMED: "YES" };
const quiet = async () => ({ ok: true });
const SYM = "XCME:MES.H99";
beforeEach(() => { _resetOwnerTicketMemory(); fs.rmSync(path.join(TMP, "ironbeam"), { recursive: true, force: true }); });

const bracket = (n, stop, tgt) => ({ orderId: `E${n}`, exchSym: SYM, orderType: "LIMIT", status: "FILLED", side: "SELL", quantity: 1, limitPrice: 2094,
  childOrders: [{ orderId: `E${n}-SL`, parentOrderId: `E${n}`, exchSym: SYM, orderType: "STOP", status: "NEW", side: "BUY", quantity: 1, stopPrice: stop },
    { orderId: `E${n}-TP`, parentOrderId: `E${n}`, exchSym: SYM, orderType: "LIMIT", status: "NEW", side: "BUY", quantity: 1, limitPrice: tgt }] });

function broker({ qty = -3, failMarket = 0, stuckCancel = false, stopFillsOnCancel = false, otherFillsOnCancel = null } = {}) {
  const st = { qty, calls: [], orders: [bracket(1, 2120, 2073), bracket(2, 2115, 2060), bracket(3, 2110, 2050)] };
  const all = () => st.orders.flatMap((o) => [o, ...(o.childOrders || [])]);
  let n = 0;
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    st.calls.push({ url, body });
    const json = (s, d) => ({ ok: s < 300, status: s, text: async () => JSON.stringify(d) });
    if (url.endsWith("/auth")) return json(200, { token: "t" });
    if (url.includes("/market/quotes")) return json(200, { Quotes: [{ s: SYM, l: 2090, b: 2089.75, a: 2090 }] });
    if (url.includes("/positions")) return json(200, { positions: st.qty ? [{ exchSym: SYM, side: st.qty < 0 ? "SHORT" : "LONG", quantity: st.qty, price: 2094 }] : [] });
    if (/\/order\/[^/]+\/[A-Z_]+$/.test(url)) return json(200, { orders: st.orders });
    if (url.includes("/place")) {
      const id = "N" + ++n;
      if (body.orderType === "1") {
        if (failMarket) return json(failMarket, { error: "rejected" });
        st.qty += body.side === "BUY" ? body.quantity : -body.quantity;
        return json(200, { orderId: id });
      }
      st.orders.push({ orderId: id, exchSym: SYM, orderType: "STOP", status: "NEW", side: body.side, quantity: body.quantity, stopPrice: body.stopPrice });
      return json(200, { orderId: id });
    }
    if (url.includes("/cancel/")) {
      const id = decodeURIComponent(url.split("/cancel/")[1]);
      if (stopFillsOnCancel && st.qty && !st.filledOnce) { st.filledOnce = true; st.qty += 1; const own = all().find((o) => o.orderId === id); if (own && own.orderType === "STOP") { own.status = "FILLED"; return json(200, {}); } }
      if (otherFillsOnCancel && st.qty) { const o = all().find((x) => x.orderId === otherFillsOnCancel); if (o && o.status === "NEW") { o.status = "FILLED"; st.qty += 1; } }
      if (!stuckCancel) for (const o of all()) if (o.orderId === id) o.status = "CANCELLED";
      return json(200, {});
    }
    return json(404, {});
  };
  const live = () => all().filter((o) => o.status === "NEW");
  return { st, fetchImpl, live, markets: () => st.calls.filter((c) => c.url.includes("/place") && c.body.orderType === "1") };
}
const go = (b, id, env = ENV) => ownerCloseOne({ account: "LIVE", orderId: id }, { env, send: quiet, fetchImpl: b.fetchImpl, pollMs: 0 });

test("close contract 2 of 3: only its stop+target cancelled, BUY 1, others untouched", async () => {
  const b = broker();
  const r = await go(b, "E2");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(b.st.qty, -2);
  assert.deepEqual(b.markets().map((c) => [c.body.side, c.body.quantity]), [["BUY", 1]]);
  assert.deepEqual(b.live().map((o) => o.orderId).sort(), ["E1-SL", "E1-TP", "E3-SL", "E3-TP"]);
  assert.equal(b.st.calls.filter((c) => c.url.includes("/cancel/")).length, 2);
});

test("market clearly refused: that contract's stop put back, others untouched", async () => {
  const b = broker({ failMarket: 400 });
  const r = await go(b, "E1");
  assert.equal(r.error, "CLOSE_REFUSED_STOP_PUT_BACK", JSON.stringify(r));
  assert.equal(b.st.qty, -3);
  assert.equal(b.live().filter((o) => o.orderType === "STOP").length, 3);
});

test("market unclear (5xx): no extra stop, loud error", async () => {
  const b = broker({ failMarket: 500 });
  const r = await go(b, "E1");
  assert.equal(r.error, "CLOSE_UNCLEAR_CHECK_POSITION_MAY_HAVE_NO_STOP");
  assert.equal(b.live().filter((o) => o.orderType === "STOP").length, 2);
});

test("stop cancel stuck: nothing bought", async () => {
  const b = broker({ stuckCancel: true });
  assert.equal((await go(b, "E1")).error, "OLD_STOP_NOT_GONE_NOTHING_SENT_CHECK_IRONBEAM");
  assert.equal(b.markets().length, 0);
});

test("position changed during the cancel (that contract filled): nothing sent", async () => {
  const b = broker({ stopFillsOnCancel: true });
  const r = await go(b, "E1");
  assert.equal(b.markets().length, 0);
  assert.equal(r.alreadyClosed, true, JSON.stringify(r));
  assert.equal(r.ok, true);
  assert.equal(b.live().filter((o) => o.orderType === "STOP").length, 2); // no extra stop
});

test("refusals change nothing", async () => {
  const b = broker();
  assert.equal((await go(b, "NOPE")).error, "NOT_A_ONE_CONTRACT_BRACKET_USE_CLOSE_N_NOTHING_CHANGED");
  assert.equal((await go(b, "")).error, "ORDER_ID_REQUIRED");
  assert.equal((await go(broker({ qty: 0 }), "E1")).error, "NO_OPEN_POSITION");
  assert.equal((await go(b, "E1", { ...ENV, OWNER_ORDER_TICKET_ENABLED: "0" })).error, "OWNER_ORDER_TICKET_DISABLED");
  assert.equal(b.st.calls.filter((c) => c.url.includes("/cancel/") || c.url.includes("/place")).length, 0);
});

test("review: ANOTHER contract's stop fills during the cancel -> not 'already closed'; this contract's stop put back", async () => {
  const b = broker({ otherFillsOnCancel: "E3-SL" });
  const r = await go(b, "E1");
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.equal(r.error, "POSITION_CHANGED_NOTHING_SENT_STOP_PUT_BACK_CHECK");
  assert.equal(b.markets().length, 0);
  assert.equal(b.st.qty, -2);
  // 2 contracts open, 2 stops: E2's own + the one put back for E1 at 2120.
  const stops = b.live().filter((o) => o.orderType === "STOP");
  assert.equal(stops.length, 2);
  assert.ok(stops.some((o) => o.stopPrice === 2120));
});
