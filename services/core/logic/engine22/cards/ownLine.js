// Engine 22 wave cards: Brian's own line (Brian, 12/24: "Make that line 7510"). On the running wave of one count he may give a price that takes the
// place of the normal line, for that wave of that count only. It breaks like any other line: a 10-minute close past it; a wick warns.
//   - The side says which line it replaces. ABOVE on a wave going up is the far line (a flat B's 1.618, or the start of the wave before it); BELOW on that
//     wave is its own start. A wave going down is the same upside down.
//   - He sends `ownLine: {price, contract, side}` with his count. countStore.js keeps it as ownLines: [{wave, price, contract, side}].
//   - It goes with the wave: nobody has to send it again, and the bot can not set, move or drop it. The next wave has the normal lines again. A wave
//     that ended is still judged by the line it had while it ran. Brian takes it off with `ownLine: null`.
//   - A bigger wave that takes its line from this one (flats.js) follows the same price, so there is one number, kept in one place.
import {candleOf} from "./countFile.js";
import {convertPrice} from "./priceFrame.js";
import {PATTERNS, waveText} from "./waveNames.js";

export const OWN_LINE = "Brian's own line";
/** The name of the wave that runs in this count, or null when it is done. */
export const runningName = ({pattern, points}) => PATTERNS[pattern]?.[(points?.length ?? 0) - 1] ?? null;

/** The same price in the same candle, whichever contract it is written in. */
function samePlace(p, q, rolls) {
  if (!p || !q || (p.price === null) !== (q.price === null) || (candleOf(p.at) ?? p.at ?? null) !== (candleOf(q.at) ?? q.at ?? null)) return false;
  return p.price === null || convertPrice(p.price, p.contract, q.contract, rolls) === q.price;
}
/** Is the wave with this name the same one in both counts: everything up to its start is the same? */
function sameWave(wave, a, b, rolls) {
  const n = PATTERNS[a.pattern]?.indexOf(wave) + 1;
  return n > 0 && a.pattern === b.pattern && a.direction === b.direction && a.points.length >= n && b.points.length >= n && a.points.slice(0, n).every((p, i) => samePlace(p, b.points[i], rolls));
}
/** The lines of a new entry: those of the count before it that sit on a wave this one has too, and what Brian sends now. */
export function ownLinesFor(sent, was, rolls) {
  const kept = (was?.ownLines ?? []).filter(l => sameWave(l.wave, sent, was, rolls)), run = runningName(sent);
  if (sent.ownLine === undefined) return kept;
  return [...kept.filter(l => l.wave !== run), ...(sent.ownLine ? [{wave: run, ...sent.ownLine}] : [])];
}
/** Brian's lines by wave, in the contract of the cards. mark = a name for the memory that is the same in every contract. */
export const ownByWave = ({ownLines = []}, contract, rolls) => Object.fromEntries(ownLines.map(l => [l.wave, {side: l.side, price: convertPrice(l.price, l.contract, contract, rolls), mark: `own ${l.price} ${l.contract}`}]));
/** Brian's line on this wave as a line, when it replaces the far line (far) or the start (not far), or null. normal = the price it replaces, or null. */
export function ownLineOf(own, {wave, direction}, {far, normal}) {
  const l = own?.[wave];
  return l && (l.side === "ABOVE") === ((direction === "UP") === far) ? {id: far ? "OWN_LIMIT" : "WRONG_IF", limited: wave, side: l.side, price: l.price, what: OWN_LINE, mark: l.mark, own: {normal}} : null;
}

/** A bigger wave broke at the line it took from the small wave inside (b.inside, followCount.js). Did Brian give that small wave another line of his own
 *  after that? Then the break no longer stands and the closes are judged by his line. Read from the saved counts, which are never deleted. */
export function smallLineMoved({inside, side, price, contract, closeAtUtc}, {doc, rolls, evalMs}) {
  if (!inside) return false;
  const since = Date.parse(closeAtUtc), wave = c => PATTERNS[c.pattern]?.[1];
  return doc.counts.some(c => c.madeBy === "owner" && c.degree === inside.degree && !c.blank && Date.parse(c.publishFromUtc) >= since && Date.parse(c.publishFromUtc) <= evalMs
    && c.direction === inside.direction && c.points.length > 1 && inside.points.every((p, i) => samePlace(p, c.points[i], rolls))
    && (c.ownLines ?? []).some(l => l.wave === wave(c) && l.side === side && convertPrice(l.price, l.contract, contract, rolls) !== price));
}

/** Why an ownLine cannot be used on this count, or null. */
export const ownLineMisplaced = c => (!c?.ownLine ? null : c.blank || !runningName(c) ? "no wave is running in this count, so there is nothing to give a line of his own to" : null);
export const ownLineWords = ({price, normal, from}, money) => `${OWN_LINE} ${money(price)} (${normal === null ? "there is no normal line" : `normal ${money(normal)}`})${from ? `, given on ${from.name} ${waveText(from.wave)}` : ""}`;
