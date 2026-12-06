// Engine 4 — MARKET CLOCK (owner, Dec 6 2026). Pure; never throws.
// Knows when ES futures trade and which part of the day a bar belongs to, so volume is only ever
// compared with the same kind of time (Sunday open vs Sunday opens, overnight vs overnight, pre-market
// vs pre-market, regular session vs regular session). Built on New York time, so the Arizona times move
// with daylight saving automatically (winter: regular session 07:30-14:00 AZ; summer 06:30-13:00 AZ).
//
// ES (CME Globex): Sunday 18:00 ET -> Friday 17:00 ET, daily halt 17:00-18:00 ET.
// Regular (cash) session: 09:30-16:00 ET, Monday-Friday.
// Exchange holidays / early closes: not modelled here; excluded sessions come from the Engine 4 config.

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hourCycle: "h23", weekday: "short",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});
const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export const SEGMENTS = Object.freeze({
  SUNDAY_OPEN: "Sunday open (ES reopens for the week)",
  OVERNIGHT: "After hours / overnight (ES trading, stock market closed)",
  PREMARKET: "Pre-market (last 90 minutes before the regular session)",
  REGULAR: "Regular session (stock market open)",
  POST_CLOSE: "After the regular close (ES still trading until the daily halt)",
  HALT: "ES daily halt (no trading)",
  CLOSED: "ES closed (weekend)",
});

/** New York clock parts for an epoch ms. */
export function etParts(ms) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const hhmm = `${p.hour}:${p.minute}`;
  return { date: `${p.year}-${p.month}-${p.day}`, hhmm, dow: DOW[p.weekday], minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const addDays = (date, n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const m = (h, mi = 0) => h * 60 + mi;

/** Which part of the trading week a moment is in. */
export function segmentAt(ms) {
  const { dow, minutes } = etParts(ms);
  if (dow === 6) return "CLOSED";
  if (dow === 0) return minutes >= m(18) ? "SUNDAY_OPEN" : "CLOSED";
  if (dow === 5 && minutes >= m(17)) return "CLOSED";
  if (minutes >= m(17) && minutes < m(18)) return "HALT";
  if (minutes >= m(9, 30) && minutes < m(16)) return "REGULAR";
  if (minutes >= m(8) && minutes < m(9, 30)) return "PREMARKET";
  if (minutes >= m(16) && minutes < m(17)) return "POST_CLOSE";
  return "OVERNIGHT";
}

/**
 * Time-of-day slot (NY HH:MM), CME session date (bars from 18:00 ET belong to the next trading date) and segment.
 * The slot is on the New York clock so a slot means the same market moment in summer and winter.
 */
export function marketSlotOf(startMs) {
  const e = etParts(startMs);
  const session = e.minutes >= m(18) ? addDays(e.date, 1) : e.date;
  return { slot: e.hhmm, session, segment: segmentAt(startMs) };
}

/** Clock for the Engine 4 record: is ES open, is the regular session open, what part of the day, next change. */
export function marketClock(nowMs) {
  try {
    if (!Number.isFinite(nowMs)) return { available: false, reason: "NO_TIME" };
    const segment = segmentAt(nowMs);
    let next = null;
    for (let t = nowMs - (nowMs % 60000) + 60000, k = 0; k < 4 * 24 * 60; t += 60000, k++) {
      const s = segmentAt(t);
      if (s !== segment) { next = { segment: s, atMs: t, at: new Date(t).toISOString(), label: SEGMENTS[s] }; break; }
    }
    const esOpen = !["HALT", "CLOSED"].includes(segment);
    return {
      available: true, segment, label: SEGMENTS[segment], esOpen, regularOpen: segment === "REGULAR", next,
      text: `${esOpen ? "ES open" : "ES closed"} · ${segment === "REGULAR" ? "regular session open" : "regular session closed"} · ${SEGMENTS[segment]}`
        + (next ? ` · next: ${SEGMENTS[next.segment]} at ${azHhmm(next.atMs)} AZ` : ""),
    };
  } catch {
    return { available: false, reason: "MARKET_CLOCK_ERROR_IGNORED" };
  }
}

export const azHhmm = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(11, 16);
