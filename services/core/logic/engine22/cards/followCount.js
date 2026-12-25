// Engine 22 wave cards: one count followed through the finished candles and the memory: broken or not, green boxes, warnings.
import {issue} from "./analyseCount.js";
import {breakInContract, breakOnFile, brianSaidMs, brokeBefore, passedOver, rememberBreak, stillCounts} from "./breakRecord.js";
import {CANDLE_MS, closeTimeUtc} from "./candles.js";
import {utcMs} from "./countFile.js";
import {samePoint} from "./countPoints.js";
import {holes} from "./coverage.js";
import {FLAT_NOT_SEEN, flatWarnings, openQuestion, openQuestionWarning, wrongIfPieces} from "./flats.js";
import {candlesFor, checkLine, closedPast, floorCandle} from "./lines.js";
import {convertPrice} from "./priceFrame.js";
import {DEGREES, flip, money, waveText} from "./waveNames.js";
import {emptyWave, followWave, waveInContract} from "./waveProgress.js";

/** Where the lines and boxes of the running wave were really checked. From the start of the wave is what we want to know; from the moment the
 *  count went in is what must have no holes, because until then the one who made it had looked at the chart. */
function checkedSince({seen}, start, {count, confirmedAtUtc, last, missingBetween}) {
  const to = last ? last.t + CANDLE_MS : null, began = start.afterMs === null ? null : floorCandle(start.afterMs) + CANDLE_MS;
  if (to === null || began === null) return {wholeWave: false, fromUtc: null, toUtc: null, holes: []};
  const since = Math.max(began, floorCandle(Math.max(utcMs(count.publishFromUtc) ?? 0, utcMs(confirmedAtUtc) ?? 0)));
  return {wholeWave: seen.length > 0 && holes(seen, began, to, missingBetween).length === 0, fromUtc: seen.length ? new Date(seen[0][0]).toISOString() : null,
    toUtc: seen.length ? new Date(seen.at(-1)[1]).toISOString() : null, holes: holes(seen, since, to, missingBetween)};
}
const capital = s => s[0].toUpperCase() + s.slice(1);
/** Finished waves that wicked past a line: fine when no candle closed past it. Once seen, that answer is remembered. */
function finishedWaves(lines, rec, mine, missingBetween) {
  const warnings = [], wickOnly = {...rec.wickOnly};
  for (const l of lines) {
    if (!wickOnly[memoryName(l)]) {
      const inside = candlesFor(mine, l), {broken} = checkLine(l, mine), last = inside.at(-1);
      if (broken) return {problem: issue(2, l.brokenWords, `10-minute close ${money(broken.close)} past ${money(l.price)}`)};
      const whole = l.fromMs !== null && l.toMs !== null && last && last.t + CANDLE_MS > l.toMs && missingBetween(floorCandle(l.fromMs) + CANDLE_MS, inside[0].t) === 0
        && inside.every((c, i) => i === 0 || missingBetween(inside[i - 1].t + CANDLE_MS, c.t) === 0);
      if (!whole) return {problem: issue(2, `${waveText(l.limited)} went past ${l.what} and the candles to check the close are missing`, `${money(l.end)} past ${money(l.price)}`)};
      wickOnly[memoryName(l)] = true;
    }
    warnings.push(`${capital(waveText(l.limited))} wicked past ${l.what} ${money(l.price)}; no 10-minute close past it.`);
  }
  return {warnings, rec: {...rec, wickOnly}};
}
/** The same limit can sit at two prices (a zigzag's and a flat's, or a line of Brian's own), so its words are part of its name in the memory. */
const memoryName = l => `${l.id}:${l.mark ?? l.what}`;

/** Would this count be a problem card, because a finished wave closed past its line? {rule, text} or null. */
export function finishedWavesProblem({analysis: a}, {candles, memory, contract, rolls, missingBetween}) {
  const rec = waveInContract(memory.data.waves[a.key], contract, rolls) ?? emptyWave(true, contract);
  return finishedWaves(a.lines.finished, rec, candles.filter(c => c.t >= a.candlesFromMs), missingBetween).problem ?? null;
}
/** Every close past one line that is known, oldest first, and the first wick past it while no close did: from the candles on hand and from what is
 *  remembered, because the feed holds a short window. ignore(close) = closes that may not count here. */
