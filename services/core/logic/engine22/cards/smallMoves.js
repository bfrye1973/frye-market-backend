// Engine 22 wave cards: Micro and Submicro are for small moves. Their boxes are only useful when the move they are measured on is small.
// Brian, 12/24 10:20 AZ, on how big a Micro or Submicro move may be: "200 ok". (At 09:41 he had said yes to 250.)
// It is the only thing that keeps the size right: Micro and Submicro do not go off the Minute count (Brian, 12/23 14:18).
//   - A finished wave of a bot count, or the last move it is measured on, that is bigger is a problem, so it is never saved. On Brian's own part
//     it is a warning.
//   - A new bot count or idea whose running wave already went further is refused (botGate.js).
//   - A wave that runs on the card may grow past it: the count stays and the card says so. The bot cannot end such a wave in a count of its own. In
//     Brian's count it may, or it starts the next count where that wave ended, not in the middle of it: nobody has to wait for him (Brian, 12/25 09:59). His
//     count stays in the file, and his next word wins. A wave with a line of Brian's own is his to judge: there the bot may only put its end (botGate.js).
//   - The whole way of a count is not limited: Brian's own Micro of 12/16 was 274.50 points from high to low when he saved it.
import {DEGREE_NAMES, isIntraday, money, waveText} from "./waveNames.js";

export const SMALL_MOVE_LIMIT = 200; // points
export const tooBigWords = (degree, what, points) => `${what} is ${money(points)} points, and ${DEGREE_NAMES[degree]} is only for moves of up to ${SMALL_MOVE_LIMIT} points`;
export const isTooBig = (degree, points) => isIntraday(degree) && points > SMALL_MOVE_LIMIT;

/** Every finished wave, and the last move, that is too big for this card: [{wave: name | null, text}]. move = {from, to}, or null. */
export function bigParts(degree, {waves}, move) {
  return [...waves.map(w => ({...w, what: waveText(w.wave)})), ...(move ? [{...move, wave: null, what: "the last move"}] : [])].flatMap(({wave, from, to, what}) => {
    const points = from.price === null || to.price === null ? 0 : Math.abs(to.price - from.price);
    return isTooBig(degree, points) ? [{wave, text: tooBigWords(degree, what, points)}] : [];
  });
}
