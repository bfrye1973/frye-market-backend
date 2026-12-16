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
 * #919: the v2 10m stock read (Engine 25's v2 index cards, via the Live 10m card) so the AI knows whether stocks
 * are joining. Only a v2 candle finished by the picture's 10m close; otherwise UNAVAILABLE. Never v1 numbers.
 */
export function stocksFromOutput(output, asOfMs) {
  const live = output?.marketCharacter?.vnext?.cards?.liveTenMinute;
  const s = live?.stocks;
  if (!s || typeof s !== "object") return { status: "UNAVAILABLE", reason: "NO_STOCKS_READ" };
  if (s.status !== "AVAILABLE") return { status: "UNAVAILABLE", reason: s.reason ?? null };
  const end = toMs(s.candleEndUtc);
  if (!Number.isFinite(end) || end > asOfMs) return { status: "UNAVAILABLE", reason: "CANDLE_AFTER_PICTURE" };
  return {
    status: "AVAILABLE", side: s.side ?? null, breadthPct: num(s.breadthPct), upVolumePct: num(s.upVolumePct),
    strongSectors: num(s.strongSectors), weakSectors: num(s.weakSectors), knownSectors: num(s.knownSectors),
    sectorTurn: s.sectorTurn ? { improved: num(s.sectorTurn.improved), worsened: num(s.sectorTurn.worsened) } : null,
    candleStartUtc: s.candleStartUtc ?? null, joinLive10m: live.stocksJoin ?? null, text: live.stocksText ?? null,
  };
}

/**
 * @param {object} p
 * @param {object} p.output   the published Engine 29 output (read-only)
 * @param {number} p.asOfMs   the picture's 10m close
 * @param {number} p.nowMs    the read time (≥ asOfMs)
 */
// Owner Dec 16 2026 10:35: the AI gets direct access to Engine 18 liquidity lines near price and to how often price was
// rejected at each level (Levels & Traps REJECTED events), so it can say "rejected hard near 7,005, 6 times".
export const LIQUIDITY_NEAR_PTS = 30;
export const LIQUIDITY_MAX = 6;
export const REJECTION_LOOKBACK_MS = 2 * 3600e3;
export const REJECTION_CLUSTER_PTS = 2;

/** Engine 18 lines within LIQUIDITY_NEAR_PTS of price, read no later than the picture's 10m close. */
export function liquidityFromOutput(output, asOfMs, price) {
  const p = num(price);
  const levels = output?.marketCharacter?.vnext?.cards?.levelsTraps?.currentLevels;
  if (!Array.isArray(levels) || p === null) return [];
  const out = [];
  for (const lv of levels) {
    for (const l of Array.isArray(lv?.engine18Lines) ? lv.engine18Lines : []) {
      const lp = num(l?.price ?? lv.price);
      if (lp === null || Math.abs(lp - p) > LIQUIDITY_NEAR_PTS) continue;
      const seen = toMs(l.firstSeenT);
      if (Number.isFinite(seen) && seen > asOfMs) continue; // not known yet at this close
      out.push({ price: lp, side: l.side ?? null, state: l.state ?? null, vote: l.vote ?? null, swept: num(l.sweepsCounted), pokes: num(l.pokes), alsoZoneEdge: (lv.sources || []).some((x) => /ZONE_EDGE/.test(String(x))) });
    }
  }
  return out.sort((a, b) => Math.abs(a.price - p) - Math.abs(b.price - p)).slice(0, LIQUIDITY_MAX);
}

/** REJECTED events in the last 2 hours (closed by the picture's close), grouped by level within REJECTION_CLUSTER_PTS. */
export function rejectionsFromOutput(output, asOfMs) {
  const ev = output?.marketCharacter?.vnext?.cards?.levelsTraps?.recentEvents;
  if (!Array.isArray(ev)) return [];
  const groups = [];
  for (const e of ev) {
    if (e?.type !== "REJECTED") continue;
    const c = toMs(e.barCloseTime), lv = num(e.level);
    if (!Number.isFinite(c) || c > asOfMs || c <= asOfMs - REJECTION_LOOKBACK_MS || lv === null) continue;
    let g = groups.find((x) => x.side === e.side && Math.abs(x.level - lv) <= REJECTION_CLUSTER_PTS);
    if (!g) { g = { level: lv, side: e.side ?? null, count: 0, lastBarTime: null, high: lv, low: lv }; groups.push(g); }
    g.count += 1; g.high = Math.max(g.high, lv); g.low = Math.min(g.low, lv);
    if (!g.lastBarTime || toMs(e.barTime) > toMs(g.lastBarTime)) g.lastBarTime = e.barTime ?? null;
  }
  return groups.sort((a, b) => b.count - a.count);
}

export function chartReaderFacts({ output = null, asOfMs, nowMs = asOfMs, price = null } = {}) {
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
    stocks: stocksFromOutput(output, asOfMs),
    liquidity: liquidityFromOutput(output, asOfMs, price),
    rejections: rejectionsFromOutput(output, asOfMs),
  };
}
