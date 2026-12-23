// Engine 22 wave cards: one count followed through the finished candles and the memory: broken or not, green boxes, warnings.
import {issue} from "./analyseCount.js";
import {CANDLE_MS} from "./candles.js";
import {utcMs} from "./countFile.js";
import {holes} from "./coverage.js";
import {flatWarnings, openQuestion, openQuestionWarning, wrongIfPieces} from "./flats.js";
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
/** The same limit can sit at two prices (a zigzag's and a flat's), so its words are part of its name in the memory. */
const memoryName = l => `${l.id}:${l.what}`;

/** The first close past one line: from the candles on hand, or from what is remembered. A remembered close is only a price and a time. Whether
 *  it breaks a count is decided against that count's own lines, so a recount that moves the line (a flat, a diagonal Brian said yes to) is
 *  judged fairly, and one that does not move it stays broken. */
function firstClosePast(line, {mine, rec, degree, memory, contract, rolls, evalMs}) {
  const seen = checkLine(line, mine), after = floorCandle(line.fromMs);
  const facts = Object.values(memory.data.breaks).filter(b => b.degree === degree && b.line !== "BIGGER_WAVE").map(b => ({...b, close: convertPrice(b.close, b.contract, contract, rolls)}));
  const all = [...facts, ...Object.values(rec.closes).filter(Boolean)].filter(b => b.startMs > after && !(b.startMs > (line.toMs ?? Infinity)) && Date.parse(b.closeAtUtc) <= evalMs && closedPast(b.close, line));
  return {wick: seen.wick, hit: [seen.broken, ...all].filter(Boolean).sort((x, y) => x.startMs - y.startMs)[0] ?? null};
}
/** The first close past the wrong-if line of a count, with the flat exception (flats.js) of its own inside. */
function wrongIfOf(a, degree, look) {
  const small = DEGREES[DEGREES.indexOf(degree) + 1];
  const firstBreakOf = x => {
    const rec = waveInContract(look.memory.data.waves[x.key], look.contract, look.rolls) ?? {closes: {}};
    return wrongIfOf(x, small, look).map(l => firstClosePast(l, {...look, rec, degree: small}).hit).filter(Boolean).sort((p, q) => p.startMs - q.startMs)[0];
  };
  return wrongIfPieces(a, firstBreakOf);
}
const inContract = (b, contract, rolls) => ({...b, price: convertPrice(b.price, b.contract, contract, rolls), close: convertPrice(b.close, b.contract, contract, rolls), contract});
/** Is the running wave broken? Returns {broken, rec, live, revived}, and remembers a break under this count and the lines it was read with. A break of
 *  the start line that is on file is judged again by its own close when the wave may be a flat (revived = it no longer breaks), unless keepBroken. */
function brokenNow({count, analysis: a, rec, mine, memory, contract, rolls, evalMs, keepBroken}) {
  const look = {mine, memory, contract, rolls, evalMs}, live = [...wrongIfOf(a, count.degree, look), a.lines.limit].filter(Boolean);
  const {breaks} = memory.data, inTime = b => (b && Date.parse(b.closeAtUtc) <= evalMs ? b : null);
  const onFile = inTime(breaks[a.breakKey]), judgeAgain = Boolean(a.flat) && !keepBroken && onFile?.line === "WRONG_IF";
  let broken = (judgeAgain ? null : onFile) ?? inTime(Object.values(breaks).find(b => b.line === "BIGGER_WAVE" && b.countKey === a.key)), out = rec;
  if (!broken) for (const l of live) {
    const {wick, hit} = firstClosePast(l, {...look, rec, degree: count.degree}), name = memoryName(l);
    if (wick && !out.wicks[name]) out = {...out, wicks: {...out.wicks, [name]: wick}};
    if (hit && (!broken || hit.startMs < broken.startMs)) broken = {degree: count.degree, countId: count.id, countKey: a.key, line: l.id, what: l.what, price: l.price, side: l.side,
      contract, close: hit.close, closeAtUtc: hit.closeAtUtc, startMs: hit.startMs};
  }
  // With a flat inside, the break belongs to this reading only: with another count inside it is judged by that one.
  if (broken) breaks[a.flat ? `${a.breakKey}:${a.flat.small.key}` : a.breakKey] ??= broken;
  return {broken: broken && inContract(broken, contract, rolls), revived: judgeAgain && !broken ? inContract(onFile, contract, rolls) : null, rec: out, live};
}

