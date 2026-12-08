// services/core/logic/engine26/zoneGeometry.js
//
// Midline zone geometry (owner, Dec 6-7 2026; Engine 3 Lead proposal).
// Flag ENGINE26_MIDLINE_ZONES (default OFF = published as shadow only).
//
// The owner zone MIDLINE is the key price line; drawn edges are for the chart.
//  - Trading zone  = midline ± 20 (targets and the room check use these edges)
//  - Reading area  = midline ± 30 (where a visit starts and stays alive)
//  - Neighbours: neither band goes past halfway to the next zone's midline.
//    Midlines less than 40 apart -> trading zones meet halfway.
//  - P1 target = the next zone's trading edge (its midline -/+ 20).
//  - The STOP is NOT here: it stays 0.25% beyond the entry zone's far DRAWN
//    edge (owner-locked §12, Dec 7: never tightened to the midline).
//
// Midline source: the owner zones file only (Engine 1 writes it).
// Pure: no I/O, no state.

export const TRADE_ZONE_HALF_WIDTH_POINTS = 20;
export const READ_BAND_HALF_WIDTH_POINTS = 30;
export const ZONE_GEOMETRY_VERSION = "engine26.zoneGeometry.v1";

export function isEngine26MidlineZonesEnabled(env = process.env) {
  const raw = String(env?.ENGINE26_MIDLINE_ZONES ?? "").trim().toUpperCase();
  return ["1", "TRUE", "YES", "ON", "ENABLED"].includes(raw);
}

const r2 = (v) => Math.round(v * 100) / 100;
const num = (v) =>
  v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);

function band(mid, half, downHalfway, upHalfway) {
  const rawLow = mid - half;
  const rawHigh = mid + half;
  const cappedLow = downHalfway !== null && downHalfway > rawLow;
  const cappedHigh = upHalfway !== null && upHalfway < rawHigh;
  return {
    low: r2(cappedLow ? downHalfway : rawLow),
    high: r2(cappedHigh ? upHalfway : rawHigh),
    capped: cappedLow || cappedHigh,
    cappedLow,
    cappedHigh,
    capReason: [cappedLow && "HALFWAY_TO_NEXT_ZONE_DOWN", cappedHigh && "HALFWAY_TO_NEXT_ZONE_UP"]
      .filter(Boolean)
      .join("+") || null,
  };
}

/**
 * Price inside a band. A band capped at a halfway line excludes that line on
 * its UPPER side, so a price is never inside two neighbours' bands at once
 * (the halfway price belongs to the upper zone).
 */
export function priceInBand(price, b) {
  const p = num(price);
  if (p === null || !b) return false;
  if (p < b.low) return false;
  return b.cappedHigh ? p < b.high : p <= b.high;
}

/** A completed bar's range overlaps the band (same half-open rule on top). */
export function rangeOverlapsBand(low, high, b) {
  if (!b || num(low) === null || num(high) === null) return false;
  if (high < b.low) return false;
  return b.cappedHigh ? low < b.high : low <= b.high;
}

/**
 * zones: [{ id, mid (or midline), lo, hi, ... }] (owner zones, deduplicated).
 * Returns a Map id -> geometry. Zones sharing one midline share one geometry
 * (sameMidlineAs lists the others).
 */
export function buildZoneGeometry(zones = []) {
  const list = (Array.isArray(zones) ? zones : [])
    .map((z) => {
      // Exact midline from the drawn edges when present (no 2-decimal rounding drift).
      const lo = num(z?.lo ?? z?.low);
      const hi = num(z?.hi ?? z?.high);
      return { z, mid: lo !== null && hi !== null ? (lo + hi) / 2 : num(z?.mid ?? z?.midline) };
    })
    .filter((x) => x.mid !== null && x.z?.id)
    .sort((a, b) => a.mid - b.mid || String(a.z.id).localeCompare(String(b.z.id)));

  // Distinct midlines, in order.
  const mids = [...new Set(list.map((x) => x.mid))];
  const geoByMid = new Map();
  mids.forEach((mid, i) => {
    const down = i > 0 ? mids[i - 1] : null;
    const up = i < mids.length - 1 ? mids[i + 1] : null;
    const downHalfway = down === null ? null : (down + mid) / 2;
    const upHalfway = up === null ? null : (mid + up) / 2;
    geoByMid.set(mid, {
      tradeZone: band(mid, TRADE_ZONE_HALF_WIDTH_POINTS, downHalfway, upHalfway),
      readBand: band(mid, READ_BAND_HALF_WIDTH_POINTS, downHalfway, upHalfway),
      downMid: down,
      upMid: up,
    });
  });

  const firstIdAtMid = new Map();
  for (const x of list) if (!firstIdAtMid.has(x.mid)) firstIdAtMid.set(x.mid, x.z.id);

  const out = new Map();
  for (const x of list) {
    const g = geoByMid.get(x.mid);
    const neighbour = (m) => {
      if (m === null) return null;
      const ng = geoByMid.get(m);
      return { zoneId: firstIdAtMid.get(m), midline: r2(m), tradeZone: { low: ng.tradeZone.low, high: ng.tradeZone.high } };
    };
    const up = neighbour(g.upMid);
    const down = neighbour(g.downMid);
    out.set(x.z.id, {
      version: ZONE_GEOMETRY_VERSION,
      midline: r2(x.mid),
      tradeZone: g.tradeZone,
      readBand: g.readBand,
      nextZoneUp: up ? { ...up, tradeEdge: up.tradeZone.low } : null,
      nextZoneDown: down ? { ...down, tradeEdge: down.tradeZone.high } : null,
      sameMidlineAs: list.filter((y) => y.mid === x.mid && y.z.id !== x.z.id).map((y) => y.z.id),
      drawn: { low: num(x.z.lo ?? x.z.low), high: num(x.z.hi ?? x.z.high) },
      rules: {
        tradeHalfWidth: TRADE_ZONE_HALF_WIDTH_POINTS,
        readHalfWidth: READ_BAND_HALF_WIDTH_POINTS,
        neighbourCap: "HALFWAY_TO_NEXT_MIDLINE",
        stop: "0.25%_BEYOND_FAR_DRAWN_EDGE_OWNER_LOCKED",
      },
    });
  }
  return out;
}

export default buildZoneGeometry;
