// Engine 22 Wave Reader V2: the count helper. From the real swings it makes the counts Submicro and Micro could have now, and asks the Card
// Builder about each one. What is allowed, the boxes and the wrong-if lines all come from cards/; nothing is copied here.
//   1. Micro as it is on the card, one wave further, read back to an earlier point, or new from the turn after it.
//   2. For each of those, every Submicro count that starts where the running Micro wave starts.
//   3. The Card Builder's own wave check (analyse) throws most out. The best of the rest go through its real door on a copy (trialCheck.js).
//   4. Then the question that depends on the card of now: may this one replace it (handOff.js asks that again for the count he picks)?
// The order of the list is only how close a count is to the guides. He may pick another one, write his own, or say none fits.
import {analyse} from "../cards/analyseCount.js";
import {goesOnFrom} from "../cards/botGate.js";
import {countOnCard} from "../cards/checkSave.js";
import {azText, candleOf} from "../cards/countFile.js";
import {carriedMarks} from "../cards/countStore.js";
import {insideProblems} from "../cards/insideRules.js";
import {convertPrice} from "../cards/priceFrame.js";
import {standingSwings} from "../cards/proofLines.js";
import {shapeLabel} from "../cards/shapeRules.js";
import {legsInA, smallHistory} from "../cards/smallWaves.js";
import {COUNT} from "../cards/submissionShape.js";
import {DEGREE_NAMES, INTRADAY, money, PATTERNS, startsCorrection, waveText} from "../cards/waveNames.js";
import {fitsInside, guideFit, insideOf, legMap, newStarts, pathsFrom, pointAt, typesAt} from "./legs.js";
import {CHECK_MOST, FINE_MOST, FINE_RULE, LIST_MOST, LIST_MS, NEAR_MISS_MOST, NEW_MICRO_MOST, NEW_STARTS, OTHERS_KEPT, SAME_MICRO_MOST, SAME_MICRO_TRIES, SAME_SUBMICRO_MOST} from "./settings.js";
import {findSwings, withPoints} from "./swings.js";

const SMALL_PATTERNS = Object.keys(PATTERNS), OWN = Object.keys(COUNT).filter(k => !["degree", "blank", "bringBack", "possibleEnd", "note", "diagonal"].includes(k));
export const bare = c => Object.fromEntries(Object.entries(c).filter(([k, v]) => OWN.includes(k) && v !== undefined && v !== null));
const running = c => PATTERNS[c.pattern][c.points.length - 1] ?? null, complete = c => c.points.length > PATTERNS[c.pattern].length;

/** What may happen to a card now. IDEAS: it broke and needs ideas. WAIT: an idea is open, price decides. OPEN: a count may go on it. */
export const cardMode = card => (card.broken && !card.provenByPrice ? (card.idea ? "WAIT" : "IDEAS") : "OPEN");
const pointTypes = (count, contract, rolls) => count.points.map((p, i) => ({type: (i % 2 === 1) === (count.direction === "UP") ? "HIGH" : "LOW", price: p.price === null ? null : convertPrice(p.price, p.contract, contract, rolls), at: p.at})).filter(p => p.price !== null && p.at);

/** New Micro counts from these starts: its first wave running, or with some of its waves finished already (price can be well on its way before the old count
 *  breaks), then with the smaller waves inside each of them. */
function freshMicros(map, starts, parent, contract) {
  const make = (path, pattern, inside, o = {}) => ({pattern, direction: map.swings[path[0]].type === "LOW" ? "UP" : "DOWN", points: path.map(k => pointAt(map.swings[k], contract)), parent: parent ?? null, ...o, lastMove: moveOf(map, inside, "the Micro move before it", contract)});
  const young = starts.flatMap(([i, j]) => insideOf(map, i, j).slice(0, 2).flatMap(inside => ["A-B-C", "W-X-Y", "1-5"].map(pattern => ({fresh: true, count: make([j], pattern, inside, pattern === "1-5" ? {abcLookedFor: true} : {})}))));
  const grown = starts.flatMap(([i, j]) => { const [inside] = insideOf(map, i, j); return inside ? SMALL_PATTERNS.flatMap(pattern => pathsFrom(map, j, PATTERNS[pattern].length - 1).filter(p => p.length > 1).flatMap(path => typesAt(pattern, path.length).map(type => ({path, pattern, type, inside, score: guideFit(map, {pattern, type, path}).score})))) : []; })
    .sort((a, b) => a.score - b.score).flatMap(x => { const shown = shownFor(map, x, contract); return shown ? [{...x, shown: shown.moves, small: shown.small}] : []; }).slice(0, NEW_MICRO_MOST);
  return [...young, ...grown.map(({path, pattern, type, inside, score, shown, small}) => ({fresh: true, score: score + small.length * 0.5, small, count: make(path, pattern, inside, {...(type ? {correction: type} : {}), shown})}))];
}

