// Synthetic test for the GO limit replay walk (no Replay data). node --test scripts/research/engine28GoLimit/goLimitReplay.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { replayGoLimit, simulateTrade, approachSideAt, liveStop } from "./goLimitReplay.core.js";

const T0 = Date.parse("2026-12-07T16:00:00Z");
const MIN = 60000;
const ZONE = { lo: 7186, hi: 7226 }; // band 6 (15%, owner Dec 10) -> entry area 7186..7232 (approach from above)
const zones = [{ lo: 7186, hi: 7226, mid: 7206 }, { lo: 7280, hi: 7300, mid: 7290 }];

// 1m path: above the area (approach), down into the zone, GO LONG at 10 min, run to 7250, pull back to 7232, run to P1.
function path1m() {
  const px = [];
  for (let i = 0; i < 5; i++) px.push(7245 - i * 3);        // 0-4: from above, down
  for (let i = 5; i < 12; i++) px.push(7222);               // 5-11: inside the zone
  for (let i = 12; i < 20; i++) px.push(7236 + (i - 12) * 2); // 12-19: run beyond the area
  for (let i = 20; i < 26; i++) px.push(7246 - (i - 20) * 2); // 20-25: pull back to 7236
  px.push(7231);                                            // 26: trades through 7232
  for (let i = 27; i < 60; i++) px.push(7240 + (i - 27) * 2); // run up to P1 7280
  return px.map((c, i) => ({ time: (T0 + i * MIN) / 1000, open: c, high: c + 0.5, low: c - 0.5, close: c, volume: 100 }));
}

test("replay walk: GO inside -> beyond favourable -> WORKING limit -> fill at the limit on the bar through it -> P1", () => {
  const b1 = path1m();
  const checks = b1.map((b, i) => ({ tMs: (b.time + 60) * 1000 + 5000, price: b.close, dir: i >= 8 ? "LONG" : "NEUTRAL", entryOk: i >= 9 && i <= 11 ? "yes" : "no",
    held: i >= 8 ? i - 7 : 0, zone: ZONE, e4dir: null, gateApproved: false }));
  const res = replayGoLimit({ checks, bars1m: b1, bars5m: [], bars10m: [], zonesAt: () => zones });
  assert.equal(res.gos, 1);
  assert.equal(res.limits.length, 1);
  const l = res.limits[0];
  assert.deepEqual([l.side, l.limitPrice, l.status, l.stop], ["LONG", 7232, "FILLED", liveStop("LONG", { lo: 7186 })]);
  assert.equal(l.fillMs, T0 + 27 * MIN, "fill time = close of the 1m bar that traded through");
  assert.equal(l.result.p1Reached, true);
  assert.equal(l.falseFill, false);
});

test("approach side from completed 1m closes; simulateTrade stop first in a shared bar", () => {
  const b1 = path1m();
  assert.equal(approachSideAt(b1, T0 + 10 * MIN, ZONE, 8), "ABOVE");
  const r = simulateTrade({ direction: "LONG", entryPrice: 7234, stopPrice: 7230, targets: [7240, 7250, 7250], bars: [{ time: 1, open: 7234, high: 7241, low: 7229, close: 7235 }] });
  assert.equal(r.protectiveStopHit, true);
  assert.equal(r.totalPoints, -12);
});
