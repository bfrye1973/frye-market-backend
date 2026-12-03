// Near-zone buffer: the ONE rule for every negotiated zone (owner-locked).
//
// Owner rule (§8; 15% locked Nov 30 #446, 2-pt minimum locked Dec 2 22:05 AZ):
//   buffer = max(15% of zone width, 2.0 points), APPROACH SIDE ONLY.
//   The far side stays at the real zone line. Stops and targets keep the real
//   zone lines. Reason: hand-drawn zones can be slightly off, and thin zones
//   got less than 1 pt of buffer.
//
// Every engine that widens a zone for "at / near the zone" reads it from here
// (Engine 3 v7 location + fib siren, Engine 3 B1 episode tracker, Engine 26
// near-zone V1, and through v7 location the Engine 6 v7 live gate), so nothing
// computes it differently. Pure, never throws.

export const ZONE_BUFFER_PCT_OF_WIDTH = 0.15;
export const ZONE_BUFFER_MIN_POINTS = 2.0;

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

export default zoneBufferPoints;
