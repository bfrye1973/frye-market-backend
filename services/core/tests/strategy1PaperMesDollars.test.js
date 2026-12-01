// Strategy 1 PAPER trades are MES $5/pt — synthetic journal in a temp dir.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s1mes-"));
process.env.TRADE_JOURNAL_DIR = dir;
const store = await import("../logic/journal/tradeJournalStore.js");

function s1Trade(over = {}) {
  return {
    tradeId: "TRD-S1-1", strategyId: "intraday_scalp@10m", accountMode: "PAPER", assetType: "FUTURES",
    symbol: "ES", direction: "LONG", status: "OPEN",
    entry: { price: 7352, qty: 3 }, qty: { originalQty: 3, remainingQty: 2 },
    riskBasis: { dollarsPerPoint: null, frozenOpeningRiskDollars: null },
    events: [
      { eventType: "ENTRY_FILLED", fillQuantity: 3, eventRealizedPoints: null, eventRealizedPnL: null, pnlBasis: "EQUITY_SHARE" },
      { eventType: "BLOCK_1_EXIT", blockId: "BLOCK_1", fillQuantity: 1, qtyClosed: 1, price: 7421,
        eventRealizedPoints: 69, eventRealizedPnL: 69, pnlBasis: "EQUITY_SHARE",
        contractAllocations: [{ blockId: "BLOCK_1", realizedPoints: 69, grossRealizedPnL: null }] },
    ],
    summary: { realizedPnL: 69, realizedPoints: 69 },
    ...over,
  };
}

test("effectiveDollarsPerPoint: Strategy 1 PAPER futures -> 5; others unchanged", () => {
  assert.equal(store.effectiveDollarsPerPoint(s1Trade()), 5);
  assert.equal(store.effectiveDollarsPerPoint(s1Trade({ riskBasis: { dollarsPerPoint: 50 } })), 50);
  assert.equal(store.effectiveDollarsPerPoint(s1Trade({ accountMode: "REAL" })), null);
  assert.equal(store.effectiveDollarsPerPoint(s1Trade({ strategyId: "other" })), null);
  assert.equal(store.effectiveDollarsPerPoint(s1Trade({ assetType: "EQUITY" })), null);
});

test("repair turns $69 into $345, keeps points, fixes allocations and summary", () => {
  const t = s1Trade();
  const r = store.repairStrategy1PaperDollars(t);
  assert.equal(r.changed, true);
  assert.equal(r.before, 69);
  assert.equal(r.after, 345);
  assert.equal(t.riskBasis.dollarsPerPoint, 5);
  assert.equal(t.events[1].eventRealizedPoints, 69);
  assert.equal(t.events[1].eventRealizedPnL, 345);
  assert.equal(t.events[1].pnlBasis, "FUTURES_CONTRACT");
  assert.equal(t.events[1].contractAllocations[0].grossRealizedPnL, 345);
  assert.equal(t.summary.realizedPoints, 69);
  assert.equal(store.repairStrategy1PaperDollars(t).changed, false, "idempotent");
});

test("journal repair: dry run changes nothing, execute writes only Strategy 1 PAPER trades", () => {
  const file = path.join(dir, "trade-journal.json");
  const real = s1Trade({ tradeId: "TRD-REAL", accountMode: "REAL" });
  fs.writeFileSync(file, JSON.stringify([s1Trade(), real]));
  const dry = store.repairStrategy1PaperDollarsInJournal({ execute: false });
  assert.equal(dry.repaired, 1);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8"))[0].summary.realizedPnL, 69);
  const run = store.repairStrategy1PaperDollarsInJournal({ execute: true });
  assert.equal(run.repaired, 1);
  const after = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(after[0].summary.realizedPnL, 345);
  assert.equal(after[1].summary.realizedPnL, 69, "REAL trade untouched");
  assert.equal(store.repairStrategy1PaperDollarsInJournal({ execute: true }).repaired, 0);
});

test("closed multi-contract trade: events, allocations, summary and TRADE_CLOSED totals repaired", () => {
  const t = s1Trade({ status: "CLOSED", direction: "SHORT", qty: { originalQty: 3, remainingQty: 0 }, events: [
    { eventType: "ENTRY_FILLED", fillQuantity: 3, pnlBasis: "EQUITY_SHARE" },
    { eventType: "BLOCK_1_EXIT", blockId: "BLOCK_1", qtyClosed: 1, eventRealizedPoints: 22, eventRealizedPnL: 22, pnlBasis: "EQUITY_SHARE",
      contractAllocations: [{ blockId: "BLOCK_1", realizedPoints: 22 }] },
    { eventType: "FINAL_EXIT", qtyClosed: 2, eventRealizedPoints: -16, eventRealizedPnL: -16, pnlBasis: "EQUITY_SHARE",
      contractAllocations: [{ blockId: "BLOCK_2", realizedPoints: -8 }, { blockId: "BLOCK_3", realizedPoints: -8 }] },
    { eventType: "TRADE_CLOSED", realizedPnL: 6, realizedR: null },
  ], summary: { realizedPnL: 6, realizedPoints: 6 } });
  const r = store.repairStrategy1PaperDollars(t);
  assert.equal(r.after, 30);
  assert.deepEqual(t.events[2].contractAllocations.map((a) => a.grossRealizedPnL), [-40, -40]);
  assert.equal(t.events[3].realizedPnL, 30);
  assert.equal(t.summary.realizedPoints, 6);
});