/** The Micro counts to try: [{count, same: it is the one on the card, prev and end: the swings of a wave end that is new}]. */
function microCounts({now, mode, subNow, subMode, map, contract, find}) {
  // Micro is empty. Submicro on its own, also from a new start when it broke or is empty too; and a first Micro.
  if (!now || now.blank) {
    const starts = newStarts(map, NEW_STARTS), free = subMode === "IDEAS" || !subNow || subNow.blank;
    return [{count: null}, ...(free ? starts.map(([from, start]) => ({count: null, from, start})) : []), ...freshMicros(map, starts, null, contract)];
  }
  const base = bare(now), out = mode === "IDEAS" ? [] : [{count: base, same: true}], {correction: said, abcLookedFor: _, ...plain} = base;
  const named = (points, pattern, types = typesAt(pattern, points.length)) => types.map(type => ({...plain, pattern, points, ...(type ? {correction: type} : {}), ...(pattern === "1-5" && points.length === 1 ? {abcLookedFor: true} : {})}));
  const further = (points, pattern, types) => {
    const i = find(points.at(-1));
    return i < 0 || points.length > PATTERNS[pattern].length ? [] : map.next(i).filter(j => map.open(j)).flatMap(j => named([...points, pointAt(map.swings[j], contract)], pattern, types).map(count => ({count, prev: i, end: j})));
  };
  // One wave further. From the end of wave A on the kind of the count on the card stays as it was said, or not said.
  if (mode !== "IDEAS") out.push(...further(base.points, base.pattern, base.points.length > 1 ? [said ?? null] : undefined));
  // Read back to an earlier point, also as another shape. After a break the same points as another shape too.
  for (let k = base.points.length - (mode === "IDEAS" ? 0 : 1); k >= 1; k--) for (const pattern of SMALL_PATTERNS) {
    if (k > PATTERNS[pattern].length || (startsCorrection(PATTERNS[pattern][k - 1]) && !base.lastMove)) continue;
    out.push(...named(base.points.slice(0, k), pattern).map(count => ({count})), ...further(base.points.slice(0, k), pattern));
  }
  // A new Micro count from the turn after the old one: the move into that turn is the old count, finished. None left, or the count broke? Then also from the
  // biggest turning points there are.
  const first = find(base.points[0]), after = first >= 0 ? map.next(first).filter(x => map.open(x)).map(x => [first, x]) : [];
  const more = after.length && mode !== "IDEAS" ? [] : newStarts(map, NEW_STARTS).filter(([, x]) => !after.some(([, y]) => y === x));
  return [...out, ...freshMicros(map, [...after, ...more], base.parent, contract)];
}
/** Smaller waves that break a rule themselves are never offered as the inside of a wave (the Card Builder's own check, cards/insideRules.js). */
const withSound = (map, candles) => Object.assign(map, {sound: (pattern, path) => !insideProblems({pattern, points: path.map(i => ({price: map.swings[i].price, t: map.swings[i].t})), candles}).length});
/** The smaller turns between two swings, as a map of their own. Remembered; null when there are none, or too many to mean anything. */
function fineMap(map, i, j) {
  map.fine ??= new Map();
  const key = `${i}-${j}`;
  if (!map.fine.has(key)) {
    const a = map.swings[i], b = map.swings[j], {swings, candles} = findSwings({bars10m: map.bars10m, nowMs: map.nowMs, fromMs: a.t, rule: FINE_RULE}), between = swings.filter(s => s.t > a.t && s.t < b.t);
    map.fine.set(key, between.length < 2 || between.length > FINE_MOST ? null : withSound({...legMap([a, ...between, b], candles.filter(c => c.t <= b.t)), a: 0, b: between.length + 1}, candles));
  }
  return map.fine.get(key);
}
/** The smaller waves inside each finished wave of a new Micro count, or null when one of them does not hold the number it must. */
function shownFor(map, {path, pattern, type}, contract) {
  const waves = PATTERNS[pattern], fits = i => x => fitsInside({pattern, correction: type, points: []}, waves[i], x.pattern), small = [];
  const out = path.slice(1).map((to, i) => {
    const found = insideOf(map, path[i], to).find(fits(i));
    if (found) return moveOf(map, found, "the smaller waves inside", contract);
    const fine = fineMap(map, path[i], to), seen = fine && insideOf(fine, fine.a, fine.b).find(fits(i));
    if (seen) small.push(waves[i]);
    return seen ? moveOf(fine, seen, "the smaller waves inside, small turns", contract) : null;
  });
  return out.every(Boolean) ? {moves: out, small} : null;
}
const moveOf = (map, {pattern, path}, label, contract) => { const [from, ...rest] = path.map(i => pointAt(map.swings[i], contract)), to = rest.pop(); return {from, to, inside: rest, finished: pattern, label}; };

