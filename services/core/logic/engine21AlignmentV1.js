// services/core/logic/engine21AlignmentV1.js
// Engine 21 v1 — index alignment, shown beside v0 (engine21Alignment.js is untouched).
// DISPLAY ONLY: no trading engine may read this until the owner approves it after a backtest.
//
// Owner rule sheet (Dec 22 2026):
//  - 8 symbols: ES (the futures contract the system is on now), SPY, QQQ, IWM, DIA, NVDA, MDY, VIX.
//  - Two separate reads, 10m and 30m, each on its own finished, clock-aligned candles.
//  - BULL = EMA10 > EMA20 and close > EMA20. BEAR = the opposite. Anything else = NEUTRAL.
//  - VIX is inverse: VIX falling counts BULL for the market, VIX rising counts BEAR.
//  - 8 of 8 = FULL, 7 of 8 = NEAR.
//  - Price and change since the stock open (9:30 ET for all 8, ES included) are live and shown only;
//    they never decide direction or alignment.
//  - A symbol without the latest finished candle is NO_DATA and never counts.

export const FRAMES = { "10m": 600, "30m": 1800 };
const CLOSE_GRACE_SEC = 10;
const MIN_BARS = 60; // enough for the EMA20 start value to wash out
const FETCH_TIMEOUT_MS = 20_000;
const CACHE_MS = 30_000;

export const SYMBOLS_V1 = [
  { symbol: "ES", barSec: 600, path: "/api/v1/futures/ohlc?symbol=ES&timeframe=10m&limit=1000" },
  // /api/v1/ohlc cuts candles from the minute of the request, so build them from 1m.
  ...["SPY", "QQQ", "IWM", "DIA", "NVDA", "MDY"].map((symbol) => ({
    symbol,
    path: `/api/v1/ohlc?symbol=${symbol}&timeframe=1m&limit=5000`,
  })),
  { symbol: "VIX", path: "/api/v1/ohlc?symbol=I%3AVIX&timeframe=1m&limit=5000", inverse: true },
];

export function latestFinishedCandle(nowMs, frameSec) {
  const nowSec = Math.floor(nowMs / 1000) - CLOSE_GRACE_SEC;
  return Math.floor(nowSec / frameSec) * frameSec - frameSec;
}

// Bars (1m or 10m, any order) -> [{ time, close }] on clock-aligned candles up to lastCandle.
export function toFinishedCandles(bars, lastCandle, frameSec) {
  const byCandle = new Map();
  const sorted = bars
    .map((b) => ({ time: Number(b?.time), close: Number(b?.close) }))
    .filter((b) => Number.isFinite(b.time) && Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.time - b.time);
  for (const b of sorted) {
    const candle = Math.floor(b.time / frameSec) * frameSec;
    if (candle <= lastCandle) byCandle.set(candle, b.close);
  }
  return [...byCandle].map(([time, close]) => ({ time, close }));
}

export function ema(values, length) {
  const k = 2 / (length + 1);
  return values.reduce((prev, v) => v * k + prev * (1 - k));
}

const ET = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});
function etParts(sec) {
  const p = Object.fromEntries(ET.formatToParts(new Date(sec * 1000)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}

// Latest price (may be from the forming candle) and the move since today's 9:30 ET open.
export function readPrice(bars, nowMs, barSec = 60) {
  const nowSec = nowMs / 1000;
  const sorted = bars.filter((b) => Number(b?.close) > 0 && Number(b?.time) <= nowSec).sort((a, b) => a.time - b.time);
  const last = sorted[sorted.length - 1];
  const none = { price: null, priceTime: null, priceFresh: false, open: null, change: null, changePct: null };
  if (!last) return none;
  const today = etParts(nowSec).day;
  // The opening bar; a thin symbol may print its first trade a few minutes late.
  const openBar = sorted.find((b) => {
    if (nowSec - b.time > 86_400) return false;
    const t = etParts(b.time);
    return t.day === today && t.minute >= 570 && t.minute < 580;
  });
  const open = Number(openBar?.open) > 0 ? Number(openBar.open) : null;
  const price = Number(last.close);
  return {
    price,
    priceTime: new Date(last.time * 1000).toISOString(),
    priceFresh: nowSec - last.time <= barSec + 300,
    open,
    change: open === null ? null : price - open,
    changePct: open === null ? null : ((price - open) / open) * 100,
  };
}

export function readSymbol({ symbol, inverse = false }, bars, lastCandle, frameSec) {
  const candles = toFinishedCandles(bars, lastCandle, frameSec);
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

// One fetch per symbol feeds both frames and the price, so they can never come from different data.
export function loadFeeds(getBars = fetchBars) {
  return Promise.all(
    SYMBOLS_V1.map(async (def) => {
      try {
        return { def, bars: await getBars(def.path) };
      } catch {
        return { def, bars: [], reason: "FEED_ERROR" };
      }
    })
  );
}

// The reading for one finished candle. Bars after that candle are ignored (no lookahead).
export function readFrame(feeds, candle, frameSec) {
  return {
    candleClose: new Date((candle + frameSec) * 1000).toISOString(),
    ...summarize(
      feeds.map(({ def, bars, reason }) => ({
        ...readSymbol(def, bars, candle, frameSec),
        ...(reason ? { reason } : {}),
      }))
    ),
  };
}

export async function computeEngine21AlignmentV1({ nowMs = Date.now(), getBars = fetchBars } = {}) {
  const feeds = await loadFeeds(getBars);
  const frames = {};
  for (const [tf, frameSec] of Object.entries(FRAMES)) {
    frames[tf] = readFrame(feeds, latestFinishedCandle(nowMs, frameSec), frameSec);
  }
  return {
    ok: true,
    schema: "engine21.alignment.v1",
    displayOnly: true,
    prices: feeds.map(({ def, bars }) => ({
      symbol: def.symbol,
      inverse: Boolean(def.inverse),
      ...readPrice(bars, nowMs, def.barSec),
    })),
    frames,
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
