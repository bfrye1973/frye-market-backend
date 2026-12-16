// Engine 29 -> Engine 4 shadow feed (issue #873; Engine 4 Lead spec relayed
// by the owner Dec 14 2026 15:02 AZ). SHADOW ONLY, EVIDENCE ONLY.
//
// Pure: turns Engine 29's saved v2 state (the published output's
// marketCharacter.vnext.cards + the Levels & Traps and Squeeze memories) into
// the compact shape Engine 4 logs every 5-min cycle:
//   - latest: Active Move, Live 10m, Squeeze, in-zone risk, 1h control, each
//     with its own candle time;
//   - zoneVisitEvents: traps / rejections / squeeze changes during one
//     Engine 26 zone visit (visitId E26V-...), keyed by visitId + zone id.
//
// Rules:
//   - Missing, stale, old or future data reads UNKNOWN with a reason code,
//     never "no trap" / NONE, and never falls back to older data.
//   - Finished candles only, no lookahead: a block whose candle closes after
//     `nowMs` is UNKNOWN; an event whose candle closes after `nowMs` (or that
//     was first published more than the clock-skew tolerance after it) is not
//     listed.
//   - No new rule: every value is re-labelled from an Engine 29 card. No
//     buy / sell / GO words, no vote (Engine 4 owns the vote, Engine 6 the
//     permission).
//   - Never throws on bad input (callers wrap it too).

import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";
import { isLaneBuildError } from "../laneIsolation.js";
import { isEsGlobexSessionOpen } from "../isEsGlobexSessionOpen.js";
import { missingSessionSlots, ENGINE29_TIMEFRAME_MS } from "../v2/finishedBars.js";
import { checkSourceClock, SOURCE_CLOCK_SKEW_TOLERANCE_MS } from "../v2/clockSkew.js";
import { ENGINE29_V2_ACTIVE_MOVE_SCHEMA } from "../v2/buildEsActiveMove.js";
import { ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA } from "../v2/buildLiveTenMinuteCard.js";
import { ENGINE29_V2_SQUEEZE_SCHEMA, ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA } from "../v2/buildSqueeze.js";
import { ENGINE29_V2_LEVELS_TRAPS_SCHEMA, ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA, LEVEL_SOURCES } from "../v2/buildLevelsTraps.js";
import { ENGINE29_V2_ONE_HOUR_SCHEMA } from "../v2/buildOneHour.js";

export const ENGINE29_FOR_ENGINE4_SCHEMA = "engine29.forEngine4.v1";

// Engine 29 builds every ~3 min during Globex: output or memory not rebuilt
// for 10 min is STALE (same budget as the zone gate / snapshot labels).
export const FEED_STALE_AFTER_MS = 10 * 60 * 1000;
// 1h card: stale when 2+ finished 1h bars are missing in Globex hours (same
// rule as the Active Move / Live 10m cards).
export const ONE_HOUR_STALE_MISSING_BARS = 2;
// Bounded list (a visit rarely has more than a few dozen events).
export const ZONE_VISIT_EVENTS_MAX = 200;

export const UNKNOWN = "UNKNOWN";
export const FEED_FRESHNESS = Object.freeze({ OK: "OK", STALE: "STALE", UNAVAILABLE: "UNAVAILABLE" });
export const FEED_EVENT_TYPES = Object.freeze({ TRAP: "TRAP", REJECTED: "REJECTED", SQUEEZE_CHANGE: "SQUEEZE_CHANGE" });
export const FEED_LEVEL_TYPES = Object.freeze({
  ZONE_MIDLINE: "ZONE_MIDLINE",
  ZONE_EDGE: "ZONE_EDGE",
  E22_SUBMICRO: "E22_SUBMICRO",
  E18: "E18",
  H1_HIGH_LOW: "H1_HIGH_LOW",
  PRIOR_DAY: "PRIOR_DAY",
  OVERNIGHT: "OVERNIGHT",
  PREMARKET: "PREMARKET",
  // Display-only levels of the card (5m swings, session high / low, the old
  // 18:00-09:30 ET pre-market window). They never make a trap; a rejection
  // can sit on them. Not in the Lead's list: labelled, never forced into it.
  OTHER: "OTHER",
});

