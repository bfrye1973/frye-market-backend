// Engine 22 wave cards: what breaks a count, one copy. Source: ENGINE22_LOCKED_WAVES_AND_FIBS section 1 and ENGINE22_WAVE_RULES_ONE_PAGE.
// How far each shape of correction may go, and what is inside it, is in shapeRules.js.
// Uses the pure price checks of scanner/rules.js. The one difference is WHEN a line breaks: the scanner fails a count when a candle trades
// through a line; Brian's rule (12/22 14:56) is a 10-minute CLOSE past it, and a wick is a warning. So this module returns LINES, and
// lines.js decides on closes. Every line here is "a close past this price breaks the count".
import {checkW2, checkW4Overlap, checkDiagonalW4, checkLegDirections, checkW3NotShortest, beyond} from "../scanner/rules.js";
import {ownLineOf} from "./ownLine.js";
import {bookBrokenWords, bookLine, isBrians} from "./shapeRules.js";
import {PATTERNS, flip, money, signOf, waveDirection, waveText} from "./waveNames.js";

export const FLAT_B_LIMIT = 1.618; // locked page: a flat B may go up to 1.618 x A
const sideFor = dir => (dir === "UP" ? "BELOW" : "ABOVE"); // the wrong side of a line for a wave going `dir`
const problem = (what, detail = null) => ({rule: 2, text: `Problem: ${what}`, ...(detail ? {detail} : {})});

/** Points in one price frame -> named waves. The wave after the last point is running, or the pattern is done. */
export function wavesOf({pattern, direction, points}) {
  const names = PATTERNS[pattern];
  const waves = points.slice(1).map((p, i) => ({wave: names[i], direction: waveDirection(names[i], direction), from: points[i], to: p}));
  const i = points.length - 1, done = i === names.length;
  return {waves, done, running: done ? null : {wave: names[i], direction: waveDirection(names[i], direction), from: points[i], to: null}};
}
const len = w => (w && w.from.price !== null && w.to && w.to.price !== null ? Math.abs(w.to.price - w.from.price) : null);

/** Every finished wave must move its own way and end at or after its start. */
export function legProblem({waves}) {
  for (const w of waves) {
    if (w.from.price !== null && w.to.price !== null) {
      const up = w.direction === "UP";
      if (checkLegDirections([{type: up ? "LOW" : "HIGH", price: w.from.price}, {type: up ? "HIGH" : "LOW", price: w.to.price}]))
        return problem(`${waveText(w.wave)} price is wrong`, `${waveText(w.wave)} ${w.direction.toLowerCase()} cannot go from ${money(w.from.price)} to ${money(w.to.price)}`);
    }
    if (w.from.ms !== null && w.to.ms !== null && w.to.ms < w.from.ms) return problem(`${waveText(w.wave)} ends before it starts`);
  }
  return null;
}

/** Wave 3 the shortest of three finished waves. Sizes are measured on wicks (rule 3), so no candle close is needed. */
export function shortestProblem({waves}) {
  const l = ["1", "3", "5"].map(n => len(waves.find(x => x.wave === n)));
  return l.every(x => x !== null) && checkW3NotShortest(...l) ? problem("wave 3 is the shortest", `waves 1, 3 and 5 are ${l.map(money).join(", ")} points`) : null;
}

/** A diagonal (a wedge) is allowed only when every check passes and Brian said yes. Returns null when the count claims none. At the start of a
 *  move (wave 1 or A) its legs may be fives, so there the zigzag check is not asked. */
export function diagonalState({diagonal, madeBy, brianPart, parent}, {waves}) {
  if (!diagonal) return null;
  const w = Object.fromEntries(waves.map(x => [x.wave, x])), failed = [];
  if (!(diagonal.ownerYes === true && typeof diagonal.words === "string" && diagonal.words.trim() && (madeBy === "owner" || brianPart))) failed.push("Brian has not said yes");
  if (diagonal.zigzagLegs !== true && !["1", "A"].includes(parent?.wave)) failed.push("its legs were not checked as zigzags");
  const l = ["1", "2", "3", "4", "5"].map(n => len(w[n]));
  if (l[0] !== null && l[2] !== null && !(l[2] < l[0])) failed.push("wave 3 is not shorter than wave 1");
  if (l[1] !== null && l[3] !== null && !(l[3] < l[1])) failed.push("wave 4 is not shorter than wave 2");
  if (l[2] !== null && l[4] !== null && !(l[4] < l[2])) failed.push("wave 5 is not shorter than wave 3");
  if (w["2"] && w["4"] && w["2"].to.price !== null && w["4"].to.price !== null && checkDiagonalW4(w["2"].to.price, w["4"].to.price, signOf(w["1"].direction))) failed.push("wave 4 went past the end of wave 2");
  return {allowed: failed.length === 0, failed};
}

