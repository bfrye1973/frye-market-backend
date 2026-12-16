// Engine 29 CHART READER AI — checks every read before it is saved or shown (issue #914). Pure.
//   * One JSON object with trend / range / move / lastHour / agreeWithCards / changeMyMind / numbersUsed, values from the lists.
//   * No trade words: buy / sell / long / short / GO / enter / exit as a call makes the read REJECTED (buyers / sellers are fine).
//   * Numbers: Engine 3's number-checker approach (reused: extractJson / factPrices) — a price must be in the facts or inside the
//     price range drawn on the pictures (± a margin), else it is flagged (OK_WITH_FLAGS), never silently kept.

import { extractJson, factPrices } from "../../engine3/chartReader/parseRead.js";
import { TREND_VALUES, MOVE_VALUES, AGREE_VALUES, AGREE_CARDS, READ_FIELDS } from "./prompt.js";

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const q4 = (x) => Math.round(x * 4) / 4;
export const ROUND_NUMBER_READS = Object.freeze(["HOLDING_ABOVE", "HOLDING_BELOW", "TESTING", "REJECTED", "BROKE_THROUGH"]);
export const PICTURE_MARGIN_PTS = 15; // same margin as Engine 3's Chart Reader

// Descriptive uses that contain a trade word but are not a call.
const ALLOWED = /\b(short[ -]covering|short[ -]term|long[ -]term|long (upper |lower )?wicks?|long (red|green) (candle|bar)s?|as long as|how long|no longer|longer|shortly)\b/gi;
// Trade calls. "buyers" / "sellers" / "buying" / "selling" describe; these do not.
const TRADE_WORDS = /\b(buy|sell|buys|sells|longs?|shorts?|stop[ -]loss|take profit)\b|\bGO\b/i;

/** True when the prose contains trade wording (after the allowed descriptive phrases are removed). */
export function hasTradeWords(prose) {
  return TRADE_WORDS.test(String(prose || "").replace(ALLOWED, " "));
}

const prose = (read) => [
  read?.lastHour, read?.changeMyMind,
  ...AGREE_CARDS.map((k) => read?.agreeWithCards?.[k]?.why),
].map((s) => String(s ?? "")).join(" \n ");

/**
 * @param {string} text        the model's reply
 * @param {object} p
 * @param {string} p.factsText the facts that were sent (without the examples / lessons)
 * @param {number[]} p.pictureNumbers prices drawn on the pictures (labelled lines + visible bar extremes)
 */
export function checkEngine29Read(text, { factsText = "", pictureNumbers = [] } = {}) {
  const read = extractJson(text);
  if (!read || typeof read !== "object" || Array.isArray(read)) return { ok: false, status: "REJECTED", reasons: ["NOT_JSON"], read: null, unsupportedNumbers: [] };
  const hard = [], soft = [];
  for (const f of READ_FIELDS) if (!(f in read)) hard.push(`MISSING_${f}`);
  if (!TREND_VALUES.includes(read.trend)) hard.push("BAD_TREND");
  if (!MOVE_VALUES.includes(read.move)) hard.push("BAD_MOVE");
  if (read.range !== null && read.range !== undefined) {
    const r = read.range;
    if (typeof r !== "object" || !fin(r.high) || !fin(r.low) || !(r.high > r.low)) hard.push("BAD_RANGE");
  } else if (read.trend === "RANGING") soft.push("RANGING_WITHOUT_BOX");
  for (const k of AGREE_CARDS) {
    const a = read.agreeWithCards?.[k];
    if (!a || !AGREE_VALUES.includes(a.agree)) hard.push(`BAD_AGREE_${k}`);
  }
  if (typeof read.lastHour !== "string" || !read.lastHour.trim()) hard.push("EMPTY_lastHour");
  // Optional (owner Dec 16 2026): roundNumber { level: a 100 multiple, read }. A bad value is dropped and flagged, never fatal.
  if (read.roundNumber !== null && read.roundNumber !== undefined) {
    const rn = read.roundNumber;
    const okRn = rn && typeof rn === "object" && fin(rn.level) && rn.level % 100 === 0 && ROUND_NUMBER_READS.includes(rn.read);
    if (!okRn) { soft.push("BAD_ROUND_NUMBER"); read.roundNumber = null; }
  }
  const cmm = String(read.changeMyMind ?? "");
  if (!factPrices(cmm).length && !/\b\d{1,2}:\d{2}\b/.test(cmm)) soft.push("CHANGE_MY_MIND_NOT_EXACT");
  if (hasTradeWords(prose(read))) hard.push("TRADE_CALL_WORDING");

  // Numbers (Engine 3's approach): facts first, then the price range drawn on the pictures.
  const facts = new Set(factPrices(factsText).map(q4));
  const drawn = (Array.isArray(pictureNumbers) ? pictureNumbers : []).filter(fin);
  const lo = drawn.length ? Math.min(...drawn) : null, hi = drawn.length ? Math.max(...drawn) : null;
  const rangeNums = read.range && typeof read.range === "object" ? [read.range.high, read.range.low] : [];
  if (read.roundNumber && fin(read.roundNumber.level)) facts.add(q4(read.roundNumber.level)); // a 100 level is always a fact
  const used = [...new Set([...(Array.isArray(read.numbersUsed) ? read.numbersUsed : []), ...rangeNums].map(Number).concat(factPrices(prose(read))))].filter(fin);
  const unsupported = used.filter((x) => x >= 1000 && !facts.has(q4(x)) && !(fin(lo) && fin(hi) && x >= lo - PICTURE_MARGIN_PTS && x <= hi + PICTURE_MARGIN_PTS));
  if (unsupported.length) soft.push("NUMBER_NOT_IN_FACTS_OR_PICTURE");

  const ok = hard.length === 0;
  return {
    ok, status: !ok ? "REJECTED" : soft.length ? "OK_WITH_FLAGS" : "OK",
    reasons: [...hard, ...soft], unsupportedNumbers: unsupported, read: ok ? read : null,
  };
}
