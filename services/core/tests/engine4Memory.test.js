import test from "node:test";
import assert from "node:assert/strict";
import { engine4V8ReplayStep, engine4V8ReplayTodTable } from "../logic/engine4/v8/replay.js";

// Synthetic only. Engine 4 memory FACTS (lastConfirmedBySide). Engine 6's rule is tested in Engine 6 (#1013).
const M = 60000, DAY = 86400e3;
const T0 = Date.parse("2026-12-17T16:00:00Z");

test("Engine 4 keeps the last confirmed side of the visit after the volume fades; each side kept", () => {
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
  assert.equal(faded.lastConfirmedBySide.BUYERS.side, "BUYERS");
  assert.equal(faded.lastConfirmedBySide.BUYERS.visitId, "V1");
  assert.ok(faded.lastConfirmedBySide.BUYERS.lastSaidAtBarCloseMs >= faded.lastConfirmedBySide.BUYERS.confirmedAtBarCloseMs);
  assert.equal(faded.lastConfirmedBySide.SELLERS, null);
  assert.equal(out[7].side, "SELLERS");
  assert.equal(out[7].lastConfirmedBySide.SELLERS.side, "SELLERS");
  assert.equal(out[7].lastConfirmedBySide.BUYERS.side, "BUYERS"); // both kept; Engine 6 decides about the cancel
  const next = engine4V8ReplayStep({ prior, visit: { ...visit, visitId: "V2", startedAtMs: T0 + 40 * M }, zone: null, bars5m: bars, todTable: tod, nowMs: T0 + 45 * M });
  assert.deepEqual(next.lastConfirmedBySide, { BUYERS: null, SELLERS: null });
});