// One level can carry several sources; the first match in this order names it.
const LEVEL_TYPE_ORDER = Object.freeze([
  [LEVEL_SOURCES.ZONE_EDGE_LOW, FEED_LEVEL_TYPES.ZONE_EDGE],
  [LEVEL_SOURCES.ZONE_EDGE_HIGH, FEED_LEVEL_TYPES.ZONE_EDGE],
  [LEVEL_SOURCES.ZONE_MIDLINE, FEED_LEVEL_TYPES.ZONE_MIDLINE],
  [LEVEL_SOURCES.SUBMICRO, FEED_LEVEL_TYPES.E22_SUBMICRO],
  [LEVEL_SOURCES.ENGINE18_LINE, FEED_LEVEL_TYPES.E18],
  [LEVEL_SOURCES.H1_SWING, FEED_LEVEL_TYPES.H1_HIGH_LOW],
  [LEVEL_SOURCES.PRIOR_SESSION, FEED_LEVEL_TYPES.PRIOR_DAY],
  [LEVEL_SOURCES.OVERNIGHT_HIGH, FEED_LEVEL_TYPES.OVERNIGHT],
  [LEVEL_SOURCES.OVERNIGHT_LOW, FEED_LEVEL_TYPES.OVERNIGHT],
  [LEVEL_SOURCES.CASH_PREMARKET_HIGH, FEED_LEVEL_TYPES.PREMARKET],
  [LEVEL_SOURCES.CASH_PREMARKET_LOW, FEED_LEVEL_TYPES.PREMARKET],
]);

const LIVE10M_STATE = Object.freeze({
  IMPULSE: "IMPULSE",
  HOLDING: "HOLDING",
  PULLBACK: "PULLBACK",
  // The card's CONSOLIDATING and NO_MOVE both read as STALL for Engine 4;
  // the card's own state is kept in `cardState`.
  CONSOLIDATING: "STALL",
  NO_MOVE: "STALL",
  // #913: RANGE reads as STALL too (same value set); `cardState: "RANGE"`.
  RANGE: "STALL",
});
const LIVE10M_RELATION = Object.freeze({
  WITH_ACTIVE_MOVE: "WITH",
  AGAINST_ACTIVE_MOVE: "AGAINST",
  NO_ACTIVE_MOVE: "NO_ACTIVE_MOVE",
  NO_LIVE_DIRECTION: "NO_DIRECTION",
});
const SQUEEZE_STATE = Object.freeze({
  NONE: "NONE", WATCH: "WATCH", ACTIVE: "ACTIVE", AT_RISK: "AT_RISK", FAILED: "FAILED",
  ENDED: "NONE", // an ended (not failed) squeeze is no squeeze; card state kept in `cardState`
});
const ONE_HOUR_CONTROL = Object.freeze({ BUYERS: "BUYERS", SELLERS: "SELLERS", MIXED: "MIXED" });

const MS = Object.freeze({ "5m": ENGINE29_TIMEFRAME_MS["5m"], "10m": ENGINE29_TIMEFRAME_MS["10m"], "30m": ENGINE29_TIMEFRAME_MS["30m"], "1h": ENGINE29_TIMEFRAME_MS["1h"] });

const toMs = (t) => {
  if (t === null || t === undefined || t === "") return NaN;
  if (typeof t === "number") return t;
  const n = Number(t);
  return Number.isFinite(n) ? n : Date.parse(String(t));
};
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const str = (x) => (typeof x === "string" && x.trim() ? x.trim() : null);

export function levelTypeOf(sources) {
  const list = Array.isArray(sources) ? sources : [];
  for (const [src, type] of LEVEL_TYPE_ORDER) if (list.includes(src)) return type;
  return FEED_LEVEL_TYPES.OTHER;
}

// ---------- freshness of the saved Engine 29 state ----------

