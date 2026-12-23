// Engine 22 wave cards: the extra checks a BOT count must pass before it is saved. Brian locked on 12/23 07:37 that the bot side may put
// Submicro and Micro counts live without his yes, so nobody looks at them first and this is the last check. It is aimed at counts that are
// nearly right: a top one candle off, a skipped higher high, a smaller wave going the wrong way, boxes that do not match.
// For Brian's own counts the wave-end findings are only told back to the caller, never a refusal: his word wins.
import {globexOpenAtV1} from "../gate/countGateV1.js"; // market-hours helper only
import {CANDLE_MS, candleStartMs, SETTLE_MS} from "./candles.js";
import {DEGREES, DEGREE_NAMES, money, patternInside, waveDirection, PATTERNS} from "./waveNames.js";
import {azText, azTime} from "./countFile.js";
import {comparableFromMs, convertPrice} from "./priceFrame.js";

export const samePoint = (a, b) => Boolean(a && b && a.price === b.price && a.contract === b.contract && a.at === b.at);
export const pointsOf = c => [...(c?.points ?? []), c?.lastMove?.from, ...(c?.lastMove?.inside ?? []), c?.lastMove?.to, c?.possibleEnd].filter(Boolean);
const slot = p => { const at = azTime(p.at); return at?.exact ? Math.floor(at.ms / CANDLE_MS) * CANDLE_MS : null; };

/** Is every wave's start and end really the lowest and highest price of that wave? A new point must be the exact extreme. A point that was
 *  already on file may have been wicked past (rule 18: a wick only warns), but a finished wave may not hold a close past its own start. */
export function extremeFindings({count, name, known, bars, contract, rolls}) {
  const out = [], first = count.direction, names = PATTERNS[count.pattern], legs = [];
  if (count.lastMove) legs.push({from: count.lastMove.from, to: count.lastMove.to, up: waveDirection(names[0], first) === "DOWN", what: "the last move"});
  if (count.lastMove?.inside) { const t = [count.lastMove.from, ...count.lastMove.inside, count.lastMove.to]; // the move goes the other way from the first wave
    t.slice(1).forEach((p, i) => legs.push({from: t[i], to: p, up: (waveDirection(names[0], first) === "DOWN") === (i % 2 === 0), what: `turn ${i + 1} inside the last move`})); }
  count.points.forEach((p, i) => { if (names[i]) legs.push({from: p, to: count.points[i + 1] ?? null, up: waveDirection(names[i], first) === "UP", what: `wave ${names[i]}`}); });
  if (count.points.length === names.length + 1) legs.push({from: count.points.at(-1), to: null, up: waveDirection(names.at(-1), first) === "DOWN", what: `the move after wave ${names.at(-1)}`});
  const isKnown = p => known.some(k => samePoint(k, p));
  for (const {from, to, up, what} of legs) {
    if (from.price === null || to?.price === null) continue;
    const a = slot(from), b = to ? slot(to) : Infinity;
    if (a === null || b === null) continue; // the wick check already said this time cannot be checked
    const since = Math.max(a, comparableFromMs(from.contract, contract, rolls), to ? comparableFromMs(to.contract, contract, rolls) : -Infinity);
    const inside = bars.filter(x => x.t > a && x.t >= since && x.t <= b), start = convertPrice(from.price, from.contract, contract, rolls), end = to ? convertPrice(to.price, to.contract, contract, rolls) : null;
    // The candle that prints the end may have dipped after it, so its other side is not asked about.
    const past = inside.filter(x => x.t < b && (up ? x.low < start : x.high > start)), closes = inside.filter(x => x.t < b && (up ? x.close < start : x.close > start));
    const worst = list => list.reduce((m, x) => (up ? x.low < m.low : x.high > m.high) ? x : m);
    if (!isKnown(from) && past.length) { const w = worst(past); out.push(`${name}: ${what} starts at ${money(start)} but price went to ${money(up ? w.low : w.high)} at ${azText(w.t)}, so that is not where it started`); }
    else if (to && closes.length) out.push(`${name}: ${what} holds a 10-minute close ${money(closes[0].close)} at ${azText(closes[0].t)}, past its own start ${money(start)}`);
    if (to && !isKnown(to)) {
      const more = inside.filter(x => (up ? x.high > end : x.low < end));
      if (more.length) { const w = more.reduce((m, x) => (up ? x.high > m.high : x.low < m.low) ? x : m); out.push(`${name}: ${what} ends at ${money(end)} but price already went to ${money(up ? w.high : w.low)} at ${azText(w.t)}, so that is not where it ended`); }
    }
  }
  return [...new Set(out)];
}

/** Does this count go on from the other one: the same points and maybe more, or a new count that starts at or after its last point? */
export function goesOnFrom(count, old) {
  if (count.pattern === old.pattern && count.direction === old.direction && count.points.length >= old.points.length && old.points.every((p, i) => samePoint(p, count.points[i]))) return true;
  // A new count may only follow when the old one was in its last wave (it ended later) or was finished.
  const waves = PATTERNS[old.pattern].length, end = slot(old.points.at(-1)), start = slot(count.points[0]);
  if (end === null || start === null) return false;
  return old.points.length === waves ? start > end : old.points.length === waves + 1 && start >= end;
}
/** The Broken Count Rule: after a break the bot may only write ideas. A plain count goes live again when price proved that idea. */
function afterBreak({count, before, ideaCounts, name}) {
  if (!before.broken) return null;
  const proven = (before.ideas?.list ?? []).find(i => i.state === "PROVEN"), was = proven ? ideaCounts[proven.id] : null;
  if (was && goesOnFrom(count, was)) return null;
  return proven ? `${name}: this count does not go on from idea ${proven.rank}, the one price proved`
    : `${name}: the count in force is broken. The bot may write up to 3 ideas (NOT PROVEN); a count goes live again when price proves one or Brian picks one`;
}