function closesPast(line, {mine, rec, degree, memory, contract, rolls, evalMs}, ignore = () => false) {
  const usable = mine.filter(c => !ignore({startMs: c.t})), {wick} = checkLine(line, usable), after = floorCandle(line.fromMs);
  const seen = candlesFor(usable, line).map(c => ({close: c.close, closeAtUtc: closeTimeUtc(c), startMs: c.t}));
  const breaks = Object.values(memory.data.breaks).filter(b => b.degree === degree && b.line !== "BIGGER_WAVE").map(b => ({...b, close: convertPrice(b.close, b.contract, contract, rolls)}));
  const kept = [...breaks, ...Object.values(rec.closes).filter(Boolean)].filter(b => !ignore(b) && b.startMs > after && !(b.startMs > (line.toMs ?? Infinity)) && Date.parse(b.closeAtUtc) <= evalMs);
  return {wick, closes: [...seen, ...kept].filter(b => closedPast(b.close, line)).sort((x, y) => x.startMs - y.startMs)};
}
/** The wrong-if line of a count as pieces in time, with the flat exception (flats.js) of its own inside. */
function wrongIfOf(a, look) {
  const firstBreakOf = (x, degree) => {
    const small = {...look, degree, rec: waveInContract(look.memory.data.waves[x.key], look.contract, look.rolls) ?? {closes: {}}};
    return wrongIfOf(x, small).map(l => closesPast(l, small, c => !stillCounts(x, c)).closes[0]).filter(Boolean).sort((p, q) => p.startMs - q.startMs)[0];
  };
  return wrongIfPieces(a, firstBreakOf);
}
/** Is the running wave broken? Returns {broken, rec, live}. A break on file stands, whatever the smaller waves say now (breakRecord.js). A close past
 *  the start that was allowed when it closed (rec.room) is not judged again when the smaller waves are called something else, with one exception:
 *  the inside A turns out to have five waves. Then it never was a flat. That exception is not asked where Brian gave the line himself. */
function brokenNow({count, a, look}) {
  const {memory, contract, rolls, evalMs, rec, doc} = look, mine = {count, analysis: a, memory, evalMs, doc, rolls}, onFile = breakOnFile(mine), live = [...wrongIfOf(a, look), a.lines.limit].filter(Boolean);
  if (onFile) return {broken: breakInContract(onFile, contract, rolls), rec, live};
  const byHim = Boolean(a.flat?.line.own || a.lines.wrongIf.own), room = rec.room?.own && !byHim ? null : rec.room; // he took his line off: what only that allowed is judged by the normal line
  const forgiven = c => !stillCounts(a, c), wicks = {...rec.wicks};
  let found = room && !room.own && !byHim && !forgiven(room.first) && fiveInside(room, look) ? {line: a.lines.wrongIf, hit: room.first} : null;
  for (const line of live) {
    const {wick, closes: [hit]} = closesPast(line, look, line.id === "WRONG_IF" && !line.own ? c => forgiven(c) || c.startMs <= (room?.lastMs ?? -Infinity) : forgiven);
    if (wick) wicks[memoryName(line)] ??= wick;
    if (hit && (!found || hit.startMs < found.hit.startMs)) found = {line, hit};
  }
  if (!found) return {broken: null, rec: {...rec, wicks}, live};
  const {line: {id, what, price, side}, line, hit: {close, closeAtUtc, startMs}} = found;
  return {broken: rememberBreak({...mine, after: passedOver(mine)}, {line: id, what, price, side, contract, close, closeAtUtc, startMs, ...(a.flat && line.what === a.flat.line.what ? {inside: a.flat.inside} : {})}), rec: {...rec, wicks}, live};
}
/** Does the inside A that once gave this wave its room turn out to have five smaller waves? */
function fiveInside({inside}, {onCards, legsInA}) {
  const now = onCards?.[inside.degree], smaller = onCards?.[DEGREES[DEGREES.indexOf(inside.degree) + 1]]?.count ?? null;
  return legsInA(inside, smaller) === 5 || Boolean(now?.analysis?.legsInA === 5 && inside.points.every((p, i) => samePoint(p, now.count.points[i])));
}

