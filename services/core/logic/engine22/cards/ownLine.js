// Engine 22 wave cards: Brian's own line (Brian, 12/24: "Make that line 7510"). On the running wave of one count he may give a price that takes the
// place of the normal line, for that wave of that count only. It breaks like any other line: a 10-minute close past it; a wick warns.
//   - The side says which line it replaces. ABOVE on a wave going up is the far line (a flat B's 1.618, or the start of the wave before it); BELOW on that
//     wave is its own start. A wave going down is the same upside down.
//   - He sends `ownLine: {price, contract, side}` with his count. countStore.js keeps it as ownLines: [{wave, price, contract, side}].
//   - It goes with the wave: nobody has to send it again, and the bot can not set, move or drop it. The next wave has the normal lines again. A wave
//     that ended is still judged by the line it had while it ran. Brian takes it off with `ownLine: null`.
//   - The bigger wave this small wave is in holds the same number as its own line (heldLine): from his word until that bigger wave ends, or he changes the
//     number or takes it off, there or on the small wave. What is put on the small card later, by the bot or by Brian, does not touch it. It is
//     read from his saved words, which are never deleted, so there is one number, kept in one place.
import {candleOf, countProblem, utcMs} from "./countFile.js";
import {closedPast} from "./lines.js";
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

/** Everything Brian said about a line, oldest first: [{count, wave, line}], line = null when he took it off. The history knows what he sent. An entry it does
 *  not know (the first counts of a server) speaks for itself. A save he undid was not said, and an entry that cannot be used says nothing. */
function hisWords(doc, evalMs) {
  const {counts, history = []} = doc;
  const due = h => Date.parse(h.atUtc) <= evalMs, undone = new Set(history.filter(h => h.action === "UNDO" && due(h)).map(h => h.undoOf));
  const saved = new Map(history.flatMap(h => (h.changes ?? []).map(c => [c.newCount, {gone: undone.has(h.revision), line: c.ownLine === "taken off" ? null : c.ownLine}])));
  return counts.filter(c => c.madeBy === "owner" && !c.blank && utcMs(c.publishFromUtc) <= evalMs && !countProblem(c, doc)).sort((a, b) => utcMs(a.publishFromUtc) - utcMs(b.publishFromUtc)).flatMap(count => {
    const wave = runningName(count), {gone, line} = saved.get(count.id) ?? {line: (count.ownLines ?? []).find(l => l.wave === wave)};
    return gone || line === undefined || !wave ? [] : [{count, wave, line}];
  });
}
/** Is this the point where the bigger wave starts? By its price; and by its candle where both are on file, because an old point may have a day only. */
function sameStart(p, q, rolls) {
  const [a, b] = [candleOf(p.at), candleOf(q.at)];
  return p.price !== null && q.price !== null && convertPrice(p.price, p.contract, q.contract, rolls) === q.price && (a === null || b === null || a === b);
}
/** Brian's number the running wave of this count holds because he gave it on a smaller wave inside, or null: {price, side, mark, from: the small count he gave it
 *  on, wave: which wave of it, all: every small count that gave this wave a line}. A small wave gives its line when its count starts where the bigger wave
 *  starts and says it belongs to it, and the line is past that start; a line short of the start is the small wave's alone. */
export function heldLine({degree, count, analysis: {shape: {running: run}}}, {doc, rolls, evalMs, contract}) {
  if (!run || run.from.price === null) return null;
  const start = count.points.at(-1), side = run.direction === "UP" ? "BELOW" : "ABOVE";
  let held = null;
  for (const {count: c, wave, line} of hisWords(doc, evalMs)) {
    if (c.degree === degree) { if (line === null && wave === run.wave && sameStart(c.points.at(-1), start, rolls)) held = null; continue; } // off the bigger wave itself
    if (c.parent?.degree !== degree || c.parent.wave !== run.wave || !sameStart(c.points[0], start, rolls)) continue;
    const price = line && convertPrice(line.price, line.contract, contract, rolls);
    if (line?.side === side && closedPast(price, {side, price: run.from.price})) held = {price, side, mark: `own ${line.price} ${line.contract}`, from: c, wave, all: [...(held?.all ?? []), c]};
    else if (held && wave === held.wave && sameWave(wave, c, held.from, rolls)) held = null; // on that same small wave he took it off, or gave another one
  }
  return held;
}

/** A bigger wave broke at the line it took from the small wave inside (b.inside, followCount.js). Did Brian give that small wave another line of his own
 *  after that? Then the break no longer stands and the closes are judged by his line. */
export function smallLineMoved({inside, side, price, contract, closeAtUtc}, {doc, rolls, evalMs}) {
  if (!inside) return false;
  const since = Date.parse(closeAtUtc);
  return hisWords(doc, evalMs).some(({count: c, line: l}) => l && c.degree === inside.degree && utcMs(c.publishFromUtc) >= since && c.direction === inside.direction
    && c.points.length >= inside.points.length && inside.points.every((p, i) => samePlace(p, c.points[i], rolls)) && l.side === side && convertPrice(l.price, l.contract, contract, rolls) !== price);
}

/** Why an ownLine cannot be used on this count, or null. */
export const ownLineMisplaced = c => (!c?.ownLine ? null : c.blank || !runningName(c) ? "no wave is running in this count, so there is nothing to give a line of his own to" : null);
export const ownLineWords = ({price, normal, from}, money) => `${OWN_LINE} ${money(price)} (${normal === null ? "there is no normal line" : `normal ${money(normal)}`})${from ? `, given on ${from.name} ${waveText(from.wave)}` : ""}`;
