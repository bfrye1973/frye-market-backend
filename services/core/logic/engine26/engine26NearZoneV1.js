// services/core/logic/engine26/engine26NearZoneV1.js
//
// Engine 26 near-zone V1 (issue #503). Pure, deterministic helpers.
// Behind the flag ENGINE26_NEAR_ZONE_V1 (default OFF). With the flag off,
// nothing here is called and Engine 26 output is unchanged.
//
// Owner rule (§8, locked Nov 30, #446): 15% of the zone's width on the
// APPROACH side counts as at / touching the zone. The far side is never
// widened. The band never moves stops or targets (they use the real zone
// lines) and never allows a chase.
//
// Rules chosen here (documented in the PR and in docs/engine28/STATE.md):
//
// 1. Completed 10m bars only. A bar counts when it is marked completed, or
//    (no explicit flag) it is not the last bar of the array; and in every case
//    its close time (start + 10 min) must be at or before the snapshot time.
//    The forming bar is never read.
//
// 2. Approach side of a zone = where price came from: walking back through the
//    completed 10m closes, skip every close inside the zone or inside either
//    band; the first close above (zone high + band) means ABOVE (price coming
//    down onto the zone: LONG approach), the first close below (zone low -
//    band) means BELOW (price coming up: SHORT approach). No such close:
//    UNKNOWN, and the band is not applied (fail closed, same as the Engine 3
//    shadow episode tracker).
//
// 3. Near-zone contact (price outside the zone):
//      LONG  approach (side ABOVE): zoneHigh < price <= zoneHigh + band
//      SHORT approach (side BELOW): zoneLow - band <= price < zoneLow
//    band = max(pct * (zoneHigh - zoneLow), minPoints) (owner §8, 2-pt
//    minimum locked Dec 2 22:05 AZ), computed only by zoneBufferPoints()
//    (logic/engine3/v7/zoneBuffer.js). pct and minPoints are read from the single
//    owner-locked ENGINE3_SHADOW_CONFIG.zone (0.15 / 2.0).
//
// 4. Choosing between zones (hysteresis): price inside a zone is handled by
//    the existing Engine 26 contact rule. When two bands qualify at once, keep
//    the zone that was selected on the previous cycle (matched by its current
//    canonical id or by the previous candidate's own zoneId, so a trip whose
//    identity was kept across a rollover still matches); otherwise take the zone
//    in the swing direction (DOWN: zone below, UP: zone above); otherwise the
//    smaller distance-to-edge as a share of its band. A selection therefore
//    switches only when price leaves the zone and its band, enters another
//    zone, or reaches another zone's approach-side band.
//
// 5. Swing direction: last completed close vs the completed close 3 bars
//    earlier; equal -> last completed bar's close vs open; else FLAT. The
//    swing is CONFIRMED when the same read one completed bar earlier agrees.
//
// 6. Price not at any zone (not inside, not in a band) and no preserved
//    Engine 26 child: the candidate is the nearest zone in the confirmed swing
//    direction (DOWN: nearest zone below, UP: nearest zone above), within the
//    existing monitoring range. Swing not confirmed: keep the zone selected on
//    the previous cycle (hysteresis), else the existing ranking. A preserved
//    directional child (an Engine 26 trip already under way) is not replaced
//    while price travels; it is replaced when price reaches another zone
//    (inside, or its approach-side band), as inside contact already does.
//
// No permission, no execution, no authority over any other engine.

import { ENGINE3_SHADOW_CONFIG } from "../engine3/v6/engine3ShadowConfig.js";
import { zoneBufferPoints } from "../engine3/v7/zoneBuffer.js";

export const ENGINE26_NEAR_ZONE_V1_VERSION = "engine26.nearZone.v1";

// Single owner-locked value (0.15). Read, never redefined here.
export const ENGINE26_NEAR_ZONE_PCT_OF_WIDTH =
  ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth;
// Single owner-locked minimum (2.0 pts). Read, never redefined here.
export const ENGINE26_NEAR_ZONE_MIN_POINTS =
  ENGINE3_SHADOW_CONFIG.zone.approachToleranceMinPoints;

const TEN_MINUTES_MS = 10 * 60 * 1000;
const SWING_LOOKBACK_BARS = 3;
// Float guard for price differences (prices are 0.25 ticks).
const EPS = 1e-9;

const num = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const round2 = (value) =>
  value === null ? null : Math.round(value * 100) / 100;

export function isEngine26NearZoneV1Enabled(env = process.env) {
  const raw = String(env?.ENGINE26_NEAR_ZONE_V1 ?? "")
    .trim()
    .toLowerCase();
  return ["1", "true", "yes", "on"].includes(raw);
}

