// services/core/logic/engine25/volumeTurn/sessions.js
// Volume Turn add-on (SHADOW): which stock-market phase a moment belongs to.
// Same phases as the cards v2 extended builder (scripts/engine25_10m_v2_ext.py, #805):
//   PRE      04:00 -> 09:30 ET           (NYSE session days only)
//   REGULAR  09:30 -> close (16:00 / 13:00 early close)
//   POST     close -> close + 4 h        (16:00-20:00; early-close days 13:00-17:00)
// Weekends / NYSE holidays: no stock phase. Calendar from cardsV2Switch (2026-2028 verified).

import { nyseDayInfo } from "../cardsV2Switch.js";

export const STOCK_PHASES = Object.freeze(["PRE", "REGULAR", "POST"]);
const PRE_START_MIN = 4 * 60;
const OPEN_MIN = 9 * 60 + 30;
const POST_MINUTES = 4 * 60;

const NY_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

export function nyDayMinute(ms) {
  const p = {};
  for (const { type, value } of NY_FMT.formatToParts(new Date(ms))) p[type] = value;
  return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}

/** Phase window of an ET day in minutes, or null. */
export function phaseWindow(day, phase) {
  const info = nyseDayInfo(day);
  if (!info.open) return null;
  if (phase === "PRE") return { startMin: PRE_START_MIN, endMin: OPEN_MIN };
  if (phase === "REGULAR") return { startMin: OPEN_MIN, endMin: info.closeMin };
  if (phase === "POST") return { startMin: info.closeMin, endMin: info.closeMin + POST_MINUTES };
  return null;
}

/** { phase: PRE|REGULAR|POST|null, day, verified, startMs, endMs } for a moment. */
export function stockPhaseAt(ms) {
  if (!Number.isFinite(ms)) return { phase: null, day: null, verified: false, startMs: null, endMs: null };
  const { day, minute } = nyDayMinute(ms);
  const verified = nyseDayInfo(day).verified;
  for (const phase of STOCK_PHASES) {
    const w = phaseWindow(day, phase);
    if (w && minute >= w.startMin && minute < w.endMin) {
      const base = Math.floor(ms / 60_000) * 60_000 - minute * 60_000; // ET midnight (no DST change inside a phase)
      return { phase, day, verified, startMs: base + w.startMin * 60_000, endMs: base + w.endMin * 60_000 };
    }
  }
  return { phase: null, day, verified, startMs: null, endMs: null };
}
