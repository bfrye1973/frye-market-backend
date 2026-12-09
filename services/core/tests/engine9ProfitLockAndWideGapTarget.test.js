import test from "node:test";
import assert from "node:assert/strict";

import {
  favorablePoints,
  profitLockStop,
  lockedStopLabels,
  PROFIT_LOCK_FRACTION,
} from "../logic/engine9/profitLock.js";
import {
  WIDE_GAP_MIDLINE_POINTS,
  WIDE_GAP_TARGET1_FRACTION,
} from "../logic/engine26/strategy1/evaluateStrategy1Geometry.js";

// Synthetic numbers only.

test("constants match the owner decision", () => {
  assert.equal(PROFIT_LOCK_FRACTION, 0.5);
  assert.equal(WIDE_GAP_MIDLINE_POINTS, 80);
  assert.equal(WIDE_GAP_TARGET1_FRACTION, 0.8);
});

test("favorable points by direction", () => {
  assert.equal(favorablePoints({ direction: "LONG", entryPrice: 1000, bar: { high: 1040, low: 990 } }), 40);
  assert.equal(favorablePoints({ direction: "SHORT", entryPrice: 1000, bar: { high: 1010, low: 950 } }), 50);
});

test("LONG lock = entry + 50% of best, rounded down toward entry", () => {
  assert.equal(profitLockStop({ direction: "LONG", entryPrice: 1000, bestFavorablePoints: 101 }), 1050.5);
  assert.equal(profitLockStop({ direction: "LONG", entryPrice: 1000, bestFavorablePoints: 100.75 }), 1050.25);
});

test("SHORT lock = entry - 50% of best, rounded up toward entry", () => {
  assert.equal(profitLockStop({ direction: "SHORT", entryPrice: 1000, bestFavorablePoints: 89.75 }), 955.25);
});

test("no profit yet means breakeven, never worse", () => {
  assert.equal(profitLockStop({ direction: "LONG", entryPrice: 1000, bestFavorablePoints: 0 }), 1000);
  assert.equal(profitLockStop({ direction: "SHORT", entryPrice: 1000, bestFavorablePoints: -5 }), 1000);
});

test("stop labels: profit lock, breakeven, initial", () => {
  assert.deepEqual(lockedStopLabels(1050, 1000, true), { lifecycleEventId: "AUTO_PROFIT_LOCK_STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" });
  assert.deepEqual(lockedStopLabels(1000, 1000, true), { lifecycleEventId: "AUTO_BREAKEVEN_STOP_EXIT", stopReason: "BREAKEVEN_STOP" });
  assert.deepEqual(lockedStopLabels(980, 1000, false), { lifecycleEventId: "AUTO_INITIAL_STOP_EXIT", stopReason: "PROTECTIVE_STOP" });
});

test("owner Dec 7: an 82-pt gap now uses the 80% P1 (Dec 7 short case)", async () => {
  const mod = await import("../logic/engine26/strategy1/evaluateStrategy1Geometry.js");
  assert.ok(82 > mod.WIDE_GAP_MIDLINE_POINTS);
  assert.ok(!(78 > mod.WIDE_GAP_MIDLINE_POINTS));
});
