// services/core/logic/engine26/engine26ALocation.js
//
// Engine 26A — location alarm v3 (owner plan Dec 3 2026, PAPER-first).
// Flag ENGINE26_LOCATION_V3 (default OFF). Folds in PR #507 (location alarm V2).
//
// One question only: "Is ES price at a meaningful owner negotiated zone right now?"
//
// Rules (owner §5, §8):
//  - Every cycle, check ALL owner negotiated zones (readManualImbalanceZones.js,
//    read-only). Identical zone lines are counted once, in memory only.
//  - Buffer = max(15% of zone width, 2.0 pts), APPROACH SIDE ONLY. Same rule
//    and same code as Engine 3 v7 (logic/engine3/v7/zoneBuffer.js).
//  - Approach side = the side price was on before it reached the zone (last
//    completed 10m close outside the zone and both buffers). Price that came
//    through the zone and is past the FAR edge gets no buffer: AWAY (sweep or
//    break is Engine 3's call).
//  - States: IN_ZONE > IN_BUFFER (live price) > WICK_TOUCH (last completed 10m
//    bar's range reached the zone or approach buffer) > AWAY.
//  - Overlapping zones: every active zone is reported. No winner is chosen.
//  - Visit id: logical zone key + the start of the first completed 10m bar of
//    the unbroken run of contact, re-derived from the bars every cycle. Same
//    visit = same id (also after a restart or the ES roll); re-entry = new id.
//  - Open PAPER trade: its zone and its own candidateId stay reported until the
//    trade closes.
//
// Never: direction, EMA posture, sweep/reclaim facts, Engine 22, memory files,
// target selection, stops, reward/risk, permission, execution, management.
// Pure, synchronous, no network, no disk (the zone file read is injected).

import { createHash } from "node:crypto";
import {
  zoneBufferPoints,
  approachBand,
  ZONE_BUFFER_PCT_OF_WIDTH,
  ZONE_BUFFER_MIN_POINTS,
} from "../engine3/v7/zoneBuffer.js";
import {
  buildZoneGeometry,
  priceInBand,
  rangeOverlapsBand,
  isEngine26MidlineZonesEnabled,
  TRADE_ZONE_HALF_WIDTH_POINTS,
  READ_BAND_HALF_WIDTH_POINTS,
} from "./zoneGeometry.js";

export { isEngine26MidlineZonesEnabled };

export const ENGINE26_LOCATION_V3_VERSION = "engine26.location.v3";

// Owner LOCKED Dec 3 11:36 AZ: a completed 10m wick that reaches the zone or
// approach buffer notifies Engines 3/4 to start watching; the bar does NOT
// need to close in the band. Keep false.
export const ENGINE26_LOCATION_V3_WICK_REQUIRES_CLOSE_IN_BAND = false;

const TEN_MINUTES_MS = 10 * 60 * 1000;
const PREVIOUS_CYCLE_MAX_AGE_MS = 75 * 60 * 1000; // covers the 60-min daily CME break
const HOLD_ON_MISSING_INPUT_MAX_AGE_MS = 15 * 60 * 1000;
const STATE_RANK = { IN_ZONE: 3, IN_TRADE_ZONE: 3, IN_BUFFER: 2, IN_READ_BAND: 2, WICK_TOUCH: 1, HELD_LAST_10M_BAR_IN_READ_BAND: 1, AWAY: 0 };
const LEGACY_ZONE_SOURCE = "ENGINE26_MANUAL_NEGOTIATED";

// Visit continuity v2 (issue #771, Dec 11): a visit never restarts while
// price stays in the zone or its buffer, including after a server restart.
export function isEngine26VisitContinuityV2Enabled(env = process.env) {
  const raw = String(env?.ENGINE26_VISIT_CONTINUITY_V2 ?? "").trim().toUpperCase();
  return ["1", "TRUE", "YES", "ON", "ENABLED"].includes(raw);
}

export function isEngine26LocationV3Enabled(env = process.env) {
  const raw = String(env?.ENGINE26_LOCATION_V3 ?? "").trim().toUpperCase();
  return ["1", "TRUE", "YES", "ON", "ENABLED"].includes(raw);
}

const num = (v) =>
  v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
const r2 = (v) => (v === null ? null : Math.round(v * 100) / 100);
const text = (v) => (v === null || v === undefined ? "" : String(v).trim());

