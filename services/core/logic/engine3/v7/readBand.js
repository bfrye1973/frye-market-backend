// Engine 3 v7 — Engine 26 midline zones reader (owner Dec 6-7 2026; Engine 26 PR #666).
//
// When Engine 26 publishes `midlineZones: true` (switch ENGINE26_MIDLINE_ZONES) and the caller opts in
// (`readBandMode: true`, Engine 3 v7 only; Engine 4 v8 does not pass it yet), v7 reads Engine 26's geometry:
//   - reading area  = Engine 26 `readBand`  (midline ± 30, capped halfway to the neighbours): "in the zone or band"
//   - trading zone  = Engine 26 `tradeZone` (midline ± 20, capped): "inside the zone", the midline band and the
//                     top/bottom-half rule 16 (so they match the reading view)
//   - midline       = Engine 26 `midline` (equals the drawn midline)
// It REPLACES the §8 15% / 2-pt approach-side buffer and the far-side rule for every "in the zone or near it" check
// (location, visit, arrival approach, R4 episode start, Engine 22 wave end at the zone, Engine 18 defense failing).
// Stop, targets and the rule 17 room inputs stay on the DRAWN zone (owner-locked §12): this file never touches them.
//
// Engine 26 states: IN_TRADE_ZONE -> AT_ZONE, IN_READ_BAND -> NEAR_ZONE, HELD_LAST_10M_BAR_IN_READ_BAND -> NEAR_ZONE
// (visit kept alive by Engine 26; Engine 3 keeps its call but gives no new entry: HELD_OUTSIDE_READ_BAND_NO_ENTRY).
// Entries (owner + Lead Dec 7; buffer owner Dec 8 08:47 AZ): inside the trading zone OR inside the approach-side
// entry buffer just outside it = the §8 buffer, max(20% of the DRAWN zone width, 2 pts) (the one config value,
// location.bandPctOfWidth / bandMinPoints), APPROACH SIDE ONLY, never beyond the reading area. The rest of the reading
// area (far side, or past the buffer) = watch only (READ_BAND_WATCH_ONLY_NO_ENTRY): visit, call, memory, acceptance
// counting and Rule B continue.
// No own copy of the geometry: bands come from Engine 26; the inside test mirrors Engine 26's priceInBand (the halfway
// price belongs to the upper zone). Pure, never throws. Switch off (or no opt-in): every helper falls back to the
// exact §8 functions in zoneBuffer.js, so the output is unchanged.

import { inZoneOrApproachBand, rangeTouchesApproachBand, zoneBufferPoints, normalizeApproachSide } from "./zoneBuffer.js";

// Engine 26's inside tests (logic/engine26/zoneGeometry.js priceInBand / rangeOverlapsBand), mirrored here because v7
// imports nothing outside its folder (engine3V7.test.js guard). Same half-open rule: a band capped at a halfway line
// excludes that line on its UPPER side (the halfway price belongs to the upper zone). Bands themselves always come
// from Engine 26; test engine3V7ReadBand.test.js checks these two against Engine 26's on a price grid.
export function priceInBand(price, b) {
  const p = num(price);
  if (p === null || !b) return false;
  if (p < b.low) return false;
  return b.cappedHigh ? p < b.high : p <= b.high;
}
export function rangeOverlapsBand(low, high, b) {
  if (!b || num(low) === null || num(high) === null) return false;
  if (high < b.low) return false;
  return b.cappedHigh ? low < b.high : low <= b.high;
}

export const READ_BAND_SCHEMA = "engine3.v7.readBand.v1";
export const ENGINE26_HELD_STATE = "HELD_LAST_10M_BAR_IN_READ_BAND";
const LIVE_STATES = new Set(["IN_TRADE_ZONE", "IN_READ_BAND", ENGINE26_HELD_STATE]);

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const bandOf = (b) => {
  if (!b || typeof b !== "object") return null;
  const low = num(b.low), high = num(b.high);
  if (low === null || high === null || !(high > low)) return null;
  return { low, high, capped: b.capped === true, cappedLow: b.cappedLow === true, cappedHigh: b.cappedHigh === true, capReason: b.capReason ?? null };
};

// Engine 26 geometry block from an alarm zone view (locationAlarm.atZone / alarms[] / nearest*). null = unusable.
export function engine26MidlineGeometry(z) {
  if (!z || typeof z !== "object") return null;
  const readBand = bandOf(z.readBand), tradeZone = bandOf(z.tradeZone), midline = num(z.midline);
  if (!readBand || !tradeZone || midline === null) return null;
  return { midline, tradeZone, readBand, nextZoneUp: z.nextZoneUp ?? null, nextZoneDown: z.nextZoneDown ?? null };
}

