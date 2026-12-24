// Engine 22 wave cards: Micro and Submicro are for small moves. Their boxes are only useful when the move they are measured on is small.
// Brian, 12/24 09:41 AZ, said yes to: "I'd draw the line at 250. Anything bigger isn't allowed on those two cards."
// It is the only thing that keeps the size right: Micro and Submicro do not go off the Minute count (Brian, 12/23 14:18).
//   - A part of a bot count that is bigger (one wave, or the last move) is a problem, so it is never saved. On Brian's own part it is a warning.
//   - A new bot count whose whole way so far is bigger is refused when it is saved (botGate.js). A count that is on the card and grows past it
//     stays, may be carried on, and the card says it grew too big.
import {DEGREE_NAMES, isIntraday, money, waveText} from "./waveNames.js";

export const SMALL_MOVE_LIMIT = 250; // points
export const tooBigWords = (degree, what, points) => `${what} is ${money(points)} points, and ${DEGREE_NAMES[degree]} is only for moves of up to ${SMALL_MOVE_LIMIT} points`;
export const isTooBig = (degree, points) => isIntraday(degree) && points > SMALL_MOVE_LIMIT;

/** Every finished wave, and the last move, that is too big for this card: [{wave: name | null, text}]. move = {from, to}, or null. */
export function bigParts(degree, {waves}, move) {
  return [...waves.map(w => ({...w, what: waveText(w.wave)})), ...(move ? [{...move, wave: null, what: "the last move"}] : [])].flatMap(({wave, from, to, what}) => {
    const points = from.price === null || to.price === null ? 0 : Math.abs(to.price - from.price);
    return isTooBig(degree, points) ? [{wave, text: tooBigWords(degree, what, points)}] : [];
  });
}
/** The whole way of a count in points: from the lowest to the highest price of its points and of the wave that is running now. */
export function wholeWay(points, furthest) {
  const prices = [...points.map(p => p.price), furthest?.price ?? null].filter(p => p !== null);
  return prices.length ? Math.max(...prices) - Math.min(...prices) : 0;
}