/** The Submicro counts that can sit in the running Micro wave of this count. A new Micro wave end must be shown by Submicro's last move. */
function submicroCounts({micro, now, map, contract, find}) {
  const m = micro.count, wave = m && !complete(m) ? running(m) : null, start = m ? m.points.at(-1) : now?.points?.[0];
  const i = micro.start ?? (start ? find(start) : -1);
  if (i < 0 || !map.open(i)) return [];
  const parent = wave ? {degree: "micro", wave} : now?.parent?.degree === "micro" ? null : now?.parent ?? null, before = micro.from ?? micro.prev ?? (m?.points.length > 1 ? find(m.points.at(-2)) : -1);
  const shows = before >= 0 ? insideOf(map, before, i).filter(x => !micro.end || fitsInside(m, PATTERNS[m.pattern][m.points.length - 2], x.pattern)).slice(0, 2) : [];
  if (micro.end !== undefined && !shows.length) return [];
  const old = !micro.end && now?.lastMove && now.points?.[0] && find(now.points[0]) === i ? now.lastMove : m?.points.length === 1 && m.lastMove ? m.lastMove : null;
  const shown = shows.length ? shows.map(x => moveOf(map, x, "the Submicro move before it", contract)) : [old];
  // From the end of its first wave on, the count on the card keeps the kind it was given, or not given.
  const goesOn = (pattern, path) => now?.pattern === pattern && path.length > now.points.length && now.points.every((p, k) => find(p) === path[k]);
  const kinds = (pattern, path) => (goesOn(pattern, path) && now.points.length > 1 ? [now.correction ?? null] : typesAt(pattern, path.length));
  return pathsFrom(map, i, 5).flatMap(path => SMALL_PATTERNS.flatMap(pattern => {
    if (path.length - 1 > PATTERNS[pattern].length || (wave && !fitsInside(m, wave, pattern))) return [];
    const name = PATTERNS[pattern][path.length - 1], moves = old && goesOn(pattern, path) ? [old] : micro.end !== undefined || startsCorrection(name) ? shown : [null];
    return kinds(pattern, path).flatMap(type => moves.filter(move => move || !startsCorrection(name)).map(lastMove => ({fit: guideFit(map, {pattern, type, path}), path,
      count: {pattern, direction: map.swings[i].type === "LOW" ? "UP" : "DOWN", points: path.map(k => pointAt(map.swings[k], contract)), parent, ...(type ? {correction: type} : {}), ...(lastMove ? {lastMove} : {}), ...(name === "1" ? {abcLookedFor: true} : {})}})));
  }));
}

/** One count in words, from its own points. */
export function countWords(degree, c) {
  const names = PATTERNS[c.pattern], run = running(c), legs = c.points.slice(1).map((p, i) => `${waveText(names[i])} to ${money(p.price)}`);
  return `${DEGREE_NAMES[degree]} ${shapeLabel(c)} ${c.direction.toLowerCase()} from ${money(c.points[0].price)}${legs.length ? `: ${legs.join(", ")}` : ""}, ${run ? `${waveText(run)} running` : "finished"}`;
}
/** The two lines of an idea, each on a real swing no close has passed (the Card Builder's rule for a bot's lines). Null = no such swing is left.
 *  dead = its own wrong-if when that is such a swing, else the nearest one before it. Proven = on the other side, the nearest one past every named
 *  point, else the furthest there is; never a price where the count itself would break (limit). */