function outputFreshness(output, nowMs, sessionOpen) {
  const off = (status, reason, extra = {}) => ({ status, reason, builtAtUtc: null, ageMs: null, clockSkewMs: null, ...extra });
  if (!Number.isFinite(nowMs)) return off(FEED_FRESHNESS.UNAVAILABLE, "NO_EVALUATION_TIME");
  if (!output || typeof output !== "object") return off(FEED_FRESHNESS.UNAVAILABLE, "ENGINE29_OUTPUT_MISSING");
  const cards = output?.marketCharacter?.vnext?.cards;
  if (!cards || typeof cards !== "object") return off(FEED_FRESHNESS.UNAVAILABLE, "ENGINE29_V2_CARDS_MISSING");
  const built = toMs(output.timestamp);
  if (!Number.isFinite(built)) return off(FEED_FRESHNESS.UNAVAILABLE, "ENGINE29_OUTPUT_TIME_UNKNOWN");
  const clock = checkSourceClock(built, nowMs);
  if (clock.future) return off(FEED_FRESHNESS.UNAVAILABLE, "ENGINE29_OUTPUT_FROM_THE_FUTURE", { builtAtUtc: iso(built), clockSkewMs: clock.clockSkewMs });
  const meta = { builtAtUtc: iso(built), ageMs: clock.ageMs, clockSkewMs: clock.clockSkewMs };
  if (clock.ageMs > FEED_STALE_AFTER_MS) {
    const open = sessionOpenAt(sessionOpen, nowMs);
    return { status: FEED_FRESHNESS.STALE, reason: open ? "ENGINE29_OUTPUT_STALE" : "ES_SESSION_CLOSED", ...meta };
  }
  return { status: FEED_FRESHNESS.OK, reason: null, ...meta };
}

function sessionOpenAt(sessionOpen, t) {
  try {
    const r = sessionOpen(t);
    return r === true || (r !== null && typeof r === "object" && r.open === true);
  } catch {
    return false;
  }
}

// A card is usable only when it exists, is the expected schema, built cleanly
// and is not stale by its own rule.
function cardProblem(card, schema) {
  if (!card) return "CARD_MISSING";
  if (isLaneBuildError(card)) return "CARD_BUILD_ERROR";
  if (card.schema !== schema) return "CARD_SCHEMA_DIFFERS";
  if (card.available === false) return card.reason || card.unavailableReason || "CARD_UNAVAILABLE";
  return null;
}

// #919 (additive): the card's v2 stocks evidence. JOINING / NOT_JOINING /
// UNAVAILABLE, or null when the card has none (a card built before #919, or
// a squeeze that is not ACTIVE / AT_RISK). A v2 candle that ends after nowMs
// reads UNAVAILABLE (no lookahead).
export const FEED_STOCKS_JOIN = Object.freeze({ JOINING: "JOINING", NOT_JOINING: "NOT_JOINING", UNAVAILABLE: "UNAVAILABLE" });
function stocksJoinOf(card, nowMs) {
  const v = card?.stocksJoin;
  if (!FEED_STOCKS_JOIN[v]) return null;
  if (v === FEED_STOCKS_JOIN.UNAVAILABLE) return v;
  const end = toMs(card?.stocks?.candleEndUtc);
  return Number.isFinite(end) && end <= nowMs ? v : FEED_STOCKS_JOIN.UNAVAILABLE;
}

function unknownBlock(reason, extra = {}) {
  return { value: UNKNOWN, reason, candleStartUtc: null, candleCloseUtc: null, candleTf: null, ...extra };
}

// Shared tail for every block: its candle (start + close, ISO) and the
// no-lookahead check against nowMs.
function candle(startMs, tf, nowMs) {
  const tfMs = MS[tf];
  if (!Number.isFinite(startMs) || !tfMs) return { ok: false, reason: "CANDLE_TIME_UNKNOWN" };
  const closeMs = startMs + tfMs;
  if (closeMs > nowMs) return { ok: false, reason: "CANDLE_AFTER_NOW" };
  return { ok: true, fields: { candleStartUtc: iso(startMs), candleCloseUtc: iso(closeMs), candleTf: tf } };
}

function contractCheck(card, contract) {
  const c = normalizeEsContract(card?.contract);
  return contract && c && c !== contract ? "CONTRACT_DIFFERS" : null;
}

// ---------- latest blocks ----------

// #931: compact NEGOTIATING box for the feed.
function negotiationOf(n) {
  if (!n || typeof n !== "object") return null;
  return {
    high: num(n.high), low: num(n.low), since: n.since ?? null, source: str(n.source),
    roundNumber: num(n.roundNumber),
  };
}

