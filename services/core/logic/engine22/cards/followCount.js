// Engine 22 wave cards: one count followed through the finished candles and the memory: broken or not, green boxes, warnings.
import {issue} from "./analyseCount.js";
import {CANDLE_MS} from "./candles.js";
import {utcMs} from "./countFile.js";
import {holes} from "./coverage.js";
import {candlesFor, checkLine, closedPast, floorCandle} from "./lines.js";
import {convertPrice} from "./priceFrame.js";
import {flip, money} from "./waveNames.js";
import {emptyWave, followWave, waveInContract} from "./waveProgress.js";

/** Where the lines and boxes of the running wave were really checked. From the start of the wave is what we want to know; from the moment the
 *  count went in is what must have no holes, because until then the one who made it had looked at the chart. */
function checkedSince({seen}, start, {count, confirmedAtUtc, last, missingBetween}) {
  const to = last ? last.t + CANDLE_MS : null, began = start.afterMs === null ? null : floorCandle(start.afterMs) + CANDLE_MS;
  if (to === null || began === null) return {wholeWave: false, fromUtc: null, toUtc: null, holes: []};
  const since = Math.max(began, floorCandle(Math.max(utcMs(count.publishFromUtc) ?? 0, utcMs(confirmedAtUtc) ?? 0)));
  return {wholeWave: seen.length > 0 && holes(seen, began, to, missingBetween).length === 0, fromUtc: seen.length ? new Date(seen[0][0]).toISOString() : null, toUtc: seen.length ? new Date(seen.at(-1)[1]).toISOString() : null, holes: holes(seen, since, to, missingBetween)};
}
/** Follow one count through the candles and the memory. Returns {problem}, or the state the card shows. */
export function follow({count, analysis: a, memory, candles, missingBetween, contract, rolls, evalMs, doc}) {
  const mine = candles.filter(c => c.t >= a.candlesFromMs), rec0 = waveInContract(memory.data.waves[a.key], contract, rolls);
  const {running, waves} = a.shape, dir = running ? running.direction : flip(waves.at(-1).direction), start = running ? running.from : waves.at(-1).to;
  let rec = rec0 ?? emptyWave(dir === "UP", contract);
  // Finished waves that wicked past a line: fine when no candle closed past it. Once seen, that answer is remembered.
  const warnings = [];
  for (const l of a.lines.finished) {
    if (!rec.wickOnly[l.id]) {
      const inside = candlesFor(mine, l), r = checkLine(l, mine);
      if (r.broken) return {problem: issue(2, l.brokenWords, `10-minute close ${money(r.broken.close)} past ${money(l.price)}`)};
      const last = inside.at(-1);
      const whole = l.fromMs !== null && l.toMs !== null && last && last.t + CANDLE_MS > l.toMs && missingBetween(Math.floor(l.fromMs / CANDLE_MS) * CANDLE_MS + CANDLE_MS, inside[0].t) === 0
        && inside.every((c, i) => i === 0 || missingBetween(inside[i - 1].t + CANDLE_MS, c.t) === 0);
      if (!whole) return {problem: issue(2, `wave ${l.limited} went past ${l.what} and the candles to check the close are missing`, `${money(l.end)} past ${money(l.price)}`)};
      rec = {...rec, wickOnly: {...rec.wickOnly, [l.id]: true}};
    }
    warnings.push(`Wave ${l.limited} wicked past ${l.what} ${money(l.price)}; no 10-minute close past it.`);
  }
  rec = followWave({rec, start, up: dir === "UP", boxes: a.boxes, candles: mine, missingBetween});
  // Breaks. The memory first: the same count stays broken, and a remembered close still counts against a new count's line.
  const live = [a.lines.wrongIf, a.lines.limit].filter(Boolean);
  let broken = memory.data.breaks[a.key] ?? null;
  if (broken && Date.parse(broken.closeAtUtc) > evalMs) broken = null;
  if (!broken) for (const l of live) {
    const r = checkLine(l, mine);
    if (r.wick && !rec.wicks[l.id]) rec = {...rec, wicks: {...rec.wicks, [l.id]: r.wick}};
    const old = Object.values(memory.data.breaks).filter(b => b.degree === count.degree && b.line !== "BIGGER_WAVE" && Date.parse(b.closeAtUtc) <= evalMs && b.startMs > l.fromMs)
      .map(b => ({...b, close: convertPrice(b.close, b.contract, contract, rolls)})).filter(b => closedPast(b.close, l)).sort((x, y) => x.startMs - y.startMs)[0];
    const hit = [r.broken, old].filter(Boolean).sort((x, y) => x.startMs - y.startMs)[0];
    if (hit && (!broken || hit.startMs < broken.startMs)) broken = {degree: count.degree, countId: count.id, line: l.id, what: l.what, price: l.price, side: l.side, contract, close: hit.close, closeAtUtc: hit.closeAtUtc, startMs: hit.startMs};
  }
  memory.data.waves[a.key] = rec;
  if (broken && !memory.data.breaks[a.key]) memory.data.breaks[a.key] = broken;
  if (!broken) for (const l of live) if (rec.wicks[l.id]) warnings.push(`A candle wicked past ${l.id === "WRONG_IF" ? "the wrong-if line" : l.what} ${money(l.price)} (${money(rec.wicks[l.id].price)}) and closed back. The count is still good.`);
  if (broken) broken = {...broken, price: convertPrice(broken.price, broken.contract, contract, rolls), close: convertPrice(broken.close, broken.contract, contract, rolls), contract};
  return {rec, broken, warnings, checked: checkedSince(rec, start, {count, confirmedAtUtc: doc.confirmedAtUtc, last: candles.at(-1), missingBetween})};
}
