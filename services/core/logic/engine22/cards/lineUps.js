// Engine 22 wave cards: boxes of two different wave sizes within 3 points of each other are marked on both cards (rule 16). A mark only.
import {DEGREE_NAMES, money} from "./waveNames.js";
export const LINE_UP_POINTS = 3;
/** cards: [{degree, levels}]. Adds linesUpWith to the levels in place. A box marked "not allowed" is left out. */
export function markLineUps(cards) {
  for (const a of cards) for (const x of a.levels) x.linesUpWith = x.notAllowed ? [] : cards.filter(b => b.degree !== a.degree)
    .flatMap(b => b.levels.filter(y => !y.notAllowed && Math.abs(x.price - y.price) <= LINE_UP_POINTS)
      .map(y => ({degree: b.degree, ratio: y.ratio, price: y.price, distance: Math.abs(x.price - y.price), text: `Lines up with ${DEGREE_NAMES[b.degree]} ${money(y.price)}`})));
}