function activeMoveBlock(card, nowMs, contract) {
  const p = cardProblem(card, ENGINE29_V2_ACTIVE_MOVE_SCHEMA) || contractCheck(card, contract);
  if (p) return unknownBlock(p);
  if (card.stale === true) return unknownBlock(card.staleReason || "CARD_STALE");
  const c = candle(toMs(card.freshness?.lastFinished30mBarTime), "30m", nowMs);
  if (!c.ok) return unknownBlock(c.reason);
  const m = card.move;
  const value = card.state === "UP" || card.state === "DOWN" ? card.state : card.state === "NONE" ? "NONE" : null;
  if (!value) return unknownBlock("UNKNOWN_CARD_STATE");
  const priceBar = toMs(card.freshness?.lastFinishedPriceBarTime);
  return {
    value,
    reason: null,
    ...c.fields,
    // The move's prices come from finished 5m bars (card.priceSource).
    priceCandleStartUtc: Number.isFinite(priceBar) && priceBar + MS["5m"] <= nowMs ? iso(priceBar) : null,
    startTimeUtc: m?.startBarTime ?? null,
    startPrice: num(m?.startPrice),
    bestPrice: num(m?.bestPrice),
    bestTimeUtc: m?.bestBarTime ?? null,
    pointsStartToBest: num(m?.points?.startToBest),
    pointsStartToLatest: num(m?.points?.startToLatest),
    // #913 (additive): RUNNING / STALLED_IN_RANGE / INSIDE_RANGE / FADING; null when NONE
    // or on a card built before #913. `value` keeps its meaning.
    // #931 (additive): NONE while ES trades reads phase "NEGOTIATING" with the
    // box in `negotiation`; `value` stays NONE (value set unchanged).
    phase: value === "NONE" ? (card.phase === "NEGOTIATING" ? "NEGOTIATING" : null) : str(card.phase),
    negotiation: value === "NONE" && card.phase === "NEGOTIATING" ? negotiationOf(card.negotiation) : null,
    // #919 (additive): stocks vs the move direction + STOCKS_TURNING flag.
    stocksJoin: stocksJoinOf(card, nowMs),
    stocksFlags: Array.isArray(card.stocksFlags) ? card.stocksFlags : [],
  };
}

function live10mBlock(card, nowMs) {
  const p = cardProblem(card, ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA);
  if (p) return unknownBlock(p);
  if (card.state === "UNAVAILABLE") return unknownBlock(card.unavailableReason || "CARD_UNAVAILABLE");
  if (card.stale === true) return unknownBlock(card.staleReason || "CARD_STALE");
  const c = candle(toMs(card.lastFinished10mBarTime ?? card.freshness?.lastFinished10mBarTime), "10m", nowMs);
  if (!c.ok) return unknownBlock(c.reason);
  const value = LIVE10M_STATE[card.state];
  if (!value) return unknownBlock("UNKNOWN_CARD_STATE");
  // A relation read against a stale / unavailable Active Move is UNKNOWN.
  const relation = card.activeMove?.stale === true ? UNKNOWN : LIVE10M_RELATION[card.relationToActiveMove] ?? UNKNOWN;
  return { value, reason: null, ...c.fields, cardState: card.state, direction: card.direction ?? null, relationToMove: relation, stocksJoin: stocksJoinOf(card, nowMs) };
}

function squeezeBlock(card, nowMs, contract) {
  const p = cardProblem(card, ENGINE29_V2_SQUEEZE_SCHEMA) || contractCheck(card, contract);
  if (p) return unknownBlock(p);
  if (card.stale === true) return unknownBlock(card.staleReason || "CARD_STALE");
  const c = candle(toMs(card.freshness?.lastFinishedBarTime), "5m", nowMs);
  if (!c.ok) return unknownBlock(c.reason);
  const value = SQUEEZE_STATE[card.state];
  if (!value) return unknownBlock("UNKNOWN_CARD_STATE");
  return {
    value,
    reason: null,
    ...c.fields,
    cardState: card.state,
    direction: value === "NONE" ? null : card.direction ?? null,
    squeezeId: value === "NONE" ? null : card.current?.id ?? card.last?.id ?? null,
    stocksJoin: stocksJoinOf(card, nowMs),
  };
}

