// Engine 29 v2 — Live 10m Read card, SHADOW ONLY (card rebuild #3, issue #844).
//
// What price is doing on the last finished 10m candles, in one plain state:
//   IMPULSE / HOLDING / PULLBACK / CONSOLIDATING / NO_MOVE / RANGE (#913)
//   (or UNAVAILABLE).
// Built on the existing v2 read (buildLiveTenMinuteV2.js: finished 10m bars,
// materiality, anti-flip); no new trading rule, no new threshold, no new data
// call. The card only re-labels that read and adds:
//   - relation to the ES Active Move card (WITH / AGAINST / none),
//   - freshness of the last finished 10m bar (labelled, never shown as new),
//   - an Engine 18 flow hook (buyers vs sellers per finished 10m candle), kept
//     NOT_AVAILABLE until Engine 18 #835/#836 (per-minute `bar`) are live.
// Dropped from the old 10m card: the 8 index tiles, Credit, Financials and
// the "Why" text.
//
// SHADOW: published at marketCharacter.vnext.cards.liveTenMinute. It changes
// no v1 field, not downstreamContext.v1, nothing Engines 3/4/6/8 read.
// Evidence only: no buy / sell / long / short / GO words, no vote.

import { ENGINE29_V2_LIVE_SCHEMA, ENGINE29_V2_LIVE_STATES as READ } from "./buildLiveTenMinuteV2.js";
import { isEsGlobexSessionOpen } from "../isEsGlobexSessionOpen.js";
import { missingSessionSlots, finishedBars } from "./finishedBars.js";
import { RANGE_STATES } from "./rangeDetector.js";
import { isLaneBuildError } from "../laneIsolation.js";

export const ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA = "engine29.vnext.cards.liveTenMinute.v1";

const TEN_MIN_MS = 10 * 60 * 1000;
// Labelling only (same rule as the Active Move card): stale when two or more
// 10m bars that should have finished during Globex hours are missing.
export const LIVE_TEN_MINUTE_STALE_MISSING_BARS = 2;

export const LIVE_TEN_MINUTE_CARD_STATES = Object.freeze({
  UNAVAILABLE: "UNAVAILABLE",
  NO_MOVE: "NO_MOVE",
  IMPULSE: "IMPULSE",
  HOLDING: "HOLDING",
  PULLBACK: "PULLBACK",
  CONSOLIDATING: "CONSOLIDATING",
  // #913: the shared range detector says RANGING and no finished 10m bar has
  // closed outside the box since the box was drawn (the newest finished 30m
  // bar). Replaces IMPULSE / HOLDING / PULLBACK / CONSOLIDATING / NO_MOVE
  // (the read's own label stays in `underlyingState`).
  RANGE: "RANGE",
});

export const LIVE_TEN_MINUTE_RELATIONS = Object.freeze({
  WITH_ACTIVE_MOVE: "WITH_ACTIVE_MOVE",
  AGAINST_ACTIVE_MOVE: "AGAINST_ACTIVE_MOVE",
  NO_ACTIVE_MOVE: "NO_ACTIVE_MOVE",
  NO_LIVE_DIRECTION: "NO_LIVE_DIRECTION",
  ACTIVE_MOVE_UNAVAILABLE: "ACTIVE_MOVE_UNAVAILABLE",
});

export const LIVE_TEN_MINUTE_FLOW_NOT_AVAILABLE = "NOT_AVAILABLE";

// #931 (owner Dec 16 2026 11:34 AZ): IMPULSE needs a real move. The read's
// UP / DOWN impulse is shown as IMPULSE only when BOTH hold on the newest
// finished 10m candle:
//   1. size: its move (close vs the previous finished close) is at least
//      IMPULSE_TYPICAL_MULT x the typical 10m candle (average high - low of
//      the IMPULSE_TYPICAL_BARS finished 10m candles before it, the last 2 h);
//   2. break: it closes above the highest high (UP) / below the lowest low
//      (DOWN) of the IMPULSE_BREAK_BARS finished 10m candles before it (the
//      last hour).
// Otherwise the card reads HOLDING (same direction). No bars to check = not
// proven = HOLDING. Starting values; owner tunes.
export const IMPULSE_TYPICAL_MULT = 1.0;
export const IMPULSE_TYPICAL_BARS = 12; // 2 hours of finished 10m candles
export const IMPULSE_BREAK_BARS = 6; // the last hour of finished 10m candles
export const IMPULSE_CHECK_REASONS = Object.freeze({
  REAL_MOVE: "REAL_MOVE",
  MOVE_SMALLER_THAN_TYPICAL_10M: "MOVE_SMALLER_THAN_TYPICAL_10M",
  NO_BREAK_OF_LAST_HOUR: "NO_BREAK_OF_LAST_HOUR",
  NOT_ENOUGH_10M_BARS: "NOT_ENOUGH_10M_BARS",
});

