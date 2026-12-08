// Ironbeam order client (issue #629). A local stub of the documented v2 API; no network,
// no credentials, no market data.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {
  createIronbeamClient, ironbeamConfig, mesExchSymFromContract, placeStrategy1Brackets,
  findBracketStopChild, IRONBEAM_MAX_CONTRACTS,
} from "../logic/trading/ironbeam/ironbeamOrderClient.js";

async function stub() {
  const calls = [];
  const orders = [];
  let n = 0, tokenIssued = 0, expireNext = false;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const b = body ? JSON.parse(body) : null;
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization || null, body: b });
      const send = (code, data) => { res.statusCode = code; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(data)); };
      if (req.url === "/v2/auth" && req.method === "POST") {
        if (b?.password !== "pw") return send(401, { error: "bad" });
        tokenIssued++; return send(200, { token: "T" + tokenIssued });
      }
      if (!req.headers.authorization) return send(401, {});
      if (expireNext) { expireNext = false; return send(401, {}); }
      let m;
      if ((m = req.url.match(/^\/v2\/order\/([^/]+)\/place$/)) && req.method === "POST") {
        const id = "O" + ++n;
        const sl = { orderId: id + "-SL", parentOrderId: id, orderType: "3", stopPrice: b.stopLoss, quantity: b.quantity, status: "NEW" };
        const tp = { orderId: id + "-TP", parentOrderId: id, orderType: "2", limitPrice: b.takeProfit, quantity: b.quantity, status: "NEW" };
        orders.push({ orderId: id, orderType: "1", status: "FILLED", childOrders: [sl, tp] }, sl, tp);
        return send(200, { orderId: id, strategyId: 100 + n, status: "OK" });
      }
      if ((m = req.url.match(/^\/v2\/order\/([^/]+)\/update\/(.+)$/)) && req.method === "PUT") {
        const o = orders.find((x) => x.orderId === decodeURIComponent(m[2]));
        if (!o) return send(400, { error: "ORDER_NOT_FOUND" });
        if (b.stopPrice !== undefined && !o.ignoreUpdates) o.stopPrice = b.stopPrice;
        return send(200, { orders: [o] });
      }
      if ((m = req.url.match(/^\/v2\/order\/([^/]+)\/cancel\/(.+)$/)) && req.method === "DELETE") {
        const o = orders.find((x) => x.orderId === decodeURIComponent(m[2]));
        if (o) o.status = "CANCELLED";
        return send(200, { status: "OK" });
      }
      if ((m = req.url.match(/^\/v2\/order\/([^/]+)\/ANY$/)) && req.method === "GET") return send(200, { orders });
      if (req.url.match(/^\/v2\/account\/[^/]+\/positions$/)) return send(200, { accountId: "A1", positions: [{ exchSym: "XCME:MES.Z26", quantity: 2, side: "LONG", price: 7344.75 }] });
      if (req.url.match(/^\/v2\/account\/[^/]+\/fills$/)) return send(200, { fills: [{ orderId: "O1", fillPrice: 7344.75, fillQuantity: 1 }] });
      return send(404, {});
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    calls, orders, server, base: `http://127.0.0.1:${server.address().port}/v2`,
    expireToken: () => { expireNext = true; },
  };
}

const envFor = (base, extra = {}) => ({
  IRONBEAM_DEMO_ORDERS_ENABLED: "1", IRONBEAM_DEMO_ACCOUNT_ID: "A1", IRONBEAM_DEMO_USERNAME: "u", IRONBEAM_DEMO_PASSWORD: "pw",
  IRONBEAM_DEMO_API_KEY: "k", IRONBEAM_DEMO_BASE_URL_OVERRIDE: base, ...extra,
});

