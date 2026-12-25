// Engine 22 wave cards: the one exception to the wrong-if line (Brian, 12/23 11:07, 11:17 and 11:31), and what a card says about it.
// A running wave 2, 4 or B may itself be a flat: once its inside wave A is finished, the inside B may close past the start of the bigger wave,
// up to 1.618 x that A. What is inside is read from the count of the next size down, never guessed.
//   - A of five waves is a zigzag: no exception, the start is the line. How many it has comes from legsInA (smallWaves.js); when nobody can tell,
//     the count stays alive with a warning and is not settled for trading.
//   - No exception while the inside A runs, or when the inside count is not known or does not start where this wave starts.
//   - An inside B that ended short of the start gives none either: this wave then closes past its start only if B was not over.
//   - Brian's own line on the inside B (ownLine.js) is the line of the bigger wave too, whatever is inside A: he decided how far it may go.
//   - A triangle in wave 4 or B gets the same room for its leg b (a running triangle).
import {closedPast} from "./lines.js";
import {ownLineOf, OWN_LINE} from "./ownLine.js";
import {TRIANGLE, TRIANGLE_PLACES} from "./shapeRules.js";
import {DEGREE_NAMES, PATTERNS, money, waveText} from "./waveNames.js";
import {FLAT_B_LIMIT, limitFor} from "./waveRules.js";

const MAY_BE_FLAT = ["2", "4", "B"], BY_BRIAN = "Brian counts it, with a line of his own";
const known = p => p.price !== null && p.afterMs !== null;
/** Which shape this small count makes the running wave, if it goes past its start. */
function shapeInside({count, analysis}, wave) {
  if (count.pattern === "A-B-C") return analysis.legsInA === 5 ? null : "a flat";
  return count.pattern === TRIANGLE && TRIANGLE_PLACES.includes(wave) ? "a running triangle" : null;
}
/** it = {degree, count, analysis} of the bigger wave, small = the same of the next size down. Returns null, or the exception: between fromMs (the
 *  end of the inside A) and toMs (the end of the last inside wave) the wave breaks past `line`; before and after that past its start, as always. */
export function flatInside(it, small) {
  const run = it?.analysis?.shape.running, parent = small?.count?.parent;
  if (!run || !small?.analysis || !MAY_BE_FLAT.includes(run.wave) || parent?.degree !== it.degree || parent.wave !== run.wave) return null;
  const {waves, done, own} = small.analysis.shape, [A, B] = waves, start = it.analysis.lines.wrongIf, inner = PATTERNS[small.count.pattern][1];
  if (start.own) return null; // Brian gave this wave itself a line
  const {price, side} = A ? limitFor("B", {A}, {direction: small.count.direction, correction: null}) ?? {} : {}, shapeSeen = shapeInside(small, run.wave);
  const his = A ? ownLineOf(own, {wave: inner, direction: side === "ABOVE" ? "UP" : "DOWN"}, {far: true, normal: shapeSeen ? price : start.price}) : null;
  if (his && !closedPast(his.price, start)) return null; // that B may not even reach the start of this wave
  const as = shapeSeen ?? (his ? BY_BRIAN : null);
  if (!as || !A || A.direction !== run.direction || A.from.price !== run.from.price || !known(run.from) || !known(A.to)) return null;
  if (B && !(B.to.price !== null && closedPast(B.to.price, start))) return null;
  return {as, start, fromMs: A.to.afterMs, toMs: done ? waves.at(-1).to.afterMs : null, bRunning: !B, small: small.analysis, smallDegree: small.degree, notTold: small.analysis.legsInA === null, insideName: DEGREE_NAMES[small.degree],
    inside: {degree: small.degree, pattern: "A-B-C", direction: small.count.direction, points: small.count.points.slice(0, 2)},
    innerWave: inner, line: {id: "WRONG_IF", side, price, fromMs: A.to.afterMs, what: `${FLAT_B_LIMIT} x the wave A inside ${waveText(run.wave)}`, ...(his ? {price: his.price, what: OWN_LINE, mark: his.mark, own: his.own} : {})}};
}
/** The wrong-if line as pieces in time. hit(analysis, degree) = the first close past the smaller wave's own wrong-if line: a B that fell back past the
 *  end of A is over, or its count is wrong, so from there on the start is the line again. */