// LONG_RISK / SHORT_RISK from CONFIRMED in-zone traps only (the card sets a
// warning only from a CONFIRMED trap in an owner zone; checked again here by
// the event id's stage).
function inZoneRiskBlock(card, nowMs, contract) {
  const p = cardProblem(card, ENGINE29_V2_LEVELS_TRAPS_SCHEMA) || contractCheck(card, contract);
  if (p) return unknownBlock(p);
  if (card.stale === true) return unknownBlock(card.staleReason || "CARD_STALE");
  const c = candle(toMs(card.freshness?.lastFinishedBarTime), "5m", nowMs);
  if (!c.ok) return unknownBlock(c.reason);
  const all = Array.isArray(card.warnings?.active) ? card.warnings.active : [];
  const confirmed = all.filter((w) => typeof w?.eventId === "string" && w.eventId.endsWith(":CONFIRMED")
    && (w.warning === "LONG_RISK" || w.warning === "SHORT_RISK"));
  const active = confirmed
    .map((w) => ({ warning: w.warning, eventId: w.eventId, level: num(w.level), setCandleStartUtc: w.setBarTime ?? null, zoneIds: Array.isArray(w.zoneIds) ? w.zoneIds : [] }))
    .sort((a, b) => toMs(a.setCandleStartUtc) - toMs(b.setCandleStartUtc));
  // Both sides can be active at once (rare): the latest one set names the
  // value; all are listed.
  const value = active.length ? active.at(-1).warning : "NONE";
  return { value, reason: null, ...c.fields, active, ignoredNotConfirmed: all.length - confirmed.length };
}

function oneHourBlock(card, nowMs, contract, sessionOpen) {
  const p = cardProblem(card, ENGINE29_V2_ONE_HOUR_SCHEMA) || contractCheck(card, contract);
  if (p) return unknownBlock(p);
  if (card.freshness?.stale === true) return unknownBlock("H1_SOURCE_STALE");
  const start = toMs(card.freshness?.lastFinishedBarTime);
  const c = candle(start, "1h", nowMs);
  if (!c.ok) return unknownBlock(c.reason);
  const missing = missingSessionSlots(start, nowMs, "1h", sessionOpen);
  if (missing !== null && missing >= ONE_HOUR_STALE_MISSING_BARS) return unknownBlock("FINISHED_1H_BARS_MISSING");
  // #887: the card's verdict (`control`: big swings + Engine 25 participation,
  // 2 checks agree) when present; older cards without it fall back to
  // `structure`. Same value set: BUYERS / SELLERS / MIXED, else UNKNOWN.
  const hasControl = typeof card.control === "string";
  const read = hasControl ? card.control : card.structure;
  const value = ONE_HOUR_CONTROL[read];
  if (!value) return unknownBlock(card.structure || read || "UNKNOWN_CARD_STATE");
  return {
    value, reason: null, ...c.fields, highs: card.highs ?? null, lows: card.lows ?? null,
    basis: hasControl ? card.controlBasis ?? null : null,
    checks: hasControl && card.checks ? Object.fromEntries(Object.entries(card.checks).map(([k, v]) => [k, { status: v?.status ?? null, side: v?.side ?? null, reason: v?.reason ?? null }])) : null,
    summary: hasControl ? card.summary ?? null : null,
  };
}

export function buildEngine29ForEngine4Latest({ output = null, nowMs, sessionOpen = isEsGlobexSessionOpen } = {}) {
  const now = Number(nowMs);
  const freshness = outputFreshness(output, now, sessionOpen);
  const cards = output?.marketCharacter?.vnext?.cards || {};
  const contract = normalizeEsContract(cards.levelsTraps?.contract) ?? normalizeEsContract(cards.activeMove?.contract) ?? normalizeEsContract(cards.squeeze?.contract) ?? null;
  const base = { asOfUtc: iso(now), freshness, contract };
  if (freshness.status !== FEED_FRESHNESS.OK) {
    const u = unknownBlock(`FEED_${freshness.status}`);
    return { ...base, activeMove: u, live10m: u, squeeze: u, inZoneRisk: u, oneHourControl: u };
  }
  return {
    ...base,
    activeMove: activeMoveBlock(cards.activeMove, now, contract),
    live10m: live10mBlock(cards.liveTenMinute, now),
    squeeze: squeezeBlock(cards.squeeze, now, contract),
    inZoneRisk: inZoneRiskBlock(cards.levelsTraps, now, contract),
    oneHourControl: oneHourBlock(cards.oneHour, now, contract, sessionOpen),
  };
}