test("config: two accounts, each with its own switch; live needs two settings", () => {
  const off = ironbeamConfig({});
  assert.equal(off.account, "DEMO");
  assert.equal(off.enabled, false);
  assert.equal(off.baseUrl, "https://demo.ironbeamapi.com/v2");
  const demo = ironbeamConfig({ IRONBEAM_DEMO_ORDERS_ENABLED: "1", IRONBEAM_DEMO_USERNAME: "12345" });
  assert.equal(demo.enabled, true);
  assert.equal(demo.accountId, "12345", "account ID defaults to the username");
  const half = ironbeamConfig({ IRONBEAM_LIVE_ORDERS_ENABLED: "1" }, "LIVE");
  assert.equal(half.enabled, false);
  assert.equal(half.liveRequestedButNotConfirmed, true);
  const live = ironbeamConfig({ IRONBEAM_LIVE_ORDERS_ENABLED: "1", IRONBEAM_LIVE_CONFIRMED: "YES" }, "LIVE");
  assert.equal(live.enabled, true);
  assert.equal(live.baseUrl, "https://live.ironbeamapi.com/v2");
  assert.equal(ironbeamConfig({ IRONBEAM_DEMO_ORDERS_ENABLED: "1", LIVE_TRADING_ENABLED: "1" }, "LIVE").enabled, false,
    "the generic LIVE_TRADING_ENABLED setting is never read");
  assert.equal(IRONBEAM_MAX_CONTRACTS, 3);
  assert.equal(ironbeamConfig({}, "DEMO").contracts, 3, "DEMO copies PAPER: 3 MES");
  assert.equal(ironbeamConfig({}, "LIVE").contracts, 2, "LIVE real money: 2 MES");
});

test("contract mapping to MES", () => {
  assert.equal(mesExchSymFromContract("ESZ6"), "XCME:MES.Z26");
  assert.equal(mesExchSymFromContract("MESH27"), "XCME:MES.H27");
  assert.equal(mesExchSymFromContract("NQZ6"), null);
  assert.equal(mesExchSymFromContract(""), null);
});

test("guards: nothing is sent when disabled, live unconfirmed, or credentials missing", async () => {
  const s = await stub();
  try {
    for (const env of [
      envFor(s.base, { IRONBEAM_DEMO_ORDERS_ENABLED: "0" }),
      envFor(s.base, { IRONBEAM_DEMO_PASSWORD: "" }),
      envFor(s.base, { IRONBEAM_DEMO_ACCOUNT_ID: "", IRONBEAM_DEMO_USERNAME: "" }),
    ]) {
      const c = createIronbeamClient({ env });
      const r = await c.placeMarketBracket({ exchSym: "XCME:MES.Z26", side: "BUY", stopLoss: 7306.75, takeProfit: 7411 });
      assert.equal(r.ok, false);
    }
    const liveOff = createIronbeamClient({ env: envFor(s.base, { IRONBEAM_LIVE_ORDERS_ENABLED: "1" }), account: "LIVE" });
    assert.equal((await liveOff.getPositions()).ok, false, "live without IRONBEAM_LIVE_CONFIRMED=YES sends nothing");
    assert.equal(s.calls.length, 0, "no request reached Ironbeam");
  } finally { s.server.close(); }
});

test("order checks: MES only, max 3 contracts on DEMO (2 on LIVE), bracket never reversed", async () => {
  const s = await stub();
  try {
    const c = createIronbeamClient({ env: envFor(s.base) });
    assert.equal((await c.placeMarketBracket({ exchSym: "XCME:ES.Z26", side: "BUY", stopLoss: 1, takeProfit: 2 })).error, "IRONBEAM_SYMBOL_NOT_MES");
    assert.equal((await c.placeMarketBracket({ exchSym: "XCME:MES.Z26", side: "BUY", quantity: 4, stopLoss: 1, takeProfit: 2 })).error, "IRONBEAM_QUANTITY_OVER_CAP");
    assert.equal((await c.placeMarketBracket({ exchSym: "XCME:MES.Z26", side: "BUY", stopLoss: 7411, takeProfit: 7306.75 })).error, "IRONBEAM_BRACKET_PRICES_REVERSED");
    assert.equal((await c.placeMarketBracket({ exchSym: "XCME:MES.Z26", side: "SELL", stopLoss: 7300, takeProfit: 7400 })).error, "IRONBEAM_BRACKET_PRICES_REVERSED");
    assert.equal(s.calls.length, 0);
  } finally { s.server.close(); }
});

