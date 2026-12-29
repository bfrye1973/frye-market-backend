// Engine 22 Wave Reader V2: fair value gaps (FVG) for his page. Brian 12/29: "Yes, build the fair value gaps into the bot now"; 09:28 the same day: read them
// off the 4-hour chart. Sources: project docs ENGINE22_LESSON_FAIR_VALUE_GAPS_2026-12-27 and ATLAS_TO_ENGINE22_FAIR_VALUE_GAPS_4H_2026-12-29.
// A gap is a place to look. It never proves, breaks or changes a count, never moves a box, and nothing outside his page reads it.
//
// Three finished candles in a row, wicks only. Up: candle 3's low is above candle 1's high. Down: the mirror. They are built from his own 10-minute candles,
// in the same 4-hour blocks as Brian's chart. A block that misses a 10-minute candle can have a wrong high or low, so no gap is called with it.
//   OPEN price has not been back in it. TOUCHED it went in, not all the way. FILLED a wick reached the far side. FLIPPED a candle of the same chart size closed
//   past the far side: support is now resistance, or the other way round. A close back past the other side after a flip ends it.
// The closed market: 30-minute candles on both sides of the daily break or a weekend are not in a row. On the 4-hour chart one block a day holds the break
// inside it, so there the price jump of the break is taken out first: a gap that is only that jump is not a gap.
import fs from "node:fs";
import path from "node:path";
import {CANDLE_MS, candleStartMs, finishedCandles} from "../cards/candles.js";
import {azText} from "../cards/countFile.js";
import {convertPrice, knownContract} from "../cards/priceFrame.js";
import {DEGREE_NAMES, money, waveText} from "../cards/waveNames.js";
import {ZONE_MATCH_POINTS} from "../cards/zones.js";
import {globexOpenAtV1} from "../gate/countGateV1.js";
import {GAP_LEAST, GAP_STRONG_ATR, GAPS_SHOWN_4H, GAPS_SHOWN_30M} from "./settings.js";
import {writeFile} from "./trialStore.js";

export const H4 = 24 * CANDLE_MS, M30 = 3 * CANDLE_MS;
const ATR_CANDLES = 14, KEPT_MOST = 60;
export const gapFile = dir => path.join(dir, "gaps-4h.json"), badGapFile = dir => path.join(dir, "gaps-4h.unreadable.json");

