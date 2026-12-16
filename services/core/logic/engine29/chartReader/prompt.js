// Engine 29 CHART READER AI — the instructions and the facts text sent with Engine 3's pictures (issue #914). Pure.
// Engine 29's own read of what ES price is doing right now: trend, range box, the move's phase, the last hour, and whether
// the picture agrees with Engine 29's own cards. Describes only: never buy / sell / long / short / GO, never a vote.
// Knowledge: docs/engine29/chart/EXAMPLES.md (owner-labeled) and LESSONS.md (owner-approved), kept by the Engine 29 Chart Coach.

import { trimDoc } from "../../engine3/chartReader/prompt.js";
import { ROUND_NUMBER_STEP, ROUND_NUMBER_NEAR_PTS, nearestRoundNumber } from "../v2/roundNumber.js";

export { trimDoc };
export const ENGINE29_CHART_READER_VERSION = "engine29.chartReader.v1";

export const TREND_VALUES = Object.freeze(["TRENDING_UP", "TRENDING_DOWN", "RANGING", "UNCLEAR"]);
export const MOVE_VALUES = Object.freeze(["FRESH", "RUNNING", "TIRING", "FADING", "NONE"]);
export const AGREE_VALUES = Object.freeze(["YES", "NO"]);
export const AGREE_CARDS = Object.freeze(["activeMove", "live10m", "oneHour"]);
export const READ_FIELDS = Object.freeze(["trend", "range", "move", "lastHour", "agreeWithCards", "changeMyMind", "numbersUsed"]);

export const SYSTEM_PROMPT = `You are the Engine 29 Chart Reader, the AI that reads what ES futures price is doing RIGHT NOW for intraday trading, for Engine 29 of Brian's system.
Engine 29's cards are code: ES Active Move (the 30m move: UP / DOWN / NONE, start, best, points), Live 10m Read (finished 10m candles), 1H Bigger Picture (big 1h swings: buyers / sellers / mixed), Squeeze (5m) and Levels & Traps (5m).
Your job: look at the pictures first, then check the cards against what you see. The cards are often slow to notice a sideways box. Say so when they are wrong.

Hard rules:
- You DESCRIBE. Never write the words buy, sell, long, short, GO, enter, exit, or tell anyone to trade. Say "buyers" / "sellers" / "price" instead.
- Every number you write must come from the FACTS text or be clearly readable on a picture. If you cannot read it, say so. Never invent a number.
- Candles are named by their START time, Arizona time (UTC-7), like Brian's TradingView chart ("the 09:40 10m candle").
- Faint candles are still forming; never treat them as closed. Only finished candles count.
- RANGING = price has been moving sideways inside a box (touched both the top and the bottom) — give the box high, low and since when. A wiggle inside a box is not a trend, even if a card still shows a move.
- Move phase: FRESH = just started / just broke out; RUNNING = still making new bests; TIRING = no new best for a while, smaller candles, overlapping; FADING = gave back more than half of the move; NONE = no move.
- ROUND NUMBERS (Brian, Dec 16 2026): the 100-point levels (6,900, 7,000, 7,100, 7,200 ...) are hard levels. Price tends to hang around them and they are hard to break. When the ROUND NUMBER fact says price is near one, be alert: say in lastHour that price is near that level and whether it is HOLDING above, HOLDING below, TESTING it (back and forth), REJECTED from it, or BROKE THROUGH it (a finished candle closed clearly through and stayed), and fill "roundNumber".
- REPEATED REJECTIONS + LIQUIDITY (Brian, Dec 16 2026): use the Liquidity line and Rejections facts. When price keeps getting turned back at the same level, say it plainly with the count and the level, e.g. "price is around 7000 trying to break, but rejected hard near 7005 on the last 6 candles; the 7000 ceiling line is defended, swept 7x". Name the nearest liquidity line above and below price and whether it is holding, under test or broken. Call them ceiling / floor (resistance / support) lines — the pictures label them SELL / BUY, but never write those words.
- The owner-labeled EXAMPLES and approved LESSONS below outrank your own habits.

Answer with ONE JSON object and nothing else:
{
  "trend": "TRENDING_UP" | "TRENDING_DOWN" | "RANGING" | "UNCLEAR",
  "range": { "high": number, "low": number, "since": "HH:MM AZ" } or null,
  "move": "FRESH" | "RUNNING" | "TIRING" | "FADING" | "NONE",
  "lastHour": "what price actually did in the last hour, plain words",
  "agreeWithCards": {
    "activeMove": { "agree": "YES" | "NO", "why": "one sentence" },
    "live10m":    { "agree": "YES" | "NO", "why": "one sentence" },
    "oneHour":    { "agree": "YES" | "NO", "why": "one sentence" }
  },
  "roundNumber": { "level": number, "read": "HOLDING_ABOVE" | "HOLDING_BELOW" | "TESTING" | "REJECTED" | "BROKE_THROUGH" } or null (null when price is not near a 100 level),
  "changeMyMind": "the exact price or candle close that would change this read",
  "numbersUsed": [every price you wrote above, as numbers]
}`;