/** The book's lines on waves of Brian's own count: a close past one is told, and the count stays. */
function bookLineWarnings({lines}, look) {
  const out = [], stays = "Brian's count stays";
  for (const l of lines.finishedWarn) {
    const {broken} = checkLine(l, look.mine), what = capital(l.brokenWords);
    if (broken) out.push(`${what}: 10-minute close ${money(broken.close)} past ${money(l.price)}. The book does not allow that; ${stays}.`);
    else if (!candlesFor(look.mine, l).length) out.push(`${what}: ${money(l.end)} past ${money(l.price)}, and the candles to check the close are missing; ${stays}.`);
  }
  const l = lines.warnLine, hit = l && closesPast(l, look).closes[0];
  if (hit) out.push(`${capital(waveText(l.limited))} closed past ${l.what} ${money(l.price)}, 10-minute close ${money(hit.close)}. The book does not allow that; ${stays}.`);
  return out;
}
/** The closes that were allowed because this wave may be a flat, while the smaller waves no longer show that flat: the count needs a new look of Brian's.
 *  His look is this same count sent again after the doubt came up. It is remembered, and it holds for every close allowed up to then.
 *  Returns {inDoubt, looked, marks: what to remember}. */
function newLook(before, count, flat, evalMs) {
  const {lastMs, first, acceptedMs, doubt: old} = before ?? {}, accepted = Number.isFinite(acceptedMs) ? {acceptedMs} : {};
  if (!before || (flat && first.startMs > floorCandle(flat.fromMs))) return {inDoubt: false, looked: false, marks: accepted};
  if (lastMs <= (acceptedMs ?? -Infinity)) return {inDoubt: false, looked: true, marks: accepted};
  const doubt = old?.forMs === lastMs ? old : {forMs: lastMs, sinceMs: evalMs};
  return (brianSaidMs(count) ?? -Infinity) >= doubt.sinceMs ? {inDoubt: false, looked: true, marks: {acceptedMs: lastMs}} : {inDoubt: true, looked: false, marks: {...accepted, doubt}};
}
/** What the flat exception did for this count: {flat, wick, room}. flat = null when it was never used, else {as, start, closedPast: the first close
 *  past the start, open: the line up to 1.618 is the wrong-if line now, pastNow: price is still past the start, gone: the smaller waves no longer
 *  show the flat that allowed that close, and Brian has not looked since}. room = what to remember (waveProgress.js). */
function flatNow({flat, lines}, count, pieces, look) {
  if (lines.wrongIf.own) return {flat: null, wick: null, room: look.rec.room}; // Brian gave this wave its line: there is no exception to explain
  const {rec, mine} = look, start = flat?.start ?? lines.wrongIf, last = mine.at(-1), counts = c => stillCounts(look.analysis, c), before = rec.room && counts(rec.room.first) ? rec.room : null;
  const toMs = flat ? pieces[1].toMs : null, {closes, wick} = flat ? closesPast({...start, fromMs: flat.fromMs, toMs}, look, c => !counts(c)) : {closes: [], wick: null};
  const first = [before?.first, closes[0]].filter(Boolean).sort((x, y) => x.startMs - y.startMs)[0] ?? null, {inDoubt: gone, looked, marks} = newLook(before, count, flat, look.evalMs);
  const room = first && {first: {close: first.close, closeAtUtc: first.closeAtUtc, startMs: first.startMs}, lastMs: Math.max(before?.lastMs ?? 0, closes.at(-1)?.startMs ?? 0), as: before?.as ?? flat.as, inside: before?.inside ?? flat.inside, ...(before?.own || flat?.line.own ? {own: true} : {}), ...marks};
  const shown = looked ? closes[0] ?? null : first; // what Brian looked at is not told again
  if (!flat && !shown) return {flat: null, wick: null, room};
  const open = Boolean(flat) && toMs === null, pastNow = Boolean(shown && last) && closedPast(last.close, start);
  return {room, wick: shown ? null : rec.wicks.FLAT_START ?? wick, flat: {as: gone ? before.as : flat.as, insideName: flat?.insideName ?? null, innerWave: flat?.innerWave ?? null, open, gone, notTold: flat?.notTold === true, pastNow, start, line: flat?.line ?? null,
    closedPast: shown && {close: shown.close, closeAtUtc: shown.closeAtUtc}}};
}
/** This count's own B closed past the start of its A while nobody can tell what A is (flats.js): {start, limit, closedPast}, or null. A finished B whose
 *  candles are no longer on hand is taken by where it ended. */