// Engine 26 raw state of an alarm zone view: the adapter keeps it in `source` (locationAlarm.state maps HELD to NONE).
export const rawStateOf = (z) => (typeof z?.source === "string" && z.source ? z.source : typeof z?.state === "string" ? z.state : null);

// Is Engine 26's midline mode in force for this alarm block?
export const midlineModeOn = (la) => Boolean(la && typeof la === "object" && la.midlineZones === true);

// v7 alarm from the Engine 26 raw state (midline mode).
export function alarmFromRawState(state) {
  if (state === "IN_TRADE_ZONE") return "AT_ZONE";
  if (state === "IN_READ_BAND" || state === ENGINE26_HELD_STATE) return "NEAR_ZONE";
  return "NONE";
}

// THE v7 "in the zone or band" test. g.readBandMode = { readBand, ... } only when midline mode is on.
export function inReadingArea(price, g, approachSide) {
  if (g?.readBandMode?.readBand) return priceInBand(price, g.readBandMode.readBand);
  return inZoneOrApproachBand(price, g, approachSide);
}

// A bar's range reaches the reading area (wicks count; same half-open rule on top as Engine 26).
export function rangeInReadingArea(bar, g, approachSide) {
  if (g?.readBandMode?.readBand) return Boolean(bar) && rangeOverlapsBand(Number(bar.low), Number(bar.high), g.readBandMode.readBand);
  return rangeTouchesApproachBand(bar, g, approachSide);
}

// Lower / upper edge of the reading area (R4 episode start: a close beyond it = outside). null when off.
export function readingAreaEdges(g) {
  const b = g?.readBandMode?.readBand;
  return b ? { low: b.low, high: b.high } : null;
}

// The trading-zone geometry for the midline band label and the rule 16 far-edge rule (midline mode only).
export function tradeZoneGeometry(g, midlineBandPctOfWidth) {
  const m = g?.readBandMode;
  if (!m?.tradeZone) return null;
  const width = m.tradeZone.high - m.tradeZone.low;
  return { low: m.tradeZone.low, high: m.tradeZone.high, midline: m.midline, width, midlineHalfBand: width * midlineBandPctOfWidth };
}

// Entry buffer outside the trading zone (midline mode only). Buffer points from the DRAWN width and the one §8 config
// value. Approach ABOVE (came down): (tradeZone.high, tradeZone.high + buffer]; BELOW mirror; UNKNOWN: none (fail
// closed). Always also inside the reading area (Engine 26's half-open test). Returns { pts, low, high, side } or null.
export function entryBufferBand(g, approachSide, config) {
  const m = g?.readBandMode;
  if (!m?.tradeZone || !m?.readBand || !config?.location || config.location.readBandEntryApproachBuffer === false) return null;
  const side = normalizeApproachSide(approachSide);
  const pts = zoneBufferPoints(Number(g.high) - Number(g.low), config.location.bandPctOfWidth, config.location.bandMinPoints);
  if (pts === null || side === "UNKNOWN") return { pts, side, low: null, high: null };
  return side === "ABOVE"
    ? { pts, side, low: m.tradeZone.high, high: m.tradeZone.high + pts }
    : { pts, side, low: m.tradeZone.low - pts, high: m.tradeZone.low };
}
export function inEntryBuffer(price, g, approachSide, config) {
  const p = num(price), b = entryBufferBand(g, approachSide, config), m = g?.readBandMode;
  if (p === null || !b || b.low === null) return false;
  if (priceInBand(p, m.tradeZone) || !priceInBand(p, m.readBand)) return false; // inside = trading zone; never past the read band
  return p >= b.low && p <= b.high; // the trading-zone line itself is caught above (inside), or excluded when capped
}

// Engine 26 visit for the zone (engine26LocationV3 on the candidate): visit id, start, hand-off.
export function engine26VisitOf(candidate, zoneId) {
  const loc = candidate?.engine26LocationV3;
  const zones = Array.isArray(loc?.zones) ? loc.zones : [];
  const z = zones.find((x) => x && zoneId !== null && zoneId !== undefined && String(x.id) === String(zoneId)) ?? null;
  return {
    visitId: z?.visitId ?? null,
    visitStartedAt: z?.visitStartedAt ?? null,
    handoffFrom: z?.handoffFrom ?? null,
  };
}

