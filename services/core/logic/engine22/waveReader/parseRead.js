// Engine 22 WAVE READER AI — checks every read before it is saved, shown or alerted. PURE.
//   * Fixed JSON (counts / fibRespect / waveEnds / emergency / agreeWithCode / changeMyMind / numbersUsed); bad enums = REJECTED.
//   * Never a trade call: buy / sell / long / short / GO / enter / exit wording = REJECTED.
//   * Numbers: every price must be in the facts or inside the picture price range (± margin), else flagged.
//     A "roll the fibs?" proposal may use ONLY the degree's published NEXT row: any other number drops the proposal (flag).
//   * Kinds for alerts: CONFLICT (disagrees with Engine 22's code count), EMERGENCY (code stand-down + an emergency read),
//     REACTION (a wave-end REACTION view on any degree).

import { extractJson, factPrices } from "../../engine3/chartReader/parseRead.js";
import { READ_FIELDS, COUNT_STATUS, FIB_RESULT, WAVE_END_VIEW, WHY_WRONG, RULE_CHECK, RULE_CHECK_KEYS, NOT_PUBLISHED } from "./prompt.js";

export { extractJson, factPrices };
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const arr = (x) => (Array.isArray(x) ? x : []);
const q = (x) => Math.round(x * 4) / 4;
// ---------- trade-call wording (Sentinel #761) ----------
// Text is normalized first so look-alike letters, zero-width characters or hyphens cannot hide a call: NFKC, strip format chars
// (\p{Cf}), Cyrillic / Greek confusables -> Latin, lower case, hyphens / punctuation -> spaces. Neutral Elliott / price phrases are
// removed before the test: "short-term", "shortest", "a short wave 4", "sellers in control", "selling pressure", "sell-off",
// "as long as X holds", "buyers stepped in".
const CONFUSABLE = { "а": "a", "в": "b", "е": "e", "ё": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c", "т": "t", "у": "y", "х": "x",
  "і": "i", "ї": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "ӏ": "l", "ο": "o", "α": "a", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ρ": "p",
  "τ": "t", "υ": "u", "χ": "x", "γ": "y", "β": "b", "ѡ": "w", "ɩ": "i", "ı": "i" };
export function normalizeWording(text) {
  let s = String(text ?? "").normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase();
  s = [...s].map((c) => CONFUSABLE[c] ?? c).join("");
  return s;
}
const words = (s) => s.replace(/[^a-z0-9.\s]|\.(?!\d)/g, " ").replace(/\s+/g, " ").trim();
const NEUTRAL = [/\bshort term\b/g, /\bshortterm\b/g, /\bsell offs?\b/g, /\bselling pressure\b/g, /\bas long as\b/g, /\ba short (wave|leg|pullback|bounce|w\d|\d)\b/g,
  /\bsellers?\b/g, /\bbuyers?\b/g];