function threeOrFiveNow(count, a, look) {
  const q = openQuestion(count, a);
  if (!q) return null;
  const [hit] = closesPast(q, look).closes, onlyEnd = !hit && q.bEnd !== null && !candlesFor(look.mine, q).length && closedPast(q.bEnd, q);
  return hit || onlyEnd ? {start: q.price, limit: q.limit?.price ?? null, closedPast: {close: hit?.close ?? null, closeAtUtc: hit?.closeAtUtc ?? null}} : null;
}
/** Lines a candle only wicked past, each told once. */
function wickWarnings(lines, {wicks}, flat) {
  const told = new Map(lines.filter(l => wicks[memoryName(l)]).map(l => [memoryName(l), l]));
  const name = l => (l.id !== "WRONG_IF" || l.own ? l.what : flat && l.price === flat.start.price ? "its start" : "the wrong-if line");
  return [...told].map(([key, l]) => `A candle wicked past ${name(l)} ${money(l.price)} (${money(wicks[key].price)}) and closed back. The count is still good.`);
}
/** Follow one count through the candles and the memory. Returns {problem}, or the state the card shows. */
export function follow({count, analysis: a, memory, candles, missingBetween, contract, rolls, evalMs, doc, onCards = null, legsInA}) {
  const mine = candles.filter(c => c.t >= a.candlesFromMs), {running, waves} = a.shape;
  const dir = running ? running.direction : flip(waves.at(-1).direction), start = running ? running.from : waves.at(-1).to;
  const done = finishedWaves(a.lines.finished, waveInContract(memory.data.waves[a.key], contract, rolls) ?? emptyWave(dir === "UP", contract), mine, missingBetween);
  if (done.problem) return done;
  const look = {analysis: a, mine, degree: count.degree, memory, contract, rolls, evalMs, doc, onCards, legsInA, rec: followWave({rec: done.rec, start, up: dir === "UP", boxes: a.boxes, candles: mine, missingBetween})};
  const {broken, rec, live} = brokenNow({count, a, look});
  const checked = checkedSince(rec, start, {count, confirmedAtUtc: doc.confirmedAtUtc, last: candles.at(-1), missingBetween});
  memory.data.waves[a.key] = rec;
  if (broken) return {rec, broken, flatOnly: null, threeOrFive: null, warnings: [...done.warnings, ...a.bookWarnings], checked};
  look.rec = rec;
  const {flat, wick, room} = flatNow(a, count, live, look), threeOrFive = threeOrFiveNow(count, a, look);
  memory.data.waves[a.key] = {...rec, ...(room ? {room} : {}), ...(wick ? {wicks: {...rec.wicks, FLAT_START: wick}} : {})};
  const warnings = [...flatWarnings({flat, wick, wave: running?.wave}), ...(threeOrFive ? [openQuestionWarning(threeOrFive)] : []), ...(a.flatNotSeen && !threeOrFive ? [FLAT_NOT_SEEN] : []),
    ...done.warnings, ...wickWarnings(live, rec, a.flat), ...bookLineWarnings(a, look), ...a.bookWarnings];
  const was = brokeBefore({count, analysis: a, memory, evalMs});
  return {rec, broken: null, flatOnly: flat, threeOrFive, warnings, checked, brokeBefore: was && breakInContract(was, contract, rolls)};
}
