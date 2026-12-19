// Ironbeam mirror (#629): entry after a PAPER fill, stops follow PAPER (only tighter),
// reconciliation, kill switch. Local stub of the documented Ironbeam v2 API; no network,
// no credentials, no market data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { mirrorPaperEntry, syncIronbeamMirrors, readMirrorState, runIronbeamKillSwitch, positionSide } from "../logic/trading/ironbeam/ironbeamMirror.js";

async function ironbeamStub() {
  const calls = [];
  const orders = [];
  const positions = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const b = body ? JSON.parse(body) : null;
      calls.push({ method: req.method, url: req.url, body: b });
      const send = (code, data) => { res.statusCode = code; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(data)); };
      let m;
      if (req.url === "/v2/auth") return send(200, { token: "T" });
      if ((m = req.url.match(/\/order\/[^/]+\/place$/))) {
        if (stubState.failPlaceAfter !== null && n >= stubState.failPlaceAfter) {
          if (stubState.unclearAccept) { // 502 back, but Ironbeam did take the order
            stubState.failPlaceAfter = null; stubState.unclearAccept = false;
            const id = "O" + ++n;
            orders.push({ orderId: id + "-SL", parentOrderId: id, exchSym: b.exchSym, orderType: "3", stopPrice: b.stopLoss, quantity: 1, status: "NEW" });
            const p = positions.find((x) => x.exchSym === b.exchSym); if (p) p.quantity += 1; else positions.push({ exchSym: b.exchSym, quantity: 1, side: b.side === "BUY" ? "LONG" : "SHORT" });
            return send(502, { error: "bad gateway" });
          }
          return send(400, { error: "rejected" });
        }
        const id = "O" + ++n;
        if (b.stopLoss !== undefined) {
          const sl = { orderId: id + "-SL", parentOrderId: id, exchSym: b.exchSym, orderType: "3", stopPrice: b.stopLoss, quantity: b.quantity, status: "NEW" };
          const tp = { orderId: id + "-TP", parentOrderId: id, exchSym: b.exchSym, orderType: "2", limitPrice: b.takeProfit, quantity: b.quantity, status: "NEW" };
          orders.push({ orderId: id, orderType: "1", status: "FILLED" }, sl, tp);
          const p = positions.find((x) => x.exchSym === b.exchSym);
          if (p) p.quantity += b.quantity; else positions.push({ exchSym: b.exchSym, quantity: b.quantity, side: b.side === "BUY" ? "LONG" : "SHORT" });
        } else {
          orders.push({ orderId: id, orderType: "1", status: "FILLED", flatten: true, side: b.side, quantity: b.quantity });
          const p = positions.find((x) => x.exchSym === b.exchSym);
          // Ironbeam-style: positive size + side. A flatten on the wrong side ADDS to the position.
          if (p) { const closes = (p.side === "LONG") === (b.side === "SELL"); p.quantity += closes ? -b.quantity : b.quantity; }
        }
        return send(200, { orderId: id, strategyId: n, status: "OK" });
      }
      if ((m = req.url.match(/\/order\/[^/]+\/update\/(.+)$/))) {
        const o = orders.find((x) => x.orderId === decodeURIComponent(m[1]));
        if (o && !stubState.ignoreUpdates) o.stopPrice = b.stopPrice;
        return send(200, { orders: [o] });
      }
      if ((m = req.url.match(/\/order\/[^/]+\/cancel\/(.+)$/))) {
        const o = orders.find((x) => x.orderId === decodeURIComponent(m[1]));
        if (o) o.status = "CANCELLED";
        return send(200, {});
      }
      if (req.url.match(/\/order\/[^/]+\/ANY$/)) return send(200, { orders });
      if (req.url.match(/\/positions$/)) return send(200, { positions: positions.filter((p) => p.quantity > 0) });
      return send(404, {});
    });
  });
  const stubState = { failPlaceAfter: null, ignoreUpdates: false, unclearAccept: false };
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { calls, orders, positions, server, stubState, base: `http://127.0.0.1:${server.address().port}/v2` };
}

function setup(base, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e8-ib-mirror-"));
  const env = {
    ENGINE8_PAPER_DATA_DIR: dir, IRONBEAM_DEMO_ORDERS_ENABLED: "1", IRONBEAM_DEMO_USERNAME: "DEMO123",
    IRONBEAM_DEMO_PASSWORD: "pw", IRONBEAM_DEMO_API_KEY: "k", IRONBEAM_DEMO_BASE_URL_OVERRIDE: base, ...extra,
  };
  const alerts = [];
  const send = async (m) => { alerts.push(m); return { ok: true }; };
  return { dir, env, alerts, send };
}
const NOW = Date.parse("2026-12-07T15:00:00Z");
const entry = (over = {}) => ({ paperKey: "K1", direction: "LONG", contract: "ESZ6", stop: 7306.75, p1: 7411, p2: 7424.5, p3: 7437.25, paperFilledAt: new Date(NOW - 20000).toISOString(), nowMs: NOW, ...over });

