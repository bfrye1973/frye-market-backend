// Engine 29 v2 — Levels & Traps card, SHADOW ONLY (issue #828, card 5 of the
// locked card rebuild plan; owner decisions Dec 12 "Card rebuild decisions").
//
// Owner definitions (word for word, ENGINE29.md):
//   - REJECTION: price comes up to a level, does not get past it, and turns
//     back. Nobody is trapped; the level held -> REJECTED (information).
//   - TRAP: price breaks past the level by ANY amount, then a 5m candle closes
//     back inside -> BUYERS_TRAPPED (above a high / resistance) or
//     SELLERS_TRAPPED (below a low / support).
//
// Two jobs (owner):
//   1. Always on (chart + learning): levels = pre-market high/low, session
//      high/low, last finished 5m swing highs/lows, Engine 22 Submicro levels
//      (same contract only), 1h swing highs/lows of the last 24 trading hours
//      (#848: the last 24 finished 1h bars, not 24 clock hours) and the
//      prior full Globex session's high/low (owner Dec 13 10:56 AZ), and
//      Engine 18 liquidity lines (`engine18_line`, owner Dec 13 10:58 AZ,
//      #833: same contract, never before firstSeenT). Every trap /
//      rejection is an event in a log; with an Engine 18 read, each event
//      carries `engine18Proof` (lines at the level, currentRead per minute,
//      gap labels). Proof is evidence only: it never decides an event.
//   2. In zone (warning flags): only while the Engine 26 zone gate says price
//      is in an owner zone. Levels add that zone's edges and midline; a trap at
//      a level inside the zone sets LONG_RISK (buyers trapped) / SHORT_RISK
//      (sellers trapped). Evidence only: nobody reads the flags yet.
//
// Relation to the move (#856, owner Dec 14 10:36 AZ): every event carries
// `relationToMove` from the ES Active Move card's state AT THE EVENT BAR'S
// CLOSE (point in time, activeMoveStateAt; no lookahead):
//   - WITH_MOVE: the trap / rejection points the same way as the move
//     (BUYERS_TRAPPED or a resistance rejection during a DOWN move, mirror UP)
//   - AGAINST_MOVE: it points against the move (e.g. SELLERS_TRAPPED during a
//     DOWN move) -> trap `strength: WEAK`; it sets no LONG_RISK / SHORT_RISK
//     by itself (`warningSuppressed: AGAINST_MOVE`)
//   - NO_ACTIVE_MOVE: the card showed NONE at that bar
//   - MOVE_UNKNOWN: no Active Move card, or the bar is before the card's
//     known history (e.g. first build after lost memory); treated as today
//     (NORMAL, warns), with `moveStateReason`.
// Traps get `strength` (WEAK for AGAINST_MOVE, NORMAL otherwise); rejections
// get the relation only.
//
// How a bar is read (finished ES 5m bars from the foundations, no new data
// call, no lookahead):
//   - Levels for a bar are the levels as they stood when that bar opened
//     (recent levels from bars finished before it; a Submicro card only once
//     published; zone levels only for live bars, see LIVE_BAR_MAX_AGE_MS).
//   - Side comes from the previous finished close: a level above it is
//     resistance, a level below it is support.
//   - Each 5m bar is processed once (last processed bar time is kept), so a
//     poke is counted once, and one level has at most one open break.
//
// Two-stage traps (#868, owner Dec 14 2026 11:51 AZ; rules in trapTwoStage.js):
// a 5m close back inside is a candidate; key levels only, break >= 2.0 pts,
// one trap per bar per side (levels within 1.0 pt merged), 30 min cooldown per
// level cluster and side. Stage 1 (5m) = state POSSIBLE; stage 2 = the finished
// 10m bar that holds it closes back inside (CONFIRMED) or not (CANCELLED).
// Every trap event carries `state`, `trapId`, `session` (RTH / OVERNIGHT) and
// `breakPts`. LONG_RISK / SHORT_RISK come only from CONFIRMED in-zone traps.
// Rejections are unchanged.
//
// Evidence only: no buy / sell / entry words, no vote. Engine 4 owns the
// volume vote; Engine 6 owns trade permission.

import { finishedBars, ENGINE29_TIMEFRAME_MS } from "./finishedBars.js";
import { buildRecentLevels, globexSessionStartMs, SWING_STRENGTH } from "./recentLevels.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";
import { engine18LinesAt, engine18ProofFor, summarizeEngine18ForCard, ENGINE18_LINE_SOURCE } from "./engine18Levels.js";
import { activeMoveStateAt } from "./buildEsActiveMove.js";
import {
  MIN_BREAK_PTS, LEVEL_CLUSTER_PTS, TRAP_COOLDOWN_MS, TRAP_KEY_LEVEL_SOURCES, TRAP_RULE, TRAP_STATES,
  DROPPED_TRAPS_MAX, filterTrapCandidates, droppedRow, emptyTrapFilterCounts, trapSessionOf,
  tenMinuteBarStart, isSecondHalfOfTenMinute, breakPtsOf, OVERNIGHT_PREMARKET_SOURCES, overnightPremarketAt,
} from "./trapTwoStage.js";

export {
  OVERNIGHT_PREMARKET_SOURCES, OVERNIGHT_WINDOW_AZ, PREMARKET_WINDOW_AZ, overnightPremarketAt,
  MIN_BREAK_PTS, LEVEL_CLUSTER_PTS, TRAP_COOLDOWN_MS, TRAP_KEY_LEVEL_SOURCES, TRAP_RULE, TRAP_STATES, TRAP_SESSIONS, DROP_REASONS,
} from "./trapTwoStage.js";

export const ENGINE29_V2_LEVELS_TRAPS_SCHEMA = "engine29.vnext.levelsTraps.v1";
export const ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA = "engine29.vnext.levelsTraps.memory.v1";

// "Up to a level" for a REJECTION: the bar's high (resistance) / low (support)
// came within this many points of the level without getting past it, and the
// bar closed back more than this distance away from the level. 1.0 pt = 4 ES
// ticks (~0.014 % at 7,200). Logged on every event so the Tracker can tune it.
export const TOUCH_DISTANCE_PTS = 1.0;

