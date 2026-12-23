// Engine 22 wave cards: the points of one count, each with its job: the start, the end of a wave, a turn of the last move, a possible end.
import {PATTERNS} from "./waveNames.js";

export const samePoint = (a, b) => Boolean(a && b && a.price === b.price && a.contract === b.contract && a.at === b.at);

/** [{point, role, what, top}] with top: is this point a high? A role is the same word in every count of the same wave size. */
export function namedPoints(count) {
  const names = PATTERNS[count.pattern] ?? [], up = count.direction === "UP", move = count.lastMove, end = names[(count.points?.length ?? 0) - 1], out = [];
  const add = (point, job, what, top) => { if (point) out.push({point, role: `${job} ${top ? "top" : "bottom"}`, what, top}); };
  const isTop = i => (i % 2 === 1) === up, began = isTop(0);
  (count.points ?? []).forEach((p, i) => add(p, i ? `end of ${names[i - 1]}` : `start of ${names[0]}`, i ? `the end of wave ${names[i - 1]}` : `the start of wave ${names[0]}`, isTop(i)));
  add(move?.from, "last move start", "the start of the last move", !began);
  (move?.inside ?? []).forEach((p, i) => add(p, `last move turn ${i + 1} of ${move.inside.length}`, `turn ${i + 1} inside the last move`, (i % 2 === 0) === began));
  add(move?.to, "last move end", "the end of the last move", began);
  add(count.possibleEnd, `possible end of ${end ?? "it"}`, "the possible end", isTop(count.points?.length ?? 0));
  return out;
}

/** A point is known only when the same card already had it in the same job. A price Micro knows as a wave end is new when Submicro uses it,
 *  and an old possible end is new when it is called the real end: then it gets every check. knownPoints(...) -> (point, role) => true | false */
export function knownPoints(counts, degree) {
  const old = counts.filter(c => c.degree === degree && !c.blank).flatMap(namedPoints);
  return (point, role) => old.some(k => k.role === role && samePoint(k.point, point));
}