const CALLS = [
  /\b(buy|sell|buys|sells)\b/,
  /\b(go long|go short|you should|get out|place an order|stop loss|take profit|buy the dip|buy in)\b/,
  /\b(enter|take|exit|open|initiate|put on|add to|cover|reduce|trim|close)( (a|an|the|your|some|my|our))? (long|longs|short|shorts|position|positions|trade|trades)\b/,
  /\b(long|short) (entry|entries|position|positions|trade|trades|setup|setups|signal|idea)\b/,
  /\bshort the \w+/, /\blongs? (add|adds|target|targets)\b/, /\bshorts? (add|adds|target|targets)\b/,
  /\b(short|long) (it|this|that|them|here|now|es|mes|into|above|below|at)\b/,
  /\b(longs|shorts) (should|could|can|may|might|must|need|needs|want|wants|add|adds|take|get|go|look|stay|hold|keep)\b/,
  /\b(shorting|shorted|longing)\b/,
  /\b(buying|selling) (here|now|it|this|that|above|below|at|the (dip|rip|bounce|rally|break|breakout|breakdown|top|bottom))\b/,
  /\b(consider|should|could|would|might|may|must|look to|looking to|time to|ok to|good (time|place|spot) to|want to|plan to|start|keep) (buying|selling|shorting|longing|going (long|short)|to (buy|sell|short|go long|go short))\b/,
  /\b(a|an|the|new|add|adding|add a|add to) (long|short) (above|below|at|from|here|now|into|on)\b/,
  /\b(go|get|stay|went|getting|going|remain) (long|short)\b/,
  /\b(enter|exit|go) (now|here|in|out|at|above|below|on)\b/,
];
// Bare imperative "enter" / "exit" / "go" at the start of a sentence (any case), and the upper-case signal word GO anywhere.
const IMPERATIVE = /(^|[.!?;:\n•\-–—]\s*|\bthen\s+)(enter|exit|go)\b(?!\s+(to|up|down|through|higher|lower|back|beyond|below|above\s+\d))/;
export function isTradeCallWording(text) {
  const raw = normalizeWording(text);
  if (/\bGO\b/.test(String(text ?? "").normalize("NFKC").replace(/\p{Cf}/gu, "")) || IMPERATIVE.test(raw)) return true;
  // Two views: hyphens / punctuation as spaces ("sell-off" -> "sell off"), and joined inside a word ("b-u-y" -> "buy").
  const joined = raw.replace(/([a-z])[-_·‐‑–—.]+(?=[a-z])/g, "$1").replace(/\bsell ?offs?\b|\bselloffs?\b/g, " ");
  return [words(raw), words(joined)].some((v) => {
    let w = v;
    for (const re of NEUTRAL) w = w.replace(re, " ");
    return CALLS.some((re) => re.test(w));
  });
}

