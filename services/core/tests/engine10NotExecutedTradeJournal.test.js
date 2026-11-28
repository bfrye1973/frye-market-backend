import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

import {
  upsertNotExecutedTrade,
  listNotExecutedTrades,
  validateNotExecutedTrade,
  RECORD_TYPE,
} from "../logic/journal/notExecutedTradeJournal.js";

function tmpFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e10-notexec-")), "blocked-trades.json");
}

const longTrade = {
  tradeId: "MISSED-20990101-0800-LONG",
  strategyId: "intraday_scalp@10m",
  symbol: "MES",
  direction: "LONG",
  status: "CLOSED",
  approvalTime: "2099-01-01T15:00:00Z",
  failedEngine: "engine8",
  failureReason: "SYNTHETIC_ENGINE_ERROR",
  entryPrice: 1000,
  stopPrice: 990,
  dollarsPerPoint: 5,
  reconstructedBy: "owner",
  legs: [
    { exitPrice: 1010, exitTime: "2099-01-01T17:00:00Z" },
    { exitPrice: 1020, exitTime: "2099-01-01T18:00:00Z" },
    { exitPrice: 1020, exitTime: "2099-01-01T18:00:00Z" },
  ],
};

test("records points per contract, totals and dollars; marked not executed", () => {
  const file = tmpFile();
  const out = upsertNotExecutedTrade(longTrade, { file });
  assert.equal(out.ok, true);
  assert.equal(out.action, "CREATED");
  const t = out.trade;
  assert.equal(t.recordType, RECORD_TYPE);
  assert.equal(t.executed, false);
  assert.equal(t.excludedFromVerifiedStats, true);
  assert.equal(t.excludedFromEngine12Verification, true);
  assert.deepEqual(t.legs.map((l) => l.pointsPerContract), [10, 20, 20]);
  assert.equal(t.realizedPoints, 50);
  assert.equal(t.realizedDollars, 250);
  assert.equal(t.contracts, 3);
});

test("SHORT points are entry minus exit", () => {
  const file = tmpFile();
  const out = upsertNotExecutedTrade(
    { ...longTrade, tradeId: "MISSED-20990102-0800-SHORT", direction: "SHORT", stopPrice: 1010,
      legs: [{ exitPrice: 990 }, { exitPrice: 980 }] },
    { file }
  );
  assert.equal(out.ok, true);
  assert.deepEqual(out.trade.legs.map((l) => l.pointsPerContract), [10, 20]);
});

test("OPEN trade with no exits is allowed and counts zero realized; upsert updates it", () => {
  const file = tmpFile();
  const open = { ...longTrade, tradeId: "MISSED-20990103-0800-LONG", status: "OPEN",
    legs: [{}, {}, {}] };
  const a = upsertNotExecutedTrade(open, { file });
  assert.equal(a.ok, true);
  assert.equal(a.trade.realizedPoints, 0);
  const b = upsertNotExecutedTrade({ ...open, status: "CLOSED", legs: longTrade.legs }, { file });
  assert.equal(b.action, "UPDATED");
  assert.equal(b.trade.createdAt, a.trade.createdAt);
  assert.equal(listNotExecutedTrades({ file }).count, 1);
});

test("CLOSED trade with a missing exit is rejected", () => {
  const v = validateNotExecutedTrade({ ...longTrade, legs: [{ exitPrice: 1010 }, {}] });
  assert.equal(v.ok, false);
  assert.ok(v.errors.includes("CLOSED_TRADE_LEG_2_HAS_NO_EXIT"));
});

test("required fields are enforced", () => {
  const v = validateNotExecutedTrade({ tradeId: "bad" });
  assert.equal(v.ok, false);
  for (const e of ["INVALID_TRADE_ID", "INVALID_DIRECTION", "INVALID_STATUS", "INVALID_ENTRY_PRICE",
    "INVALID_DOLLARS_PER_POINT", "INVALID_APPROVAL_TIME", "FAILED_ENGINE_REQUIRED", "RECONSTRUCTED_BY_REQUIRED",
    "INVALID_LEGS"]) assert.ok(v.errors.includes(e), e);
});

test("list returns totals by failed engine; missing file is an empty journal", () => {
  const file = tmpFile();
  assert.equal(listNotExecutedTrades({ file }).count, 0);
  upsertNotExecutedTrade(longTrade, { file });
  upsertNotExecutedTrade({ ...longTrade, tradeId: "MISSED-20990104-0800-LONG" }, { file });
  const l = listNotExecutedTrades({ file });
  assert.equal(l.count, 2);
  assert.equal(l.totals.realizedDollars, 500);
  assert.equal(l.byFailedEngine.engine8.trades, 2);
});

test("legacy file from the first release is imported with new names", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e10-legacy-"));
  fs.writeFileSync(path.join(dir, "blocked-trades.json"), JSON.stringify({ trades: [
    { tradeId: "BLOCKED-20990105-0800-LONG", blockedBy: "ENGINE8_EXECUTION_ERROR", blockReason: "r", status: "CLOSED", realizedPoints: 1, realizedDollars: 5, approvalTime: "2099-01-05T15:00:00Z" },
  ] }));
  const file = path.join(dir, "not-executed-trades.json");
  const l = listNotExecutedTrades({ file });
  assert.equal(l.trades[0].tradeId, "MISSED-20990105-0800-LONG");
  assert.equal(l.trades[0].failedEngine, "ENGINE8_EXECUTION_ERROR");
  assert.equal(l.trades[0].failureReason, "r");
  assert.equal("blockedBy" in l.trades[0], false);
  assert.equal(l.trades[0].recordType, RECORD_TYPE);
});
