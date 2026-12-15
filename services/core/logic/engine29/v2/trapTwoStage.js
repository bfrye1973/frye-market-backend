// Engine 29 v2 — two-stage traps (issue #868, owner approved Dec 14 2026
// 11:51 AZ). SHADOW ONLY, evidence only.
//
// The Levels & Traps card still finds every "poke past a level + 5m close back
// inside" the old way (any level, any amount; that machinery also keeps the
// REJECTED rule exactly as it was). Such a close back is now only a CANDIDATE.
// It becomes a trap only when all of these hold:
//   1. Key level: one of TRAP_KEY_LEVEL_SOURCES (zone edges, Engine 22
//      Submicro, Engine 18 liquidity lines, 1h swing high / low, prior
//      session = yesterday high / low). 5m swings, pre-market and session
//      high / low stay in the level list (display, rejections) but never trap.
//   2. Break of at least MIN_BREAK_PTS past the level (poke extreme).
//   3. Merge: candidates of one 5m bar on one side are one trap (levels within
//      LEVEL_CLUSTER_PTS are one cluster; one candle -> at most one trap per
//      side): the outermost broken level is kept, the others within 1.0 pt are
//      listed in `mergedLevels`, every other one is logged MERGED_SAME_BAR_SIDE.
//   4. Cooldown: the same cluster (within LEVEL_CLUSTER_PTS) and side does not
//      fire again for TRAP_COOLDOWN_MS (counted from the stage-1 bar).
// Stage 1 (5m): the trap is POSSIBLE at the close-back bar.
// Stage 2 (10m): the finished 10m bar holding that 5m bar (10m bars from
// finished 5m bars, aligned to :00 / :10; it counts only once both of its 5m
// bars are finished) closes back inside too -> CONFIRMED; closes beyond or
// at the level -> CANCELLED (real breakout). A close-back bar that is the 2nd
// 5m bar of its 10m bar closes the 10m bar too: CONFIRMED on the same bar.
// Session: the stage-1 bar opening 07:00-14:00 AZ is RTH, else OVERNIGHT.
//
// Overnight and cash pre-market high / low (owner Dec 14, #870 follow-up), key
// levels, point in time from FINISHED 5m bars only:
//   - overnight  = 16:00 AZ the previous day -> 06:30 AZ (OVERNIGHT_WINDOW_AZ)
//   - pre-market = 06:30 -> 07:30 AZ (PREMARKET_WINDOW_AZ)
// A level exists once its window has a finished bar (high / low so far while
// the window runs) and stays through the regular session, until the next
// 16:00 AZ starts a new overnight window. The overnight level needs the bars to
// cover its window from (near) 16:00 AZ, else it is skipped with a reason.
// The card's older PREMARKET_HIGH / PREMARKET_LOW (Globex open 18:00 ET ->
// 09:30 ET, i.e. both windows together) is a different window: it is not
// reused and stays display only. Its price is always one of the new levels'
// prices, so in practice that row carries both tags.

import { DateTime } from "luxon";
import { ENGINE29_TIMEFRAME_MS } from "./finishedBars.js";

// Starting values (owner Dec 14), tuned later from the Tracker's data.
export const MIN_BREAK_PTS = 2.0;
export const LEVEL_CLUSTER_PTS = 1.0;
export const TRAP_COOLDOWN_MS = 30 * 60 * 1000;
// Bounded learning log of candidates that did not become traps (with why).
export const DROPPED_TRAPS_MAX = 300;

export const TRAP_RULE = "TWO_STAGE_V1";

export const TRAP_STATES = Object.freeze({
  POSSIBLE: "POSSIBLE",
  CONFIRMED: "CONFIRMED",
  CANCELLED: "CANCELLED",
});

export const TRAP_SESSIONS = Object.freeze({ RTH: "RTH", OVERNIGHT: "OVERNIGHT" });
export const TRAP_RTH_AZ = Object.freeze({ zone: "America/Phoenix", fromHour: 7, toHour: 14 });

// Source tags as in buildLevelsTraps LEVEL_SOURCES (kept as strings here so
// this module has no import cycle).
export const OVERNIGHT_PREMARKET_SOURCES = Object.freeze({
  OVERNIGHT_HIGH: "OVERNIGHT_HIGH",
  OVERNIGHT_LOW: "OVERNIGHT_LOW",
  PREMARKET_HIGH: "CASH_PREMARKET_HIGH",
  PREMARKET_LOW: "CASH_PREMARKET_LOW",
});

