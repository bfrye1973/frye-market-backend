// Engine 3 v7 — Part 1: LOCATION (spec §2.1, rule 1). Pure, never throws.
//
// Reads the Engine 26 location alarm: is price in the owner zone or within the
// near-zone buffer, max(15% of width, 2.0 pts) (zoneBuffer.js), on the APPROACH
// side only (owner §8)? The far side stays at the real zone line; price beyond it
// is outside the zone. A wick of the last COMPLETED 10m bar counts (never the
// forming bar). Engine 3 never picks its own zone.
//
// Approach side: while a visit is active at this zone, the side stored on the
// visit (fixed for the visit). Otherwise it is read from completed 10m closes
// (B1 rule, zoneBuffer.approachSideFromCloses). UNKNOWN = no buffer (fail closed).
//
// Two sources behind one interface:
//   ENGINE26_ALARM_V2   candidate.locationAlarm from the Engine 26 rebuild (#506 /
//                       PR #507, flag ENGINE26_LOCATION_ALARM_V2). Used when present.
//   ADAPTER_CANDIDATE   until #506 is live: the current Engine 26 candidate zone
//                       plus the same buffer + 10m wick rule, computed here.
// Engine 18 levels are LOCATION CONTEXT ONLY (spec §3); never Engine 3 evidence.
// No network, no disk.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { zoneBufferPoints, inZoneOrApproachBand, rangeTouchesApproachBand, approachSideFromCloses, normalizeApproachSide } from "./zoneBuffer.js";

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const round = (x) => (x === null ? null : Math.round(x * 1e6) / 1e6);

export function zoneGeometry(raw, config = ENGINE3_V7_CONFIG) {
  if (!raw || typeof raw !== "object") return null;
  const a = num(raw.low ?? raw.lo ?? raw.from), b = num(raw.high ?? raw.hi ?? raw.to);
  if (a === null || b === null) return null;
  const low = Math.min(a, b), high = Math.max(a, b), width = high - low;
  if (!(width > 0)) return null;
  const m = num(raw.midline ?? raw.mid);
  const midline = m !== null && m >= low && m <= high ? m : round((low + high) / 2);
  return {
    zoneId: raw.zoneId ?? raw.id ?? null,
    low, high, midline, width: round(width),
    // Owner §8: max(15% of width, 2.0 pts); applied on the APPROACH side only (inZoneOrApproachBand).
    band: round(zoneBufferPoints(width, config.location.bandPctOfWidth, config.location.bandMinPoints)),
    midlineHalfBand: round(width * config.location.midlineBandPctOfWidth),
    key: `${low}|${high}`,
  };
}

export function relationOf(price, g) {
  if (num(price) === null || !g) return "UNKNOWN";
  return price > g.high ? "ABOVE_ZONE" : price < g.low ? "BELOW_ZONE" : "INSIDE";
}

// The one v7 check: zone, or the near-zone buffer on the approach side only.
export { inZoneOrApproachBand };

// Approach side for the buffer: an active visit at this zone keeps its stored side; else an explicit side
// (tests / callers that know it); else completed 10m closes (B1 rule); else UNKNOWN (no buffer).
export function resolveApproachSide({ g, priorVisit = null, approachSide = null, bars10m = null, now = null, config = ENGINE3_V7_CONFIG } = {}) {
  if (!g) return { side: "UNKNOWN", source: "NO_ZONE" };
  const a = priorVisit?.active;
  if (a && priorVisit.zoneKey === g.key && typeof a.bufferSide === "string") return { side: normalizeApproachSide(a.bufferSide), source: "VISIT" };
  if (approachSide !== null && approachSide !== undefined) return { side: normalizeApproachSide(approachSide), source: "PROVIDED" };
  if (Array.isArray(bars10m)) {
    const side = approachSideFromCloses(bars10m, g, now, config.location.approachLookback10mBars);
    return { side, source: side === "UNKNOWN" ? "NO_10M_CLOSE_BEYOND_BAND" : "COMPLETED_10M_CLOSES" };
  }
  return { side: "UNKNOWN", source: "NO_APPROACH_INPUT" };
}

