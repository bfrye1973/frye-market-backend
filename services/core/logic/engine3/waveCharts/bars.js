// Engine 3 WAVE CHARTS — candles for the four charts. PURE. NO LOOKAHEAD: only candles that had closed by `now` count as
// completed; the candle still forming is rebuilt from finished 5-minute candles.

import { aggregate, bucketStart, bucketEnd, normalize1m, sessionStartMs, TF_MS } from "../picture/candles.js";

const closed = (bars, tf, now) => normalize1m(bars).filter((b) => b.startMs + TF_MS[tf] <= now);

export function candlesFor(tf, barsByTf, now) {
  let completed;
  if (tf === "4h") completed = aggregate(closed(barsByTf["1h"], "1h", now), "4h", now).completed;
  else completed = closed(barsByTf[tf], tf, now);
  const k = bucketStart(now, tf);
  const parts = closed(barsByTf["5m"], "5m", now).filter((b) => b.startMs >= k && b.startMs < bucketEnd(k, tf));
  const last = completed.at(-1);
  let forming = null;
  if (parts.length && (!last || last.startMs < k)) {
    forming = { startMs: k, open: parts[0].open, high: Math.max(...parts.map((b) => b.high)), low: Math.min(...parts.map((b) => b.low)), close: parts.at(-1).close, volume: 0, forming: true };
  }
  return { completed, forming };
}

/** The window: the last N candles, or every candle of the last N trading days (a trading day opens 16:00 AZ in winter). */
export function windowOf({ completed, forming }, view) {
  const all = forming ? [...completed, forming] : completed;
  if (view.bars) return all.slice(-view.bars);
  const days = [...new Set(all.map((c) => sessionStartMs(c.startMs)))].slice(-view.sessions);
  return days.length ? all.filter((c) => c.startMs >= days[0]) : [];
}
export const tradingDays = (candles) => new Set(candles.map((c) => sessionStartMs(c.startMs))).size;