export function readyLines({count, wrongIf, limit, standing, contract}) {
  const up = wrongIf.side === "BELOW", dir = up ? 1 : -1, ends = count.points.map(p => p.price), far = up ? Math.max(...ends) : Math.min(...ends);
  const by = (list, to) => [...list].sort((a, b) => Math.abs(a.price - to) - Math.abs(b.price - to))[0], line = s => (s ? {price: s.price, contract, side: s.side} : null);
  const mine = standing.filter(s => s.side === wrongIf.side && (s.price - wrongIf.price) * dir >= 0), other = standing.filter(s => s.side !== wrongIf.side && !(limit && limit.side !== wrongIf.side && (s.price - limit.price) * dir >= 0));
  return {prove: line(by(other.filter(s => (s.price - far) * dir >= 0), far) ?? by(other, far)), kill: line(by(mine, wrongIf.price))};
}
/** The six boxes of a count, by the Card Builder's own fib code. Brian's part of the count on the card stays his, the way it will be saved: on his own
 *  part a move over 200 points is a warning, on the bot's part it is refused. */
export function boxesOfCount(degree, count, {document, contract, nowMs, onCard = {}, small = null}) {
  const mine = {...count, degree}, c = {...mine, madeBy: "bot", reason: "count helper", publishFromUtc: new Date(nowMs).toISOString(), ...(onCard[degree] ? carriedMarks(mine, onCard[degree], document.rolls) : {})};
  const a = analyse(c, document, contract, legsInA(c, smallHistory({doc: document, evalMs: nowMs, rolls: document.rolls}, degree, small)));
  return a.problem ? {problem: [a.problem.text.replace(/^Problem: /, ""), a.problem.detail].filter(Boolean).join(": ")} : {boxes: a.boxes.map(b => b.price), wrongIf: a.lines.wrongIf, limit: a.lines.limit};
}

/** The list, or why there is none. Async only to let the server breathe between checks.
 *  {modes, counts: [{id, words, how, why, degrees, micro, submicro, cards: {degree: {...}}, lines: {prove, kill}, notes}], refused: [{words, why}], checked, note}
 *  how: GOES_ON = may go on the card now. IDEA = the count on the card broke, so it can be one of his ideas. OTHER = a good count, but the one on
 *  the card is still good and this is not its next step: he can only write it down as an other idea with its lines. */