/** The price a wave may not close past, or null when no rule sets one (waves 1, 3, A, C) or its points are not known. */
export function limitFor(wave, w, {direction, correction, diagonalAllowed}) {
  const dir = signOf(direction), against = {side: sideFor(direction), limited: wave};
  if (wave === "2" && w["1"]) return {...against, id: "W2_LIMIT", price: w["1"].from.price, what: "the start of wave 1"};
  if (wave === "4" && diagonalAllowed && w["2"]) return {...against, id: "W4_LIMIT", price: w["2"].to.price, what: "the end of wave 2 (diagonal, Brian said yes)"};
  if (wave === "4" && w["1"]) return {...against, id: "W4_LIMIT", price: w["1"].to.price, what: "the end of wave 1"};
  if (wave === "B" && w.A) {
    const a = len(w.A);
    if (correction === "ZIGZAG") return {...against, id: "B_LIMIT", price: w.A.from.price, what: "the start of wave A (zigzag)"};
    if (a !== null) return {...against, id: "B_LIMIT", price: Math.round((w.A.to.price - dir * a * FLAT_B_LIMIT) * 4) / 4, what: `${FLAT_B_LIMIT} x wave A`};
  }
  // Wave 3 the shortest: only possible when 3 is shorter than 1, and then only once 5 is longer than 3. That makes it a line for wave 5.
  if (wave === "5" && len(w["1"]) !== null && len(w["3"]) !== null && checkW3NotShortest(len(w["1"]), len(w["3"]), Infinity) && w["4"]?.to.price != null)
    return {id: "W5_LIMIT", limited: "5", side: sideFor(flip(direction)), price: w["4"].to.price + dir * len(w["3"]), what: "the length of wave 3 (wave 3 would be the shortest)"};
  return null;
}

const BROKEN_WORDS = {W2_LIMIT: "wave 2 went past the start of wave 1", W4_LIMIT: "wave 4 closed inside wave 1", B_LIMIT: "wave B went too far", W5_LIMIT: "wave 3 is the shortest"};
/** Everything that can break this count, as lines. finished = on waves already ended; limit = on the running wave. The book's own lines break a
 *  bot count like any other. On a wave of Brian's they only warn: those are `finishedWarn` and `warnLine`. A line of Brian's own (ownLine.js) takes the
 *  place of all of them on its wave. shape.own = his lines by wave. */
export function countLines(count, shape) {
  const w = Object.fromEntries(shape.waves.map(x => [x.wave, x]));
  const diag = diagonalState(count, shape);
  const opts = {direction: count.direction, correction: count.correction ?? null, diagonalAllowed: diag?.allowed === true};
  const notRun = [], finished = [], finishedWarn = [];
  const book = wave => { const l = bookLine(wave, w, count); return l && l.price !== null ? l : null; };
  for (const x of shape.waves) {
    const his = ownLineOf(shape.own, x, {far: true, normal: null});
    if (his) {
      if (x.to.price !== null && beyond(x.to.price, his.price, his.side === "ABOVE" ? 1 : -1)) finished.push({...his, end: x.to.price, fromMs: x.from.afterMs, toMs: x.to.afterMs, brokenWords: `${waveText(x.wave)} went past Brian's own line`});
      continue;
    }
    const b = book(x.wave);
    if (b && x.to.price !== null && beyond(x.to.price, b.price, b.side === "ABOVE" ? 1 : -1)) (isBrians(count, x.wave) ? finishedWarn : finished).push({...b, end: x.to.price, fromMs: x.from.afterMs, toMs: x.to.afterMs, brokenWords: bookBrokenWords(b, shape)});
    const l = limitFor(x.wave, w, opts);
    if (l && (l.price === null || x.to.price === null)) { notRun.push(`wave ${x.wave} against ${l.what}: an old price is not on file`); continue; }
    if (!l) continue;
    // Only a wave whose end wicked past the line needs its candles looked at; the wick is the furthest point it reached.
    const past = l.id === "W2_LIMIT" ? checkW2(l.price, x.to.price, signOf(count.direction)) : l.id === "W4_LIMIT" ? checkW4Overlap(l.price, x.to.price, signOf(count.direction))
      : beyond(x.to.price, l.price, l.side === "ABOVE" ? 1 : -1);
    if (past) finished.push({...l, end: x.to.price, fromMs: x.from.afterMs, toMs: x.to.afterMs, brokenWords: BROKEN_WORDS[l.id]});
  }
  // Rule 18: the wrong-if line of the running wave is its exact start. When the pattern is done it is the end point: past it, the last wave was not over.
  const r = shape.running, last = shape.waves.at(-1);
  const start = r ? r.from : last.to, dir = r ? r.direction : flip(last.direction);
  const normalStart = {id: "WRONG_IF", side: sideFor(dir), price: start.price, fromMs: start.afterMs, what: `the ${r ? "start" : "end"} of ${waveText((r ?? last).wave)}`};
  // A count that follows Brian's own is read his way, so on the running wave the book's line only warns there too.
  const l = r ? limitFor(r.wave, w, opts) : null, b = r ? book(r.wave) : null, hard = b && !isBrians(count, null);
  const hisStart = r && ownLineOf(shape.own, r, {far: false, normal: start.price}), hisLimit = r && ownLineOf(shape.own, r, {far: true, normal: b?.price ?? l?.price ?? null});
  const wrongIf = hisStart ? {...hisStart, fromMs: start.afterMs} : normalStart;
  const limit = hisLimit ? {...hisLimit, fromMs: start.afterMs} : hard ? {...b, fromMs: start.afterMs} : l && l.price !== null ? {...l, fromMs: start.afterMs} : null;
  if (l && l.price === null && !hisLimit) notRun.push(`wave ${r.wave} against ${l.what}: an old price is not on file`);
  return {finished, finishedWarn, wrongIf, limit, warnLine: b && !hard && !hisLimit ? {...b, fromMs: start.afterMs} : null, diagonal: diag, notRun};
}