export function wrongIfPieces({flat, lines: {wrongIf}}, hit) {
  if (!flat) return [wrongIf];
  const toMs = flat.toMs ?? (flat.bRunning ? hit(flat.small, flat.smallDegree)?.startMs ?? null : null);
  return [{...wrongIf, toMs: flat.fromMs}, {...flat.line, toMs}, ...(toMs === null ? [] : [{...wrongIf, fromMs: toMs}])];
}
/** The start of A as a line for this count's own wave B, only while nobody can tell whether A has three or five smaller waves: with three B may
 *  go past it (a flat), with five it may not (a zigzag). null when the question is not open, also when Brian gave B a line of his own. */
export function openQuestion(count, {legsInA, shape: {waves: [A, B], own}, lines}) {
  if (count.pattern !== "A-B-C" || legsInA !== null || own?.B || !A || !known(A.from) || !known(A.to)) return null;
  const side = count.direction === "UP" ? "BELOW" : "ABOVE";
  return {id: "START_OF_A", side, price: A.from.price, fromMs: A.to.afterMs, toMs: B ? B.to.afterMs : null, what: "the start of wave A", bEnd: B?.to.price ?? null, limit: lines.limit};
}

// ---- the words ----
const azAt = utc => `${new Date(Date.parse(utc) - 7 * 3600000).toISOString().slice(5, 16).replace("T", " ")} AZ`;
const closeOf = c => (c.close === null ? "" : `: 10-minute close ${money(c.close)} at ${azAt(c.closeAtUtc)}`);
const Name = wave => { const s = waveText(wave); return s[0].toUpperCase() + s.slice(1); };
const NOT_TOLD = "Nobody can tell yet whether wave A has three or five smaller waves. With five this count is broken";
/** flat = what flatNow in followCount.js says, wick = a wick past the start. */
export function flatWarnings({flat, wick, wave}) {
  if (wick) return [`A candle wicked past the start ${money(flat.start.price)} (${money(wick.price)}) and closed back. The count is still good.`];
  if (!flat?.closedPast) return [];
  const room = flat.gone ? `That was allowed as ${flat.as}, and the smaller waves are counted another way now, so this count needs a new look`
    : flat.open && flat.line.own ? `Brian's own line ${money(flat.line.price)} is the line now, not the start`
    : flat.open ? `It is still good only as ${flat.as}, up to ${money(flat.line.price)}${flat.pastNow ? "" : "; price is back inside the start now"}`
      : `It was good only as ${flat.as}, and the ${flat.insideName} wave B is over, so the start is the line again`;
  return [`${Name(wave)} closed past the start ${money(flat.start.price)}${closeOf(flat.closedPast)}. ${room}.${flat.notTold && !flat.gone && !flat.line?.own ? ` ${NOT_TOLD}.` : ""}`];
}
export const openQuestionWarning = q => `Wave B closed past the start of wave A ${money(q.start)}${closeOf(q.closedPast)}. It is still good only as a flat${q.limit === null ? "" : `, up to ${money(q.limit)}`}. ${NOT_TOLD}.`;
export const FLAT_NOT_SEEN = "The bot calls this a flat, but nobody can see three smaller waves inside wave A, so that is not known.";
/** Why a card may not be read as settled while a flat is not sure, or []. */
export const flatNotSettled = ({wave, flatOnly: f, threeOrFive: q, flatNotSeen}) => [
  ...(!f?.closedPast ? [] : f.gone ? [`${waveText(wave)} closed past its start, which was allowed as ${f.as}, and the smaller waves are counted another way now`]
    : f.own ? [] : f.open || f.notTold ? [`${waveText(wave)} closed past its start, so it is good only as ${f.as}`] : []),
  ...(q ? ["wave B closed past the start of wave A, and nobody can tell whether A has three or five smaller waves"] : []),
  ...(flatNotSeen && !q ? ["the bot calls it a flat, and nobody can see three smaller waves inside wave A"] : [])];
