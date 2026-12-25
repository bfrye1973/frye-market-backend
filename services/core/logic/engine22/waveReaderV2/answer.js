// Engine 22 Wave Reader V2: reads his answer. A bad form is refused whole, with every reason. Reused from the old reader: finding the JSON, reading
// prices out of text, and taking out a sentence that sounds like a trade. New: a price that is neither on his page nor on a picture refuses
// the answer when it is in a count or a line, and takes out the sentence when it is in his words.
import {extractJson, factPrices} from "../../engine3/chartReader/parseRead.js";
import {candleOf, MAX_IDEAS} from "../cards/countFile.js";
import {DEGREES, INTRADAY} from "../cards/waveNames.js";
import {redactRead, splitSentences} from "../waveReader/wording.js";
import {ANSWERS} from "./allowed.js";

export const NO_PRICE = "[removed: a price that is not on the page]";
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v), text = v => typeof v === "string", quarter = p => Number.isInteger(p * 4);
const BIGGER = DEGREES.filter(d => !INTRADAY.includes(d)), PRICE = 1000; // smaller numbers are sizes and shares, not prices
const FORM = {top: ["micro", "submicro", "take", "ideas", "bigger", "doubt", "changeMyMind", "note"], size: ["answer", "why", "end", "prove"], idea: ["name", "take", "prove", "kill", "why"], line: ["price", "side"], end: ["price", "at"], bigger: ["degree", "suggestion"],
  count: ["pattern", "direction", "points", "correction", "lastMove", "abcLookedFor"], move: ["from", "to", "inside", "finished"]};
const extra = (v, keys, where) => Object.keys(v).filter(k => !keys.includes(k)).map(k => `${where} has a field that is not on the form: ${k}`);

