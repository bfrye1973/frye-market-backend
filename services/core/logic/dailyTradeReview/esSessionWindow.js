// services/core/logic/dailyTradeReview/esSessionWindow.js
//
// Engine 28 Daily Trade Review (issue #493): the ES session that belongs to a
// trading date. Session for date D runs from the 16:00 Chicago close of the
// prior calendar day to the 16:00 Chicago close of D (15:00 AZ in winter, DST
// safe because the close is computed in America/Chicago). Saturday and Sunday
// are not trading dates. Open/closed per instant comes from the existing
// helper evaluateEsFuturesSession (maintenance hour, weekend).

import { evaluateEsFuturesSession } from "../../jobs/archiveEsReplaySnapshot.js";

export const EXCHANGE_TZ = "America/Chicago";
export const AZ_TZ = "America/Phoenix";
export const ES_CLOSE_HOUR_CT = 16;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isTradeDateString(s) {
  if (!DATE_RE.test(String(s || ""))) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function parts(instant, timeZone) {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(instant);
  const get = (t) => p.find((x) => x.type === t)?.value || "";
  const hour = Number(get("hour")) % 24;
  return {
    weekday: get("weekday"),
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour,
    minute: Number(get("minute")),
    second: Number(get("second")),
  };
}

/** UTC instant of a wall-clock time in `timeZone`. */
export function zonedWallTimeToUtc(dateYmd, hour, minute, timeZone) {
  const [Y, M, D] = dateYmd.split("-").map(Number);
  const wallMs = Date.UTC(Y, M - 1, D, hour, minute, 0);
  let guess = wallMs;
  for (let k = 0; k < 3; k += 1) {
    const p = parts(new Date(guess), timeZone);
    const [y, m, d] = p.date.split("-").map(Number);
    const seenMs = Date.UTC(y, m - 1, d, p.hour, p.minute, p.second);
    const diff = wallMs - seenMs;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

export function addDays(dateYmd, n) {
  const d = new Date(`${dateYmd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(dateYmd) {
  return new Date(`${dateYmd}T12:00:00Z`).getUTCDay(); // 0 Sun .. 6 Sat
}

export function isWeekendDate(dateYmd) {
  const w = weekdayOf(dateYmd);
  return w === 0 || w === 6;
}

export function sessionCloseUtc(dateYmd) {
  return zonedWallTimeToUtc(dateYmd, ES_CLOSE_HOUR_CT, 0, EXCHANGE_TZ);
}

export function azDateTime(instant) {
  const p = parts(instant, AZ_TZ);
  const pad = (n) => String(n).padStart(2, "0");
  return { date: p.date, hhmm: `${pad(p.hour)}${pad(p.minute)}`, clock: `${pad(p.hour)}:${pad(p.minute)}` };
}

/** Session window for trade date D: [prior day close, D close). */
export function esSessionWindow(dateYmd) {
  if (!isTradeDateString(dateYmd)) throw new TypeError("BAD_DATE");
  const startUtc = sessionCloseUtc(addDays(dateYmd, -1));
  const endUtc = sessionCloseUtc(dateYmd);
  return {
    tradeDate: dateYmd,
    tradingDay: !isWeekendDate(dateYmd),
    startUtc: startUtc.toISOString(),
    endUtc: endUtc.toISOString(),
    startAz: `${azDateTime(startUtc).date} ${azDateTime(startUtc).clock}`,
    endAz: `${azDateTime(endUtc).date} ${azDateTime(endUtc).clock}`,
    definition: "Prior day 16:00 America/Chicago close to this day's 16:00 close (15:00 AZ in winter).",
  };
}

/** Latest trade date whose session has fully closed at `now`. */
export function lastFinishedSessionDate(now = new Date()) {
  let d = parts(now, EXCHANGE_TZ).date;
  for (let k = 0; k < 10; k += 1) {
    if (!isWeekendDate(d) && sessionCloseUtc(d).getTime() <= now.getTime()) return d;
    d = addDays(d, -1);
  }
  return d;
}

export function isEsSessionOpenAt(instant) {
  try {
    return evaluateEsFuturesSession(instant).open === true;
  } catch {
    return false;
  }
}