export async function listCounts({document, pack, swings, candles, bars10m, nowMs, trial}) {
  const contract = pack.contract, rolls = document.rolls, onCard = Object.fromEntries(INTRADAY.map(d => [d, countOnCard(document, pack.cards[d], nowMs)]));
  const modes = Object.fromEntries(INTRADAY.map(d => [d, cardMode(pack.cards[d])])), none = note => ({modes, counts: [], refused: [], checked: 0, note});
  if (INTRADAY.some(d => modes[d] === "WAIT")) return none("Your ideas are open. Price decides which one is right, so there is nothing to pick now.");
  // The start of a count on the card must be in the candles, or nothing can be measured. Said out loud, never guessed around.
  const needMs = Math.min(...INTRADAY.flatMap(d => (onCard[d]?.points ?? []).map(p => candleOf(p.at)).filter(t => t !== null)));
  if (Number.isFinite(needMs) && !(candles[0]?.t <= needMs)) return {...none(`CANDLE HISTORY TOO SHORT: the count on the card starts ${azText(needMs)} and the candles here start ${candles[0] ? azText(candles[0].t) : "nowhere"}. No list can be made. Keep the count, or say you do not know.`), historyTooShort: true};
  const all = withPoints(swings, INTRADAY.flatMap(d => (onCard[d]?.points ? pointTypes(onCard[d], contract, rolls) : [])).filter(p => candleOf(p.at) >= (candles[0]?.t ?? Infinity)));
  if (!all.length) return none("There are no swings to count yet.");
  const map = withSound(Object.assign(legMap(all, candles), {bars10m, nowMs}), candles), find = p => map.swings.findIndex(s => s.t === candleOf(p.at) && s.price === convertPrice(p.price, p.contract, contract, rolls));
  const {tries, refused} = await firstCheck({onCard, modes, map, contract, find, pack, about: {document, contract, nowMs, onCard}});
  const standing = standingSwings({finished: bars10m, contract, nowMs}, rolls), counts = [], began = Date.now(), have = new Set(), perSubmicro = new Map(), perMicro = new Map();
  let checked = 0;
  for (const [group, most] of [[t => t.how !== "OTHER", LIST_MOST - (tries.some(t => t.how === "OTHER") ? OTHERS_KEPT : 0)], [t => t.how === "OTHER", LIST_MOST]]) for (const t of tries.filter(group)) {
    if (checked >= CHECK_MOST || counts.length >= most || Date.now() - began > LIST_MS) break;
    const key = JSON.stringify([t.submicro.points, t.submicro.pattern]);
    if (have.has(t.words) || (perSubmicro.get(key) ?? 0) >= SAME_SUBMICRO_MOST) continue;
    // An idea is asked as an idea, with its two lines: then a count that died before, or one no real high or low can prove, is not on his list.
    const ready = readyLines({count: t.submicro, wrongIf: t.read.submicro.wrongIf, limit: t.read.submicro.limit, standing, contract}), without = ["prove", "kill"].filter(k => !ready[k]);
    if (t.how === "IDEA" && without.length) { addMiss(refused, t, `no real high or low is left to ${without.join(" or to ")} it`); continue; }
    // Not all tries on one and the same Micro: he must see different answers.
    const microKey = t.micro ? JSON.stringify([t.micro.points, t.micro.pattern]) : "on the card", used = perMicro.get(microKey) ?? {tried: 0, listed: 0};
    if (t.micro && (used.tried >= SAME_MICRO_TRIES || used.listed >= SAME_MICRO_MOST)) continue;
    perMicro.set(microKey, used);
    used.tried++; checked++;
    const r = t.how === "IDEA" ? trial(ideaFor(t, ready, pack)) : t.how === "GOES_ON" ? trial(submissionFor(pick(t.change, t.degrees), pick(t.boxes, t.degrees), pack)) : trial(submissionFor(t.change, t.boxes, pack), {open: Object.keys(t.change)});
    await new Promise(resolve => setImmediate(resolve));
    if (!r.accepted) { addMiss(refused, t, r.reasons.join("; ")); continue; }
    used.listed++;
    have.add(t.words); perSubmicro.set(key, (perSubmicro.get(key) ?? 0) + 1);
    const cards = Object.fromEntries(Object.keys(t.change).map(d => [d, cardFacts(r.pack.cards[d])]));
    counts.push({...t, id: `C${counts.length + 1}`, cards, lines: readyLines({count: t.submicro, wrongIf: cards.submicro.wrongIf, limit: cards.submicro.limit, standing, contract})});
  }
  return {modes, counts, refused: nearMisses([...refused.values()]), checked, tried: tries.length, note: counts.length ? null : "The Card Builder allows none of the counts these swings make."};
}
/** One idea as it would be sent for real. */
const ideaFor = (t, {prove, kill}, pack) => ({...submissionFor(pick(t.change, t.degrees), {}, pack), counts: undefined, boxes: undefined, status: "NOT_PROVEN", ideas: [{name: "count helper", prove, kill, counts: pick(t.change, t.degrees), boxes: pick(t.boxes, t.degrees)}]});
const cardFacts = c => ({status: c.status, wave: c.wave, direction: c.direction, wrongIf: c.wrongIf, limit: c.limit ?? null, warnings: c.warnings,
  boxes: c.levels.map(l => ({ratio: l.ratio, price: l.price, touched: l.touched, often: Boolean(l.oftenEnds), zone: l.zone?.text ?? null}))});
