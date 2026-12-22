import test from "node:test";
import assert from "node:assert/strict";
import {
  FRAME_SEC, SYMBOLS_V1, computeEngine21AlignmentV1, latestFinishedCandle, readSymbol, toFinished10m,
} from "../logic/engine21AlignmentV1.js";

const NOW = Date.UTC(2026, 0, 6, 17, 56, 23);
const LAST = latestFinishedCandle(NOW);
const trend = (dir, { n = 100, last = LAST } = {}) =>
  Array.from({ length: n }, (_, i) => ({ time: last - (n - 1 - i) * FRAME_SEC, close: 1000 + dir * i }));
const feed = (dirFor) => async (path) => trend(dirFor(SYMBOLS_V1.find((s) => s.path === path).symbol));

test("uses the last finished clock candle, not the forming one", () => {
  assert.equal(new Date(LAST * 1000).toISOString(), "2026-01-06T17:40:00.000Z");
  const bars = [...trend(1), { time: LAST + FRAME_SEC, close: 1 }];
  assert.equal(readSymbol({ symbol: "SPY" }, bars, LAST).marketSide, "BULL");
});

test("1m bars roll into clock-aligned 10m candles", () => {
  const bars = Array.from({ length: 20 }, (_, i) => ({ time: LAST - FRAME_SEC + i * 60, close: i + 1 }));
  assert.deepEqual(toFinished10m(bars, LAST), [{ time: LAST - FRAME_SEC, close: 10 }, { time: LAST, close: 20 }]);
});

test("VIX is inverse: indexes down + VIX up = full bear", async () => {
  const r = await computeEngine21AlignmentV1({ nowMs: NOW, getBars: feed((s) => (s === "VIX" ? 1 : -1)) });
  assert.deepEqual([r.state, r.side, r.count, r.total], ["FULL", "BEAR", 8, 8]);
  const vix = r.symbols.find((s) => s.symbol === "VIX");
  assert.deepEqual([vix.ownTrend, vix.marketSide, vix.aligned], ["UP", "BEAR", true]);
});

test("VIX moving with the indexes is the one not aligned", async () => {
  const r = await computeEngine21AlignmentV1({ nowMs: NOW, getBars: feed(() => 1) });
  assert.deepEqual([r.state, r.side, r.count], ["NEAR", "BULL", 7]);
  assert.deepEqual(r.symbols.filter((s) => s.aligned === false).map((s) => s.symbol), ["VIX"]);
});

test("a stale or failed feed never counts as aligned", async () => {
  const good = feed((s) => (s === "VIX" ? -1 : 1));
  const r = await computeEngine21AlignmentV1({
    nowMs: NOW,
    getBars: async (p) => {
      if (p.includes("MDY")) return trend(1, { last: LAST - FRAME_SEC });
      if (p.includes("DIA")) throw new Error("down");
      return good(p);
    },
  });
  assert.deepEqual([r.state, r.count, r.noDataCount], ["PARTIAL", 6, 2]);
  assert.equal(r.symbols.find((s) => s.symbol === "MDY").aligned, null);
});

test("ES comes from the futures feed, never the stock feed", () => {
  assert.match(SYMBOLS_V1.find((s) => s.symbol === "ES").path, /^\/api\/v1\/futures\/ohlc\?symbol=ES&/);
});

test("an even split has no side", async () => {
  const up = ["ES", "SPY", "QQQ", "IWM", "VIX"]; // VIX up = bear, so 4 bull / 4 bear
  const r = await computeEngine21AlignmentV1({ nowMs: NOW, getBars: feed((s) => (up.includes(s) ? 1 : -1)) });
  assert.deepEqual([r.state, r.side], ["SPLIT", null]);
});