const C = LIVE_TEN_MINUTE_CARD_STATES;
const STATE_FROM_READ = Object.freeze({
  [READ.UNAVAILABLE]: C.UNAVAILABLE,
  [READ.NO_MATERIAL_MOVE]: C.NO_MOVE,
  [READ.UP_IMPULSE]: C.IMPULSE,
  [READ.DOWN_IMPULSE]: C.IMPULSE,
  [READ.UP_HOLDING]: C.HOLDING,
  [READ.DOWN_HOLDING]: C.HOLDING,
  [READ.PULLBACK_IN_UP]: C.PULLBACK,
  [READ.BOUNCE_IN_DOWN]: C.PULLBACK,
  [READ.CONSOLIDATING]: C.CONSOLIDATING,
});

const isDir = (d) => d === "UP" || d === "DOWN";
const iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : null);

function relationToActiveMove(direction, activeMove) {
  const R = LIVE_TEN_MINUTE_RELATIONS;
  if (!activeMove || isLaneBuildError(activeMove) || !activeMove.state) return R.ACTIVE_MOVE_UNAVAILABLE;
  if (!isDir(activeMove.state)) return R.NO_ACTIVE_MOVE;
  if (!isDir(direction)) return R.NO_LIVE_DIRECTION;
  return direction === activeMove.state ? R.WITH_ACTIVE_MOVE : R.AGAINST_ACTIVE_MOVE;
}

// Engine 18 flow hook: buyers vs sellers per finished 10m candle from Engine
// 18's per-minute `bar`. Not live yet (#835/#836) -> NOT_AVAILABLE, never 0.
export function liveTenMinuteFlow() {
  return { status: LIVE_TEN_MINUTE_FLOW_NOT_AVAILABLE, reason: "ENGINE18_BAR_NOT_LIVE", source: "engine18.bar" };
}

const fmt = (x) => (Number.isFinite(x) ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "?");

// #913: RANGE check. The box comes from the shared detector (finished 30m
// bars, plus finished 5m closes after them). The finished 10m closes after the
// newest finished 30m bar are checked here too, so a 10m close outside the box
// ends RANGE even when the 5m bars were not available to the detector.
export function liveTenMinuteRange({ range = null, bars10m = [], now = Date.now() } = {}) {
  if (!range || isLaneBuildError(range)) return { inRange: false, reason: "NO_RANGE_READ" };
  if (range.state !== RANGE_STATES.RANGING) return { inRange: false, reason: range.reason ?? range.state ?? "NOT_RANGING" };
  const from = Date.parse(range.lastFinished30mBarTime ?? "") + 30 * 60 * 1000;
  const out = Number.isFinite(from)
    ? finishedBars(bars10m, "10m", now).find((b) => b.time >= from && (b.close > range.high || b.close < range.low))
    : null;
  if (out) {
    return { inRange: false, reason: "CLOSED_OUTSIDE_BOX_10M", closedOutside: { side: out.close > range.high ? "ABOVE" : "BELOW", barTime: iso(out.time), close: out.close } };
  }
  return { inRange: true, reason: null };
}

const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

// #931: is the read's impulse a real move? Finished 10m bars only, up to the
// read's newest finished bar (never a later or forming bar).
export function liveTenMinuteImpulseCheck({ direction, bars10m = [], latestBarTime = null, now = Date.now() } = {}) {
  const R = IMPULSE_CHECK_REASONS;
  const latestMs = Date.parse(latestBarTime ?? "");
  const bars = finishedBars(bars10m, "10m", now)
    .filter((b) => Number.isFinite(b.high) && Number.isFinite(b.low) && Number.isFinite(b.close))
    .filter((b) => !Number.isFinite(latestMs) || b.time <= latestMs);
  const cur = bars.at(-1);
  const prior = bars.slice(0, -1);
  const base = { passed: false, direction, constants: { typicalMult: IMPULSE_TYPICAL_MULT, typicalBars: IMPULSE_TYPICAL_BARS, breakBars: IMPULSE_BREAK_BARS } };
  if (!cur || (Number.isFinite(latestMs) && cur.time !== latestMs) || prior.length < IMPULSE_TYPICAL_BARS) {
    return { ...base, reason: R.NOT_ENOUGH_10M_BARS, barTime: iso(cur?.time) };
  }
  const typicalBars = prior.slice(-IMPULSE_TYPICAL_BARS);
  const typical = typicalBars.reduce((s, b) => s + (b.high - b.low), 0) / typicalBars.length;
  const needPts = IMPULSE_TYPICAL_MULT * typical;
  const up = direction === "UP";
  const movePts = (cur.close - prior.at(-1).close) * (up ? 1 : -1);
  const hour = prior.slice(-IMPULSE_BREAK_BARS);
  const breakLevel = up ? Math.max(...hour.map((b) => b.high)) : Math.min(...hour.map((b) => b.low));
  const broke = up ? cur.close > breakLevel : cur.close < breakLevel;
  const bigEnough = movePts >= needPts;
  return {
    ...base,
    passed: bigEnough && broke,
    reason: !bigEnough ? R.MOVE_SMALLER_THAN_TYPICAL_10M : !broke ? R.NO_BREAK_OF_LAST_HOUR : R.REAL_MOVE,
    barTime: iso(cur.time),
    close: cur.close,
    movePts: r2(movePts),
    typical10mRangePts: r2(typical),
    needPts: r2(needPts),
    breakLevel,
    closeBrokeLastHour: broke,
  };
}

