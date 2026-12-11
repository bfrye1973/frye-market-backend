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
// Trade-call words. "buyers" / "sellers" / "selling pressure" / "as long as" / "shortest" describe and are fine.
const FORBIDDEN_VERB = /\b(buy|sell)(?![\w-])/i; // "sell-off" / "buyers" describe
const FORBIDDEN_I = /\b(go long|go short|buy now|sell now|you should (buy|sell)|enter (a |the )?(long|short|trade|position)|take (a |the )?(long|short|trade|position)|exit (the )?(long|short|trade|position)|long (entry|position|trade|setup)|short (entry|position|trade|setup)|get out|close the (long|short|position)|place an order|stop loss|take profit)\b/i;
const FORBIDDEN_GO = /\bGO\b/; // case-sensitive: the trade signal word
// long / short / buying / selling used as a call or advice (Sentinel #761): "short it here", "shorting into 7300", "longs should add",
// "a long above 7300", "consider selling here". Neutral words stay allowed: "short-term", "shortest wave", "sellers in control",
// "selling pressure", "as long as 7112 holds", "a short wave 4".
const FORBIDDEN_CALLS = [
  /\b(short|long)\s+(it|this|that|them|here|now|the (market|move|rally|bounce|drop|break)|es|mes|into|above|below|at)\b/i,
  /\b(longs|shorts)\s+(should|could|can|may|might|must|need|needs|want|wants|add|adds|take|get|go|look|stay|hold|keep)\b/i,
  /\b(shorting|shorted|longing)\b/i,
  /\b(buying|selling)\s+(here|now|it|this|that|above|below|at|the (dip|rip|bounce|rally|break|breakout|breakdown|top|bottom))\b/i,
  /\b(consider|should|could|would|might|may|must|look(ing)? to|time to|ok to|good (time|place|spot) to|want to|plan to|start|keep)\s+(buying|selling|shorting|longing|going (long|short)|to (buy|sell|short|go long|go short))\b/i,
  /\b(a|an|the|new|add(ing)? (a|to)?)\s*(long|short)\s+(above|below|at|from|here|now|into|on|entry|position|trade|setup|signal|idea)\b/i,
  /\b(go|get|stay|went|getting|going)\s+(long|short)\b/i,
];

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
  if (FORBIDDEN_VERB.test(prose) || FORBIDDEN_I.test(prose) || FORBIDDEN_GO.test(prose) || FORBIDDEN_CALLS.some((re) => re.test(prose))) reasons.push("TRADE_CALL_WORDING");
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
      // Sentinel #761: an object with only toWave / levels / question; levels a NON-EMPTY list of numbers (never strings), every one
      // exactly in the published NEXT row. Anything else drops the proposal (so no "roll the fibs" alert text).
      const rp = w.rollProposal, allowed = new Set(arr(nextRows?.[w.degree]).filter(fin).map(q));
      const shapeOk = rp && typeof rp === "object" && !Array.isArray(rp) && Object.keys(rp).every((k) => ["toWave", "levels", "question"].includes(k))
        && Array.isArray(rp.levels) && rp.levels.length > 0 && rp.levels.every(fin);
      const bad = !shapeOk || !allowed.size || rp.levels.some((x) => !allowed.has(q(x)));
      if (!bad) return w;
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
