// Engine 22 wave cards: how far a running wave has gone and which boxes are green. A finished candle's wick is enough, and a green box stays
// green until a new count (rule 6). The result is remembered, because the price feed only holds a short window.
import {closeTimeUtc} from "./candles.js";
import {addSeen} from "./coverage.js";
import {candlesFor} from "./lines.js";
import {convertPrice} from "./priceFrame.js";

/** room (only when it was used): the closes past the start of the wave that were allowed because it may be a flat (followCount.js).
 *  {first: the first of them, lastMs: the last, as, inside: the inside A that allowed them, doubt: {forMs, sinceMs} since when the smaller waves no longer show
 *  that flat, for the closes up to forMs, own: a line of Brian's own allowed them, acceptedMs: Brian looked again, so the closes up to here need no new look} */
export const emptyWave = (up, contract) => ({up, contract, touches: {}, furthest: null, wickOnly: {}, wicks: {}, closes: {highest: null, lowest: null}, seen: []});
/** A remembered wave in today's contract (only its prices move). */
export function waveInContract(rec, contract, rolls) {
  if (!rec || rec.contract === contract) return rec;
  const move = p => (typeof p === "number" ? convertPrice(p, rec.contract, contract, rolls) : p);
  const each = o => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, v && typeof v === "object" ? {...v, price: move(v.price)} : v]));
  return {...rec, contract, furthest: rec.furthest ? {...rec.furthest, price: move(rec.furthest.price)} : null, touches: each(rec.touches), wicks: each(rec.wicks),
    closes: Object.fromEntries(Object.entries(rec.closes ?? {}).map(([k, v]) => [k, v && {...v, close: move(v.close)}])),
    ...(rec.room ? {room: {...rec.room, first: {...rec.room.first, close: move(rec.room.first.close)}}} : {})};
}
export function followWave({rec, start, up, boxes, candles, missingBetween}) {
  const mine = candlesFor(candles, {fromMs: start.afterMs}), out = {...rec, touches: {...rec.touches}, closes: {...rec.closes}};
  if (!mine.length) return out;
  out.seen = addSeen(rec.seen, mine, missingBetween);
  for (const c of mine) {
    const p = up ? c.high : c.low;
    if (!out.furthest || (up ? p > out.furthest.price : p < out.furthest.price)) out.furthest = {price: p, atUtc: closeTimeUtc(c), candleStartUtc: new Date(c.t).toISOString()};
    const close = {close: c.close, closeAtUtc: closeTimeUtc(c), startMs: c.t}, {highest, lowest} = out.closes; // facts for a recount that moves the line
    if (!highest || c.close > highest.close) out.closes.highest = close;
    if (!lowest || c.close < lowest.close) out.closes.lowest = close;
    for (const b of boxes) {
      const k = String(b.ratio);
      if (!out.touches[k] && (up ? p >= b.price : p <= b.price)) out.touches[k] = {atUtc: closeTimeUtc(c), candleStartUtc: new Date(c.t).toISOString(), price: p};
    }
  }
  return out;
}
