// Engine 22 wave cards: the one fib module. Source: ENGINE22_LOCKED_WAVES_AND_FIBS (Brian, 12/22 14:58 and 15:05).
// Whole-number arithmetic (quarter points x thousandths), so a price that sits exactly between two ticks always rounds the same way.
import {isIntraday, isPullback} from "./waveNames.js";
export const PULLBACK_RATIOS = Object.freeze([0.236, 0.382, 0.5, 0.618, 0.786, 1]);
export const PUSH_RATIOS = Object.freeze({
  intraday: Object.freeze({
    "3": Object.freeze([0.382, 0.5, 0.618, 1, 1.272, 1.618]),
    "5": Object.freeze([0.382, 0.618, 1, 1.272, 1.382, 1.618]),
    C: Object.freeze([0.618, 0.786, 1, 1.272, 1.382, 1.618]),
  }),
  bigger: Object.freeze([0.618, 1, 1.272, 1.618, 2, 2.618]),
});
/** The six ratios for a running wave. Wave 1 has none (it shows no boxes). Y and Z use the boxes of a C; an X and the legs of a triangle are pullbacks. */
export function ratiosFor(degree, wave) {
  if (wave === "1") return Object.freeze([]);
  if (isPullback(wave)) return PULLBACK_RATIOS;
  return isIntraday(degree) ? PUSH_RATIOS.intraday[wave === "Y" || wave === "Z" ? "C" : wave] : PUSH_RATIOS.bigger;
}
/** base + size x ratio, rounded to 0.25. `size` carries the sign (down = negative). */
export function boxPrice(base, size, ratio) {
  const n = Math.round(base * 4) * 1000 + Math.round(size * 4) * Math.round(ratio * 1000);
  return Math.floor((n + 500) / 1000) / 4;
}
/** Boxes for one swing. base = where the running wave started; size = signed length to measure with. */
export const boxesFor = ({base, size, ratios}) => ratios.map(ratio => ({ratio, price: boxPrice(base, size, ratio)}));