test("off by default: no account switch on -> nothing sent, nothing written", async () => {
  const s = await ironbeamStub();
  const { dir, alerts, send } = setup(s.base);
  try {
    const env = { ENGINE8_PAPER_DATA_DIR: dir, IRONBEAM_DEMO_USERNAME: "x", IRONBEAM_DEMO_PASSWORD: "y", IRONBEAM_DEMO_API_KEY: "z",
      IRONBEAM_LIVE_ORDERS_ENABLED: "1", LIVE_TRADING_ENABLED: "1", IRONBEAM_DEMO_BASE_URL_OVERRIDE: s.base };
    assert.deepEqual(await mirrorPaperEntry({ ...entry(), env, send }), []);
    assert.deepEqual(await syncIronbeamMirrors({ env, send }), []);
    assert.equal(s.calls.length, 0);
    assert.equal(alerts.length, 0);
  } finally { s.server.close(); }
});

test("entry: 3 x 1-contract MARKET brackets on DEMO (P1 / P2 / P3, same stop); never twice; one trade at a time; never late", async () => {
  const s = await ironbeamStub();
  const { env, alerts, send } = setup(s.base);
  try {
    const r = await mirrorPaperEntry({ ...entry(), env, send });
    assert.deepEqual(r.map((x) => [x.account, x.status]), [["DEMO", "OPEN"]]);
    const places = s.calls.filter((c) => c.url.endsWith("/place"));
    assert.equal(places.length, 3);
    assert.deepEqual(places.map((p) => [p.body.side, p.body.quantity, p.body.stopLoss, p.body.takeProfit, p.body.exchSym]),
      [["BUY", 1, 7306.75, 7411, "XCME:MES.Z26"], ["BUY", 1, 7306.75, 7424.5, "XCME:MES.Z26"], ["BUY", 1, 7306.75, 7437.25, "XCME:MES.Z26"]]);
    assert.match(alerts.at(-1).title, /DEMO: LONG 3 MES entered/);
    assert.equal(alerts.at(-1).priority, 1);
    assert.equal(readMirrorState(env, "DEMO").trades.K1.status, "OPEN");
    // same PAPER fill again -> no second entry
    assert.equal((await mirrorPaperEntry({ ...entry(), env, send }))[0].skipped, "ALREADY_MIRRORED");
    // another PAPER trade while one is open -> not mirrored, alerted
    assert.equal((await mirrorPaperEntry({ ...entry({ paperKey: "K2" }), env, send }))[0].skipped, "POSITION_ALREADY_OPEN");
    // a fill older than 2 minutes is never chased
    const late = setup(s.base);
    assert.equal((await mirrorPaperEntry({ ...entry({ paperFilledAt: new Date(NOW - 180000).toISOString() }), env: late.env, send: late.send }))[0].skipped, "PAPER_FILL_TOO_OLD");
    assert.equal(s.calls.filter((c) => c.url.endsWith("/place")).length, 3, "still only the first three orders");
  } finally { s.server.close(); }
});

test("partial entry: bracket B rejected -> PARTIAL, alert, contract 1 keeps its own stop", async () => {
  const s = await ironbeamStub();
  s.stubState.failPlaceAfter = 1;
  const { env, alerts, send } = setup(s.base);
  try {
    const r = await mirrorPaperEntry({ ...entry(), env, send });
    assert.equal(r[0].status, "PARTIAL");
    assert.match(alerts.at(-1).title, /only 1 of 3/);
  } finally { s.server.close(); }
});

