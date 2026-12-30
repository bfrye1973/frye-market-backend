// Owner decision #425 (Dec 3, 2026): Strategy 1 PAPER entries are MARKET orders filled at
// the real market price (last CLOSED 1m bar close of the live contract), never the plan
// price. Missing / stale / wrong-contract price -> no fill, a reason code, no fallback.
// Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { selectMarketFill, recheckFreshness, fetchMarketFill } from "../logic/trading/engine8MarketPrice.js";

const T0 = Date.parse("2026-12-04T13:30:20Z"); // 20 s into the 13:30 minute
const bar = (iso, close) => ({ time: Date.parse(iso) / 1000, open: close, high: close + 1, low: close - 1, close });

test("fill = close of the last CLOSED 1m bar; the forming bar is ignored", () => {
  const r = selectMarketFill({
    resolvedSymbol: "ESZ6", expectedContract: "ESZ6", nowMs: T0,
    bars: [bar("2026-12-04T13:28:00Z", 7340), bar("2026-12-04T13:29:00Z", 7344.75), bar("2026-12-04T13:30:00Z", 7350)],
  });
  assert.equal(r.ok, true);
  assert.equal(r.price, 7344.75);
  assert.equal(r.barOpenTime, "2026-12-04T13:29:00.000Z");
  assert.equal(r.ageSeconds, 20);
  assert.equal(r.source, "ES_1M_LAST_CLOSED_BAR_CLOSE");
});

test("stale (closed more than 2 minutes ago), missing, wrong contract and bad data never fill", () => {
  const stale = selectMarketFill({ resolvedSymbol: "ESZ6", expectedContract: "ESZ6", nowMs: T0, bars: [bar("2026-12-04T13:26:00Z", 7340)] });
  assert.equal(stale.ok, false); assert.equal(stale.reason, "MARKET_PRICE_STALE");
  assert.equal(selectMarketFill({ resolvedSymbol: "ESZ6", expectedContract: "ESZ6", nowMs: T0, bars: [] }).reason, "MARKET_PRICE_UNAVAILABLE");
  assert.equal(selectMarketFill({ resolvedSymbol: "ESH7", expectedContract: "ESZ6", nowMs: T0, bars: [bar("2026-12-04T13:29:00Z", 7400)] }).reason, "MARKET_PRICE_WRONG_CONTRACT");
  assert.equal(selectMarketFill({ resolvedSymbol: "NQZ6", expectedContract: null, nowMs: T0, bars: [bar("2026-12-04T13:29:00Z", 7400)] }).reason, "MARKET_PRICE_WRONG_CONTRACT");
  assert.equal(selectMarketFill({ resolvedSymbol: "ESZ6", expectedContract: "ESZ6", nowMs: T0, bars: [{ time: "x", close: 7340 }, { time: T0 / 1000 - 90, close: 0 }] }).reason, "MARKET_PRICE_UNAVAILABLE");
  assert.equal(selectMarketFill({ resolvedSymbol: "ESZ6", expectedContract: "ESZ6", nowMs: T0, bars: [bar("2026-12-04T13:30:00Z", 7350)] }).reason, "MARKET_PRICE_UNAVAILABLE", "only a forming bar is not a price");
});

test("freshness is re-checked at fill time (e.g. after waiting for the write lock)", () => {
  const r = selectMarketFill({ resolvedSymbol: "ESZ6", expectedContract: "ESZ6", nowMs: T0, bars: [bar("2026-12-04T13:29:00Z", 7344.75)] });
  assert.equal(recheckFreshness(r, T0 + 60000).ok, true);
  assert.equal(recheckFreshness(r, T0 + 120000).reason, "MARKET_PRICE_STALE");
  assert.equal(recheckFreshness(null).reason, "MARKET_PRICE_UNAVAILABLE");
});

