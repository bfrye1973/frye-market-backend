// The 30-minute ES Master line: Strategy 1's turn or Strategy 2's (docs/engines/ENGINE3.md §0). Synthetic readings.
import test from "node:test";
import assert from "node:assert/strict";
import { nextColor, esMasterLineAt, last30mCloseMs, lineAgainstTrade, readEsMasterRows } from "../logic/strategy1/esMasterLine.js";

const MIN = 60000, T = Date.UTC(2026, 11, 30, 15, 0);
const rows = (vals, endMs = T) => vals.map((master, i) => ({ time: (endMs - (vals.length - 1 - i) * 10 * MIN) / 1000, master }));

test("Brian's colours: red under 48 until 50, green over 61 until under 59, yellow between", () => {
  const walk = (v) => v.reduce((a, x) => [...a, nextColor(a.at(-1) ?? null, x)], []);
  assert.deepEqual(walk([55, 48, 47.9, 49.9, 50, 48.5]), ["YELLOW", "YELLOW", "RED", "RED", "YELLOW", "YELLOW"]);
  assert.deepEqual(walk([61, 61.1, 59, 58.9, 60]), ["YELLOW", "GREEN", "GREEN", "YELLOW", "YELLOW"]);
  assert.deepEqual(walk([70, 40, 70]), ["GREEN", "RED", "GREEN"]);
});
test("judged on the last finished 30-minute close, never on a later reading", () => {
  assert.equal(esMasterLineAt([...rows([55, 55]), { time: (T + 10 * MIN) / 1000, master: 30 }], T).color, "YELLOW");
  assert.equal(last30mCloseMs([0, 10, 20, 30].map((m) => ({ closeTimeMs: T + m * MIN - 0 }))), T + 30 * MIN);
  assert.equal(last30mCloseMs([{ closeTimeMs: T + 10 * MIN }]), null);
});
test("the reading of that close is not in yet = not known; a hole is filled only when a newer reading proves it", () => {
  assert.deepEqual([esMasterLineAt(rows([55, 55], T - 10 * MIN), T).ok, esMasterLineAt(rows([55, 55], T - 10 * MIN), T).reason], [false, "ES_MASTER_READING_NOT_IN_YET"]);
  assert.equal(esMasterLineAt([...rows([55, 55], T - 10 * MIN), { time: (T + 10 * MIN) / 1000, master: 55 }], T).ok, true);
  assert.equal(esMasterLineAt([...rows([55], T - 40 * MIN), { time: (T + 10 * MIN) / 1000, master: 55 }], T).ok, false);
  assert.equal(esMasterLineAt([], T).ok, false); assert.equal(esMasterLineAt(rows([55]), null).ok, false);
});
test("an open trade: against us = long and red, short and green, on a candle finished after the entry", () => {
  const line = (color) => ({ ok: true, color, atMs: T }), long = { direction: "LONG", entryMs: T - MIN }, short = { direction: "SHORT", entryMs: T - MIN };
  assert.equal(lineAgainstTrade(line("RED"), long), true); assert.equal(lineAgainstTrade(line("GREEN"), short), true);
  assert.equal(lineAgainstTrade(line("GREEN"), long), false); assert.equal(lineAgainstTrade(line("RED"), short), false);
  assert.equal(lineAgainstTrade(line("YELLOW"), long), false);
  assert.equal(lineAgainstTrade(line("RED"), { ...long, entryMs: T }), false, "the candle finished before we were in");
  assert.equal(lineAgainstTrade({ ok: false, color: null }, long), false);
});
test("a failed read is an empty list, never an error", async () => {
  assert.deepEqual(await readEsMasterRows({ env: {}, fetchImpl: async () => { throw new Error("down"); } }), []);
  assert.equal((await readEsMasterRows({ env: {}, fetchImpl: async () => ({ ok: true, json: async () => ({ rows: [{ time: 1, master: 50 }] }) }) })).length, 1);
});
