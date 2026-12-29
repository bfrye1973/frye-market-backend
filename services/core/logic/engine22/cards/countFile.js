// Engine 22 wave cards: the count file. Format, checks, and which count is in force for a wave size at a moment.
// One entry = one count. A recount is one new entry; no code changes.
//
// { id, degree, pattern: "1-5" | "A-B-C" | "W-X-Y" | "W-X-Y-X-Z" | "a-b-c-d-e", direction: "UP" | "DOWN" (of the first wave),
//   points: [{price, contract, at: "YYYY-MM-DD HH:MM" Arizona candle start}, ...]   first point = start of the first wave,
//     every later point = the end of the next wave; the wave after the last point is running. An old point that is not known is
//     {price: null, note}; a day without a time is "YYYY-MM-DD".
//   lastMove: {from: point, to: point, label, finished?: a pattern, inside?: [points]}   what wave A, W or a is measured on (needed
//     when it runs). inside = the turns within a finished move: 2 for an a-b-c, 4 for a 1-5,
//   correction (A-B-C only): "ZIGZAG" | "FLAT" (kind not known yet) | "REGULAR_FLAT" | "EXPANDING_FLAT" | "RUNNING_FLAT" | null,
//   diagonal: {...} | null, parent: {degree, wave} | null, possibleEnd: point | null,
//   broughtBackUtc: when Brian brought this count back after a break, brianSaidUtc: when he said how a count the bot now carries is read (both are
//     written by countStore.js, never sent),
//   ownLines: [{wave, price, contract, side}]   Brian's own line on a wave (ownLine.js), written by countStore.js from the `ownLine` he sends,
//   abcLookedFor: true | false, madeBy: "owner" | "bot", replaces: id and reason (bot only), words, saidAz (owner), publishFromUtc }
// A size with no count: { id, degree, blank: true, madeBy, words, publishFromUtc }.
import {CANDLE_MS} from "./candles.js";
import {DEGREES, DEGREE_NAMES, INTRADAY, PATTERNS, startsCorrection, waveText} from "./waveNames.js";
import {validateRolls} from "./priceFrame.js";
import {CORRECTIONS} from "./shapeRules.js";

export const COUNT_FILE_SCHEMA = "engine22.waveCounts.v1";
export const MAX_IDEAS = 3;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const text = v => typeof v === "string" && v.trim().length > 0;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;
export const utcMs = s => { if (typeof s !== "string" || !UTC.test(s)) return null; const n = Date.parse(s); return Number.isFinite(n) ? n : null; };
/** "2026-12-22 16:10" (Arizona, no clock change) -> {ms, exact}; a day alone -> its start, exact false. Impossible dates -> null. */
export function azTime(at) {
  const m = /^(\d{4}-\d{2}-\d{2})(?: (\d{2}):(\d{2}))?$/.exec(typeof at === "string" ? at : "");
  if (!m) return null;
  const day = Date.parse(`${m[1]}T00:00:00Z`);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== m[1]) return null;
  if (m[2] === undefined) return {ms: day + 7 * 3600000, exact: false};
  if (+m[2] > 23 || +m[3] > 59) return null;
  return {ms: day + (7 + +m[2]) * 3600000 + +m[3] * 60000, exact: true};
}
/** Candles must start after this to come after a point: a day without a time ends that day. null = no time on file. */
export const afterMsOf = at => { const t = azTime(at); return t ? (t.exact ? t.ms : t.ms + 24 * 3600000 - 1) : null; };
/** The start of the 10-minute candle a point is in, or null when it has no exact time. This is THE time of a point: the check of its price and the
 *  record of breaks both use it, so 08:30 and 08:35 can never be one candle to the one and two counts to the other. */