/** Finished 10-minute candles with their opens: {t, open, high, low, close}. */
export function withOpens(bars10m, nowMs) {
  const opens = new Map(bars10m.map(b => [candleStartMs(b), b.open ?? b.o ?? null]));
  return finishedCandles(bars10m, nowMs).candles.map(c => ({...c, open: opens.get(c.t) ?? null}));
}
/** Blocks of `size` ms: {t, open, high, low, close, parts, whole, closed}. whole = every 10 minutes the market was open is there. */
export function blocks(candles, size, nowMs, openAt = globexOpenAtV1) {
  const by = new Map(), lastEnd = candles.length ? candles.at(-1).t + CANDLE_MS : 0;
  for (const c of candles) { const t = Math.floor(c.t / size) * size; if (!by.has(t)) by.set(t, []); by.get(t).push(c); }
  return [...by].sort((a, b) => a[0] - b[0]).map(([t, parts]) => {
    const have = new Set(parts.map(p => p.t)), need = [];
    for (let s = t; s < t + size; s += CANDLE_MS) if (openAt(s)) need.push(s);
    const lastNeed = need.at(-1) ?? parts.at(-1).t; // closed early on a holiday: the block ends with its last open 10 minutes
    return {t, open: parts[0].open, high: Math.max(...parts.map(p => p.high)), low: Math.min(...parts.map(p => p.low)), close: parts.at(-1).close, parts,
      whole: need.every(s => have.has(s)), closed: t + size <= Math.max(nowMs, lastEnd) && have.has(lastNeed)};
  });
}
/** Is the gap still there when the market had opened where it closed? null = cannot be told (an open price is missing). */
export function withoutTheBreak(three, up) {
  let shift = 0, before = null;
  const [one, , last] = three.map(b => b.parts.map(p => {
    if (before && p.t - before.t > CANDLE_MS) shift = p.open === null || shift === null ? null : shift - (p.open - before.close);
    before = p;
    return shift === null ? null : {high: p.high + shift, low: p.low + shift};
  }));
  if (shift === null) return null;
  return up ? Math.min(...last.map(p => p.low)) > Math.max(...one.map(p => p.high)) : Math.max(...last.map(p => p.high)) < Math.min(...one.map(p => p.low));
}
/** Mean true range of the 14 blocks up to and with index i, or null when there are not that many. */
function atrAt(list, i) {
  if (i < ATR_CANDLES - 1) return null;
  let sum = 0;
  for (let k = i - ATR_CANDLES + 1; k <= i; k++) { const b = list[k], p = list[k - 1]; sum += p ? Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)) : b.high - b.low; }
  return sum / ATR_CANDLES;
}
/** What price did since: wicks from the 10-minute candles, a flip only on the close of a block of the gap's own size. Starts at gap.seenMs, so it can go on from a saved gap. */
export function follow(gap, candles, list, size) {
  const g = {...gap}, up = g.side === "UP";
  const deeper = c => (up ? c.low : c.high), past = x => (up ? x <= g.bottom : x >= g.top), into = x => (up ? x < g.top : x > g.bottom);
  for (const c of candles) {
    if (c.t < g.seenMs) continue;
    const x = deeper(c);
    if (!into(x)) continue;
    g.enteredMs ??= c.t;
    if (g.reached === null || (up ? x < g.reached : x > g.reached)) g.reached = x;
    if (past(x)) g.filledMs ??= c.t;
  }
  for (const b of list) {
    if (b.t < g.seenMs || !b.closed) continue;
    if (!g.flippedMs) { if (up ? b.close < g.bottom : b.close > g.top) g.flippedMs = b.t + size; } else if (!g.endedMs && (up ? b.close > g.top : b.close < g.bottom)) g.endedMs = b.t + size;
    g.seenMs = b.t + size;
  }
  g.state = g.endedMs ? "ENDED" : g.flippedMs ? "FLIPPED" : g.filledMs ? "FILLED" : g.enteredMs ? "TOUCHED" : "OPEN";
  return g;
}
/** Every gap of one chart size, oldest first, and the ones that were refused with the reason. */
export function findGaps(candles, size, nowMs, openAt = globexOpenAtV1) {
  const list = blocks(candles, size, nowMs, openAt), gaps = [], refused = [];
  for (let i = 2; i < list.length; i++) {
    const three = list.slice(i - 2, i + 1), [a, b, c] = three;
    if (b.t - a.t !== size || c.t - b.t !== size || !c.closed) continue;
    const up = c.low > a.high;
    if (!up && !(c.high < a.low)) continue;
    const [bottom, top] = up ? [a.high, c.low] : [c.high, a.low], gap = {side: up ? "UP" : "DOWN", bottom, top, t1: a.t, t2: b.t, t3: c.t};
    if (top - bottom < GAP_LEAST) { refused.push({...gap, why: "TOO_SMALL"}); continue; }
    if (!three.every(x => x.whole)) { refused.push({...gap, why: "CANDLES_MISSING"}); continue; }
    const real = withoutTheBreak(three, up);
    if (!real) { refused.push({...gap, why: real === null ? "OPEN_PRICE_MISSING" : "ONLY_THE_MARKET_BREAK"}); continue; }
    const atr = atrAt(list, i - 2);
    gaps.push(follow({...gap, fast: atr === null || b.open === null ? null : Math.abs(b.close - b.open) >= GAP_STRONG_ATR * atr, enteredMs: null, reached: null, filledMs: null, flippedMs: null, endedMs: null, seenMs: c.t + size}, candles, list, size));
  }
  return {gaps, refused, list};
}

const TIMES = ["enteredMs", "filledMs", "flippedMs", "endedMs"];
const usable = g => ["UP", "DOWN"].includes(g?.side) && [g.bottom, g.top, g.t1, g.t2, g.t3, g.seenMs].every(Number.isFinite) && g.top > g.bottom && (g.reached === null || Number.isFinite(g.reached)) && TIMES.every(k => g[k] === null || Number.isFinite(g[k]));
/** The 4-hour gaps with the older ones out of his file: his candles go back 45 days and start again at a contract change, a gap can stay open longer.
 *  A file that is there but holds nothing usable is put aside once and a new one is started, so he is not without his older gaps' file for good. */
