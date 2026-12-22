import test from "node:test";
import assert from "node:assert/strict";
import { buildActiveMoveV3ChartStrip } from "../logic/engine29/v3/activeMoveV3ChartStrip.js";
import { handleEngine29ChartEvents } from "../routes/engine29ChartEvents.js";

const NOW = Date.parse("2026-12-22T17:00:00Z");
const mem = {
  schema: "x", contract: "ESH7", savedAt: "2026-12-22T16:57:00Z",
  machine: { state: "BREAKOUT_DOWN", since: "2026-12-22T15:10:00Z", sessionStart: "2026-12-21T23:00:00Z", box: { high: 7382.5, low: 7366.25 } },
  transitions: [
    { at: "2026-12-22T13:40:00Z", from: "TRENDING_DOWN", to: "NEGOTIATING", rule: 6, timeframe: "10m", close: 7381.5, box: { high: 7382.5, low: 7366.25 } },
    { at: "2026-12-22T14:10:00Z", from: "NEGOTIATING", to: "BREAKOUT_UP", rule: 1, timeframe: "10m", close: 7385.5, box: { high: 7382.5, low: 7366.25 } },
    { at: "2026-12-22T15:10:00Z", from: "FADING", to: "BREAKOUT_DOWN", rule: 9, timeframe: "10m", close: 7358.25, box: { high: 7382.5, low: 7366.25 } },
  ],
};

test("no v3 memory yet: unavailable, no throw", () => {
  const s = buildActiveMoveV3ChartStrip(null, { now: NOW });
  assert.equal(s.available, false);
  assert.equal(s.reason, "NO_V3_MEMORY_YET");
});

test("memory: current state, box and transitions inside the window", () => {
  const s = buildActiveMoveV3ChartStrip(mem, { from: Date.parse("2026-12-22T14:00:00Z"), to: null, now: NOW });
  assert.equal(s.available, true);
  assert.equal(s.stale, false);
  assert.equal(s.current.state, "BREAKOUT_DOWN");
  assert.deepEqual(s.transitions.map((t) => t.to), ["BREAKOUT_UP", "BREAKOUT_DOWN"]);
  assert.equal(s.colours.NEGOTIATING, "yellow");
});

test("stale after 10 minutes without a save", () => {
  assert.equal(buildActiveMoveV3ChartStrip(mem, { now: NOW + 20 * 60000 }).stale, true);
});

test("route adds activeMoveV3 next to the v2 fields; a failing reader is unavailable, not an error", () => {
  const ok = handleEngine29ChartEvents({}, { readers: { activeMoveV3: () => mem }, now: NOW });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.activeMoveV3.available, true);
  assert.ok("activeMove" in ok.body.data);
  const bad = handleEngine29ChartEvents({}, { readers: { activeMoveV3: () => { throw new Error("x"); } }, now: NOW });
  assert.equal(bad.status, 200);
  assert.equal(bad.body.data.activeMoveV3.available, false);
});