// ---------- zone + visit ----------

const zoneNum = (z, a, b) => num(z?.[a] ?? z?.[b]);

/**
 * The zone of this visit. Engine 26 location first (it is built from the
 * owner zones file and carries the visit), then the caller's zone, then the
 * owner zones file through Engine 26's own reader (`zonesFromFile`, read-only).
 */
export function resolveFeedZone({ zone = null, visitId = null, visitStartedAt = null, engine26Location = null, zonesFromFile = null } = {}) {
  const callerId = str(zone?.id ?? zone?.zoneId);
  const callerLow = zoneNum(zone, "low", "lo");
  const callerHigh = zoneNum(zone, "high", "hi");
  const locZones = Array.isArray(engine26Location?.zones) ? engine26Location.zones : [];
  const byVisit = visitId ? locZones.find((z) => z?.visitId === visitId) : null;
  const fileZones = Array.isArray(zonesFromFile) ? zonesFromFile : [];
  const anchorId = str(byVisit?.id) ?? callerId;
  const anchorLow = zoneNum(byVisit, "lo", "low") ?? callerLow;
  const anchorHigh = zoneNum(byVisit, "hi", "high") ?? callerHigh;
  const fromFile = fileZones.find((z) => anchorId && z?.id === anchorId)
    ?? fileZones.find((z) => anchorLow !== null && anchorHigh !== null
      && Math.abs(zoneNum(z, "lo", "low") - anchorLow) <= 0.01 && Math.abs(zoneNum(z, "hi", "high") - anchorHigh) <= 0.01)
    ?? null;
  const low = anchorLow ?? zoneNum(fromFile, "lo", "low");
  const high = anchorHigh ?? zoneNum(fromFile, "hi", "high");
  const midline = zoneNum(byVisit, "midline", "mid") ?? zoneNum(zone, "midline", "mid") ?? zoneNum(fromFile, "midline", "mid");
  const startedMs = toMs(visitStartedAt ?? zone?.visitStartedAt ?? byVisit?.visitStartedAt);
  return {
    zoneId: anchorId ?? str(fromFile?.id),
    low, high, midline,
    visitStartedAt: iso(startedMs),
    zoneSource: byVisit ? "ENGINE26_LOCATION" : callerLow !== null || callerId ? "CALLER" : fromFile ? "ENGINE26_ZONES_FILE" : null,
    inZonesFile: fileZones.length ? Boolean(fromFile) : null,
    visitSeenInEngine26Location: engine26Location ? Boolean(byVisit) : null,
  };
}

function memoryProblem(mem, schema, nowMs) {
  if (!mem) return "MEMORY_MISSING";
  if (mem.schema !== schema) return "MEMORY_SCHEMA_DIFFERS";
  const saved = toMs(mem.savedAt);
  if (!Number.isFinite(saved)) return "MEMORY_TIME_UNKNOWN";
  const clock = checkSourceClock(saved, nowMs);
  if (clock.future) return "MEMORY_FROM_THE_FUTURE";
  if (clock.ageMs > FEED_STALE_AFTER_MS) return "MEMORY_STALE";
  return null;
}

const trappedOf = (type) => (type === "BUYERS_TRAPPED" ? "BUYERS" : type === "SELLERS_TRAPPED" ? "SELLERS" : null);
const ptsFrom = (price, midline) => (price !== null && midline !== null ? r2(price - midline) : null);

