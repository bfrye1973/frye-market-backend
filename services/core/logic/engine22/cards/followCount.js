// Engine 22 wave cards: one count followed through the finished candles and the memory: broken or not, green boxes, warnings.
import {issue} from "./analyseCount.js";
import {CANDLE_MS} from "./candles.js";
import {utcMs} from "./countFile.js";
import {holes} from "./coverage.js";
import {candlesFor, checkLine, closedPast, floorCandle} from "./lines.js";
import {convertPrice} from "./priceFrame.js";
import {flip, money, waveText} from "./waveNames.js";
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
  const all = [...facts, ...Object.values(rec.closes).filter(Boolean)].filter(b => b.startMs > after && Date.parse(b.closeAtUtc) <= evalMs && closedPast(b.close, line));
  return {wick: seen.wick, hit: [seen.broken, ...all].filter(Boolean).sort((x, y) => x.startMs - y.startMs)[0] ?? null};
}
/** Is the running wave broken? Returns {broken, rec}, and remembers a break under this count and the lines it was read with. */
function brokenNow({count, analysis: a, rec, mine, memory, contract, rolls, evalMs}) {
  const live = [a.lines.wrongIf, a.lines.limit].filter(Boolean), {breaks} = memory.data, inTime = b => (b && Date.parse(b.closeAtUtc) <= evalMs ? b : null);
  let broken = inTime(breaks[a.breakKey]) ?? inTime(Object.values(breaks).find(b => b.line === "BIGGER_WAVE" && b.countKey === a.key)), out = rec;
  if (!broken) for (const l of live) {
    const {wick, hit} = firstClosePast(l, {mine, rec, degree: count.degree, memory, contract, rolls, evalMs}), name = memoryName(l);
    if (wick && !out.wicks[name]) out = {...out, wicks: {...out.wicks, [name]: wick}};
    if (hit && (!broken || hit.startMs < broken.startMs)) broken = {degree: count.degree, countId: count.id, countKey: a.key, line: l.id, what: l.what, price: l.price, side: l.side,
      contract, close: hit.close, closeAtUtc: hit.closeAtUtc, startMs: hit.startMs};
  }
  if (broken) breaks[a.breakKey] ??= broken;
  return {broken: broken && {...broken, price: convertPrice(broken.price, broken.contract, contract, rolls), close: convertPrice(broken.close, broken.contract, contract, rolls), contract}, rec: out, live};
}

/** The book's lines on waves of Brian's own count: a close past one is told, and the count stays. */
function bookLineWarnings({lines}, look) {
  const out = [], stays = "Brian's count stays";
  for (const l of lines.finishedWarn) {
    const {broken} = checkLine(l, look.mine), past = `${capital(waveText(l.limited))} went past ${l.what} ${money(l.price)}`;
    if (broken) out.push(`${past}, 10-minute close ${money(broken.close)}. The book does not allow that; ${stays}.`);
    else if (!candlesFor(look.mine, l).length) out.push(`${past}, and the candles to check the close are missing. The book does not allow a close there; ${stays}.`);
  }
  const l = lines.warnLine, hit = l && firstClosePast(l, look).hit;
  if (hit) out.push(`${capital(waveText(l.limited))} closed past ${l.what} ${money(l.price)}, 10-minute close ${money(hit.close)}. The book does not allow that; ${stays}.`);
  return out;
}
/** Follow one count through the candles and the memory. Returns {problem}, or the state the card shows. */
export function follow({count, analysis: a, memory, candles, missingBetween, contract, rolls, evalMs, doc}) {
  const mine = candles.filter(c => c.t >= a.candlesFromMs), {running, waves} = a.shape;
  const dir = running ? running.direction : flip(waves.at(-1).direction), start = running ? running.from : waves.at(-1).to;
  const done = finishedWaves(a.lines.finished, waveInContract(memory.data.waves[a.key], contract, rolls) ?? emptyWave(dir === "UP", contract), mine, missingBetween);
  if (done.problem) return done;
  const followed = followWave({rec: done.rec, start, up: dir === "UP", boxes: a.boxes, candles: mine, missingBetween});
  const {broken, rec, live} = brokenNow({count, analysis: a, rec: followed, mine, memory, contract, rolls, evalMs});
  memory.data.waves[a.key] = rec;
  const wicked = broken ? []
    : live.filter(l => rec.wicks[memoryName(l)]).map(l => `A candle wicked past ${l.id === "WRONG_IF" ? "the wrong-if line" : l.what} ${money(l.price)} (${money(rec.wicks[memoryName(l)].price)}) and closed back. The count is still good.`);
  const book = broken ? [] : bookLineWarnings(a, {mine, rec, degree: count.degree, memory, contract, rolls, evalMs});
  return {rec, broken, warnings: [...done.warnings, ...wicked, ...book, ...a.bookWarnings], checked: checkedSince(rec, start, {count, confirmedAtUtc: doc.confirmedAtUtc, last: candles.at(-1), missingBetween})};
}