test("stops follow PAPER: only tighter, confirmed by read-back; a failed move keeps the old stop and alerts", async () => {
  const s = await ironbeamStub();
  const { env, alerts, send } = setup(s.base);
  try {
    await mirrorPaperEntry({ ...entry(), env, send });
    // halfway to P1 -> PAPER stop = breakeven 7344.75
    await syncIronbeamMirrors({ paperStops: { K1: { stop: 7344.75, paperStatus: "OPEN" } }, env, send });
    assert.deepEqual(s.orders.filter((o) => o.orderType === "3").map((o) => o.stopPrice), [7344.75, 7344.75, 7344.75]);
    assert.match(alerts.at(-1).title, /stop moved to 7344.75/);
    // a looser PAPER stop is never applied
    const before = s.calls.length;
    await syncIronbeamMirrors({ paperStops: { K1: { stop: 7330, paperStatus: "OPEN" } }, env, send });
    assert.equal(s.calls.filter((c, i) => i >= before && c.url.includes("/update/")).length, 0);
    // Ironbeam does not apply the update -> not confirmed: alert, recorded stop unchanged
    s.stubState.ignoreUpdates = true;
    await syncIronbeamMirrors({ paperStops: { K1: { stop: 7370.25, paperStatus: "OPEN" } }, env, send });
    assert.match(alerts.at(-1).title, /STOP MOVE FAILED/);
    assert.equal(readMirrorState(env, "DEMO").trades.K1.currentStop, 7344.75);
    // next cycle it works -> profit lock applied
    s.stubState.ignoreUpdates = false;
    await syncIronbeamMirrors({ paperStops: { K1: { stop: 7370.25, paperStatus: "OPEN" } }, env, send });
    assert.equal(readMirrorState(env, "DEMO").trades.K1.currentStop, 7370.25);
  } finally { s.server.close(); }
});

test("reconcile: position without a working stop -> ATTENTION alert; flat with no stops -> CLOSED", async () => {
  const s = await ironbeamStub();
  const { env, alerts, send } = setup(s.base);
  try {
    await mirrorPaperEntry({ ...entry(), env, send });
    for (const o of s.orders) if (o.orderType === "3") o.status = "CANCELLED";
    await syncIronbeamMirrors({ paperStops: {}, env, send });
    assert.match(alerts.at(-1).title, /POSITION WITHOUT STOP/);
    assert.equal(readMirrorState(env, "DEMO").trades.K1.status, "ATTENTION");
    // position later flat (closed at Ironbeam) -> CLOSED
    s.positions[0].quantity = 0;
    await syncIronbeamMirrors({ paperStops: {}, env, send });
    assert.equal(readMirrorState(env, "DEMO").trades.K1.status, "CLOSED");
  } finally { s.server.close(); }
});

test("interrupted entry (PLACING) is never retried; it is flagged for the owner", async () => {
  const s = await ironbeamStub();
  const { env, alerts, send } = setup(s.base);
  try {
    fs.mkdirSync(path.join(env.ENGINE8_PAPER_DATA_DIR, "ironbeam"), { recursive: true });
    fs.writeFileSync(path.join(env.ENGINE8_PAPER_DATA_DIR, "ironbeam", "demo-mirror.json"),
      JSON.stringify({ trades: { K9: { status: "PLACING", direction: "LONG", stop: 7300 } } }));
    await syncIronbeamMirrors({ paperStops: {}, env, send });
    assert.equal(readMirrorState(env, "DEMO").trades.K9.status, "ATTENTION");
    assert.match(alerts.at(-1).title, /entry state unknown/);
    assert.equal(s.calls.filter((c) => c.url.endsWith("/place")).length, 0);
    assert.equal((await mirrorPaperEntry({ ...entry({ paperKey: "K10" }), env, send }))[0].skipped, "POSITION_ALREADY_OPEN");
  } finally { s.server.close(); }
});

test("kill switch: cancels working orders, flattens, blocks new entries; quiet once flat", async () => {
  const s = await ironbeamStub();
  const { env, alerts, send } = setup(s.base);
  try {
    await mirrorPaperEntry({ ...entry(), env, send });
    const killEnv = { ...env, IRONBEAM_KILL_SWITCH: "1" };
    const r = await runIronbeamKillSwitch({ env: killEnv, send });
    assert.equal(r[0].status, "KILL_SWITCH");
    assert.equal(r[0].flattened, 1);
    assert.ok(s.orders.filter((o) => o.orderType !== "1").every((o) => o.status === "CANCELLED"));
    const flatten = s.calls.filter((c) => c.url.endsWith("/place") && c.body.stopLoss === undefined);
    assert.deepEqual(flatten.map((c) => [c.body.side, c.body.quantity]), [["SELL", 3]]);
    assert.match(alerts.at(-1).title, /KILL SWITCH/);
    assert.equal(readMirrorState(env, "DEMO").trades.K1.status, "KILLED");
    assert.equal((await mirrorPaperEntry({ ...entry({ paperKey: "K3" }), env: killEnv, send }))[0].skipped, "KILL_SWITCH");
    assert.deepEqual(await syncIronbeamMirrors({ paperStops: {}, env: killEnv, send }), [{ status: "KILL_SWITCH_ON" }]);
    const n = alerts.length;
    await runIronbeamKillSwitch({ env: killEnv, send });
    assert.equal(alerts.length, n, "no repeated alert once everything is flat");
  } finally { s.server.close(); }
});