function trapOrRejectionEvent(e, ctx) {
  const isTrap = e.type === "BUYERS_TRAPPED" || e.type === "SELLERS_TRAPPED";
  // Stage 2 (and a same-bar CONFIRMED) is decided by the finished 10m bar.
  const tenMinute = isTrap && (e.state === "CONFIRMED" || e.state === "CANCELLED") && e.tenMinuteBarTime;
  const startMs = tenMinute ? toMs(e.tenMinuteBarTime) : toMs(e.barTime);
  const levelPrice = num(e.level);
  const price = num(e.close);
  return {
    eventId: e.id ?? null,
    visitId: ctx.visitId,
    zoneId: ctx.zoneId,
    type: isTrap ? FEED_EVENT_TYPES.TRAP : FEED_EVENT_TYPES.REJECTED,
    // Level side: RESISTANCE (price came from below) / SUPPORT (from above).
    side: e.side ?? null,
    trapped: isTrap ? trappedOf(e.type) : null,
    stage: isTrap ? e.state ?? null : null,
    trapId: isTrap ? e.trapId ?? null : null,
    trapRule: isTrap ? e.trapRule ?? null : null,
    levelType: levelTypeOf(e.levelSources),
    levelSources: Array.isArray(e.levelSources) ? e.levelSources : [],
    levelPrice,
    breakPts: isTrap ? num(e.breakPts) : null,
    price,
    candleStartUtc: iso(startMs),
    candleCloseUtc: e.barCloseTime ?? null,
    candleTf: tenMinute ? "10m" : "5m",
    firstPublishedUtc: e.detectedAt ?? null,
    levelPtsFromMidline: ptsFrom(levelPrice, ctx.midline),
    pricePtsFromMidline: ptsFrom(price, ctx.midline),
    inZone: typeof e.inZone === "boolean" ? e.inZone : null,
    relationToMove: e.relationToMove ?? null,
    session: e.session ?? null,
    contract: normalizeEsContract(e.contract) ?? null,
    // #919 (additive): did stocks follow the break? (v2 10m at the trap candle)
    stocksJoin: isTrap && FEED_STOCKS_JOIN[e.stocksJoin] ? e.stocksJoin : null,
  };
}

function squeezeChangeEvent(e, ctx) {
  const price = num(e.raw?.close);
  return {
    eventId: e.id ?? null,
    visitId: ctx.visitId,
    zoneId: ctx.zoneId,
    type: FEED_EVENT_TYPES.SQUEEZE_CHANGE,
    side: e.direction === "UP" || e.direction === "DOWN" ? e.direction : null,
    trapped: null,
    stage: null,
    squeezeId: e.squeezeId ?? null,
    squeezeFrom: e.from ?? null,
    squeezeTo: e.to ?? null,
    reasons: (Array.isArray(e.reasons) ? e.reasons : []).map((r) => (typeof r === "string" ? r : r?.reason)).filter(Boolean),
    levelType: null,
    levelPrice: null,
    breakPts: null,
    price,
    candleStartUtc: e.barTime ?? null,
    candleCloseUtc: e.barCloseTime ?? null,
    candleTf: "5m",
    firstPublishedUtc: e.detectedAt ?? null,
    levelPtsFromMidline: null,
    pricePtsFromMidline: ptsFrom(price, ctx.midline),
    inZone: typeof e.inZone === "boolean" ? e.inZone : null,
    relationToMove: null,
    session: null,
    contract: normalizeEsContract(e.contract) ?? null,
    stocksJoin: FEED_STOCKS_JOIN[e.stocksJoin] ? e.stocksJoin : null,
  };
}

// Inside the visit, finished at nowMs, published by nowMs (+ skew), this contract.
function eventVisible(e, { fromMs, nowMs, contract }) {
  const bar = toMs(e?.barTime);
  const close = toMs(e?.barCloseTime);
  const published = toMs(e?.detectedAt);
  if (!Number.isFinite(bar) || !Number.isFinite(close) || bar < fromMs || close > nowMs) return false;
  if (!Number.isFinite(published) || published > nowMs + SOURCE_CLOCK_SKEW_TOLERANCE_MS) return false;
  return !contract || normalizeEsContract(e.contract) === contract;
}

