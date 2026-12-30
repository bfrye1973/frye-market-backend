// The Strategy 1 stop: 40 points from the price we got in at (Brian, Dec 30 2026 14:05).
import test from "node:test";
import assert from "node:assert/strict";
import { strategy1StopPrice, stopFromFill, STRATEGY1_STOP_POINTS } from "../logic/strategy1/strategy1Stop.js";

test("40 points below a LONG, 40 above a SHORT", () => {
  assert.equal(STRATEGY1_STOP_POINTS, 40);
  assert.equal(strategy1StopPrice("LONG", 7404.5), 7364.5);
  assert.equal(strategy1StopPrice("short", 7404.5), 7444.5);
});
test("an off-tick price is rounded toward the entry: never more than 40 points, so always 3 contracts", () => {
  assert.equal(strategy1StopPrice("LONG", 7000.1), 6960.25);
  assert.equal(strategy1StopPrice("SHORT", 7000.1), 7040);
});
test("bad input gives no stop", () => {
  for (const x of [["FLAT", 7000], ["LONG", null], ["LONG", ""], ["LONG", 0], [null, 7000]]) assert.equal(strategy1StopPrice(...x), null);
});
test("the ticket: every copy of the stop comes from the real fill; targets and the input are untouched", () => {
  const t = { stop: { price: 7449 }, officialTargets: [{ price: 7373.25 }], blocks: [{ sharedProtectiveStopPrice: 7449, targetPrice: 7373.25 }], engine9OfficialManagementPlan: { officialStopPrice: 7449, officialStopDistancePoints: 35 } };
  const before = JSON.stringify(t), r = stopFromFill(t, "SHORT", 7404.5);
  assert.deepEqual([r.stop.price, r.stop.distancePoints, r.stop.plannedPrice], [7444.5, 40, 7449]);
  assert.equal(r.blocks[0].sharedProtectiveStopPrice, 7444.5); assert.equal(r.blocks[0].targetPrice, 7373.25);
  assert.deepEqual([r.engine9OfficialManagementPlan.officialStopPrice, r.engine9OfficialManagementPlan.officialStopDistancePoints], [7444.5, 40]);
  assert.equal(JSON.stringify(t), before);
  assert.equal(stopFromFill(t, "SHORT", null), null); assert.equal(stopFromFill(null, "SHORT", 7404), null);
});
