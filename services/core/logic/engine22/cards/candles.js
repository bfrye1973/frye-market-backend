// Engine 22 wave cards: finished 10-minute candles only. A candle counts once it has closed and had a minute to settle.
export const CANDLE_MS = 10 * 60000;
export const SETTLE_MS = 60000; // same wait the live touch and gate layers use
const num = v => (typeof v === "number" && Number.isFinite(v) ? v : null);
export function candleStartMs(b) {
  const v = b?.time ?? b?.t ?? b?.startUtc ?? b?.barStartUtc;
  if (typeof v === "number" && Number.isFinite(v)) return v < 1e11 ? v * 1000 : v;
  const n = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
/** {t, high, low, close} sorted, one per start. A candle with a missing, crossed or non-positive price is dropped and counted. */
export function finishedCandles(bars, nowMs) {
  const byStart = new Map();
  let dropped = 0;
  for (const b of Array.isArray(bars) ? bars : []) {
    const t = candleStartMs(b), high = num(b?.high ?? b?.h), low = num(b?.low ?? b?.l), close = num(b?.close ?? b?.c);
    if (t === null || high === null || low === null || close === null || low <= 0 || high < low || close > high || close < low) { dropped++; continue; }
    if (t + CANDLE_MS + SETTLE_MS > nowMs) continue;
    byStart.set(t, {t, high, low, close});
  }
  return {candles: [...byStart.values()].sort((a, b) => a.t - b.t), dropped};
}
export const closeTimeUtc = c => new Date(c.t + CANDLE_MS).toISOString();
