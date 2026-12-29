// Engine 22 wave cards: are there really five, or three, smaller waves inside a finished wave? Only the next size down can show that, and only
// where its own saved counts have the points. Where they do not, the card says "small waves not checked". Nothing here is guessed.
import {ideaCount} from "./readIdeas.js";
import {baseContract, convertPrice} from "./priceFrame.js";
import {fitsInside, insideWords, typeIsBrians, wavesInside} from "./shapeRules.js";
import {utcMs} from "./countFile.js";
import {DEGREES, DEGREE_NAMES, PATTERNS, waveText} from "./waveNames.js";

/** The finished pattern this small count shows from one point to the other, or null: it is that pattern, or it is the move it starts from. */
export function shownInside(small, from, to, same) {
  if (!small || small.blank) return null;
  const move = small.lastMove, whole = PATTERNS[small.pattern]?.length;
  if (move?.finished && move.inside?.length === PATTERNS[move.finished]?.length - 1 && same(move.from, from) && same(move.to, to)) return move.finished;
  return small.points?.length === whole + 1 && same(small.points[0], from) && same(small.points.at(-1), to) ? small.pattern : null;
}
/** The same, from the smaller waves a Micro count carries itself (`shown`). Their turns got the same checks as any other point. */
export const shownOnCount = (count, from, to, same) => (count.shown ?? []).find(m => m.inside?.length === PATTERNS[m.finished]?.length - 1 && same(m.from, from) && same(m.to, to))?.finished ?? null;
/** Every count the smaller card has had, newest first: the one on it now, the saved ones, and the ideas price proved. */
function historyOf({doc, evalMs}, degree, now) {
  const proven = (doc.history ?? []).flatMap(h => h.changes ?? []).map(c => c.provenIdea).filter(Boolean).map(id => ideaCount(doc, id));
  const old = [...doc.counts, ...proven].filter(c => c?.degree === degree && utcMs(c.publishFromUtc) <= evalMs).sort((x, y) => utcMs(y.publishFromUtc) - utcMs(x.publishFromUtc));
  return [now, ...old].filter(Boolean);
}
/** Two points compared in one common contract, so a count from before a roll can still be compared. */
const sameIn = rolls => { const base = baseContract(rolls); return (a, b) => Boolean(a && b && a.price !== null && b.price !== null && a.at && a.at === b.at && convertPrice(a.price, a.contract, base, rolls) === convertPrice(b.price, b.contract, base, rolls)); };
/** (from, to) => the finished pattern the smaller card showed there, now or earlier, or null. now = the small count that belongs with this one. */
export function smallHistory({doc, evalMs, rolls}, degree, now) {
  const next = DEGREES[DEGREES.indexOf(degree) + 1], history = next ? historyOf({doc, evalMs}, next, now) : [], same = sameIn(rolls);
  return (from, to) => history.map(s => shownInside(s, from, to, same)).find(Boolean) ?? null;
}
const sameHere = (a, b) => Boolean(a && b && a.price === b.price && a.contract === b.contract && a.at === b.at);
/** Does wave A of this A-B-C hold five smaller waves (a zigzag) or three (a flat)? 5, 3, or null when nobody can tell. What the smaller counts show
 *  counts. A bot's word FLAT is no proof: without the smaller waves it is null, always so on Submicro, which has nothing smaller. A zigzag stays a zigzag
 *  (the strict side), and Brian's own word stays. show = smallHistory of this count. */
export function legsInA(count, show) {
  if (count.pattern !== "A-B-C") return null;
  const said = wavesInside(count, "A"), seen = count.points.length > 1 ? show(count.points[0], count.points[1]) ?? shownOnCount(count, count.points[0], count.points[1], sameHere) : null;
  if (said === 5 || (said !== null && typeIsBrians(count))) return said;
  return seen ? (seen === "1-5" ? 5 : 3) : null;
}
/** Writes card.smallWaves: [{wave, seen: pattern | null, fits}] for the finished waves, and a warning where the number is wrong. A new bot
 *  count with a wrong number is refused before it is saved (botGate.js). */
export function checkSmallWaves(items, cards, market) {
  for (const degree of DEGREES) {
    const card = cards[degree], {count} = items[degree], next = DEGREES[DEGREES.indexOf(degree) + 1];
    if ((card.status !== "RUNNING" && card.status !== "DONE") || count.points.length < 2) continue;
    const show = smallHistory(market, degree, next ? items[next].count : null), as = {...count, correction: card.correction}; // the shape the card shows
    card.smallWaves = card.waves.map(({wave}, i) => {
      const seen = show(count.points[i], count.points[i + 1]) ?? shownOnCount(count, count.points[i], count.points[i + 1], sameHere);
      return {wave, seen, fits: seen ? fitsInside(as, wave, seen) : null};
    });
    for (const s of card.smallWaves) if (s.fits === false) card.warnings = [...card.warnings, `${waveText(s.wave)[0].toUpperCase()}${waveText(s.wave).slice(1)} should have ${insideWords(as, s.wave)}, and the ${DEGREE_NAMES[next]} count shows ${s.seen}.`];
  }
}