// The record block (midline mode ON). `price` = v7's as-of price.
export function readBandRecord({ g, state, price, e26Visit = null, approachSide = null, config = null }) {
  const m = g?.readBandMode;
  if (!m) return null;
  const p = num(price);
  const inReadBand = p === null ? null : priceInBand(p, m.readBand);
  const inTradeZone = p === null ? null : priceInBand(p, m.tradeZone);
  const eb = config ? entryBufferBand(g, approachSide, config) : null;
  const inBuf = p === null || !config ? null : inEntryBuffer(p, g, approachSide, config);
  return {
    schema: READ_BAND_SCHEMA, mode: "MIDLINE", source: "ENGINE26_MIDLINE_ZONES",
    engine26State: state ?? null, held: state === ENGINE26_HELD_STATE, inReadBand, inTradeZone,
    // Owner + Lead Dec 7 / Dec 8: entries inside the trading zone or the approach-side entry buffer; the rest of the
    // reading area is watch only.
    inEntryBuffer: inBuf,
    entryBuffer: eb ? { pts: eb.pts, side: eb.side, low: eb.low, high: eb.high, pctOfWidth: config.location.bandPctOfWidth, minPoints: config.location.bandMinPoints } : null,
    watchOnly: inReadBand === null ? null : inReadBand === true && inTradeZone !== true && inBuf !== true, entryZone: "TRADE_ZONE_OR_APPROACH_BUFFER",
    midline: m.midline, tradeZone: { low: m.tradeZone.low, high: m.tradeZone.high },
    readBand: { low: m.readBand.low, high: m.readBand.high, capped: m.readBand.capped, capReason: m.readBand.capReason },
    nextZoneUp: m.nextZoneUp, nextZoneDown: m.nextZoneDown,
    engine26VisitId: e26Visit?.visitId ?? null, engine26VisitStartedAt: e26Visit?.visitStartedAt ?? null, handoffFrom: e26Visit?.handoffFrom ?? null,
    drawnZoneFor: "STOP_TARGETS_ROOM_ONLY",
  };
}

// Switch OFF: what the in-zone / band check WOULD say with the midline view (Engine 26 `midlineShadow`). Record only.
export function readBandShadowOf({ la, zoneId = null, price = null, priceInZoneOrBand = null, g = null, approachSide = null, config = null }) {
  const sh = la?.midlineShadow;
  if (!sh || typeof sh !== "object") return null;
  const alarms = Array.isArray(sh.alarms) ? sh.alarms.filter(Boolean) : [];
  const z = alarms.find((a) => zoneId !== null && String(a.zoneId) === String(zoneId)) ?? alarms[0] ?? null;
  const geo = engine26MidlineGeometry(z);
  const p = num(price);
  const state = z ? rawStateOf(z) : "AWAY";
  const inReadBand = geo && p !== null ? priceInBand(p, geo.readBand) : p === null ? null : false;
  const inTradeZone = geo && p !== null ? priceInBand(p, geo.tradeZone) : p === null ? null : false;
  // Same rule as the ON path: entry needs live price inside the trading zone or the approach-side entry buffer (rest of
  // the reading area = watch only; HELD = no entry). Buffer only when the drawn zone is the same zone.
  const sameZone = Boolean(z && g && zoneId !== null && String(z.zoneId) === String(zoneId));
  const inBuf = geo && p !== null && sameZone && config ? inEntryBuffer(p, { ...g, readBandMode: geo }, approachSide, config) : false;
  const entryArea = inTradeZone === null ? null : inTradeZone === true || inBuf === true;
  const wouldBlock = entryArea === null ? null : !(entryArea && LIVE_STATES.has(state) && state !== ENGINE26_HELD_STATE);
  const liveBlocks = priceInZoneOrBand === null ? null : priceInZoneOrBand !== true;
  return {
    schema: READ_BAND_SCHEMA, shadowOnly: true, liveEffect: false,
    zoneId: z?.zoneId ?? null, sameZoneAsLive: Boolean(z && zoneId !== null && String(z.zoneId) === String(zoneId)),
    state, inReadBand, inTradeZone, inEntryBuffer: inBuf, wouldBlock, liveBlocks, differsFromLive: wouldBlock !== null && liveBlocks !== null && wouldBlock !== liveBlocks,
    visitAlive: LIVE_STATES.has(state), engine26ShadowVisitId: sh.visitId ?? null,
    midline: geo?.midline ?? null, tradeZone: geo ? { low: geo.tradeZone.low, high: geo.tradeZone.high } : null,
    readBand: geo ? { low: geo.readBand.low, high: geo.readBand.high, capped: geo.readBand.capped, capReason: geo.readBand.capReason } : null,
  };
}

export const isLiveEngine26State = (s) => LIVE_STATES.has(s);
