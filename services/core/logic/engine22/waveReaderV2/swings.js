// Engine 22 Wave Reader V2: the real highs and lows of the finished 10-minute candles, by the one swing finder (scanner/pivots.js), named
// HH / HL / LH / LL. A swing is only there once the candle that proves it has finished, so nothing here looks ahead.
import {CANDLE_MS, finishedCandles} from "../cards/candles.js";
import {azText, candleOf} from "../cards/countFile.js";
import {findWickPivots} from "../scanner/pivots.js";
import {SWING_RULE} from "./settings.js";

const LEAD = 40 * CANDLE_MS; // candles before the first swing we want, so that one can be seen as a swing

/** {swings: [{type: "HIGH" | "LOW", name, price, t, at}], forming: {high, low}, candles}. forming = the highest and lowest price after the last swing. */
export function findSwings({bars10m, nowMs, fromMs, rule = SWING_RULE}) {
  const {candles} = finishedCandles(bars10m, nowMs), near = candles.filter(c => c.t >= fromMs - LEAD);
  const {pivots} = findWickPivots({bars: near.map(c => ({t: c.t / 1000, o: c.close, h: c.high, l: c.low, c: c.close})), evaluationTimeMs: nowMs, barSeconds: CANDLE_MS / 1000, rule});
  const swings = nameSwings(pivots.map(p => ({type: p.type, price: p.price, t: p.t * 1000})).filter(p => p.t >= fromMs));
  const tail = near.filter(c => c.t > (swings.at(-1)?.t ?? fromMs - 1));
  const far = (key, better) => tail.reduce((m, c) => (!m || better(c[key], m.price) ? {price: c[key], at: azText(c.t)} : m), null);
  return {swings, forming: {high: far("high", (a, b) => a > b), low: far("low", (a, b) => a < b)}, candles: candles.filter(c => c.t >= fromMs)};
}
/** Each high against the high before it, each low against the low before it. */
export function nameSwings(list) {
  const last = {};
  return list.map(s => {
    const before = last[s.type], letter = s.type === "HIGH" ? "H" : "L";
    last[s.type] = s.price;
    return {...s, at: azText(s.t), name: before === undefined ? `first ${letter}` : s.price === before ? `same ${letter}` : `${s.price > before ? "H" : "L"}${letter}`};
  });
}
/** A point that is on file as a wave start or end is a turning point too, also when the finder's setting skips it. */
export function withPoints(swings, points) {
  // His price stands where he read the same candle a little differently (7196.75 where the high was 7197.75): it is the same turning point.
  const own = new Map(points.map(p => [`${candleOf(p.at)}:${p.type}`, p.price]));
  swings = swings.map(s => (own.has(`${s.t}:${s.type}`) ? {...s, price: own.get(`${s.t}:${s.type}`)} : s));
  const extra = points.map(p => ({type: p.type, price: p.price, t: candleOf(p.at)})).filter(p => p.t !== null && !swings.some(s => s.t === p.t && s.type === p.type));
  return nameSwings([...swings, ...extra].sort((a, b) => a.t - b.t));
}