export const LEVEL_WINDOWS_ZONE = "America/Phoenix";
// From the previous day's 16:00 AZ to 06:30 AZ.
export const OVERNIGHT_WINDOW_AZ = Object.freeze({ from: { hour: 16, minute: 0 }, to: { hour: 6, minute: 30 } });
export const PREMARKET_WINDOW_AZ = Object.freeze({ from: { hour: 6, minute: 30 }, to: { hour: 7, minute: 30 } });
export const OVERNIGHT_START_TOLERANCE_MS = 30 * 60 * 1000;

export const TRAP_KEY_LEVEL_SOURCES = Object.freeze([
  OVERNIGHT_PREMARKET_SOURCES.OVERNIGHT_HIGH,
  OVERNIGHT_PREMARKET_SOURCES.OVERNIGHT_LOW,
  OVERNIGHT_PREMARKET_SOURCES.PREMARKET_HIGH,
  OVERNIGHT_PREMARKET_SOURCES.PREMARKET_LOW,
  "ZONE_EDGE_LOW",
  "ZONE_EDGE_HIGH",
  "ENGINE22_SUBMICRO",
  "engine18_line",
  "h1_swing",
  "prior_session",
]);

export const DROP_REASONS = Object.freeze({
  NOT_KEY_LEVEL: "NOT_KEY_LEVEL",
  BREAK_TOO_SMALL: "BREAK_TOO_SMALL",
  MERGED_SAME_BAR_SIDE: "MERGED_SAME_BAR_SIDE",
  COOLDOWN: "COOLDOWN",
});

const BAR_MS = ENGINE29_TIMEFRAME_MS["5m"];
const TEN_MS = 2 * BAR_MS;
const r2 = (x) => Math.round(x * 100) / 100;

export const isKeyLevel = (sources) => Array.isArray(sources) && sources.some((s) => TRAP_KEY_LEVEL_SOURCES.includes(s));

// 10m bar (aligned to :00 / :10) that holds the 5m bar opening at `t`.
export const tenMinuteBarStart = (t) => t - (((t % TEN_MS) + TEN_MS) % TEN_MS);
export const isSecondHalfOfTenMinute = (t) => t - tenMinuteBarStart(t) === BAR_MS;

export function trapSessionOf(barTime) {
  const h = DateTime.fromMillis(Number(barTime), { zone: TRAP_RTH_AZ.zone }).hour;
  return h >= TRAP_RTH_AZ.fromHour && h < TRAP_RTH_AZ.toHour ? TRAP_SESSIONS.RTH : TRAP_SESSIONS.OVERNIGHT;
}

// The overnight / pre-market windows that apply to a bar opening at `barTime`:
// the overnight window that started at the latest 16:00 AZ at or before it.
export function levelWindowsAt(barTime) {
  const t = DateTime.fromMillis(Number(barTime), { zone: LEVEL_WINDOWS_ZONE });
  let start = t.set({ ...OVERNIGHT_WINDOW_AZ.from, second: 0, millisecond: 0 });
  if (start > t) start = start.minus({ days: 1 });
  const next = start.plus({ days: 1 });
  const at = (hm) => next.set({ ...hm, second: 0, millisecond: 0 }).toMillis();
  return {
    overnight: { from: start.toMillis(), to: at(OVERNIGHT_WINDOW_AZ.to) },
    premarket: { from: at(PREMARKET_WINDOW_AZ.from), to: at(PREMARKET_WINDOW_AZ.to) },
  };
}

function windowHighLow(bars, w, barTime) {
  const inside = bars.filter((b) => b.time >= w.from && b.time < w.to && b.time + BAR_MS <= barTime
    && Number.isFinite(b.high) && Number.isFinite(b.low));
  if (!inside.length) return null;
  let hi = inside[0], lo = inside[0];
  for (const b of inside) { if (b.high > hi.high) hi = b; if (b.low < lo.low) lo = b; }
  return {
    high: hi.high, highAt: new Date(hi.time).toISOString(), low: lo.low, lowAt: new Date(lo.time).toISOString(),
    barCount: inside.length, firstBarTime: inside[0].time, final: barTime >= w.to,
    windowFrom: new Date(w.from).toISOString(), windowTo: new Date(w.to).toISOString(),
  };
}