// A break stays open for a close back inside on the poke bar itself or on any
// of the next N finished 5m bars (N = 3 -> up to 15 min after the poke bar).
// After that the break is treated as held and dropped (no trap). Logged as
// barsToCloseBack on every trap so the Tracker can tune it.
export const TRAP_CLOSE_BACK_WINDOW_BARS = 3;

// A LONG_RISK / SHORT_RISK warning ends at the first of:
//   - a finished 5m bar closes beyond the trapped extreme (the poke's high for
//     buyers trapped, low for sellers trapped): the trap is undone;
//   - WARNING_EXPIRY_BARS finished 5m bars after the trap bar (30 min);
//   - a contract change.
export const WARNING_EXPIRY_BARS = 6;

// Zone gate and Submicro cards without a publish time are read "now". They are
// applied only to bars that finished within this age (the build runs every
// ~3 min), never to older catch-up bars (no lookahead).
export const LIVE_BAR_MAX_AGE_MS = 10 * 60 * 1000;

// 1h swing highs / lows (owner Dec 13): finished ES 1h bars (the anchor's 1h
// bars, no new data call), swing strength as on 5m, swings from the last 24
// TRADING hours (#848): the most recent 24 finished 1h bars of the contract.
// Bars are counted, not clock time, so the weekend and the daily 17:00-18:00
// ET break (no bars) are skipped. If the contract has fewer finished 1h bars
// (e.g. right after a roll) what exists is used and `h1WindowShort` says so.
export const H1_SWING_LOOKBACK_BARS = 24;
// Prior session high / low: only when the 5m bars cover the prior session from
// (near) its 18:00 ET open; otherwise skipped with a reason.
export const PRIOR_SESSION_START_TOLERANCE_MS = 30 * 60 * 1000;

export const EVENT_LOG_MAX = 500;
export const PUBLISHED_EVENTS_MAX = 20;
export const RECENTLY_CLEARED_MAX = 10;

export const LEVELS_TRAPS_EVENT_TYPES = Object.freeze({
  BUYERS_TRAPPED: "BUYERS_TRAPPED",
  SELLERS_TRAPPED: "SELLERS_TRAPPED",
  REJECTED: "REJECTED",
});

export const LEVELS_TRAPS_WARNINGS = Object.freeze({
  LONG_RISK: "LONG_RISK", // in-zone BUYERS_TRAPPED
  SHORT_RISK: "SHORT_RISK", // in-zone SELLERS_TRAPPED
});

// #856: relation of an event to the ES Active Move at the event bar's close.
export const MOVE_RELATIONS = Object.freeze({
  WITH_MOVE: "WITH_MOVE",
  AGAINST_MOVE: "AGAINST_MOVE",
  NO_ACTIVE_MOVE: "NO_ACTIVE_MOVE",
  MOVE_UNKNOWN: "MOVE_UNKNOWN",
});

export const TRAP_STRENGTHS = Object.freeze({ WEAK: "WEAK", NORMAL: "NORMAL" });

export const LEVEL_SOURCES = Object.freeze({
  PREMARKET_HIGH: "PREMARKET_HIGH",
  PREMARKET_LOW: "PREMARKET_LOW",
  SESSION_HIGH: "SESSION_HIGH",
  SESSION_LOW: "SESSION_LOW",
  SWING_HIGH: "SWING_HIGH_5M",
  SWING_LOW: "SWING_LOW_5M",
  SUBMICRO: "ENGINE22_SUBMICRO",
  ZONE_EDGE_LOW: "ZONE_EDGE_LOW",
  ZONE_EDGE_HIGH: "ZONE_EDGE_HIGH",
  ZONE_MIDLINE: "ZONE_MIDLINE",
  H1_SWING: "h1_swing", // owner tag (Dec 13)
  PRIOR_SESSION: "prior_session", // owner tag (Dec 13)
  ENGINE18_LINE: ENGINE18_LINE_SOURCE, // owner Dec 13 10:58 AZ (#833)
  // #868 follow-up (owner Dec 14): owner windows, key levels for traps
  OVERNIGHT_HIGH: OVERNIGHT_PREMARKET_SOURCES.OVERNIGHT_HIGH,
  OVERNIGHT_LOW: OVERNIGHT_PREMARKET_SOURCES.OVERNIGHT_LOW,
  CASH_PREMARKET_HIGH: OVERNIGHT_PREMARKET_SOURCES.PREMARKET_HIGH,
  CASH_PREMARKET_LOW: OVERNIGHT_PREMARKET_SOURCES.PREMARKET_LOW,
});

const BAR_MS = ENGINE29_TIMEFRAME_MS["5m"];
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const toMs = (t) => {
  if (t === null || t === undefined || t === "") return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : Date.parse(String(t));
};
const r2 = (x) => Math.round(x * 100) / 100;
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const levelKey = (price) => r2(price).toFixed(2);

// ---------- levels ----------

function zonesContaining(zoneGate, price) {
  if (!zoneGate?.available || zoneGate.inZone !== true) return [];
  return (zoneGate.zones || []).filter((z) => fin(z.low) && fin(z.high) && price >= z.low && price <= z.high);
}