function hash(prefix, parts) {
  const body = parts.map((p) => String(p ?? "NULL").trim().toUpperCase()).join("|");
  return `${prefix}-${createHash("sha256").update(body).digest("hex").slice(0, 20)}`;
}

function parseTimeMs(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" || /^\d+(\.\d+)?$/.test(String(value))) {
    const n = Number(value);
    return Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : null;
  }
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());

// Legacy Engine 26 zone id (same formula as buildEngine26LocationCandidate
// buildCanonicalZoneId), so trades opened under the old engine still match.
export function legacyEngine26ZoneId(symbol, lo, hi) {
  return hash("E26Z", [symbol, LEGACY_ZONE_SOURCE, "NEGOTIATED", "10m", lo, hi]);
}

/**
 * Owner negotiated zones -> deduplicated geometry. Identical lines (same lo/hi)
 * become one logical zone. The logical key uses the ORIGINAL (source-contract)
 * prices when present, so it does not change when the roll adjustment changes.
 */
export function normalizeOwnerZones(negotiatedZones = [], symbol = "ES") {
  const byKey = new Map();
  for (const z of Array.isArray(negotiatedZones) ? negotiatedZones : []) {
    const a = num(z?.lo ?? z?.low);
    const b = num(z?.hi ?? z?.high);
    if (a === null || b === null) continue;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const width = hi - lo;
    if (!(width > 0)) continue;
    const oa = num(z?.originalLo);
    const ob = num(z?.originalHi);
    const basisLo = oa !== null && ob !== null ? Math.min(oa, ob) : lo;
    const basisHi = oa !== null && ob !== null ? Math.max(oa, ob) : hi;
    const dedupeKey = `${lo}|${hi}`;
    const existing = byKey.get(dedupeKey);
    if (existing) {
      existing.duplicateCount += 1;
      if (z?.upstreamId || z?.id) existing.upstreamIds.push(text(z.upstreamId ?? z.id));
      continue;
    }
    byKey.set(dedupeKey, {
      id: legacyEngine26ZoneId(symbol, lo, hi),
      logicalKey: hash("E26L", [symbol, "OWNER_NEGOTIATED", basisLo, basisHi]),
      lo,
      hi,
      mid: r2((lo + hi) / 2),
      width: r2(width),
      bufferPts: r2(zoneBufferPoints(width, ZONE_BUFFER_PCT_OF_WIDTH, ZONE_BUFFER_MIN_POINTS)),
      originalLo: basisLo,
      originalHi: basisHi,
      upstreamIds: z?.upstreamId || z?.id ? [text(z.upstreamId ?? z.id)] : [],
      duplicateCount: 0,
    });
  }
  return [...byKey.values()].sort((x, y) => x.lo - y.lo || x.hi - y.hi);
}

/**
 * Completed 10m bars at the snapshot time: marked completed, or not marked
 * incomplete and its 10 minutes have ended. Never a bar still forming.
 */
export function completedBars10m(bars10m = [], snapshotTime = null) {
  const nowMs = parseTimeMs(snapshotTime);
  const out = [];
  for (const bar of Array.isArray(bars10m) ? bars10m : []) {
    if (bar?.completed === false) continue;
    const high = num(bar?.high ?? bar?.h);
    const low = num(bar?.low ?? bar?.l);
    const close = num(bar?.close ?? bar?.c);
    const startMs = parseTimeMs(bar?.time ?? bar?.t ?? bar?.tSec ?? bar?.timestamp);
    if (high === null || low === null || close === null || startMs === null) continue;
    const closeMs = startMs + TEN_MINUTES_MS;
    if (nowMs !== null && closeMs > nowMs) continue;
    if (bar?.completed !== true && nowMs === null) continue;
    out.push({ startMs, closeMs, high, low, close });
  }
  out.sort((a, b) => a.startMs - b.startMs);
  // Drop exact duplicate bar times (keep the last copy).
  return out.filter((b, i) => i === out.length - 1 || out[i + 1].startMs !== b.startMs);
}

const geom = (zone) => ({ low: zone.lo, high: zone.hi, band: zone.bufferPts });

function sideAfterClose(prevSide, close, zone) {
  if (close > zone.hi + zone.bufferPts) return "ABOVE";
  if (close < zone.lo - zone.bufferPts) return "BELOW";
  return prevSide;
}

