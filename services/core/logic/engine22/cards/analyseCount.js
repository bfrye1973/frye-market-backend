// Engine 22 wave cards: one count checked on its own and against the card of the wave it belongs to, before any candle is looked at.
import {createHash} from "node:crypto";
import {forgivenMs} from "./breakRecord.js";
import {azText, azTime, candleOf, utcMs} from "./countFile.js";
import {boxesFor, ratiosFor} from "./fibs.js";
import {baseContract, comparableFromMs, convertPrice} from "./priceFrame.js";
import {ownByWave} from "./ownLine.js";
import {bigParts} from "./smallMoves.js";
import {endFindings, insideWords, isBrians, isFlatType, oldPageAgrees, rightNumberInside, startedByBrian, typeIsBrians, wavesInside} from "./shapeRules.js";
import {DEGREES, DEGREE_NAMES, isPullback, money, rulerWave, standsAlone, startsCorrection, waveText} from "./waveNames.js";
import {countLines, legProblem, shortestProblem, wavesOf} from "./waveRules.js";

const DAY = 24 * 3600000;
export const sha = x => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 24);
const sentence = s => `${s[0].toUpperCase()}${s.slice(1)}.`;
export const issue = (rule, what, detail = null) => ({rule, text: `Problem: ${what}`, ...(detail ? {detail} : {})});

/** The identity of a count: what was counted, not who published it, when, or under which id. A time is the candle it is in (candleOf). */
export const countKey = (c, rolls) => {
  const base = baseContract(rolls);
  return sha([c.degree, c.pattern, c.direction, c.points.map(p => [p.price === null ? null : convertPrice(p.price, p.contract, base, rolls), candleOf(p.at) ?? p.at ?? null])]);
};

/** The points alone, whatever the shape is called and whichever card they are on: what a break belongs to (breakRecord.js). */
export const pointsKey = (c, rolls) => countKey({...c, pattern: null, degree: null}, rolls);
/** Its prices in their order, without the candles: two candles can print the same high, and naming the other one is no other count. */
const pricesKey = (c, rolls) => pointsKey({...c, points: c.points.map(p => ({...p, at: null}))}, rolls);
/** What a break is looked up by: {points, prices, lastMs: the candle of its latest point}. */
export const identity = (c, rolls) => ({points: pointsKey(c, rolls), prices: pricesKey(c, rolls), lastMs: Math.max(...c.points.map(p => candleOf(p.at) ?? azTime(p.at)?.ms ?? -Infinity))});
/** The same count read with other limits (zigzag or flat, a diagonal, a line of Brian's own) is another reading. Only Brian may read a broken count again. */
export const readingKey = (c, rolls) => sha([countKey(c, rolls), c.correction ?? null, c.diagonal?.ownerYes === true, ...(c.ownLines?.length ? [Object.entries(ownByWave(c, baseContract(rolls), rolls)).map(([wave, l]) => [wave, l.side, l.price])] : [])]);

/** One file point in the chart's contract, with its time. afterMs: candles must start after this (a day without a time ends that day). */
export function place(p, contract, rolls) {
  const at = azTime(p.at);
  return {price: p.price === null ? null : convertPrice(p.price, p.contract, contract, rolls), ms: at?.ms ?? null, exact: at?.exact === true,
    afterMs: at ? (at.exact ? at.ms : at.ms + DAY - 1) : null, comparableMs: p.price === null ? -Infinity : comparableFromMs(p.contract, contract, rolls)};
}

/** The turns inside the last move must be waves too (rule 12). */
function insideProblem(move, contract, doc) {
  if (!move?.inside) return null;
  const points = [move.from, ...move.inside, move.to].map(p => place(p, contract, doc.rolls));
  if (points[0].price === null || points.at(-1).price === null) return null;
  const shape = wavesOf({pattern: move.finished, direction: points[0].price < points.at(-1).price ? "UP" : "DOWN", points}), bad = legProblem(shape) ?? shortestProblem(shape);
  return bad ? {...bad, detail: `inside the last move: ${bad.text.replace(/^Problem: /, "")}${bad.detail ? `, ${bad.detail}` : ""}`, text: "Problem: the last move is not counted right", rule: 12} : null;
}

