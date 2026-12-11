// Near-zone buffer: the ONE rule for every negotiated zone (owner-locked).
//
// Owner rule (§8; 15% locked Nov 30 #446, 2-pt minimum locked Dec 2 22:05 AZ, raised to 20% Dec 8 08:47 AZ,
// set back to 15% by the owner Dec 10 2026 17:31 AZ — Zone Lab: the extra 20% catches were ~0R with more chases,
// and a bigger buffer means a bigger stop; the Dec 8 reason, the midline ±30 reading area, is on hold):
//   buffer = max(15% of zone width, 2.0 points), APPROACH SIDE ONLY.
//   The far side stays at the real zone line. Stops and targets keep the real
//   zone lines. Reason: hand-drawn zones can be slightly off, and thin zones
//   got less than 1 pt of buffer.
//
// Every engine that widens a zone for "at / near the zone" reads it from here
// (Engine 3 v7 location + fib siren, Engine 3 B1 episode tracker, Engine 26
// near-zone V1, and through v7 location the Engine 6 v7 live gate), so nothing
// computes it differently. Pure, never throws.
//
// Approach side (v7; same rule as B1 `bandFor` and Engine 26 near-zone V1):
//   ABOVE   = price came DOWN into the zone: buffer above the zone top only.
//   BELOW   = price came UP into the zone: buffer below the zone bottom only.
//   UNKNOWN = no buffer on either side (fail closed): both edges are the real lines.
// Price beyond the FAR edge is outside the zone (sweep vs break rules apply).

// THE one value. Engine 3 v7 (config.location.bandPctOfWidth), Engine 3 B1 (ENGINE3_SHADOW_CONFIG.zone), Engine 26
// location V3 BUFFER mode (engine26ALocation.js) and Engine 26 near-zone V1 (via ENGINE3_SHADOW_CONFIG) all read it.
export const ZONE_BUFFER_PCT_OF_WIDTH = 0.15;
export const ZONE_BUFFER_MIN_POINTS = 2.0;

// Plain text for blocker / why strings ("15%, min 2 pts").
export const zoneBufferText = (pct = ZONE_BUFFER_PCT_OF_WIDTH, min = ZONE_BUFFER_MIN_POINTS) =>
  `${Math.round(Number(pct) * 1000) / 10}%, min ${Number(min)} pts`;

// Buffer in points for a zone of this width. null when the width is not a
// positive finite number.
export function zoneBufferPoints(
  width,
  pctOfWidth = ZONE_BUFFER_PCT_OF_WIDTH,
  minPoints = ZONE_BUFFER_MIN_POINTS
) {
  const w = Number(width);
  if (width === null || width === undefined || width === "" || !Number.isFinite(w) || !(w > 0)) return null;
  const pct = Number(pctOfWidth);
  const min = Number(minPoints);
  const byPct = Number.isFinite(pct) ? w * pct : 0;
  return Number.isFinite(min) ? Math.max(byPct, min) : byPct;
}

const fin = (x) => x !== null && x !== undefined && x !== "" && Number.isFinite(Number(x));
const SIDES = new Set(["ABOVE", "BELOW"]);
export const normalizeApproachSide = (side) => (SIDES.has(side) ? side : "UNKNOWN");

// The zone plus its buffer on the approach side only. g = { low, high, band }.
// null when the geometry is unusable.
export function approachBand(g, approachSide) {
  if (!g || !fin(g.low) || !fin(g.high)) return null;
  const side = normalizeApproachSide(approachSide);
  const band = fin(g.band) && Number(g.band) > 0 ? Number(g.band) : 0;
  return {
    low: side === "BELOW" ? Number(g.low) - band : Number(g.low),
    high: side === "ABOVE" ? Number(g.high) + band : Number(g.high),
    approachSide: side,
  };
}

// THE in-zone-or-near check for v7: zone, or the buffer on the approach side only.
export function inZoneOrApproachBand(price, g, approachSide) {
  if (!fin(price)) return false;
  const b = approachBand(g, approachSide);
  const p = Number(price);
  return Boolean(b) && p >= b.low && p <= b.high;
}

// Does a bar's range [low, high] touch the zone or its approach-side buffer? (wicks count)
export function rangeTouchesApproachBand(bar, g, approachSide) {
  const b = approachBand(g, approachSide);
  return Boolean(b && bar && fin(bar.high) && fin(bar.low)) && Number(bar.high) >= b.low && Number(bar.low) <= b.high;
}

// Approach side from COMPLETED 10m closes (B1 rule): walk back from the latest
// completed close, skip closes inside the zone or either buffer, the first close
// above high + buffer = ABOVE, below low - buffer = BELOW; none = UNKNOWN.
// Only bars that closed at or before `now` (when given) are read: no lookahead.
export function approachSideFromCloses(bars10m, g, now = null, maxBars = 200) {
  if (!g || !fin(g.low) || !fin(g.high) || !Array.isArray(bars10m)) return "UNKNOWN";
  const band = fin(g.band) && Number(g.band) > 0 ? Number(g.band) : 0;
  const hi = Number(g.high) + band, lo = Number(g.low) - band;
  let seen = 0;
  for (let i = bars10m.length - 1; i >= 0 && seen < maxBars; i--) {
    const b = bars10m[i];
    if (!b || !fin(b.close)) continue;
    if (fin(now) && fin(b.closeTimeMs) && Number(b.closeTimeMs) > Number(now)) continue;
    seen += 1;
    const c = Number(b.close);
    if (c > hi) return "ABOVE";
    if (c < lo) return "BELOW";
  }
  return "UNKNOWN";
}

export default zoneBufferPoints;