function barTouches(bar, zone, side, wickRequiresCloseInBand) {
  const band = approachBand(geom(zone), side);
  if (!band) return false;
  if (wickRequiresCloseInBand) return bar.close >= band.low && bar.close <= band.high;
  return bar.high >= band.low && bar.low <= band.high;
}

/**
 * Walk completed bars forward for one zone. For each bar: the approach side
 * BEFORE the bar (from earlier closes) and whether the bar touched the zone
 * or its approach-side buffer.
 */
function scanZone(zone, bars, wickRequiresCloseInBand) {
  let side = "UNKNOWN";
  const rows = bars.map((bar) => {
    const sideBefore = side;
    const touched = barTouches(bar, zone, sideBefore, wickRequiresCloseInBand);
    side = sideAfterClose(side, bar.close, zone);
    return { bar, sideBefore, touched };
  });
  return { rows, sideNow: side };
}

function liveStateFor(zone, price, scan, wickRequiresCloseInBand) {
  const side = scan.sideNow;
  if (price !== null && price >= zone.lo && price <= zone.hi) return { state: "IN_ZONE", side };
  const band = approachBand(geom(zone), side);
  if (price !== null && band && price >= band.low && price <= band.high) return { state: "IN_BUFFER", side };
  const last = scan.rows.at(-1);
  if (last && barTouches(last.bar, zone, last.sideBefore, wickRequiresCloseInBand)) {
    return { state: "WICK_TOUCH", side };
  }
  return { state: "AWAY", side };
}

/**
 * Visit start for an active zone: first completed bar of the unbroken run of
 * touching bars ending at the latest completed bar. If the latest completed
 * bar did not touch (contact only from the live price), the visit starts with
 * the current (forming) bar. truncated = the run reaches the first bar we have.
 */
function visitStartFor(scan, snapshotMs) {
  const rows = scan.rows;
  let i = rows.length - 1;
  if (i < 0 || !rows[i].touched) {
    const formingStart =
      rows.length > 0
        ? rows.at(-1).bar.startMs + TEN_MINUTES_MS
        : snapshotMs !== null
        ? Math.floor(snapshotMs / TEN_MINUTES_MS) * TEN_MINUTES_MS
        : null;
    return { startMs: formingStart, truncated: false };
  }
  while (i > 0 && rows[i - 1].touched) i -= 1;
  return { startMs: rows[i].bar.startMs, truncated: i === 0 };
}

const tradeOpenedMs = (t) => {
  for (const v of [t?.entry?.filledAt, t?.entry?.time, t?.openedAt, t?.createdAt]) {
    const ms = parseTimeMs(v);
    if (ms !== null) return ms;
  }
  return null;
};

function tradeZoneBounds(t) {
  for (const z of [t?.entryZone, t?.identity?.entryZone, t?.setup?.entryZone, t?.setup?.engine26?.entryZone]) {
    const a = num(z?.low ?? z?.lo);
    const b = num(z?.high ?? z?.hi);
    if (a !== null && b !== null && Math.max(a, b) > Math.min(a, b)) return { lo: Math.min(a, b), hi: Math.max(a, b) };
  }
  return null;
}

/** The most recently opened open Strategy 1 PAPER trade for this symbol/strategy. */
export function findOpenStrategy1Trade({ openPaperTrades = [], symbol, strategyId } = {}) {
  const trades = (Array.isArray(openPaperTrades) ? openPaperTrades : [])
    .filter(
      (t) =>
        text(t?.symbol).toUpperCase() === text(symbol).toUpperCase() &&
        text(t?.strategyId ?? t?.identity?.strategyId) === text(strategyId) &&
        text(t?.status).toUpperCase() === "OPEN" &&
        text(t?.accountMode).toUpperCase() === "PAPER"
    )
    .map((t, index) => ({
      index,
      openedMs: tradeOpenedMs(t),
      tradeId: text(t?.tradeId ?? t?.id) || null,
      candidateId:
        text(t?.candidateId ?? t?.identity?.candidateId ?? t?.setup?.candidateId ?? t?.setup?.engine26?.candidateId) ||
        null,
      zoneId: text(t?.zoneId ?? t?.identity?.zoneId ?? t?.setup?.zoneId ?? t?.setup?.engine26?.zoneId) || null,
      bounds: tradeZoneBounds(t),
    }));
  if (!trades.length) return null;
  trades.sort((a, b) => (a.openedMs ?? -Infinity) - (b.openedMs ?? -Infinity) || a.index - b.index);
  return { ...trades.at(-1), openTradeCount: trades.length };
}

