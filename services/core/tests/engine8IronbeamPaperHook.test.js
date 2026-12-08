// #629: a Strategy 1 PAPER entry fill is mirrored to the Ironbeam DEMO account when its switch
// is on, and nothing is sent when it is off. Synthetic price (test-only hook), local stub.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

test("automatic PAPER entry fill -> Ironbeam DEMO brackets (switch on); non-Strategy-1 and manual fills are not mirrored", async () => {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c));
    req.on("end", () => {
      calls.push({ url: req.url, body: body ? JSON.parse(body) : null });
      res.setHeader("content-type", "application/json");
      if (req.url === "/v2/auth") return res.end(JSON.stringify({ token: "T" }));
      if (req.url.endsWith("/place")) return res.end(JSON.stringify({ orderId: "O" + calls.length, status: "OK" }));
      res.end("{}");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e8-ib-hook-"));
  const env = {
    NODE_ENV: "test", ENGINE8_TEST_MARKET_FILL_PRICE: "7344.75", ES_CONTRACT_OVERRIDE: "ESZ6",
    ENGINE8_PAPER_DATA_DIR: dir, TRADE_JOURNAL_DIR: path.join(dir, "journal"), ENGINE8_PAPER_ONLY: "1", ENGINE8_ALLOWLIST: "ES",
    IRONBEAM_DEMO_ORDERS_ENABLED: "1", IRONBEAM_DEMO_USERNAME: "DEMO1", IRONBEAM_DEMO_PASSWORD: "pw", IRONBEAM_DEMO_API_KEY: "k",
    IRONBEAM_DEMO_BASE_URL_OVERRIDE: `http://127.0.0.1:${server.address().port}/v2`,
  };
  const saved = {};
  for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v; }
  try {
    const paper = await import("../logic/trading/engine8Paper.js?hook=" + Date.now());
    const ticket = (key, strategyId, extra = {}) => ({ idempotencyKey: key, symbol: "ES", strategyId, assetType: "FUTURES", intent: "ENTRY",
      direction: "LONG", side: "BUY", paper: true, qty: 3, contracts: 3, entry: { price: 7344.75 }, stop: { price: 7306.75 },
      targets: [{ targetId: "T1", price: 7411 }, { targetId: "T2", price: 7424.5 }, { targetId: "T3", price: 7424.5 }],
      engine7: { dollarsPerPoint: 5 }, ...extra });
    const canonical = { sourceSignal: { engine: "engine8", executionId: "E8X-1" } };
    const other = await paper.executeTradeTicket(ticket("MANUAL-1", "manual"));
    assert.equal(other.ok, true, JSON.stringify(other));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(calls.length, 0, "only Strategy 1 is mirrored");
    const manual = await paper.executeTradeTicket(ticket("S1-MANUAL", "intraday_scalp@10m", { sourceSignal: "ENGINE28A_MANUAL_PAPER_TEST" }));
    assert.equal(manual.ok, true, JSON.stringify(manual));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(calls.length, 0, "manual/test Strategy 1 PAPER trades are never mirrored");
    const r = await paper.executeTradeTicket(ticket("S1-1", "intraday_scalp@10m", canonical));
    assert.equal(r.ok, true, JSON.stringify(r));
    for (let i = 0; i < 40 && calls.filter((c) => c.url.endsWith("/place")).length < 3; i++) await new Promise((x) => setTimeout(x, 50));
    const places = calls.filter((c) => c.url.endsWith("/place"));
    assert.deepEqual(places.map((p) => [p.body.side, p.body.quantity, p.body.stopLoss, p.body.takeProfit, p.body.exchSym]),
      [["BUY", 1, 7306.75, 7411, "XCME:MES.Z26"], ["BUY", 1, 7306.75, 7424.5, "XCME:MES.Z26"], ["BUY", 1, 7306.75, 7424.5, "XCME:MES.Z26"]]);
    assert.equal(r.avgPrice, 7344.75, "the PAPER result itself is unchanged");
  } finally {
    server.close();
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