/** What the book says about the finished waves (shapeRules.js): a problem on a bot count, a warning on Brian's. */
function bookOnEnds(count, shape) {
  const all = endFindings(count, shape), bad = all.filter(f => !f.warnOnly && !isBrians(count, f.wave));
  return bad.length ? {problem: issue(2, bad[0].text, bad.slice(1).map(f => f.text).join("; ") || null)} : {warnings: all.map(f => sentence(f.text))};
}
/** Count + rules -> everything a card needs before candles are looked at. {problem} stops the card. legsInA (smallWaves.js): an A of five smaller
 *  waves makes any A-B-C a zigzag, so it is read with a zigzag's rules. */
export function analyse(asCounted, doc, contract, legsInA = null) {
  const count = legsInA === 5 ? {...asCounted, correction: "ZIGZAG"} : asCounted;
  const pts = count.points.map(p => place(p, contract, doc.rolls)), shape = {...wavesOf({...count, points: pts}), own: ownByWave(count, contract, doc.rolls)};
  const move = count.lastMove ? {from: place(count.lastMove.from, contract, doc.rolls), to: place(count.lastMove.to, contract, doc.rolls)} : null;
  const bad = legProblem(shape) ?? shortestProblem(shape) ?? insideProblem(count.lastMove, contract, doc);
  if (bad) return {problem: bad};
  const big = bigParts(count.degree, shape, move), notHis = big.find(b => !isBrians(count, b.wave) && !startedByBrian(count, b.wave));
  if (notHis) return {problem: issue(25, notHis.text)};
  const lines = countLines(count, shape), {running, waves} = shape;
  if (lines.diagonal && !lines.diagonal.allowed) return {problem: issue(2, "this is marked a diagonal but does not pass", lines.diagonal.failed.join("; "))};
  const book = bookOnEnds(count, shape);
  if (book.problem) return book;
  const w = Object.fromEntries(waves.map(x => [x.wave, x]));
  let ruler = null, swing = null;
  if (running && running.wave !== "1") {
    if (startsCorrection(running.wave)) {
      const name = waveText(running.wave), {from, to} = move;
      if (from.price === null || to.price === null) return {problem: issue(4, `the move ${name} is measured on has no price`)};
      if (to.price !== running.from.price) return {problem: issue(4, `${name} does not start where the last move ended`, `${money(running.from.price)} and ${money(to.price)}`)};
      if (from.price === to.price || (from.price < to.price) !== (running.direction === "DOWN")) return {problem: issue(4, `${name} goes the same way as the move it is measured on`)};
      swing = {from, to, name: count.lastMove.label};
    } else if (isPullback(running.wave)) { const p = waves.at(-1); swing = {from: p.from, to: p.to, name: `${DEGREE_NAMES[count.degree]} ${waveText(p.wave)}`}; }
    else { const p = w[rulerWave(running.wave)]; swing = {from: p.from, to: p.to, name: `${DEGREE_NAMES[count.degree]} wave ${p.wave}`}; }
    if (swing.from.price === null || swing.to.price === null) return {problem: issue(4, `${swing.name} has no price, so the boxes cannot be measured`)};
    const length = Math.abs(swing.to.price - swing.from.price);
    if (!(length > 0)) return {problem: issue(4, `${swing.name} has no size, so the boxes cannot be measured`)};
    ruler = {from: swing.from.price, to: swing.to.price, points: length, name: swing.name, contract};
  }
  const boxes = ruler ? boxesFor({base: running.from.price, size: (running.direction === "UP" ? 1 : -1) * ruler.points, ratios: ratiosFor(count.degree, running.wave)}) : [];
  const possibleEnd = count.possibleEnd ? place(count.possibleEnd, contract, doc.rolls) : null;
  const flatNotSeen = legsInA === null && waves.length > 0 && isFlatType(count) && !typeIsBrians(count);
  return {pts, shape, lines, legsInA, flatNotSeen, bookWarnings: [...big.map(b => sentence(b.text)), ...book.warnings], bookNotes: [], ruler, swing, boxes, possibleEnd, key: countKey(count, doc.rolls), ...identity(count, doc.rolls), reading: readingKey(count, doc.rolls), forgivenMs: forgivenMs(count), candlesFromMs: Math.max(...pts.map(p => p.comparableMs))};
}