const zoneView = (z, extra = {}) => ({
  id: z.id,
  logicalKey: z.logicalKey,
  lo: z.lo,
  hi: z.hi,
  mid: z.mid,
  width: z.width,
  bufferPts: z.bufferPts,
  ...extra,
});

/**
 * Location alarm for the current cycle.
 *
 * @param negotiatedZones  owner negotiated zones (readManualImbalanceZones().negotiatedZones)
 * @param currentPrice     live ES price (follows ES_CONTRACT_OVERRIDE)
 * @param bars10m          10m bars (forming bar ignored)
 * @param snapshotTime     ISO or ms
 * @param openPaperTrades  open trades (only used to keep an open trade's zone)
 * @param previousLocation previous cycle's engine26.location.v3 (only used when
 *                         a visit is longer than the bar window)
 */
export function resolveEngine26ALocation({
  symbol = "ES",
  strategyId = "intraday_scalp@10m",
  negotiatedZones = [],
  currentPrice = null,
  priceAsOf = null,
  contract = null,
  bars10m = [],
  snapshotTime = null,
  openPaperTrades = [],
  previousLocation = null,
  wickRequiresCloseInBand = ENGINE26_LOCATION_V3_WICK_REQUIRES_CLOSE_IN_BAND,
  midlineZones = false,
  midlineEndRule = "COMPLETED_10M_BAR_OUTSIDE",
  visitContinuityV2 = false,
} = {}) {
  const reasonCodes = [];
  const price = num(currentPrice);
  const snapshotMs = parseTimeMs(snapshotTime);
  const zones = normalizeOwnerZones(negotiatedZones, symbol);
  const bars = completedBars10m(bars10m, snapshotTime);

  if (zones.some((z) => z.duplicateCount > 0)) reasonCodes.push("ENGINE26A_DUPLICATE_ZONE_LINES_COUNTED_ONCE");
  if (!zones.length) reasonCodes.push("ENGINE26A_NO_OWNER_ZONES");
  if (price === null) reasonCodes.push("ENGINE26A_NO_PRICE");
  if (!bars.length) reasonCodes.push("ENGINE26A_NO_COMPLETED_10M_BARS");

  // v2: a cycle with no price or no completed bars must not end or restart a
  // visit. Keep the last good location (if recent) and say so.
  if (visitContinuityV2 && (price === null || !bars.length)) {
    const heldAsOf = parseTimeMs(previousLocation?.priceAsOf);
    const nowMs = parseTimeMs(snapshotTime);
    if (
      previousLocation?.engine === ENGINE26_LOCATION_V3_VERSION &&
      heldAsOf !== null && nowMs !== null && nowMs >= heldAsOf && nowMs - heldAsOf <= HOLD_ON_MISSING_INPUT_MAX_AGE_MS
    ) {
      return {
        ...previousLocation,
        heldFromPrevious: true,
        heldSince: previousLocation.heldSince ?? previousLocation.priceAsOf,
        priceAsOf: previousLocation.priceAsOf,
        reasonCodes: [...new Set([...(previousLocation.reasonCodes || []).filter((r) => r !== "ENGINE26A_INPUT_MISSING_HELD_PREVIOUS"), ...reasonCodes, "ENGINE26A_INPUT_MISSING_HELD_PREVIOUS"])],
      };
    }
  }

  // Previous cycle (only if recent): keeps a visit's start when the bars
  // cannot see it, and starts a NEW visit when the alarm went off and came
  // back inside the same 10m bar. Without it (restart, deploy) the start is
  // re-derived from the bars; that can only fall back to an OLDER visit id,
  // which Engine 8 already refuses, never invent a duplicate.
  const prevAsOfMs = parseTimeMs(previousLocation?.priceAsOf);
  const prevFresh =
    previousLocation?.engine === ENGINE26_LOCATION_V3_VERSION &&
    prevAsOfMs !== null &&
    snapshotMs !== null &&
    snapshotMs >= prevAsOfMs &&
    snapshotMs - prevAsOfMs <= PREVIOUS_CYCLE_MAX_AGE_MS;
  // Each mode keeps its own previous visits (main list, or the midline shadow).
  const prevListFor = (mode) => {
    if (!prevFresh) return [];
    const prevMode = previousLocation?.midlineZones === true ? "MIDLINE" : "BUFFER";
    const list = mode === prevMode ? previousLocation?.zones : mode === "MIDLINE" ? previousLocation?.midlineShadow?.zones : null;
    return Array.isArray(list) ? list.filter((z) => z?.logicalKey && z?.visitStartedAt) : [];
  };

  // Midline geometry for every zone (published in both modes).
  const geometry = buildZoneGeometry(zones);
  const geoOf = (zone) => geometry.get(zone.id) || null;
  const geoFields = (zone) => {
    const g = geoOf(zone);
    return g
      ? { midline: g.midline, tradeZone: g.tradeZone, readBand: g.readBand, nextZoneUp: g.nextZoneUp, nextZoneDown: g.nextZoneDown }
      : {};
  };

  function resolveVisit(zone, v, prevZones, codes) {
    let startMs = v.startMs;
    const prev = prevZones.get(zone.logicalKey);
    const prevMs = parseTimeMs(prev?.visitStartedAt);
    if (visitContinuityV2) {
      // v2: only COMPLETED 10m bars can end a visit. One odd cycle (crash,
      // missing price, a second builder) never starts a new one.
      if (prev && prevMs !== null) {
        if (startMs !== null && startMs > prevMs && !v.truncated) {
          // A completed bar after the previous start did not touch: real exit.
          codes.push("ENGINE26A_VISIT_ENDED_BY_COMPLETED_BAR_NEW_VISIT");
        } else {
          // Continuing visit: identity never changes, not even to an earlier start.
          if (startMs !== prevMs) codes.push("ENGINE26A_VISIT_START_CARRIED_FROM_PREVIOUS_CYCLE");
          startMs = prevMs;
        }
      } else if (v.truncated) {
        codes.push("ENGINE26A_VISIT_START_AT_BAR_WINDOW_EDGE");
      }
      const visitStartedAt = iso(startMs);
      return { visitStartedAt, visitId: hash("E26V", [symbol, zone.logicalKey, visitStartedAt]) };
    }
    if (prev && prevMs !== null) {
      // Continuing visit: keep its start unless the bars show contact broke after it.
      if (startMs === null || startMs <= prevMs || v.truncated) {
        if (startMs !== prevMs) codes.push("ENGINE26A_VISIT_START_CARRIED_FROM_PREVIOUS_CYCLE");
        startMs = prevMs;
      }
    } else if (prevFresh && startMs !== null && startMs <= prevAsOfMs) {
      // Alarm was off last cycle (or another zone had it) and is back inside the same bar run: new visit.
      startMs = Math.floor(snapshotMs / 60_000) * 60_000;
      codes.push("ENGINE26A_REENTRY_SAME_BAR_NEW_VISIT");
    } else if (v.truncated) {
      codes.push("ENGINE26A_VISIT_START_AT_BAR_WINDOW_EDGE");
    }
    const visitStartedAt = iso(startMs);
    return { visitStartedAt, visitId: hash("E26V", [symbol, zone.logicalKey, visitStartedAt]) };
  }

  // BUFFER mode (owner §8): drawn edges + max(15%, 2 pts) approach-side buffer + 10m wick carry.
  function evaluateBufferMode(codes) {
    const prevZones = new Map(prevListFor("BUFFER").map((z) => [z.logicalKey, z]));
    return zones.map((zone) => {
      const scan = scanZone(zone, bars, wickRequiresCloseInBand);
      const live = liveStateFor(zone, price, scan, wickRequiresCloseInBand);
      const visit = live.state !== "AWAY" ? resolveVisit(zone, visitStartFor(scan, snapshotMs), prevZones, codes) : { visitStartedAt: null, visitId: null };
      const distancePts =
        price === null ? null : price < zone.lo ? r2(zone.lo - price) : price > zone.hi ? r2(price - zone.hi) : 0;
      return { zone, live, ...visit, distancePts };
    });
  }

  // MIDLINE mode (owner Dec 6-7): reading area = midline ± 30 (capped halfway
  // to neighbours), both sides, live price only (no far-side rule, no wick carry).
  function evaluateMidlineMode(codes) {
    const prevList = prevListFor("MIDLINE");
    const prevZones = new Map(prevList.map((z) => [z.logicalKey, z]));
    // Live presence wins: a zone is only "held" by the last 10m bar when price
    // is not live inside any reading area (bands never overlap, so at most one).
    const liveSomewhere =
      price !== null && zones.some((zone) => priceInBand(price, geoOf(zone)?.readBand));
    // Between two reading areas with the last bar touching both: only the zone
    // that had the visit last cycle stays held (else the band nearest price).
    let heldKey = null;
    if (!liveSomewhere && midlineEndRule === "COMPLETED_10M_BAR_OUTSIDE" && price !== null && (bars.length || prevList.length)) {
      const last = bars.at(-1) ?? { low: NaN, high: NaN };
      const prevKeys = new Set(prevList.map((z) => z.logicalKey));
      // Price was live in a zone earlier in the CURRENT (forming) 10m bar: that
      // bar has not completed outside the area yet, so the zone is still held.
      const formingStartMs = snapshotMs !== null ? Math.floor(snapshotMs / TEN_MINUTES_MS) * TEN_MINUTES_MS : null;
      const prevInFormingBar = prevAsOfMs !== null && formingStartMs !== null && prevAsOfMs >= formingStartMs;
      // The hold only keeps an EXISTING visit alive (never starts one from a
      // wick): with a fresh previous cycle the zone must have had the visit.
      // After a restart (no previous cycle) the completed bars decide.
      const candidates = zones.filter(
        (zone) =>
          (prevFresh ? prevKeys.has(zone.logicalKey) : true) &&
          (rangeOverlapsBand(last.low, last.high, geoOf(zone)?.readBand) ||
            (prevInFormingBar && prevKeys.has(zone.logicalKey)))
      );
      const keep =
        candidates.find((zone) => prevKeys.has(zone.logicalKey)) ||
        candidates
          .map((zone) => {
            const b = geoOf(zone).readBand;
            return { zone, d: price < b.low ? b.low - price : price > b.high ? price - b.high : 0 };
          })
          .sort((a, b) => a.d - b.d)[0]?.zone ||
        null;
      heldKey = keep?.logicalKey ?? null;
    }
    return zones.map((zone) => {
      const g = geoOf(zone);
      const rows = bars.map((bar) => ({ bar, touched: rangeOverlapsBand(bar.low, bar.high, g?.readBand) }));
      const liveState = !g || price === null
        ? "AWAY"
        : priceInBand(price, g.tradeZone)
        ? "IN_TRADE_ZONE"
        : priceInBand(price, g.readBand)
        ? "IN_READ_BAND"
        : "AWAY";
      // End rule: the visit ends only when a completed 10m bar is fully outside
      // the reading area (live price stepping out mid-bar does not end it).
      // This stops edge flicker; it is not the §8 wick carry (no buffer, both sides).
      const lastRow = rows.at(-1);
      const state =
        liveState === "AWAY" && !liveSomewhere && midlineEndRule === "COMPLETED_10M_BAR_OUTSIDE" && zone.logicalKey === heldKey
          ? "HELD_LAST_10M_BAR_IN_READ_BAND"
          : liveState;
      const live = { state, side: g && price !== null ? (price < g.midline ? "BELOW_MIDLINE" : price > g.midline ? "ABOVE_MIDLINE" : "AT_MIDLINE") : "UNKNOWN" };
      let visit = { visitStartedAt: null, visitId: null };
      let handoffFrom = null;
      if (state !== "AWAY") {
        visit = resolveVisit(zone, visitStartFor({ rows }, snapshotMs), prevZones, codes);
        if (!prevZones.has(zone.logicalKey) && prevList.length) {
          const from = prevList[0];
          const neighbour = [g?.nextZoneUp?.zoneId, g?.nextZoneDown?.zoneId].includes(from.id);
          handoffFrom = { zoneId: from.id ?? null, visitId: from.visitId ?? null, logicalKey: from.logicalKey, midline: from.midline ?? null, neighbour };
          if (neighbour) codes.push("ENGINE26A_HANDOFF_AT_HALFWAY");
        }
      }
      const distancePts =
        !g || price === null ? null : r2(Math.abs(price - g.midline));
      return { zone, live, ...visit, distancePts, handoffFrom };
    });
  }

  // One view (alarm, visit, active zones, nearest zones) from evaluated zones.
  function buildView(evaluated, mode, codes) {
    const active = evaluated.filter((e) => e.live.state !== "AWAY");
    if (active.length > 1) codes.push("ENGINE26A_SEVERAL_ZONES_ACTIVE_ALL_REPORTED");
    if (mode === "BUFFER") {
      const farSide = evaluated.some(
        (e) =>
          e.live.state === "AWAY" &&
          price !== null &&
          e.live.side !== "UNKNOWN" &&
          ((e.live.side === "BELOW" && price > e.zone.hi && price <= e.zone.hi + e.zone.bufferPts) ||
            (e.live.side === "ABOVE" && price < e.zone.lo && price >= e.zone.lo - e.zone.bufferPts))
      );
      if (farSide) codes.push("ENGINE26A_PRICE_PAST_FAR_EDGE_NO_BUFFER");
    }
    // Top-level visit: the active zone visit that started first (a fact, not a
    // preference). Same start bar -> one combined id.
    let visitId = null;
    let visitStartedAt = null;
    if (active.length) {
      const earliest = Math.min(...active.map((e) => parseTimeMs(e.visitStartedAt) ?? Infinity));
      const first = active.filter((e) => (parseTimeMs(e.visitStartedAt) ?? Infinity) === earliest);
      visitStartedAt = first[0].visitStartedAt;
      visitId = first.length === 1 ? first[0].visitId : hash("E26V", ["OVERLAP", ...first.map((e) => e.visitId).sort()]);
    }
    const state = active.reduce((best, e) => (STATE_RANK[e.live.state] > STATE_RANK[best] ? e.live.state : best), "AWAY");
    const mid = (e) => geoOf(e.zone)?.midline ?? e.zone.mid;
    const above =
      price === null
        ? null
        : mode === "MIDLINE"
        ? evaluated.filter((e) => e.live.state === "AWAY" && mid(e) > price).sort((a, b) => mid(a) - mid(b))[0] || null
        : evaluated.filter((e) => e.zone.lo > price).sort((a, b) => a.zone.lo - b.zone.lo)[0] || null;
    const below =
      price === null
        ? null
        : mode === "MIDLINE"
        ? evaluated.filter((e) => e.live.state === "AWAY" && mid(e) < price).sort((a, b) => mid(b) - mid(a))[0] || null
        : evaluated.filter((e) => e.zone.hi < price).sort((a, b) => b.zone.hi - a.zone.hi)[0] || null;
    const nearestView = (e) =>
      e ? zoneView(e.zone, { state: e.live.state, distancePts: e.distancePts, approachSide: e.live.side, ...geoFields(e.zone) }) : null;
    return {
      alarm: active.length > 0,
      state,
      visitId,
      visitStartedAt,
      zones: active.map((e) =>
        zoneView(e.zone, {
          state: e.live.state,
          approachSide: e.live.side,
          visitId: e.visitId,
          visitStartedAt: e.visitStartedAt,
          distancePts: e.distancePts,
          ...geoFields(e.zone),
          ...(e.handoffFrom ? { handoffFrom: e.handoffFrom } : {}),
        })
      ),
      nearestAbove: nearestView(above),
      nearestBelow: nearestView(below),
      handoffFrom: active.find((e) => e.handoffFrom)?.handoffFrom ?? null,
    };
  }

  const mainMode = midlineZones ? "MIDLINE" : "BUFFER";
  const evaluated = mainMode === "MIDLINE" ? evaluateMidlineMode(reasonCodes) : evaluateBufferMode(reasonCodes);
  const view = buildView(evaluated, mainMode, reasonCodes);
  const active = evaluated.filter((e) => e.live.state !== "AWAY");
  const { visitId, visitStartedAt, state } = view;
  let midlineShadow = null;
  if (mainMode === "BUFFER") {
    const shadowCodes = [];
    const shadowView = buildView(evaluateMidlineMode(shadowCodes), "MIDLINE", shadowCodes);
    midlineShadow = {
      engine: "engine26.location.v3.midlineShadow",
      shadowOnly: true,
      ...shadowView,
      reasonCodes: [...new Set([...shadowCodes, shadowView.alarm ? "ENGINE26A_LOCATION_ALARM_ON" : "ENGINE26A_LOCATION_ALARM_OFF"])],
    };
  }

  // Open PAPER trade keeps its zone.
  const openTrade = findOpenStrategy1Trade({ openPaperTrades, symbol, strategyId });
  let openTradeZone = null;
  if (openTrade) {
    const match =
      evaluated.find((e) => openTrade.zoneId && e.zone.id === openTrade.zoneId) ||
      evaluated.find(
        (e) =>
          openTrade.bounds &&
          ((e.zone.lo === openTrade.bounds.lo && e.zone.hi === openTrade.bounds.hi) ||
            (e.zone.originalLo === openTrade.bounds.lo && e.zone.originalHi === openTrade.bounds.hi))
      ) ||
      null;
    if (match) {
      openTradeZone = zoneView(match.zone, {
        ...geoFields(match.zone),
        state: match.live.state,
        tradeId: openTrade.tradeId,
        candidateId: openTrade.candidateId,
        inInventory: true,
      });
    } else {
      reasonCodes.push("ENGINE26A_OPEN_TRADE_ZONE_NOT_IN_INVENTORY");
      openTradeZone = openTrade.bounds
        ? {
            id: openTrade.zoneId,
            logicalKey: null,
            lo: openTrade.bounds.lo,
            hi: openTrade.bounds.hi,
            mid: r2((openTrade.bounds.lo + openTrade.bounds.hi) / 2),
            width: r2(openTrade.bounds.hi - openTrade.bounds.lo),
            bufferPts: null,
            state: null,
            tradeId: openTrade.tradeId,
            candidateId: openTrade.candidateId,
            inInventory: false,
          }
        : {
            id: openTrade.zoneId,
            tradeId: openTrade.tradeId,
            candidateId: openTrade.candidateId,
            inInventory: false,
          };
    }
    reasonCodes.push("ENGINE26A_OPEN_PAPER_TRADE_ZONE_KEPT");
    if (openTrade.openTradeCount > 1) reasonCodes.push("ENGINE26A_SEVERAL_OPEN_TRADES_LATEST_ZONE_KEPT");
  }

  reasonCodes.push(active.length ? "ENGINE26A_LOCATION_ALARM_ON" : "ENGINE26A_LOCATION_ALARM_OFF");
  reasonCodes.push("ENGINE26A_NO_DIRECTION_ENGINE3_OWNS_DIRECTION");

  return {
    engine: ENGINE26_LOCATION_V3_VERSION,
    midlineZones: mainMode === "MIDLINE",
    visitContinuityV2: visitContinuityV2 === true,
    alarm: active.length > 0,
    state,
    visitId,
    visitStartedAt,
    zones: view.zones,
    nearestAbove: view.nearestAbove,
    nearestBelow: view.nearestBelow,
    handoffFrom: view.handoffFrom,
    price,
    priceAsOf: priceAsOf ?? (snapshotMs !== null ? iso(snapshotMs) : null),
    contract: contract ?? null,
    openTradeZoneId: openTradeZone?.id ?? null,
    openTradeZone,
    zoneCount: zones.length,
    lastCompletedBar: bars.length
      ? { startedAt: iso(bars.at(-1).startMs), high: bars.at(-1).high, low: bars.at(-1).low, close: bars.at(-1).close }
      : null,
    rules:
      mainMode === "MIDLINE"
        ? {
            mode: "MIDLINE",
            tradeZoneHalfWidth: TRADE_ZONE_HALF_WIDTH_POINTS,
            readBandHalfWidth: READ_BAND_HALF_WIDTH_POINTS,
            neighbourCap: "HALFWAY_TO_NEXT_MIDLINE",
            farSideRule: false,
            wickCarry: false,
          }
        : {
            mode: "BUFFER",
            bufferPctOfWidth: ZONE_BUFFER_PCT_OF_WIDTH,
            bufferMinPoints: ZONE_BUFFER_MIN_POINTS,
            approachSideOnly: true,
            wickRequiresCloseInBand: wickRequiresCloseInBand === true,
          },
    midlineShadow,
    reasonCodes: [...new Set(reasonCodes)],
    noDirection: true,
    noPermissionCreated: true,
    noExecution: true,
  };
}

export default resolveEngine26ALocation;