test("Strategy 1 entry: two 1-contract MARKET brackets (A -> P1, B -> P2), same stop; secrets never in output", async () => {
  const s = await stub();
  try {
    const c = createIronbeamClient({ env: envFor(s.base) });
    const r = await placeStrategy1Brackets(c, { direction: "LONG", contract: "ESZ6", stop: 7306.75, targets: [7411, 7424.5] });
    assert.equal(r.ok, true, JSON.stringify(r));
    const places = s.calls.filter((x) => x.url.endsWith("/place"));
    assert.equal(places.length, 2);
    for (const p of places) {
      assert.equal(p.body.exchSym, "XCME:MES.Z26");
      assert.equal(p.body.side, "BUY");
      assert.equal(p.body.quantity, 1);
      assert.equal(p.body.orderType, "1", "MARKET");
      assert.equal(p.body.stopLoss, 7306.75);
      assert.equal(p.auth, "Bearer T1");
    }
    assert.deepEqual(places.map((p) => p.body.takeProfit), [7411, 7424.5]);
    assert.ok(!JSON.stringify(r).includes("pw") && !JSON.stringify(r).includes("T1"), "no password or token in results");
  } finally { s.server.close(); }
});

test("move stop: updates the bracket's STOP child and confirms by reading it back", async () => {
  const s = await stub();
  try {
    const c = createIronbeamClient({ env: envFor(s.base) });
    const placed = await placeStrategy1Brackets(c, { direction: "LONG", contract: "ESZ6", stop: 7306.75, targets: [7411, 7424.5] });
    const all = await c.getOrders("ANY");
    const stopA = findBracketStopChild(all.orders, placed.placed[0].orderId);
    assert.equal(stopA.orderId, "O1-SL");
    const moved = await c.moveStop({ orderId: stopA.orderId, quantity: 1, stopPrice: 7344.75 });
    assert.equal(moved.ok, true, JSON.stringify(moved));
    assert.equal(s.orders.find((o) => o.orderId === "O1-SL").stopPrice, 7344.75);
    // Ironbeam answers 200 but the stop did not change: NOT confirmed.
    s.orders.find((o) => o.orderId === "O2-SL").ignoreUpdates = true;
    const silent = await c.moveStop({ orderId: "O2-SL", quantity: 1, stopPrice: 7344.75 });
    assert.equal(silent.ok, false);
    assert.equal(silent.error, "IRONBEAM_MOVE_STOP_NOT_CONFIRMED");
  } finally { s.server.close(); }
});

test("token expiry: one re-login, then the call succeeds; positions, fills, cancel", async () => {
  const s = await stub();
  try {
    const c = createIronbeamClient({ env: envFor(s.base) });
    assert.equal((await c.getPositions()).positions[0].quantity, 2);
    s.expireToken();
    const fills = await c.getFills();
    assert.equal(fills.ok, true);
    assert.equal(s.calls.filter((x) => x.url === "/v2/auth").length, 2);
    await placeStrategy1Brackets(c, { direction: "SHORT", contract: "ESZ6", stop: 7464, targets: [7378.5, 7352] });
    assert.equal((await c.cancelOrder("O1-TP")).ok, true);
    assert.equal(s.orders.find((o) => o.orderId === "O1-TP").status, "CANCELLED");
  } finally { s.server.close(); }
});

test("network failure never throws", async () => {
  const c = createIronbeamClient({ env: envFor("http://127.0.0.1:9/v2") });
  const r = await c.getPositions();
  assert.equal(r.ok, false);
});

test("MES tick rounding never makes the real order worse than PAPER", async () => {
  const { toMesTick } = await import("../logic/trading/ironbeam/ironbeamOrderClient.js");
  assert.equal(toMesTick(7017.5, "SHORT"), 7017.5);      // already on a tick
  assert.equal(toMesTick(7017.6, "SHORT"), 7017.75);     // SHORT rounds up
  assert.equal(toMesTick(7017.6, "LONG"), 7017.5);       // LONG rounds down
  assert.equal(toMesTick(6980.13, "SHORT"), 6980.25);
  assert.equal(toMesTick(null, "LONG"), null);
});

test("orders list is flattened: nested bracket children are found (stop read-back)", async () => {
  const { flattenOrders } = await import("../logic/trading/ironbeam/ironbeamOrderClient.js");
  const flat = flattenOrders([{ orderId: "P", childOrders: [{ orderId: "P-SL", stopPrice: 7300 }] }, { orderId: "Q" }]);
  assert.deepEqual(flat.map((o) => o.orderId), ["P", "P-SL", "Q"]);
  assert.deepEqual(flattenOrders(null), []);
});