test("kill switch on a SHORT buys to close (never adds), and works with the orders switch off", async () => {
  const s = await ironbeamStub();
  const { env, send } = setup(s.base);
  try {
    await mirrorPaperEntry({ ...entry({ direction: "SHORT", stop: 7340, p1: 7300, p2: 7290, p3: 7280 }), env, send });
    assert.deepEqual(s.positions.map((p) => [p.side, p.quantity]), [["SHORT", 3]]);
    const killEnv = { ...env, IRONBEAM_KILL_SWITCH: "1", IRONBEAM_DEMO_ORDERS_ENABLED: "0" };
    await runIronbeamKillSwitch({ env: killEnv, send });
    const flatten = s.calls.filter((c) => c.url.endsWith("/place") && c.body.stopLoss === undefined);
    assert.deepEqual(flatten.map((c) => [c.body.side, c.body.quantity]), [["BUY", 3]]);
    assert.equal(s.positions[0].quantity, 0, "flat, not SHORT 4");
    assert.equal(positionSide({ quantity: 2, side: "SHORT" }), "SHORT");
    assert.equal(positionSide({ quantity: -1 }), "SHORT");
    assert.equal(positionSide({ quantity: 1 }), "LONG");
  } finally { s.server.close(); }
});

test("entry needs a flat account: an MES position or working MES order -> nothing placed", async () => {
  const s = await ironbeamStub();
  const { env, alerts, send } = setup(s.base);
  try {
    s.positions.push({ exchSym: "XCME:MES.Z26", quantity: 1, side: "LONG" });
    const r = await mirrorPaperEntry({ ...entry(), env, send });
    assert.equal(r[0].skipped, "ACCOUNT_NOT_FLAT");
    assert.equal(s.calls.filter((c) => c.url.endsWith("/place")).length, 0);
    assert.match(alerts.at(-1).title, /NOT mirrored/);
  } finally { s.server.close(); }
});

test("unclear answer (5xx) is never 'failed': ATTENTION, and the next cycle manages what Ironbeam shows", async () => {
  const s = await ironbeamStub();
  s.stubState.failPlaceAfter = 0;
  s.stubState.unclearAccept = true;
  const { env, alerts, send } = setup(s.base);
  try {
    const r = await mirrorPaperEntry({ ...entry(), env, send });
    assert.equal(r[0].status, "ATTENTION");
    assert.match(alerts.at(-1).title, /entry UNCLEAR/);
    // a new PAPER trade is not mirrored on top of it
    assert.equal((await mirrorPaperEntry({ ...entry({ paperKey: "K2" }), env, send }))[0].skipped, "POSITION_ALREADY_OPEN");
    // the order Ironbeam did take gets its stop moved like any other
    await syncIronbeamMirrors({ paperStops: { K1: { stop: 7344.75, paperStatus: "OPEN" } }, env, send });
    assert.deepEqual(s.orders.filter((o) => o.orderType === "3").map((o) => o.stopPrice), [7344.75]);
  } finally { s.server.close(); }
});

test("an entry still being placed is left alone by the sync; its result is not overwritten", async () => {
  const s = await ironbeamStub();
  const { env, send } = setup(s.base);
  try {
    fs.mkdirSync(path.join(env.ENGINE8_PAPER_DATA_DIR, "ironbeam"), { recursive: true });
    fs.writeFileSync(path.join(env.ENGINE8_PAPER_DATA_DIR, "ironbeam", "demo-mirror.json"),
      JSON.stringify({ trades: { K7: { status: "PLACING", direction: "LONG", exchSym: "XCME:MES.Z26", startedAt: new Date(NOW - 10000).toISOString() } } }));
    await syncIronbeamMirrors({ paperStops: {}, env, send, nowMs: NOW });
    assert.equal(readMirrorState(env, "DEMO").trades.K7.status, "PLACING");
  } finally { s.server.close(); }
});

