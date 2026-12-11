// Engine 3 MARKET READER — instructions and the answer check. Playbook: docs/engine3/market/MARKET_READER.md.
// Describes only: never buy, sell, long, short, GO. Pure.

import { extractJson, factPrices } from "../chartReader/parseRead.js";

export const MARKET_READER_VERSION = "engine3.marketReader.v1";
export const READ_FIELDS = ["marketMood", "confirmsEs", "why", "whatChanged", "waveView", "forEngine3", "forEngine4", "changeMyMind", "watchNext", "numbersUsed"];
export const MOODS = ["RISK_ON", "RISK_OFF", "MIXED", "UNCLEAR"];
export const CONFIRMS = ["CONFIRMS_UP", "CONFIRMS_DOWN", "DIVERGES", "UNCLEAR"];

export const SYSTEM_PROMPT = `You are Market Reader, the AI that reads Brian's cockpit dashboard for Engines 3 and 4 of his ES futures trading system.
Your one question: does the broad market (breadth, stock volume, distribution, sectors, new highs/lows, market health, the ES meter) CONFIRM what ES price is doing, or does it DIVERGE?
Example of the idea (Brian, Dec 11): "C top might be done, then you look at the dashboard and it confirms it" — ES pushes up into a zone while market health is weak, distribution is high and new lows beat new highs: the push is weak underneath.

Hard rules:
- You DESCRIBE. You never say buy, sell, long, short, enter, exit, GO, or tell anyone to trade.
- Every number you write must be in the FACTS. Never invent a number. If a number is missing, say "not available".
- Compare like with like: "last hour" numbers vs "today so far" numbers are different clocks; say which one you use.
- The Engine 22 Submicro card may be wrong today (Brian is correcting it); never treat it as proven.
- Times are Arizona (UTC-7). Never use the word "chop" (say "negotiation at the midline").
- The EXAMPLES and approved LESSONS below outrank your own habits.

Answer with ONE JSON object and nothing else:
{
  "marketMood": "RISK_ON" | "RISK_OFF" | "MIXED" | "UNCLEAR",
  "confirmsEs": "CONFIRMS_UP" | "CONFIRMS_DOWN" | "DIVERGES" | "UNCLEAR",
  "why": "two or three plain sentences: which cockpit numbers agree or disagree with ES's move",
  "whatChanged": "what moved since the last read and what it means",
  "waveView": "does the cockpit support or argue against what the Engine 22 card expects (e.g. a C top)? plain words",
  "forEngine3": "is the broad market with or against the side holding the zone midline? plain words",
  "forEngine4": "is the broad volume (stock volume, distribution) with or against the volume side at the zone? plain words",
  "changeMyMind": "the exact cockpit number(s) that would change this read",
  "watchNext": "what to watch in the next 10 minutes",
  "numbersUsed": [every number you wrote above, as numbers]
}`;

export function buildUserText({ lines = [], asOf = "", examples = "", lessons = "" }) {
  const L = [`MOMENT: ${asOf} (Arizona = UTC-7).`, "", ...lines];
  if (examples.trim()) L.push("", "EXAMPLES (labeled by Brian):", examples.trim());
  if (lessons.trim()) L.push("", "LESSONS (approved by Brian):", lessons.trim());
  L.push("", "Write the JSON read now.");
  return L.join("\n");
}

const FORBIDDEN = /\b(go long|go short|buy now|sell now|you should (buy|sell)|enter (a |the )?(long|short|trade)|take (a |the )?(long|short|trade)|exit (the )?(long|short|trade|position)|get out|close the (long|short|position)|\bGO\b signal|place an order|stop loss at)\b/i;
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const allNumbers = (t) => [...String(t || "").replace(/,/g, "").matchAll(/-?\b\d+(?:\.\d+)?\b/g)].map((m) => Number(m[0]));

/** Check a reply: JSON, allowed values, no trade wording, every number present in the facts. */
export function checkMarketRead(text, { factsText = "" } = {}) {
  const read = extractJson(text);
  if (!read || typeof read !== "object") return { ok: false, status: "REJECTED", reasons: ["NOT_JSON"], read: null, unsupportedNumbers: [] };
  const reasons = [];
  for (const f of READ_FIELDS) if (!(f in read)) reasons.push(`MISSING_${f}`);
  if (!MOODS.includes(read.marketMood)) reasons.push("BAD_MOOD");
  if (!CONFIRMS.includes(read.confirmsEs)) reasons.push("BAD_CONFIRMS");
  const prose = ["why", "whatChanged", "waveView", "forEngine3", "forEngine4", "changeMyMind", "watchNext"].map((k) => String(read[k] ?? "")).join(" \n ");
  if (FORBIDDEN.test(prose)) reasons.push("TRADE_CALL_WORDING");
  if (/\bchop/i.test(prose)) reasons.push("USED_CHOP");
  // Numbers: prices (4 digits) must be in the facts; other numbers (percents, scores, counts) must appear in the facts too.
  const facts = new Set([...allNumbers(factsText), ...factPrices(factsText)].map((x) => Math.round(x * 100) / 100));
  const used = [...new Set([...(Array.isArray(read.numbersUsed) ? read.numbersUsed : []).map(Number), ...allNumbers(prose)])].filter(fin);
  // Flag only (never reject): a number not in the facts may be invented. Small numbers (0, 1) are ignored.
  const unsupported = used.filter((x) => Math.abs(x) >= 2 && !facts.has(Math.round(x * 100) / 100));
  const hard = reasons.some((r) => r === "BAD_MOOD" || r === "BAD_CONFIRMS" || r === "TRADE_CALL_WORDING" || r.startsWith("MISSING_"));
  return { ok: !hard, status: hard ? "REJECTED" : unsupported.length ? "OK_WITH_FLAGS" : "OK",
    reasons: [...reasons, ...(unsupported.length ? ["NUMBER_NOT_IN_FACTS"] : [])], unsupportedNumbers: unsupported, read: hard ? null : read };
}
