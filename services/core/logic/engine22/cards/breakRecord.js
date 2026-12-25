// Engine 22 wave cards: BROKEN STAYS BROKEN (Brian, 12/23 12:12). The one place that writes a break and the one place that reads it.
//
// A break belongs to the POINTS that were counted: the wave size, the direction, and every price with its time. Not to the name of the shape, the
// smaller waves inside, the publish time or the id. So nothing the smaller waves are called later brings it back, and neither does giving the same
// points another name, naming another candle with the same high or low, or putting them on the other card. It is written once and never deleted, and it is read from here, so it does not matter whether the candles are still on hand.
//
// A broken count comes back in one way only: Brian counts it again.
//   - He says so (`bringBack` on his count): every close up to that moment is forgiven, and closes after it count again.
//   - Or he reads the same points another way (a flat, a diagonal, a line of his own), after the break: then the closes are judged by the lines of his new reading.
//   - A bigger wave that broke at the line it took from the small wave inside comes back when Brian gives that small wave another line (ownLine.js).
// The bot has none of these. For Submicro and Micro it writes a new count, with other points, as an idea that price must prove.
import {CANDLE_MS} from "./candles.js";
import {utcMs} from "./countFile.js";
import {brianPartOf} from "./countPoints.js";
import {smallLineMoved} from "./ownLine.js";
import {convertPrice} from "./priceFrame.js";
import {typeIsBrians} from "./shapeRules.js";

/** The moment up to which Brian forgave the closes of this count, or null. */
export const forgivenMs = count => utcMs(count.broughtBackUtc);
const closedAt = b => Date.parse(b.closeAtUtc);
/** When Brian said how these points are read, or null when a bot did. The mark is carried along when the bot steps back to his count. */
export const brianSaidMs = count => (count.madeBy === "owner" ? utcMs(count.publishFromUtc) : utcMs(count.brianSaidUtc));
/** Did Brian read these points another way after the break? A type the bot added to his count is not his reading. */
const readAgainByBrian = (count, {reading}, b) => b.line !== "BIGGER_WAVE" && b.reading !== reading && (!count.correction || typeIsBrians(count)) && (brianSaidMs(count) ?? -Infinity) >= closedAt(b);
/** Are these the points that broke? The same candles; or the same prices in the same order, all of them there before the break. A later swing at the same
 *  price is a new count. A break from before prices were kept is known by its candles only. */
export const samePoints = (b, {points, prices, lastMs}) => b.points === points || (b.prices === prices && lastMs < closedAt(b));
/** Does this break belong to this count? Same points on the same card; and a bot count sent after the break may not be those points on another card
 *  either. A small count that only went with Micro was not wrong itself, so its points may still start a new Micro. */
const belongs = (b, count, mine) => samePoints(b, mine) && (b.degree === count.degree
  || (!brianPartOf(count) && b.line !== "BIGGER_WAVE" && closedAt(b) <= utcMs(count.publishFromUtc)));

/** The break of this count that stands at this moment, or null. analysis = {points, prices, lastMs, reading} (analyseCount.js). */
export function breakOnFile({count, analysis, memory, evalMs, doc, rolls}) {
  return Object.values(memory.data.breaks).filter(b => belongs(b, count, analysis) && closedAt(b) <= evalMs && closedAt(b) > (forgivenMs(count) ?? -Infinity) && !readAgainByBrian(count, analysis, b) && !smallLineMoved(b, {doc, rolls, evalMs}))
    .sort((x, y) => closedAt(x) - closedAt(y))[0] ?? null;
}
/** For a count that is not broken now: the last break of these points on this card, which Brian took back by counting them again, or null. */
export const brokeBefore = ({count, analysis, memory, evalMs}) => Object.values(memory.data.breaks).filter(b => b.degree === count.degree && samePoints(b, analysis) && closedAt(b) <= evalMs)
  .sort((x, y) => closedAt(y) - closedAt(x))[0] ?? null;
/** The close of the last break of these points that Brian's line on the small wave took back, or null. The next break is a record of its own. */
export const passedOver = ({count, analysis, memory, evalMs, doc, rolls}) => Object.values(memory.data.breaks).filter(b => belongs(b, count, analysis) && smallLineMoved(b, {doc, rolls, evalMs})).map(b => b.closeAtUtc).sort().at(-1) ?? null;
/** Writes a break down for good. facts = {line, what, price, side, contract, close, closeAtUtc, startMs, inside?: the small a-b-c this line came from}. The first one stays. */
export function rememberBreak({count, analysis: {points, prices, reading}, memory, after = null}, facts) {
  return memory.data.breaks[[points, reading, forgivenMs(count) ?? 0, ...(after ? [after] : [])].join(":")] ??= {degree: count.degree, countId: count.id, points, prices, reading, ...facts};
}
/** May this close still count against the count? Not when Brian forgave it. analysis.forgivenMs = forgivenMs(count). */
export const stillCounts = ({forgivenMs: until}, {startMs}) => until === null || startMs + CANDLE_MS > until;
export const breakInContract = (b, contract, rolls) => ({...b, price: convertPrice(b.price, b.contract, contract, rolls), close: convertPrice(b.close, b.contract, contract, rolls), contract});