/** All prose of a read (strings only) for the wording check. */
function proseOf(read) {
  const out = [];
  const walk = (v) => { if (typeof v === "string") out.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => { if (k !== "numbersUsed") walk(x); }); };
  walk(read);
  return out.join(" \n ");
}
/** All numbers inside a value (numbers and price-looking strings). */
function numbersIn(v) {
  const out = [];
  const walk = (x) => { if (fin(x)) out.push(x); else if (typeof x === "string") out.push(...factPrices(x)); else if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") Object.values(x).forEach(walk); };
  walk(v);
  return out;
}

/**
 * @param {string} text  the model's reply
 * @param {object} p
 * @param {string} p.factsText         the facts that were sent
 * @param {number[]} [p.pictureNumbers] prices actually drawn on the pictures: labelled lines / levels (overlay, zones, Engine 18) and the
 *                                      high / low extremes of the visible bars. Axis tick labels do not count.
 * @param {object} [p.nextRows]        { degree: [prices] } published NEXT rows
 * @param {boolean} [p.emergencyFacts] the facts said EMERGENCY (code stand-down / gate not OK)
 */
export function checkWaveRead(text, { factsText = "", pictureNumbers = [], nextRows = {}, emergencyFacts = false } = {}) {
  const read = extractJson(text);
  if (!read || typeof read !== "object" || Array.isArray(read)) return { ok: false, status: "REJECTED", reasons: ["NOT_JSON"], read: null, kinds: [], unsupportedNumbers: [] };
  const reasons = [], flags = [];
  for (const f of READ_FIELDS) if (!(f in read)) reasons.push(`MISSING_${f}`);
  if (!Array.isArray(read.counts) || read.counts.some((c) => !COUNT_STATUS.includes(c?.status))) reasons.push("BAD_COUNTS");
  if (!Array.isArray(read.fibRespect) || read.fibRespect.some((f) => !FIB_RESULT.includes(f?.result))) reasons.push("BAD_FIB_RESPECT");
  if (!Array.isArray(read.waveEnds) || read.waveEnds.some((w) => !WAVE_END_VIEW.includes(w?.view))) reasons.push("BAD_WAVE_ENDS");
  if (typeof read.agreeWithCode !== "boolean") reasons.push("BAD_AGREE");
  const em = read.emergency;
  if (em !== null && em !== undefined) {
    if (typeof em !== "object" || !WHY_WRONG.includes(em.whyWrong) || !Array.isArray(em.recounts) || em.recounts.length > 3
      || em.recounts.some((r) => !r || typeof r !== "object" || RULE_CHECK_KEYS.some((k) => !RULE_CHECK.includes(r.ruleChecks?.[k])))) reasons.push("BAD_EMERGENCY");
  } else if (emergencyFacts) flags.push("EMERGENCY_NOT_ANSWERED");
  const prose = proseOf(read);
  if (isTradeCallWording(prose)) reasons.push("TRADE_CALL_WORDING");
  const hardReject = reasons.length > 0;
  // numbers
  const facts = new Set(factPrices(factsText).map(q));
  const inFacts = (x) => facts.has(q(x));
  const drawn = new Set(arr(pictureNumbers).filter(fin).map(q));
  const onPicture = (x) => drawn.has(q(x));
  const used = [...new Set([...arr(read.numbersUsed).map(Number), ...numbersIn({ ...read, numbersUsed: undefined })])].filter(fin);
  const unsupported = used.filter((x) => x >= 1000 && !inFacts(x) && !onPicture(x));
  // Roll proposals: only the published NEXT row (exact).
  let out = read;
  if (!hardReject) {
    out = { ...read, waveEnds: arr(read.waveEnds).map((w) => {
      if (w?.rollProposal === null || w?.rollProposal === undefined) return w;
      // Sentinel #761: an object with only toWave / levels / question; toWave a string, question a string when present; levels a
      // NON-EMPTY list of numbers (never strings), every one exactly in the published NEXT row; no price in toWave / question outside
      // the NEXT row. Accepted levels are replaced by the exact published prices, de-duplicated. Anything else drops the proposal.
      const rp = w.rollProposal, row = arr(nextRows?.[w.degree]).filter(fin);
      const exact = new Map(row.map((x) => [q(x), x]));
      const shapeOk = rp && typeof rp === "object" && !Array.isArray(rp) && Object.keys(rp).every((k) => ["toWave", "levels", "question"].includes(k))
        && typeof rp.toWave === "string" && (rp.question === undefined || typeof rp.question === "string")
        && Array.isArray(rp.levels) && rp.levels.length > 0 && rp.levels.every(fin);
      const textPricesOk = shapeOk && [...factPrices(rp.toWave), ...factPrices(rp.question ?? "")].every((x) => exact.has(q(x)));
      const bad = !shapeOk || !exact.size || !textPricesOk || rp.levels.some((x) => !exact.has(q(x)));
      if (!bad) return { ...w, rollProposal: { ...rp, levels: [...new Set(rp.levels.map((x) => exact.get(q(x))))] } };
      flags.push(`ROLL_NOT_FROM_NEXT_ROW:${w.degree}`);
      return { ...w, rollProposal: null, rollProposalDropped: NOT_PUBLISHED };
    }) };
  }
  if (unsupported.length) flags.push("NUMBER_NOT_IN_FACTS_OR_PICTURE");
  const kinds = [];
  if (!hardReject) {
    if (out.agreeWithCode === false) kinds.push("CONFLICT");
    if (emergencyFacts && out.emergency && typeof out.emergency === "object") kinds.push("EMERGENCY");
    if (arr(out.waveEnds).some((w) => w?.view === "REACTION")) kinds.push("REACTION");
  }
  return {
    ok: !hardReject, status: hardReject ? "REJECTED" : flags.length ? "OK_WITH_FLAGS" : "OK",
    reasons: [...reasons, ...flags], unsupportedNumbers: unsupported, read: hardReject ? null : out, kinds,
    conflict: hardReject ? null : { conflict: out.agreeWithCode === false, why: out.agreeWithCode === false ? String(out.disagreeWhy ?? "") : "" },
  };
}