function parseTimeMs(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    // Seconds (bar times) vs milliseconds.
    return value < 1e12 ? value * 1000 : value;
  }
  const asNumber = Number(value);
  if (Number.isFinite(asNumber)) {
    return asNumber < 1e12 ? asNumber * 1000 : asNumber;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

export function completedBars10mAsOf(bars10m = [], snapshotTime = null) {
  const source = Array.isArray(bars10m) ? bars10m : [];
  const nowMs = parseTimeMs(snapshotTime);
  const out = [];

  source.forEach((bar, index) => {
    const completedByFlag =
      bar?.completed === true ||
      (bar?.completed !== false && index < source.length - 1);
    if (!completedByFlag) return;

    const open = num(bar?.open ?? bar?.o);
    const high = num(bar?.high ?? bar?.h);
    const low = num(bar?.low ?? bar?.l);
    const close = num(bar?.close ?? bar?.c);
    if (open === null || high === null || low === null || close === null) {
      return;
    }

    const startMs = parseTimeMs(bar?.time ?? bar?.t ?? bar?.tSec);
    const closeTimeMs = startMs === null ? null : startMs + TEN_MINUTES_MS;

    // Never use a bar that has not closed at the snapshot time.
    if (nowMs !== null && closeTimeMs !== null && closeTimeMs > nowMs) return;

    out.push({ startMs, closeTimeMs, open, high, low, close });
  });

  return out;
}

export function resolveSwingDirection(
  completedBars = [],
  lookback = SWING_LOOKBACK_BARS
) {
  if (!Array.isArray(completedBars) || completedBars.length === 0) {
    return "UNKNOWN";
  }
  const last = completedBars[completedBars.length - 1];
  if (completedBars.length > lookback) {
    const prior = completedBars[completedBars.length - 1 - lookback];
    if (last.close < prior.close) return "DOWN";
    if (last.close > prior.close) return "UP";
  }
  if (last.close < last.open) return "DOWN";
  if (last.close > last.open) return "UP";
  return "FLAT";
}

export function nearZoneGeometry(
  zone,
  pct = ENGINE26_NEAR_ZONE_PCT_OF_WIDTH,
  minPoints = ENGINE26_NEAR_ZONE_MIN_POINTS
) {
  const a = num(zone?.lo ?? zone?.low);
  const b = num(zone?.hi ?? zone?.high);
  if (a === null || b === null) return null;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const width = hi - lo;
  if (!(width > 0)) return null;
  // bandRaw is used for every comparison; bandPoints is the reported value.
  const bandRaw = zoneBufferPoints(width, pct, minPoints);
  return { lo, hi, width, bandRaw, bandPoints: round2(bandRaw) };
}

export function resolveApproachSide(geometry, completedBars = []) {
  if (!geometry) return "UNKNOWN";
  const upper = geometry.hi + geometry.bandRaw;
  const lower = geometry.lo - geometry.bandRaw;
  for (let i = completedBars.length - 1; i >= 0; i -= 1) {
    const close = completedBars[i].close;
    if (close > upper) return "ABOVE";
    if (close < lower) return "BELOW";
  }
  return "UNKNOWN";
}

/**
 * Near-zone contact for the current cycle.
 *
 * zones: approved negotiated zones in Engine 26 ranking order, each with
 *        lo / hi and a canonical zoneId (from the caller).
 * Returns { contact, swingDirection, approachZone, pctOfWidth, reasonCodes }.
 * contact is null when price is not within an approach-side band, or when it
 * is inside a zone (the existing inside-contact rule applies there).
 */
export function resolveEngine26NearZone({
  zones = [],
  currentPrice = null,
  bars10m = [],
  snapshotTime = null,
  previousZoneId = null,
  pct = ENGINE26_NEAR_ZONE_PCT_OF_WIDTH,
  minPoints = ENGINE26_NEAR_ZONE_MIN_POINTS,
} = {}) {
  const price = num(currentPrice);
  const completedBars = completedBars10mAsOf(bars10m, snapshotTime);
  const swingDirection = resolveSwingDirection(completedBars);
  const priorSwingDirection = resolveSwingDirection(completedBars.slice(0, -1));
  // A swing is confirmed when the last two completed-bar reads agree.
  const swingConfirmed =
    (swingDirection === "DOWN" || swingDirection === "UP") &&
    priorSwingDirection === swingDirection;
  const reasonCodes = [];

  const base = {
    version: ENGINE26_NEAR_ZONE_V1_VERSION,
    pctOfWidth: pct,
    minBandPoints: minPoints,
    swingDirection,
    swingConfirmed,
    completedBarsUsed: completedBars.length,
    lastCompletedBarCloseTimeMs:
      completedBars.length > 0
        ? completedBars[completedBars.length - 1].closeTimeMs
        : null,
  };

  if (price === null) {
    return { ...base, contact: null, approachZone: null, approachZoneRef: null, insideZoneId: null, reasonCodes: ["ENGINE26_NEAR_ZONE_V1_NO_PRICE"] };
  }

  const measured = (Array.isArray(zones) ? zones : [])
    .map((zone, rank) => {
      const geometry = nearZoneGeometry(zone, pct, minPoints);
      if (!geometry) return null;
      return { zone, zoneId: zone?.zoneId ?? null, rank, geometry };
    })
    .filter(Boolean);

  const inside = measured.find(
    (m) => price >= m.geometry.lo && price <= m.geometry.hi
  );

  // Nearest zone in the swing direction (diagnostic only).
  const below = measured
    .filter((m) => m.geometry.hi < price)
    .sort((a, b) => b.geometry.hi - a.geometry.hi)[0] || null;
  const above = measured
    .filter((m) => m.geometry.lo > price)
    .sort((a, b) => a.geometry.lo - b.geometry.lo)[0] || null;
  const approachPick = !swingConfirmed
    ? null
    : swingDirection === "DOWN" ? below : above;
  const approachZoneRef = approachPick ? approachPick.zone : null;
  const approachZone = approachPick
    ? {
        zoneId: approachPick.zoneId,
        low: approachPick.geometry.lo,
        high: approachPick.geometry.hi,
        side: swingDirection === "DOWN" ? "BELOW_PRICE" : "ABOVE_PRICE",
        distanceToEdgePoints: round2(
          swingDirection === "DOWN"
            ? price - approachPick.geometry.hi
            : approachPick.geometry.lo - price
        ),
      }
    : null;

  if (inside) {
    return {
      ...base,
      contact: null,
      approachZone,
      approachZoneRef,
      insideZoneId: inside.zoneId,
      reasonCodes: ["ENGINE26_NEAR_ZONE_V1_PRICE_INSIDE_ZONE_EXISTING_RULE"],
    };
  }

  const candidates = [];
  for (const m of measured) {
    const g = m.geometry;
    let direction = null;
    let distanceToEdgePoints = null;
    let bandEdge = null;
    if (price > g.hi && price - g.hi <= g.bandRaw + EPS) {
      direction = "LONG";
      distanceToEdgePoints = round2(price - g.hi);
      bandEdge = round2(g.hi + g.bandRaw);
    } else if (price < g.lo && g.lo - price <= g.bandRaw + EPS) {
      direction = "SHORT";
      distanceToEdgePoints = round2(g.lo - price);
      bandEdge = round2(g.lo - g.bandRaw);
    }
    if (!direction) continue;

    const approachSide = resolveApproachSide(g, completedBars);
    const expectedSide = direction === "LONG" ? "ABOVE" : "BELOW";
    if (approachSide !== expectedSide) {
      reasonCodes.push(
        approachSide === "UNKNOWN"
          ? "ENGINE26_NEAR_ZONE_V1_APPROACH_UNKNOWN_NO_BAND"
          : "ENGINE26_NEAR_ZONE_V1_FAR_SIDE_NO_BAND"
      );
      continue;
    }

    candidates.push({
      ...m,
      direction,
      approachSide,
      distanceToEdgePoints,
      bandEdge,
      bandRatio: g.bandRaw > 0 ? (direction === "LONG" ? price - g.hi : g.lo - price) / g.bandRaw : 1,
    });
  }

  if (candidates.length === 0) {
    return { ...base, contact: null, approachZone, approachZoneRef, insideZoneId: null, reasonCodes };
  }

  let picked = null;
  let pickReason = null;
  if (candidates.length === 1) {
    picked = candidates[0];
    pickReason = "ENGINE26_NEAR_ZONE_V1_SINGLE_BAND_CONTACT";
  }
  // previousZoneId may be one id or a list (the previous candidate's own
  // zoneId, which can be an old-basis id kept across a contract rollover,
  // plus the canonical id of the same logical zone today).
  const previousIds = (Array.isArray(previousZoneId) ? previousZoneId : [previousZoneId])
    .filter((id) => id !== null && id !== undefined && id !== "");
  if (!picked && previousIds.length > 0) {
    picked = candidates.find((c) => previousIds.includes(c.zoneId)) || null;
    if (picked) pickReason = "ENGINE26_NEAR_ZONE_V1_KEPT_PREVIOUS_ZONE";
  }
  if (!picked && (swingDirection === "DOWN" || swingDirection === "UP")) {
    const wanted = swingDirection === "DOWN" ? "LONG" : "SHORT";
    const inDirection = candidates.filter((c) => c.direction === wanted);
    if (inDirection.length > 0) {
      picked = inDirection.sort((a, b) => a.bandRatio - b.bandRatio || a.rank - b.rank)[0];
      pickReason = "ENGINE26_NEAR_ZONE_V1_SWING_DIRECTION";
    }
  }
  if (!picked) {
    picked = [...candidates].sort((a, b) => a.bandRatio - b.bandRatio || a.rank - b.rank)[0];
    pickReason = "ENGINE26_NEAR_ZONE_V1_NEAREST_IN_BAND";
  }

  return {
    ...base,
    insideZoneId: null,
    approachZone,
    approachZoneRef,
    contact: {
      zone: picked.zone,
      zoneId: picked.zoneId,
      kind: "NEAR_ZONE_BAND",
      nearZone: true,
      direction: picked.direction,
      approachSide: picked.approachSide,
      zoneLow: picked.geometry.lo,
      zoneHigh: picked.geometry.hi,
      bandPoints: picked.geometry.bandPoints,
      bandEdge: picked.bandEdge,
      distanceToEdgePoints: picked.distanceToEdgePoints,
    },
    reasonCodes: [...reasonCodes, pickReason, `ENGINE26_NEAR_ZONE_V1_${picked.direction}_APPROACH`],
  };
}
