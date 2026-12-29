// Engine 22 Wave Reader V2: which swings can be the start and the end of one wave, and how each wave compares with the guides. Prices and
// candles only. No wave rule lives here: what is allowed is asked from the Card Builder (countHelper.js).
import {azText} from "../cards/countFile.js";
import {fitsInside, wavesInside} from "../cards/shapeRules.js";
import {isPullback, PATTERNS, rulerWave, startsCorrection} from "../cards/waveNames.js";
import {GUIDES} from "./settings.js";

const size = (a, b) => Math.abs(b.price - a.price);
export const TYPES = ["ZIGZAG", "FLAT", "REGULAR_FLAT", "EXPANDING_FLAT", "RUNNING_FLAT"];
/** The kinds an A-B-C can be called at this moment: once B has ended the kind of flat can be named. */
export const typesAt = (pattern, points) => (pattern !== "A-B-C" || points < 2 ? [null] : points === 2 ? TYPES.slice(0, 2) : [TYPES[0], ...TYPES.slice(2)]);

/** Every pair of swings that can be one wave: the start is its lowest and the end its highest price (or the other way round), by the candles. */
export function legMap(swings, candles) {
  const next = swings.map(() => []), back = new Map(), open = [];
  swings.forEach((s, i) => {
    const up = s.type === "LOW", after = candles.filter(c => c.t > s.t), low = c => (up ? c.low : -c.high), high = c => (up ? c.high : -c.low), start = up ? s.price : -s.price;
    let top = -Infinity, deepest = 0, k = 0, held = true;
    for (let j = i + 1; j < swings.length && held; j++) {
      const e = swings[j];
      if (e.t <= s.t) continue;
      for (; k < after.length && after[k].t < e.t; k++) { const c = after[k]; if (low(c) < start) { held = false; break; } deepest = Math.max(deepest, top - low(c)); top = Math.max(top, high(c)); }
      const end = up ? e.price : -e.price;
      if (held && e.type !== s.type && end >= top) { next[i].push(j); back.set(`${i}-${j}`, Math.max(0, deepest)); }
    }
    let far = -Infinity, pull = 0;
    const stands = after.every(c => { pull = Math.max(pull, far - low(c)); far = Math.max(far, high(c)); return low(c) >= start; });
    open.push(stands ? {pull: Math.max(0, pull), went: far === -Infinity ? 0 : far - start} : null);
  });
  /** next(i): where a wave that starts at swing i can end. pullback(i, j): the biggest move against it on the way. open[i]: a wave can be running from i. */
  return {swings, next: i => next[i], pullback: (i, j) => back.get(`${i}-${j}`), open: i => open[i]};
}

/** Every way to put a finished pattern between two swings: [[index, ...], ...] with `turns` turns in between. */
export function pathsBetween(map, from, to, turns) {
  if (turns === 0) return map.next(from).includes(to) ? [[from, to]] : [];
  return map.next(from).filter(i => i < to).flatMap(i => pathsBetween(map, i, to, turns - 1).map(p => [from, ...p]));
}
/** Every row of finished waves from one swing, 0 up to `most` of them, that can have the next wave running (or be complete) now. */
export function pathsFrom(map, from, most) {
  const out = [], walk = path => { if (map.open(path.at(-1))) out.push(path); if (path.length <= most) for (const i of map.next(path.at(-1))) walk([...path, i]); };
  walk([from]);
  return out;
}

/** Where a new count could start when the card gives no start: the turning points price has not gone back past, each with the biggest finished move into it.
 *  Biggest first. [[from, start], ...] */
export function newStarts(map, most) {
  const into = map.swings.map(() => []);
  map.swings.forEach((s, i) => map.next(i).forEach(j => { if (map.open(j)) into[j].push(i); }));
  const far = (i, j) => size(map.swings[i], map.swings[j]);
  return into.flatMap((l, j) => { const i = l.sort((a, b) => far(b, j) - far(a, j)).slice(0, 3).find(x => insideOf(map, x, j).length); return i === undefined ? [] : [[i, j]]; }).sort((a, b) => far(...b) - far(...a)).slice(0, most);
}

const guideOf = (wave, type) => (wave === "B" ? GUIDES[`${type}_B`] : wave === "C" ? GUIDES[`${type === "FLAT" ? "REGULAR_FLAT" : type}_C`] : {X2: GUIDES.X, Z: GUIDES.Y}[wave] ?? (/^[c-e]$/.test(wave) ? GUIDES.TRIANGLE_LEG : GUIDES[wave])) ?? null;
const CLOSE = 0.02; // 0.49 counts as 0.5
const off = (ratio, [low, high]) => (ratio < low - CLOSE ? Math.log(low / ratio) : ratio > high + CLOSE ? Math.log(ratio / high) : 0);
const RARE = {RUNNING_FLAT: 2, "W-X-Y-X-Z": 2, "a-b-c-d-e": 1};

