// Engine 22 WAVE READER AI — checks every read before it is saved, shown or alerted. PURE.
//   * Fixed JSON (counts / fibRespect / waveEnds / emergency / agreeWithCode / changeMyMind / numbersUsed); bad enums = REJECTED.
//   * Never a trade call: a trade-call sentence is replaced by "[removed: trade wording]" and the read flagged TRADE_WORDING (never
//     rejected for wording; the phone text never uses AI free text, see alerts.js).
//   * Numbers: every price must be in the facts or inside the picture price range (± margin), else flagged.
//     A "roll the fibs?" proposal may use ONLY the degree's published NEXT row: any other number drops the proposal (flag).
//   * Kinds for alerts: CONFLICT (disagrees with Engine 22's code count), EMERGENCY (code stand-down + an emergency read),
//     REACTION (a wave-end REACTION view on any degree).

import { extractJson, factPrices } from "../../engine3/chartReader/parseRead.js";
import { READ_FIELDS, COUNT_STATUS, FIB_RESULT, WAVE_END_VIEW, WHY_WRONG, RULE_CHECK, RULE_CHECK_KEYS, NOT_PUBLISHED, normalizeDegree } from "./prompt.js";

export { extractJson, factPrices };
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const arr = (x) => (Array.isArray(x) ? x : []);
const q = (x) => Math.round(x * 4) / 4;
// Trade-call wording: redact the sentence, never reject the read (wording.js, Sentinel #761 round 3).
export { isTradeCallWording, isTradeCallSentence, redactRead, REDACTED } from "./wording.js";
import { redactRead } from "./wording.js";

// Roll proposal text (toWave / question): at most 80 characters; no numerals or number words except the published NEXT prices and one
// wave label ("wave 3", "W3", "(iii)", "C"). Rejects "seventy-four hundred", "7.4k", "7300", "1.618".
const NUMBER_WORDS = /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|grand|half|quarter)\b/i;
const ROLL_LABEL = /\b(wave|w)\s*\(?([1-5]|i{1,3}|iv|v|[a-e])\)?(?![\w.])|\((?:[1-5]|i{1,3}|iv|v|[a-e])\)/gi;
const rollLabels = (txt) => (String(txt).normalize("NFKC").replace(/\b\d{4}(?:\.\d{1,2})?\b/g, " ").match(ROLL_LABEL) || []).length; // toWave + question together: at most one
function rollTextOk(txt, exact) {
  if (typeof txt !== "string" || txt.length > 80) return false;
  let rest = txt.normalize("NFKC");
  for (const m of rest.matchAll(/\b\d{4}(?:\.\d{1,2})?\b/g)) if (!exact.has(q(Number(m[0])))) return false;
  rest = rest.replace(/\b\d{4}(?:\.\d{1,2})?\b/g, " ");
  const LABEL = /\b(wave|w)\s*\(?([1-5]|i{1,3}|iv|v|[a-e])\)?(?![\w.])|\((?:[1-5]|i{1,3}|iv|v|[a-e])\)/gi;
  if ((rest.match(LABEL) || []).length > 1) return false; // at most one wave label
  rest = rest.replace(LABEL, " ");
  return !/\d/.test(rest) && !NUMBER_WORDS.test(rest);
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
  let read = extractJson(text);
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
  const hardReject = reasons.length > 0;
  if (!hardReject) {
    // Degree whitelist: rows whose degree is not one of the seven ladder degrees are dropped; kept rows carry the normalized name.
    let unknown = 0;
    for (const k of ["counts", "fibRespect", "waveEnds"]) {
      read = { ...read, [k]: read[k].flatMap((row) => { const d = normalizeDegree(row?.degree); if (!d) { unknown += 1; return []; } return [{ ...row, degree: d }]; }) };
    }
    if (unknown) flags.push("UNKNOWN_DEGREE");
  }
  if (!hardReject) {
    const red = redactRead(read);
    if (red.removed) { flags.push("TRADE_WORDING"); read = red.read; }
  }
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
      const textPricesOk = shapeOk && [rp.toWave, rp.question ?? ""].every((txt) => rollTextOk(txt, exact)) && rollLabels(`${rp.toWave} ${rp.question ?? ""}`) <= 1;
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