export function rememberGaps({dir, contract, rolls, found, candles, nowMs, io = fs}) {
  const file = gapFile(dir), first = candles[0]?.t ?? Infinity;
  let saved = [], note = null, text = null, mayWrite = true;
  try { text = io.readFileSync(file, "utf8"); } catch (err) { if (err?.code !== "ENOENT") { note = "the saved older gaps cannot be read"; mayWrite = false; } }
  if (text !== null) try {
    const d = JSON.parse(text);
    if (!Array.isArray(d?.gaps) || !knownContract(d.contract, rolls) || !knownContract(contract, rolls)) throw new Error("not his gap file");
    const move = p => (p === null ? null : convertPrice(p, d.contract, contract, rolls));
    // One bad gap is left out, not the whole file.
    saved = d.gaps.flatMap(g => { try { return usable(g) && g.t3 <= nowMs ? [{...g, bottom: move(g.bottom), top: move(g.top), reached: move(g.reached)}] : []; } catch { return []; } });
  } catch { note = "the saved older gaps could not be used and were put aside"; try { io.writeFileSync(badGapFile(dir), text); } catch { mayWrite = false; } }
  const fast = new Map(saved.map(g => [g.t2, g.fast])), fresh = found.gaps.map(g => ({...g, fast: g.fast ?? fast.get(g.t2) ?? null})); // his window moves on: "weak" was known, so it stays known
  const known = new Set(fresh.map(g => g.t2)), older = saved.filter(g => g.t1 < first && !known.has(g.t2)).map(g => follow(g, candles, found.list, H4)), price = candles.at(-1)?.close ?? 0;
  const gaps = [...older, ...fresh].filter(g => g.state !== "ENDED").sort((a, b) => away(a, price) - away(b, price)).slice(0, KEPT_MOST).sort((a, b) => a.t2 - b.t2);
  if (mayWrite) try { io.mkdirSync(dir, {recursive: true}); writeFile(file, JSON.stringify({contract, gaps}), io); } catch (err) { note = `the gaps are not being saved (${err?.code ?? err?.message})`; }
  return {gaps, note};
}

const away = (g, price) => (price > g.top ? price - g.top : price < g.bottom ? g.bottom - price : 0);
const overlap = (a, b) => a.bottom < b.top && b.bottom < a.top;
/** The nearest ones first inside each group, shown high to low. FILLED gaps are used up and stay off the page, as on Brian's chart. */
function nearest(gaps, price, most) {
  const live = gaps.filter(g => ["OPEN", "TOUCHED", "FLIPPED"].includes(g.state)), take = l => l.sort((a, b) => away(a, price) - away(b, price)).slice(0, most);
  return [...take(live.filter(g => g.bottom > price)), ...live.filter(g => away(g, price) === 0).slice(-most), ...take(live.filter(g => g.top < price))].sort((a, b) => b.top - a.top);
}
/** Boxes and zone middles inside a gap or within 5 points of it. */
export function meets(gap, {pack, zones = []}) {
  const spots = [];
  for (const d of ["minute", "micro", "submicro"]) {
    const c = pack?.cards?.[d];
    if (c?.status !== "RUNNING" && c?.status !== "NOT_PROVEN") continue;
    for (const l of c.levels ?? []) if (!l.notAllowed) spots.push({price: l.price, name: `${DEGREE_NAMES[d]} ${waveText(c.wave)} box ${l.ratio}`});
  }
  for (const z of zones) spots.push({price: z.middle, name: "the middle of Brian's zone"});
  return spots.filter(s => away(gap, s.price) <= ZONE_MATCH_POINTS).map(s => ({...s, where: s.price > gap.top ? `${money(s.price - gap.top)} above it` : s.price < gap.bottom ? `${money(gap.bottom - s.price)} below it` : "in it"}));
}
/** All of it for one read. Never throws: a fault here may not cost him the read. */
export function gapsNow({dir, bars10m, contract, rolls, nowMs, pack, zones, io = fs, openAt = globexOpenAtV1}) {
  try {
    const seen = new Map(), open = t => { if (!seen.has(t)) seen.set(t, openAt(t)); return seen.get(t); }; // both chart sizes ask the same times
    const candles = withOpens(bars10m, nowMs), price = candles.at(-1)?.close ?? null;
    if (price === null) return {status: "UNAVAILABLE", note: "there are no finished candles", h4: [], m30: []};
    const found = findGaps(candles, H4, nowMs, open), {gaps, note} = rememberGaps({dir, contract, rolls, found, candles, nowMs, io}), small = findGaps(candles, M30, nowMs, open).gaps.filter(g => ["OPEN", "TOUCHED"].includes(g.state));
    const h4 = nearest(gaps, price, GAPS_SHOWN_4H).map(g => ({...g, away: away(g, price), meets: meets(g, {pack, zones}), alsoOn30: small.some(s => s.side === g.side && overlap(s, g))}));
    return {status: "OK", note, price, contract, h4, m30: nearest(small, price, GAPS_SHOWN_30M).map(g => ({...g, away: away(g, price)})), refused: found.refused.filter(r => r.why !== "TOO_SMALL").slice(-6), fromMs: candles[0].t};
  } catch (err) { return {status: "UNAVAILABLE", note: `the gaps could not be worked out (${String(err?.message ?? err).slice(0, 120)})`, h4: [], m30: []}; }
}

