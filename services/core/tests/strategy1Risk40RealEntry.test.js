// Strategy 1 40-point rule at the REAL entry (owner Dec 19 14:15): Engine 8 measures risk from the
// live market fill (or the limit price for a limit order) to the stop. <= 40.00 -> as sized (3);
// > 40.00 -> 1 contract, P1-only plan; no valid stop -> no fill. Synthetic prices/bars only.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

const MARKET = 1000; // last closed 1m bar close = the market fill

const blocks3 = () => [
  { blockId: "BLOCK_1", targetId: "T1", contracts: 1, targetPrice: 950, afterExitAction: "MOVE_STOP_TO_BREAKEVEN" },
  { blockId: "BLOCK_2", targetId: "T2", contracts: 1, targetPrice: 930, afterExitAction: "HOLD_FINAL_CONTRACT_TO_MIDLINE" },
  { blockId: "BLOCK_3", targetId: "T3", contracts: 1, targetPrice: 930, afterExitAction: "CLOSE_REMAINDER" },
];
const targets3 = () => [
  { targetId: "T1", price: 950, contracts: 1 }, { targetId: "T2", price: 930, contracts: 1 }, { targetId: "T3", price: 930, contracts: 1 },
];
// SHORT at the market (1000) with the stop `risk` points above.
const ticket = (k, stop, extra = {}) => ({
  idempotencyKey: k, symbol: "ES", strategyId: "intraday_scalp@10m", assetType: "FUTURES", intent: "ENTRY",
  direction: "SHORT", side: "SELL", paper: true, qty: 3, contracts: 3, requestedQuantity: 3, orderType: "LIMIT",
  entry: { price: 990 }, stop: { price: stop }, engine7: { dollarsPerPoint: 5, finalContracts: 3, estimatedTotalRiskDollars: 600 },
  engine7FinalContracts: 3, estimatedTotalRiskDollars: 600,
  officialTargets: targets3(), threeBlockManagement: { enabled: true, totalContracts: 3, blocks: blocks3() }, blocks: blocks3(),
  engine9OfficialManagementPlan: { planId: "E9P-X", officialStopPrice: stop, officialTargets: targets3(), threeBlockManagement: { enabled: true, totalContracts: 3, blocks: blocks3() } },
  ...extra,
});

