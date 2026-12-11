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
 * @param {number} [p.lo], [p.hi]      lowest / highest price on the pictures
 * @param {object} [p.nextRows]        { degree: [prices] } published NEXT rows
 * @param {boolean} [p.emergencyFacts] the facts said EMERGENCY (code stand-down / gate not OK)
 */
export function checkWaveRead(text, { factsText = "", lo = null, hi = null, nextRows = {}, emergencyFacts = false, margin = 15 } = {}) {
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
  if (FORBIDDEN_VERB.test(prose) || FORBIDDEN_I.test(prose) || FORBIDDEN_GO.test(prose)) reasons.push("TRADE_CALL_WORDING");
  const hardReject = reasons.length > 0;
  // numbers
  const facts = new Set(factPrices(factsText).map(q));
  const inFacts = (x) => facts.has(q(x));
  const onPicture = (x) => fin(lo) && fin(hi) && x >= lo - margin && x <= hi + margin;
  const used = [...new Set([...arr(read.numbersUsed).map(Number), ...numbersIn({ ...read, numbersUsed: undefined })])].filter(fin);
  const unsupported = used.filter((x) => x >= 1000 && !inFacts(x) && !onPicture(x));
  // Roll proposals: only the published NEXT row (exact).
  let out = read;
  if (!hardReject) {
    out = { ...read, waveEnds: arr(read.waveEnds).map((w) => {
      if (!w?.rollProposal) return w;
      const allowed = new Set(arr(nextRows?.[w.degree]).map(q));
      const lv = arr(w.rollProposal.levels);
      const bad = !allowed.size || lv.some((x) => !fin(Number(x)) || !allowed.has(q(Number(x))));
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