export function buildEngine29ZoneVisitEvents({
  latest,
  levelsTrapsMemory = null,
  squeezeMemory = null,
  nowMs,
  visitId = null,
  zone = null, // resolveFeedZone() result
} = {}) {
  const now = Number(nowMs);
  const id = str(visitId);
  const head = {
    visitId: id,
    zoneId: zone?.zoneId ?? null,
    zoneLow: zone?.low ?? null,
    zoneHigh: zone?.high ?? null,
    zoneMidline: zone?.midline ?? null,
    visitStartedAt: zone?.visitStartedAt ?? null,
    zoneSource: zone?.zoneSource ?? null,
    inZonesFile: zone?.inZonesFile ?? null,
    visitSeenInEngine26Location: zone?.visitSeenInEngine26Location ?? null,
  };
  const unknown = (reason, sources = null) => ({ zoneVisit: { ...head, status: UNKNOWN, reason, sources }, zoneVisitEvents: [] });
  if (!id) return { zoneVisit: { ...head, status: "NO_VISIT", reason: "NO_VISIT_ID", sources: null }, zoneVisitEvents: [] };
  if (!/^E26V-/.test(id)) return unknown("VISIT_ID_NOT_ENGINE26");
  if (latest?.freshness?.status !== FEED_FRESHNESS.OK) return unknown(`FEED_${latest?.freshness?.status ?? FEED_FRESHNESS.UNAVAILABLE}`);
  const fromMs = toMs(head.visitStartedAt);
  if (!Number.isFinite(fromMs)) return unknown("VISIT_START_UNKNOWN");
  if (fromMs > now) return unknown("VISIT_START_AFTER_NOW");
  const sources = {
    levelsTraps: memoryProblem(levelsTrapsMemory, ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA, now) ?? "OK",
    squeeze: memoryProblem(squeezeMemory, ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA, now) ?? "OK",
  };
  if (sources.levelsTraps !== "OK" || sources.squeeze !== "OK") return unknown("EVENT_MEMORY_NOT_USABLE", sources);
  const r = zoneVisitEventsFromLogs({
    levelsTrapsEvents: levelsTrapsMemory.events, squeezeEvents: squeezeMemory.events,
    nowMs: now, visitId: id, zone, contract: latest.contract ?? null,
  });
  return {
    zoneVisit: { ...head, status: "OK", reason: null, sources, eventCount: r.eventCount, truncated: r.truncated },
    zoneVisitEvents: r.events,
  };
}

/**
 * The visit's events from the two event logs (pure, point in time): candle
 * from the visit start, finished at nowMs, first published by nowMs (+ the
 * clock-skew tolerance), one contract. Used by the live feed and the backfill.
 */
export function zoneVisitEventsFromLogs({ levelsTrapsEvents = [], squeezeEvents = [], nowMs, visitId, zone, contract = null } = {}) {
  const fromMs = toMs(zone?.visitStartedAt);
  const ctx = { visitId, zoneId: zone?.zoneId ?? null, midline: zone?.midline ?? null };
  const gate = { fromMs, nowMs: Number(nowMs), contract };
  const events = [];
  if (Number.isFinite(fromMs)) {
    for (const e of Array.isArray(levelsTrapsEvents) ? levelsTrapsEvents : []) if (eventVisible(e, gate)) events.push(trapOrRejectionEvent(e, ctx));
    for (const e of Array.isArray(squeezeEvents) ? squeezeEvents : []) if (eventVisible(e, gate)) events.push(squeezeChangeEvent(e, ctx));
  }
  // Counted once, oldest first.
  const seen = new Set();
  const unique = events.filter((e) => e.eventId && !seen.has(`${e.type}|${e.eventId}`) && seen.add(`${e.type}|${e.eventId}`));
  unique.sort((a, b) => toMs(a.candleCloseUtc) - toMs(b.candleCloseUtc) || String(a.eventId).localeCompare(String(b.eventId)));
  return { events: unique.slice(-ZONE_VISIT_EVENTS_MAX), eventCount: unique.length, truncated: unique.length > ZONE_VISIT_EVENTS_MAX };
}

/**
 * The whole feed for one Engine 4 cycle. Pure.
 */
export function buildEngine29ForEngine4({
  output = null,
  levelsTrapsMemory = null,
  squeezeMemory = null,
  engine26Location = null,
  zonesFromFile = null,
  nowMs,
  zone = null,
  visitId = null,
  visitStartedAt = null,
  sessionOpen = isEsGlobexSessionOpen,
} = {}) {
  const latest = buildEngine29ForEngine4Latest({ output, nowMs, sessionOpen });
  const z = resolveFeedZone({ zone, visitId, visitStartedAt, engine26Location, zonesFromFile });
  const visit = buildEngine29ZoneVisitEvents({ latest, levelsTrapsMemory, squeezeMemory, nowMs, visitId, zone: z });
  return {
    schema: ENGINE29_FOR_ENGINE4_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    noVote: true,
    asOfUtc: latest.asOfUtc,
    latest,
    zoneVisit: visit.zoneVisit,
    zoneVisitEvents: visit.zoneVisitEvents,
  };
}

export default buildEngine29ForEngine4;