/** The book's lines on waves of Brian's own count: a close past one is told, and the count stays. */
function bookLineWarnings({lines}, look) {
  const out = [], stays = "Brian's count stays";
  for (const l of lines.finishedWarn) {
    const {broken} = checkLine(l, look.mine), what = capital(l.brokenWords);
    if (broken) out.push(`${what}: 10-minute close ${money(broken.close)} past ${money(l.price)}. The book does not allow that; ${stays}.`);
    else if (!candlesFor(look.mine, l).length) out.push(`${what}: ${money(l.end)} past ${money(l.price)}, and the candles to check the close are missing; ${stays}.`);
  }
  const l = lines.warnLine, hit = l && firstClosePast(l, look).hit;
  if (hit) out.push(`${capital(waveText(l.limited))} closed past ${l.what} ${money(l.price)}, 10-minute close ${money(hit.close)}. The book does not allow that; ${stays}.`);
  return out;
}
/** The flat exception as price uses it. closedPast = the first close past the start while the inside B may do that; pastNow = the last close is still
 *  past it; open = the line up to 1.618 is the wrong-if line now. {flat: null} when there is no exception. */
function flatNow({flat}, pieces, look) {
  if (!flat) return {flat: null, wick: null};
  const {start, line, as, notTold, insideName: inside} = flat, {toMs} = pieces[1], open = toMs === null;
  const {hit, wick} = firstClosePast({...start, fromMs: flat.fromMs, toMs}, look), last = look.mine.at(-1);
  const pastNow = Boolean(hit) && open && closedPast((last && last.t >= hit.startMs ? last : hit).close, start);
  return {wick: hit ? null : look.rec.wicks.FLAT_START ?? wick, flat: {as, inside, open, notTold, pastNow, closedPast: hit && {close: hit.close, closeAtUtc: hit.closeAtUtc}, start, line}};
}
/** This count's own B closed past the start of its A while nobody can tell what A is (flats.js): {start, limit, closedPast}, or null. A finished B whose
 *  candles are no longer on hand is taken by where it ended. */
function threeOrFiveNow(count, a, look) {
  const q = openQuestion(count, a);
  if (!q) return null;
  const {hit} = firstClosePast(q, look), onlyEnd = !hit && q.bEnd !== null && !candlesFor(look.mine, q).length && closedPast(q.bEnd, q);
  return hit || onlyEnd ? {start: q.price, limit: q.limit?.price ?? null, closedPast: {close: hit?.close ?? null, closeAtUtc: hit?.closeAtUtc ?? null}} : null;
}
/** Lines a candle only wicked past, each told once. */
function wickWarnings(lines, {wicks}, flat) {
  const told = new Map(lines.filter(l => wicks[memoryName(l)]).map(l => [memoryName(l), l]));
  const name = l => (l.id !== "WRONG_IF" ? l.what : flat && l.price === flat.start.price ? "its start" : "the wrong-if line");
  return [...told].map(([key, l]) => `A candle wicked past ${name(l)} ${money(l.price)} (${money(wicks[key].price)}) and closed back. The count is still good.`);
}
/** Follow one count through the candles and the memory. Returns {problem}, or the state the card shows. keepBroken = ideas took over from this count,
 *  so a break on file is never judged again. */
export function follow({count, analysis: a, memory, candles, missingBetween, contract, rolls, evalMs, doc, keepBroken = false}) {
  const mine = candles.filter(c => c.t >= a.candlesFromMs), {running, waves} = a.shape;
  const dir = running ? running.direction : flip(waves.at(-1).direction), start = running ? running.from : waves.at(-1).to;
  const done = finishedWaves(a.lines.finished, waveInContract(memory.data.waves[a.key], contract, rolls) ?? emptyWave(dir === "UP", contract), mine, missingBetween);
  if (done.problem) return done;
  const followed = followWave({rec: done.rec, start, up: dir === "UP", boxes: a.boxes, candles: mine, missingBetween});
  const {broken, revived, rec, live} = brokenNow({count, analysis: a, rec: followed, mine, memory, contract, rolls, evalMs, keepBroken});
  const checked = checkedSince(rec, start, {count, confirmedAtUtc: doc.confirmedAtUtc, last: candles.at(-1), missingBetween});
  memory.data.waves[a.key] = rec;
  if (broken) return {rec, broken, flatOnly: null, threeOrFive: null, warnings: [...done.warnings, ...a.bookWarnings], checked};
  const look = {mine, rec, degree: count.degree, memory, contract, rolls, evalMs}, {flat, wick} = flatNow(a, live, look), threeOrFive = threeOrFiveNow(count, a, look);
  if (wick) memory.data.waves[a.key] = {...rec, wicks: {...rec.wicks, FLAT_START: wick}};
  const warnings = [...flatWarnings({flat, wick, revived, wave: running?.wave}), ...(threeOrFive ? [openQuestionWarning(threeOrFive)] : []), ...done.warnings, ...wickWarnings(live, rec, a.flat), ...bookLineWarnings(a, look), ...a.bookWarnings];
  return {rec, broken, flatOnly: flat, threeOrFive, warnings, checked};
}
