// Engine 22 wave cards: does a finished 10-minute candle close past a line? A wick past it is only a warning.
import {CANDLE_MS, closeTimeUtc} from "./candles.js";
export const closedPast = (close, line) => (line.side === "ABOVE" ? close > line.price : close < line.price);
export const wickedPast = (c, line) => (line.side === "ABOVE" ? c.high > line.price : c.low < line.price);
/** Candles that can judge a line: they start after the candle the wave started in, up to (and with) the one it ended in. */
export const candlesFor = (candles, line) => candles.filter(c => c.t > floorCandle(line.fromMs) && (line.toMs === undefined || line.toMs === null || c.t <= line.toMs));
export const floorCandle = ms => Math.floor(ms / CANDLE_MS) * CANDLE_MS;
/** {broken: {close, closeAtUtc, startMs} | null, wick: {price, atUtc} | null}: first close past, and first wick past while no close did. */
export function checkLine(line, candles) {
  let wick = null;
  for (const c of candlesFor(candles, line)) {
    if (closedPast(c.close, line)) return {broken: {close: c.close, closeAtUtc: closeTimeUtc(c), startMs: c.t}, wick};
    if (!wick && wickedPast(c, line)) wick = {price: line.side === "ABOVE" ? c.high : c.low, atUtc: closeTimeUtc(c)};
  }
  return {broken: null, wick};
}
