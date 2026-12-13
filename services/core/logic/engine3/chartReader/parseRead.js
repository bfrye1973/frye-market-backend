// Engine 3 CHART READER — checks every read before it is saved or shown. Pure.
//   * JSON with the five answers, control one of BUYERS / SELLERS / NEGOTIATED / UNCLEAR.
//   * Never a trade call: any buy / sell / long / short / GO / enter / exit wording makes the read REJECTED.
//   * Numbers: every price it used must be in the facts or inside the price range on the pictures (± a margin),
//     otherwise it is flagged as a possibly invented number.
//   * CONFLICT: its control vs the code reader's midline holder.

import { CONTROL_VALUES, READ_FIELDS } from "./prompt.js";

const fin = (x) => typeof x === "number" && Number.isFinite(x);
// Trade-call words. "buyers" / "sellers" are fine (they describe who is in control); "buy" / "sell" as orders are not.
const FORBIDDEN = /\b(go long|go short|buy now|sell now|you should (buy|sell)|enter (a |the )?(long|short|trade)|take (a |the )?(long|short|trade)|exit (the )?(long|short|trade|position)|get out|close the (long|short|position)|\bGO\b signal|place an order|stop loss at)\b/i;

/** Pull the first JSON object out of the model's text. */
export function extractJson(text) {
  const s = String(text || "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

/** All numbers that look like ES prices (4 digits, optional decimals) in the facts. */
export function factPrices(text) {
  return [...String(text || "").replace(/,/g, "").matchAll(/\b(\d{4}(?:\.\d{1,2})?)\b/g)].map((m) => Number(m[1]));
}

/**
 * @param {string} text           the model's reply
 * @param {object} p
 * @param {string} p.factsText    the text that was sent (facts)
 * @param {number} p.lo, p.hi     lowest / highest price on the pictures
 * @param {string|null} p.codeHolder  BUYERS / SELLERS / null (code reader midline holder)
 */
export function checkRead(text, { factsText = "", lo = null, hi = null, codeHolder = null } = {}) {
  const read = extractJson(text);
  if (!read || typeof read !== "object") return { ok: false, status: "REJECTED", reasons: ["NOT_JSON"], read: null };
  const reasons = [];
  for (const f of READ_FIELDS) if (!(f in read)) reasons.push(`MISSING_${f}`);
  if (!CONTROL_VALUES.includes(read.control)) reasons.push("BAD_CONTROL");
  const prose = ["controlWhy", "lastHour", "bigPicture", "disagreeWhy", "changeMyMind", "watchNext"].map((k) => String(read[k] ?? "")).join(" \n ");
  if (FORBIDDEN.test(prose)) reasons.push("TRADE_CALL_WORDING");
  if (/\bchop/i.test(prose)) reasons.push("USED_CHOP");
  // numbers check
  const facts = new Set(factPrices(factsText).map((x) => Math.round(x * 4) / 4));
  const used = [...new Set([...(Array.isArray(read.numbersUsed) ? read.numbersUsed : []).map(Number), ...factPrices(prose)])].filter(fin);
  const margin = 15;
  const unsupported = used.filter((x) => x >= 1000 && !facts.has(Math.round(x * 4) / 4) && !(fin(lo) && fin(hi) && x >= lo - margin && x <= hi + margin));
  const hardReject = reasons.some((r) => r === "NOT_JSON" || r === "BAD_CONTROL" || r === "TRADE_CALL_WORDING" || r.startsWith("MISSING_"));
  const conflict = codeHolder && ["BUYERS", "SELLERS"].includes(read.control) && read.control !== codeHolder
    ? { conflict: true, ai: read.control, code: codeHolder }
    : read.agreeWithCode === false ? { conflict: true, ai: read.control, code: codeHolder ?? "NOBODY" } : { conflict: false, ai: read.control, code: codeHolder ?? "NOBODY" };
  return {
    ok: !hardReject, status: hardReject ? "REJECTED" : unsupported.length ? "OK_WITH_FLAGS" : "OK",
    reasons: [...reasons, ...(unsupported.length ? ["NUMBER_NOT_IN_FACTS_OR_PICTURE"] : [])], unsupportedNumbers: unsupported,
    read: hardReject ? null : read, conflict,
  };
}