export function buildEngine29LiveTenMinuteCard({
  read = null, // this build's v2 live 10m read (marketCharacter.vnext.liveTenMinute)
  activeMove = null, // this build's ES Active Move card (vnext.cards.activeMove)
  now = Date.now(),
  sessionOpen = isEsGlobexSessionOpen,
  range = null, // #913: this build's shared range detector result
  bars10m = [], // #913: the same ES 10m bars the read used (finished ones only are used)
} = {}) {
  const readOk = Boolean(read) && !isLaneBuildError(read) && read.schema === ENGINE29_V2_LIVE_SCHEMA;
  const mapped = readOk ? STATE_FROM_READ[read.state] : undefined;
  // #931: the read's IMPULSE must be a real move (size + break), else HOLDING.
  const impulseCheck = mapped === C.IMPULSE
    ? liveTenMinuteImpulseCheck({ direction: read.direction, bars10m, latestBarTime: read.latestCompletedBarTime, now })
    : null;
  const underlying = impulseCheck && !impulseCheck.passed ? C.HOLDING : mapped ?? C.UNAVAILABLE;
  const rangeCheck = underlying !== C.UNAVAILABLE ? liveTenMinuteRange({ range, bars10m, now }) : { inRange: false, reason: "READ_UNAVAILABLE" };
  const state = rangeCheck.inRange ? C.RANGE : underlying;
  const unavailableReason = !read ? "NO_LIVE_10M_READ"
    : !readOk ? "LIVE_10M_READ_UNAVAILABLE"
    : mapped === undefined ? "UNKNOWN_READ_STATE"
    : state === C.UNAVAILABLE ? (read.reason ?? "LIVE_10M_READ_UNAVAILABLE")
    : null;

  const direction = state !== C.UNAVAILABLE && isDir(read.direction) ? read.direction : null;
  const latestTime = readOk && read.latestCompletedBarTime ? Date.parse(read.latestCompletedBarTime) : NaN;
  // Finished 10m bars missing during Globex hours only (#848; labelling).
  const missing = missingSessionSlots(latestTime, Number(now), "10m", sessionOpen);
  const staleReason = !Number.isFinite(latestTime) ? "NO_FINISHED_10M_BARS"
    : missing >= LIVE_TEN_MINUTE_STALE_MISSING_BARS ? "FINISHED_10M_BARS_MISSING"
    : null;
  const activeMoveOk = Boolean(activeMove) && !isLaneBuildError(activeMove);

  return {
    schema: ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA,
    shadowOnly: true,
    evaluatedAt: new Date(now).toISOString(),
    state,
    direction,
    unavailableReason,
    readState: readOk ? read.state ?? null : null,
    // #913: what the card would read without the RANGE check (after the #931
    // impulse check).
    underlyingState: underlying,
    // #931: why a read impulse is / is not shown as IMPULSE (null when the read is no impulse).
    impulseCheck,
    range: rangeCheck.inRange
      ? { high: range.high, low: range.low, since: range.since, bars: range.bars, text: `RANGE — chopping ${fmt(range.low)}–${fmt(range.high)}` }
      : null,
    rangeCheck: { inRange: rangeCheck.inRange, reason: rangeCheck.reason, closedOutside: rangeCheck.closedOutside ?? null },
    reasonCode: readOk ? read.reason ?? null : null,
    lastFinished10mBarTime: iso(latestTime),
    stale: staleReason !== null,
    staleReason,
    freshness: {
      lastFinished10mBarTime: iso(latestTime),
      ageMs: Number.isFinite(latestTime) ? Number(now) - (latestTime + TEN_MIN_MS) : null,
      missingSessionBars: missing,
      completedBars: readOk ? read.completedBars ?? null : null,
    },
    relationToActiveMove: relationToActiveMove(direction, activeMove),
    activeMove: {
      state: activeMoveOk ? activeMove.state ?? null : null,
      stale: activeMoveOk ? activeMove.stale === true : null,
    },
    directionSince: readOk ? read.directionSince ?? null : null,
    metrics: readOk && read.metrics
      ? {
        es10mPct: read.metrics.es10mPct ?? null,
        es20mPct: read.metrics.es20mPct ?? null,
        material10m: read.metrics.material10m === true,
        material20m: read.metrics.material20m === true,
        directionFlipsLast2h: read.metrics.directionFlipsLast2h ?? null,
      }
      : null,
    consolidation: readOk && read.consolidation ? read.consolidation : { active: false },
    flow: liveTenMinuteFlow(),
  };
}

export default buildEngine29LiveTenMinuteCard;