// 1h swing highs / lows confirmed by `barTime` (finished 1h bars only), set in
// the last H1_SWING_LOOKBACK_BARS finished 1h bars before it (trading hours,
// #848). Same swing rule as the 5m swings; a swing's left-side bars may be
// older than the window, its right-side bars are always finished.
export function h1SwingWindowAt(bars1h, barTime, n = SWING_STRENGTH) {
  const bars = finishedBars(bars1h, "1h", barTime).filter((b) => fin(b.high) && fin(b.low));
  const start = Math.max(0, bars.length - H1_SWING_LOOKBACK_BARS);
  const swings = [];
  for (let i = Math.max(n, start); i < bars.length - n; i += 1) {
    const side = [...bars.slice(i - n, i), ...bars.slice(i + 1, i + 1 + n)];
    if (side.every((b) => bars[i].high > b.high)) swings.push({ price: bars[i].high, kind: "HIGH", at: iso(bars[i].time) });
    if (side.every((b) => bars[i].low < b.low)) swings.push({ price: bars[i].low, kind: "LOW", at: iso(bars[i].time) });
  }
  return {
    swings,
    lookbackBars: H1_SWING_LOOKBACK_BARS,
    barsInWindow: bars.length - start,
    h1WindowShort: bars.length < H1_SWING_LOOKBACK_BARS,
    windowFrom: bars.length ? iso(bars[start].time) : null,
    windowTo: bars.length ? iso(bars.at(-1).time + ENGINE29_TIMEFRAME_MS["1h"]) : null,
  };
}

export function h1SwingLevelsAt(bars1h, barTime, n = SWING_STRENGTH) {
  return h1SwingWindowAt(bars1h, barTime, n).swings;
}

// High / low of the last full Globex session before the one that contains
// `barTime`, from the same 5m bars (one contract: the provider returns that
// contract's own bars). Skipped with a reason when not covered.
export function priorSessionAt(bars, barTime) {
  const start = globexSessionStartMs(barTime);
  const before = bars.filter((b) => b.time < start && fin(b.high) && fin(b.low));
  if (!before.length) return { available: false, reason: "PRIOR_SESSION_NOT_IN_BARS" };
  const priorStart = globexSessionStartMs(before.at(-1).time);
  const session = before.filter((b) => b.time >= priorStart);
  if (session[0].time - priorStart > PRIOR_SESSION_START_TOLERANCE_MS) {
    return { available: false, reason: "PRIOR_SESSION_INCOMPLETE", sessionStart: iso(priorStart) };
  }
  let high = session[0], low = session[0];
  for (const b of session) { if (b.high > high.high) high = b; if (b.low < low.low) low = b; }
  return { available: true, reason: null, sessionStart: iso(priorStart), high: high.high, highAt: iso(high.time), low: low.low, lowAt: iso(low.time), barCount: session.length };
}

// The level set as it stood when the bar at `barTime` opened.
// Engine 18 lines (#833): only when an Engine 18 read is given, same contract
// as the bars, from the latest record at or before the bar's open.
export function levelsAt({ bars, barTime, submicro = null, zoneGate = null, live = false, bars1h = null, engine18 = null, contract = null }) {
  const map = new Map();
  const add = (price, source, engine18Line = null) => {
    if (!fin(price)) return;
    const key = levelKey(price);
    const row = map.get(key) || { key, price: r2(price), sources: [] };
    if (!row.sources.includes(source)) row.sources.push(source);
    if (engine18Line) (row.engine18Lines ||= []).push(engine18Line);
    map.set(key, row);
  };
  const recent = buildRecentLevels({ bars5m: bars, now: barTime });
  add(recent.preMarket?.high, LEVEL_SOURCES.PREMARKET_HIGH);
  add(recent.preMarket?.low, LEVEL_SOURCES.PREMARKET_LOW);
  add(recent.session?.high, LEVEL_SOURCES.SESSION_HIGH);
  add(recent.session?.low, LEVEL_SOURCES.SESSION_LOW);
  const onpm = overnightPremarketAt(bars, barTime);
  if (onpm.overnight.available) {
    add(onpm.overnight.high, LEVEL_SOURCES.OVERNIGHT_HIGH);
    add(onpm.overnight.low, LEVEL_SOURCES.OVERNIGHT_LOW);
  }
  if (onpm.premarket.available) {
    add(onpm.premarket.high, LEVEL_SOURCES.CASH_PREMARKET_HIGH);
    add(onpm.premarket.low, LEVEL_SOURCES.CASH_PREMARKET_LOW);
  }
  for (const s of recent.swingHighs) add(s.price, LEVEL_SOURCES.SWING_HIGH);
  for (const s of recent.swingLows) add(s.price, LEVEL_SOURCES.SWING_LOW);
  if (Array.isArray(bars1h) && bars1h.length) {
    for (const s of h1SwingLevelsAt(bars1h, barTime)) add(s.price, LEVEL_SOURCES.H1_SWING);
  }
  const prior = priorSessionAt(bars, barTime);
  if (prior.available) {
    add(prior.high, LEVEL_SOURCES.PRIOR_SESSION);
    add(prior.low, LEVEL_SOURCES.PRIOR_SESSION);
  }
  if (submicroUsableFor(submicro, barTime, live)) {
    for (const l of submicro.levels) add(Number(l.price), LEVEL_SOURCES.SUBMICRO);
  }
  if (engine18) {
    for (const l of engine18LinesAt(engine18, barTime, contract).lines) add(l.price, LEVEL_SOURCES.ENGINE18_LINE, l);
  }
  if (live && zoneGate?.available && zoneGate.inZone === true) {
    for (const z of zoneGate.zones || []) {
      add(z.low, LEVEL_SOURCES.ZONE_EDGE_LOW);
      add(z.high, LEVEL_SOURCES.ZONE_EDGE_HIGH);
      add(z.midline, LEVEL_SOURCES.ZONE_MIDLINE);
    }
  }
  return [...map.values()].sort((a, b) => a.price - b.price);
}

function submicroUsableFor(submicro, barTime, live) {
  if (!submicro?.available || !Array.isArray(submicro.levels) || !submicro.levels.length) return false;
  const published = toMs(submicro.publishedAt);
  return Number.isFinite(published) ? published <= barTime : live;
}

// ---------- one bar ----------