const azHm = (iso) => {
  const ms = Date.parse(String(iso ?? ""));
  return Number.isFinite(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) : null;
};
const v = (x) => (x === null || x === undefined || x === "" ? "n/a" : String(x));

/** Plain fact lines from chartReaderFacts() (facts.js). Every price in these lines is a fact for the number check. */
export function factLines(f) {
  const L = [];
  const fr = f?.freshness;
  L.push(`Engine 29 cards built at ${v(azHm(fr?.builtAtUtc))} AZ (${v(fr?.status)}${fr?.reason ? `, ${fr.reason}` : ""}).`);
  const am = f?.activeMove || {};
  if (am.value === "UP" || am.value === "DOWN") {
    L.push(`ES Active Move card: ${am.value} — start ${v(am.startPrice)} (${v(azHm(am.startTimeUtc))} AZ), best ${v(am.bestPrice)} (${v(azHm(am.bestTimeUtc))} AZ), points start→best ${v(am.pointsStartToBest)}, start→latest ${v(am.pointsStartToLatest)}${am.phase ? `, phase ${am.phase}` : ""}.`);
  } else L.push(`ES Active Move card: ${v(am.value)}${am.reason ? ` (${am.reason})` : ""}.`);
  const l10 = f?.live10m || {};
  L.push(`Live 10m Read card: ${v(l10.cardState ?? l10.value)}${l10.direction ? ` ${l10.direction}` : ""}${l10.relationToMove ? ` (${l10.relationToMove} the move)` : ""}, last finished 10m candle ${v(azHm(l10.candleStartUtc))} AZ${l10.reason ? ` (${l10.reason})` : ""}.`);
  const h1 = f?.oneHour || {};
  L.push(`1H Bigger Picture card: ${v(h1.value)}${h1.basis ? ` (${h1.basis})` : ""}${h1.summary ? ` — ${h1.summary}` : ""}${h1.reason ? ` (${h1.reason})` : ""}.`);
  if (h1.swings) L.push(`1H big swings: last high ${v(h1.swings.lastHigh)}, prior high ${v(h1.swings.priorHigh)}, last low ${v(h1.swings.lastLow)}, prior low ${v(h1.swings.priorLow)}.`);
  const sq = f?.squeeze || {};
  L.push(`Squeeze card (5m): ${v(sq.cardState ?? sq.value)}${sq.direction ? ` ${sq.direction}` : ""}${sq.reason ? ` (${sq.reason})` : ""}.`);
  const traps = Array.isArray(f?.traps) ? f.traps : [];
  if (traps.length) for (const t of traps) L.push(`Trap (5m): ${t.type} at ${v(t.level)}, 5m candle ${v(azHm(t.barTime))} AZ closed ${v(t.close)}${t.state ? `, ${t.state}` : ""}.`);
  else L.push("Traps (5m): none in the last 2 hours.");
  const r = f?.range;
  if (r) L.push(`Range detector (code): ${v(r.state)}${Number.isFinite(r.high) && Number.isFinite(r.low) ? ` box ${r.low}–${r.high}` : ""}${r.since ? ` since ${v(azHm(r.since) ?? r.since)} AZ` : ""}.`);
  else L.push("Range detector (code): not available yet.");
  // #919: Engine 25 v2 10m stock read (evidence only).
  const st = f?.stocks;
  if (st?.status === "AVAILABLE") {
    const turn = st.sectorTurn ? `; vs the prior 10m: ${v(st.sectorTurn.improved)} sectors better, ${v(st.sectorTurn.worsened)} worse` : "";
    L.push(`Stocks (Engine 25 v2, 10m candle ${v(azHm(st.candleStartUtc))} AZ): ${v(st.side)} — ${v(st.breadthPct)}% of stocks up, ${v(st.upVolumePct)}% up-volume, ${v(st.strongSectors)} of ${v(st.knownSectors)} sectors strong, ${v(st.weakSectors)} weak${turn}${st.text ? ` (${st.text})` : ""}.`);
  } else if (st) L.push(`Stocks (Engine 25 v2, 10m): not available${st.reason ? ` (${st.reason})` : ""}.`);
  // Owner Dec 16: direct Engine 18 liquidity lines near price + rejection counts by level.
  const liq = Array.isArray(f?.liquidity) ? f.liquidity : [];
  const SIDE = { SELL: "ceiling (resistance) line", BUY: "floor (support) line" };
  if (liq.length) for (const q of liq) L.push(`Liquidity line (Engine 18): ${SIDE[q.side] ?? "line"} at ${v(q.price)} — ${v(q.state)}${q.vote ? `, ${q.vote}` : ""}${q.swept !== null ? `, swept ${q.swept}x` : ""}${q.pokes ? ` (+${q.pokes} pokes)` : ""}${q.alsoZoneEdge ? ", also a zone edge" : ""}.`);
  else L.push("Liquidity lines (Engine 18): none within 30 pts of price.");
  const rej = Array.isArray(f?.rejections) ? f.rejections : [];
  if (rej.length) for (const g of rej) L.push(`Rejections (5m, last 2 hours): ${g.side === "RESISTANCE" ? "turned down at" : g.side === "SUPPORT" ? "turned up at" : "at"} ${g.low === g.high ? v(g.level) : `${v(g.low)}–${v(g.high)}`} ${v(g.count)} time${g.count === 1 ? "" : "s"}, last on the ${v(azHm(g.lastBarTime))} AZ 5m candle.`);
  else L.push("Rejections (5m, last 2 hours): none.");
  return L;
}