export const candleOf = at => { const t = azTime(at); return t?.exact ? Math.floor(t.ms / CANDLE_MS) * CANDLE_MS : null; };
export const azText = ms => new Date(ms - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ");

/** File-level checks. Anything here makes every card a problem: we cannot tell which card the bad entry was meant for. */
export function validateFile(doc) {
  if (!isObj(doc)) return ["the count file is missing or unreadable"];
  const e = [];
  if (doc.schema !== COUNT_FILE_SCHEMA) e.push("the count file has the wrong format name");
  e.push(...validateRolls(doc.rolls));
  const r = doc.priceRange;
  if (!isObj(r) || !(r.min > 0) || !(r.max > r.min)) e.push("the allowed price range is missing");
  if (!Array.isArray(doc.counts) || !doc.counts.length) e.push("the count file has no counts");
  if (doc.ideas !== undefined && !Array.isArray(doc.ideas)) e.push("the ideas list is unreadable");
  const seen = new Set();
  for (const c of Array.isArray(doc.counts) ? doc.counts : []) {
    if (!isObj(c) || !DEGREES.includes(c.degree)) { e.push(`count ${c?.id ?? "without an id"} does not name one of the six wave sizes`); continue; }
    if (text(c.id)) { if (seen.has(c.id)) e.push(`count id ${c.id} is used twice`); seen.add(c.id); }
  }
  return e;
}

const problem = (rule, what, detail = null) => ({rule, text: `Problem: ${what}`, ...(detail ? {detail} : {})});
function pointProblem(p, name, doc, publishMs, {mayBeUnknown, needsTime}) {
  if (!isObj(p)) return problem(9, `${name} is missing`);
  if (p.price === null) return mayBeUnknown ? null : problem(9, `${name} price is missing`);
  if (typeof p.price !== "number" || !Number.isFinite(p.price) || p.price < doc.priceRange.min || p.price > doc.priceRange.max) return problem(9, `${name} price is wrong`, `${p.price}`);
  if (!Number.isInteger(p.price * 4)) return problem(9, `${name} price is not on a quarter point`, `${p.price}`);
  const contracts = new Set(doc.rolls.flatMap(r => [r.from, r.to]));
  if (!contracts.has(p.contract)) return problem(9, `${name} does not say a known contract`, `${p.contract}`);
  const at = azTime(p.at);
  if (p.at !== null && p.at !== undefined && !at) return problem(9, `${name} time is wrong`, `${p.at}`);
  if (needsTime && !at?.exact) return problem(9, `${name} time is missing`);
  if (at && at.ms > publishMs) return problem(9, `${name} is dated after the count was published`, `${p.at}`);
  return null;
}
/** Brian's own lines: each on a wave this count has, by him. */
function ownLinesProblem(c, names, doc) {
  if (c.ownLines === undefined) return null;
  if (!Array.isArray(c.ownLines) || (c.madeBy === "bot" && !c.brianPart)) return problem(8, "only Brian can give a wave a line of his own");
  for (const l of c.ownLines) {
    const i = names.indexOf(l?.wave);
    if (i < 0 || i >= c.points.length || c.ownLines.filter(x => x?.wave === l.wave).length > 1) return problem(9, "Brian's own line is not on a wave of this count", `${l?.wave}`);
    if (!["ABOVE", "BELOW"].includes(l.side)) return problem(9, "Brian's own line does not say ABOVE or BELOW", `${l.side}`);
    const bad = pointProblem({price: l.price, contract: l.contract}, "Brian's own line,", doc, Infinity, {});
    if (bad) return bad;
  }
  return null;
}
/** Shape checks for one count. Returns the first problem, or null. Wave rules are in waveRules.js and shapeRules.js. */
export function countProblem(c, doc) {
  const publishMs = utcMs(c.publishFromUtc);
  if (!text(c.id)) return problem(9, "this count has no id");
  if (publishMs === null) return problem(9, "this count has no publish time");
  if (c.madeBy !== "owner" && c.madeBy !== "bot") return problem(8, "this count does not say who made it");
  if (c.madeBy === "owner" && !text(c.words)) return problem(8, "this count does not carry Brian's words");
  if (c.madeBy === "bot" && !text(c.reason)) return problem(8, "this bot count does not say why it was made");
  if (["broughtBackUtc", "brianSaidUtc"].some(k => c[k] !== undefined && (utcMs(c[k]) === null || utcMs(c[k]) > publishMs || (c.madeBy === "bot" && !c.brianPart)))) return problem(8, "the mark that Brian brought this count back is wrong");
  if (c.blank === true) return null;
  const names = Object.hasOwn(PATTERNS, c.pattern) ? PATTERNS[c.pattern] : null;
  if (!names) return problem(2, `the pattern is not ${Object.keys(PATTERNS).join(", ").replace(/, ([^,]*)$/, " or $1")}`, `${c.pattern}`);
  if (c.direction !== "UP" && c.direction !== "DOWN") return problem(2, "the direction is not up or down", `${c.direction}`);
  if (!Array.isArray(c.points) || !c.points.length || c.points.length > names.length + 1) return problem(2, "the count has the wrong number of points");
  const last = c.points.length - 1;
  for (let i = 0; i <= last; i++) {
    const name = i === 0 ? `${waveText(names[0])} start` : waveText(names[i - 1]);
    const bad = pointProblem(c.points[i], name, doc, publishMs, {mayBeUnknown: i !== last && i !== last - 1, needsTime: i === last});
    if (bad) return bad;
  }
  if (c.lastMove !== undefined && c.lastMove !== null) for (const [k, n] of [["from", "start"], ["to", "end"]]) {
    const bad = pointProblem(c.lastMove?.[k], `the ${n} of the move wave A is measured on`, doc, publishMs, {});
    if (bad) return bad;
  }
  if (c.lastMove && !text(c.lastMove.label)) return problem(4, "the move wave A is measured on has no name");
  if (c.lastMove?.inside !== undefined && c.lastMove?.inside !== null) {
    const need = Object.hasOwn(PATTERNS, c.lastMove.finished ?? "") ? PATTERNS[c.lastMove.finished].length - 1 : null;
    if (!Array.isArray(c.lastMove.inside) || c.lastMove.inside.length !== need) return problem(12, "the last move does not have the right number of turns inside");
    for (const [i, p] of c.lastMove.inside.entries()) { const bad = pointProblem(p, `turn ${i + 1} inside the last move`, doc, publishMs, {}); if (bad) return bad; }
  }
  for (const m of c.shown ?? []) {
    // The smaller waves inside a finished Micro wave, written on the Micro count itself: a bot count that starts late has no Submicro count for each of them.
    const need = Object.hasOwn(PATTERNS, m?.finished ?? "") ? PATTERNS[m.finished].length - 1 : null;
    if (c.degree !== "micro" || !Array.isArray(m?.inside) || m.inside.length !== need) return problem(12, "the smaller waves shown inside a wave cannot be read");
    for (const p of [m.from, ...m.inside, m.to]) { const bad = pointProblem(p, "a turn of the smaller waves", doc, publishMs, {}); if (bad) return bad; }
  }
  if (startsCorrection(names[last]) && !c.lastMove) return problem(4, `${waveText(names[last])} has no finished move to measure`);
  if (c.correction !== undefined && c.correction !== null) {
    if (!Object.hasOwn(CORRECTIONS, c.correction)) return problem(2, "the correction type is unknown", `${c.correction}`);
    if (c.pattern !== "A-B-C") return problem(2, `${c.correction} is a type of A-B-C, and this count is ${c.pattern}`);
  }
  const own = ownLinesProblem(c, names, doc);
  if (own) return own;
  if (c.possibleEnd) { const bad = pointProblem(c.possibleEnd, "the possible end", doc, publishMs, {}); if (bad) return bad; }
  const p = c.parent;
  if (p !== null && p !== undefined && (!isObj(p) || !DEGREES.includes(p.degree) || !Object.values(PATTERNS).flat().includes(p.wave)
    || DEGREES.indexOf(p.degree) >= DEGREES.indexOf(c.degree))) return problem(17, "the bigger wave it belongs to is wrong");
  return null;
}

/** Which count is in force for one wave size at time t. Newest publish time wins. Brian's word wins: a bot count must name the count it
 *  replaces, and is refused when Brian entered another one in between, or when the wave size is not one the bot runs. */
export function countInForce(doc, degree, t) {
  const mine = doc.counts.filter(c => c.degree === degree);
  const noTime = mine.find(c => utcMs(c.publishFromUtc) === null);
  if (noTime) return {count: noTime, problem: problem(9, "a count has no publish time", noTime.id ?? null), refused: []};
  const due = mine.filter(c => utcMs(c.publishFromUtc) <= t)
    .sort((a, b) => utcMs(a.publishFromUtc) - utcMs(b.publishFromUtc) || (a.madeBy === "bot" ? -1 : 0) - (b.madeBy === "bot" ? -1 : 0));
  let count = null;
  const refused = [];
  for (const c of due) {
    if (c.madeBy === "bot") {
      const why = !INTRADAY.includes(degree) ? `only Brian counts ${DEGREE_NAMES[degree]}` : (c.replaces ?? null) !== (count?.id ?? null) ? "it does not replace the count in force" : null;
      if (why) { refused.push({id: c.id ?? null, reason: why}); continue; }
    }
    if (count && c.madeBy === count.madeBy && utcMs(c.publishFromUtc) === utcMs(count.publishFromUtc))
      return {count: c, problem: problem(9, "two counts start at the same time", `${count.id}, ${c.id}`), refused};
    count = c;
  }
  return {count, problem: count ? countProblem(count, doc) : null, refused};
}