test("nested bracket stops without symbol/parent fields are still found and moved", async () => {
  const s = await ironbeamStub();
  const { env, alerts, send } = setup(s.base);
  try {
    await mirrorPaperEntry({ ...entry(), env, send });
    // Re-shape the stub's book Ironbeam-style: children nested, no exchSym / parentOrderId on them.
    const parents = s.orders.filter((o) => o.orderType === "1");
    const kids = s.orders.filter((o) => o.orderType !== "1");
    s.orders.length = 0;
    for (const p of parents) {
      s.orders.push({ ...p, exchSym: "XCME:MES.Z26",
        childOrders: kids.filter((k) => k.parentOrderId === p.orderId).map(({ exchSym, parentOrderId, ...k }) => k) });
    }
    const childList = s.orders.flatMap((o) => o.childOrders);
    // updates go to the nested objects
    for (const c of childList) s.orders.push(Object.assign(c, {})); // also findable by the stub's update route
    s.orders.splice(parents.length); // keep only parents at top level for GET
    const origFind = s.orders.find.bind(s.orders);
    s.orders.find = (fn) => origFind(fn) || childList.find(fn);
    await syncIronbeamMirrors({ paperStops: { K1: { stop: 7344.75, paperStatus: "OPEN" } }, env, send });
    assert.deepEqual(childList.filter((o) => o.orderType === "3").map((o) => o.stopPrice), [7344.75, 7344.75, 7344.75]);
    assert.ok(!alerts.some((a) => /POSITION WITHOUT STOP/.test(a.title)));
  } finally { s.server.close(); }
});

test("kill switch never cancels the owner's non-MES orders", async () => {
  const s = await ironbeamStub();
  const { env, send } = setup(s.base);
  try {
    s.orders.push({ orderId: "ES-STOP", exchSym: "XCME:ES.Z26", orderType: "3", stopPrice: 7000, status: "NEW" });
    await runIronbeamKillSwitch({ env: { ...env, IRONBEAM_KILL_SWITCH: "1" }, send });
    assert.equal(s.orders.find((o) => o.orderId === "ES-STOP").status, "NEW");
  } finally { s.server.close(); }
});

test("two PAPER fills seconds apart: only one Ironbeam entry (contract cap holds)", async () => {
  const s = await ironbeamStub();
  const { env, send } = setup(s.base);
  try {
    const [r1, r2] = await Promise.all([
      mirrorPaperEntry({ ...entry(), env, send }),
      mirrorPaperEntry({ ...entry({ paperKey: "K2" }), env, send }),
    ]);
    assert.equal(s.calls.filter((c) => c.url.endsWith("/place")).length, 3);
    assert.deepEqual([r1[0].status ?? r1[0].skipped, r2[0].status ?? r2[0].skipped].sort(), ["OPEN", "POSITION_ALREADY_OPEN"]);
  } finally { s.server.close(); }
});


test("LIVE (real money) is 2 MES: P1 and P2 only, never P3", async () => {
  const s = await ironbeamStub();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e8-ib-live-"));
  const env = { ENGINE8_PAPER_DATA_DIR: dir, IRONBEAM_LIVE_ORDERS_ENABLED: "1", IRONBEAM_LIVE_CONFIRMED: "YES",
    IRONBEAM_LIVE_USERNAME: "LIVE1", IRONBEAM_LIVE_PASSWORD: "pw", IRONBEAM_LIVE_API_KEY: "k", IRONBEAM_LIVE_BASE_URL_OVERRIDE: s.base };
  const alerts = [];
  try {
    const r = await mirrorPaperEntry({ ...entry(), env, send: async (m) => { alerts.push(m); return { ok: true }; } });
    assert.deepEqual(r.map((x) => [x.account, x.status]), [["LIVE", "OPEN"]]);
    const places = s.calls.filter((c) => c.url.endsWith("/place"));
    assert.deepEqual(places.map((p) => [p.body.quantity, p.body.takeProfit]), [[1, 7411], [1, 7424.5]]);
    assert.match(alerts.at(-1).title, /LIVE: LONG 2 MES entered/);
  } finally { s.server.close(); }
});

test("40-point rule: a 1-contract PAPER trade copies 1 MES at P1 only (never more than PAPER holds)", async () => {
  const s = await ironbeamStub();
  const { env, send } = setup(s.base);
  try {
    const r = await mirrorPaperEntry({ ...entry({ paperContracts: 1 }), env, send });
    assert.deepEqual(r.map((x) => [x.account, x.status]), [["DEMO", "OPEN"]]);
    const places = s.calls.filter((c) => c.url.endsWith("/place"));
    assert.equal(places.length, 1);
    assert.deepEqual([places[0].body.quantity, places[0].body.takeProfit], [1, 7411]);
    assert.equal(readMirrorState(env, "DEMO").trades.K1.contracts, 1);
  } finally { s.server.close(); }
});
