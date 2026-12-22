// The shared Strategy 1 stop (owner Dec 21 2026): 11 points past the far drawn edge, rounded outward.
import test from "node:test";
import assert from "node:assert/strict";
import { strategy1StopPrice, STRATEGY1_STOP_POINTS_PAST_EDGE } from "../logic/strategy1/strategy1Stop.js";

test("default is 11 points past the far edge", () => {
  assert.equal(STRATEGY1_STOP_POINTS_PAST_EDGE, 11);
  assert.equal(strategy1StopPrice("LONG", { low: 7186, high: 7226 }), 7175);
  assert.equal(strategy1StopPrice("SHORT", { low: 7186, high: 7226 }), 7237);
});

test("accepts lo/hi, any letter case, and a reversed zone", () => {
  assert.equal(strategy1StopPrice("long", { lo: 7226, hi: 7186 }), 7175);
});

test("rounds outward to the tick; never closer than one tick", () => {
  assert.equal(strategy1StopPrice("LONG", { low: 7000.1, high: 7040 }), 6989);
  assert.equal(strategy1StopPrice("SHORT", { low: 7000, high: 7040.1 }), 7051.25);
  assert.equal(strategy1StopPrice("LONG", { low: 7000, high: 7040 }, { pointsPastEdge: 0.1 }), 6999.75);
});

test("a backtest may pass another distance; bad input gives null", () => {
  assert.equal(strategy1StopPrice("LONG", { low: 7000, high: 7040 }, { pointsPastEdge: 17.5 }), 6982.5);
  assert.equal(strategy1StopPrice("FLAT", { low: 7000, high: 7040 }), null);
  assert.equal(strategy1StopPrice("LONG", { low: null, high: 7040 }), null);
  assert.equal(strategy1StopPrice("LONG", { low: 7000, high: 7040 }, { pointsPastEdge: 0 }), null);
});