/** Every pair the swings can make, through the Card Builder's wave check. Closest to the guides first. */
async function firstCheck({onCard, modes, map, contract, find, pack, about}) {
  const tries = [], refused = new Map();
  for (const micro of microCounts({now: onCard.micro, mode: modes.micro, subNow: onCard.submicro, subMode: modes.submicro, map, contract, find})) {
    await new Promise(resolve => setImmediate(resolve)); // let the server breathe
    if (micro.count?.points.some(p => find(p) < 0)) continue; // a point that is no swing here cannot be measured
    const m = micro.count, extra = m && micro.end !== undefined ? guideFit(map, {pattern: m.pattern, type: m.correction ?? null, path: m.points.map(find)}).score : micro.score !== undefined ? micro.score : micro.fresh ? 0.5 : 0;
    if (m && !micro.same && modes.micro === "OPEN" && onCard.micro?.points?.length === m.points.length && m.points.every((p, i) => p.at === onCard.micro.points[i].at)) continue; // the count on the card under another name
    for (const s of submicroCounts({micro, now: onCard.submicro, map, contract, find})) {
      const change = {...(m && !micro.same ? {micro: m} : {}), submicro: s.count}, few = [1, 0.75][s.path.length - 1] ?? 0; // a count that names no wave yet says little
      const t = {words: `${countWords("submicro", s.count)}${change.micro ? `; ${countWords("micro", m)}` : ""}`, score: extra + s.fit.score + few, notes: [...s.fit.notes, ...(micro.small?.length ? [`the smaller waves inside Micro ${micro.small.map(waveText).join(" and ")} are only seen in small turns of ${FINE_RULE.minSwingPts} points, so that part is weak`] : [])], change, submicro: s.count, micro: change.micro ?? null};
      const read = Object.fromEntries(Object.entries(change).map(([d, c]) => [d, boxesOfCount(d, c, {...about, small: s.count})])), bad = Object.values(read).find(x => x.problem);
      if (bad) { if (s.path.length > 2) addMiss(refused, t, bad.problem); continue; }
      tries.push({...t, read, boxes: Object.fromEntries(Object.entries(read).map(([d, x]) => [d, x.boxes])), ...mayGoOnNow(change, {onCard, modes, pack})});
    }
  }
  return {tries: tries.filter(t => t.how !== "ON_CARD").sort((a, b) => a.score - b.score), refused};
}
function addMiss(refused, {words, score, submicro}, why) {
  const key = why.replace(/\d[\d.,]*/g, "#").replace(/\ban? (regular|expanding|running) flat/g, "a flat").slice(0, 60), old = refused.get(key);
  if (!old || old.score > score) refused.set(key, {words, why, score, shape: submicro.pattern});
}
/** The closest refused counts, no more than two of one shape, so he sees why each shape is not there. */
function nearMisses(list) {
  const seen = {};
  return list.sort((a, b) => a.score - b.score).filter(r => (seen[r.shape] = (seen[r.shape] ?? 0) + 1) <= 2).slice(0, NEAR_MISS_MOST).map(({words, why}) => ({words, why}));
}
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
export const submissionFor = (counts, boxes, pack, reason = "count helper") => ({author: "bot", who: "wave reader", reason, status: "CURRENT", counts, boxes, replaces: idsOnCards(pack, Object.keys(counts))});
/** The count id on each of these cards now. The Card Builder refuses a count that was made while looking at an older card. */
export const idsOnCards = (pack, degrees) => Object.fromEntries(degrees.filter(d => pack.cards[d].countId).map(d => [d, pack.cards[d].countId]));

/** Rule 2: a count that is still good is only replaced by one that goes on from it. */
export function mayGoOnNow(change, {onCard, modes, pack}) {
  const degrees = Object.keys(change).filter(d => modes[d] === "IDEAS" || !(onCard[d] && !onCard[d].blank && sameNow(change[d], onCard[d]))), name = list => list.map(d => DEGREE_NAMES[d]).join(" and ");
  const kept = degrees.filter(d => modes[d] === "OPEN" && ["RUNNING", "DONE"].includes(pack.cards[d].status) && !goesOnFrom({...change[d], degree: d}, onCard[d]));
  if (!degrees.length) return {degrees, how: "ON_CARD", why: "this is the count on the card"};
  if (kept.length) return {degrees, how: "OTHER", why: `the ${name(kept)} count on the card is still good, and this one is not its next step`};
  const ideas = degrees.filter(d => modes[d] === "IDEAS");
  if (ideas.length && ideas.length < degrees.length) return {degrees, how: "OTHER", why: `only ${name(ideas)} broke, and this one changes ${name(degrees.filter(d => !ideas.includes(d)))} too`};
  return {degrees, how: ideas.length ? "IDEA" : "GOES_ON", why: null};
}
const sameNow = (a, b) => a.pattern === b.pattern && a.points.length === b.points.length && a.points.every((p, i) => p.at === b.points[i].at && (p.contract !== b.points[i].contract || p.price === b.points[i].price)) && (a.correction ?? null) === (b.correction ?? null);