/** The finished patterns that fit between two swings, easiest first: what may be inside that wave. Remembered per map. */
export function insideOf(map, i, j) {
  map.inside ??= new Map();
  const key = `${i}-${j}`;
  if (!map.inside.has(key)) map.inside.set(key, ["A-B-C", "W-X-Y", "1-5"].flatMap(pattern => pathsBetween(map, i, j, PATTERNS[pattern].length - 1)
    .filter(path => !map.sound || map.sound(pattern, path)).map(path => ({pattern, path, score: shapeScore(map, pattern, path)}))).sort((a, b) => a.score - b.score));
  return map.inside.get(key);
}
/** A wave has a bigger move against it than the waves beside it: then a bigger turn was left out of the count. */
function shapeScore(map, pattern, path) {
  let s = RARE[pattern] ?? 0;
  for (let k = 1; k < path.length; k++) {
    const beside = [path[k - 2], path[k + 1]].map((p, n) => (p === undefined ? Infinity : n ? size(map.swings[path[k]], map.swings[p]) : size(map.swings[p], map.swings[path[k - 1]])));
    if (map.pullback(path[k - 1], path[k]) > Math.min(...beside)) s += 2;
  }
  return s;
}
/** How well one row of waves fits the guides. Low = closer. {score, notes: [text]}. This only orders his list and never refuses anything. */
export function guideFit(map, {pattern, type, path}) {
  const names = PATTERNS[pattern], notes = [], at = n => map.swings[path[n]];
  let score = shapeScore(map, pattern, path) + (RARE[type] ?? 0);
  for (let k = 1; k < path.length; k++) {
    const wave = names[k - 1], points = size(at(k - 1), at(k)), back = isPullback(wave), base = startsCorrection(wave) ? null : /^[c-e]$/.test(wave) ? (k > 2 ? k - 2 : null) : back ? k - 1 : names.indexOf(rulerWave(wave)) + 1;
    const g = guideOf(wave, type), ratio = base && k !== base ? points / size(at(base - 1), at(base)) : null;
    if (ratio !== null) {
      const far = g ? off(ratio, g.best) : 0;
      score += Math.min(2, 2 * far);
      notes.push(`${wave} is ${points.toFixed(2)} points, ${ratio.toFixed(2)} of ${names[base - 1]}${g ? (far ? `, outside its usual ${[...new Set(g.best)].join(" to ")}` : ", where it often ends") : ""}`);
    } else notes.push(`${wave} is ${points.toFixed(2)} points`);
    const need = wavesInside({pattern, correction: type, points: []}, wave), seen = insideOf(map, path[k - 1], path[k]), fives = seen.filter(x => x.pattern === "1-5"), threes = seen.filter(x => x.pattern !== "1-5");
    if (!seen.length) notes.push(`nothing to count inside ${wave}: no smaller swings of this size in it`);
    else {
      const best = seen[0], only = !fives.length || !threes.length;
      if (need && (best.pattern === "1-5" ? 5 : 3) !== need) score += only ? 1.5 : 0.5;
      notes.push(`inside ${wave}: ${only ? "only " : "most easily "}${best.pattern === "1-5" ? "five" : "three"} (${best.pattern} at ${best.path.slice(1, -1).map(i => map.swings[i].price.toFixed(2)).join(", ")})${need ? `, and it should hold ${need === 5 ? "five" : "three"}` : ""}`);
    }
  }
  const run = map.open(path.at(-1)), done = path.length > names.length, named = path.length > 1 ? size(at(path.length - 2), at(path.length - 1)) : null;
  if (!done && run?.pull) {
    // A pullback inside the running wave that is bigger than the last named pullback should have had a name of its own.
    const pullback = names.map((n, i) => (path[i + 1] !== undefined && isPullback(n) && !startsCorrection(n) ? size(at(i), at(i + 1)) : 0)).filter(Boolean).at(-1) ?? null;
    const against = pullback ?? (named === null ? run.went * 0.382 : named * 0.382);
    if (run.pull > against) { score += 3; notes.push(`the running wave already gave back ${run.pull.toFixed(2)} points inside it, bigger than the pullback it should be smaller than`); }
  }
  return {score: Math.round(score * 100) / 100, notes};
}
export const pointAt = (swing, contract) => ({price: swing.price, contract, at: azText(swing.t)});
export {fitsInside};
