import test from "node:test";
import assert from "node:assert/strict";
import { engine4FromMemory, engine6E4MemoryEnabled } from "../logic/engine6/v2/engine6V2.js";
import { engine4V8ReplayStep, engine4V8ReplayTodTable } from "../logic/engine4/v8/replay.js";

// Synthetic only.
const M = 60000, DAY = 86400e3;
const T0 = Date.parse("2026-12-17T16:00:00Z");
const bar1 = { startMs: T0, closeTimeMs: T0 + 5 * M, side: "BUYERS" }, bar2 = { startMs: T0 + 5 * M, closeTimeMs: T0 + 10 * M, side: "BUYERS" };
const mem = (o = {}) => ({ side: "BUYERS", bar1, bar2, confirmedAtBarCloseMs: T0 + 10 * M, lastSaidAtBarCloseMs: T0 + 15 * M, visitId: "V1", ...o });
const e4 = (o = {}) => ({ ok: true, visitId: "V1", side: null, lastConfirmed: mem(), ...o });
const id = { visitId: "V1" };

test("switch: OFF unless explicitly on", () => {
  assert.equal(engine6E4MemoryEnabled({}), false);
  assert.equal(engine6E4MemoryEnabled({ ENGINE6_E4_MEMORY_ENABLED: "typo" }), false);
  assert.equal(engine6E4MemoryEnabled({ ENGINE6_E4_MEMORY_ENABLED: "yes" }), true);
});

test("memory: same side, same visit, within 60 min -> use the remembered pair", () => {
  const m = engine4FromMemory(e4(), "LONG", id, T0 + 70 * M);
  assert.equal(m.reason, "ENGINE4_FROM_MEMORY");
  assert.equal(m.use.side, "BUYERS");
  assert.equal(m.use.confirmedAtBarCloseMs, T0 + 10 * M);
  assert.deepEqual(m.use.bar2, bar2);
});

test("memory: refused when too old, other side, other visit, or the other side confirms now", () => {
  assert.equal(engine4FromMemory(e4(), "LONG", id, T0 + 76 * M).reason, "ENGINE4_MEMORY_TOO_OLD");
  assert.equal(engine4FromMemory(e4(), "SHORT", id, T0 + 30 * M).reason, "ENGINE4_MEMORY_OTHER_SIDE");
  assert.equal(engine4FromMemory(e4({ lastConfirmed: mem({ visitId: "V0" }) }), "LONG", id, T0 + 30 * M).reason, "ENGINE4_MEMORY_OTHER_VISIT");
  assert.equal(engine4FromMemory(e4(), "LONG", { visitId: "V2" }, T0 + 30 * M).reason, "ENGINE4_MEMORY_OTHER_VISIT");
  assert.equal(engine4FromMemory(e4({ side: "SELLERS" }), "LONG", id, T0 + 30 * M).reason, "ENGINE4_MEMORY_OPPOSITE_NOW");
  assert.equal(engine4FromMemory(e4({ lastConfirmed: null }), "LONG", id, T0 + 30 * M).reason, "ENGINE4_MEMORY_NONE");
  assert.equal(engine4FromMemory(e4({ side: "BUYERS" }), "LONG", id, T0 + 30 * M).use, null); // current read already counts
});

test("Engine 4 keeps the last confirmed side of the visit after the volume fades; the other side replaces it", () => {
  const history = [];
  for (let d = 14; d >= 1; d--) for (let k = 0; k < 30; k++) history.push({ time: (T0 - d * DAY + k * 5 * M) / 1000, volume: 1000 });
  const b = (k, o, c, v) => ({ startMs: T0 + k * 5 * M, closeTimeMs: T0 + (k + 1) * 5 * M, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.5, close: c, volume: v });
  const bars = [b(0, 100, 100.25, 900), b(1, 100.25, 101.5, 1800), b(2, 101.5, 103, 1700), b(3, 103, 103.25, 300), b(4, 103.25, 103, 300),
    b(5, 103, 103.25, 300), b(6, 103.25, 101.75, 1800), b(7, 101.75, 100.25, 1700)];
  const tod = engine4V8ReplayTodTable(history, T0);
  const visit = { active: true, visitId: "V1", startedAtMs: T0 };
  let prior = null; const out = [];
  for (let k = 1; k <= 8; k++) { const r = engine4V8ReplayStep({ prior, visit, zone: { low: 95, high: 108, midline: 101.5 }, bars5m: bars, todTable: tod, nowMs: T0 + k * 5 * M }); prior = r.nextState; out.push(r); }
  assert.equal(out[2].side, "BUYERS");
  const faded = out[5];
  assert.equal(faded.side, null, faded.state);
  assert.equal(faded.lastConfirmed.side, "BUYERS");
  assert.equal(faded.lastConfirmed.visitId, "V1");
  assert.equal(out[7].side, "SELLERS");
  assert.equal(out[7].lastConfirmed.side, "SELLERS");
  const next = engine4V8ReplayStep({ prior, visit: { ...visit, visitId: "V2", startedAtMs: T0 + 40 * M }, zone: null, bars5m: bars, todTable: tod, nowMs: T0 + 45 * M });
  assert.equal(next.lastConfirmed, null);
});
