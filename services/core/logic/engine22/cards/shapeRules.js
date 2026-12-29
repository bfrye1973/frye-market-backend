// Engine 22 wave cards: the shapes of corrections and what each shape asks, one table. Source: ENGINE22_WAVE_RULES_ONE_PAGE sections 1, 2
// and 4 (Brian, 12/23 10:22: "Go. Add those to group 1.").
//
// Two kinds of rule, and they never mix:
//   a LINE   says how far a wave may go. It is checked while the wave runs, and only a 10-minute close past it counts.
//   an END   says what a wave must have done when it is over. It is only asked of a finished wave, never of one that is still running.
// A bot count that breaks one of these is refused. Brian's own count is warned and stays: his word wins. (The older breaks in waveRules.js,
// wave 2, wave 3, wave 4, a zigzag B and 1.618 x A, are breaks for everyone.)
// Section 4, where waves often end, is only a mark on a box. It never breaks or refuses anything.
import {DEGREES, DEGREE_NAMES, PATTERNS, money, signOf, standsAlone, waveText} from "./waveNames.js";

export const FLAT_B_LEAST = 0.9; // a finished flat B came back at least this much of A
const FLAT_LEGS = Object.freeze({A: 3, B: 3, C: 5});
/** The types an A-B-C can have. inside = how many smaller waves each leg holds. FLAT = a flat whose kind is not said yet: while B runs
 *  nobody can know it. Where B ended says regular or not, and where C ends says the rest. */
export const CORRECTIONS = Object.freeze({
  ZIGZAG: {label: "zigzag", inside: Object.freeze({A: 5, B: 3, C: 5}), cPasses: true},
  FLAT: {label: "flat", inside: FLAT_LEGS, flat: true},
  REGULAR_FLAT: {label: "regular flat", inside: FLAT_LEGS, flat: true, cPasses: true},
  EXPANDING_FLAT: {label: "expanding flat", inside: FLAT_LEGS, flat: true, bPasses: true, cPasses: true},
  RUNNING_FLAT: {label: "running flat", inside: FLAT_LEGS, flat: true, bPasses: true, cPasses: false},
});
export const PATTERN_LABELS = Object.freeze({"1-5": "five waves", "A-B-C": "a-b-c", "W-X-Y": "double three (W-X-Y)", "W-X-Y-X-Z": "triple three (W-X-Y-X-Z)", "a-b-c-d-e": "triangle (a-b-c-d-e)"});
export const TRIANGLE = "a-b-c-d-e", TRIANGLE_PLACES = Object.freeze(["4", "B", "X", "X2", "Y"]);
/** Section 4: how much of the measured move a wave often ends at. Only what the page gives; wave 5 and the other waves have no mark. */
const OFTEN_ENDS = Object.freeze({"2": [0.5, 0.618], "3": [1.618, 2], "4": [0.236, 0.382], C: [1, 1.236]}), ZIGZAG_B_ENDS = [0.5, 0.618];

const typeOf = c => (c.pattern === "A-B-C" ? CORRECTIONS[c.correction] ?? null : null);
export const shapeLabel = c => typeOf(c)?.label ?? PATTERN_LABELS[c.pattern];
export const oftenEndsAt = (count, wave, ratio) => {
  const r = count.diagonal ? null : wave === "B" ? (count.correction === "ZIGZAG" ? ZIGZAG_B_ENDS : null) : OFTEN_ENDS[wave];
  return Boolean(r && ratio >= r[0] && ratio <= r[1]);
};

