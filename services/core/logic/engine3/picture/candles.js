// Engine 3 PICTURE — every candle, every timeframe, built from 1m bars.
// Rebuild plan step 1 (docs/engines/ENGINE3.md §0): read price action first. Describes only; never calls.
//
// Rules (same as the reader):
//   * A candle is COMPLETED only when its close time is at or before `now`. The forming candle is returned
//     separately and always labelled as forming, so nothing reads a half-built candle as finished.
//   * Candles are named by their START time, like Brian's TradingView chart.
//   * Buckets up to 1h line up on the clock (UTC). 4h and daily candles line up on the CME session, which
//     opens 17:00 Chicago time (16:00 Arizona in winter), the same way TradingView draws ES.
//   * A gap in the data (no trades in a minute, the daily halt) never drops a candle; the candle just has
//     fewer 1m bars inside it (`bars`).
// Pure, no network.

import { DateTime } from "luxon";

const MIN = 60000;
export const TIMEFRAMES = ["1m", "5m", "10m", "15m", "30m", "1h", "4h", "1d"];
export const TF_MS = { "1m": MIN, "5m": 5 * MIN, "10m": 10 * MIN, "15m": 15 * MIN, "30m": 30 * MIN, "1h": 60 * MIN, "4h": 240 * MIN, "1d": 1440 * MIN };

const fin = (x) => typeof x === "number" && Number.isFinite(x);

/** Normalize raw bars ({time sec|ms} or {startMs}) to {startMs, open, high, low, close, volume}; oldest first; no duplicates. */
export function normalize1m(bars) {
  const map = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    if (!b) continue;
    let startMs = fin(b.startMs) ? b.startMs : fin(Number(b.time)) ? Number(b.time) : null;
    if (startMs === null) continue;
    if (startMs < 1e12) startMs *= 1000;
    const o = Number(b.open), h = Number(b.high), l = Number(b.low), c = Number(b.close);
    if (![o, h, l, c].every(Number.isFinite)) continue;
    map.set(startMs, { startMs, open: o, high: Math.max(h, o, c), low: Math.min(l, o, c), close: c, volume: Number(b.volume) || 0 });
  }
  return [...map.values()].sort((a, b) => a.startMs - b.startMs);
}

/** CME session start (17:00 America/Chicago) on or before ms. Handles daylight saving. */
export function sessionStartMs(ms) {
  const ct = DateTime.fromMillis(ms, { zone: "America/Chicago" });
  let s = ct.set({ hour: 17, minute: 0, second: 0, millisecond: 0 });
  if (s.toMillis() > ms) s = s.minus({ days: 1 });
  return s.toMillis();
}

/** Bucket start for a timeframe. */
export function bucketStart(ms, tf) {
  const step = TF_MS[tf];
  if (tf === "1d") return sessionStartMs(ms);
  if (tf === "4h") {
    const s = sessionStartMs(ms);
    return s + Math.floor((ms - s) / step) * step;
  }
  return Math.floor(ms / step) * step;
}

/** Bucket end (close time). Daily = next session start; 4h is cut at the next session start. */
export function bucketEnd(start, tf) {
  if (tf === "1d") return firstSessionAfter(start);
  if (tf === "4h") return Math.min(start + TF_MS["4h"], firstSessionAfter(start));
  return start + TF_MS[tf];
}
/** First session start strictly after ms (23h–25h later across daylight-saving changes). */
export function firstSessionAfter(ms) {
  return sessionStartMs(sessionStartMs(ms) + 26 * 3600e3);
}

/**
 * Aggregate normalized 1m bars into one timeframe.
 * @returns {{completed: object[], forming: object|null}} candles {tf, startMs, closeTimeMs, open, high, low, close, volume, bars, color}
 */
export function aggregate(bars1m, tf, now) {
  if (!TF_MS[tf]) throw new Error(`unknown timeframe ${tf}`);
  const groups = new Map();
  for (const b of bars1m) {
    if (b.startMs + MIN > now) continue; // the forming 1m bar is never used
    const k = bucketStart(b.startMs, tf);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(b);
  }
  const completed = [];
  let forming = null;
  for (const [k, g] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    const closeTimeMs = bucketEnd(k, tf);
    const c = {
      tf, startMs: k, closeTimeMs, open: g[0].open, high: Math.max(...g.map((x) => x.high)), low: Math.min(...g.map((x) => x.low)),
      close: g.at(-1).close, volume: g.reduce((s, x) => s + x.volume, 0), bars: g.length,
    };
    c.color = c.close > c.open ? "GREEN" : c.close < c.open ? "RED" : "DOJI";
    if (closeTimeMs <= now) completed.push(c);
    else forming = { ...c, forming: true, formingNotCompleted: true };
  }
  return { completed, forming };
}

/** Every timeframe at once. */
export function allTimeframes(rawBars1m, now, tfs = TIMEFRAMES) {
  const b1 = normalize1m(rawBars1m);
  const out = {};
  for (const tf of tfs) out[tf] = aggregate(b1, tf, now);
  return out;
}
