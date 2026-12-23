// Engine 22 wave cards: which stretches of time a count was really checked in. The price feed holds a short window and can have holes, so
// what was looked at is remembered as a list of [from, to] times. A hole that a late candle fills is closed again.
import {CANDLE_MS} from "./candles.js";
const iso = ms => new Date(ms).toISOString();

/** Joins stretches that overlap or have no open-market candle between them. openBetween(a, b) = candles missing between two times. */
export function joinSeen(list, openBetween = (a, b) => (b > a ? 1 : 0)) {
  const out = [];
  for (const [from, to] of [...list].sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && (from <= last[1] || openBetween(last[1], from) === 0)) last[1] = Math.max(last[1], to); else out.push([from, to]);
  }
  return out;
}
export const addSeen = (seen, candles, openBetween) => joinSeen([...seen, ...joinSeen(candles.map(c => [c.t, c.t + CANDLE_MS]), openBetween)], openBetween);

/** The holes between two times: [{fromUtc, toUtc, candles}], only where the market was open. */
export function holes(seen, fromMs, toMs, openBetween) {
  const out = [];
  let at = fromMs;
  for (const [a, b] of [...seen, [toMs, toMs]]) {
    if (b <= at && a !== toMs) continue;
    const missing = a > at ? openBetween(at, Math.min(a, toMs)) : 0;
    if (missing) out.push({fromUtc: iso(at), toUtc: iso(Math.min(a, toMs)), candles: missing});
    at = Math.max(at, b);
    if (at >= toMs) break;
  }
  return out;
}