// ---- how many smaller waves are inside a wave ----
/** 5, 3, or null when it cannot be said: the type of the A-B-C is not named, or it is a wedge at the start (there the count is only a guide). */
export function wavesInside(count, wave) {
  if (count.pattern === "1-5") {
    if (wave === "2" || wave === "4") return 3;
    if (!count.diagonal) return 5;
    return ["5", "C"].includes(count.parent?.wave) ? 3 : null; // a wedge: 3-3-3-3-3 at the end
  }
  if (count.pattern === "A-B-C") return typeOf(count)?.inside[wave] ?? (wave === "B" ? 3 : null);
  return PATTERNS[count.pattern]?.includes(wave) ? 3 : null;
}
/** Can this smaller pattern be the inside of that wave? */
export function fitsInside(count, wave, pattern) {
  return rightNumberInside(count, wave, pattern) && !notInAThree(count, wave, pattern) && (pattern !== TRIANGLE || TRIANGLE_PLACES.includes(wave));
}
/** Chapter 3 (locked 12/25): no W-X-Y inside a W-X-Y, and in a triple three the triangle may be an X or the last part, never Y. */
const notInAThree = (count, wave, pattern) => count.pattern.startsWith("W-X-Y") && (pattern.startsWith("W-X-Y") || (pattern === TRIANGLE && count.pattern === "W-X-Y-X-Z" && wave === "Y"));
/** Three or five, that alone (a triangle in a wrong place is a finding of its own). */
export const rightNumberInside = (count, wave, pattern) => { const need = wavesInside(count, wave); return need === null || need === (pattern === "1-5" ? 5 : 3); };
export function insideWords(count, wave) {
  const need = wavesInside(count, wave), of = count.pattern === "A-B-C" && typeOf(count) ? ` in a ${typeOf(count).label}` : "";
  return need === null ? "a finished set of smaller waves" : `${need === 5 ? "five smaller waves (1-5)" : `three smaller waves (${["A-B-C", "W-X-Y", TRIANGLE].filter(p => fitsInside(count, wave, p)).map(p => (p === TRIANGLE ? "a triangle" : p)).join(", ").replace(/, ([^,]*)$/, " or $1")})`}${of}`;
}
/** The page this one replaces said: 1, 3 and 5 hold five, every other wave an a-b-c. Where both pages agree it stays a problem for everyone. */
export const oldPageAgrees = (count, wave) => wavesInside(count, wave) === (/^[135]$/.test(wave) ? 5 : 3) && ["1-5", "A-B-C"].includes(count.pattern);

// ---- how far a wave may go ----
const past = (price, line, dir) => (price - line) * dir > 0;
const size = w => (w?.to && w.from.price !== null && w.to.price !== null ? Math.abs(w.to.price - w.from.price) : null);
const BOOK_BROKEN = Object.freeze({X_LIMIT: "wave X went past the start of wave W", X2_LIMIT: "the second wave X went past the start of wave Y", REGULAR_B_LIMIT: "wave B went past the start of wave A, so it is not a regular flat"});
/** The words for a finished wave that closed past the book's line. */
export const bookBrokenWords = (l, {waves}) => BOOK_BROKEN[l.id] ?? `leg ${l.limited} is bigger than the leg before it, and in this triangle every leg is smaller${climbing(waves)}`;
/** Legs whose highs AND lows all go the same way are no triangle (Brian's chart, 12/23 11:37): a triangle squeezes in (leg c stays inside the end of
 *  a) or widens out (leg b passes the start of a). Only asked where a leg already closed past its line, so a wick never makes a triangle wrong. */
function climbing(legs) {
  if (legs.length < 3 || legs.some(l => l.from.price === null || l.to.price === null)) return "";
  const dir = signOf(legs[0].direction), ends = [legs[0].from, ...legs.map(l => l.to)].map(p => p.price), sides = [1, 0].map(k => ends.filter((_, i) => i % 2 === k));
  if (!sides.every(s => s.every((p, i) => i === 0 || past(p, s[i - 1], dir)))) return "";
  const [highs, lows] = (dir > 0 ? sides : [...sides].reverse()).map(s => s.map(money).join(", "));
  return `. The highs (${highs}) and the lows (${lows}) are all ${dir > 0 ? "climbing" : "falling"}, and a triangle squeezes in or widens out, so this is not a triangle. Check a double three (W-X-Y) first`;
}
/** The book's line for a wave, or null. `w` = the waves by name. Against the pattern a wave may not pass where the one before it began. */
export function bookLine(wave, w, {pattern, direction, correction}) {
  const line = (id, from, up, what) => (from ? {id, limited: wave, price: from.price, side: up ? "ABOVE" : "BELOW", what} : null), rising = direction === "UP";
  if (wave === "X") return line("X_LIMIT", w.W?.from, !rising, "the start of wave W");
  if (wave === "X2") return line("X2_LIMIT", w.Y?.from, !rising, "the start of wave Y");
  if (wave === "B" && correction === "REGULAR_FLAT") return line("REGULAR_B_LIMIT", w.A?.from, !rising, "the start of wave A (regular flat)");
  if (pattern !== TRIANGLE || !["c", "d", "e"].includes(wave)) return null;
  // A triangle that gets smaller: no leg may pass where the leg before it began. One that gets bigger has no such line. Which of the two it is
  // shows in the first legs: b shorter than a = getting smaller. b longer than a = still open until c is done.
  const a = size(w.a), b = size(w.b), c = size(w.c), before = {c: "b", d: "c", e: "d"}[wave];
  if (a === null || b === null || (b > a && (wave === "c" || c === null || c > b))) return null;
  return line(`TRIANGLE_${wave.toUpperCase()}_LIMIT`, w[before]?.from, wave === "d" ? !rising : rising, `the start of leg ${before} (each leg of this triangle is smaller)`);
}