test("a bare bar list (route called without debug=1) has no contract: refused, never guessed", async () => {
  const saved = process.env.ENGINE8_TEST_MARKET_FILL_PRICE;
  delete process.env.ENGINE8_TEST_MARKET_FILL_PRICE;
  try {
    const nowMs = Date.now();
    const closedOpen = Math.floor(nowMs / 60000) * 60000 - 60000;
    const bare = [{ time: closedOpen / 1000, open: 1, high: 2, low: 1, close: 7344.75 }];
    let asked = null;
    const r = await fetchMarketFill({ nowMs, fetchImpl: async (url) => { asked = url; return { ok: true, text: async () => JSON.stringify(bare) }; } });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "MARKET_PRICE_WRONG_CONTRACT");
    assert.match(asked, /fastSignalProbe=1&debug=1/);
    const withContract = await fetchMarketFill({ nowMs, fetchImpl: async () => ({ ok: true, text: async () => JSON.stringify({ ok: true, resolvedSymbol: process.env.ES_CONTRACT_OVERRIDE || "ESZ6", bars: bare }) }) });
    assert.equal(withContract.ok, true, JSON.stringify(withContract));
    assert.equal(withContract.price, 7344.75);
  } finally {
    if (saved === undefined) delete process.env.ENGINE8_TEST_MARKET_FILL_PRICE; else process.env.ENGINE8_TEST_MARKET_FILL_PRICE = saved;
  }
});

