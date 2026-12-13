// Engine 29 Step 1a (#792) — public/persisted output never carries raw bar arrays.
// Synthetic data only.

import assert from "node:assert/strict";
import test from "node:test";

import { compactEngine29PublicOutput, ENGINE29_PUBLIC_OUTPUT_SCHEMA } from "../logic/engine29/publicOutput.js";
import { prepareEngine29PersistedOutput } from "../jobs/updateEngine29CrossMarketStress.js";

const T0 = Date.parse("2026-12-07T14:00:00Z");
const bar = (i) => ({ time: T0 + i * 600000, open: 7000 + i, high: 7001 + i, low: 6999 + i, close: 7000.25 + i, volume: 1000 });

function syntheticOutput(n = 1490) {
  const bars = Array.from({ length: n }, (_, i) => bar(i));
  return {
    version: "engine29.crossMarketStress.v1.phase5",
    timestamp: "2026-12-07T15:07:00.000Z",
    overallState: "EARLY_WARNING",
    moveCharacter: {
      moveCharacter: "DOWNSIDE_MOVE_ACTIVE",
      esLiveMonitor: { timeframe: "10m", count: n, latest: bars.at(-1), bars, freshness: { stale: false } },
      parent: { active: true, direction: "DOWN", extremeClose: 7067 },
    },
    symbols: { SPY: { latest: { open: 1, high: 2, low: 0.5, close: 1.5 }, levels: [7000, 7010] } },
    marketCharacter: { move: { parent: { active: true, direction: "DOWN" } } },
    downstreamContext: { schema: "engine29.downstreamContext.v1", lanes: { parentMove: { state: "DOWNSIDE_MOVE_ACTIVE" } } },
    reasonCodes: ["A", "B"],
    tinySeries: [bar(0)],
  };
}

test("1a: raw ES 10m bars are replaced by a summary; nothing else changes", () => {
  const input = syntheticOutput();
  const { output, removed } = compactEngine29PublicOutput(input);
  assert.deepEqual(removed, ["moveCharacter.esLiveMonitor.bars"]);
  assert.deepEqual(output.moveCharacter.esLiveMonitor.bars, {
    rawBarsRemoved: true, count: 1490, firstTime: T0, lastTime: T0 + 1489 * 600000,
  });
  assert.equal(output.publicOutput.schema, ENGINE29_PUBLIC_OUTPUT_SCHEMA);
  assert.deepEqual(output.publicOutput.rawBarArraysRemoved, ["moveCharacter.esLiveMonitor.bars"]);

  // Every other field is identical.
  const expected = structuredClone(input);
  expected.moveCharacter.esLiveMonitor.bars = output.moveCharacter.esLiveMonitor.bars;
  expected.publicOutput = output.publicOutput;
  assert.deepEqual(output, expected);
  assert.deepEqual(output.downstreamContext, input.downstreamContext, "downstreamContext.v1 untouched");
  assert.deepEqual(output.moveCharacter.esLiveMonitor.latest, input.moveCharacter.esLiveMonitor.latest, "single latest bar kept");
});

test("1a: input is not mutated", () => {
  const input = syntheticOutput(50);
  const before = structuredClone(input);
  compactEngine29PublicOutput(input);
  assert.deepEqual(input, before);
});

test("1a: single bars, one-row series and non-bar arrays are kept", () => {
  const { output, removed } = compactEngine29PublicOutput(syntheticOutput(10));
  assert.deepEqual(output.tinySeries, [bar(0)]);
  assert.deepEqual(output.symbols.SPY.levels, [7000, 7010]);
  assert.deepEqual(output.reasonCodes, ["A", "B"]);
  assert.deepEqual(removed, ["moveCharacter.esLiveMonitor.bars"]);
});

test("1a: generic guard catches a raw bar array anywhere, including inside arrays", () => {
  const { output, removed } = compactEngine29PublicOutput({
    a: { b: [{ x: [bar(0), bar(1), bar(2)] }] },
  });
  assert.deepEqual(removed, ["a.b.0.x"]);
  assert.equal(output.a.b[0].x.rawBarsRemoved, true);
  assert.equal(output.a.b[0].x.count, 3);
});

test("1a (F01): write -> GET double projection is fully identical, metadata included", () => {
  const once = compactEngine29PublicOutput(syntheticOutput(100)).output;   // job write
  const twice = compactEngine29PublicOutput(once);                          // GET route
  assert.deepEqual(twice.removed, []);
  assert.deepEqual(twice.output, once);
  assert.deepEqual(twice.output.publicOutput.rawBarArraysRemoved, ["moveCharacter.esLiveMonitor.bars"]);
});

test("1a (F01): a projected file that gains a new raw array keeps old paths and adds the new one, sorted", () => {
  const once = compactEngine29PublicOutput(syntheticOutput(10)).output;
  once.aNewLane = { bars: [bar(0), bar(1)] };
  const again = compactEngine29PublicOutput(once).output;
  assert.deepEqual(again.publicOutput.rawBarArraysRemoved, ["aNewLane.bars", "moveCharacter.esLiveMonitor.bars"]);
  assert.equal(again.aNewLane.bars.rawBarsRemoved, true);
});

test("1a (F02): short-form o/h/l/c bar arrays are removed too; single objects kept", () => {
  const short = [{ t: 1, o: 1, h: 2, l: 0, c: 1 }, { t: 2, o: 1, h: 2, l: 0, c: 1.5 }];
  const { output, removed } = compactEngine29PublicOutput({ x: short, one: { o: 1, h: 2, l: 0, c: 1 } });
  assert.deepEqual(removed, ["x"]);
  assert.deepEqual(output.x, { rawBarsRemoved: true, count: 2, firstTime: 1, lastTime: 2 });
  assert.deepEqual(output.one, { o: 1, h: 2, l: 0, c: 1 });
});

test("1a: payload shrinks by the size of the raw bars", () => {
  const input = syntheticOutput();
  const before = JSON.stringify(input).length;
  const after = JSON.stringify(compactEngine29PublicOutput(input).output).length;
  assert.ok(after < before * 0.1, `expected >90% smaller for a bars-dominated synthetic output (${before} -> ${after})`);
});

test("1a: the persistence job uses the projection", () => {
  const { output, removed } = prepareEngine29PersistedOutput(syntheticOutput(20));
  assert.deepEqual(removed, ["moveCharacter.esLiveMonitor.bars"]);
  assert.equal(output.moveCharacter.esLiveMonitor.bars.rawBarsRemoved, true);
});

test("1a: non-object inputs pass through", () => {
  assert.deepEqual(compactEngine29PublicOutput(null), { output: null, removed: [] });
});