after(() => shared?.close());
// One data dir for the whole file: Engine 8's stores bind their directory at first import.
let shared = null;
async function withPaper(flag, fn) {
  if (!shared) shared = await setup();
  process.env.STRATEGY1_RISK40_SIZING_ENABLED = flag ? "1" : "0";
  await fn(shared);
}
async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r40-real-"));
  const server = http.createServer((req, res) => {
    const closedOpen = Math.floor(Date.now() / 60000) * 60000 - 60000;
    const bars = [{ time: closedOpen / 1000, open: MARKET, high: MARKET + 1, low: MARKET - 1, close: MARKET }];
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ok: true, resolvedSymbol: "ESH99", bars }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const env = {
    ENGINE8_PAPER_DATA_DIR: dir, TRADE_JOURNAL_DIR: path.join(dir, "journal"), ENGINE8_PAPER_ONLY: "1",
    ENGINE8_ALLOWLIST: "ES", CORE_BASE_URL: "http://127.0.0.1:" + server.address().port, ES_CONTRACT_OVERRIDE: "ESH99",
    NODE_ENV: "test",
  };
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  delete process.env.ENGINE8_TEST_MARKET_FILL_PRICE;
  const paper = await import("../logic/trading/engine8Paper.js");
  const orders = () => JSON.parse(fs.readFileSync(path.join(dir, "paper-orders.json"), "utf8"));
  const ledger = () => JSON.parse(fs.readFileSync(path.join(dir, "paper-idempotency-ledger.json"), "utf8"));
  const journal = () => JSON.parse(fs.readFileSync(path.join(dir, "journal", "trade-journal.json"), "utf8"));
  return { paper, orders, ledger, journal, close: () => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const qtyOf = (order) => Number(order.qty ?? order.filledQty ?? order.quantity);

test("real entry: risk exactly 40.00 from the market fill -> 3 contracts, 3 blocks", async () => {
  await withPaper(true, async ({ paper, orders }) => {
    const r = await paper.executeTradeTicket(ticket("R40-A", 1040));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.avgPrice, 1000);
    const o = orders().find((x) => x.idempotencyKey === "R40-A") ?? orders().at(-1);
    assert.equal(qtyOf(o), 3);
  });
});

test("the stop is set from the real fill: a plan with another stop still gets 40.00 points and 3 contracts, everywhere it is written", async () => {
  await withPaper(true, async ({ paper, orders, ledger, journal }) => {
    for (const [key, planned] of [["R40-B", 1040.25], ["R40-B2", 1021], ["R40-B3", 990]]) {
      const r = await paper.executeTradeTicket(ticket(key, planned));
      assert.equal(r.ok, true, JSON.stringify(r));
      const o = orders().find((x) => x.idempotencyKey === key), e = ledger()[key], a = o.engine7ActualSizing;
      assert.equal(qtyOf(o), 3); assert.equal(e.filledQty, 3);
      assert.deepEqual([a.basis, a.entryPrice, a.stopPrice, a.riskPoints, a.contracts, a.totalRiskGross], ["ACTUAL", 1000, 1040, 40, 3, 600]);
      const trade = journal().find((x) => JSON.stringify(x).includes(`"${key}"`));
      assert.ok(trade, "journal trade");
      assert.equal(trade.openingPlan.officialStopPrice, 1040, "what Engine 9 manages");
      assert.equal(trade.openingPlan.threeBlockManagement.blocks.length, 3);
    }
  });
});

test("limit order: risk is measured from the limit price, not the market", async () => {
  process.env.ENGINE6_GO_LIMIT_BACKUP_ENABLED = "1";
  await withPaper(true, async ({ paper, orders }) => {
    // limit 1005 (better than market for a SHORT), stop 1045 -> 40.00 from the limit -> 3
    const r = await paper.executeTradeTicket(ticket("R40-L", 1045, { entryType: "RETEST_LIMIT", goKey: "G1",
      limitFill: { price: 1005, barCloseTime: new Date(Date.now() - 30000).toISOString(), contract: "ESH99" } }));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.avgPrice, 1005);
    const o = orders().find((x) => x.idempotencyKey === "R40-L") ?? orders().at(-1);
    assert.equal(qtyOf(o), 3, "40.00 from the limit price 1005 -> 3 (from the market 1000 it would be 45)");
  });
  delete process.env.ENGINE6_GO_LIMIT_BACKUP_ENABLED;
});

test("a ticket without Engine 9's plan is refused", async () => {
  await withPaper(true, async ({ paper }) => {
    const t = ticket("R40-N", 1045);
    delete t.threeBlockManagement; delete t.blocks; delete t.engine9OfficialManagementPlan;
    const r = await paper.executeTradeTicket(t);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "RISK40_NEEDS_ENGINE9_PLAN");
  });
});

test("#987: planned 1 but real risk <= 40 -> back to 3 contracts on the 3-block plan (Engine 7 ACTUAL decides)", async () => {
  await withPaper(true, async ({ paper, orders, ledger }) => {
    const r = await paper.executeTradeTicket(ticket("R40-UP", 1030, { qty: 1, contracts: 1, requestedQuantity: 1, engine7FinalContracts: 1 }));
    assert.equal(r.ok, true, JSON.stringify(r));
    const o = orders().find((x) => x.idempotencyKey === "R40-UP") ?? orders().at(-1);
    assert.equal(qtyOf(o), 3, "30 pts from the real entry -> 3");
    const e = ledger()["R40-UP"];
    assert.equal(e.filledQty, 3);
  });
});