function trapEvent({ pending, bar, contract, live, zoneGate, now }) {
  const above = pending.direction === "ABOVE";
  const zones = live ? zonesContaining(zoneGate, pending.price) : [];
  const inZone = !live || !zoneGate?.available ? null : zones.length > 0;
  const type = above ? LEVELS_TRAPS_EVENT_TYPES.BUYERS_TRAPPED : LEVELS_TRAPS_EVENT_TYPES.SELLERS_TRAPPED;
  return {
    id: `${contract}:${pending.key}:${above ? "RES" : "SUP"}:${iso(pending.pokeBarTime)}`,
    type,
    barTime: iso(bar.time),
    barCloseTime: iso(bar.time + BAR_MS),
    level: pending.price,
    levelSources: pending.sources,
    side: above ? "RESISTANCE" : "SUPPORT",
    pokeBarTime: iso(pending.pokeBarTime),
    pokeExtreme: pending.extreme,
    pastLevelPts: r2(Math.abs(pending.extreme - pending.price)),
    close: bar.close,
    closeBackInsidePts: r2(Math.abs(pending.price - bar.close)),
    barsToCloseBack: pending.barsAfterPoke,
    touchDistancePts: TOUCH_DISTANCE_PTS,
    inZone,
    zoneIds: zones.map((z) => z.id),
    warning: inZone ? (above ? LEVELS_TRAPS_WARNINGS.LONG_RISK : LEVELS_TRAPS_WARNINGS.SHORT_RISK) : null,
    contract,
    live,
    detectedAt: iso(now),
  };
}

function rejectionEvent({ level, side, bar, contract, live, zoneGate, now }) {
  const resistance = side === "RESISTANCE";
  const zones = live ? zonesContaining(zoneGate, level.price) : [];
  const nearest = resistance ? bar.high : bar.low;
  return {
    id: `${contract}:${level.key}:${resistance ? "RES" : "SUP"}:REJ:${iso(bar.time)}`,
    type: LEVELS_TRAPS_EVENT_TYPES.REJECTED,
    barTime: iso(bar.time),
    barCloseTime: iso(bar.time + BAR_MS),
    level: level.price,
    levelSources: level.sources,
    side,
    nearestPrice: nearest,
    distanceToLevelPts: r2(Math.abs(level.price - nearest)),
    close: bar.close,
    closeAwayPts: r2(Math.abs(level.price - bar.close)),
    touchDistancePts: TOUCH_DISTANCE_PTS,
    inZone: !live || !zoneGate?.available ? null : zones.length > 0,
    zoneIds: zones.map((z) => z.id),
    warning: null,
    contract,
    live,
    detectedAt: iso(now),
  };
}

// #856: which way an event points. A trap or rejection at resistance
// (BUYERS_TRAPPED / resistance REJECTED) points DOWN; at support, UP.
const pointsDirection = (e) => (e.side === "RESISTANCE" ? "DOWN" : "UP");

// Best price of the move on the finished 5m bars from the start bar's close
// through the event bar (labelled partial when the bars start later).
function moveSoFar(segment, bars, bar) {
  const up = segment.direction === "UP";
  const sign = up ? 1 : -1;
  const startPrice = fin(segment.startPrice) ? segment.startPrice : null;
  const from = toMs(segment.startBarTime) + ENGINE29_TIMEFRAME_MS["30m"];
  let best = null;
  if (Number.isFinite(from)) {
    for (const b of bars) {
      if (b.time < from || b.time > bar.time) continue;
      const p = up ? b.high : b.low;
      if (fin(p) && (best === null || (up ? p > best : p < best))) best = p;
    }
  }
  return {
    direction: segment.direction,
    establishedBarTime: segment.establishedBarTime,
    startPrice,
    startBarTime: segment.startBarTime,
    pointsSoFar: startPrice === null ? null : r2(sign * (bar.close - startPrice)),
    bestSoFar: best,
    startToBestPts: startPrice === null || best === null ? null : r2(sign * (best - startPrice)),
    bestFromPartialBars: !Number.isFinite(from) || !bars.length || bars[0].time > from,
  };
}

// #856: relation to the Active Move at the event bar's close (point in time).
// Mutates the new event before its warning is applied.
function applyMoveRelation(e, { activeMove, bar, bars, contract }) {
  const at = activeMoveStateAt(activeMove, bar.time + BAR_MS, contract);
  let relation = MOVE_RELATIONS.MOVE_UNKNOWN;
  if (at.known && (at.state === "UP" || at.state === "DOWN")) {
    relation = at.state === pointsDirection(e) ? MOVE_RELATIONS.WITH_MOVE : MOVE_RELATIONS.AGAINST_MOVE;
  } else if (at.known) relation = MOVE_RELATIONS.NO_ACTIVE_MOVE;
  e.relationToMove = relation;
  e.moveStateAt = iso(bar.time + BAR_MS);
  e.moveStateReason = at.reason;
  e.moveStateStale = at.stale === true;
  e.move = at.known && at.segment ? moveSoFar(at.segment, bars, bar) : null;
  if (e.type === LEVELS_TRAPS_EVENT_TYPES.REJECTED) return e;
  e.strength = relation === MOVE_RELATIONS.AGAINST_MOVE ? TRAP_STRENGTHS.WEAK : TRAP_STRENGTHS.NORMAL;
  e.warningSuppressed = null;
  if (relation === MOVE_RELATIONS.AGAINST_MOVE && e.warning) {
    e.warningSuppressed = MOVE_RELATIONS.AGAINST_MOVE;
    e.suppressedWarning = e.warning;
    e.warning = null;
  }
  return e;
}

function warningFrom(event, bar) {
  return {
    warning: event.warning,
    eventId: event.id,
    eventType: event.type,
    level: event.level,
    trappedExtreme: event.pokeExtreme,
    setBarTime: iso(bar.time),
    barsSince: 0,
    expiresAfterBars: WARNING_EXPIRY_BARS,
    zoneIds: event.zoneIds,
  };
}

// Warnings set on earlier bars: undone by a close beyond the trapped extreme,
// or expired after WARNING_EXPIRY_BARS finished bars.
function ageWarnings(warnings, bar, cleared) {
  const keep = [];
  for (const w of warnings) {
    if (toMs(w.setBarTime) >= bar.time) { keep.push(w); continue; }
    const next = { ...w, barsSince: w.barsSince + 1 };
    const undone = w.warning === LEVELS_TRAPS_WARNINGS.LONG_RISK ? bar.close > w.trappedExtreme : bar.close < w.trappedExtreme;
    if (undone) cleared.push({ ...next, clearedBarTime: iso(bar.time), clearReason: "CLOSED_BEYOND_TRAPPED_EXTREME" });
    else if (next.barsSince >= WARNING_EXPIRY_BARS) cleared.push({ ...next, clearedBarTime: iso(bar.time), clearReason: "EXPIRED_AFTER_N_BARS" });
    else keep.push(next);
  }
  return keep;
}