const az = ms => azText(ms).slice(5);
/** What it may be now. A flip turns the side round; with price inside there is no side to give. */
const role = (g, price) => { const support = (g.side === "UP") !== (g.state === "FLIPPED"); return price > g.bottom && price < g.top ? "price is in it now" : away(g, price) === 0 ? "price is right on its edge" : support ? (g.top < price ? "possible support" : "above price, so it is not support now") : g.bottom > price ? "possible resistance" : "below price, so it is not resistance now"; };
const happened = g => (g.state === "OPEN" ? "OPEN, price has not been back in it" : g.state === "TOUCHED" ? `TOUCHED, price first went in ${az(g.enteredMs)} and got to ${money(g.reached)}; ${g.side === "UP" ? `${money(g.bottom)} to ${money(g.reached)}` : `${money(g.reached)} to ${money(g.top)}`} is still open` : `FLIPPED, a 4-hour candle closed past it, finished ${az(g.flippedMs)}`);
export function gapLines(now) { try { return lines(now); } catch { return ["- not available now (the gaps could not be written down)"]; } }
function lines(now) {
  if (now?.status !== "OK") return [`- not available now${now?.note ? ` (${now.note})` : ""}`];
  const {h4, m30, price} = now, range = g => `${g.side} gap ${money(g.bottom)} to ${money(g.top)}`, far = g => (g.away ? `${money(g.away)} points ${g.top < price ? "under" : "over"} price` : "at price");
  const out = h4.map(g => `- 4-hour ${range(g)}, middle ${money((g.bottom + g.top) / 2)}, made ${az(g.t2)}. ${happened(g)}. ${far(g)}: ${role(g, price)}.${g.fast === false ? " Weak (ordinary middle candle)." : ""}${g.alsoOn30 ? " Also on the 30-minute chart." : ""}${g.meets.length ? ` Lines up with: ${g.meets.map(m => `${m.name} ${money(m.price)} (${m.where})`).join("; ")}.` : ""}`);
  if (!out.length) out.push("- no open or flipped 4-hour gap");
  if (m30.length) out.push(`- Extra, 30-minute: ${m30.map(g => `${range(g)} (${g.state === "OPEN" ? "open" : `touched to ${money(g.reached)}`})`).join("; ")}`);
  if (now.note) out.push(`- Note: ${now.note}`);
  return out;
}
/** Small copy for his record, so it can be graded later whether gaps help. */
export function gapRecord(now) {
  try {
    return {status: now.status, ...(now.note ? {note: now.note} : {}), h4: now.h4.map(({side, bottom, top, t2, state, reached, away: d, meets: m}) => ({side, bottom, top, madeAt: new Date(t2).toISOString(), state, reached, away: d, meets: m.map(x => `${x.name} ${x.price}`)})), m30: now.m30.map(({side, bottom, top, t2, state}) => ({side, bottom, top, madeAt: new Date(t2).toISOString(), state}))};
  } catch { return {status: "UNAVAILABLE", note: "the gaps could not be written down", h4: [], m30: []}; }
}