// ---- what a finished wave must have done ----
/** [{wave, text, warnOnly?}] about finished waves, and about the place of a triangle (wave: null). */
export function endFindings(count, {waves}) {
  const w = Object.fromEntries(waves.map(x => [x.wave, x])), dir = signOf(count.direction), type = typeOf(count), out = [], add = (wave, text, o = {}) => out.push({wave, text, ...o});
  const a = size(w.A), b = size(w.B), label = type?.label;
  if (type && a && b !== null) {
    const back = b / a, passed = past(w.B.to.price, w.A.from.price, -dir);
    if (type.flat && back < FLAT_B_LEAST) add("B", `wave B came back ${(back * 100).toFixed(1)}% of wave A, and a ${label} needs at least 90%`);
    if (type.bPasses && !passed && back >= FLAT_B_LEAST) add("B", `wave B did not pass the start of wave A ${money(w.A.from.price)}, and in ${/^[aeiou]/.test(label) ? "an" : "a"} ${label} it does`);
    if (size(w.C) !== null) {
      const over = past(w.C.to.price, w.A.to.price, dir), end = `the end of wave A ${money(w.A.to.price)}`;
      if (!over && (type.cPasses || (type.cPasses === undefined && !passed))) add("C", `wave C did not pass ${end}, and in ${/^[aeiou]/.test(label) ? "an" : "a"} ${label} it does`);
      else if (!over && type.cPasses === undefined) add("C", `wave C did not pass ${end}. That is a running flat: rare, the last choice`, {warnOnly: true});
      if (over && type.cPasses === false) add("C", `wave C passed ${end}, and in a running flat it stops short of it`);
    }
  }
  if (size(w.W) !== null && size(w.Y) !== null && !past(w.Y.to.price, w.W.to.price, dir)) add("Y", `wave Y did not pass the end of wave W ${money(w.W.to.price)}, and in a ${count.pattern} it does`);
  if (count.pattern === TRIANGLE) {
    const l = ["a", "b", "c", "d", "e"].map(n => size(w[n]));
    if (l[0] !== null && l[1] > l[0] && l[2] > l[1]) for (const i of [3, 4]) // three legs, each bigger: so must the rest be
      if (l[i] !== null && l[i] <= l[i - 1]) add("abcde"[i], `leg ${"abcde"[i]} is not bigger than leg ${"abcde"[i - 1]}, and in a triangle that grows every leg is`);
    const p = count.parent;
    if (p && !standsAlone(count.degree, p.degree) && DEGREES.indexOf(count.degree) - DEGREES.indexOf(p.degree) === 1 && !TRIANGLE_PLACES.includes(p.wave)) add(null, `a triangle is only allowed in wave 4, B, X or Y, not in ${DEGREE_NAMES[p.degree]} ${waveText(p.wave)}`);
  }
  return out;
}

// ---- whose wave is it: is a book rule a refusal or only a warning? ----
/** Is the end of this wave (or the shape itself: null) Brian's own? Then a book rule only warns. */
export function isBrians(count, wave) {
  if (count.madeBy !== "bot") return true;
  if (!count.brianPart) return false;
  return wave === null || PATTERNS[count.pattern].indexOf(wave) + 1 < count.brianPart.points;
}
/** Was this the wave that ran when Brian gave the count? The bot may end it; where it ended is the bot's, that it is on this card is Brian's. */
export const startedByBrian = (count, wave) => Boolean(count.brianPart) && wave !== null && PATTERNS[count.pattern].indexOf(wave) + 1 === count.brianPart.points;
/** Did Brian himself name the type of this A-B-C (zigzag, flat)? When the bot takes his count further and names it, it is the bot's word. */
export const typeIsBrians = ({madeBy, brianPart}) => madeBy !== "bot" || Boolean(brianPart?.correction);
export const isFlatType = count => typeOf(count)?.flat === true;