// #868 stage 2: the 10m bar holding a POSSIBLE trap's 5m bar finished with
// this bar (its 2nd 5m bar). Zone / warning read at this bar (live only).
function stageTwoEvent({ a, bar, contract, live, zoneGate, now }) {
  const above = a.side === "RESISTANCE";
  const extreme = above ? Math.max(a.pokeExtreme, bar.high) : Math.min(a.pokeExtreme, bar.low);
  const inside = above ? bar.close < a.level : bar.close > a.level;
  const zones = live ? zonesContaining(zoneGate, a.level) : [];
  const inZone = !live || !zoneGate?.available ? null : zones.length > 0;
  const state = inside ? TRAP_STATES.CONFIRMED : TRAP_STATES.CANCELLED;
  return {
    id: `${a.trapId}:${state}`,
    trapId: a.trapId,
    trapRule: TRAP_RULE,
    state,
    type: a.type,
    barTime: iso(bar.time),
    barCloseTime: iso(bar.time + BAR_MS),
    level: a.level,
    levelSources: a.levelSources,
    side: a.side,
    pokeBarTime: a.pokeBarTime,
    pokeExtreme: extreme,
    pastLevelPts: r2(Math.abs(extreme - a.level)),
    breakPts: a.breakPts,
    possibleBarTime: a.possibleBarTime,
    tenMinuteBarTime: iso(tenMinuteBarStart(bar.time)),
    tenMinuteClose: bar.close,
    confirmedSameBar: false,
    close: bar.close,
    closeBackInsidePts: inside ? r2(Math.abs(a.level - bar.close)) : null,
    cancelReason: inside ? null : (bar.close === a.level ? "TEN_MINUTE_CLOSED_AT_LEVEL" : "TEN_MINUTE_CLOSED_BEYOND_LEVEL"),
    closeBeyondPts: inside ? null : r2(Math.abs(bar.close - a.level)),
    mergedLevels: a.mergedLevels,
    session: a.session,
    touchDistancePts: TOUCH_DISTANCE_PTS,
    inZone,
    zoneIds: zones.map((z) => z.id),
    warning: inside && inZone ? (above ? LEVELS_TRAPS_WARNINGS.LONG_RISK : LEVELS_TRAPS_WARNINGS.SHORT_RISK) : null,
    contract,
    live,
    detectedAt: iso(now),
  };
}

// #868 stage 1: a candidate that passed the filter becomes POSSIBLE (or
// CONFIRMED on the same bar when the bar is the 2nd 5m bar of its 10m bar).
function stageOne(c, bar) {
  const trapId = c.id;
  const sameBar = isSecondHalfOfTenMinute(bar.time);
  const state = sameBar ? TRAP_STATES.CONFIRMED : TRAP_STATES.POSSIBLE;
  c.id = `${trapId}:${state}`;
  c.trapId = trapId;
  c.trapRule = TRAP_RULE;
  c.state = state;
  c.breakPts = breakPtsOf(c);
  c.possibleBarTime = iso(bar.time);
  c.tenMinuteBarTime = iso(tenMinuteBarStart(bar.time));
  c.tenMinuteClose = sameBar ? bar.close : null;
  c.confirmedSameBar = sameBar;
  c.session = trapSessionOf(bar.time);
  if (!sameBar) c.warning = null; // warnings only from CONFIRMED traps
  return c;
}