// Position labels for the record (same names as Zone Lab A1).
export function positionInZone(price, g) {
  const p = num(price);
  if (p === null || !g) return "UNKNOWN";
  if (p > g.high) return "ABOVE_ZONE";
  if (p < g.low) return "BELOW_ZONE";
  const d = p - g.midline;
  return Math.abs(d) <= g.midlineHalfBand ? "MIDLINE_BAND" : d > 0 ? "TOP_HALF" : "BOTTOM_HALF";
}

// Alarm from live price + last completed 10m bar (owner #506 rule, mirrored here).
function computeAlarm(g, price, last10m, approachSide, config) {
  // No as-of price: the alarm is UNKNOWN (never NONE / "outside"); the visit is left as is.
  if (num(price) === null) return { alarm: "UNKNOWN", source: "NO_AS_OF_PRICE", relation: "UNKNOWN" };
  const rel = relationOf(price, g);
  // Near = in the buffer on the APPROACH side only; beyond the far edge is outside (no buffer there).
  const onApproachSide = (rel === "ABOVE_ZONE" && approachSide === "ABOVE") || (rel === "BELOW_ZONE" && approachSide === "BELOW");
  let live = null;
  if (rel === "INSIDE") live = "AT_ZONE";
  else if (onApproachSide && inZoneOrApproachBand(price, g, approachSide)) live = "NEAR_ZONE";
  let wick = null;
  if (config.location.wicksCount10m && last10m) {
    if (last10m.high >= g.low && last10m.low <= g.high) wick = "AT_ZONE";
    else if (onApproachSide && rangeTouchesApproachBand(last10m, g, approachSide)) wick = "NEAR_ZONE";
  }
  const rank = { AT_ZONE: 2, NEAR_ZONE: 1 };
  const alarm = (rank[live] || 0) >= (rank[wick] || 0) ? live : wick;
  return { alarm: alarm || "NONE", source: !alarm ? null : alarm === live ? "LIVE_PRICE" : "COMPLETED_10M_WICK", relation: rel };
}

function zoneFromCandidate(c, h) {
  return c?.entryZone ?? h?.entryZone ?? c?.location ?? h?.zone ?? null;
}

// Engine 26 watch side (rule 14 conflict input): the first field that names a side.
function watchSideOf(c, h) {
  const side = (x) => {
    const v = String(x ?? "").toUpperCase();
    return ["LONG", "BULLISH", "BUY", "UP"].includes(v) ? "LONG" : ["SHORT", "BEARISH", "SELL", "DOWN"].includes(v) ? "SHORT" : null;
  };
  for (const v of [c?.expectedReactionDirection, c?.expectedReversalDirection, c?.directionBias, c?.tradeDirectionBias, h?.expectedReactionDirection]) {
    if (side(v)) return side(v);
  }
  return "NEUTRAL";
}