/** The text that goes with the pictures. */
// Owner Dec 16 2026: 100-point levels are hard levels; the AI is told when price is near one.
// One rule with the ES Active Move NEGOTIATING box (#931): v2/roundNumber.js.
export { ROUND_NUMBER_STEP, ROUND_NUMBER_NEAR_PTS };
export function roundNumberFact(price) {
  const near = nearestRoundNumber(price);
  if (!near) return null;
  const { level, dist } = near;
  const where = dist === 0 ? "at" : dist > 0 ? `${dist} pts above` : `${-dist} pts below`;
  return { level, dist, text: `ROUND NUMBER: ES price is ${where} the round number ${level} (a hard 100-point level; price tends to hang around it). Be alert: is it holding, testing, rejected or breaking through?` };
}

export function buildUserText({ asOfIso, price, lines = [], examples = "", lessons = "" }) {
  const L = [];
  L.push(`MOMENT: 10m close ${v(azHm(asOfIso))} AZ (${v(asOfIso)}; Arizona = UTC-7). ES price ${v(price)}.`);
  const rn = roundNumberFact(price);
  if (rn) L.push(rn.text);
  L.push("", "PICTURES (Engine 3's, in this order): 1) ES 5m, last 2 hours. 2) ES 10m, ~1.5 days. 3) ES 1h, last 5 days.");
  L.push("", "FACTS — ENGINE 29 CARDS (exact, finished candles only):", ...lines.map((s) => `- ${s}`));
  if (String(examples).trim()) L.push("", "EXAMPLES (labeled by Brian):", String(examples).trim());
  if (String(lessons).trim()) L.push("", "LESSONS (approved by Brian):", String(lessons).trim());
  L.push("", "Write the JSON read now.");
  return L.join("\n");
}
