// Owner adjustment exit — synthetic fixtures only.
import test from "node:test";
import assert from "node:assert/strict";
import { buildOwnerExit, barAt } from "../logic/ownerExit/ownerPaperExit.js";

const ENTRY = "2026-12-01T03:01:04.879Z";
const OBS = "2026-12-01T15:56:20Z"; // 08:56 AZ
const NOW = Date.parse("2026-12-01T18:30:00Z");
const BARS = [
  { timeMs: Date.parse("2026-12-01T15:56:00Z"), high: 7422, low: 7414 },
  { timeMs: Date.parse("2026-12-01T15:57:00Z"), high: 7421.5, low: 7416 },
];
function trade(over = {}) {
  return {
    tradeId: "TRD-TEST-1", strategyId: "intraday_scalp@10m", accountMode: "PAPER", status: "OPEN",
    symbol: "ES", direction: "LONG", entry: { time: ENTRY, price: 7352, qty: 3 },
    qty: { originalQty: 3, remainingQty: 3 },
    identity: { planId: "E9P-x", candidateId: "C", zoneId: "Z", setupType: "NEGOTIATED_ZONE_ROTATION" },
    openingPlan: { threeBlockManagement: { blocks: [
      { blockId: "BLOCK_1", targetId: "T1", contracts: 1, afterExitAction: "MOVE_STOP_TO_BREAKEVEN" },
      { blockId: "BLOCK_2", targetId: "T2", contracts: 1, afterExitAction: "HOLD_FINAL_CONTRACT_TO_MIDLINE" },
      { blockId: "BLOCK_3", targetId: "T3", contracts: 1, afterExitAction: "CLOSE_REMAINDER" },
    ] } },
    events: [{ eventType: "ENTRY_FILLED", fillQuantity: 3 }],
    ...over,
  };
}
const go = (o = {}) => buildOwnerExit({ trade: trade(), blockId: "BLOCK_1", quantity: 1, price: 7420, observedAt: OBS, bars: BARS, nowMs: NOW, ...o });

test("valid P1 owner exit builds a labeled REDUCE for BLOCK_1", () => {
  const r = go();
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.request.action, "REDUCE");
  assert.equal(r.request.blockId, "BLOCK_1");
  assert.equal(r.request.targetId, "T1");
  assert.equal(r.request.fillPrice, 7420);
  assert.equal(r.request.remainingQuantity, 2);
  assert.equal(r.request.exitReason, "OWNER_ADJUSTMENT");
  assert.equal(r.request.managementAction, "MOVE_STOP_TO_BREAKEVEN");
  assert.match(r.request.lifecycleEventId, /^OWNER_ADJUSTMENT_BLOCK_1_EXIT_20261201T1556Z$/);
  assert.equal(r.summary.pointsPerContract, 68);
});

test("refuses a price that did not trade in that minute", () => {
  assert.deepEqual(go({ price: 7425 }).errors, ["PRICE_DID_NOT_TRADE_AT_OBSERVED_TIME"]);
  assert.ok(go({ observedAt: "2026-12-01T15:58:30Z" }).errors.includes("NO_MINUTE_BAR_AT_OBSERVED_TIME"));
});

test("refuses REAL, closed, other-strategy, already-exited, oversize, off-tick, future, pre-entry", () => {
  assert.ok(buildOwnerExit({ trade: trade({ accountMode: "REAL" }), blockId: "BLOCK_1", quantity: 1, price: 7420, observedAt: OBS, bars: BARS, nowMs: NOW }).errors.includes("NOT_PAPER"));
  assert.ok(buildOwnerExit({ trade: trade({ status: "CLOSED" }), blockId: "BLOCK_1", quantity: 1, price: 7420, observedAt: OBS, bars: BARS, nowMs: NOW }).errors.includes("TRADE_NOT_OPEN"));
  assert.ok(buildOwnerExit({ trade: trade({ strategyId: "x" }), blockId: "BLOCK_1", quantity: 1, price: 7420, observedAt: OBS, bars: BARS, nowMs: NOW }).errors.includes("NOT_STRATEGY_1"));
  const done = trade({ events: [{ fillQuantity: 3 }, { blockId: "BLOCK_1", fillQuantity: 1 }], qty: { remainingQty: 2 } });
  assert.ok(buildOwnerExit({ trade: done, blockId: "BLOCK_1", quantity: 1, price: 7420, observedAt: OBS, bars: BARS, nowMs: NOW }).errors.includes("BLOCK_ALREADY_EXITED"));
  assert.ok(go({ quantity: 4 }).errors.includes("QUANTITY_EXCEEDS_REMAINING"));
  assert.ok(go({ quantity: 2 }).errors.includes("QUANTITY_MUST_MATCH_BLOCK"));
  assert.ok(go({ price: 7420.1 }).errors.includes("PRICE_NOT_ON_TICK"));
  assert.ok(go({ nowMs: Date.parse("2026-12-01T15:00:00Z") }).errors.includes("OBSERVED_IN_FUTURE"));
  assert.ok(go({ observedAt: "2026-12-01T02:00:00Z" }).errors.includes("OBSERVED_BEFORE_ENTRY"));
  assert.deepEqual(buildOwnerExit({ trade: null }).errors, ["TRADE_NOT_FOUND"]);
});

test("closing the last contracts sends EXIT / CLOSE_REMAINDER", () => {
  const t = trade({ qty: { remainingQty: 1 }, events: [{ fillQuantity: 3 }, { blockId: "BLOCK_1", fillQuantity: 1 }, { blockId: "BLOCK_2", fillQuantity: 1 }] });
  const r = buildOwnerExit({ trade: t, blockId: "BLOCK_3", quantity: 1, price: 7420, observedAt: OBS, bars: BARS, nowMs: NOW });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.request.action, "EXIT");
  assert.equal(r.request.managementAction, "CLOSE_REMAINDER");
});

test("barAt matches the minute containing the time", () => {
  assert.equal(barAt(BARS, Date.parse("2026-12-01T15:56:59Z")).high, 7422);
  assert.equal(barAt(BARS, Date.parse("2026-12-01T15:55:59Z")), null);
});

test("block is required, observed-at needs a timezone, lock preview is 50% of best move", () => {
  assert.ok(go({ blockId: null }).errors.includes("BLOCK_REQUIRED"));
  assert.ok(go({ observedAt: "2026-12-01T15:56:20" }).errors.includes("OBSERVED_AT_NEEDS_TIMEZONE"));
  assert.equal(go({ observedAt: "2026-12-01T08:56:20-07:00" }).ok, true);
  assert.equal(go().summary.lockStopPreview, 7387); // best 7422 - 7352 = 70 -> +35
});
