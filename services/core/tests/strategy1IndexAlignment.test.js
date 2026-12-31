// Strategy 1's index rule: 5 of 8 in stock hours, 3 of 5 at night (docs/engines/ENGINE3.md §1 rule 6). Synthetic prices only.
import test from "node:test";
import assert from "node:assert/strict";
import { indexSetAt, indexLock, readIndexAlignment, NIGHT_SYMBOLS } from "../logic/strategy1/indexAlignment.js";
import { indexesAtFrom, sidesOf, to30, DAY_SYMBOLS } from "../logic/engine20/indexHistory.js";

const MIN = 60000, DAY = Date.UTC(2026, 11, 30, 17, 5), NIGHT = Date.UTC(2026, 11, 31, 3, 5); // 10:05 AZ, 20:05 AZ
const json = (x) => ({ ok: true, json: async () => x });
const bars = (dir, endMs, n = 300) => Array.from({ length: n }, (_, i) => ({ time: endMs / 1000 - (n - i) * 600, close: 1000 + dir * i }));

test("day = the New York stock session, night = every other hour", () => {
  for (const [ms, want] of [[Date.UTC(2026, 11, 30, 14, 29), "NIGHT"], [Date.UTC(2026, 11, 30, 14, 30), "DAY"], [Date.UTC(2026, 11, 30, 20, 59), "DAY"], [Date.UTC(2026, 11, 30, 21, 0), "NIGHT"], [Date.UTC(2026, 6, 8, 13, 30), "DAY"], [NIGHT, "NIGHT"]]) assert.equal(indexSetAt(ms), want, new Date(ms).toISOString());
});
test("the lock: at least 5 of 8, at least 3 of 5, on the trade's own side", () => {
  const day = (bull, bear) => ({ ok: true, set: "DAY", need: 5, total: 8, bull, bear, noData: 0 }), night = (bull, bear) => ({ ok: true, set: "NIGHT", need: 3, total: 5, bull, bear, noData: 0 });
  assert.deepEqual([indexLock("LONG", day(5, 3)).pass, indexLock("LONG", day(4, 0)).pass, indexLock("SHORT", day(5, 3)).pass, indexLock("SHORT", day(0, 5)).pass], [true, false, false, true]);
  assert.deepEqual([indexLock("LONG", night(3, 2)).pass, indexLock("LONG", night(2, 0)).pass, indexLock("SHORT", night(1, 3)).pass], [true, false, true]);
  assert.equal(indexLock("LONG", null).pass, false); assert.equal(indexLock("LONG", { ok: false, reason: "X" }).pass, false);
});
test("day: Engine 21's own 30-minute card, only when it is the last finished candle", async () => {
  const card = (candleClose, total = 8) => ({ frames: { "30m": { candleClose, total, bullCount: 1, bearCount: 6, noDataCount: 1, symbols: [{ symbol: "VIX", marketSide: "BEAR" }] } } });
  const read = (c) => readIndexAlignment({ env: {}, nowMs: DAY, fetchImpl: async (u) => { assert.match(u, /engine21-alignment\/v1$/); return json(c); } });
  const r = await read(card("2026-12-30T17:00:00.000Z"));
  assert.deepEqual([r.ok, r.set, r.need, r.bull, r.bear, r.noData], [true, "DAY", 5, 1, 6, 1]);
  assert.equal((await read(card("2026-12-30T16:30:00.000Z"))).reason, "INDEXES_NOT_IN_YET");
  assert.equal((await read(card("2026-12-30T17:00:00.000Z", 4))).ok, false, "another card shape is never trusted");
  assert.equal((await read({})).ok, false);
});
test("night: the five futures indexes with Engine 21's rule; a missing or late one does not count; a failed read = not known", async () => {
  const end = Date.UTC(2026, 11, 31, 3, 0), asked = [];
  const read = (of) => readIndexAlignment({ env: {}, nowMs: NIGHT, fetchImpl: async (u) => { const s = new URL(u).searchParams.get("symbol"); asked.push(s); return of(s); } });
  const r = await read((s) => { if (s === "EMD") throw new Error("down"); return json(s === "RTY" ? bars(-1, end) : s === "YM" ? bars(1, end - 60 * MIN) : bars(1, end)); });
  assert.deepEqual(asked, [...NIGHT_SYMBOLS]);
  assert.deepEqual([r.ok, r.set, r.need, r.total, r.bull, r.bear, r.noData], [true, "NIGHT", 3, 5, 2, 1, 2]);
  assert.equal(indexLock("LONG", r).pass, false);
  assert.equal(indexLock("SHORT", await read(() => json(bars(-1, end)))).pass, true);
  const none = await read(() => { throw new Error("down"); });
  assert.deepEqual([indexLock("LONG", none).pass, indexLock("SHORT", none).pass], [false, false]);
});
test("backtest: only finished candles, VIX in reverse, no history = not known", () => {
  const end = Date.UTC(2026, 11, 30, 17, 0), b30 = (dir) => to30(bars(dir, end, 600));
  const day = Object.fromEntries(DAY_SYMBOLS.map((s) => [s, sidesOf(b30(s === "VIX" ? 1 : -1), s === "VIX")])), at = indexesAtFrom({ day, night: {} });
  assert.deepEqual([at(DAY).bear, at(DAY).bull], [8, 0]);
  assert.equal(at(NIGHT).ok, false);
  const turn = [...b30(1), { time: end / 1000, close: 1 }]; // the 17:00 candle crashes; it finishes at 17:30
  const es = indexesAtFrom({ day: Object.fromEntries(DAY_SYMBOLS.map((s) => [s, sidesOf(turn)])), night: {} });
  assert.equal(es(Date.UTC(2026, 11, 30, 17, 29)).bull, 8); assert.equal(es(Date.UTC(2026, 11, 30, 17, 30)).bull, 0);
});