function processBar({ bar, prev, bars, bars1h, st, submicro, zoneGate, contract, live, now, engine18, activeMove }) {
  const events = [];
  st.warnings = ageWarnings(st.warnings, bar, st.cleared);

  // 0. #868 stage 2: POSSIBLE traps whose 10m bar this bar finishes.
  const waiting = [];
  for (const a of st.awaiting) {
    if (a.confirmBarTime > bar.time) { waiting.push(a); continue; }
    if (a.confirmBarTime < bar.time) { st.filter.possibleNoTenMinuteBar += 1; continue; } // its 2nd 5m bar is missing
    const e = stageTwoEvent({ a, bar, contract, live, zoneGate, now });
    st.filter[e.state === TRAP_STATES.CONFIRMED ? "confirmed" : "cancelled"] += 1;
    events.push(e);
  }
  st.awaiting = waiting;

  // 1. Open breaks (from earlier bars): a close back inside -> trap candidate.
  const candidates = [];
  const stillOpen = [];
  for (const p of st.pending) {
    const above = p.direction === "ABOVE";
    const next = { ...p, barsAfterPoke: p.barsAfterPoke + 1, extreme: above ? Math.max(p.extreme, bar.high) : Math.min(p.extreme, bar.low) };
    const back = above ? bar.close < p.price : bar.close > p.price;
    if (back) candidates.push(trapEvent({ pending: next, bar, contract, live, zoneGate, now }));
    else if (next.barsAfterPoke < TRAP_CLOSE_BACK_WINDOW_BARS) stillOpen.push(next);
    else st.breaksHeld += 1;
  }
  st.pending = stillOpen;

  // 2. New pokes and rejections at the levels as they stood when the bar opened.
  if (prev && fin(bar.high) && fin(bar.low)) {
    const open = new Set(st.pending.map((p) => p.key));
    for (const done of candidates) open.add(levelKey(done.level)); // same level, same bar: counted once
    const runs = {};
    for (const level of levelsAt({ bars, barTime: bar.time, submicro, zoneGate, live, bars1h, engine18, contract })) {
      if (open.has(level.key) || prev.close === level.price) continue;
      const resistance = prev.close < level.price;
      const past = resistance ? bar.high > level.price : bar.low < level.price;
      if (past) {
        const pending = {
          key: level.key, price: level.price, sources: level.sources,
          direction: resistance ? "ABOVE" : "BELOW", pokeBarTime: bar.time,
          extreme: resistance ? bar.high : bar.low, barsAfterPoke: 0,
        };
        const back = resistance ? bar.close < level.price : bar.close > level.price;
        if (back) candidates.push(trapEvent({ pending, bar, contract, live, zoneGate, now }));
        else st.pending.push(pending);
        continue;
      }
      const gap = resistance ? level.price - bar.high : bar.low - level.price;
      if (gap > TOUCH_DISTANCE_PTS) continue;
      // Touching: one rejection per run of consecutive touching bars.
      const prior = st.touchRuns[level.key];
      const run = prior && prior.lastTouchBarTime === prev.time ? { ...prior } : { rejected: false };
      run.lastTouchBarTime = bar.time;
      const turnedBack = resistance ? bar.close < level.price - TOUCH_DISTANCE_PTS : bar.close > level.price + TOUCH_DISTANCE_PTS;
      if (turnedBack && !run.rejected) {
        events.push(rejectionEvent({ level, side: resistance ? "RESISTANCE" : "SUPPORT", bar, contract, live, zoneGate, now }));
        run.rejected = true;
      }
      runs[level.key] = run;
    }
    st.touchRuns = runs; // only runs touched by this bar can continue
  }

  // 3. #868: candidates -> traps (key level, min break, merge, cooldown).
  st.filter.candidates += candidates.length;
  const f = filterTrapCandidates(candidates, st.cooldowns, bar.time);
  st.cooldowns = f.cooldowns;
  for (const d of f.dropped) {
    st.filter.dropped[d.reason] += 1;
    st.dropped.push(droppedRow(d));
  }
  for (const c of f.traps) {
    const t = stageOne(c, bar);
    st.filter.possible += 1;
    if (t.state === TRAP_STATES.CONFIRMED) st.filter.confirmed += 1;
    else {
      st.awaiting.push({
        trapId: t.trapId, type: t.type, level: t.level, levelSources: t.levelSources, side: t.side,
        pokeBarTime: t.pokeBarTime, pokeExtreme: t.pokeExtreme, breakPts: t.breakPts,
        possibleBarTime: t.possibleBarTime, confirmBarTime: bar.time + BAR_MS,
        mergedLevels: t.mergedLevels, session: t.session,
      });
    }
    events.push(t);
  }

  for (const e of events) applyMoveRelation(e, { activeMove, bar, bars, contract });
  for (const e of events) if (e.warning && live) st.warnings.push(warningFrom(e, bar));
  // #833: Engine 18 proof, evidence only (attached after the event is decided).
  if (engine18) for (const e of events) e.engine18Proof = engine18ProofFor(e, engine18, contract);
  return events;
}

// ---------- card ----------

// The anchor's 1h bars, used only in the same contract as the 5m bars.
// Kept: every finished bar from the session start on, plus the last
// H1_SWING_LOOKBACK_BARS + SWING_STRENGTH bars before it (counted, not clock
// time, #848), so every 5m bar this build processes sees its full 24-trading-hour
// window. Fewer bars than that are all kept.
export function h1BarsFor(bars1h, contract, sessionStart, now) {
  if (!bars1h || !Array.isArray(bars1h.bars) || !bars1h.bars.length) return { bars: [], reason: "H1_BARS_NOT_LOADED", contract: null };
  const c = normalizeEsContract(bars1h.contract);
  if (!c) return { bars: [], reason: "H1_CONTRACT_UNKNOWN", contract: null };
  if (c !== contract) return { bars: [], reason: "H1_CONTRACT_DIFFERS_FROM_5M", contract: c };
  const H = ENGINE29_TIMEFRAME_MS["1h"];
  const all = finishedBars(bars1h.bars, "1h", now).filter((b) => fin(b.high) && fin(b.low));
  const before = all.filter((b) => b.time + H <= sessionStart).length;
  const bars = all.slice(Math.max(0, before - H1_SWING_LOOKBACK_BARS - SWING_STRENGTH));
  return { bars, reason: bars.length ? null : "H1_NO_FINISHED_BARS", contract: c };
}

// Card summary of the 1h swing window at `barTime` (null when no bars).
export function h1SwingsSource(h1, barTime) {
  if (!h1.bars.length) return { available: false, reason: h1.reason };
  const w = Number.isFinite(barTime) ? h1SwingWindowAt(h1.bars, barTime) : null;
  return {
    available: true,
    contract: h1.contract,
    lookbackHours: H1_SWING_LOOKBACK_BARS,
    lookbackBasis: "TRADING_HOURS_FINISHED_1H_BARS",
    barsInWindow: w ? w.barsInWindow : 0,
    h1WindowShort: w ? w.h1WindowShort : true,
    windowFrom: w?.windowFrom ?? null,
    windowTo: w?.windowTo ?? null,
    swings: w ? w.swings : [],
  };
}

// #856: what the relation to the move was read from (card summary).
function activeMoveSource(activeMove) {
  if (!activeMove?.moveHistory) return { available: false, reason: "ACTIVE_MOVE_CARD_UNAVAILABLE" };
  return {
    available: true,
    state: activeMove.state ?? null,
    stale: activeMove.stale === true,
    historyKnownFrom: activeMove.moveHistory.knownFrom ?? null,
    endedMovesKept: (activeMove.moveHistory.ended || []).length,
  };
}

export function freshnessOf(bars5m) {
  const status = bars5m?.freshness?.status ?? null;
  const staleReason = !bars5m ? "ES_5M_NOT_LOADED"
    : bars5m.available !== true ? bars5m.reason || "ES_5M_UNAVAILABLE"
    : status === "STALE" ? "ES_5M_STALE"
    : status === "MISSING" ? "ES_5M_MISSING"
    : null;
  return { status, staleReason };
}