test("#987: Engine 7 sizes 3 but the plan holds 1 block -> refused at the fill (never an unmanaged contract)", async () => {
  await withPaper(true, async ({ paper }) => {
    const one = [{ blockId: "BLOCK_1", targetId: "T1", contracts: 1, targetPrice: 950, afterExitAction: "CLOSE_REMAINDER" }];
    const r = await paper.executeTradeTicket(ticket("R40-MM", 1030, { threeBlockManagement: { enabled: true, totalContracts: 1, blocks: one }, blocks: one }));
    assert.equal(r.ok, false);
    assert.equal(r.reason, "REJECTED_SIZE_PLAN_MISMATCH");
    assert.equal(r.contracts, 3);
    assert.equal(r.plannedContracts, 1);
  });
});

test("#987: a 3-contract trade journals Engine 7's ACTUAL risk (40.00 pts -> $600 gross, $612 est.)", async () => {
  await withPaper(true, async ({ paper, journal }) => {
    const r = await paper.executeTradeTicket(ticket("R40-RISK3", 1040));
    assert.equal(r.ok, true, JSON.stringify(r));
    const trade = journal().find((x) => JSON.stringify(x).includes("R40-RISK3"));
    assert.ok(trade, "journal trade");
    const rb = trade.riskBasis ?? trade.engine7RiskBasis ?? trade.risk ?? {};
    assert.equal(rb.rawRiskPerContract, 200);
    assert.equal(rb.frozenOpeningRiskDollars ?? rb.estimatedTotalRiskDollars, 612);
    assert.equal(rb.engine7FinalContracts, 3);
  });
});

// LONG at the market (1000) with the stop `stop` below.
const longTicket = (k, stop, extra = {}) => ticket(k, stop, {
  direction: "LONG", side: "BUY", entry: { price: 1010 },
  officialTargets: targets3().map((t) => ({ ...t, price: 2000 - t.price })),
  ...extra,
});

test("LONG market entry: stop 40 points below the fill, 3 contracts, whatever was planned", async () => {
  await withPaper(true, async ({ paper, orders }) => {
    for (const [key, planned] of [["R40-LONG3", 960], ["R40-LONG1", 959.75]]) {
      const r = await paper.executeTradeTicket(longTicket(key, planned));
      assert.equal(r.ok, true, JSON.stringify(r));
      const o = orders().find((x) => x.idempotencyKey === key), a = o.engine7ActualSizing;
      assert.equal(qtyOf(o), 3);
      assert.deepEqual([a.direction, a.stopPrice, a.riskPoints], ["LONG", 960, 40]);
    }
  });
});

test("LONG limit entry: risk measured from the limit price (995 -> stop 955 = 40.00 -> 3)", async () => {
  process.env.ENGINE6_GO_LIMIT_BACKUP_ENABLED = "1";
  await withPaper(true, async ({ paper, orders }) => {
    const r = await paper.executeTradeTicket(longTicket("R40-LONGL", 955, { entryType: "RETEST_LIMIT", goKey: "G2",
      limitFill: { price: 995, barCloseTime: new Date(Date.now() - 30000).toISOString(), contract: "ESH99" } }));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.avgPrice, 995);
    const o = orders().find((x) => x.idempotencyKey === "R40-LONGL");
    assert.equal(qtyOf(o), 3, "40.00 from the limit 995 -> 3 (from the market 1000 it would be 45 -> 1)");
    assert.equal(o.engine7ActualSizing.entryPrice, 995);
  });
  delete process.env.ENGINE6_GO_LIMIT_BACKUP_ENABLED;
});

test("size switch OFF: 3 contracts, and the stop is still 40 points from the fill", async () => {
  await withPaper(false, async ({ paper, orders, journal }) => {
    const r = await paper.executeTradeTicket(ticket("R40-D", 1060));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(qtyOf(orders().find((x) => x.idempotencyKey === "R40-D")), 3);
    assert.equal(journal().find((x) => JSON.stringify(x).includes('"R40-D"')).openingPlan.officialStopPrice, 1040);
  });
});
