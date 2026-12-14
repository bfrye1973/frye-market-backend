// Engine 29 v2 — recent levels for the always-on trap watch (issue #822; owner
// decision Dec 12 "Always on -> chart + learning").
//
// From FINISHED ES 5m bars only, point in time (pass the evaluation time as
// `now`; a bar that is not finished at `now` is not seen):
//   - preMarket: high / low from the Globex open (18:00 ET) to the stock market
//     open (09:30 ET). Final once 09:30 ET has passed.
//   - session:   high / low of the current Globex session so far (18:00 ET -> now).
//   - swings:    the last confirmed 5m swing highs / lows of the session. A swing
//     high is a bar whose high is above the highs of SWING_STRENGTH bars on each
//     side (mirror for lows); it is confirmed only once the bars after it have
//     finished (no lookahead).
// Each level carries the bar time that set it, so a card can ask for the levels
// as they were before a given bar (call again with that bar's open time).

import { DateTime } from "luxon";
import { finishedBars } from "./finishedBars.js";

const ET = "America/New_York";
export const GLOBEX_OPEN_ET_HOUR = 18;
export const RTH_OPEN_ET = Object.freeze({ hour: 9, minute: 30 });
export const SWING_STRENGTH = 2;
export const SWINGS_KEPT = 3;

// Start of the Globex session that contains `now` (the most recent 18:00 ET).
export function globexSessionStartMs(now) {
  const t = DateTime.fromMillis(Number(now), { zone: ET });
  const sameDay = t.set({ hour: GLOBEX_OPEN_ET_HOUR, minute: 0, second: 0, millisecond: 0 });
  return (t >= sameDay ? sameDay : sameDay.minus({ days: 1 })).toMillis();
}

// 09:30 ET on the trading day of the session (the calendar day after the 18:00 ET open).
export function rthOpenMs(sessionStartMs) {
  return DateTime.fromMillis(sessionStartMs, { zone: ET }).plus({ days: 1 })
    .set({ ...RTH_OPEN_ET, second: 0, millisecond: 0 }).toMillis();
}

const iso = (ms) => new Date(ms).toISOString();

function highLow(bars) {
  if (!bars.length) return null;
  let hi = bars[0], lo = bars[0];
  for (const b of bars) {
    if (b.high > hi.high) hi = b;
    if (b.low < lo.low) lo = b;
  }
  return { high: hi.high, highAt: iso(hi.time), low: lo.low, lowAt: iso(lo.time), barCount: bars.length };
}

function swings(bars, n = SWING_STRENGTH) {
  const highs = [], lows = [];
  for (let i = n; i < bars.length - n; i += 1) {
    const side = [...bars.slice(i - n, i), ...bars.slice(i + 1, i + 1 + n)];
    if (side.every((b) => bars[i].high > b.high)) highs.push({ price: bars[i].high, at: iso(bars[i].time) });
    if (side.every((b) => bars[i].low < b.low)) lows.push({ price: bars[i].low, at: iso(bars[i].time) });
  }
  return { highs: highs.slice(-SWINGS_KEPT), lows: lows.slice(-SWINGS_KEPT) };
}

export function buildRecentLevels({ bars5m = [], now = Date.now() } = {}) {
  const start = globexSessionStartMs(now);
  const rth = rthOpenMs(start);
  const session = finishedBars(bars5m, "5m", now)
    .filter((b) => b.time >= start && Number.isFinite(b.high) && Number.isFinite(b.low));
  const pre = session.filter((b) => b.time < rth);
  const sw = swings(session);
  const preMarket = highLow(pre);
  const sessionHl = highLow(session);
  return {
    sessionStart: iso(start),
    rthOpen: iso(rth),
    preMarket: preMarket ? { ...preMarket, final: Number(now) >= rth } : null,
    session: sessionHl,
    swingHighs: sw.highs,
    swingLows: sw.lows,
    swingStrength: SWING_STRENGTH,
    levelCount: (preMarket ? 2 : 0) + (sessionHl ? 2 : 0) + sw.highs.length + sw.lows.length,
  };
}

export default buildRecentLevels;
