// Engine 22 wave cards: BROKEN STAYS BROKEN (Brian, 12/23 12:12). The one place that writes a break and the one place that reads it.
//
// A break belongs to the POINTS that were counted: the wave size, the direction, and every price with its time. Not to the name of the shape, the
// smaller waves inside, the publish time or the id. So nothing the smaller waves are called later brings it back, and neither does giving the same
// points another name. It is written once and never deleted, and it is read from here, so it does not matter whether the candles are still on hand.
//
// A broken count comes back in one way only: Brian counts it again.
//   - He says so (`bringBack` on his count): every close up to that moment is forgiven, and closes after it count again.
//   - Or he reads the same points another way (a flat, a diagonal), after the break: then the closes are judged by the lines of his new reading.
// The bot has neither. For Submicro and Micro it writes a new count, with other points, as an idea that price must prove.
import {CANDLE_MS} from "./candles.js";
import {utcMs} from "./countFile.js";
import {convertPrice} from "./priceFrame.js";

/** The moment up to which Brian forgave the closes of this count, or null. */
export const forgivenMs = count => utcMs(count.broughtBackUtc);
const closedAt = b => Date.parse(b.closeAtUtc);
/** When Brian said how these points are read, or null when a bot did. The mark is carried along when the bot steps back to his count. */
const brianSaidMs = count => (count.madeBy === "owner" ? utcMs(count.publishFromUtc) : utcMs(count.brianSaidUtc));
const readAgainByBrian = (count, {reading}, b) => b.line !== "BIGGER_WAVE" && b.reading !== reading && (brianSaidMs(count) ?? -Infinity) >= closedAt(b);

/** The break of this count that stands at this moment, or null. analysis = {points, reading} (analyseCount.js). */
export function breakOnFile({count, analysis, memory, evalMs}) {
  return Object.values(memory.data.breaks).filter(b => b.points === analysis.points && closedAt(b) <= evalMs && closedAt(b) > (forgivenMs(count) ?? -Infinity) && !readAgainByBrian(count, analysis, b))
    .sort((x, y) => closedAt(x) - closedAt(y))[0] ?? null;
}
/** Writes a break down for good. facts = {line, what, price, side, contract, close, closeAtUtc, startMs}. The first one stays. */
export function rememberBreak({count, analysis: {points, reading}, memory}, facts) {
  return memory.data.breaks[[points, reading, forgivenMs(count) ?? 0].join(":")] ??= {degree: count.degree, countId: count.id, points, reading, ...facts};
}
/** May this close still count against the count? Not when Brian forgave it. analysis.forgivenMs = forgivenMs(count). */
export const stillCounts = ({forgivenMs: until}, {startMs}) => until === null || startMs + CANDLE_MS > until;
export const breakInContract = (b, contract, rolls) => ({...b, price: convertPrice(b.price, b.contract, contract, rolls), close: convertPrice(b.close, b.contract, contract, rolls), contract});
