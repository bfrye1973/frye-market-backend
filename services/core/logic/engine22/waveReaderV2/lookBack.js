// Engine 22 Wave Reader V2: plain facts the code works out for his page, so he never has to guess them from a picture.
//   what price did at each box, what happened after a count broke, the shape of the last candles, the 1-hour swings, and "this wave may be over".
import {CANDLE_MS} from "../cards/candles.js";
import {azText} from "../cards/countFile.js";
import {closedPast} from "../cards/lines.js";
import {DEGREE_NAMES, INTRADAY, money, waveText} from "../cards/waveNames.js";
import {findWickPivots} from "../scanner/pivots.js";
import {nameSwings} from "./swings.js";

const az = ms => azText(ms).slice(5), HOUR = 6 * CANDLE_MS;

/** Every touched box: BROKE when a finished candle closed past it since, else HELD so far. Only 10-minute closes decide. */
export function boxesDid({pack, candles}) {
  return INTRADAY.flatMap(degree => {
    const card = pack.cards[degree];
    if (card.status !== "RUNNING" || !card.direction) return [];
    return (card.levels ?? []).filter(l => l.touched && l.touch?.atUtc).map(l => {
      const line = {price: l.price, side: card.direction === "UP" ? "ABOVE" : "BELOW"}, since = Date.parse(l.touch.candleStartUtc ?? l.touch.atUtc), past = candles.find(c => c.t >= since && closedPast(c.close, line)) ?? null;
      return {degree, ratio: l.ratio, price: l.price, result: past ? "BROKE" : "HELD", close: past?.close ?? null, at: past ? az(past.t) : null, zone: l.zone?.text ?? null};
    });
  });
}
export const boxLines = rows => rows.map(r => `- ${DEGREE_NAMES[r.degree]} box ${r.ratio} ${money(r.price)}: ${r.result === "BROKE" ? `price closed past it at ${money(r.close)} (${r.at})` : "touched, and no candle has closed past it. It is holding so far"}${r.zone ? ` (${r.zone})` : ""}`);

/** After a count broke: how far price went, whether it came back over the broken line, and the nearest lines still worth watching. */
export function afterBreak({pack, candles, standing}) {
  return ["minute", ...INTRADAY].flatMap(degree => {
    const b = pack.cards[degree].broken;
    if (!b) return [];
    const since = candles.filter(c => c.t + CANDLE_MS >= Date.parse(b.closeAtUtc)), last = since.at(-1);
    if (!last) return [];
    const back = since.slice(1).find(c => closedPast(c.close, {price: b.price, side: b.side === "ABOVE" ? "BELOW" : "ABOVE"})) ?? null, near = side => standing.filter(s => s.side === side).sort((a, x) => Math.abs(a.price - last.close) - Math.abs(x.price - last.close)).slice(0, 3).map(s => s.price);
    return [{degree, line: b.price, side: b.side, high: Math.max(...since.map(c => c.high)), low: Math.min(...since.map(c => c.low)), back: back && {close: back.close, at: az(back.t)}, above: near("ABOVE"), below: near("BELOW")}];
  });
}
export const breakLines = rows => rows.map(r => `- ${DEGREE_NAMES[r.degree]} broke ${r.side.toLowerCase()} ${money(r.line)}. Since then: high ${money(r.high)}, low ${money(r.low)}. ${r.back ? `Price took the line back with a close at ${money(r.back.close)} (${r.back.at}); the count stays broken` : "Price has not closed back over the line"}. Lines still worth watching: above ${r.above.map(money).join(", ") || "none"}; below ${r.below.map(money).join(", ") || "none"}.`);

/** Share of a candle that is wick, and where it closed. */
export function candleShape({open, high, low, close}) {
  const range = high - low;
  if (!(range > 0) || typeof open !== "number") return "";
  const pct = x => Math.round((x / range) * 100), top = pct(high - Math.max(open, close)), bottom = pct(Math.min(open, close) - low);
  return `wick top ${top}%, bottom ${bottom}%, closed ${pct(close - low)}% up the candle`;
}
/** Swings of the full 1-hour candles made from these 10-minute ones. An hour that misses a candle is left out. */
export function hourSwings({candles, nowMs, least = 20, most = 12}) {
  const by = new Map();
  for (const c of candles) { const h = Math.floor(c.t / HOUR) * HOUR; by.set(h, [...(by.get(h) ?? []), c]); }
  const bars = [...by].filter(([, l]) => l.length === 6).sort((a, b) => a[0] - b[0]).map(([t, l]) => ({t: t / 1000, o: l[0].open ?? l[0].close, h: Math.max(...l.map(c => c.high)), l: Math.min(...l.map(c => c.low)), c: l[5].close}));
  return nameSwings(findWickPivots({bars, evaluationTimeMs: nowMs, barSeconds: HOUR / 1000, rule: {type: "BARS", left: 2, right: 1, minSwingPts: least}}).pivots.map(p => ({type: p.type, price: p.price, t: p.t * 1000}))).slice(-most);
}
/** A note, never a rule: price closed past the last small swing of the running wave, and the next swing did not reach the old extreme. */
export function mayBeOver({pack, swings, candles}) {
  return INTRADAY.flatMap(degree => {
    const card = pack.cards[degree];
    if (card.status !== "RUNNING" || !card.start?.ms) return [];
    const up = card.direction === "UP", inside = swings.filter(s => s.t > card.start.ms), tops = inside.filter(s => s.type === (up ? "HIGH" : "LOW"));
    if (!tops.length) return [];
    const top = tops.reduce((m, s) => ((up ? s.price > m.price : s.price < m.price) ? s : m)), before = inside.filter(s => s.type === (up ? "LOW" : "HIGH") && s.t < top.t).at(-1);
    if (!before || candles.some(c => c.t > top.t && (up ? c.high > top.price : c.low < top.price))) return [];
    const broke = candles.find(c => c.t > top.t && closedPast(c.close, {price: before.price, side: up ? "BELOW" : "ABOVE"})), bounce = broke && tops.find(s => s.t > broke.t);
    return broke ? [`- ${DEGREE_NAMES[degree]} ${waveText(card.wave)} ${card.direction}: a candle closed at ${money(broke.close)} (${az(broke.t)}), past the last small ${up ? "low" : "high"} ${money(before.price)}${bounce ? `, and the bounce after it stopped at ${money(bounce.price)}, short of ${money(top.price)}. The wave MAY be over` : ". That may only end a smaller wave"}. This is a note, not proof.`] : [];
  });
}
