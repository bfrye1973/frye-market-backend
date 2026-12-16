// Engine 29 CHART READER AI — Engine 29's own facts for one 10m close, from its published finished-bar cards (issue #914). Pure.
// Reuses the Engine 4 feed's block readers (buildEngine29ForEngine4Latest): same freshness, staleness and candle rules.
// No lookahead: every block whose candle closes after the picture's 10m close (asOfMs) is UNKNOWN; traps after it are dropped.
// Range detector (#913): optional. Read from `vnext.range`, else `cards.activeMove.range`, else `cards.liveTenMinute.range`;
// null until #913 lands, so the two PRs merge in either order.

import { buildEngine29ForEngine4Latest, UNKNOWN } from "../forEngine4/buildEngine29ForEngine4.js";

const toMs = (t) => (typeof t === "number" ? t : Date.parse(String(t ?? "")));
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const px = (s) => num(s?.price ?? s);
export const TRAPS_LOOKBACK_MS = 2 * 3600e3;
export const TRAPS_MAX = 3;

function notAfter(block, asOfMs) {
  if (!block || block.value === UNKNOWN) return block;
  const close = toMs(block.candleCloseUtc);
  return Number.isFinite(close) && close > asOfMs ? { value: UNKNOWN, reason: "CANDLE_AFTER_PICTURE" } : block;
}

/** The range box, when the range detector (#913) publishes one. Null otherwise. */
export function rangeFromOutput(output, asOfMs = Infinity) {
  const vn = output?.marketCharacter?.vnext;
  const r = vn?.range ?? vn?.cards?.activeMove?.range ?? vn?.cards?.liveTenMinute?.range ?? null;
  if (!r || typeof r !== "object" || !["RANGING", "TRENDING"].includes(r.state)) return null;
  const since = r.since ?? null;
  if (Number.isFinite(toMs(since)) && toMs(since) > asOfMs) return null;
  return { state: r.state, high: num(r.high), low: num(r.low), since, bars: num(r.bars) };
}

/**
 * @param {object} p
 * @param {object} p.output   the published Engine 29 output (read-only)
 * @param {number} p.asOfMs   the picture's 10m close
 * @param {number} p.nowMs    the read time (≥ asOfMs)
 */
export function chartReaderFacts({ output = null, asOfMs, nowMs = asOfMs } = {}) {
  const latest = buildEngine29ForEngine4Latest({ output, nowMs });
  const cards = output?.marketCharacter?.vnext?.cards || {};
  const am = notAfter(latest.activeMove, asOfMs);
  const h1 = notAfter(latest.oneHourControl, asOfMs);
  const h1Card = cards.oneHour || {};
  const traps = (Array.isArray(cards.levelsTraps?.recentEvents) ? cards.levelsTraps.recentEvents : [])
    .filter((e) => (e?.type === "BUYERS_TRAPPED" || e?.type === "SELLERS_TRAPPED") && e.state !== "CANCELLED")
    .filter((e) => { const c = toMs(e.barCloseTime); return Number.isFinite(c) && c <= asOfMs && c > asOfMs - TRAPS_LOOKBACK_MS; })
    .slice(-TRAPS_MAX)
    .map((e) => ({ type: e.type, level: num(e.level), close: num(e.close), barTime: e.barTime ?? null, state: e.state ?? null }));
  return {
    asOfUtc: new Date(asOfMs).toISOString(),
    freshness: latest.freshness,
    contract: latest.contract,
    activeMove: am ? { ...am, phase: am.value !== UNKNOWN ? (cards.activeMove?.phase ?? null) : null } : am,
    live10m: notAfter(latest.live10m, asOfMs),
    squeeze: notAfter(latest.squeeze, asOfMs),
    oneHour: h1?.value === UNKNOWN ? h1 : {
      ...h1,
      swings: {
        lastHigh: px(h1Card.lastSwingHigh), priorHigh: px(h1Card.priorSwingHigh),
        lastLow: px(h1Card.lastSwingLow), priorLow: px(h1Card.priorSwingLow),
      },
    },
    traps,
    range: rangeFromOutput(output, asOfMs),
  };
}
