// Engine 3 v8 replay entry point + backtest helpers (#986). Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { replayEngine3V8Step, engine22FromHindsight, pickZone, lineForReplay } from "../logic/engine3/v8/replay.js";
import { firstTouch, shiftRead, zonesAtFactory, summarize } from "../jobs/engine3V8Backtest.js";

const T0 = Date.UTC(2026, 10, 2, 15, 0);
const bar = (i, o, h, l, c) => ({ startMs: T0 + i * 600000, closeTimeMs: T0 + (i + 1) * 600000, open: o, high: h, low: l, close: c, volume: 100 });

test("hindsight read -> cage Engine 22 (killed / not read)", () => {
  assert.equal(engine22FromHindsight(null).countKilled, null);
  assert.equal(engine22FromHindsight({ read: true, countKilled: true, wave: "W4", direction: "UP" }).countKilled, true);
  assert.equal(engine22FromHindsight({ read: true, countKilled: false, wave: "W3", direction: "DOWN" }).submicro.direction, "DOWN");
});

test("pickZone: the zone whose lines or buffer hold the close; keeps the visit's zone", () => {
  const zones = [{ low: 100, high: 140 }, { low: 200, high: 240 }];
  assert.equal(pickZone({ zones, last: { close: 120, high: 121, low: 119 } }).low, 100);
  assert.equal(pickZone({ zones, last: { close: 170, high: 171, low: 169 } }), null);
});

test("replay step: no zone -> no record; the live decision, repeatable; no line -> no call", () => {
  const Z = [{ low: 7390, high: 7428 }], closes = [...Array.from({ length: 150 }, (_, i) => 7446 + 4 * Math.sin(i / 9)), 7436, 7428, 7420, 7412, 7404];
  const bars = closes.map((c, i) => { const o = i ? closes[i - 1] : c; return bar(i, o, Math.max(o, c), Math.min(o, c), c); }), now = bars.at(-1).closeTimeMs;
  const e22 = { read: true, countKilled: false, wave: "C", direction: "DOWN" }, rows = Array.from({ length: 160 }, (_, i) => ({ time: (T0 + i * 600000) / 1000, master: 55 }));
  const step = (x = {}) => replayEngine3V8Step({ bars10m: bars, zones: Z, engine22Line: e22, line: lineForReplay(rows, bars, now), indexes: { ok: true, set: "NIGHT", need: 3, total: 5, bull: 0, bear: 5 }, nowMs: now, ...x });
  const a = step();
  assert.equal(a.record.call, "SHORT", a.record.reasons.join(" | ")); assert.deepEqual(a.record, step().record);
  assert.equal(a.record.replay.engine22Source, "HINDSIGHT_?");
  assert.equal(a.nextState.ledger.length, 1);
  assert.equal(step({ line: null }).record.call, "WAIT");
  assert.equal(step({ zones: [{ low: 100, high: 140 }] }).record, null);
});

test("the line in a replay is the one that was known: a close's reading counts 5 minutes later", () => {
  const ten = [0, 1, 2].map((i) => ({ closeTimeMs: Date.UTC(2026, 10, 2, 15, 10 + i * 10) })), at = ten.at(-1).closeTimeMs; // 15:30
  const rows = [{ time: at / 1000, master: 40 }];
  assert.equal(lineForReplay(rows, ten, at).ok, false);
  assert.equal(lineForReplay(rows, ten, at + 5 * 60000).color, "RED");
});

test("helpers: first touch (stop first on the same bar), price shift, zones as of the session, summary", () => {
  const bars = [bar(0, 120, 121, 119, 120), bar(1, 120, 160, 90, 120)];
  assert.equal(firstTouch(bars, 0, "LONG", 95, 150).outcome, "BOTH_SAME_BAR_STOP_FIRST");
  assert.equal(shiftRead({ nextLevel: { price: 7100 }, levels: [], invalidation: { price: 7000 } }, 64).nextLevel.price, 7036);
  const at = zonesAtFactory([{ sha: "a", committed: "2026-11-01T10:00:00-07:00", zones: [] }, { sha: "b", committed: "2026-11-02T10:00:00-07:00", zones: [] }]);
  assert.equal(at(Date.parse("2026-11-02T18:00:00Z")).sha, "a"); // b came after the session opened (Nov 1 22:00Z)
  assert.equal(summarize([{ side: "LONG", e22Dir: "UP", outcome: "P1", reward: 30, risk: 20 }]).withEngine22.netPts, 30);
});