export function readLocation({
  engine26LocationCandidate = null,
  engine26ReactionHandoff = null,
  price = null,
  last10m = null,
  bars10m = null,
  now = null,
  approachSide = null,
  priorVisit = null,
  config = ENGINE3_V7_CONFIG,
} = {}) {
  const c = engine26LocationCandidate && typeof engine26LocationCandidate === "object" ? engine26LocationCandidate : null;
  const h = engine26ReactionHandoff && typeof engine26ReactionHandoff === "object" ? engine26ReactionHandoff : null;
  const la = c?.locationAlarm;
  const v2 = la && typeof la === "object" && String(la.version ?? "").startsWith("engine26.locationAlarm.v2");
  let g = null, source = "NONE", alarmInfo = { alarm: "NONE", source: null, relation: "UNKNOWN" };
  const tenMin = Array.isArray(bars10m) ? bars10m : null;
  const last = last10m ?? tenMin?.at(-1) ?? null;

  if (v2) {
    source = "ENGINE26_ALARM_V2";
    g = zoneGeometry(la.atZone ?? null, config) ?? zoneGeometry(zoneFromCandidate(c, h), config);
    const alarm = la.atZone && (la.state === "AT_ZONE" || la.state === "NEAR_ZONE") ? la.state : "NONE";
    alarmInfo = { alarm, source: la.atZone?.source ?? null, relation: relationOf(price, g) };
  } else {
    g = zoneGeometry(zoneFromCandidate(c, h), config);
  }
  const approach = resolveApproachSide({ g, priorVisit, approachSide, bars10m: tenMin, now, config });
  if (!v2 && g) { source = "ADAPTER_CANDIDATE"; alarmInfo = computeAlarm(g, num(price), last, approach.side, config); }

  const authorized = Boolean(c && h && (c.active === true || h.candidateActive === true) &&
    h.authorizeEngine3Evaluation === true && h.terminalLifecycle !== true);
  const nearest = (z) => (z && num(z.low) !== null && num(z.high) !== null ? { low: num(z.low), high: num(z.high), zoneId: z.zoneId ?? null } : null);
  return {
    source,
    alarm: g ? alarmInfo.alarm : "NONE",
    alarmSource: alarmInfo.source,
    relation: alarmInfo.relation,
    zone: g,
    zoneKey: g ? g.key : null,
    candidateId: c?.candidateId ?? h?.candidateId ?? null,
    zoneId: g?.zoneId ?? c?.zoneId ?? h?.zoneId ?? null,
    price: num(price),
    // null = no price (unknown), never "outside".
    // Owner §8: zone or the buffer on the APPROACH side only (the Engine 6 v7 live gate reads this).
    priceInZoneOrBand: num(price) === null || !g ? null : inZoneOrApproachBand(price, g, approach.side),
    approachSide: g ? approach.side : null,
    approachSideSource: approach.source,
    position: positionInZone(price, g),
    engine26Authorized: authorized,
    engine26WatchSide: watchSideOf(c, h),
    nearestAbove: v2 ? nearest(la.nearestAbove) : null,
    nearestBelow: v2 ? nearest(la.nearestBelow) : null,
  };
}

// Engine 18 levels as location context only (ported from B2; no network/disk).
// TODO(Engine 3 Lead / owner): Engine 18 data is not in-process in the snapshot
// child process. If approved, pass the latest engine18.levelRecord.v1 record
// known at the evaluation instant (record.t <= now). Until then: unavailable.
export function readEngine18Context({ engine18Record = null, g = null, now = null, approachSide = "UNKNOWN", config = ENGINE3_V7_CONFIG } = {}) {
  const off = (reason) => ({ available: false, reason, defendedAgainst: { LONG: false, SHORT: false }, defenseFailing: { LONG: false, SHORT: false } });
  try {
    if (!engine18Record) return off("NOT_IN_PROCESS_TODO");
    const tMs = num(engine18Record.t) !== null ? engine18Record.t * 1000 : null;
    if (num(now) === null || tMs === null || !g) return off("RECORD_OR_ZONE_INVALID");
    if (tMs > now) return off("FUTURE_RECORD_REJECTED");
    if (now - tMs > config.engine18.maxRecordAgeMs) return off("RECORD_STALE");
    const protects = (s) => (String(s).toUpperCase() === "BUY" ? "LONG" : String(s).toUpperCase() === "SELL" ? "SHORT" : null);
    const r = config.engine18.conflictRangePctOfWidth * g.width;
    const out = { available: true, reason: "LOCATION_CONTEXT_ONLY", defendedAgainst: { LONG: false, SHORT: false }, defenseFailing: { LONG: false, SHORT: false } };
    const lines = [...(Array.isArray(engine18Record.lines) ? engine18Record.lines : []), ...(Array.isArray(engine18Record.watched) ? engine18Record.watched : [])];
    for (const l of lines) {
      const p = num(l?.price), side = protects(l?.side);
      if (p === null || !side) continue;
      if (String(l.vote).toUpperCase() === "DEFENDED") {
        if (side === "SHORT" && p >= g.midline && p <= g.high + r) out.defendedAgainst.LONG = true;
        if (side === "LONG" && p <= g.midline && p >= g.low - r) out.defendedAgainst.SHORT = true;
      }
      if (Array.isArray(l.warnings) && l.warnings.includes("DEFENSE_FAILING") && inZoneOrApproachBand(p, g, approachSide)) out.defenseFailing[side] = true;
    }
    return out;
  } catch {
    return off("ENGINE18_CONTEXT_ERROR_IGNORED");
  }
}

export default readLocation;
