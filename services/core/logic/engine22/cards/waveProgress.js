// Engine 22 wave cards: how far a running wave has gone and which boxes are green. A finished candle's wick is enough, and a green box stays
// green until a new count (rule 6). The result is remembered, because the price feed only holds a short window.
import {CANDLE_MS, closeTimeUtc} from "./candles.js";
import {candlesFor, floorCandle} from "./lines.js";
import {convertPrice} from "./priceFrame.js";

export const emptyWave = (up, contract) => ({up, contract, touches: {}, furthest: null, wickOnly: {}, wicks: {}, wholeWave: false, checkedFromUtc: null, checkedToUtc: null});
/** A remembered wave in today's contract (only its prices move). */
export function waveInContract(rec, contract, rolls) {
  if (!rec || rec.contract === contract) return rec;
  const move = p => (typeof p === "number" ? convertPrice(p, rec.contract, contract, rolls) : p);
  const each = o => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, v && typeof v === "object" ? {...v, price: move(v.price)} : v]));
  return {...rec, contract, furthest: rec.furthest ? {...rec.furthest, price: move(rec.furthest.price)} : null, touches: each(rec.touches), wicks: each(rec.wicks)};
}
export function followWave({rec, start, up, boxes, candles, missingBetween}) {
  const mine = candlesFor(candles, {fromMs: start.afterMs}), out = {...rec, touches: {...rec.touches}};
  if (!mine.length) return out;
  const first = mine[0].t, lastSeen = rec.checkedToUtc ? Date.parse(rec.checkedToUtc) : null;
  // wholeWave = every open-market candle since the wave started has been looked at, now or on an earlier run.
  const fromStart = missingBetween(floorCandle(start.afterMs) + CANDLE_MS, first) === 0;
  out.wholeWave = fromStart || (rec.wholeWave && lastSeen !== null && missingBetween(lastSeen, first) === 0);
  for (const c of mine) {
    const p = up ? c.high : c.low;
    if (!out.furthest || (up ? p > out.furthest.price : p < out.furthest.price)) out.furthest = {price: p, atUtc: closeTimeUtc(c), candleStartUtc: new Date(c.t).toISOString()};
    for (const b of boxes) {
      const k = String(b.ratio);
      if (!out.touches[k] && (up ? p >= b.price : p <= b.price)) out.touches[k] = {atUtc: closeTimeUtc(c), candleStartUtc: new Date(c.t).toISOString(), price: p};
    }
  }
  out.checkedFromUtc = [rec.checkedFromUtc, new Date(first).toISOString()].filter(Boolean).sort()[0];
  out.checkedToUtc = [rec.checkedToUtc, new Date(mine.at(-1).t + CANDLE_MS).toISOString()].filter(Boolean).sort().at(-1);
  return out;
}