// Trap types count each trap once (its stage-1 event, or a pre-#868 event);
// #868 adds counts by state (stage-2 events) and session.
const isStageOne = (e) => !e.state || e.state === TRAP_STATES.POSSIBLE || e.confirmedSameBar === true;
function sessionCounts(events, sessionStart) {
  const counts = { BUYERS_TRAPPED: 0, SELLERS_TRAPPED: 0, REJECTED: 0 };
  const trapStates = { CONFIRMED: 0, CANCELLED: 0, AWAITING_10M: 0 };
  const trapSessions = { RTH: 0, OVERNIGHT: 0 };
  const resolved = new Set();
  const session = events.filter((e) => toMs(e.barTime) >= sessionStart);
  for (const e of session) if (e.state === TRAP_STATES.CONFIRMED || e.state === TRAP_STATES.CANCELLED) { trapStates[e.state] += 1; resolved.add(e.trapId); }
  for (const e of session) {
    if (counts[e.type] === undefined) continue;
    if (e.type !== LEVELS_TRAPS_EVENT_TYPES.REJECTED && !isStageOne(e)) continue;
    counts[e.type] += 1;
    if (e.state === TRAP_STATES.POSSIBLE && !resolved.has(e.trapId)) trapStates.AWAITING_10M += 1;
    if (e.session) trapSessions[e.session] += 1;
  }
  return { ...counts, trapStates, trapSessions };
}

function addTally(prior, cur) {
  const out = emptyTrapFilterCounts();
  for (const src of [prior, cur]) {
    if (!src) continue;
    for (const k of Object.keys(out)) {
      if (k === "dropped") for (const r of Object.keys(out.dropped)) out.dropped[r] += Number(src.dropped?.[r]) || 0;
      else out[k] += Number(src[k]) || 0;
    }
  }
  return out;
}

function warningSummary(warnings, cleared) {
  return {
    LONG_RISK: warnings.some((w) => w.warning === LEVELS_TRAPS_WARNINGS.LONG_RISK),
    SHORT_RISK: warnings.some((w) => w.warning === LEVELS_TRAPS_WARNINGS.SHORT_RISK),
    active: warnings,
    clearedThisBuild: cleared,
  };
}