// Overnight and cash pre-market high / low as they stood when the bar at
// `barTime` opened (finished bars only, no lookahead).
export function overnightPremarketAt(bars, barTime) {
  const w = levelWindowsAt(barTime);
  const list = Array.isArray(bars) ? bars : [];
  let overnight = windowHighLow(list, w.overnight, barTime);
  if (overnight && overnight.firstBarTime - w.overnight.from > OVERNIGHT_START_TOLERANCE_MS) {
    overnight = { available: false, reason: "OVERNIGHT_WINDOW_NOT_COVERED", windowFrom: overnight.windowFrom };
  } else if (overnight) overnight = { available: true, ...overnight };
  else overnight = { available: false, reason: "NO_FINISHED_BAR_IN_WINDOW", windowFrom: new Date(w.overnight.from).toISOString() };
  const pm = windowHighLow(list, w.premarket, barTime);
  const premarket = pm ? { available: true, ...pm } : { available: false, reason: "NO_FINISHED_BAR_IN_WINDOW", windowFrom: new Date(w.premarket.from).toISOString() };
  return { overnight, premarket };
}

export const breakPtsOf = (c) => r2(Math.abs(c.pokeExtreme - c.level));

const sideOf = (c) => c.side;

function inCooldown(cooldowns, c, barTime) {
  return cooldowns.find((k) => k.side === sideOf(c)
    && Math.abs(k.level - c.level) <= LEVEL_CLUSTER_PTS + 1e-9
    && barTime - k.barTime < TRAP_COOLDOWN_MS) || null;
}

/**
 * Filters the candidate closes back of one finished 5m bar.
 * @param {object[]} candidates  old-style trap events of this bar (any level, any amount)
 * @param {object[]} cooldowns   [{ side, level, barTime, trapId }]
 * @param {number} barTime       open time of the bar
 * @returns {{ traps: object[], dropped: object[], cooldowns: object[] }}
 */
export function filterTrapCandidates(candidates, cooldowns, barTime) {
  const live = cooldowns.filter((k) => barTime - k.barTime < TRAP_COOLDOWN_MS);
  const dropped = [];
  const passing = [];
  for (const c of candidates) {
    const breakPts = breakPtsOf(c);
    if (!isKeyLevel(c.levelSources)) { dropped.push({ c, reason: DROP_REASONS.NOT_KEY_LEVEL, breakPts }); continue; }
    if (breakPts < MIN_BREAK_PTS) { dropped.push({ c, reason: DROP_REASONS.BREAK_TOO_SMALL, breakPts }); continue; }
    passing.push(c);
  }
  const traps = [];
  for (const side of ["RESISTANCE", "SUPPORT"]) {
    const group = passing.filter((c) => c.side === side)
      // the outermost broken level first (highest resistance / lowest support:
      // the last level before the poke extreme, e.g. the pre-market low that
      // was swept, not an older level it trailed past)
      .sort((a, b) => (side === "RESISTANCE" ? b.level - a.level : a.level - b.level));
    let chosen = null;
    for (const c of group) {
      if (chosen) { dropped.push({ c, reason: DROP_REASONS.MERGED_SAME_BAR_SIDE, breakPts: breakPtsOf(c), mergedInto: chosen.id }); continue; }
      const cool = inCooldown(live, c, barTime);
      if (cool) { dropped.push({ c, reason: DROP_REASONS.COOLDOWN, breakPts: breakPtsOf(c), cooldownFrom: cool.trapId }); continue; }
      chosen = c;
    }
    if (chosen) {
      chosen.mergedLevels = group.filter((c) => c !== chosen && Math.abs(c.level - chosen.level) <= LEVEL_CLUSTER_PTS + 1e-9).map((c) => c.level);
      traps.push(chosen);
      live.push({ side, level: chosen.level, barTime, trapId: chosen.id });
    }
  }
  return { traps, dropped, cooldowns: live };
}

// Compact learning-log row for a candidate that did not become a trap.
export function droppedRow({ c, reason, breakPts, mergedInto = null, cooldownFrom = null }) {
  return {
    id: c.id,
    type: c.type,
    barTime: c.barTime,
    level: c.level,
    levelSources: c.levelSources,
    side: c.side,
    breakPts,
    reason,
    mergedInto,
    cooldownFrom,
    session: trapSessionOf(Date.parse(c.barTime)),
    contract: c.contract,
  };
}

export function emptyTrapFilterCounts() {
  return { candidates: 0, possible: 0, confirmed: 0, cancelled: 0, dropped: { NOT_KEY_LEVEL: 0, BREAK_TOO_SMALL: 0, MERGED_SAME_BAR_SIDE: 0, COOLDOWN: 0 }, possibleNoTenMinuteBar: 0 };
}
