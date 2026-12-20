import test from "node:test";
import assert from "node:assert/strict";
import { engine4V8ReplayStep, engine4V8ReplayTodTable } from "../logic/engine4/v8/replay.js";

// Synthetic only. 12 prior sessions of 1,000-contract bars, then one regular-hours visit.
const M = 60000, DAY = 86400e3;
const T0 = Date.parse("2026-12-17T16:00:00Z"); // 09:00 AZ, regular session
const history = [];
for (let d = 14; d >= 1; d--) for (let k = 0; k < 24; k++) history.push({ time: (T0 - d * DAY + k * 5 * M) / 1000, volume: 1000 });
const bar = (k, o, c, v) => ({ startMs: T0 + k * 5 * M, closeTimeMs: T0 + (k + 1) * 5 * M, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.5, close: c, volume: v });
const bars = [bar(0, 100, 100.25, 900), bar(1, 100.25, 101.5, 1800), bar(2, 101.5, 103, 1700), bar(3, 103, 104, 1600), bar(4, 104, 104.5, 400)];
const zone = { low: 98, high: 106, midline: 102 };
const visit = { active: true, visitId: "V1", startedAtMs: T0 };

function runDay(allBars) {
  const tod = engine4V8ReplayTodTable(history, T0);
  let prior = null; const out = [];
  for (let k = 1; k <= 5; k++) { const r = engine4V8ReplayStep({ prior, visit, zone, bars5m: allBars, todTable: tod, nowMs: T0 + k * 5 * M }); prior = r.nextState; out.push(r); }
  return out;
}

test("replay: two heavy buyer bars confirm BUYERS, same as live rules", () => {
  const out = runDay(bars);
  assert.equal(out[2].side, "BUYERS");
  assert.equal(out[2].state, "BUYERS_CONFIRMED");
});

test("replay: same day twice gives the same calls", () => {
  assert.deepEqual(runDay(bars).map((r) => [r.side, r.read]), runDay(bars).map((r) => [r.side, r.read]));
});

test("replay: no lookahead (future bars change nothing before they close)", () => {
  const more = [...bars, bar(5, 104.5, 90, 99999)];
  assert.deepEqual(runDay(more).map((r) => r.read), runDay(bars).map((r) => r.read));
});

test("replay: not at a zone = NONE; nowMs is required", () => {
  const r = engine4V8ReplayStep({ visit: { active: false }, zone, bars5m: bars, todTable: null, nowMs: T0 + 25 * M });
  assert.equal(r.side, null);
  assert.ok(r.reasonCodes.includes("NOT_AT_ZONE"));
  assert.throws(() => engine4V8ReplayStep({ bars5m: bars }));
});
