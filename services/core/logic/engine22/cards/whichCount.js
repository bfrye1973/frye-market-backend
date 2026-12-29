// Engine 22 wave cards: which count is on each card right now, worked out before any card is built. After this step nothing changes any more, so
// the cards can be built one after the other, big to small.
//   1. The ideas for a broken Micro and Submicro are read. An idea price proved is the count from that moment (the Broken Count Rule).
//   2. From small to big, each count is told whether its running wave may be a flat, which only the next smaller count can show (flats.js), and whether it holds a
//      number Brian gave on a smaller wave inside (ownLine.js).
import {issue} from "./analyseCount.js";
import {flatInside} from "./flats.js";
import {finishedWavesProblem} from "./followCount.js";
import {heldLine} from "./ownLine.js";
import {readIdeas, settleIdeas, writtenTogether} from "./readIdeas.js";
import {DEGREES} from "./waveNames.js";

const nextDown = degree => DEGREES[DEGREES.indexOf(degree) + 1] ?? null;
const withFlat = (it, small, market) => (it?.analysis ? {...it, analysis: {...it.analysis, flat: flatInside(it, small, heldLine(it, market))}} : it);

/** The ideas for Micro and Submicro. Written together they are decided together, and a Submicro half is checked against the Micro half of the same
 *  idea. Otherwise a Micro idea looks at the Submicro count of now, and Submicro is read once more when a Micro idea turned out to be the count. */
function readAllIdeas(items, market) {
  const read = (degree, {bigger = d => items[d], inside = () => null}) => (!items[degree].analysis ? null : readIdeas({degree, count: items[degree].count, smallNow: items[nextDown(degree)]?.count ?? null, ...market,
    bigger, withFlat: (it, half) => withFlat(it, inside(half), market)}));
  if (items.micro.analysis && items.submicro.analysis && writtenTogether(market.doc, items.micro.count, items.submicro.count, market.evalMs)) {
    const micro = read("micro", {inside: half => half}), half = i => micro?.list[i];
    const both = {micro, submicro: read("submicro", {bigger: (d, _joint, i) => (d === "micro" && half(i)?.analysis ? half(i) : items[d])})};
    settleIdeas(both, market);
    return both;
  }
  const settled = (degree, how) => { const one = {[degree]: read(degree, how)}; settleIdeas(one, market); return one[degree]; };
  const submicro = settled("submicro", {}), micro = settled("micro", {inside: () => usable(countNow(items.submicro, submicro), market)});
  return {micro, submicro: micro?.live ? settled("submicro", {bigger: d => (d === "micro" ? countNow(items.micro, micro) : items[d])}) : submicro};
}
const countNow = (it, ideas) => (ideas?.live ? {...it, count: ideas.live.count, analysis: ideas.live.analysis} : it);
/** A count that would be a problem card shows nothing about the wave it is in. */
function usable(it, market) {
  try { return it?.analysis && !it.problem && !finishedWavesProblem(it, market) ? it : null; } catch { return null; } // its own card says what went wrong
}
/** The count inside this wave: the next size down that has one. A size Brian left blank is skipped (Submicro can sit right inside Minute). */
function insideOf(degree, now, market) {
  let next = nextDown(degree);
  while (next && !now[next].problem && (!now[next].count || now[next].count.blank)) next = nextDown(next);
  return next ? usable(now[next], market) : null;
}

/** Fills market.onCards and returns {ideas, now, saved}: per size the count on the card, and the saved one it took over from (the same when no idea did). */
export function countsNow(items, market) {
  let ideas = {micro: null, submicro: null};
  try { ideas = readAllIdeas(items, market); } catch (err) {
    for (const d of ["micro", "submicro"]) if (items[d].analysis) items[d] = {...items[d], analysis: null, problem: issue(9, "the ideas could not be read", String(err?.message ?? err))};
  }
  const now = Object.fromEntries(DEGREES.map(d => [d, countNow(items[d], ideas[d])])), saved = {...items};
  market.onCards = now;
  for (const degree of [...DEGREES].reverse()) {
    const inside = insideOf(degree, now, market), same = now[degree] === saved[degree];
    now[degree] = withFlat(now[degree], inside, market);
    saved[degree] = same ? now[degree] : withFlat(saved[degree], inside, market);
  }
  return {ideas, now, saved};
}
