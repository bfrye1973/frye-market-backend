// services/core/logic/engine21AlignmentV1.js
// Engine 21 v1 — index alignment, shown beside v0 (engine21Alignment.js is untouched).
// DISPLAY ONLY: no trading engine may read this until the owner approves it after a backtest.
//
// Owner rule sheet (Dec 22 2026):
//  - 8 symbols: ES (the futures contract the system is on now), SPY, QQQ, IWM, DIA, NVDA, MDY, VIX.
//  - Finished, clock-aligned 10m candles only.
//  - BULL = EMA10 > EMA20 and close > EMA20. BEAR = the opposite. Anything else = NEUTRAL.
//  - VIX is inverse: VIX falling counts BULL for the market, VIX rising counts BEAR.
//  - 8 of 8 = FULL, 7 of 8 = NEAR.
//  - A symbol without the latest finished candle is NO_DATA and never counts.

export const FRAME_SEC = 600;
const CLOSE_GRACE_SEC = 10;
const MIN_BARS = 60; // enough for the EMA20 start value to wash out
const FETCH_TIMEOUT_MS = 20_000;
const CACHE_MS = 30_000;

export const SYMBOLS_V1 = [
  { symbol: "ES", path: "/api/v1/futures/ohlc?symbol=ES&timeframe=10m&limit=300" },
  // /api/v1/ohlc cuts 10m candles from the minute of the request, so build them from 1m.
  ...["SPY", "QQQ", "IWM", "DIA", "NVDA", "MDY"].map((symbol) => ({
    symbol,
    path: `/api/v1/ohlc?symbol=${symbol}&timeframe=1m&limit=2000`,
  })),
  { symbol: "VIX", path: "/api/v1/ohlc?symbol=I%3AVIX&timeframe=1m&limit=2000", inverse: true },
];

export function latestFinishedCandle(nowMs) {
  const nowSec = Math.floor(nowMs / 1000) - CLOSE_GRACE_SEC;
  return Math.floor(nowSec / FRAME_SEC) * FRAME_SEC - FRAME_SEC;
}

// Bars (1m or 10m, any order) -> [{ time, close }] on clock-aligned 10m candles up to lastCandle.
export function toFinished10m(bars, lastCandle) {
  const byCandle = new Map();
  const sorted = bars
    .map((b) => ({ time: Number(b?.time), close: Number(b?.close) }))
    .filter((b) => Number.isFinite(b.time) && Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.time - b.time);
  for (const b of sorted) {
    const candle = Math.floor(b.time / FRAME_SEC) * FRAME_SEC;
    if (candle <= lastCandle) byCandle.set(candle, b.close);
  }
  return [...byCandle].map(([time, close]) => ({ time, close }));
}

export function ema(values, length) {
  const k = 2 / (length + 1);
  return values.reduce((prev, v) => v * k + prev * (1 - k));
}

export function readSymbol({ symbol, inverse = false }, bars, lastCandle) {
  const candles = toFinished10m(bars, lastCandle);
  const last = candles[candles.length - 1];
  const base = { symbol, inverse, close: null, ema10: null, ema20: null, ownTrend: null, marketSide: "NO_DATA" };
  if (!last || last.time !== lastCandle) return { ...base, reason: "NO_LATEST_CANDLE" };
  if (candles.length < MIN_BARS) return { ...base, reason: "NOT_ENOUGH_HISTORY" };

  const closes = candles.map((c) => c.close);
  const ema10 = ema(closes, 10);
  const ema20 = ema(closes, 20);
  const up = ema10 > ema20 && last.close > ema20;
  const down = ema10 < ema20 && last.close < ema20;
  const ownTrend = up ? "UP" : down ? "DOWN" : "FLAT";
  const marketSide = ownTrend === "FLAT" ? "NEUTRAL" : (ownTrend === "UP") !== inverse ? "BULL" : "BEAR";
  return { ...base, close: last.close, ema10, ema20, ownTrend, marketSide };
}

export function summarize(rows) {
  const bull = rows.filter((r) => r.marketSide === "BULL").length;
  const bear = rows.filter((r) => r.marketSide === "BEAR").length;
  const side = bull === bear ? null : bull > bear ? "BULL" : "BEAR";
  const count = Math.max(bull, bear);
  const total = rows.length;
  const state = !side ? "SPLIT" : count === total ? "FULL" : count === total - 1 ? "NEAR" : "PARTIAL";
  return {
    state,
    side,
    count,
    total,
    bullCount: bull,
    bearCount: bear,
    noDataCount: rows.filter((r) => r.marketSide === "NO_DATA").length,
    symbols: rows.map((r) => ({
      ...r,
      aligned: r.marketSide === "NO_DATA" || !side ? null : r.marketSide === side,
    })),
  };
}

async function fetchBars(path) {
  const base = process.env.ENGINE21_OHLC_BASE_URL || `http://127.0.0.1:${Number(process.env.PORT) || 8080}`;
  const res = await fetch(base + path, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error("NOT_A_BAR_LIST");
  return data;
}

export async function computeEngine21AlignmentV1({ nowMs = Date.now(), getBars = fetchBars } = {}) {
  const lastCandle = latestFinishedCandle(nowMs);
  const rows = await Promise.all(
    SYMBOLS_V1.map(async (def) => {
      try {
        return readSymbol(def, await getBars(def.path), lastCandle);
      } catch {
        return { ...readSymbol(def, [], lastCandle), reason: "FEED_ERROR" };
      }
    })
  );
  return {
    ok: true,
    schema: "engine21.alignment.v1",
    displayOnly: true,
    tf: "10m",
    candleStart: new Date(lastCandle * 1000).toISOString(),
    candleClose: new Date((lastCandle + FRAME_SEC) * 1000).toISOString(),
    ...summarize(rows),
    updatedAt: new Date(nowMs).toISOString(),
  };
}

// One shared read for every open screen, so more tabs never mean more data calls.
let cached = null;
let inFlight = null;
export function getEngine21AlignmentV1() {
  if (cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.value);
  if (!inFlight) {
    inFlight = computeEngine21AlignmentV1()
      .then((value) => {
        cached = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}
