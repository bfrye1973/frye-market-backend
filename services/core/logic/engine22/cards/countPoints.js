// Engine 22 wave cards: the points of one count, each with its job: the start, the end of a wave, a turn of the last move, a possible end.
import {isDeepStrictEqual} from "node:util";
import {isIntraday, PATTERNS, waveText} from "./waveNames.js";

export const samePoint = (a, b) => Boolean(a && b && a.price === b.price && a.contract === b.contract && a.at === b.at);

/** [{point, role, what, top}] with top: is this point a high? A role is the same word in every count of the same wave size. The first leg of a
 *  correction is the same job whether it is called A, W or a: giving a correction another shape does not make its prices new. */
export function namedPoints(count) {
  const names = PATTERNS[count.pattern] ?? [], up = count.direction === "UP", move = count.lastMove, end = names[(count.points?.length ?? 0) - 1], out = [];
  const job = i => (count.pattern === "1-5" ? names[i] : `leg ${i + 1}`);
  const add = (point, role, what, top) => { if (point) out.push({point, role: `${role} ${top ? "top" : "bottom"}`, what, top}); };
  const isTop = i => (i % 2 === 1) === up, began = isTop(0);
  (count.points ?? []).forEach((p, i) => add(p, i ? `end of ${job(i - 1)}` : `start of ${job(0)}`, i ? `the end of ${waveText(names[i - 1])}` : `the start of ${waveText(names[0])}`, isTop(i)));
  add(move?.from, "last move start", "the start of the last move", !began);
  (move?.inside ?? []).forEach((p, i) => add(p, `last move turn ${i + 1} of ${move.inside.length}`, `turn ${i + 1} inside the last move`, (i % 2 === 0) === began));
  add(move?.to, "last move end", "the end of the last move", began);
  (count.shown ?? []).forEach((m, k) => {
    const low = m.from.price < m.to.price, turns = [m.from, ...m.inside, m.to];
    turns.forEach((p, i) => add(p, `shown ${k + 1} point ${i + 1}`, i ? `turn ${i} of the smaller waves shown` : "the start of the smaller waves shown", (i % 2 === 1) === low));
  });
  add(count.possibleEnd, `possible end of ${end ? job(count.points.length - 1) : "it"}`, "the possible end", isTop(count.points?.length ?? 0));
  return out;
}

/** A point is known only when the same card already had it in the same job. A price Micro knows as a wave end is new when Submicro uses it,
 *  and an old possible end is new when it is called the real end: then it gets every check. knownPoints(...) -> (point, role) => true | false */
export function knownPoints(counts, degree) {
  const old = counts.filter(c => c.degree === degree && !c.blank).flatMap(namedPoints);
  return (point, role) => old.some(k => k.role === role && samePoint(k.point, point));
}

const none = (a, b) => (a ?? null) === null && (b ?? null) === null;
const sameMove = (a, b) => none(a, b) || Boolean(a && b && samePoint(a.from, b.from) && samePoint(a.to, b.to) && (a.finished ?? null) === (b.finished ?? null) && a.label === b.label
  && (a.inside ?? []).length === (b.inside ?? []).length && (a.inside ?? []).every((p, i) => samePoint(p, b.inside[i])));
/** From the end of wave A on, the type of an A-B-C decides things: what was inside A, how far B may go, where C must end. Before that nobody
 *  can know it. */
export const typeMatters = ({pattern, points}) => pattern === "A-B-C" && points.length >= 2;
const wholeOf = c => ({points: c.points.length, correction: c.correction ?? null});
const sameThing = (a, b) => none(a, b) || isDeepStrictEqual(a, b);
/** Next to Minute and bigger the wave a Micro or Submicro count names is a label (Brian, 12/23 14:18), so another label is no other count.
 *  Not for a diagonal: there the wave it is in decides which check it needs (waveRules.js). */
const isLabel = ({degree, parent, diagonal}) => isIntraday(degree) && !diagonal && !(parent && isIntraday(parent.degree));
/** Does this count keep `part` of the other one: its first points, its type, and everything else that says how it is read? A type that was
 *  left out before wave A had even ended is still open: the bot that ends wave A must name it. */
export const keepsCount = (count, old, part = wholeOf(old)) => count.pattern === old.pattern && count.direction === old.direction && count.points.length >= part.points
  && old.points.slice(0, part.points).every((p, i) => samePoint(p, count.points[i]))
  && sameMove(count.lastMove, old.lastMove) && ((part.points < 2 && !part.correction) || (count.correction ?? null) === part.correction) && sameThing(count.diagonal, old.diagonal) && (sameThing(count.parent, old.parent) || (isLabel(count) && isLabel(old)));
export const sameCount = (a, b) => a.points.length === b.points.length && keepsCount(a, b) && (none(a.possibleEnd, b.possibleEnd) || samePoint(a.possibleEnd, b.possibleEnd))
  && (a.abcLookedFor === true) === (b.abcLookedFor === true);
/** Is one of these the other one with only waves added at its end? */
export const sameSoFar = (a, b) => (a.points.length >= b.points.length ? keepsCount(a, b) : keepsCount(b, a));
/** What of a count is Brian's: all of a count he made, the marked part of one the bot only took further, or null. */
export const brianPartOf = c => (!c || c.blank ? null : c.madeBy === "owner" ? wholeOf(c) : c.brianPart ?? null);
