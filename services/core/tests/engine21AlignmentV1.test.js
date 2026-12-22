import test from "node:test";
import assert from "node:assert/strict";
import {
  FRAMES, SYMBOLS_V1, computeEngine21AlignmentV1, latestFinishedCandle, readPrice, readSymbol, toFinishedCandles,
} from "../logic/engine21AlignmentV1.js";

const NOW = Date.UTC(2026, 0, 6, 17, 56, 23);
const FRAME_SEC = FRAMES["10m"];
const LAST = latestFinishedCandle(NOW, FRAME_SEC);
const trend = (dir, { n = 300, last = LAST } = {}) =>
  Array.from({ length: n }, (_, i) => ({ time: last - (n - 1 - i) * FRAME_SEC, close: 1000 + dir * i }));
const feed = (dirFor) => async (path) => trend(dirFor(SYMBOLS_V1.find((s) => s.path === path).symbol));

test("uses the last finished clock candle, not the forming one", () => {
  assert.equal(new Date(LAST * 1000).toISOString(), "2026-01-06T17:40:00.000Z");
  const bars = [...trend(1), { time: LAST + FRAME_SEC, close: 1 }];
  assert.equal(readSymbol({ symbol: "SPY" }, bars, LAST, FRAME_SEC).marketSide, "BULL");
});

test("1m bars roll into clock-aligned 10m candles", () => {
  const bars = Array.from({ length: 20 }, (_, i) => ({ time: LAST - FRAME_SEC + i * 60, close: i + 1 }));
  assert.deepEqual(toFinishedCandles(bars, LAST, FRAME_SEC), [{ time: LAST - FRAME_SEC, close: 10 }, { time: LAST, close: 20 }]);
});

test("VIX is inverse: indexes down + VIX up = full bear", async () => {
  const r = (await computeEngine21AlignmentV1({ nowMs: NOW, getBars: feed((s) => (s === "VIX" ? 1 : -1)) })).frames["10m"];
  assert.deepEqual([r.state, r.side, r.count, r.total], ["FULL", "BEAR", 8, 8]);
  const vix = r.symbols.find((s) => s.symbol === "VIX");
  assert.deepEqual([vix.ownTrend, vix.marketSide, vix.aligned], ["UP", "BEAR", true]);
});

test("VIX moving with the indexes is the one not aligned", async () => {
  const r = (await computeEngine21AlignmentV1({ nowMs: NOW, getBars: feed(() => 1) })).frames["10m"];
  assert.deepEqual([r.state, r.side, r.count], ["NEAR", "BULL", 7]);
  assert.deepEqual(r.symbols.filter((s) => s.aligned === false).map((s) => s.symbol), ["VIX"]);
});

test("a stale or failed feed never counts as aligned", async () => {
  const good = feed((s) => (s === "VIX" ? -1 : 1));
  const { frames: { "10m": r } } = await computeEngine21AlignmentV1({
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
  const r = (await computeEngine21AlignmentV1({ nowMs: NOW, getBars: feed((s) => (up.includes(s) ? 1 : -1)) })).frames["10m"];
  assert.deepEqual([r.state, r.side], ["SPLIT", null]);
});

test("price is live and the change is measured from today's 9:30 ET open", () => {
  const at = (h, m, open, close) => ({ time: Date.UTC(2026, 0, 6, h, m) / 1000, open, close });
  const bars = [at(14, 29, 90, 90), at(14, 30, 100, 101), at(17, 55, 97, 98)];
  const p = readPrice(bars, NOW);
  assert.deepEqual([p.price, p.open, p.change, p.changePct, p.priceFresh], [98, 100, -2, -2, true]);
});

test("the open follows New York summer time", () => {
  const now = Date.UTC(2026, 6, 7, 15, 0);
  const p = readPrice([{ time: Date.UTC(2026, 6, 7, 13, 30) / 1000, open: 50, close: 51 }], now);
  assert.equal(p.open, 50);
  assert.equal(p.priceFresh, false);
});

test("before the open there is a price but no change; yesterday's open is never used", () => {
  const now = Date.UTC(2026, 0, 6, 14, 0);
  const bars = [{ time: Date.UTC(2026, 0, 5, 14, 30) / 1000, open: 80, close: 80 }, { time: now / 1000 - 60, open: 99, close: 99 }];
  const p = readPrice(bars, now);
  assert.deepEqual([p.price, p.open, p.change], [99, null, null]);
});

test("10m and 30m are separate reads: a fresh turn shows on 10m first", async () => {
  const last30 = latestFinishedCandle(NOW, FRAMES["30m"]);
  assert.equal(new Date(last30 * 1000).toISOString(), "2026-01-06T17:00:00.000Z");
  // Falling for days, then a sharp rally that starts after the last finished 30m candle.
  const bars = trend(-1).map((b) => (b.time >= last30 + 1800 ? { ...b, close: 1200 } : b));
  const r = await computeEngine21AlignmentV1({ nowMs: NOW, getBars: async () => bars });
  assert.equal(r.frames["10m"].symbols[1].marketSide, "BULL");
  assert.equal(r.frames["30m"].symbols[1].marketSide, "BEAR");
});
