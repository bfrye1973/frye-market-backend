// Engine 22 wave cards: the card for a count that passed its checks.
import {closedPast} from "./lines.js";
import {DEGREES, DEGREE_NAMES, flip, isPullback, money, nextWave, standsAlone, waveText} from "./waveNames.js";
import {FLAT_B_LIMIT} from "./waveRules.js";
import {oftenEndsAt, shapeLabel} from "./shapeRules.js";
import {isTooBig, tooBigWords} from "./smallMoves.js";
import {zoneMatch} from "./zones.js";

/** The limits of the bigger waves this wave is part of, as long as each of them is the wave running now. A Submicro c inside Micro B cannot
 *  go where Micro B may not go. Minute and bigger limit no small card. get(degree) = {count, analysis} of a bigger wave whose count is good, or null. */
export function biggerLimits(count, get) {
  const out = [];
  for (let c = count, i = 0; c?.parent && !standsAlone(c.degree, c.parent.degree) && i < DEGREES.length; i++) {
    const up = get(c.parent.degree), run = up?.analysis?.shape.running;
    if (!run || run.wave !== c.parent.wave) break;
    const l = up.analysis.lines.limit;
    if (l) out.push({...l, what: `${l.what}, the limit of ${DEGREE_NAMES[c.parent.degree]} wave ${run.wave}`});
    c = up.count;
  }
  return out;
}
/** The boxes with their marks. A box past a line this wave, or the bigger wave it is part of, may not close past stays visible, marked
 *  "not allowed". */
function levelsOf(a, rec, zones, wave, above, count) {
  const own = a.lines.limit;
  return a.boxes.map(b => {
    const t = rec.touches[String(b.ratio)] ?? null, limit = own && closedPast(b.price, own) ? own : above.find(l => closedPast(b.price, l)) ?? null, notAllowed = Boolean(limit);
    return {ratio: b.ratio, price: b.price, touched: Boolean(t), touch: t, isLimit: Boolean(own && b.price === own.price),
      showOnly: notAllowed || (isPullback(wave) && b.ratio === 1), notAllowed, ...(notAllowed ? {notAllowedBecause: `past ${limit.what}`} : {}),
      oftenEnds: !notAllowed && oftenEndsAt(count, wave, b.ratio), zone: notAllowed || !zones ? null : zoneMatch(b.price, zones), linesUpWith: []};
  });
}
export const away = (price, now) => (Number.isFinite(now) ? Math.abs(price - now) : null);
/** The end someone named as possible, and whether price went past it since. */
function possibleEndOf({possibleEnd: end, shape: {running}}, furthest) {
  if (!end) return null;
  const further = running && furthest && end.price !== null && (running.direction === "UP" ? furthest.price > end.price : furthest.price < end.price);
  return {price: end.price, ms: end.ms, passed: Boolean(further)};
}

/** A running Y is never judged by where it must end; the card only says what is still missing. */
const yNotThereYet = (W, {direction}, furthest) => (W.to.price === null || (furthest && closedPast(furthest.price, {side: direction === "UP" ? "ABOVE" : "BELOW", price: W.to.price})) ? []
  : [`Wave Y must pass the end of wave W ${money(W.to.price)} before it is done. It is not there yet.`]);
/** The card for a count that passed its checks. */
export function countCard({degree, count, analysis: a, state, zones, now, contract, above = []}) {
  const {running, waves, done} = a.shape, last = waves.at(-1) ?? null, wave = running ?? last;
  const levels = done ? [] : levelsOf(a, state.rec, zones, running.wave, above, count), open = levels.find(l => !l.touched && !l.notAllowed) ?? null;
  const flat = state.flatOnly ?? null, wrong = flat?.open ? flat.line : a.lines.wrongIf, line = l => ({price: l.price, side: l.side, what: l.what, pointsAway: away(l.price, now)});
  const next = nextWave(count.pattern, wave.wave), notSaid = count.pattern === "A-B-C" && !count.correction && a.legsInA === null;
  const type = a.legsInA === 5 ? "ZIGZAG" : count.correction ?? null, look = []; // five smaller waves inside A make it a zigzag, whatever it was called
  if (running && (running.wave === "2" || running.wave === "4")) look.push(`Wave ${running.wave} is running: look for A-B-C.`);
  if (running?.wave === "B" && notSaid && !a.shape.own.B) look.push(`Zigzag or flat is not said: wave B may go as far as a flat, ${FLAT_B_LIMIT} x wave A.`);
  else if (notSaid && waves.length > 1) look.push("Zigzag or flat is not said, so where wave C must end is not checked.");
  if (a.legsInA === 5 && count.correction !== "ZIGZAG" && !a.shape.own.B) look.push("Wave A has five smaller waves, so this is a zigzag: wave B may not close past the start of wave A.");
  if (running?.wave === "Y") look.push(...yNotThereYet(waves[0], running, state.rec.furthest));
  if (done && last.wave === "5") look.push("Five waves are done: look for A-B-C.");
  if (running?.wave === "1" && count.abcLookedFor !== true) look.push("Look for A-B-C first. Is this really wave 1?");
  const far = running && state.rec.furthest ? Math.abs(state.rec.furthest.price - running.from.price) : 0; // how far the running wave went so far
  const grown = isTooBig(degree, far) ? [`It has grown too big for this card: ${tooBigWords(degree, waveText(running.wave), far)}.`] : [];
  const given = [[wrong, flat?.open && flat.line.own ? {name: flat.insideName, wave: flat.innerWave} : null], [a.lines.limit, null]].filter(([l]) => l?.own);
  return {
    degree, status: done ? "DONE" : "RUNNING", wave: wave.wave, direction: wave.direction, start: wave.from, end: done ? last.to : null,
    pattern: count.pattern, correction: type, shape: shapeLabel({...count, correction: type}), waves, running, ruler: a.ruler, levels,
    nextBox: open ? {ratio: open.ratio, price: open.price, pointsAway: away(open.price, now)} : null,
    allBoxesTouched: levels.length > 0 && !open, wrongIf: line(wrong), limit: a.lines.limit ? line(a.lines.limit) : null, bookLimit: a.lines.warnLine ? line(a.lines.warnLine) : null,
    ownLines: given.map(([l, from]) => ({price: l.price, side: l.side, normal: l.own.normal, from})), runningPoints: running ? far : null,
    flatOnly: flat && {own: Boolean(flat.line?.own), ...flat, start: line(flat.start), line: flat.line && line(flat.line)}, threeOrFive: state.threeOrFive ?? null, brokeBefore: state.brokeBefore ?? null, flatNotSeen: a.flatNotSeen === true,
    furthest: state.rec.furthest, checkedSince: state.checked,
    expectedNext: next ? {wave: next, direction: flip(wave.direction)} : null, possibleEnd: possibleEndOf(a, state.rec.furthest),
    lookFor: look, warnings: [...grown, ...state.warnings], notChecked: [...a.lines.notRun, ...a.bookNotes], contract,
  };
}