export function resolveEngine29LevelsTraps({
  bars5m = null, // foundations' loadEs5mBars result
  submicro = null, // foundations' readSubmicroLevels result
  zoneGate = null, // foundations' readZoneGate result
  bars1h = null, // { bars, contract }: the anchor's finished ES 1h bars (no new data call)
  engine18 = null, // #833: in-process Engine 18 level-record read (readEngine18LevelRecord.js)
  activeMove = null, // #856: this build's ES Active Move card (relation to the move, point in time)
  priorMemory = null,
  now = Date.now(),
} = {}) {
  const mem = priorMemory?.schema === ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA ? priorMemory : null;
  const fresh = freshnessOf(bars5m);
  const base = {
    schema: ENGINE29_V2_LEVELS_TRAPS_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    evaluatedAt: iso(Number(now)),
    constants: {
      touchDistancePts: TOUCH_DISTANCE_PTS,
      trapCloseBackWindowBars: TRAP_CLOSE_BACK_WINDOW_BARS,
      warningExpiryBars: WARNING_EXPIRY_BARS,
      liveBarMaxAgeMs: LIVE_BAR_MAX_AGE_MS,
      trapRule: TRAP_RULE,
      minBreakPts: MIN_BREAK_PTS,
      levelClusterPts: LEVEL_CLUSTER_PTS,
      trapCooldownMs: TRAP_COOLDOWN_MS,
      trapKeyLevelSources: TRAP_KEY_LEVEL_SOURCES,
    },
  };

  // No usable 5m bars: nothing new is read; memory is held, shown as held.
  if (!bars5m || bars5m.available !== true || !normalizeEsContract(bars5m.contract)) {
    const held = mem?.warnings || [];
    return {
      ...base,
      available: false,
      reason: fresh.staleReason || "ES_5M_CONTRACT_UNKNOWN",
      stale: true,
      staleReason: fresh.staleReason || "ES_5M_CONTRACT_UNKNOWN",
      memoryHeld: true,
      contract: mem?.contract ?? null,
      freshness: { es5mStatus: fresh.status, lastProcessedBarTime: mem?.lastProcessedBarTime ?? null },
      warnings: { ...warningSummary(held, []), heldFromMemory: true },
      newEvents: [],
      recentEvents: (mem?.events || []).slice(-PUBLISHED_EVENTS_MAX),
    };
  }

  const contract = normalizeEsContract(bars5m.contract);
  const st = {
    pending: mem?.pending || [],
    touchRuns: mem?.touchRuns || {},
    warnings: mem?.warnings || [],
    cleared: [],
    breaksHeld: 0,
    awaiting: mem?.awaiting || [], // #868: POSSIBLE traps waiting for their 10m bar
    cooldowns: mem?.cooldowns || [],
    dropped: [],
    filter: emptyTrapFilterCounts(),
  };
  let lastProcessed = toMs(mem?.lastProcessedBarTime);
  let contractChange = mem?.contractChange ?? null;

  // Contract change: levels, open breaks and warnings of the old contract are
  // cleared (prices are never mixed). The event log is kept, tagged by contract.
  if (mem?.contract && mem.contract !== contract) {
    for (const w of st.warnings) st.cleared.push({ ...w, clearedBarTime: null, clearReason: "CONTRACT_CHANGE" });
    st.pending = [];
    st.touchRuns = {};
    st.warnings = [];
    st.awaiting = [];
    st.cooldowns = [];
    lastProcessed = NaN;
    contractChange = { from: mem.contract, to: contract, at: iso(Number(now)) };
  }

  const bars = finishedBars(bars5m.bars, "5m", now);
  const sessionStart = globexSessionStartMs(now);
  const h1 = h1BarsFor(bars1h, contract, sessionStart, now);
  const from = Number.isFinite(lastProcessed) ? Math.max(sessionStart, lastProcessed + BAR_MS) : sessionStart;
  const liveFrom = Number(now) - LIVE_BAR_MAX_AGE_MS;
  const newEvents = [];
  let processed = 0;
  for (let i = 0; i < bars.length; i += 1) {
    const bar = bars[i];
    if (bar.time < from) continue;
    const live = bar.time + BAR_MS >= liveFrom;
    newEvents.push(...processBar({ bar, prev: bars[i - 1] || null, bars, bars1h: h1.bars, st, submicro, zoneGate, contract, live, now, engine18, activeMove }));
    lastProcessed = bar.time;
    processed += 1;
  }

  const latest = bars.at(-1) || null;
  const currentLevels = latest
    ? levelsAt({ bars, bars1h: h1.bars, barTime: latest.time + BAR_MS, submicro, zoneGate, live: latest.time + BAR_MS >= liveFrom, engine18, contract })
    : [];
  const allEvents = [...(mem?.events || []), ...newEvents];
  const contractEvents = allEvents.filter((e) => e.contract === contract);
  const priorTally = mem?.trapFilterSession?.sessionStart === iso(sessionStart) && mem?.trapFilterSession?.contract === contract
    ? mem.trapFilterSession.counts : null;

  return {
    ...base,
    available: true,
    reason: null,
    stale: fresh.staleReason !== null,
    staleReason: fresh.staleReason,
    contract,
    contractChange,
    freshness: {
      es5mStatus: fresh.status,
      lastFinishedBarTime: latest ? iso(latest.time) : null,
      lastProcessedBarTime: Number.isFinite(lastProcessed) ? iso(lastProcessed) : null,
      barsProcessedThisBuild: processed,
    },
    sources: {
      submicro: submicro?.available
        ? { available: true, levelCount: submicro.levelCount ?? submicro.levels?.length ?? 0, publishedAt: submicro.publishedAt ?? null,
          appliedTo: Number.isFinite(toMs(submicro.publishedAt)) ? "BARS_AFTER_PUBLISH" : "LIVE_BARS_ONLY" }
        : { available: false, reason: submicro?.reason ?? "NOT_LOADED" },
      h1Swings: h1SwingsSource(h1, latest ? latest.time + BAR_MS : NaN),
      priorSession: latest ? priorSessionAt(bars, latest.time + BAR_MS) : { available: false, reason: "NO_FINISHED_5M_BARS" },
      overnightPremarket: latest ? overnightPremarketAt(bars, latest.time + BAR_MS) : { available: false, reason: "NO_FINISHED_5M_BARS" },
      engine18: summarizeEngine18ForCard(engine18, contract, latest ? latest.time + BAR_MS : null),
      zoneGate: zoneGate?.available
        ? { available: true, inZone: zoneGate.inZone, zoneIds: (zoneGate.zones || []).map((z) => z.id), asOf: zoneGate.asOf ?? null }
        : { available: false, reason: zoneGate?.reason ?? "NOT_LOADED", inZone: null },
      activeMove: activeMoveSource(activeMove),
    },
    currentLevels,
    pendingBreaks: st.pending.map((p) => ({ ...p, pokeBarTime: iso(p.pokeBarTime) })),
    possibleTraps: st.awaiting.map((a) => ({ ...a, confirmBarTime: iso(a.confirmBarTime) })),
    cooldowns: st.cooldowns.map((k) => ({ ...k, barTime: iso(k.barTime), until: iso(k.barTime + TRAP_COOLDOWN_MS) })),
    trapFilter: {
      thisBuild: st.filter,
      session: { sessionStart: iso(sessionStart), contract, counts: addTally(priorTally, st.filter) },
      droppedThisBuild: st.dropped,
    },
    touchRuns: Object.fromEntries(Object.entries(st.touchRuns).map(([k, v]) => [k, { ...v, lastTouchBarTime: iso(v.lastTouchBarTime) }])),
    breaksHeldThisBuild: st.breaksHeld,
    warnings: warningSummary(st.warnings, st.cleared),
    newEvents,
    recentEvents: contractEvents.slice(-PUBLISHED_EVENTS_MAX),
    sessionCounts: sessionCounts(contractEvents, sessionStart),
  };
}

// What is kept between builds (own state file), from this build's card and
// the prior memory's event log. Never from the published output.
export function levelsTrapsMemoryFromCard(card, priorMemory = null) {
  if (!card || card.schema !== ENGINE29_V2_LEVELS_TRAPS_SCHEMA || card.available !== true) return null;
  const mem = priorMemory?.schema === ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA ? priorMemory : null;
  const seen = new Set();
  const events = [...(mem?.events || []), ...(card.newEvents || [])].filter((e) => !seen.has(e.id) && seen.add(e.id));
  return {
    schema: ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA,
    savedAt: card.evaluatedAt,
    contract: card.contract,
    contractChange: card.contractChange ?? null,
    lastProcessedBarTime: card.freshness?.lastProcessedBarTime ?? null,
    pending: (card.pendingBreaks || []).map((p) => ({ ...p, pokeBarTime: toMs(p.pokeBarTime) })),
    touchRuns: Object.fromEntries(Object.entries(card.touchRuns || {}).map(([k, v]) => [k, { ...v, lastTouchBarTime: toMs(v.lastTouchBarTime) }])),
    warnings: card.warnings?.active || [],
    // #868 two-stage traps
    trapRule: TRAP_RULE,
    awaiting: (card.possibleTraps || []).map((a) => ({ ...a, confirmBarTime: toMs(a.confirmBarTime) })),
    cooldowns: (card.cooldowns || []).map(({ until, ...k }) => ({ ...k, barTime: toMs(k.barTime) })),
    trapFilterSession: card.trapFilter?.session ?? null,
    droppedTraps: [...(mem?.droppedTraps || []), ...(card.trapFilter?.droppedThisBuild || [])].slice(-DROPPED_TRAPS_MAX),
    recentlyCleared: [...(mem?.recentlyCleared || []), ...(card.warnings?.clearedThisBuild || [])].slice(-RECENTLY_CLEARED_MAX),
    events: events.slice(-EVENT_LOG_MAX),
  };
}

export default resolveEngine29LevelsTraps;