function lineProblems(l, where) {
  if (!isObj(l)) return [`${where} is missing`];
  return [...extra(l, FORM.line, where), ...(typeof l.price === "number" && quarter(l.price) ? [] : [`${where} has no price on a quarter point`]), ...(["ABOVE", "BELOW"].includes(l.side) ? [] : [`${where} must say ABOVE or BELOW`])];
}
const pointProblems = (p, where) => (isObj(p) && typeof p.price === "number" && quarter(p.price) && candleOf(p.at) !== null ? extra(p, FORM.end, where) : [`${where} needs a price and the start time of its candle ("YYYY-MM-DD HH:MM", Arizona)`]);
function countProblems(c, where) {
  if (!isObj(c)) return [`${where} is not a count`];
  if (!Array.isArray(c.points) || !c.points.length) return [`${where} has no points`];
  const m = c.lastMove, turns = m === undefined || m === null ? [] : !isObj(m) || !Array.isArray(m.inside) ? [`${where}: the last move needs from, to, inside and finished`] : [...extra(m, FORM.move, `${where}, last move`), ...[m.from, m.to, ...m.inside].flatMap(p => pointProblems(p, `${where}, last move`))];
  return [...extra(c, FORM.count, where), ...c.points.flatMap((p, i) => pointProblems(p, `${where}, point ${i + 1}`)), ...turns];
}
function takeProblems(take, where) {
  if (text(take)) return /^C\d+$/.test(take) ? [] : [`${where}: "${take.slice(0, 20)}" is not a number from the list`];
  if (!isObj(take)) return [`${where} must be a number from the list, or your own count`];
  const sizes = Object.keys(take).filter(d => take[d] !== null);
  return sizes.length ? sizes.flatMap(d => (INTRADAY.includes(d) ? countProblems(take[d], `${where}, ${d}`) : [`${where}: ${d} is not Micro or Submicro`])) : [`${where} holds no count`];
}
function formProblems(a) {
  const out = extra(a, FORM.top, "the answer");
  for (const d of INTRADAY) {
    const s = a[d];
    if (!isObj(s)) { out.push(`${d}: there is no answer for this wave size`); continue; }
    out.push(...extra(s, FORM.size, d));
    if (!Object.hasOwn(ANSWERS, s.answer ?? "")) out.push(`${d}: the answer must be one of ${Object.keys(ANSWERS).join(", ")}`);
    if (!text(s.why) || !s.why.trim()) out.push(`${d}: there is no reason`);
    if (s.answer === "END_POSSIBLE") out.push(...pointProblems(s.end, `${d}, the possible end`), ...lineProblems(s.prove, `${d}, the line that proves the end`));
  }
  if (a.take !== null && a.take !== undefined) out.push(...takeProblems(a.take, "take"));
  if (!Array.isArray(a.ideas)) out.push("ideas must be a list (it may be empty)");
  else {
    if (a.ideas.length > MAX_IDEAS) out.push(`${a.ideas.length} ideas, and ${MAX_IDEAS} is the most`);
    a.ideas.forEach((x, i) => {
      const where = `idea ${i + 1}`;
      if (!isObj(x)) { out.push(`${where} cannot be read`); return; }
      out.push(...extra(x, FORM.idea, where), ...(text(x.name) && x.name.trim() ? [] : [`${where} has no name`]), ...takeProblems(x.take, where));
      for (const k of ["prove", "kill"]) if (x[k] !== undefined && x[k] !== null) out.push(...lineProblems(x[k], `${where}, ${k} line`));
      if (!text(x.take)) for (const k of ["prove", "kill"]) if (!x[k]) out.push(`${where}: your own count needs a ${k} line`);
    });
  }
  if (!Array.isArray(a.bigger) || a.bigger.some(b => !isObj(b) || !BIGGER.includes(b.degree) || !text(b.suggestion))) out.push(`bigger must be a list of {degree, suggestion}, only for ${BIGGER.join(", ")}`);
  for (const k of ["doubt", "changeMyMind", "note"]) if (!text(a[k])) out.push(`${k} is not a text`);
  return out;
}
/** Every price in the counts and lines, not in his words. */
function structuredPrices(v, out = []) {
  if (Array.isArray(v)) v.forEach(x => structuredPrices(x, out));
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) if (k === "price" && typeof x === "number") out.push(x); else if (!text(x)) structuredPrices(x, out);
  return out;
}
const WORDS = ["why", "name", "suggestion", "doubt", "changeMyMind", "note"];
/** His words with every sentence taken out that holds a price nobody gave him. */
function cleanWords(v, ok, removed) {
  if (Array.isArray(v)) return v.map(x => cleanWords(x, ok, removed));
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, WORDS.includes(k) && text(x) ? splitSentences(x).map(s => (factPrices(s).every(p => p < PRICE || ok(p)) ? s.trim() : (removed.push(s.trim()), NO_PRICE))).join(" ") : cleanWords(x, ok, removed)]));
}

/** {ok: true, answer, flags} or {ok: false, reasons}. page = the text he was sent, pictures = the prices drawn on the pictures. */
export function readAnswer(reply, {page, pictures = []}) {
  const raw = extractJson(reply);
  if (!isObj(raw)) return {ok: false, reasons: [String(reply ?? "").trim() ? "the answer is not the JSON form" : "there was no answer"]};
  const bad = formProblems(raw);
  if (bad.length) return {ok: false, reasons: [...new Set(bad)]};
  const given = new Set([...factPrices(page), ...pictures]), made = structuredPrices(raw).filter(p => !given.has(p));
  if (made.length) return {ok: false, reasons: [`these prices are not on your page or pictures: ${[...new Set(made)].join(", ")}`]};
  const flags = [], removed = [], {read, removed: trades} = redactRead(raw), answer = cleanWords(read, p => given.has(p), removed);
  if (trades) flags.push("TRADE_WORDING_REMOVED");
  if (removed.length) flags.push("UNKNOWN_PRICE_REMOVED");
  return {ok: true, answer, flags};
}
