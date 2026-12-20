// Engine 3 v8 replay entry point + backtest helpers (#986). Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { replayEngine3V8Step, engine22FromHindsight, pickZone } from "../logic/engine3/v8/replay.js";
import { firstTouch, shiftRead, zonesAtFactory, summarize } from "../jobs/engine3V8Backtest.js";

const T0 = Date.UTC(2026, 10, 2, 15, 0);
const bar = (i, o, h, l, c) => ({ startMs: T0 + i * 600000, closeTimeMs: T0 + (i + 1) * 600000, open: o, high: h, low: l, close: c, volume: 100 });

test("hindsight read -> cage Engine 22 (killed / not read)", () => {
  assert.equal(engine22FromHindsight(null).countKilled, null);
  assert.equal(engine22FromHindsight({ read: true, countKilled: true, wave: "W4", direction: "UP" }).countKilled, true);
  assert.equal(engine22FromHindsight({ read: true, countKilled: false, wave: "W3", direction: "DOWN" }).submicro.direction, "DOWN");
});

test("pickZone: zone or its buffer holds the close; keeps the visit's zone", () => {
  const zones = [{ low: 100, high: 140 }, { low: 200, high: 240 }];
  assert.equal(pickZone({ zones, last: { close: 120, high: 121, low: 119 } }).zone.low, 100);
  assert.equal(pickZone({ zones, last: { close: 170, high: 171, low: 169 } }).zone, null);
});

test("replay step is pure and repeatable; no zone -> no record", () => {
  const bars = Array.from({ length: 300 }, (_, i) => bar(i, 150, 151, 149, 150));
  const a = replayEngine3V8Step({ bars10m: bars, zones: [{ low: 100, high: 140 }], engine22Line: { read: true, countKilled: false }, nowMs: bars.at(-1).closeTimeMs });
  assert.equal(a.record, null);
  const b2 = Array.from({ length: 300 }, (_, i) => bar(i, 120, 121, 119, 120));
  const x = replayEngine3V8Step({ bars10m: b2, zones: [{ low: 100, high: 140 }], engine22Line: { read: true, countKilled: false }, nowMs: b2.at(-1).closeTimeMs });
  const y = replayEngine3V8Step({ bars10m: b2, zones: [{ low: 100, high: 140 }], engine22Line: { read: true, countKilled: false }, nowMs: b2.at(-1).closeTimeMs });
  assert.deepEqual(x.record, y.record);
  assert.equal(x.record.replay.label, "hindsight wave labels");
});

test("helpers: first touch (stop first on the same bar), price shift, zones as of the session, summary", () => {
  const bars = [bar(0, 120, 121, 119, 120), bar(1, 120, 160, 90, 120)];
  assert.equal(firstTouch(bars, 0, "LONG", 95, 150).outcome, "BOTH_SAME_BAR_STOP_FIRST");
  assert.equal(shiftRead({ nextLevel: { price: 7100 }, levels: [], invalidation: { price: 7000 } }, 64).nextLevel.price, 7036);
  const at = zonesAtFactory([{ sha: "a", committed: "2026-11-01T10:00:00-07:00", zones: [] }, { sha: "b", committed: "2026-11-02T10:00:00-07:00", zones: [] }]);
  assert.equal(at(Date.parse("2026-11-02T18:00:00Z")).sha, "a"); // b came after the session opened (Nov 1 22:00Z)
  assert.equal(summarize([{ side: "LONG", e22Dir: "UP", outcome: "P1", reward: 30, risk: 20 }]).withEngine22.netPts, 30);
});