/** Rule 12, as the book has it: five or three smaller waves, by the shape of the bigger wave. Wrong in a bot count is a problem. On Brian's own
 *  count it is one only where the page this replaced said the same; where only the book says it, he is warned. */
function insideBigger(small, bigger, name) {
  const {count, analysis} = small, {wave} = count.parent;
  if (!rightNumberInside(bigger.count, wave, count.pattern)) {
    const text = `${DEGREE_NAMES[small.degree]} is counted ${count.pattern} inside ${name}, which has ${insideWords(bigger.count, wave)}`;
    if (!isBrians(count, null) || oldPageAgrees(bigger.count, wave)) return issue(12, text);
    analysis.bookWarnings.push(`${text}.`);
  } else if (wavesInside(bigger.count, wave) === null) analysis.bookNotes.push(`five or three waves inside ${name}: its shape is not said`);
  return null;
}
/** A small count goes the way of the wave it is in. A bot count that does not is a problem; Brian's own is warned. */
function wrongWay({degree, count, analysis}, wave, name) {
  if (count.direction === wave.direction) return null;
  const text = `${DEGREE_NAMES[degree]} starts ${count.direction.toLowerCase()} but ${name} goes ${wave.direction.toLowerCase()}`;
  if (!isBrians(count, null)) return issue(12, text);
  analysis.bookWarnings.push(`${text}.`);
  return null;
}
/** Rules 5, 12 and 17: a card against the card of the wave it belongs to. Returns {problem}, {note}, {note, tell: true: say it on the card},
 *  {note, gone: true: a new look is needed}, or {}.
 *  Micro and Submicro do not go off Minute (Brian, 12/23 14:18): next to Minute or bigger the wave named is a label. Nothing about it is checked.
 *  A Submicro count of the bot from before Micro was counted again is no mistake when it does not fit the new Micro: it needs a new look. */
export function familyProblem(small, bigger) {
  const p = small.count.parent;
  if (!p || !bigger?.analysis || bigger.count.blank) return {note: p ? `${DEGREE_NAMES[p.degree]} has no usable count to check against` : "the bigger wave it belongs to is not named"};
  const b = bigger.analysis.shape, mine = small.analysis, big = DEGREE_NAMES[p.degree], name = `${big} ${waveText(p.wave)}`, a = mine.swing, c = bigger.analysis.swing, alone = standsAlone(small.degree, p.degree);
  const wave = b.running?.wave === p.wave ? b.running : b.waves.find(x => x.wave === p.wave), noWave = `the ${big} card no longer has ${p.wave === "X2" ? "" : "a "}${waveText(p.wave)}`;
  const sameMove = Boolean(a && c && a.from.price === c.from.price && a.to.price === c.to.price), ruler = `the boxes are measured on ${big}'s move, not on ${DEGREE_NAMES[small.degree]}'s own`;
  if (alone) return sameMove || !wave ? {note: sameMove ? ruler : noWave, tell: true} : {};
  const older = small.count.madeBy === "bot" && utcMs(small.count.publishFromUtc) < utcMs(bigger.count.publishFromUtc);
  const misfit = problem => (older ? {note: `${big} was counted again after this count, and now ${problem.text.replace(/^Problem: /, "")}`, gone: true} : {problem});
  const nextUp = DEGREES.indexOf(small.degree) - DEGREES.indexOf(p.degree) === 1;
  const inside = (wave ? wrongWay(small, wave, name) : null) ?? (nextUp ? insideBigger(small, bigger, name) : null);
  if (inside) return misfit(inside);
  if (sameMove) return {problem: issue(5, ruler)};
  if (!wave) return {note: noWave, gone: true};
  const start = mine.pts[0];
  if (start.afterMs === null || wave.from.ms === null) return {note: `the start times of this count and ${name} are not both on file`};
  return start.afterMs < wave.from.ms ? misfit(issue(17, `${DEGREE_NAMES[small.degree]} starts before ${name}, the wave it belongs to`, `${azText(start.ms)} and ${azText(wave.from.ms)} Arizona time`)) : {};
}
