// Synthetic fixtures only. node --test scripts/research/engine28P1Pct/p1Pct.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { P1_VARIANTS, p1For, simulateTrade, summarize } from "./p1Pct.core.js";

const V = Object.fromEntries(P1_VARIANTS.map((v) => [v.id, v]));
const ez = { lo: 100, hi: 120, mid: 110 };
const tzNear = { lo: 175, hi: 205, mid: 190 }; // gap 80 (not > 80)
const tzMid = { lo: 180, hi: 210, mid: 195 }; // gap 85
const tzWide = { lo: 190, hi: 220, mid: 205 }; // gap 95

test("P90 uses the near edge unless the midline gap > 90", () => {
  assert.equal(p1For({ direction: "LONG", entryPrice: 110, entryZone: ez, targetZone: tzMid, variant: V.P90 }).p1, 180);
  assert.equal(p1For({ direction: "LONG", entryPrice: 110, entryZone: ez, targetZone: tzWide, variant: V.P90 }).p1, 174); // 110 + 0.8*80
});

test("P80T switches at a gap > 80; A80/A70 always use the percent, rounded toward entry", () => {
  assert.equal(p1For({ direction: "LONG", entryPrice: 110, entryZone: ez, targetZone: tzNear, variant: V.P80T }).p1, 175);
  assert.equal(p1For({ direction: "LONG", entryPrice: 110, entryZone: ez, targetZone: tzMid, variant: V.P80T }).p1, 166);
  assert.equal(p1For({ direction: "LONG", entryPrice: 110, entryZone: ez, targetZone: tzNear, variant: V.A80 }).p1, 162);
  assert.equal(p1For({ direction: "LONG", entryPrice: 110.1, entryZone: ez, targetZone: tzNear, variant: V.A70 }).p1, 155.5); // 155.53 -> floor
  const sz = { lo: 200, hi: 220, mid: 210 };
  const stz = { lo: 100, hi: 130.5, mid: 115.25 };
  assert.equal(p1For({ direction: "SHORT", entryPrice: 210, entryZone: sz, targetZone: stz, variant: V.A70 }).p1, 154.5); // 210 - 55.65 = 154.35 -> ceil to 154.5
});

const bar = (time, open, high, low, close) => ({ time, open, high, low, close });

test("stop first when one bar touches stop and P1", () => {
  const r = simulateTrade({ direction: "LONG", entryPrice: 100, stopPrice: 90, targets: [110, 130, 130], bars: [bar(1, 100, 111, 89, 100)] });
  assert.equal(r.dollars, -150);
  assert.equal(r.p1Reached, false);
});

test("lower P1 turns a stopped trade into a winner; lock moves from the next bar only", () => {
  const bars = [bar(1, 100, 108, 99, 107), bar(2, 107, 107.5, 103, 104), bar(3, 104, 104, 85, 86)];
  const live = simulateTrade({ direction: "LONG", entryPrice: 100, stopPrice: 90, targets: [110, 130, 130], bars });
  const low = simulateTrade({ direction: "LONG", entryPrice: 100, stopPrice: 90, targets: [107, 130, 130], bars });
  assert.equal(live.dollars, -150);
  assert.equal(low.p1Reached, true);
  // C1 +7; runners: stop -> 104 (50% of 8) on bar 2, bar 2 low 103 -> out at 104
  assert.equal(low.dollars, (7 + 4 + 4) * 5);
  const two = simulateTrade({ direction: "LONG", entryPrice: 100, stopPrice: 90, targets: [107, 130, 130], bars, contracts: 2 });
  assert.equal(two.dollars, (7 + 4) * 5);
  const s = summarize([{ ...low, key: "a" }], new Map([["a", { ...live, key: "a" }]]));
  assert.equal(s.missedToHit, 1);
  assert.equal(s.p1HitRate, 100);
});

test("open trade is marked to the last close", () => {
  const r = simulateTrade({ direction: "SHORT", entryPrice: 100, stopPrice: 110, targets: [90, 80, 80], bars: [bar(1, 100, 101, 95, 96)], contracts: 2 });
  assert.equal(r.open, true);
  assert.equal(r.dollars, 40);
});