test("OHLC route failures become MARKET_PRICE_UNAVAILABLE, never a throw", async () => {
  const saved = { b: process.env.CORE_BASE_URL, e: process.env.NODE_ENV, p: process.env.ENGINE8_TEST_MARKET_FILL_PRICE };
  delete process.env.ENGINE8_TEST_MARKET_FILL_PRICE;
  process.env.CORE_BASE_URL = "http://127.0.0.1:9";
  try {
    const r = await fetchMarketFill({ timeoutMs: 2000 });
    assert.equal(r.ok, false); assert.equal(r.reason, "MARKET_PRICE_UNAVAILABLE");
    const r2 = await fetchMarketFill({ fetchImpl: async () => ({ ok: false, status: 503 }) });
    assert.equal(r2.detail, "OHLC_HTTP_503");
    // The test-only hook needs BOTH NODE_ENV=test and the variable.
    process.env.NODE_ENV = "production"; process.env.ENGINE8_TEST_MARKET_FILL_PRICE = "1234";
    assert.equal((await fetchMarketFill({ fetchImpl: async () => ({ ok: false, status: 500 }) })).ok, false);
  } finally {
    for (const [k, v] of [["CORE_BASE_URL", saved.b], ["NODE_ENV", saved.e], ["ENGINE8_TEST_MARKET_FILL_PRICE", saved.p]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

test("executor: stale market price -> no order, no fill, no ledger entry; fresh -> MARKET fill at the market price", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e8-market-"));
  let barsAgeMs = 4 * 60000;
  const urls = [];
  const server = http.createServer((req, res) => {
    urls.push(req.url);
    const closedOpen = Math.floor((Date.now() - barsAgeMs) / 60000) * 60000 - 60000;
    const bars = [{ time: closedOpen / 1000, open: 7344, high: 7345, low: 7341.25, close: 7344.75 }];
    res.setHeader("content-type", "application/json");
    // Same shapes as routes/futuresOhlc.js: a bare bar list, or {resolvedSymbol, bars} only with debug=1.
    const q = new URL(req.url, "http://x").searchParams;
    res.end(JSON.stringify(q.get("debug") === "1" ? { ok: true, resolvedSymbol: "ESZ6", fastSignalProbe: q.get("fastSignalProbe") === "1", bars } : bars));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const env = {
    ENGINE8_PAPER_DATA_DIR: dir, TRADE_JOURNAL_DIR: path.join(dir, "journal"), ENGINE8_PAPER_ONLY: "1",
    ENGINE8_ALLOWLIST: "ES", CORE_BASE_URL: "http://127.0.0.1:" + server.address().port, ES_CONTRACT_OVERRIDE: "ESZ6",
    NODE_ENV: "test",
  };
  const saved = {};
  for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v; }
  delete process.env.ENGINE8_TEST_MARKET_FILL_PRICE;
  try {
    const paper = await import("../logic/trading/engine8Paper.js?market=" + Date.now());
    const ticket = (k) => ({ idempotencyKey: k, symbol: "ES", strategyId: "intraday_scalp@10m", assetType: "FUTURES",
      intent: "ENTRY", direction: "SHORT", side: "SELL", paper: true, qty: 3, contracts: 3, orderType: "LIMIT",
      entry: { price: 7360 }, stop: { price: 7380 }, engine7: { dollarsPerPoint: 5 } });
    const stale = await paper.executeTradeTicket(ticket("STALE-1"));
    assert.equal(stale.ok, false);
    assert.equal(stale.reason, "MARKET_PRICE_STALE");
    assert.equal(stale.plannedEntryPrice, 7360);
    const ledger = () => JSON.parse(fs.readFileSync(path.join(dir, "paper-idempotency-ledger.json"), "utf8"));
    assert.equal(fs.existsSync(path.join(dir, "paper-idempotency-ledger.json")) ? ledger()["STALE-1"] : undefined, undefined);
    barsAgeMs = 0;
    const filled = await paper.executeTradeTicket(ticket("STALE-1"));
    assert.equal(filled.ok, true, JSON.stringify(filled));
    assert.equal(filled.avgPrice, 7344.75, "fill = market price, not the 7360 plan");
    assert.equal(filled.plannedEntryPrice, 7360);
    assert.equal(filled.marketEntry.orderType, "MARKET");
    assert.equal(filled.marketEntry.requestedOrderType, "LIMIT");
    assert.equal(filled.marketEntry.entryDeviationPoints, -15.25);
    assert.equal(filled.marketEntry.stopDistancePointsFromFill, 40, "the stop is 40 points from the real fill, not the planned 7380");
    assert.equal(filled.marketEntry.riskDollarsAtFill, 600, "40 x $5 x 3");
    assert.ok(urls.every((u) => /fastSignalProbe=1/.test(u) && /debug=1/.test(u)), "bounded probe + debug shape: " + urls.join(" "));
    // S1: a futures NEW_ENTRY on the admin route (no intent/direction) is also a MARKET entry.
    const adminEntry = await paper.executeTradeTicket({ idempotencyKey: "ADMIN-1", symbol: "ES", strategyId: "manual",
      assetType: "FUTURES", action: "NEW_ENTRY", side: "BUY", paper: true, qty: 1, contracts: 1, entry: { price: 7000 } });
    assert.equal(adminEntry.ok, true, JSON.stringify(adminEntry));
    assert.equal(adminEntry.avgPrice, 7344.75, "never the 7000 plan price");
    assert.equal(adminEntry.marketEntry.orderType, "MARKET");
    // R1: intent ENTRY with any other explicit action is still a MARKET entry.
    for (const act of ["ENTRY", "BUY", "OPEN"]) {
      const r = await paper.executeTradeTicket({ idempotencyKey: "ADMIN-" + act, symbol: "ES", strategyId: "manual",
        assetType: "FUTURES", intent: "ENTRY", direction: "LONG", action: act, side: "BUY", paper: true, qty: 1, contracts: 1, entry: { price: 7000 } });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.avgPrice, 7344.75, act + ": never the 7000 plan price");
      assert.equal(r.marketEntry?.orderType, "MARKET");
    }
    const order = JSON.parse(fs.readFileSync(path.join(dir, "paper-orders.json"), "utf8"))[0];
    assert.equal(order.orderType, "MARKET");
    assert.equal(order.avgPrice, 7344.75);
  } finally {
    server.close();
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