/** Brian's count wins: while his count is alive the bot may carry it on, but may not change or drop a point of it. */
function overBrian({count, old, oldCard, name}) {
  if (!old || old.blank || !(old.madeBy === "owner" || old.brianCount) || oldCard.broken || oldCard.status === "DONE" || oldCard.status === "PROBLEM") return null;
  if (goesOnFrom(count, old)) return null; // his running wave ended later, and the count goes on or a new one starts there
  return `${name}: Brian's own count (${old.id}) is still good and this one changes it. Only Brian can change it while it holds`;
}

/** Rule 12 and the locked page: a Micro wave is over only when the smaller waves inside it are finished (five for 1, 3 and 5, a-b-c for 2, 4,
 *  A, B and C). So a Micro wave end that is new needs a Submicro count that shows them: either finished, or as the last move it starts from. */
export function smallerWavesMissing({count, name, known, small}) {
  const names = PATTERNS[count.pattern], out = [];
  count.points.slice(1).forEach((to, i) => {
    if (known.some(k => samePoint(k, to))) return;
    const from = count.points[i], need = patternInside(names[i]), turns = PATTERNS[need].length - 1;
    const asLast = small?.lastMove && samePoint(small.lastMove.from, from) && samePoint(small.lastMove.to, to) && small.lastMove.finished === need && small.lastMove.inside?.length === turns;
    const asCount = small?.points && small.pattern === need && small.points.length === turns + 2 && samePoint(small.points[0], from) && samePoint(small.points.at(-1), to);
    if (!asLast && !asCount) out.push(`${name}: wave ${names[i]} is called finished, but the Submicro count does not show the ${need} inside it`);
  });
  return out;
}

export function botFindings({count, name, doc, old, pack, oldPack, known, bars, contract, boxes, nowMs, asIdea = false, small = null}) {
  const r = [], before = oldPack.cards[count.degree];
  if (count.blank) return old && !old.blank ? [`${name}: the bot cannot take a count off a card. A broken one needs ideas, and only Brian can blank it`] : [];
  if (!asIdea) {
    const wait = afterBreak({count, before, name, ideaCounts: Object.fromEntries((doc.ideas ?? []).flatMap(s => (s.list ?? []).map((x, i) => [`${s.id}#${i + 1}`, x.count])))});
    if (wait) return [wait];
  }
  const over = overBrian({count, old, oldCard: before, name});
  if (over) r.push(over);
  if (count.diagonal) r.push(`${name}: only Brian can say yes to a diagonal`);
  for (const p of pointsOf(count)) if (p.price === null && !known.some(k => samePoint(k, p))) r.push(`${name}: a price is missing (${p.at ?? "no time"})`);
  if (count.lastMove && !samePoint({...count.lastMove.to, contract: 0}, {...count.points[0], contract: 0})) r.push(`${name}: the last move does not end where wave ${PATTERNS[count.pattern][0]} starts`);
  if (count.lastMove && !(count.lastMove.finished && count.lastMove.inside)) r.push(`${name}: the turns inside the last move are missing, so it cannot be checked that the move was finished`);
  if (count.degree === "micro") r.push(...smallerWavesMissing({count, name, known, small}));
  if (count.pattern === "1-5" && count.points.length === 1 && count.abcLookedFor !== true) r.push(`${name}: a new wave 1, and the bot did not say it looked for A-B-C first`);
  // The bigger wave: the next size up that has a usable count, its running wave, and the way that wave goes.
  const bigger = DEGREES.slice(0, DEGREES.indexOf(count.degree)).reverse().find(d => pack.cards[d].running), p = count.parent;
  if (bigger) {
    const run = pack.cards[bigger].running, wave = `${DEGREE_NAMES[bigger]} wave ${run.wave}`;
    if (p?.degree !== bigger || p?.wave !== run.wave) r.push(`${name}: it must say it belongs to ${wave}, the bigger wave running now`);
    else {
      if (count.direction !== run.direction) r.push(`${name}: it starts ${count.direction.toLowerCase()} but ${wave} goes ${run.direction.toLowerCase()}`);
      if (count.pattern !== patternInside(run.wave)) r.push(`${name}: it is counted ${count.pattern} but inside ${wave} it is always ${patternInside(run.wave)}`);
    }
  } else if (p) r.push(`${name}: it names a bigger wave that has no usable count`);
  r.push(...extremeFindings({count, name, known, bars, contract, rolls: doc.rolls}));
  // Every candle from the first new price to now must be on hand, or a break could be hiding in the gap.
  const fresh = pointsOf(count).filter(x => !known.some(k => samePoint(k, x))).map(slot).filter(x => x !== null), last = Math.floor((nowMs - 2 * SETTLE_MS) / CANDLE_MS) * CANDLE_MS - CANDLE_MS; // a candle has two minutes to arrive
  const from = fresh.length ? Math.min(...fresh) : slot(count.points.at(-1)), have = new Set(bars.map(x => x.t));
  let gone = 0;
  if (from !== null) for (let t = from; t <= last; t += CANDLE_MS) if (!have.has(t) && globexOpenAtV1(t)) gone++;
  if (gone) r.push(`${name}: ${gone} candle${gone === 1 ? " is" : "s are"} missing since ${azText(from)}, so a bot count cannot be checked`);
  const levels = pack.cards[count.degree].levels ?? [];
  if (levels.length && !Array.isArray(boxes)) r.push(`${name}: the bot must send the six boxes it worked out, so they can be compared`);
  return r;
}
export const barsForGate = finished => finished.map(b => ({t: candleStartMs(b), high: b.high, low: b.low, close: b.close})).sort((x, y) => x.t - y.t);
